import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  GameConfig,
  GameResultRecord,
  PlayerPrediction,
  PublicGameRound,
  ResultMode,
  RoundPhase,
} from '@wheel-platform/shared';
import { env } from '../config/env.js';
import { withTransaction } from './database.js';
import { AppError, getWalletByUserId } from './userRepo.js';

export interface InternalGameRound extends PublicGameRound {
  secretSeed: string;
  pausedFromStatus: RoundPhase | null;
  manualOverrideNumber: number | null;
  manualOverrideBy: string | null;
}

export function getGameConfig(db: DatabaseSync): GameConfig {
  const row = db.prepare('SELECT * FROM game_configurations LIMIT 1').get() as Record<string, unknown>;
  return {
    id: String(row.id),
    gameKey: String(row.game_key),
    gameTitle: String(row.game_title),
    availableNumbers: JSON.parse(String(row.available_numbers_json)) as number[],
    roundDurationSec: Number(row.round_duration_sec),
    bettingDurationSec: Number(row.betting_duration_sec),
    bettingCloseBufferSec: Number(row.betting_close_buffer_sec),
    spinDurationSec: Number(row.spin_duration_sec),
    resultDurationSec: Number(row.result_duration_sec),
    waitingDurationSec: Number(row.waiting_duration_sec),
    minPoints: Number(row.min_points),
    maxPoints: Number(row.max_points),
    defaultPoints: Number(row.default_points),
    maxSelectionsPerRound: Number(row.max_selections_per_round),
    allowMultipleNumbers: Boolean(row.allow_multiple_numbers),
    allowEditBeforeClose: Boolean(row.allow_edit_before_close),
    autoNextRound: Boolean(row.auto_next_round),
    payoutMultiplier: Number(row.payout_multiplier),
    resultMode: (row.result_mode as ResultMode) ?? 'RANDOM_CSPRNG',
    engineState: (row.engine_state as GameConfig['engineState']) ?? 'RUNNING',
    initialDemoPoints: Number(row.initial_demo_points),
    registrationBonusPoints: Number(row.registration_bonus_points),
    dailyAllowancePoints: Number(row.daily_allowance_points),
    promotionalBonusPoints: Number(row.promotional_bonus_points),
    maxWalletCap: Number(row.max_wallet_cap),
    demoSandboxEnabled: env.demoSandboxMode,
  };
}

