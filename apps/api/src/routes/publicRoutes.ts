import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { GameEngine } from '../modules/game/gameEngine.js';
import {
  listAdvertisements,
  listAnnouncements,
  listAuthProviders,
  getPlatformSettings,
} from '../db/platformRepo.js';
import { env } from '../config/env.js';

export function createPublicRoutes(db: DatabaseSync, engine: GameEngine): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const snap = engine.getSnapshot();
    res.json({
      status: 'ok',
      serverNow: snap.serverNow,
      engineState: snap.config.engineState,
      roundNumber: snap.round?.roundNumber ?? null,
      roundPhase: snap.round?.status ?? null,
      onlineCount: snap.onlineCount,
      dbDriver: env.dbDriver,
      demoSandboxMode: env.demoSandboxMode,
    });
  });

  router.get('/public/bootstrap', (_req, res) => {
    const snap = engine.getSnapshot();
    res.json({
      serverNow: snap.serverNow,
      settings: getPlatformSettings(db),
      announcements: listAnnouncements(db, true),
      advertisements: listAdvertisements(db, true),
      authProviders: listAuthProviders(db),
      game: {
        round: snap.round,
        config: snap.config,
        recentResults: snap.recentResults,
        onlineCount: snap.onlineCount,
      },
    });
  });

  return router;
}
