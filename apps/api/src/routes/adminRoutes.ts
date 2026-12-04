import crypto from 'node:crypto';
import { Router } from 'express';
import {
  adUpsertSchema,
  adminNotesUpdateSchema,
  announcementSchema,
  authProviderToggleSchema,
  gameControlSchema,
  manualResultSchema,
  participationUpdateSchema,
  platformSettingsUpdateSchema,
  supportTicketReplySchema,
  updateGameConfigSchema,
  userStatusSchema,
  walletAdjustSchema,
  walletReverseSchema,
} from '@wheel-platform/shared';
import type { DbClient } from '../db/dbClient.js';
import type { GameEngine } from '../modules/game/gameEngine.js';
import type { WsHub } from '../websocket/wsHub.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { RequestWithId } from '../middleware/requestId.js';
import { env } from '../config/env.js';
import { healthTracker, listApplicationLogs } from '../utils/logger.js';
import {
  getGameConfig,
  getRecentResults,
  getRoundPredictionsForAdmin,
  setManualOverrideOnRound,
  updateGameConfig,
} from '../db/gameRepo.js';
import {
  createAnnouncement,
  deleteAdvertisement,
  getAdminOverviewMetrics,
  getPlatformSettings,
  insertAuditLog,
  listAdvertisements,
  listAllTransactionsForAdmin,
  listAnnouncements,
  listAuditLogs,
  listAuthProviders,
  toggleAuthProvider,
  updatePlatformSettings,
  upsertAdvertisement,
} from '../db/platformRepo.js';
import {
  adjustWalletsByAdmin,
  getUserDetailForAdmin,
  getWalletByUserId,
  listSupportTickets,
  listUsersForAdmin,
  reverseTransactionByAdmin,
  revokeAllUserSessions,
  updateUserStatusByAdmin,
} from '../db/userRepo.js';
import {
  listActivityEvents,
  listLivePresences,
  recordActivityEvent,
  updateAdminNotesByAdmin,
  updateParticipationByAdmin,
} from '../db/presenceRepo.js';

