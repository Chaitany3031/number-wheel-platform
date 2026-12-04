import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { loginSchema, registerSchema } from '@wheel-platform/shared';
import type { IAuthProvider } from '../modules/auth/provider.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { getWalletByUserId } from '../db/userRepo.js';

export function createAuthRoutes(
  db: DatabaseSync,
  authProvider: IAuthProvider,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>['requireAuth']
): Router {
  const router = Router();
  const authLimiter = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'auth' });

  router.post('/register', authLimiter, async (req, res, next) => {
    try {
      const body = registerSchema.parse(req.body);
      const result = await authProvider.register(db, body, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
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
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.auth?.jti) {
        await authProvider.logout(db, req.auth.jti);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.auth!.user;
    const wallet = getWalletByUserId(db, user.id);
    res.json({ user, wallet });
  });

  return router;
}
