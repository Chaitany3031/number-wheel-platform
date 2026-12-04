import crypto from 'node:crypto';
import type {
  GameConfig,
  GameResultRecord,
  PlayerPrediction,
  PublicGameRound,
  ResultMode,
  RoundPhase,
} from '@wheel-platform/shared';
import { env } from '../config/env.js';
import {
  parseJsonField,
  toIsoString,
  toNullableIsoString,
  type DbClient,
} from './dbClient.js';
import { AppError, getWalletByUserId } from './userRepo.js';

export interface InternalGameRound extends PublicGameRound {
  secretSeed: string;
  pausedFromStatus: RoundPhase | null;
  manualOverrideNumber: number | null;
  manualOverrideBy: string | null;
}

export async function getGameConfig(db: DbClient): Promise<GameConfig> {
  const row = (await db.get<Record<string, unknown>>('SELECT * FROM game_configurations LIMIT 1'))!;
  const numsRaw = row.available_numbers ?? row.available_numbers_json;
  const availableNumbers = Array.isArray(numsRaw)
    ? numsRaw.map(Number)
    : parseJsonField<number[]>(numsRaw, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  return {
    id: String(row.id),
    gameKey: String(row.game_key),
    gameTitle: String(row.game_title),
    availableNumbers,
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

export async function updateGameConfig(
  db: DbClient,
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
): Promise<GameConfig> {
  return db.withTransaction(async () => {
    const current = await getGameConfig(db);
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

    const nextNums = patch.availableNumbers ?? current.availableNumbers;
    const now = new Date().toISOString();

    if (db.driver === 'postgres') {
      await db.run(
        `
        UPDATE game_configurations SET
          game_title = ?,
          available_numbers = ?,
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
      `,
        [
          patch.gameTitle ?? current.gameTitle,
          nextNums as unknown as string,
          JSON.stringify(nextNums),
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
          patch.allowMultipleNumbers ?? current.allowMultipleNumbers,
          patch.allowEditBeforeClose ?? current.allowEditBeforeClose,
          patch.autoNextRound ?? current.autoNextRound,
          patch.payoutMultiplier ?? current.payoutMultiplier,
          patch.resultMode ?? current.resultMode,
          patch.engineState ?? current.engineState,
          patch.initialDemoPoints ?? current.initialDemoPoints,
          patch.registrationBonusPoints ?? current.registrationBonusPoints,
          patch.dailyAllowancePoints ?? current.dailyAllowancePoints,
          patch.promotionalBonusPoints ?? current.promotionalBonusPoints,
          patch.maxWalletCap ?? current.maxWalletCap,
          now,
          current.id,
        ]
      );
    } else {
      await db.run(
        `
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
      `,
        [
          patch.gameTitle ?? current.gameTitle,
          JSON.stringify(nextNums),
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
          patch.allowMultipleNumbers ?? current.allowMultipleNumbers,
          patch.allowEditBeforeClose ?? current.allowEditBeforeClose,
          patch.autoNextRound ?? current.autoNextRound,
          patch.payoutMultiplier ?? current.payoutMultiplier,
          patch.resultMode ?? current.resultMode,
          patch.engineState ?? current.engineState,
          patch.initialDemoPoints ?? current.initialDemoPoints,
          patch.registrationBonusPoints ?? current.registrationBonusPoints,
          patch.dailyAllowancePoints ?? current.dailyAllowancePoints,
          patch.promotionalBonusPoints ?? current.promotionalBonusPoints,
          patch.maxWalletCap ?? current.maxWalletCap,
          now,
          current.id,
        ]
      );
    }

    await db.run(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'GAME_CONFIG_UPDATED', 'game_configuration', ?, 'Updated game rules/timer configuration', ?, ?, ?)
    `,
      [crypto.randomUUID(), adminId, current.id, JSON.stringify(patch), ipAddress ?? null, now]
    );

    return getGameConfig(db);
  });
}

function mapRound(
  row: Record<string, unknown>,
  resultRow?: { winning_number: number; reveal_seed: string }
): InternalGameRound {
  return {
    id: String(row.id),
    roundNumber: Number(row.round_number),
    status: row.status as RoundPhase,
    phaseStartedAt: toIsoString(row.phase_started_at),
    phaseEndsAt: toNullableIsoString(row.phase_ends_at),
    pausedRemainingMs:
      row.paused_remaining_ms !== null && row.paused_remaining_ms !== undefined
        ? Number(row.paused_remaining_ms)
        : null,
    pausedFromStatus: row.paused_from_status ? (row.paused_from_status as RoundPhase) : null,
    commitHash: String(row.commit_hash),
    secretSeed: String(row.secret_seed ?? row.secret_seed_encrypted),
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
    winningNumber: resultRow ? Number(resultRow.winning_number) : null,
    revealSeed: resultRow ? String(resultRow.reveal_seed) : null,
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

export async function getActiveOrLatestRound(db: DbClient): Promise<InternalGameRound | null> {
  const row = await db.get<Record<string, unknown>>(
    `SELECT * FROM game_rounds ORDER BY round_number DESC LIMIT 1`
  );
  if (!row) return null;

  const resultRow = await db.get<{ winning_number: number; reveal_seed: string }>(
    'SELECT winning_number, reveal_seed FROM game_results WHERE round_id = ?',
    [String(row.id)]
  );

  return mapRound(row, resultRow);
}

export async function getRecentResults(db: DbClient, limit = 20): Promise<GameResultRecord[]> {
  const rows = await db.query<Record<string, unknown>>(
    'SELECT * FROM game_results ORDER BY round_number DESC LIMIT ?',
    [limit]
  );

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
    generatedAt: toIsoString(r.generated_at),
  }));
}

export async function createNewRound(
  db: DbClient,
  input: {
    id: string;
    status: RoundPhase;
    phaseEndsAt: string | null;
    commitHash: string;
    secretSeed: string;
    resultMode: ResultMode;
  }
): Promise<InternalGameRound> {
  return db.withTransaction(async () => {
    const last = await db.get<{ max_num: number | null }>(
      'SELECT MAX(round_number) AS max_num FROM game_rounds'
    );
    const nextNum = Number(last?.max_num ?? 0) + 1;
    const now = new Date().toISOString();

    await db.run(
      `
      INSERT INTO game_rounds (
        id, round_number, status, phase_started_at, phase_ends_at,
        commit_hash, secret_seed, algorithm_version, result_mode, is_manual_demo,
        total_predictions_count, total_points_staked, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'HMAC-SHA256-UNBIASED-V1', ?, ?, 0, 0, ?, ?)
    `,
      [
        input.id,
        nextNum,
        input.status,
        now,
        input.phaseEndsAt,
        input.commitHash,
        input.secretSeed,
        input.resultMode,
        input.resultMode === 'MANUAL_DEMO',
        now,
        now,
      ]
    );

    const row = (await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      input.id,
    ]))!;
    return mapRound(row);
  });
}

export async function updateRoundPhase(
  db: DbClient,
  roundId: string,
  fields: {
    status: RoundPhase;
    phaseStartedAt?: string;
    phaseEndsAt?: string | null;
    pausedRemainingMs?: number | null;
    pausedFromStatus?: RoundPhase | null;
  }
): Promise<InternalGameRound> {
  const now = new Date().toISOString();
  await db.run(
    `
    UPDATE game_rounds SET
      status = ?,
      phase_started_at = COALESCE(?, phase_started_at),
      phase_ends_at = ?,
      paused_remaining_ms = ?,
      paused_from_status = ?,
      updated_at = ?
    WHERE id = ?
  `,
    [
      fields.status,
      fields.phaseStartedAt ?? null,
      fields.phaseEndsAt ?? null,
      fields.pausedRemainingMs ?? null,
      fields.pausedFromStatus ?? null,
      now,
      roundId,
    ]
  );

  const row = (await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
    roundId,
  ]))!;
  const resultRow = await db.get<{ winning_number: number; reveal_seed: string }>(
    'SELECT winning_number, reveal_seed FROM game_results WHERE round_id = ?',
    [roundId]
  );
  return mapRound(row, resultRow);
}

export async function setManualOverrideOnRound(
  db: DbClient,
  input: { roundId: string; adminId: string; winningNumber: number; reason: string; ipAddress?: string }
): Promise<InternalGameRound> {
  if (!env.demoSandboxMode) {
    throw new AppError(
      403,
      'DEMO_SANDBOX_REQUIRED',
      'Manual overrides require DEMO_SANDBOX_MODE=true'
    );
  }
  return db.withTransaction(async () => {
    const row = await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      input.roundId,
    ]);
    if (!row) throw new AppError(404, 'ROUND_NOT_FOUND', 'Round not found');
    const status = String(row.status);
    if (status === 'SPINNING' || status === 'RESULT_DECLARED' || status === 'ROUND_COMPLETED') {
      throw new AppError(
        409,
        'TOO_LATE_TO_OVERRIDE',
        'Manual override must be set before wheel spin begins'
      );
    }

    const now = new Date().toISOString();
    await db.run(
      `
      UPDATE game_rounds
      SET result_mode = 'MANUAL_DEMO',
          is_manual_demo = TRUE,
          manual_override_number = ?,
          manual_override_by = ?,
          updated_at = ?
      WHERE id = ?
    `,
      [input.winningNumber, input.adminId, now, input.roundId]
    );

    await db.run(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'MANUAL_DEMO_RESULT_SET', 'game_round', ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.adminId,
        input.roundId,
        input.reason,
        JSON.stringify({ roundNumber: Number(row.round_number), winningNumber: input.winningNumber }),
        input.ipAddress ?? null,
        now,
      ]
    );

    const updated = (await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      input.roundId,
    ]))!;
    return mapRound(updated);
  });
}

export async function submitPredictionAtomic(
  db: DbClient,
  input: {
    userId: string;
    roundId: string;
    selectedNumber: number;
    pointsStaked: number;
    idempotencyKey: string;
  }
): Promise<{
  prediction: PlayerPrediction;
  wallet: NonNullable<Awaited<ReturnType<typeof getWalletByUserId>>>;
  roundTotals: { totalPredictionsCount: number; totalPointsStaked: number };
  duplicate: boolean;
}> {
  return db.withTransaction(async () => {
    const existingIdem = await db.get<Record<string, unknown>>(
      'SELECT * FROM player_predictions WHERE idempotency_key = ?',
      [input.idempotencyKey]
    );
    if (existingIdem) {
      const round = (await db.get<{ total_predictions_count: number; total_points_staked: number }>(
        'SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?',
        [input.roundId]
      ))!;
      return {
        prediction: mapPrediction(existingIdem),
        wallet: (await getWalletByUserId(db, input.userId))!,
        roundTotals: {
          totalPredictionsCount: Number(round.total_predictions_count),
          totalPointsStaked: Number(round.total_points_staked),
        },
        duplicate: true,
      };
    }

    const profile = await db.get<{
      status: string;
      can_participate: boolean | number;
      participation_note: string | null;
    }>('SELECT status, can_participate, participation_note FROM profiles WHERE id = ?', [
      input.userId,
    ]);
    if (!profile || profile.status !== 'active') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended and cannot participate');
    }
    if (!Boolean(profile.can_participate)) {
      throw new AppError(
        403,
        'PARTICIPATION_DISABLED',
        profile.participation_note
          ? `Game participation disabled by admin: ${profile.participation_note}`
          : 'Your game participation has been disabled by an administrator'
      );
    }

    const cfg = await getGameConfig(db);
    if (!cfg.availableNumbers.includes(input.selectedNumber)) {
      throw new AppError(
        400,
        'NUMBER_DISABLED',
        `Number ${input.selectedNumber} is not enabled in this round`
      );
    }
    if (input.pointsStaked < cfg.minPoints || input.pointsStaked > cfg.maxPoints) {
      throw new AppError(
        400,
        'POINTS_OUT_OF_RANGE',
        `Demo points must be between ${cfg.minPoints} and ${cfg.maxPoints}`
      );
    }

    const round = await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      input.roundId,
    ]);
    if (!round) throw new AppError(404, 'ROUND_NOT_FOUND', 'Round not found');
    if (round.status !== 'BETTING_OPEN') {
      throw new AppError(409, 'BETTING_CLOSED', 'Predictions are closed for this round');
    }
    if (round.phase_ends_at && new Date(toIsoString(round.phase_ends_at)).getTime() <= Date.now()) {
      throw new AppError(409, 'BETTING_EXPIRED', 'Prediction window has expired');
    }

    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
    const wallet = await db.get<{ balance: number }>(
      `SELECT balance FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
      [input.userId]
    );
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    const curBalance = Number(wallet.balance);

    const existingForNumber = await db.get<Record<string, unknown>>(
      "SELECT * FROM player_predictions WHERE round_id = ? AND user_id = ? AND selected_number = ? AND status = 'PENDING'",
      [input.roundId, input.userId, input.selectedNumber]
    );

    const activeSelections = (await db.get<{ cnt: number }>(
      "SELECT COUNT(*) as cnt FROM player_predictions WHERE round_id = ? AND user_id = ? AND status = 'PENDING'",
      [input.roundId, input.userId]
    ))!;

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
          wallet: (await getWalletByUserId(db, input.userId))!,
          roundTotals: {
            totalPredictionsCount: Number(round.total_predictions_count),
            totalPointsStaked: Number(round.total_points_staked),
          },
          duplicate: false,
        };
      }
      if (delta > curBalance) {
        throw new AppError(400, 'INSUFFICIENT_POINTS', 'Insufficient virtual demo points');
      }
      const balanceAfter = curBalance - delta;
      await db.run(
        `
        UPDATE virtual_point_wallets
        SET balance = ?, total_staked = total_staked + ?, updated_at = ?
        WHERE user_id = ?
      `,
        [balanceAfter, delta, now, input.userId]
      );

      await db.run(
        `
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          crypto.randomUUID(),
          input.userId,
          delta > 0 ? 'PREDICTION_STAKE' : 'PREDICTION_REFUND',
          -delta,
          curBalance,
          balanceAfter,
          `Updated prediction on #${input.selectedNumber} (Round #${round.round_number})`,
          String(existingForNumber.id),
          input.idempotencyKey,
          now,
        ]
      );

      await db.run('UPDATE player_predictions SET points_staked = ?, updated_at = ? WHERE id = ?', [
        input.pointsStaked,
        now,
        String(existingForNumber.id),
      ]);
      await db.run(
        'UPDATE game_rounds SET total_points_staked = total_points_staked + ?, updated_at = ? WHERE id = ?',
        [delta, now, input.roundId]
      );

      const updatedPred = (await db.get<Record<string, unknown>>(
        'SELECT * FROM player_predictions WHERE id = ?',
        [String(existingForNumber.id)]
      ))!;
      const updatedRound = (await db.get<{
        total_predictions_count: number;
        total_points_staked: number;
      }>('SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?', [
        input.roundId,
      ]))!;

      return {
        prediction: mapPrediction(updatedPred),
        wallet: (await getWalletByUserId(db, input.userId))!,
        roundTotals: {
          totalPredictionsCount: Number(updatedRound.total_predictions_count),
          totalPointsStaked: Number(updatedRound.total_points_staked),
        },
        duplicate: false,
      };
    }

    if (!cfg.allowMultipleNumbers && Number(activeSelections.cnt) >= 1) {
      throw new AppError(409, 'SINGLE_NUMBER_ONLY', 'Only one number selection per round is allowed');
    }
    if (Number(activeSelections.cnt) >= cfg.maxSelectionsPerRound) {
      throw new AppError(
        409,
        'MAX_SELECTIONS_REACHED',
        `Maximum ${cfg.maxSelectionsPerRound} number selections allowed per round`
      );
    }
    if (input.pointsStaked > curBalance) {
      throw new AppError(400, 'INSUFFICIENT_POINTS', 'Insufficient virtual demo points');
    }

    await db.run(
      "DELETE FROM player_predictions WHERE round_id = ? AND user_id = ? AND selected_number = ? AND status = 'CANCELLED'",
      [input.roundId, input.userId, input.selectedNumber]
    );

    const predId = crypto.randomUUID();
    const balanceAfter = curBalance - input.pointsStaked;

    await db.run(
      `
      UPDATE virtual_point_wallets
      SET balance = ?, total_staked = total_staked + ?, updated_at = ?
      WHERE user_id = ?
    `,
      [balanceAfter, input.pointsStaked, now, input.userId]
    );

    await db.run(
      `
      INSERT INTO player_predictions (
        id, round_id, user_id, selected_number, points_staked, payout_points, status, idempotency_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?, ?)
    `,
      [predId, input.roundId, input.userId, input.selectedNumber, input.pointsStaked, input.idempotencyKey, now, now]
    );

    await db.run(
      `
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, idempotency_key, created_at
      ) VALUES (?, ?, 'PREDICTION_STAKE', ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.userId,
        -input.pointsStaked,
        curBalance,
        balanceAfter,
        `Demo prediction on #${input.selectedNumber} (Round #${round.round_number})`,
        predId,
        input.idempotencyKey,
        now,
      ]
    );

    await db.run(
      `
      UPDATE game_rounds
      SET total_predictions_count = total_predictions_count + 1,
          total_points_staked = total_points_staked + ?,
          updated_at = ?
      WHERE id = ?
    `,
      [input.pointsStaked, now, input.roundId]
    );

    const createdPred = (await db.get<Record<string, unknown>>(
      'SELECT * FROM player_predictions WHERE id = ?',
      [predId]
    ))!;
    const updatedRound = (await db.get<{
      total_predictions_count: number;
      total_points_staked: number;
    }>('SELECT total_predictions_count, total_points_staked FROM game_rounds WHERE id = ?', [
      input.roundId,
    ]))!;

    return {
      prediction: mapPrediction(createdPred),
      wallet: (await getWalletByUserId(db, input.userId))!,
      roundTotals: {
        totalPredictionsCount: Number(updatedRound.total_predictions_count),
        totalPointsStaked: Number(updatedRound.total_points_staked),
      },
      duplicate: false,
    };
  });
}