export function createAdminRoutes(
  db: DbClient,
  engine: GameEngine,
  wsHub: WsHub,
  middleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
): Router {
  const router = Router();
  router.use(middleware.requireSuperAdmin);

  const broadcastConfigRefresh = async () => {
    const [config, settings, ads, announcements] = await Promise.all([
      getGameConfig(db),
      getPlatformSettings(db),
      listAdvertisements(db, true),
      listAnnouncements(db, true),
    ]);
    wsHub.broadcast({
      type: 'CONFIG_UPDATED',
      config,
      settings,
      ads,
      announcements,
    });
  };

  router.get('/overview', async (_req, res, next) => {
    try {
      const snap = await engine.getSnapshot();
      const metrics = await getAdminOverviewMetrics(db, snap.onlineCount);
      res.json({
        ...metrics,
        currentRound: snap.round,
        config: snap.config,
        serverNow: snap.serverNow,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/game/control', async (req: AuthenticatedRequest, res, next) => {
    try {
      const { action } = gameControlSchema.parse(req.body);
      const out = await engine.adminControl(req.auth!.user.id, action, req.ip);
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  router.put('/game/config', async (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = updateGameConfigSchema.parse(req.body);
      const config = await updateGameConfig(db, req.auth!.user.id, patch, req.ip);
      await broadcastConfigRefresh();
      res.json({ config });
    } catch (err) {
      next(err);
    }
  });

  router.post('/game/manual-result', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = manualResultSchema.parse(req.body);
      await middleware.assertAdminReauth(req.auth!.user.id, body.reauthPassword);
      const updated = await setManualOverrideOnRound(db, {
        roundId: body.roundId,
        adminId: req.auth!.user.id,
        winningNumber: body.winningNumber,
        reason: body.reason,
        ipAddress: req.ip,
      });
      res.json({
        roundId: updated.id,
        roundNumber: updated.roundNumber,
        resultMode: updated.resultMode,
        isManualDemo: updated.isManualDemo,
        manualOverrideNumber: updated.manualOverrideNumber,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/game/current-activity', async (_req, res, next) => {
    try {
      const snap = await engine.getSnapshot();
      const predictions = snap.round ? await getRoundPredictionsForAdmin(db, snap.round.id) : [];
      res.json({
        round: snap.round,
        predictions,
        recentResults: await getRecentResults(db, 20),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/live-monitor', async (_req, res, next) => {
    try {
      const snap = await engine.getSnapshot();
      const presences = await listLivePresences(
        db,
        snap.round?.id ?? null,
        snap.round?.roundNumber ?? null
      );
      const events = await listActivityEvents(db, { limit: 60 });
      const roundPredictions = snap.round ? await getRoundPredictionsForAdmin(db, snap.round.id) : [];

      res.json({
        serverNow: snap.serverNow,
        onlineCount: snap.onlineCount,
        round: snap.round,
        recentResults: snap.recentResults,
        presences,
        events,
        roundPredictions,
        counts: {
          totalRegistered: presences.length,
          online: presences.filter((p) => p.onlineStatus === 'online').length,
          stale: presences.filter((p) => p.onlineStatus === 'stale').length,
          offline: presences.filter((p) => p.onlineStatus === 'offline').length,
          activeParticipants: presences.filter((p) => p.hasParticipatedCurrentRound).length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/system-health', async (_req, res, next) => {
    try {
      let databaseConnected = false;
      try {
        await db.get('SELECT 1 AS ok');
        databaseConnected = true;
      } catch {
        databaseConnected = false;
      }
      const snap = await engine.getSnapshot();
      const presences = await listLivePresences(
        db,
        snap.round?.id ?? null,
        snap.round?.roundNumber ?? null
      );

      res.json({
        status: databaseConnected ? 'healthy' : 'degraded',
        timestamp: new Date().toISOString(),
        uptimeSec: Math.floor((Date.now() - healthTracker.startedAt) / 1000),
        environment: env.nodeEnv,
        backendAvailable: true,
        databaseConnected,
        authServiceStatus: databaseConnected ? 'healthy' : 'degraded',
        realtimeStatus: 'healthy',
        activeWsConnections: snap.onlineCount,
        onlineUsersCount: presences.filter((p) => p.onlineStatus === 'online').length,
        staleUsersCount: presences.filter((p) => p.onlineStatus === 'stale').length,
        engineState: snap.config.engineState,
        currentRoundNumber: snap.round?.roundNumber ?? null,
        counters: {
          failedApiRequests: healthTracker.failedApiRequests,
          failedDbOperations: healthTracker.failedDbOperations,
          authRefreshFailures: healthTracker.authRefreshFailures,
          wsReconnects: healthTracker.wsReconnects,
          roundTransitionFailures: healthTracker.roundTransitionFailures,
        },
        recentErrors: await listApplicationLogs(db, 80),
      });
    } catch (err) {
      next(err);
    }
  });

  // User Management
  router.get('/users', async (req, res, next) => {
    try {
      const users = await listUsersForAdmin(db, {
        search: req.query.search ? String(req.query.search) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        role: req.query.role ? String(req.query.role) : undefined,
        presence: req.query.presence ? String(req.query.presence) : undefined,
      });
      res.json({ users });
    } catch (err) {
      next(err);
    }
  });

  router.get('/users/:id', async (req, res, next) => {
    try {
      res.json(await getUserDetailForAdmin(db, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/status', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = userStatusSchema.parse(req.body);
      const targetId = String(req.params.id);
      const user = await updateUserStatusByAdmin(db, {
        adminId: req.auth!.user.id,
        targetUserId: targetId,
        status: body.status,
        reason: body.reason,
        ipAddress: req.ip,
      });
      if (body.status === 'suspended') {
        wsHub.revokeUserConnections(targetId, `Account suspended: ${body.reason}`);
      }
      await wsHub.broadcastPresenceSnapshot();
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:id/revoke-sessions', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const revokedCount = await revokeAllUserSessions(db, targetId);
      await insertAuditLog(
        db,
        req.auth!.user.id,
        'USER_SESSIONS_REVOKED',
        'user',
        targetId,
        'Admin revoked active sessions',
        { revokedCount },
        req.ip
      );
      wsHub.revokeUserConnections(targetId, 'Your session was terminated by an administrator');
      await wsHub.broadcastPresenceSnapshot();
      res.json({ revokedCount });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/participation', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = participationUpdateSchema.parse(req.body);
      const targetId = String(req.params.id);
      const user = await updateParticipationByAdmin(db, {
        adminId: req.auth!.user.id,
        targetUserId: targetId,
        canParticipate: body.canParticipate,
        reason: body.reason,
        requestId: (req as RequestWithId).requestId,
        ipAddress: req.ip,
      });
      const ev = await recordActivityEvent(db, {
        eventType: 'PERMISSION_CHANGED',
        userId: targetId,
        username: user.username,
        message: `Admin ${body.canParticipate ? 'enabled' : 'disabled'} participation for ${user.username}: ${body.reason}`,
      });
      wsHub.emitLiveEvent(ev);
      wsHub.emitAdminNotification({
        title: 'Participation Access Updated',
        message: `Administrator updated user access for ${user.username} (${body.canParticipate ? 'Allowed' : 'Blocked'}).`,
        severity: body.canParticipate ? 'success' : 'warning',
        eventType: 'PERMISSION_CHANGED',
        userId: targetId,
        username: user.username,
      });
      wsHub.sendToUser(targetId, {
        type: 'PARTICIPATION_UPDATED',
        canParticipate: body.canParticipate,
        reason: body.reason,
      });
      await wsHub.broadcastPresenceSnapshot();
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/notes', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adminNotesUpdateSchema.parse(req.body);
      const user = await updateAdminNotesByAdmin(db, {
        adminId: req.auth!.user.id,
        targetUserId: String(req.params.id),
        adminNotes: body.adminNotes,
        reason: body.reason,
        requestId: (req as RequestWithId).requestId,
        ipAddress: req.ip,
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  // Virtual Token Management
  router.post('/wallet/adjust', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = walletAdjustSchema.parse(req.body);
      const updated = await adjustWalletsByAdmin(db, {
        adminId: req.auth!.user.id,
        userIds: body.userIds,
        operation: body.operation,
        txType: body.txType,
        amount: body.amount,
        reason: body.reason,
        idempotencyKey: body.idempotencyKey,
        ipAddress: req.ip,
      });
      for (const item of updated) {
        wsHub.sendToUser(item.userId, { type: 'WALLET_UPDATED', wallet: item.wallet });
      }
      res.json({ updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/wallet/reverse', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = walletReverseSchema.parse(req.body);
      await middleware.assertAdminReauth(req.auth!.user.id, body.reauthPassword);
      const outcome = await reverseTransactionByAdmin(db, {
        adminId: req.auth!.user.id,
        originalTxId: body.originalTxId,
        reason: body.reason,
        ipAddress: req.ip,
      });
      const w = await getWalletByUserId(db, outcome.wallet.userId);
      if (w) {
        wsHub.sendToUser(w.userId, { type: 'WALLET_UPDATED', wallet: w });
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  router.get('/wallet/transactions', async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
      res.json({ transactions: await listAllTransactionsForAdmin(db, limit) });
    } catch (err) {
      next(err);
    }
  });

  // Advertisements CRUD
  router.get('/ads', async (_req, res, next) => {
    try {
      res.json({ advertisements: await listAdvertisements(db, false) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/ads', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adUpsertSchema.parse(req.body);
      const ad = await upsertAdvertisement(db, req.auth!.user.id, body, undefined, req.ip);
      await broadcastConfigRefresh();
      res.status(201).json({ advertisement: ad });
    } catch (err) {
      next(err);
    }
  });

  router.put('/ads/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adUpsertSchema.parse(req.body);
      const ad = await upsertAdvertisement(db, req.auth!.user.id, body, String(req.params.id), req.ip);
      await broadcastConfigRefresh();
      res.json({ advertisement: ad });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/ads/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      await deleteAdvertisement(db, req.auth!.user.id, String(req.params.id), req.ip);
      await broadcastConfigRefresh();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Platform Settings, Auth Providers, Announcements
  router.get('/settings', async (_req, res, next) => {
    try {
      const [settings, authProviders, announcements] = await Promise.all([
        getPlatformSettings(db),
        listAuthProviders(db),
        listAnnouncements(db, false),
      ]);
      res.json({ settings, authProviders, announcements });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', async (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = platformSettingsUpdateSchema.parse(req.body);
      const settings = await updatePlatformSettings(db, req.auth!.user.id, patch, req.ip);
      await broadcastConfigRefresh();
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });

  router.put('/auth-providers', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = authProviderToggleSchema.parse(req.body);
      const authProviders = await toggleAuthProvider(
        db,
        req.auth!.user.id,
        body.providerKey,
        body.isEnabled,
        req.ip
      );
      res.json({ authProviders });
    } catch (err) {
      next(err);
    }
  });

  router.post('/announcements', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = announcementSchema.parse(req.body);
      const announcement = await createAnnouncement(db, req.auth!.user.id, body);
      await broadcastConfigRefresh();
      wsHub.broadcast({ type: 'ANNOUNCEMENT_PUBLISHED', announcement });
      const ev = await recordActivityEvent(db, {
        eventType: 'ANNOUNCEMENT_PUBLISHED',
        userId: req.auth!.user.id,
        username: req.auth!.user.username,
        message: `Admin published announcement: ${announcement.title}`,
      });
      wsHub.emitLiveEvent(ev);
      res.status(201).json({ announcement });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/announcements/:id/toggle', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id);
      const now = new Date().toISOString();
      await db.run(
        'UPDATE announcements SET is_active = NOT is_active, updated_at = ? WHERE id = ?',
        [now, id]
      );
      await insertAuditLog(
        db,
        req.auth!.user.id,
        'ANNOUNCEMENT_TOGGLED',
        'announcement',
        id,
        'Toggled announcement',
        {},
        req.ip
      );
      await broadcastConfigRefresh();
      res.json({ announcements: await listAnnouncements(db, false) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
      res.json({ logs: await listAuditLogs(db, limit) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/support-tickets', async (_req, res, next) => {
    try {
      res.json({ tickets: await listSupportTickets(db) });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/support-tickets/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = supportTicketReplySchema.parse(req.body);
      const id = String(req.params.id);
      const now = new Date().toISOString();
      await db.run(
        'UPDATE support_tickets SET status = ?, admin_reply = COALESCE(?, admin_reply), updated_at = ? WHERE id = ?',
        [body.status, body.adminReply ?? null, now, id]
      );
      await insertAuditLog(
        db,
        req.auth!.user.id,
        'SUPPORT_TICKET_UPDATED',
        'support_ticket',
        id,
        `Marked ${body.status}`,
        body,
        req.ip
      );
      res.json({ ok: true, id: crypto.randomUUID() });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
