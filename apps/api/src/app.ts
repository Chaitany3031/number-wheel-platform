import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import type { DatabaseSync } from 'node:sqlite';
import { env } from './config/env.js';
import { getDb, seedInitialData } from './db/database.js';
import { createAuthProvider } from './modules/auth/provider.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { errorHandler } from './middleware/errorHandler.js';
import { WsHub } from './websocket/wsHub.js';
import { GameEngine } from './modules/game/gameEngine.js';
import { createPublicRoutes } from './routes/publicRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createGameRoutes } from './routes/gameRoutes.js';
import { createAdminRoutes } from './routes/adminRoutes.js';

export interface PlatformServerContext {
  app: express.Express;
  server: http.Server;
  db: DatabaseSync;
  engine: GameEngine;
  wsHub: WsHub;
  shutdown: () => Promise<void>;
}

export async function createPlatformServer(opts?: {
  db?: DatabaseSync;
  autoStartEngine?: boolean;
  serverlessSync?: boolean;
}): Promise<PlatformServerContext> {
  const db = opts?.db ?? getDb();
  await seedInitialData(db);

  const authProvider = createAuthProvider();
  const middleware = createAuthMiddleware(db, authProvider);
  const wsHub = new WsHub();
  const engine = new GameEngine(db, wsHub);

  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (!origin) return callback(null, { origin: true, credentials: true });

      // Always allow same-origin requests (e.g. browser POST from the deployed host itself)
      if (host && (origin === `https://${host}` || origin === `http://${host}`)) {
        return callback(null, { origin: true, credentials: true });
      }
      if (env.corsOrigin.includes('*') || env.corsOrigin.includes(origin)) {
        return callback(null, { origin: true, credentials: true });
      }
      // Support wildcard origin entries such as https://*.vercel.app
      for (const allowed of env.corsOrigin) {
        if (allowed.includes('*')) {
          const regex = new RegExp(
            '^' + allowed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*') + '$'
          );
          if (regex.test(origin)) return callback(null, { origin: true, credentials: true });
        }
      }
      // Allow localhost / 127.0.0.1 dev ports seamlessly
      if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, { origin: true, credentials: true });
      }
      return callback(new Error('Origin not allowed by CORS'));
    })
  );
  app.use(express.json({ limit: '256kb' }));

  if (opts?.serverlessSync) {
    app.use('/api', async (_req, _res, next) => {
      try {
        await engine.syncClock();
        next();
      } catch (err) {
        next(err);
      }
    });
  }

  app.use('/api', createPublicRoutes(db, engine));
  app.use('/api/auth', createAuthRoutes(db, authProvider, middleware.requireAuth));
  app.use('/api', createGameRoutes(db, engine, wsHub, middleware));
  app.use('/api/admin', createAdminRoutes(db, engine, wsHub, middleware));

  // Serve built SPA bundle if present (allows Railway URL to act as a full-stack fallback)
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDistDir = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(path.join(webDistDir, 'index.html'))) {
    app.use(express.static(webDistDir));
    app.get(/^(?!\/api\/|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  const server = http.createServer(app);
  wsHub.attach(server, db, authProvider, (client) => {
    const snap = engine.getSnapshot(client.userId);
    client.send({
      type: 'WELCOME',
      serverNow: snap.serverNow,
      round: snap.round,
      config: snap.config,
      recentResults: snap.recentResults,
      onlineCount: snap.onlineCount,
      myPredictions: snap.myPredictions,
    });
  });

  if (opts?.autoStartEngine !== false) {
    await engine.start();
  }

  const shutdown = async () => {
    engine.stop();
    wsHub.close();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  };

  return { app, server, db, engine, wsHub, shutdown };
}