export function updateGameConfig(
  db: DatabaseSync,
  adminId: string,
  patch: Partial<{
    gameTitle: string;
    availableNumbers: number[];
    roundDurationSec: number;
    bettingDurationSec: number;
    bettingCloseBufferSec: number;
    spinDurationSec: number;
    resultDurationSec: number;
    waitingDurationSec: number;
    minPoints: number;
    maxPoints: number;
    defaultPoints: number;
    maxSelectionsPerRound: number;
    allowMultipleNumbers: boolean;
    allowEditBeforeClose: boolean;
    autoNextRound: boolean;
    payoutMultiplier: number;
    resultMode: ResultMode;
    engineState: GameConfig['engineState'];
    initialDemoPoints: number;
    registrationBonusPoints: number;
    dailyAllowancePoints: number;
    promotionalBonusPoints: number;
    maxWalletCap: number;
  }>,
  ipAddress?: string
): GameConfig {
  return withTransaction(db, () => {
    const current = getGameConfig(db);
    if (patch.resultMode === 'MANUAL_DEMO' && !env.demoSandboxMode) {
      throw new AppError(
        403,
        'MANUAL_MODE_PROHIBITED',
        'Manual demo result mode is strictly disabled outside an isolated demo sandbox'
      );
    }

    const nextMin = patch.minPoints ?? current.minPoints;
    const nextMax = patch.maxPoints ?? current.maxPoints;
    const nextDefault = patch.defaultPoints ?? current.defaultPoints;
    if (nextMin > nextMax) {
      throw new AppError(400, 'INVALID_LIMITS', 'Minimum points cannot exceed maximum points');
    }
    if (nextDefault < nextMin || nextDefault > nextMax) {
      throw new AppError(400, 'INVALID_DEFAULT', 'Default points must fall between min and max points');
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE game_configurations SET
        game_title = ?,
        available_numbers_json = ?,
        round_duration_sec = ?,
        betting_duration_sec = ?,
        betting_close_buffer_sec = ?,
        spin_duration_sec = ?,
        result_duration_sec = ?,
        waiting_duration_sec = ?,
        min_points = ?,
        max_points = ?,
        default_points = ?,
        max_selections_per_round = ?,
        allow_multiple_numbers = ?,
        allow_edit_before_close = ?,
        auto_next_round = ?,
        payout_multiplier = ?,
        result_mode = ?,
        engine_state = ?,
        initial_demo_points = ?,
        registration_bonus_points = ?,
        daily_allowance_points = ?,
        promotional_bonus_points = ?,
        max_wallet_cap = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      patch.gameTitle ?? current.gameTitle,
      JSON.stringify(patch.availableNumbers ?? current.availableNumbers),
      patch.roundDurationSec ?? current.roundDurationSec,
      patch.bettingDurationSec ?? current.bettingDurationSec,
      patch.bettingCloseBufferSec ?? current.bettingCloseBufferSec,
      patch.spinDurationSec ?? current.spinDurationSec,
      patch.resultDurationSec ?? current.resultDurationSec,
      patch.waitingDurationSec ?? current.waitingDurationSec,
      nextMin,
      nextMax,
      nextDefault,
      patch.maxSelectionsPerRound ?? current.maxSelectionsPerRound,
      (patch.allowMultipleNumbers ?? current.allowMultipleNumbers) ? 1 : 0,
      (patch.allowEditBeforeClose ?? current.allowEditBeforeClose) ? 1 : 0,
      (patch.autoNextRound ?? current.autoNextRound) ? 1 : 0,
      patch.payoutMultiplier ?? current.payoutMultiplier,
      patch.resultMode ?? current.resultMode,
      patch.engineState ?? current.engineState,
      patch.initialDemoPoints ?? current.initialDemoPoints,
      patch.registrationBonusPoints ?? current.registrationBonusPoints,
      patch.dailyAllowancePoints ?? current.dailyAllowancePoints,
      patch.promotionalBonusPoints ?? current.promotionalBonusPoints,
      patch.maxWalletCap ?? current.maxWalletCap,
      now,
      current.id
    );

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'GAME_CONFIG_UPDATED', 'game_configuration', ?, 'Updated game rules/timer configuration', ?, ?, ?)
    `).run(crypto.randomUUID(), adminId, current.id, JSON.stringify(patch), ipAddress ?? null, now);

    return getGameConfig(db);
  });
}

function mapRound(row: Record<string, unknown>, resultRow?: { winning_number: number; reveal_seed: string }): InternalGameRound {
  return {
    id: String(row.id),
    roundNumber: Number(row.round_number),
    status: row.status as RoundPhase,
    phaseStartedAt: String(row.phase_started_at),
    phaseEndsAt: row.phase_ends_at ? String(row.phase_ends_at) : null,
    pausedRemainingMs: row.paused_remaining_ms !== null && row.paused_remaining_ms !== undefined ? Number(row.paused_remaining_ms) : null,
    pausedFromStatus: row.paused_from_status ? (row.paused_from_status as RoundPhase) : null,
    commitHash: String(row.commit_hash),
    secretSeed: String(row.secret_seed),
    algorithmVersion: String(row.algorithm_version),
    resultMode: row.result_mode as ResultMode,
    isManualDemo: Boolean(row.is_manual_demo),
    manualOverrideNumber:
      row.manual_override_number !== null && row.manual_override_number !== undefined
        ? Number(row.manual_override_number)
        : null,
    manualOverrideBy: row.manual_override_by ? String(row.manual_override_by) : null,
    totalPredictionsCount: Number(row.total_predictions_count),
    totalPointsStaked: Number(row.total_points_staked),
    winningNumber: resultRow ? resultRow.winning_number : null,
    revealSeed: resultRow ? resultRow.reveal_seed : null,
  };
}

export function toPublicRound(round: InternalGameRound): PublicGameRound {
  const showSeed = round.status === 'RESULT_DECLARED' || round.status === 'ROUND_COMPLETED';
  const showWinner = round.status === 'SPINNING' || showSeed;
  return {
    id: round.id,
    roundNumber: round.roundNumber,
    status: round.status,
    phaseStartedAt: round.phaseStartedAt,
    phaseEndsAt: round.phaseEndsAt,
    pausedRemainingMs: round.pausedRemainingMs,
    commitHash: round.commitHash,
    algorithmVersion: round.algorithmVersion,
    resultMode: round.resultMode,
    isManualDemo: round.isManualDemo,
    totalPredictionsCount: round.totalPredictionsCount,
    totalPointsStaked: round.totalPointsStaked,
    winningNumber: showWinner ? (round.winningNumber ?? null) : null,
    revealSeed: showSeed ? (round.revealSeed ?? null) : null,
  };
}

export function getActiveOrLatestRound(db: DatabaseSync): InternalGameRound | null {
  const row = db
    .prepare(`SELECT * FROM game_rounds ORDER BY round_number DESC LIMIT 1`)
    .get() as Record<string, unknown> | undefined;
  if (!row) return null;

  const resultRow = db
    .prepare('SELECT winning_number, reveal_seed FROM game_results WHERE round_id = ?')
    .get(String(row.id)) as { winning_number: number; reveal_seed: string } | undefined;

  return mapRound(row, resultRow);
}

export function getRecentResults(db: DatabaseSync, limit = 20): GameResultRecord[] {
  const rows = db
    .prepare('SELECT * FROM game_results ORDER BY round_number DESC LIMIT ?')
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    roundId: String(r.round_id),
    roundNumber: Number(r.round_number),
    winningNumber: Number(r.winning_number),
    resultMode: r.result_mode as ResultMode,
    isManualDemo: Boolean(r.is_manual_demo),
    algorithmVersion: String(r.algorithm_version),
    commitHash: String(r.commit_hash),
    revealSeed: String(r.reveal_seed),
    totalStaked: Number(r.total_staked),
    totalPayout: Number(r.total_payout),
    winnersCount: Number(r.winners_count),
    generatedAt: String(r.generated_at),
  }));
}

export function createNewRound(
  db: DatabaseSync,
  input: {
    id: string;
    status: RoundPhase;
    phaseEndsAt: string | null;
    commitHash: string;
    secretSeed: string;
    resultMode: ResultMode;
  }
): InternalGameRound {
  return withTransaction(db, () => {
    const last = db.prepare('SELECT MAX(round_number) AS max_num FROM game_rounds').get() as {
      max_num: number | null;
    };
    const nextNum = (last.max_num ?? 0) + 1;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO game_rounds (
        id, round_number, status, phase_started_at, phase_ends_at,
        commit_hash, secret_seed, algorithm_version, result_mode, is_manual_demo,
        total_predictions_count, total_points_staked, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'HMAC-SHA256-UNBIASED-V1', ?, ?, 0, 0, ?, ?)
    `).run(
      input.id,
      nextNum,
      input.status,
      now,
      input.phaseEndsAt,
      input.commitHash,
      input.secretSeed,
      input.resultMode,
      input.resultMode === 'MANUAL_DEMO' ? 1 : 0,
      now,
      now
    );

    const row = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(input.id) as Record<string, unknown>;
    return mapRound(row);
  });
}

