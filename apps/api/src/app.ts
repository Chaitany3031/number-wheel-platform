import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import type { DbClient } from './db/dbClient.js';
import { getDb, seedInitialData } from './db/database.js';
import { createAuthProvider } from './modules/auth/provider.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { WsHub } from './websocket/wsHub.js';
import { GameEngine } from './modules/game/gameEngine.js';
import { createPublicRoutes } from './routes/publicRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createGameRoutes } from './routes/gameRoutes.js';
import { createAdminRoutes } from './routes/adminRoutes.js';

export interface PlatformServerContext {
  app: express.Express;
  server: http.Server;
  db: DbClient;
  engine: GameEngine;
  wsHub: WsHub;
  shutdown: () => Promise<void>;
}

export async function createPlatformServer(opts?: {
  db?: DbClient;
  autoStartEngine?: boolean;
}): Promise<PlatformServerContext> {
  const db = opts?.db ?? getDb();
  await seedInitialData(db);

  const authProvider = createAuthProvider();
  const middleware = createAuthMiddleware(db, authProvider);
  const wsHub = new WsHub();
  const engine = new GameEngine(db, wsHub);

  const app = express();
  app.disable('x-powered-by');
  app.use(requestIdMiddleware);
  app.use(securityHeaders);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (env.corsOrigin.includes('*') || env.corsOrigin.includes(origin)) {
          return callback(null, true);
        }
        if (/^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)) {
          return callback(null, true);
        }
        if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '256kb' }));

  app.use('/api', createPublicRoutes(db, engine));
  app.use('/api/auth', createAuthRoutes(db, authProvider, wsHub, middleware.requireAuth));
  app.use('/api', createGameRoutes(db, engine, wsHub, middleware));
  app.use('/api/admin', createAdminRoutes(db, engine, wsHub, middleware));

  app.use(createErrorHandler(db));

  const server = http.createServer(app);
  wsHub.attach(server, db, authProvider, async (client) => {
    const snap = await engine.getSnapshot(client.userId);
    client.send({
      type: 'WELCOME',
      serverNow: snap.serverNow,
      round: snap.round,
      config: snap.config,
      recentResults: snap.recentResults,
      onlineCount: snap.onlineCount,
      myPredictions: snap.myPredictions,
      canParticipate: client.canParticipate,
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
