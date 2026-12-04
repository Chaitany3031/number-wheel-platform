import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PlatformServerContext } from '../apps/api/dist/app.js';

let cachedServerPromise: Promise<PlatformServerContext> | null = null;

async function getServer(): Promise<PlatformServerContext> {
  if (!cachedServerPromise) {
    const mod = await import('../apps/api/dist/app.js');
    cachedServerPromise = mod.createPlatformServer({
      autoStartEngine: false,
      serverlessSync: true,
    });
  }
  return cachedServerPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url) {
    const parsed = new URL(req.url, 'http://localhost');
    const origPath = parsed.searchParams.get('__path');
    if (origPath) {
      parsed.searchParams.delete('__path');
      const qs = parsed.searchParams.toString();
      req.url = `/api${origPath.startsWith('/') ? origPath : `/${origPath}`}${qs ? `?${qs}` : ''}`;
    }
  }
  const ctx = await getServer();
  return ctx.app(req as never, res as never);
}
