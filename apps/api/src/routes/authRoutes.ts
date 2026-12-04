import { Router } from 'express';
import { changePasswordSchema, loginSchema, registerSchema } from '@wheel-platform/shared';
import type { DbClient } from '../db/dbClient.js';
import type { IAuthProvider } from '../modules/auth/provider.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { extractBearerToken } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { AppError, changeUserPassword, getWalletByUserId } from '../db/userRepo.js';
import { recordActivityEvent, upsertUserPresence } from '../db/presenceRepo.js';
import type { WsHub } from '../websocket/wsHub.js';
import { healthTracker, recordApplicationLog } from '../utils/logger.js';
import type { RequestWithId } from '../middleware/requestId.js';

export function createAuthRoutes(
  db: DbClient,
  authProvider: IAuthProvider,
  wsHub: WsHub,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>['requireAuth']
): Router {
  const router = Router();
  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 40, keyPrefix: 'auth' });
  const refreshLimiter = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'refresh' });

  router.post('/register', authLimiter, async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const result = await authProvider.register(db, body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      const ev = await recordActivityEvent(db, {
        eventType: 'USER_REGISTERED',
        userId: result.user.id,
        username: result.user.username,
        message: `New user registered: ${result.user.username}`,
      });
      wsHub.emitLiveEvent(ev);
      wsHub.emitAdminNotification({
        title: 'New User Registered',
        message: `${result.user.username} (${result.user.displayName}) created a free demo account.`,
        severity: 'success',
        eventType: 'USER_REGISTERED',
        userId: result.user.id,
        username: result.user.username,
      });
      await wsHub.broadcastPresenceSnapshot();
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const result = await authProvider.login(db, body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      const ev = await recordActivityEvent(db, {
        eventType: 'USER_LOGGED_IN',
        userId: result.user.id,
        username: result.user.username,
        message: `${result.user.username} logged in`,
      });
      wsHub.emitLiveEvent(ev);
      wsHub.emitAdminNotification({
        title: 'User Logged In',
        message: `${result.user.username} signed in.`,
        severity: 'info',
        eventType: 'USER_LOGGED_IN',
        userId: result.user.id,
        username: result.user.username,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', refreshLimiter, async (req, res, next) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        healthTracker.authRefreshFailures += 1;
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication token required for refresh');
      }
      const result = await authProvider.refreshSession(db, token, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      res.json(result);
    } catch (err) {
      healthTracker.authRefreshFailures += 1;
      await recordApplicationLog(db, {
        severity: 'warn',
        errorCode: err instanceof AppError ? err.code : 'REFRESH_FAILED',
        message: err instanceof Error ? err.message : 'Session refresh failed',
        requestId: (req as RequestWithId).requestId ?? null,
        component: 'auth',
        operation: 'POST /api/auth/refresh',
        recoveryStatus: 'client_reauth_required',
      });
      next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = changePasswordSchema.parse(req.body);
      const user = await changeUserPassword(
        db,
        req.auth!.user.id,
        body.currentPassword,
        body.newPassword
      );
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.auth!.user;
      if (req.auth?.jti) {
        await authProvider.logout(db, req.auth.jti);
      }
      await upsertUserPresence(db, {
        userId: user.id,
        sessionId: null,
        onlineStatus: 'offline',
        connectionStatus: 'disconnected',
      });
      const ev = await recordActivityEvent(db, {
        eventType: 'USER_LOGGED_OUT',
        userId: user.id,
        username: user.username,
        message: `${user.username} logged out`,
      });
      wsHub.emitLiveEvent(ev);
      await wsHub.broadcastPresenceSnapshot();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.auth!.user;
      const wallet = await getWalletByUserId(db, user.id);
      res.json({ user, wallet });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