export function updateRoundPhase(
  db: DatabaseSync,
  roundId: string,
  fields: {
    status: RoundPhase;
    phaseStartedAt?: string;
    phaseEndsAt?: string | null;
    pausedRemainingMs?: number | null;
    pausedFromStatus?: RoundPhase | null;
  }
): InternalGameRound {
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE game_rounds SET
      status = ?,
      phase_started_at = COALESCE(?, phase_started_at),
      phase_ends_at = ?,
      paused_remaining_ms = ?,
      paused_from_status = ?,
      updated_at = ?
    WHERE id = ?
  `).run(
    fields.status,
    fields.phaseStartedAt ?? null,
    fields.phaseEndsAt ?? null,
    fields.pausedRemainingMs ?? null,
    fields.pausedFromStatus ?? null,
    now,
    roundId
  );

  const row = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(roundId) as Record<string, unknown>;
  const resultRow = db
    .prepare('SELECT winning_number, reveal_seed FROM game_results WHERE round_id = ?')
    .get(roundId) as { winning_number: number; reveal_seed: string } | undefined;
  return mapRound(row, resultRow);
}

export function setManualOverrideOnRound(
  db: DatabaseSync,
  input: { roundId: string; adminId: string; winningNumber: number; reason: string; ipAddress?: string }
): InternalGameRound {
  if (!env.demoSandboxMode) {
    throw new AppError(403, 'DEMO_SANDBOX_REQUIRED', 'Manual overrides require DEMO_SANDBOX_MODE=true');
  }
  return withTransaction(db, () => {
    const row = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(input.roundId) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new AppError(404, 'ROUND_NOT_FOUND', 'Round not found');
    const status = String(row.status);
    if (status === 'SPINNING' || status === 'RESULT_DECLARED' || status === 'ROUND_COMPLETED') {
      throw new AppError(409, 'TOO_LATE_TO_OVERRIDE', 'Manual override must be set before wheel spin begins');
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE game_rounds
      SET result_mode = 'MANUAL_DEMO',
          is_manual_demo = 1,
          manual_override_number = ?,
          manual_override_by = ?,
          updated_at = ?
      WHERE id = ?
    `).run(input.winningNumber, input.adminId, now, input.roundId);

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'MANUAL_DEMO_RESULT_SET', 'game_round', ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.adminId,
      input.roundId,
      input.reason,
      JSON.stringify({ roundNumber: row.round_number, winningNumber: input.winningNumber }),
      input.ipAddress ?? null,
      now
    );

    const updated = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(input.roundId) as Record<string, unknown>;
    return mapRound(updated);
  });
}

