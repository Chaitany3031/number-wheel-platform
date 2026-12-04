import crypto from 'node:crypto';
import {
  computeCommitHash,
  deriveUnbiasedIndexFromSeed,
  type GameConfig,
  type PublicGameRound,
  type RoundPhase,
} from '@wheel-platform/shared';
import { env } from '../../config/env.js';
import type { DbClient } from '../../db/dbClient.js';
import {
  createNewRound,
  getActiveOrLatestRound,
  getGameConfig,
  getPlayerPredictions,
  getRecentResults,
  settleRoundAtomic,
  toPublicRound,
  updateGameConfig,
  updateRoundPhase,
  type InternalGameRound,
} from '../../db/gameRepo.js';
import { insertAuditLog } from '../../db/platformRepo.js';
import { getWalletByUserId } from '../../db/userRepo.js';
import { recordActivityEvent } from '../../db/presenceRepo.js';
import { generateCryptographicSeedHex } from '../../utils/crypto.js';
import { healthTracker, recordApplicationLog } from '../../utils/logger.js';
import type { WsHub } from '../../websocket/wsHub.js';

export class GameEngine {
  private tickTimer: NodeJS.Timeout | null = null;
  private syncHeartbeatCounter = 0;
  private currentRound: InternalGameRound | null = null;
  private pendingWinningNumber: number | null = null;
  private pendingIsManualDemo = false;
  private isAdvancing = false;
  private isLeader = false;

  constructor(
    private readonly db: DbClient,
    private readonly wsHub: WsHub
  ) {}

  async start(): Promise<void> {
    this.isLeader = await this.db.tryAcquireEngineLock();
    if (this.isLeader) {
      await this.restoreOrInitialize();
    } else {
      this.currentRound = await getActiveOrLatestRound(this.db);
    }
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.tickTimer = setInterval(() => {
      void this.onTick();
    }, 250);
  }

  stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  async getSnapshot(userId?: string | null): Promise<{
    serverNow: number;
    round: PublicGameRound | null;
    config: GameConfig;
    recentResults: Awaited<ReturnType<typeof getRecentResults>>;
    onlineCount: number;
    myPredictions?: Awaited<ReturnType<typeof getPlayerPredictions>>;
  }> {
    const config = await getGameConfig(this.db);
    const dbLatest = await getActiveOrLatestRound(this.db);
    const latest = dbLatest ?? this.currentRound;
    if (latest && this.currentRound && latest.id === this.currentRound.id) {
      this.currentRound = {
        ...this.currentRound,
        totalPredictionsCount: latest.totalPredictionsCount,
        totalPointsStaked: latest.totalPointsStaked,
      };
    }
    const round = latest
      ? toPublicRound({
          ...latest,
          winningNumber: this.pendingWinningNumber ?? latest.winningNumber,
          isManualDemo: this.pendingIsManualDemo || latest.isManualDemo,
        })
      : null;
    return {
      serverNow: Date.now(),
      round,
      config,
      recentResults: await getRecentResults(this.db, 20),
      onlineCount: this.wsHub.getOnlineCount(),
      myPredictions: userId && round ? await getPlayerPredictions(this.db, userId, round.id) : undefined,
    };
  }

  private async restoreOrInitialize(): Promise<void> {
    const config = await getGameConfig(this.db);
    const latest = await getActiveOrLatestRound(this.db);

    if (!latest) {
      if (config.engineState === 'RUNNING') {
        await this.openNewRound('BETTING_OPEN');
      }
      return;
    }

    this.currentRound = latest;

    if (config.engineState !== 'RUNNING' || latest.status === 'PAUSED') {
      return;
    }

    if (latest.status === 'ROUND_COMPLETED') {
      if (config.autoNextRound) {
        await this.openNewRound('BETTING_OPEN');
      }
      return;
    }

    const endsAtMs = latest.phaseEndsAt ? new Date(latest.phaseEndsAt).getTime() : 0;
    if (endsAtMs > Date.now()) {
      if (latest.status === 'SPINNING' || latest.status === 'RESULT_DECLARED') {
        await this.computeOutcomeForRound(latest);
      }
      return;
    }

    if (latest.status === 'WAITING') {
      await this.transitionToBettingOpen(latest);
    } else if (
      latest.status === 'BETTING_OPEN' ||
      latest.status === 'BETTING_CLOSED' ||
      latest.status === 'SPINNING'
    ) {
      await this.computeOutcomeForRound(latest);
      await this.transitionToResultDeclared(latest);
    } else if (latest.status === 'RESULT_DECLARED') {
      await this.transitionToCompleted(latest);
    }
  }

