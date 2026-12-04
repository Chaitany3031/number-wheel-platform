import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPlatformServer, type PlatformServerContext } from '../apps/api/dist/app.js';

let cachedServerPromise: Promise<PlatformServerContext> | null = null;

function getServer(): Promise<PlatformServerContext> {
  if (!cachedServerPromise) {
    cachedServerPromise = createPlatformServer({
      autoStartEngine: false,
      serverlessSync: true,
    });
  }
  return cachedServerPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const ctx = await getServer();
  return ctx.app(req as never, res as never);
}