export function submitPredictionAtomic(
  db: DatabaseSync,
  input: {
    userId: string;
    roundId: string;
    selectedNumber: number;
    pointsStaked: number;
    idempotencyKey: string;
  }
): {
  prediction: PlayerPrediction;
  wallet: NonNullable<ReturnType<typeof getWalletByUserId>>;
  roundTotals: { totalPredictionsCount: number; totalPointsStaked: number };
  duplicate: boolean;
} {
  return withTransaction(db, () => {
    // Idempotency check
    const existingIdem = db
      .prepare('SELECT * FROM player_predictions WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as Record<string, unknown> | undefined;
    if (existingIdem) {
      const round = db
        .prepare('SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?')
        .get(input.roundId) as { total_predictions_count: number; total_points_staked: number };
      return {
        prediction: mapPrediction(existingIdem),
        wallet: getWalletByUserId(db, input.userId)!,
        roundTotals: {
          totalPredictionsCount: round.total_predictions_count,
          totalPointsStaked: round.total_points_staked,
        },
        duplicate: true,
      };
    }

    const cfg = getGameConfig(db);
    if (!cfg.availableNumbers.includes(input.selectedNumber)) {
      throw new AppError(400, 'NUMBER_DISABLED', `Number ${input.selectedNumber} is not enabled in this round`);
    }
    if (input.pointsStaked < cfg.minPoints || input.pointsStaked > cfg.maxPoints) {
      throw new AppError(
        400,
        'POINTS_OUT_OF_RANGE',
        `Demo points must be between ${cfg.minPoints} and ${cfg.maxPoints}`
      );
    }

    const round = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(input.roundId) as
      | Record<string, unknown>
      | undefined;
    if (!round) throw new AppError(404, 'ROUND_NOT_FOUND', 'Round not found');
    if (round.status !== 'BETTING_OPEN') {
      throw new AppError(409, 'BETTING_CLOSED', 'Predictions are closed for this round');
    }
    if (round.phase_ends_at && new Date(String(round.phase_ends_at)).getTime() <= Date.now()) {
      throw new AppError(409, 'BETTING_EXPIRED', 'Prediction window has expired');
    }

    const wallet = db
      .prepare('SELECT balance FROM virtual_point_wallets WHERE user_id = ?')
      .get(input.userId) as { balance: number } | undefined;
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');

    const existingForNumber = db
      .prepare("SELECT * FROM player_predictions WHERE round_id = ? AND user_id = ? AND selected_number = ? AND status = 'PENDING'")
      .get(input.roundId, input.userId, input.selectedNumber) as Record<string, unknown> | undefined;

    const activeSelections = db
      .prepare("SELECT COUNT(*) as cnt FROM player_predictions WHERE round_id = ? AND user_id = ? AND status = 'PENDING'")
      .get(input.roundId, input.userId) as { cnt: number };

    const now = new Date().toISOString();

    if (existingForNumber) {
      if (!cfg.allowEditBeforeClose) {
        throw new AppError(409, 'EDIT_DISABLED', 'Editing an existing prediction is disabled');
      }
      const prevStake = Number(existingForNumber.points_staked);
      const delta = input.pointsStaked - prevStake;
      if (delta === 0) {
        return {
          prediction: mapPrediction(existingForNumber),
          wallet: getWalletByUserId(db, input.userId)!,
          roundTotals: {
            totalPredictionsCount: Number(round.total_predictions_count),
            totalPointsStaked: Number(round.total_points_staked),
          },
          duplicate: false,
        };
      }
      if (delta > wallet.balance) {
        throw new AppError(400, 'INSUFFICIENT_POINTS', 'Insufficient virtual demo points');
      }
      const balanceAfter = wallet.balance - delta;
      db.prepare(`
        UPDATE virtual_point_wallets
        SET balance = ?, total_staked = total_staked + ?, updated_at = ?
        WHERE user_id = ?
      `).run(balanceAfter, delta, now, input.userId);

      db.prepare(`
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        input.userId,
        delta > 0 ? 'PREDICTION_STAKE' : 'PREDICTION_REFUND',
        -delta,
        wallet.balance,
        balanceAfter,
        `Updated prediction on #${input.selectedNumber} (Round #${round.round_number})`,
        String(existingForNumber.id),
        input.idempotencyKey,
        now
      );

      db.prepare('UPDATE player_predictions SET points_staked = ?, updated_at = ? WHERE id = ?').run(
        input.pointsStaked,
        now,
        String(existingForNumber.id)
      );
      db.prepare('UPDATE game_rounds SET total_points_staked = total_points_staked + ?, updated_at = ? WHERE id = ?').run(
        delta,
        now,
        input.roundId
      );

      const updatedPred = db
        .prepare('SELECT * FROM player_predictions WHERE id = ?')
        .get(String(existingForNumber.id)) as Record<string, unknown>;
      const updatedRound = db
        .prepare('SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?')
        .get(input.roundId) as { total_predictions_count: number; total_points_staked: number };

      return {
        prediction: mapPrediction(updatedPred),
        wallet: getWalletByUserId(db, input.userId)!,
        roundTotals: {
          totalPredictionsCount: updatedRound.total_predictions_count,
          totalPointsStaked: updatedRound.total_points_staked,
        },
        duplicate: false,
      };
    }

    // New selection on this number
    if (!cfg.allowMultipleNumbers && activeSelections.cnt >= 1) {
      throw new AppError(409, 'SINGLE_NUMBER_ONLY', 'Only one number selection per round is allowed');
    }
    if (activeSelections.cnt >= cfg.maxSelectionsPerRound) {
      throw new AppError(
        409,
        'MAX_SELECTIONS_REACHED',
        `Maximum ${cfg.maxSelectionsPerRound} number selections allowed per round`
      );
    }
    if (input.pointsStaked > wallet.balance) {
      throw new AppError(400, 'INSUFFICIENT_POINTS', 'Insufficient virtual demo points');
    }

    // Clean up any previously cancelled row on the same (round_id, user_id, selected_number)
    db.prepare(
      "DELETE FROM player_predictions WHERE round_id = ? AND user_id = ? AND selected_number = ? AND status = 'CANCELLED'"
    ).run(input.roundId, input.userId, input.selectedNumber);

    const predId = crypto.randomUUID();
    const balanceAfter = wallet.balance - input.pointsStaked;

    db.prepare(`
      UPDATE virtual_point_wallets
      SET balance = ?, total_staked = total_staked + ?, updated_at = ?
      WHERE user_id = ?
    `).run(balanceAfter, input.pointsStaked, now, input.userId);

    db.prepare(`
      INSERT INTO player_predictions (
        id, round_id, user_id, selected_number, points_staked, payout_points, status, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?, ?)
    `).run(predId, input.roundId, input.userId, input.selectedNumber, input.pointsStaked, input.idempotencyKey, now, now);

    db.prepare(`
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, idempotency_key, created_at
      ) VALUES (?, ?, 'PREDICTION_STAKE', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.userId,
      -input.pointsStaked,
      wallet.balance,
      balanceAfter,
      `Demo prediction on #${input.selectedNumber} (Round #${round.round_number})`,
      predId,
      input.idempotencyKey,
      now
    );

    db.prepare(`
      UPDATE game_rounds
      SET total_predictions_count = total_predictions_count + 1,
          total_points_staked = total_points_staked + ?,
          updated_at = ?
      WHERE id = ?
    `).run(input.pointsStaked, now, input.roundId);

    const createdPred = db.prepare('SELECT * FROM player_predictions WHERE id = ?').get(predId) as Record<
      string,
      unknown
    >;
    const updatedRound = db
      .prepare('SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?')
      .get(input.roundId) as { total_predictions_count: number; total_points_staked: number };

    return {
      prediction: mapPrediction(createdPred),
      wallet: getWalletByUserId(db, input.userId)!,
      roundTotals: {
        totalPredictionsCount: updatedRound.total_predictions_count,
        totalPointsStaked: updatedRound.total_points_staked,
      },
      duplicate: false,
    };
  });
}

export function cancelPredictionAtomic(
  db: DatabaseSync,
  userId: string,
  predictionId: string
): { wallet: NonNullable<ReturnType<typeof getWalletByUserId>>; roundId: string } {
  return withTransaction(db, () => {
    const cfg = getGameConfig(db);
    if (!cfg.allowEditBeforeClose) {
      throw new AppError(403, 'EDIT_DISABLED', 'Cancelling predictions is disabled by admin');
    }

    const pred = db
      .prepare('SELECT * FROM player_predictions WHERE id = ? AND user_id = ?')
      .get(predictionId, userId) as Record<string, unknown> | undefined;
    if (!pred) throw new AppError(404, 'PREDICTION_NOT_FOUND', 'Prediction not found');
    if (pred.status !== 'PENDING') {
      throw new AppError(409, 'CANNOT_CANCEL', 'Only pending predictions can be cancelled');
    }

    const round = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(String(pred.round_id)) as Record<
      string,
      unknown
    >;
    if (round.status !== 'BETTING_OPEN') {
      throw new AppError(409, 'BETTING_CLOSED', 'Cannot cancel after betting closes');
    }

    const wallet = db
      .prepare('SELECT balance FROM virtual_point_wallets WHERE user_id = ?')
      .get(userId) as { balance: number };
    const refund = Number(pred.points_staked);
    const after = wallet.balance + refund;
    const now = new Date().toISOString();

    db.prepare("UPDATE player_predictions SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, predictionId);
    db.prepare(
      'UPDATE virtual_point_wallets SET balance = ?, total_staked = MAX(0, total_staked - ?), updated_at = ? WHERE user_id = ?'
    ).run(after, refund, now, userId);

    db.prepare(`
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, created_at
      ) VALUES (?, ?, 'PREDICTION_REFUND', ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      userId,
      refund,
      wallet.balance,
      after,
      `Cancelled prediction on #${pred.selected_number} (Round #${round.round_number})`,
      predictionId,
      now
    );

    db.prepare(`
      UPDATE game_rounds
      SET total_predictions_count = MAX(0, total_predictions_count - 1),
          total_points_staked = MAX(0, total_points_staked - ?),
          updated_at = ?
      WHERE id = ?
    `).run(refund, now, String(round.id));

    return { wallet: getWalletByUserId(db, userId)!, roundId: String(round.id) };
  });
}

export function settleRoundAtomic(
  db: DatabaseSync,
  input: {
    roundId: string;
    winningNumber: number;
    resultMode: ResultMode;
    isManualDemo: boolean;
  }
): { result: GameResultRecord; affectedUserIds: string[] } {
  return withTransaction(db, () => {
    const existingResult = db.prepare('SELECT * FROM game_results WHERE round_id = ?').get(input.roundId) as
      | Record<string, unknown>
      | undefined;

    if (existingResult) {
      return {
        result: {
          id: String(existingResult.id),
          roundId: String(existingResult.round_id),
          roundNumber: Number(existingResult.round_number),
          winningNumber: Number(existingResult.winning_number),
          resultMode: existingResult.result_mode as ResultMode,
          isManualDemo: Boolean(existingResult.is_manual_demo),
          algorithmVersion: String(existingResult.algorithm_version),
          commitHash: String(existingResult.commit_hash),
          revealSeed: String(existingResult.reveal_seed),
          totalStaked: Number(existingResult.total_staked),
          totalPayout: Number(existingResult.total_payout),
          winnersCount: Number(existingResult.winners_count),
          generatedAt: String(existingResult.generated_at),
        },
        affectedUserIds: [],
      };
    }

    const round = db.prepare('SELECT * FROM game_rounds WHERE id = ?').get(input.roundId) as Record<string, unknown>;
    const cfg = getGameConfig(db);
    const preds = db
      .prepare("SELECT * FROM player_predictions WHERE round_id = ? AND status = 'PENDING'")
      .all(input.roundId) as Array<Record<string, unknown>>;

    const now = new Date().toISOString();
    let totalStaked = 0;
    let totalPayout = 0;
    let winnersCount = 0;
    const affected = new Set<string>();

    for (const p of preds) {
      const stake = Number(p.points_staked);
      const userId = String(p.user_id);
      totalStaked += stake;
      affected.add(userId);

      if (Number(p.selected_number) === input.winningNumber) {
        const payout = Math.round(stake * cfg.payoutMultiplier);
        winnersCount += 1;
        totalPayout += payout;

        db.prepare("UPDATE player_predictions SET status = 'WON', payout_points = ?, updated_at = ? WHERE id = ?").run(
          payout,
          now,
          String(p.id)
        );

        const wallet = db
          .prepare('SELECT balance FROM virtual_point_wallets WHERE user_id = ?')
          .get(userId) as { balance: number };
        const after = Math.min(cfg.maxWalletCap, wallet.balance + payout);
        const credited = after - wallet.balance;

        db.prepare(`
          UPDATE virtual_point_wallets
          SET balance = ?, total_won = total_won + ?, updated_at = ?
          WHERE user_id = ?
        `).run(after, credited, now, userId);

        db.prepare(`
          INSERT INTO virtual_point_transactions (
            id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, created_at
          ) VALUES (?, ?, 'PREDICTION_WIN', ?, ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          userId,
          credited,
          wallet.balance,
          after,
          `Winning demo prediction #${input.winningNumber} (Round #${round.round_number})`,
          String(p.id),
          now
        );
      } else {
        db.prepare("UPDATE player_predictions SET status = 'LOST', payout_points = 0, updated_at = ? WHERE id = ?").run(
          now,
          String(p.id)
        );
      }
    }

    const resultId = crypto.randomUUID();
    const revealSeed = input.isManualDemo ? 'MANUAL_DEMO_OVERRIDE' : String(round.secret_seed);
    db.prepare(`
      INSERT INTO game_results (
        id, round_id, round_number, winning_number, result_mode, is_manual_demo,
        algorithm_version, commit_hash, reveal_seed, total_staked, total_payout, winners_count,
        generated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      resultId,
      input.roundId,
      Number(round.round_number),
      input.winningNumber,
      input.resultMode,
      input.isManualDemo ? 1 : 0,
      String(round.algorithm_version),
      String(round.commit_hash),
      revealSeed,
      totalStaked,
      totalPayout,
      winnersCount,
      now,
      now
    );

    return {
      result: {
        id: resultId,
        roundId: input.roundId,
        roundNumber: Number(round.round_number),
        winningNumber: input.winningNumber,
        resultMode: input.resultMode,
        isManualDemo: input.isManualDemo,
        algorithmVersion: String(round.algorithm_version),
        commitHash: String(round.commit_hash),
        revealSeed,
        totalStaked,
        totalPayout,
        winnersCount,
        generatedAt: now,
      },
      affectedUserIds: Array.from(affected),
    };
  });
}

export function getPlayerPredictions(
  db: DatabaseSync,
  userId: string,
  roundId?: string,
  limit = 50
): PlayerPrediction[] {
  const sql = roundId
    ? `SELECT pp.*, gr.round_number FROM player_predictions pp JOIN game_rounds gr ON gr.id = pp.round_id WHERE pp.user_id = ? AND pp.round_id = ? AND pp.status != 'CANCELLED' ORDER BY pp.created_at DESC`
    : `SELECT pp.*, gr.round_number FROM player_predictions pp JOIN game_rounds gr ON gr.id = pp.round_id WHERE pp.user_id = ? ORDER BY pp.created_at DESC LIMIT ?`;

  const rows = (roundId
    ? db.prepare(sql).all(userId, roundId)
    : db.prepare(sql).all(userId, limit)) as Array<Record<string, unknown>>;

  return rows.map(mapPrediction);
}

export function getRoundPredictionsForAdmin(db: DatabaseSync, roundId: string): PlayerPrediction[] {
  const rows = db
    .prepare(`
      SELECT pp.*, p.username, gr.round_number
      FROM player_predictions pp
      JOIN profiles p ON p.id = pp.user_id
      JOIN game_rounds gr ON gr.id = pp.round_id
      WHERE pp.round_id = ? AND pp.status != 'CANCELLED'
      ORDER BY pp.created_at DESC
    `)
    .all(roundId) as Array<Record<string, unknown>>;
  return rows.map(mapPrediction);
}

function mapPrediction(row: Record<string, unknown>): PlayerPrediction {
  return {
    id: String(row.id),
    roundId: String(row.round_id),
    roundNumber: row.round_number !== undefined ? Number(row.round_number) : undefined,
    userId: String(row.user_id),
    username: row.username ? String(row.username) : undefined,
    selectedNumber: Number(row.selected_number),
    pointsStaked: Number(row.points_staked),
    payoutPoints: Number(row.payout_points),
    status: row.status as PlayerPrediction['status'],
    idempotencyKey: String(row.idempotency_key),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