  private async onTick(): Promise<void> {
    if (this.isAdvancing) return;
    this.isAdvancing = true;
    try {
      if (!this.isLeader) {
        this.isLeader = await this.db.tryAcquireEngineLock();
        if (this.isLeader) {
          await this.restoreOrInitialize();
        }
        return;
      }

      const config = await getGameConfig(this.db);
      this.syncHeartbeatCounter += 1;

      if (this.syncHeartbeatCounter % 4 === 0 && this.currentRound) {
        this.wsHub.broadcast({
          type: 'SYNC_TICK',
          serverNow: Date.now(),
          roundId: this.currentRound.id,
          status: this.currentRound.status,
          phaseEndsAt: this.currentRound.phaseEndsAt,
          pausedRemainingMs: this.currentRound.pausedRemainingMs,
          onlineCount: this.wsHub.getOnlineCount(),
        });
      }

      if (config.engineState !== 'RUNNING' || !this.currentRound) return;
      if (this.currentRound.status === 'PAUSED' || !this.currentRound.phaseEndsAt) return;

      const nowMs = Date.now();
      const endsMs = new Date(this.currentRound.phaseEndsAt).getTime();
      if (nowMs < endsMs) return;

      const r = this.currentRound;
      if (r.status === 'WAITING') {
        await this.transitionToBettingOpen(r);
      } else if (r.status === 'BETTING_OPEN') {
        await this.transitionToBettingClosed(r);
      } else if (r.status === 'BETTING_CLOSED') {
        await this.transitionToSpinning(r);
      } else if (r.status === 'SPINNING') {
        await this.transitionToResultDeclared(r);
      } else if (r.status === 'RESULT_DECLARED') {
        await this.transitionToCompleted(r);
      }
    } catch (err) {
      healthTracker.roundTransitionFailures += 1;
      await recordApplicationLog(this.db, {
        severity: 'error',
        errorCode: 'ENGINE_TICK_FAILURE',
        message: err instanceof Error ? err.message : 'Game engine tick error',
        component: 'game_engine',
        operation: 'onTick',
        recoveryStatus: 'retrying_next_tick',
        stackTrace: err instanceof Error ? err.stack ?? null : null,
      });
      console.error('[GameEngine tick error]', err);
    } finally {
      this.isAdvancing = false;
    }
  }

  private async openNewRound(initialStatus: 'WAITING' | 'BETTING_OPEN'): Promise<InternalGameRound> {
    const config = await getGameConfig(this.db);
    const roundId = crypto.randomUUID();
    const seed = generateCryptographicSeedHex();
    const commitHash = await computeCommitHash(seed, roundId);
    const durationSec =
      initialStatus === 'WAITING' ? config.waitingDurationSec : config.bettingDurationSec;
    const phaseEndsAt = new Date(Date.now() + durationSec * 1000).toISOString();

    const effectiveMode =
      config.resultMode === 'MANUAL_DEMO' && env.demoSandboxMode ? 'MANUAL_DEMO' : 'RANDOM_CSPRNG';

    this.pendingWinningNumber = null;
    this.pendingIsManualDemo = false;

    const round = await createNewRound(this.db, {
      id: roundId,
      status: initialStatus,
      phaseEndsAt,
      commitHash,
      secretSeed: seed,
      resultMode: effectiveMode,
    });

    this.currentRound = round;
    this.broadcastRoundState(round, config);
    const ev = await recordActivityEvent(this.db, {
      eventType: 'ROUND_OPENED',
      roundId: round.id,
      message: `Round #${round.roundNumber} opened for predictions`,
    });
    this.wsHub.emitLiveEvent(ev);
    await this.wsHub.broadcastPresenceSnapshot();
    return round;
  }

  private async transitionToBettingOpen(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    const phaseEndsAt = new Date(Date.now() + config.bettingDurationSec * 1000).toISOString();
    const updated = await updateRoundPhase(this.db, round.id, {
      status: 'BETTING_OPEN',
      phaseStartedAt: new Date().toISOString(),
      phaseEndsAt,
    });
    this.currentRound = updated;
    this.broadcastRoundState(updated, config);
    const ev = await recordActivityEvent(this.db, {
      eventType: 'ROUND_OPENED',
      roundId: updated.id,
      message: `Round #${updated.roundNumber} opened for predictions`,
    });
    this.wsHub.emitLiveEvent(ev);
    await this.wsHub.broadcastPresenceSnapshot();
  }

