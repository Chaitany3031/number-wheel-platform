import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  submitPredictionSchema,
  supportTicketSchema,
  verifyCommitRevealRound,
} from '@wheel-platform/shared';
import type { GameEngine } from '../modules/game/gameEngine.js';
import type { WsHub } from '../websocket/wsHub.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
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

export function createGameRoutes(
  db: DatabaseSync,
  engine: GameEngine,
  wsHub: WsHub,
  middleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
): Router {
  const router = Router();
  const predictLimiter = createRateLimiter({ windowMs: 10_000, max: 30, keyPrefix: 'predict' });

  router.get('/game/state', middleware.optionalAuth, (req: AuthenticatedRequest, res) => {
    const snap = engine.getSnapshot(req.auth?.user.id);
    res.json(snap);
  });

  router.get('/game/history', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
    res.json({ results: getRecentResults(db, limit) });
  });

  router.get('/game/verify/:roundId', async (req, res, next) => {
    try {
      const roundId = String(req.params.roundId);
      const row = db.prepare('SELECT * FROM game_results WHERE round_id = ?').get(roundId) as
        | {
            round_id: string;
            round_number: number;
            winning_number: number;
            commit_hash: string;
            reveal_seed: string;
            is_manual_demo: number;
            algorithm_version: string;
          }
        | undefined;
      if (!row) {
        throw new AppError(404, 'RESULT_NOT_FOUND', 'Round result not found');
      }
      const cfg = getGameConfig(db);
      const verification = await verifyCommitRevealRound({
        roundId: row.round_id,
        commitHash: row.commit_hash,
        revealSeed: row.reveal_seed,
        winningNumber: row.winning_number,
        availableNumbers: cfg.availableNumbers,
        isManualDemo: Boolean(row.is_manual_demo),
      });
      res.json({
        roundId: row.round_id,
        roundNumber: row.round_number,
        winningNumber: row.winning_number,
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
    (req: AuthenticatedRequest, res, next) => {
      try {
        const body = submitPredictionSchema.parse(req.body);
        const userId = req.auth!.user.id;
        const outcome = submitPredictionAtomic(db, {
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

        const myPredictions = getPlayerPredictions(db, userId, body.roundId);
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
        next(err);
      }
    }
  );

  router.delete(
    '/predictions/:predictionId',
    middleware.requireAuth,
    (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.auth!.user.id;
        const { wallet, roundId } = cancelPredictionAtomic(db, userId, String(req.params.predictionId));
        const snap = engine.getSnapshot(userId);
        if (snap.round) {
          wsHub.broadcast({
            type: 'ROUND_ACTIVITY',
            roundId,
            totalPredictionsCount: snap.round.totalPredictionsCount,
            totalPointsStaked: snap.round.totalPointsStaked,
          });
        }
        const myPredictions = getPlayerPredictions(db, userId, roundId);
        wsHub.sendToUser(userId, { type: 'WALLET_UPDATED', wallet, myPredictions });
        res.json({ wallet, myPredictions });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/predictions/mine', middleware.requireAuth, (req: AuthenticatedRequest, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
    res.json({ predictions: getPlayerPredictions(db, req.auth!.user.id, undefined, limit) });
  });

  router.get('/wallet/transactions', middleware.requireAuth, (req: AuthenticatedRequest, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
    res.json({ transactions: getUserTransactions(db, req.auth!.user.id, limit) });
  });

  router.post('/wallet/claim-daily', middleware.requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.auth!.user.id;
      const result = claimDailyAllowance(db, userId);
      wsHub.sendToUser(userId, { type: 'WALLET_UPDATED', wallet: result.wallet });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/support/tickets/mine', middleware.requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ tickets: listSupportTickets(db, req.auth!.user.id) });
  });

  router.post('/support/tickets', middleware.requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const body = supportTicketSchema.parse(req.body);
      const ticket = createSupportTicket(db, req.auth!.user.id, body.subject, body.message);
      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
