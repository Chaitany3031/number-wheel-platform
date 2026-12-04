import type { NextFunction, Request, Response } from 'express';

interface BucketEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(opts: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, BucketEntry>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${opts.keyPrefix}:${ip}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }

    existing.count += 1;
    if (existing.count > opts.max) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: `Too many requests. Please wait ${retryAfterSec}s before trying again.`,
        },
      });
    }
    next();
  };
}