  private async transitionToBettingClosed(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    const phaseEndsAt = new Date(Date.now() + config.bettingCloseBufferSec * 1000).toISOString();
    const updated = await updateRoundPhase(this.db, round.id, {
      status: 'BETTING_CLOSED',
      phaseStartedAt: new Date().toISOString(),
      phaseEndsAt,
    });
    this.currentRound = updated;
    this.broadcastRoundState(updated, config);
    const ev = await recordActivityEvent(this.db, {
      eventType: 'ROUND_LOCKED',
      roundId: updated.id,
      message: `Round #${updated.roundNumber} participation locked`,
    });
    this.wsHub.emitLiveEvent(ev);
    this.wsHub.emitAdminNotification({
      title: 'Participation Locked',
      message: `Round #${updated.roundNumber} participation locked.`,
      severity: 'info',
      eventType: 'ROUND_LOCKED',
    });
  }

  private async computeOutcomeForRound(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    const latest = await getActiveOrLatestRound(this.db);
    const r = latest && latest.id === round.id ? latest : round;

    if (
      env.demoSandboxMode &&
      (r.manualOverrideNumber !== null || (r.resultMode === 'MANUAL_DEMO' && r.manualOverrideNumber !== null))
    ) {
      this.pendingWinningNumber = r.manualOverrideNumber;
      this.pendingIsManualDemo = true;
      return;
    }

    const pool = [...config.availableNumbers].sort((a, b) => a - b);
    const idx = await deriveUnbiasedIndexFromSeed(r.secretSeed, r.id, pool.length);
    this.pendingWinningNumber = pool[idx];
    this.pendingIsManualDemo = false;
  }

  private async transitionToSpinning(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    await this.computeOutcomeForRound(round);
    const phaseEndsAt = new Date(Date.now() + config.spinDurationSec * 1000).toISOString();
    const updated = await updateRoundPhase(this.db, round.id, {
      status: 'SPINNING',
      phaseStartedAt: new Date().toISOString(),
      phaseEndsAt,
    });
    updated.winningNumber = this.pendingWinningNumber;
    updated.isManualDemo = this.pendingIsManualDemo;
    this.currentRound = updated;
    this.broadcastRoundState(updated, config);
  }

  private async transitionToResultDeclared(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    if (this.pendingWinningNumber === null) {
      await this.computeOutcomeForRound(round);
    }
    const winningNumber = this.pendingWinningNumber!;
    const isManualDemo = this.pendingIsManualDemo;

    const { result, affectedUserIds } = await settleRoundAtomic(this.db, {
      roundId: round.id,
      winningNumber,
      resultMode: isManualDemo ? 'MANUAL_DEMO' : 'RANDOM_CSPRNG',
      isManualDemo,
    });

    const phaseEndsAt = new Date(Date.now() + config.resultDurationSec * 1000).toISOString();
    const updated = await updateRoundPhase(this.db, round.id, {
      status: 'RESULT_DECLARED',
      phaseStartedAt: new Date().toISOString(),
      phaseEndsAt,
    });
    updated.winningNumber = result.winningNumber;
    updated.revealSeed = result.revealSeed;
    updated.isManualDemo = result.isManualDemo;
    this.currentRound = updated;

    this.broadcastRoundState(updated, config);
    this.wsHub.broadcast({
      type: 'ROUND_RESULT',
      serverNow: Date.now(),
      result,
      recentResults: await getRecentResults(this.db, 20),
    });

    for (const uid of affectedUserIds) {
      const wallet = await getWalletByUserId(this.db, uid);
      if (wallet) {
        this.wsHub.sendToUser(uid, {
          type: 'WALLET_UPDATED',
          wallet,
          myPredictions: await getPlayerPredictions(this.db, uid, round.id),
        });
      }
    }
  }

  private async transitionToCompleted(round: InternalGameRound): Promise<void> {
    const config = await getGameConfig(this.db);
    const completed = await updateRoundPhase(this.db, round.id, {
      status: 'ROUND_COMPLETED',
      phaseStartedAt: new Date().toISOString(),
      phaseEndsAt: null,
    });
    this.currentRound = completed;
    this.pendingWinningNumber = null;
    this.pendingIsManualDemo = false;
    this.broadcastRoundState(completed, config);

    if (config.engineState === 'RUNNING' && config.autoNextRound) {
      await this.openNewRound(config.waitingDurationSec > 0 ? 'WAITING' : 'BETTING_OPEN');
    }
  }

