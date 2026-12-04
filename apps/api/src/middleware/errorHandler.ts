import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { DbClient } from '../db/dbClient.js';
import { AppError } from '../db/userRepo.js';
import { healthTracker, recordApplicationLog } from '../utils/logger.js';
import type { RequestWithId } from './requestId.js';
import type { AuthenticatedRequest } from './auth.js';

export function createErrorHandler(db: DbClient) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const reqId = (req as RequestWithId).requestId ?? null;
    const userId = (req as AuthenticatedRequest).auth?.user.id ?? null;
    const operation = `${req.method} ${req.path}`;

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        healthTracker.failedApiRequests += 1;
      }
      if (err.code === 'SESSION_INVALID' || err.statusCode >= 500) {
        void recordApplicationLog(db, {
          severity: err.statusCode >= 500 ? 'error' : 'warn',
          errorCode: err.code,
          message: err.message,
          requestId: reqId,
          userId,
          component: 'api',
          operation,
          recoveryStatus: 'handled_app_error',
        });
      }
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          requestId: reqId,
        },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.errors.map((e) => `${e.path.join('.') || 'field'}: ${e.message}`).join('; '),
          issues: err.errors,
          requestId: reqId,
        },
      });
      return;
    }

    healthTracker.failedApiRequests += 1;
    const msg = err instanceof Error ? err.message : 'An unexpected server error occurred';
    if (/sqlite|postgres|database|sql/i.test(msg)) {
      healthTracker.failedDbOperations += 1;
    }
    void recordApplicationLog(db, {
      severity: 'error',
      errorCode: 'INTERNAL_ERROR',
      message: msg,
      requestId: reqId,
      userId,
      component: 'api',
      operation,
      recoveryStatus: 'unhandled_exception',
      stackTrace: err instanceof Error ? err.stack ?? null : null,
    });

    console.error('[API Error]', reqId, err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred',
        requestId: reqId,
      },
    });
  };
}