export async function cancelPredictionAtomic(
  db: DbClient,
  userId: string,
  predictionId: string
): Promise<{ wallet: NonNullable<Awaited<ReturnType<typeof getWalletByUserId>>>; roundId: string }> {
  return db.withTransaction(async () => {
    const profile = await db.get<{
      status: string;
      can_participate: boolean | number;
      participation_note: string | null;
    }>('SELECT status, can_participate, participation_note FROM profiles WHERE id = ?', [userId]);
    if (!profile || profile.status !== 'active') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended and cannot participate');
    }
    if (!Boolean(profile.can_participate)) {
      throw new AppError(
        403,
        'PARTICIPATION_DISABLED',
        profile.participation_note
          ? `Game participation disabled by admin: ${profile.participation_note}`
          : 'Your game participation has been disabled by an administrator'
      );
    }

    const cfg = await getGameConfig(db);
    if (!cfg.allowEditBeforeClose) {
      throw new AppError(403, 'EDIT_DISABLED', 'Cancelling predictions is disabled by admin');
    }

    const pred = await db.get<Record<string, unknown>>(
      'SELECT * FROM player_predictions WHERE id = ? AND user_id = ?',
      [predictionId, userId]
    );
    if (!pred) throw new AppError(404, 'PREDICTION_NOT_FOUND', 'Prediction not found');
    if (pred.status !== 'PENDING') {
      throw new AppError(409, 'CANNOT_CANCEL', 'Only pending predictions can be cancelled');
    }

    const round = (await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      String(pred.round_id),
    ]))!;
    if (round.status !== 'BETTING_OPEN') {
      throw new AppError(409, 'BETTING_CLOSED', 'Cannot cancel after betting closes');
    }

    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
    const wallet = (await db.get<{ balance: number; total_staked: number }>(
      `SELECT balance, total_staked FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
      [userId]
    ))!;
    const curBal = Number(wallet.balance);
    const refund = Number(pred.points_staked);
    const after = curBal + refund;
    const nextWalletStaked = Math.max(0, Number(wallet.total_staked) - refund);
    const nextRoundCount = Math.max(0, Number(round.total_predictions_count) - 1);
    const nextRoundStaked = Math.max(0, Number(round.total_points_staked) - refund);
    const now = new Date().toISOString();

    await db.run("UPDATE player_predictions SET status = 'CANCELLED', updated_at = ? WHERE id = ?", [
      now,
      predictionId,
    ]);
    await db.run(
      'UPDATE virtual_point_wallets SET balance = ?, total_staked = ?, updated_at = ? WHERE user_id = ?',
      [after, nextWalletStaked, now, userId]
    );

    await db.run(
      `
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, created_at
      ) VALUES (?, ?, 'PREDICTION_REFUND', ?, ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        userId,
        refund,
        curBal,
        after,
        `Cancelled prediction on #${pred.selected_number} (Round #${round.round_number})`,
        predictionId,
        now,
      ]
    );

    await db.run(
      `
      UPDATE game_rounds
      SET total_predictions_count = ?,
          total_points_staked = ?,
          updated_at = ?
      WHERE id = ?
    `,
      [nextRoundCount, nextRoundStaked, now, String(round.id)]
    );

    return { wallet: (await getWalletByUserId(db, userId))!, roundId: String(round.id) };
  });
}