  private broadcastRoundState(round: InternalGameRound, config: GameConfig): void {
    this.wsHub.broadcast({
      type: 'ROUND_STATE_CHANGED',
      serverNow: Date.now(),
      round: toPublicRound(round),
      config,
      onlineCount: this.wsHub.getOnlineCount(),
    });
  }

  async adminControl(
    adminId: string,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'next_round',
    ipAddress?: string
  ): Promise<{ round: PublicGameRound | null; config: GameConfig }> {
    const config = await getGameConfig(this.db);
    let updatedConfig = config;

    if (action === 'pause') {
      updatedConfig = await updateGameConfig(this.db, adminId, { engineState: 'PAUSED' }, ipAddress);
      if (this.currentRound && this.currentRound.status !== 'PAUSED' && this.currentRound.status !== 'ROUND_COMPLETED') {
        const remaining = this.currentRound.phaseEndsAt
          ? Math.max(1000, new Date(this.currentRound.phaseEndsAt).getTime() - Date.now())
          : 5000;
        this.currentRound = await updateRoundPhase(this.db, this.currentRound.id, {
          status: 'PAUSED',
          phaseEndsAt: null,
          pausedRemainingMs: remaining,
          pausedFromStatus: this.currentRound.status,
        });
      }
    } else if (action === 'stop') {
      updatedConfig = await updateGameConfig(this.db, adminId, { engineState: 'STOPPED' }, ipAddress);
      if (this.currentRound && this.currentRound.status !== 'ROUND_COMPLETED' && this.currentRound.status !== 'PAUSED') {
        const remaining = this.currentRound.phaseEndsAt
          ? Math.max(1000, new Date(this.currentRound.phaseEndsAt).getTime() - Date.now())
          : 5000;
        this.currentRound = await updateRoundPhase(this.db, this.currentRound.id, {
          status: 'PAUSED',
          phaseEndsAt: null,
          pausedRemainingMs: remaining,
          pausedFromStatus: this.currentRound.status,
        });
      }
    } else if (action === 'resume' || action === 'start') {
      updatedConfig = await updateGameConfig(this.db, adminId, { engineState: 'RUNNING' }, ipAddress);
      if (this.currentRound && this.currentRound.status === 'PAUSED') {
        const resumeStatus: RoundPhase = this.currentRound.pausedFromStatus ?? 'BETTING_OPEN';
        const remainingMs = this.currentRound.pausedRemainingMs ?? updatedConfig.bettingDurationSec * 1000;
        this.currentRound = await updateRoundPhase(this.db, this.currentRound.id, {
          status: resumeStatus,
          phaseStartedAt: new Date().toISOString(),
          phaseEndsAt: new Date(Date.now() + remainingMs).toISOString(),
          pausedRemainingMs: null,
          pausedFromStatus: null,
        });
      } else if (!this.currentRound || this.currentRound.status === 'ROUND_COMPLETED') {
        await this.openNewRound('BETTING_OPEN');
      }
    } else if (action === 'next_round') {
      updatedConfig = await updateGameConfig(this.db, adminId, { engineState: 'RUNNING' }, ipAddress);
      if (this.currentRound && this.currentRound.status !== 'ROUND_COMPLETED') {
        if (this.currentRound.status === 'SPINNING') {
          await this.transitionToResultDeclared(this.currentRound);
        }
        this.currentRound = await updateRoundPhase(this.db, this.currentRound.id, {
          status: 'ROUND_COMPLETED',
          phaseEndsAt: null,
        });
      }
      await this.openNewRound('BETTING_OPEN');
    }

    await insertAuditLog(
      this.db,
      adminId,
      `GAME_CONTROL_${action.toUpperCase()}`,
      'game_engine',
      this.currentRound?.id ?? null,
      `Admin executed ${action}`,
      { action },
      ipAddress
    );

    if (this.currentRound) {
      this.broadcastRoundState(this.currentRound, updatedConfig);
    }

    return {
      round: this.currentRound ? toPublicRound(this.currentRound) : null,
      config: updatedConfig,
    };
  }
}
