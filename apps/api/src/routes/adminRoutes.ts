import crypto from 'node:crypto';
import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  adUpsertSchema,
  announcementSchema,
  authProviderToggleSchema,
  gameControlSchema,
  manualResultSchema,
  platformSettingsUpdateSchema,
  supportTicketReplySchema,
  updateGameConfigSchema,
  userStatusSchema,
  walletAdjustSchema,
  walletReverseSchema,
} from '@wheel-platform/shared';
import type { GameEngine } from '../modules/game/gameEngine.js';
import type { WsHub } from '../websocket/wsHub.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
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

export function createAdminRoutes(
  db: DatabaseSync,
  engine: GameEngine,
  wsHub: WsHub,
  middleware: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
): Router {
  const router = Router();
  router.use(middleware.requireSuperAdmin);

  const broadcastConfigRefresh = () => {
    wsHub.broadcast({
      type: 'CONFIG_UPDATED',
      config: getGameConfig(db),
      settings: getPlatformSettings(db),
      ads: listAdvertisements(db, true),
      announcements: listAnnouncements(db, true),
    });
  };

  router.get('/overview', (_req, res) => {
    const snap = engine.getSnapshot();
    const metrics = getAdminOverviewMetrics(db, snap.onlineCount);
    res.json({
      ...metrics,
      currentRound: snap.round,
      config: snap.config,
      serverNow: snap.serverNow,
    });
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

  router.put('/game/config', (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = updateGameConfigSchema.parse(req.body);
      const config = updateGameConfig(db, req.auth!.user.id, patch, req.ip);
      broadcastConfigRefresh();
      res.json({ config });
    } catch (err) {
      next(err);
    }
  });

  router.post('/game/manual-result', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = manualResultSchema.parse(req.body);
      middleware.assertAdminReauth(req.auth!.user.id, body.reauthPassword);
      const updated = setManualOverrideOnRound(db, {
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

  router.get('/game/current-activity', (_req, res) => {
    const snap = engine.getSnapshot();
    const predictions = snap.round ? getRoundPredictionsForAdmin(db, snap.round.id) : [];
    res.json({
      round: snap.round,
      predictions,
      recentResults: getRecentResults(db, 20),
    });
  });

  // User Management
  router.get('/users', (req, res) => {
    const users = listUsersForAdmin(db, {
      search: req.query.search ? String(req.query.search) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      role: req.query.role ? String(req.query.role) : undefined,
    });
    res.json({ users });
  });

  router.get('/users/:id', (req, res, next) => {
    try {
      res.json(getUserDetailForAdmin(db, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/users/:id/status', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = userStatusSchema.parse(req.body);
      const targetId = String(req.params.id);
      const user = updateUserStatusByAdmin(db, {
        adminId: req.auth!.user.id,
        targetUserId: targetId,
        status: body.status,
        reason: body.reason,
        ipAddress: req.ip,
      });
      if (body.status === 'suspended') {
        wsHub.revokeUserConnections(targetId, `Account suspended: ${body.reason}`);
      }
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/users/:id/revoke-sessions', (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id);
      const revokedCount = revokeAllUserSessions(db, targetId);
      insertAuditLog(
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
      res.json({ revokedCount });
    } catch (err) {
      next(err);
    }
  });

  // Virtual Token Management
  router.post('/wallet/adjust', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = walletAdjustSchema.parse(req.body);
      const updated = adjustWalletsByAdmin(db, {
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

  router.post('/wallet/reverse', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = walletReverseSchema.parse(req.body);
      middleware.assertAdminReauth(req.auth!.user.id, body.reauthPassword);
      const outcome = reverseTransactionByAdmin(db, {
        adminId: req.auth!.user.id,
        originalTxId: body.originalTxId,
        reason: body.reason,
        ipAddress: req.ip,
      });
      const w = getWalletByUserId(db, outcome.wallet.userId);
      if (w) {
        wsHub.sendToUser(w.userId, { type: 'WALLET_UPDATED', wallet: w });
      }
      res.json(outcome);
    } catch (err) {
      next(err);
    }
  });

  router.get('/wallet/transactions', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
    res.json({ transactions: listAllTransactionsForAdmin(db, limit) });
  });

  // Advertisements CRUD
  router.get('/ads', (_req, res) => {
    res.json({ advertisements: listAdvertisements(db, false) });
  });

  router.post('/ads', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adUpsertSchema.parse(req.body);
      const ad = upsertAdvertisement(db, req.auth!.user.id, body, undefined, req.ip);
      broadcastConfigRefresh();
      res.status(201).json({ advertisement: ad });
    } catch (err) {
      next(err);
    }
  });

  router.put('/ads/:id', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = adUpsertSchema.parse(req.body);
      const ad = upsertAdvertisement(db, req.auth!.user.id, body, String(req.params.id), req.ip);
      broadcastConfigRefresh();
      res.json({ advertisement: ad });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/ads/:id', (req: AuthenticatedRequest, res, next) => {
    try {
      deleteAdvertisement(db, req.auth!.user.id, String(req.params.id), req.ip);
      broadcastConfigRefresh();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Platform Settings, Auth Providers, Announcements
  router.get('/settings', (_req, res) => {
    res.json({
      settings: getPlatformSettings(db),
      authProviders: listAuthProviders(db),
      announcements: listAnnouncements(db, false),
    });
  });

  router.put('/settings', (req: AuthenticatedRequest, res, next) => {
    try {
      const patch = platformSettingsUpdateSchema.parse(req.body);
      const settings = updatePlatformSettings(db, req.auth!.user.id, patch, req.ip);
      broadcastConfigRefresh();
      res.json({ settings });
    } catch (err) {
      next(err);
    }
  });

  router.put('/auth-providers', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = authProviderToggleSchema.parse(req.body);
      const authProviders = toggleAuthProvider(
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

  router.post('/announcements', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = announcementSchema.parse(req.body);
      const announcement = createAnnouncement(db, req.auth!.user.id, body);
      broadcastConfigRefresh();
      res.status(201).json({ announcement });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/announcements/:id/toggle', (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    const now = new Date().toISOString();
    db.prepare('UPDATE announcements SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?').run(
      now,
      id
    );
    insertAuditLog(db, req.auth!.user.id, 'ANNOUNCEMENT_TOGGLED', 'announcement', id, 'Toggled announcement', {}, req.ip);
    broadcastConfigRefresh();
    res.json({ announcements: listAnnouncements(db, false) });
  });

  router.get('/audit-logs', (req, res) => {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
    res.json({ logs: listAuditLogs(db, limit) });
  });

  router.get('/support-tickets', (_req, res) => {
    res.json({ tickets: listSupportTickets(db) });
  });

  router.patch('/support-tickets/:id', (req: AuthenticatedRequest, res, next) => {
    try {
      const body = supportTicketReplySchema.parse(req.body);
      const id = String(req.params.id);
      const now = new Date().toISOString();
      db.prepare('UPDATE support_tickets SET status = ?, admin_reply = COALESCE(?, admin_reply), updated_at = ? WHERE id = ?').run(
        body.status,
        body.adminReply ?? null,
        now,
        id
      );
      insertAuditLog(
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