export async function settleRoundAtomic(
  db: DbClient,
  input: {
    roundId: string;
    winningNumber: number;
    resultMode: ResultMode;
    isManualDemo: boolean;
  }
): Promise<{ result: GameResultRecord; affectedUserIds: string[] }> {
  return db.withTransaction(async () => {
    const existingResult = await db.get<Record<string, unknown>>(
      'SELECT * FROM game_results WHERE round_id = ?',
      [input.roundId]
    );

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
          generatedAt: toIsoString(existingResult.generated_at),
        },
        affectedUserIds: [],
      };
    }

    const round = (await db.get<Record<string, unknown>>('SELECT * FROM game_rounds WHERE id = ?', [
      input.roundId,
    ]))!;
    const cfg = await getGameConfig(db);
    const preds = await db.query<Record<string, unknown>>(
      "SELECT * FROM player_predictions WHERE round_id = ? AND status = 'PENDING'",
      [input.roundId]
    );

    const now = new Date().toISOString();
    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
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

        await db.run(
          "UPDATE player_predictions SET status = 'WON', payout_points = ?, updated_at = ? WHERE id = ?",
          [payout, now, String(p.id)]
        );

        const wallet = (await db.get<{ balance: number }>(
          `SELECT balance FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
          [userId]
        ))!;
        const curBal = Number(wallet.balance);
        const after = Math.min(cfg.maxWalletCap, curBal + payout);
        const credited = after - curBal;

        await db.run(
          `
          UPDATE virtual_point_wallets
          SET balance = ?, total_won = total_won + ?, updated_at = ?
          WHERE user_id = ?
        `,
          [after, credited, now, userId]
        );

        await db.run(
          `
          INSERT INTO virtual_point_transactions (
            id, user_id, tx_type, amount, balance_before, balance_after, reason, reference_id, created_at
          ) VALUES (?, ?, 'PREDICTION_WIN', ?, ?, ?, ?, ?, ?)
        `,
          [
            crypto.randomUUID(),
            userId,
            credited,
            curBal,
            after,
            `Winning demo prediction #${input.winningNumber} (Round #${round.round_number})`,
            String(p.id),
            now,
          ]
        );
      } else {
        await db.run(
          "UPDATE player_predictions SET status = 'LOST', payout_points = 0, updated_at = ? WHERE id = ?",
          [now, String(p.id)]
        );
      }
    }

    const resultId = crypto.randomUUID();
    const revealSeed = input.isManualDemo
      ? 'MANUAL_DEMO_OVERRIDE'
      : String(round.secret_seed ?? round.secret_seed_encrypted);
    await db.run(
      `
      INSERT INTO game_results (
        id, round_id, round_number, winning_number, result_mode, is_manual_demo,
        algorithm_version, commit_hash, reveal_seed, total_staked, total_payout, winners_count,
        generated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        resultId,
        input.roundId,
        Number(round.round_number),
        input.winningNumber,
        input.resultMode,
        input.isManualDemo,
        String(round.algorithm_version),
        String(round.commit_hash),
        revealSeed,
        totalStaked,
        totalPayout,
        winnersCount,
        now,
        now,
      ]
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

export async function getPlayerPredictions(
  db: DbClient,
  userId: string,
  roundId?: string,
  limit = 50
): Promise<PlayerPrediction[]> {
  const rows = roundId
    ? await db.query<Record<string, unknown>>(
        `SELECT pp.*, gr.round_number FROM player_predictions pp JOIN game_rounds gr ON gr.id = pp.round_id WHERE pp.user_id = ? AND pp.round_id = ? AND pp.status != 'CANCELLED' ORDER BY pp.created_at DESC`,
        [userId, roundId]
      )
    : await db.query<Record<string, unknown>>(
        `SELECT pp.*, gr.round_number FROM player_predictions pp JOIN game_rounds gr ON gr.id = pp.round_id WHERE pp.user_id = ? ORDER BY pp.created_at DESC LIMIT ?`,
        [userId, limit]
      );

  return rows.map(mapPrediction);
}

export async function getRoundPredictionsForAdmin(
  db: DbClient,
  roundId: string
): Promise<PlayerPrediction[]> {
  const rows = await db.query<Record<string, unknown>>(
    `
      SELECT pp.*, p.username, gr.round_number
      FROM player_predictions pp
      JOIN profiles p ON p.id = pp.user_id
      JOIN game_rounds gr ON gr.id = pp.round_id
      WHERE pp.round_id = ? AND pp.status != 'CANCELLED'
      ORDER BY pp.created_at DESC
    `,
    [roundId]
  );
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
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}
