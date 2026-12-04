import type { NextFunction, Request, Response } from 'express';
import type { UserProfile } from '@wheel-platform/shared';
import type { DbClient } from '../db/dbClient.js';
import type { IAuthProvider } from '../modules/auth/provider.js';
import { AppError, getUserById } from '../db/userRepo.js';
import { verifyPassword } from '../utils/crypto.js';

export interface AuthenticatedRequest extends Request {
  auth?: {
    user: UserProfile;
    jti: string;
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim() || null;
}

export function createAuthMiddleware(db: DbClient, authProvider: IAuthProvider) {
  const requireAuth = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }
      const verified = await authProvider.verifyToken(db, token);
      if (!verified) {
        throw new AppError(401, 'SESSION_INVALID', 'Session expired or revoked');
      }
      req.auth = verified;
      next();
    } catch (err) {
      next(err);
    }
  };

  const optionalAuth = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        const verified = await authProvider.verifyToken(db, token);
        if (verified) {
          req.auth = verified;
        }
      }
      next();
    } catch {
      next();
    }
  };

  const requireSuperAdmin = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    await requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (req.auth?.user.role !== 'super_admin') {
        return next(new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Super Admin privileges required'));
      }
      next();
    });
  };

  const assertAdminReauth = async (userId: string, reauthPassword: string): Promise<void> => {
    const record = await getUserById(db, userId);
    if (!record || !record.passwordHash || !verifyPassword(reauthPassword, record.passwordHash)) {
      throw new AppError(401, 'REAUTH_FAILED', 'Super Admin re-authentication password is incorrect');
    }
  };

  return { requireAuth, optionalAuth, requireSuperAdmin, assertAdminReauth };
}
