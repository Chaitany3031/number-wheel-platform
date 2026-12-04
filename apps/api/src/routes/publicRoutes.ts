import { Router } from 'express';
import type { DbClient } from '../db/dbClient.js';
import type { GameEngine } from '../modules/game/gameEngine.js';
import {
  listAdvertisements,
  listAnnouncements,
  listAuthProviders,
  getPlatformSettings,
} from '../db/platformRepo.js';
import { env } from '../config/env.js';

export function createPublicRoutes(db: DbClient, engine: GameEngine): Router {
  const router = Router();

  router.get('/health', async (_req, res, next) => {
    try {
      await db.get('SELECT 1 AS ok');
      const snap = await engine.getSnapshot();
      res.json({
        status: 'ok',
        serverNow: snap.serverNow,
        engineState: snap.config.engineState,
        roundNumber: snap.round?.roundNumber ?? null,
        roundPhase: snap.round?.status ?? null,
        onlineCount: snap.onlineCount,
        dbDriver: db.driver,
        demoSandboxMode: env.demoSandboxMode,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/public/bootstrap', async (_req, res, next) => {
    try {
      const [settings, announcements, advertisements, authProviders, snap] = await Promise.all([
        getPlatformSettings(db),
        listAnnouncements(db, true),
        listAdvertisements(db, true),
        listAuthProviders(db),
        engine.getSnapshot(),
      ]);
      res.json({
        serverNow: snap.serverNow,
        settings,
        announcements,
        advertisements,
        authProviders,
        game: {
          round: snap.round,
          config: snap.config,
          recentResults: snap.recentResults,
          onlineCount: snap.onlineCount,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
