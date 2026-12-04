import { Router } from 'express';
import {
  clientErrorLogSchema,
  submitPredictionSchema,
  supportTicketSchema,
  verifyCommitRevealRound,
} from '@wheel-platform/shared';
import type { DbClient } from '../db/dbClient.js';
import type { GameEngine } from '../modules/game/gameEngine.js';
import type { WsHub } from '../websocket/wsHub.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { RequestWithId } from '../middleware/requestId.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import {
  cancelPredictionAtomic,
  getGameConfig,
  getPlayerPredictions,
  getRecentResults,
  submitPredictionAtomic,
} from '../db/gameRepo.js';
import {
  AppError,
  claimDailyAllowance,
  createSupportTicket,
  getUserTransactions,
  listSupportTickets,
} from '../db/userRepo.js';
import { recordActivityEvent } from '../db/presenceRepo.js';
import { recordApplicationLog } from '../utils/logger.js';

export function createGameRoutes(
  db: DbClient,
  engine: GameEngine,
  wsHub: WsHub,
  middleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
): Router {
  const router = Router();
  const predictLimiter = createRateLimiter({ windowMs: 10_000, max: 30, keyPrefix: 'predict' });

  router.get('/game/state', middleware.optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const snap = await engine.getSnapshot(req.auth?.user.id);
      res.json(snap);
    } catch (err) {
      next(err);
    }
  });

  router.get('/game/history', async (req, res, next) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
      res.json({ results: await getRecentResults(db, limit) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/game/verify/:roundId', async (req, res, next) => {
    try {
      const roundId = String(req.params.roundId);
      const row = await db.get<{
        round_id: string;
        round_number: number;
        winning_number: number;
        commit_hash: string;
        reveal_seed: string;
        is_manual_demo: boolean | number;
        algorithm_version: string;
      }>('SELECT * FROM game_results WHERE round_id = ?', [roundId]);
      if (!row) {
        throw new AppError(404, 'RESULT_NOT_FOUND', 'Round result not found');
      }
      const cfg = await getGameConfig(db);
      const verification = await verifyCommitRevealRound({
        roundId: row.round_id,
        commitHash: row.commit_hash,
        revealSeed: row.reveal_seed,
        winningNumber: Number(row.winning_number),
        availableNumbers: cfg.availableNumbers,
        isManualDemo: Boolean(row.is_manual_demo),
      });
      res.json({
        roundId: row.round_id,
        roundNumber: Number(row.round_number),
        winningNumber: Number(row.winning_number),
        commitHash: row.commit_hash,
        revealSeed: row.reveal_seed,
        isManualDemo: Boolean(row.is_manual_demo),
        algorithmVersion: row.algorithm_version,
        ...verification,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/predictions',
    middleware.requireAuth,
    predictLimiter,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const body = submitPredictionSchema.parse(req.body);
        const user = req.auth!.user;
        const userId = user.id;
        const outcome = await submitPredictionAtomic(db, {
          userId,
          roundId: body.roundId,
          selectedNumber: body.selectedNumber,
          pointsStaked: body.pointsStaked,
          idempotencyKey: body.idempotencyKey,
        });

        wsHub.broadcast({
          type: 'ROUND_ACTIVITY',
          roundId: body.roundId,
          totalPredictionsCount: outcome.roundTotals.totalPredictionsCount,
          totalPointsStaked: outcome.roundTotals.totalPointsStaked,
        });

        if (!outcome.duplicate) {
          const ev = await recordActivityEvent(db, {
            eventType: 'SELECTION_MADE',
            userId,
            username: user.username,
            roundId: body.roundId,
            message: `${user.username} selected #${body.selectedNumber} (${body.pointsStaked} demo pts)`,
            metadata: { selectedNumber: body.selectedNumber, pointsStaked: body.pointsStaked },
          });
          wsHub.emitLiveEvent(ev);
          wsHub.emitAdminNotification({
            title: 'Round Participation',
            message: `${user.username} entered/updated Round selection (#${body.selectedNumber}).`,
            severity: 'info',
            eventType: 'SELECTION_MADE',
            userId,
            username: user.username,
          });
          await wsHub.broadcastPresenceSnapshot();
        }

        const myPredictions = await getPlayerPredictions(db, userId, body.roundId);
        wsHub.sendToUser(userId, {
          type: 'WALLET_UPDATED',
          wallet: outcome.wallet,
          myPredictions,
        });

        res.status(outcome.duplicate ? 200 : 201).json({
          prediction: outcome.prediction,
          wallet: outcome.wallet,
          myPredictions,
          duplicate: outcome.duplicate,
        });
      } catch (err) {
        if (err instanceof AppError && err.code === 'PARTICIPATION_DISABLED') {
          const ev = await recordActivityEvent(db, {
            eventType: 'PARTICIPATION_BLOCKED',
            userId: req.auth!.user.id,
            username: req.auth!.user.username,
            message: `${req.auth!.user.username} attempted to participate while disabled`,
          });
          wsHub.emitLiveEvent(ev);
        }
        next(err);
      }
    }
  );

  router.delete(
    '/predictions/:predictionId',
    middleware.requireAuth,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.user.id;
        const { wallet, roundId } = await cancelPredictionAtomic(
          db,
          userId,
          String(req.params.predictionId)
        );
        const snap = await engine.getSnapshot(userId);
        if (snap.round) {
          wsHub.broadcast({
            type: 'ROUND_ACTIVITY',
            roundId,
            totalPredictionsCount: snap.round.totalPredictionsCount,
            totalPointsStaked: snap.round.totalPointsStaked,
          });
        }
        const myPredictions = await getPlayerPredictions(db, userId, roundId);
        wsHub.sendToUser(userId, { type: 'WALLET_UPDATED', wallet, myPredictions });
        res.json({ wallet, myPredictions });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/predictions/mine', middleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
      res.json({ predictions: await getPlayerPredictions(db, req.auth!.user.id, undefined, limit) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/wallet/transactions', middleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
      res.json({ transactions: await getUserTransactions(db, req.auth!.user.id, limit) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/wallet/claim-daily', middleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.auth!.user.id;
      const result = await claimDailyAllowance(db, userId);
      wsHub.sendToUser(userId, { type: 'WALLET_UPDATED', wallet: result.wallet });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/support/tickets/mine', middleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ tickets: await listSupportTickets(db, req.auth!.user.id) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/support/tickets', middleware.requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = supportTicketSchema.parse(req.body);
      const ticket = await createSupportTicket(db, req.auth!.user.id, body.subject, body.message);
      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logs/client-error', middleware.optionalAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = clientErrorLogSchema.parse(req.body);
      await recordApplicationLog(db, {
        severity: body.severity,
        errorCode: body.errorCode,
        message: body.message,
        requestId: (req as RequestWithId).requestId ?? null,
        userId: req.auth?.user.id ?? null,
        component: `web:${body.component}`,
        operation: body.operation,
        recoveryStatus: body.recoveryStatus,
      });
      res.status(201).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
