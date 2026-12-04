import crypto from 'node:crypto';
import type {
  PointTransaction,
  PointTxType,
  SupportTicket,
  UserProfile,
  UserRole,
  VirtualWallet,
} from '@wheel-platform/shared';
import { toIsoString, toNullableIsoString, type DbClient } from './dbClient.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  email: string;
  password_hash: string | null;
  status: 'active' | 'suspended';
  can_participate?: boolean | number;
  must_change_password?: boolean | number;
  participation_note?: string | null;
  admin_notes?: string | null;
  suspended_reason: string | null;
  last_login_at: unknown;
  last_active_at?: unknown;
  created_at: unknown;
  role?: UserRole;
}

function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    email: row.email,
    role: row.role ?? 'player',
    status: row.status,
    canParticipate: row.can_participate !== undefined ? Boolean(row.can_participate) : true,
    mustChangePassword:
      row.must_change_password !== undefined ? Boolean(row.must_change_password) : false,
    participationNote: row.participation_note ?? null,
    adminNotes: row.admin_notes ?? null,
    suspendedReason: row.suspended_reason,
    lastLoginAt: toNullableIsoString(row.last_login_at),
    lastActiveAt: toNullableIsoString(row.last_active_at ?? row.last_login_at),
    createdAt: toIsoString(row.created_at),
  };
}

export async function getUserById(
  db: DbClient,
  userId: string
): Promise<(UserProfile & { passwordHash: string | null }) | null> {
  const row = await db.get<ProfileRow>(
    `
      SELECT p.*,
        COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role
      FROM profiles p
      WHERE p.id = ?
    `,
    [userId]
  );

  if (!row) return null;
  return { ...mapProfile(row), passwordHash: row.password_hash };
}

export async function getUserByIdentifier(
  db: DbClient,
  identifier: string
): Promise<(UserProfile & { passwordHash: string | null }) | null> {
  const row = await db.get<ProfileRow>(
    `
      SELECT p.*,
        COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role
      FROM profiles p
      WHERE LOWER(p.email) = LOWER(?) OR LOWER(p.username) = LOWER(?)
      LIMIT 1
    `,
    [identifier, identifier]
  );

  if (!row) return null;
  return { ...mapProfile(row), passwordHash: row.password_hash };
}

export async function createPlayerUser(
  db: DbClient,
  input: { username: string; displayName: string; email: string; password: string }
): Promise<{ user: UserProfile; wallet: VirtualWallet }> {
  return db.withTransaction(async () => {
    const dup = await db.get(
      'SELECT id FROM profiles WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)',
      [input.email, input.username]
    );
    if (dup) {
      throw new AppError(409, 'USER_EXISTS', 'Username or email is already registered');
    }

    const cfg = await db.get<{ initial_demo_points: number; registration_bonus_points: number }>(
      'SELECT initial_demo_points, registration_bonus_points FROM game_configurations LIMIT 1'
    );

    const grant = Math.max(
      0,
      Number(cfg?.registration_bonus_points ?? cfg?.initial_demo_points ?? 1000)
    );
    const now = new Date().toISOString();
    const userId = crypto.randomUUID();

    await db.run(
      `
      INSERT INTO profiles (id, username, display_name, email, password_hash, status, last_login_at, last_active_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
    `,
      [
        userId,
        input.username,
        input.displayName,
        input.email.toLowerCase(),
        hashPassword(input.password),
        now,
        now,
        now,
        now,
      ]
    );

    await db.run(
      `
      INSERT INTO user_roles (id, user_id, role, created_at, updated_at)
      VALUES (?, ?, 'player', ?, ?)
    `,
      [crypto.randomUUID(), userId, now, now]
    );

    await db.run(
      `
      INSERT INTO virtual_point_wallets (id, user_id, balance, total_issued, total_staked, total_won, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `,
      [crypto.randomUUID(), userId, grant, grant, now, now]
    );

    if (grant > 0) {
      await db.run(
        `
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, created_at
        ) VALUES (?, ?, 'REGISTRATION_BONUS', ?, 0, ?, 'Welcome free-to-play demo points', ?)
      `,
        [crypto.randomUUID(), userId, grant, grant, now]
      );
    }

    const created = (await getUserById(db, userId))!;
    const { passwordHash: _ignored, ...safeUser } = created;
    const wallet = (await getWalletByUserId(db, userId))!;
    return { user: safeUser, wallet };
  });
}

export async function changeUserPassword(
  db: DbClient,
  userId: string,
  currentPassword: string,
  newPassword: string
): Promise<UserProfile> {
  return db.withTransaction(async () => {
    const record = await getUserById(db, userId);
    if (!record || !record.passwordHash || !verifyPassword(currentPassword, record.passwordHash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    }
    const now = new Date().toISOString();
    await db.run(
      'UPDATE profiles SET password_hash = ?, must_change_password = FALSE, updated_at = ? WHERE id = ?',
      [hashPassword(newPassword), now, userId]
    );
    const updated = (await getUserById(db, userId))!;
    const { passwordHash: _ignored, ...safeUser } = updated;
    return safeUser;
  });
}

export async function getWalletByUserId(db: DbClient, userId: string): Promise<VirtualWallet | null> {
  const row = await db.get<Record<string, unknown>>(
    'SELECT * FROM virtual_point_wallets WHERE user_id = ?',
    [userId]
  );
  if (!row) return null;
  return {
    userId: String(row.user_id),
    balance: Number(row.balance),
    totalIssued: Number(row.total_issued),
    totalStaked: Number(row.total_staked),
    totalWon: Number(row.total_won),
    lastDailyClaimAt: toNullableIsoString(row.last_daily_claim_at),
  };
}

export async function createSession(
  db: DbClient,
  input: {
    userId: string;
    tokenJti: string;
    refreshTokenHash?: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
    allowConcurrent: boolean;
  }
): Promise<void> {
  await db.withTransaction(async () => {
    const now = new Date().toISOString();
    if (!input.allowConcurrent) {
      await db.run(
        'UPDATE user_sessions SET is_revoked = TRUE, updated_at = ? WHERE user_id = ? AND is_revoked = FALSE',
        [now, input.userId]
      );
    }
    await db.run(
      `
      INSERT INTO user_sessions (id, user_id, token_jti, refresh_token_hash, ip_address, user_agent, is_revoked, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.userId,
        input.tokenJti,
        input.refreshTokenHash ?? null,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.expiresAt,
        now,
        now,
      ]
    );
    await db.run(
      'UPDATE profiles SET last_login_at = ?, last_active_at = ?, updated_at = ? WHERE id = ?',
      [now, now, now, input.userId]
    );
  });
}

export async function isSessionActive(db: DbClient, jti: string): Promise<boolean> {
  const row = await db.get<{
    is_revoked: boolean | number;
    expires_at: unknown;
    grace_until: unknown;
  }>('SELECT is_revoked, expires_at, grace_until FROM user_sessions WHERE token_jti = ?', [jti]);
  if (!row) return false;
  if (Boolean(row.is_revoked)) return false;
  const nowMs = Date.now();
  const expiresMs = new Date(toIsoString(row.expires_at)).getTime();
  if (row.grace_until) {
    return new Date(toIsoString(row.grace_until)).getTime() > nowMs && expiresMs > nowMs;
  }
  return expiresMs > nowMs;
}

export async function rotateSessionToken(
  db: DbClient,
  input: {
    oldJti: string;
    newJti: string;
    userId: string;
    newRefreshTokenHash?: string;
    newExpiresAt: string;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<void> {
  await db.withTransaction(async () => {
    const now = new Date().toISOString();
    const graceUntil = new Date(Date.now() + 30_000).toISOString();
    await db.run(
      `
      UPDATE user_sessions
      SET grace_until = COALESCE(grace_until, ?), updated_at = ?
      WHERE token_jti = ? AND is_revoked = FALSE
    `,
      [graceUntil, now, input.oldJti]
    );

    await db.run(
      `
      INSERT INTO user_sessions (id, user_id, token_jti, refresh_token_hash, ip_address, user_agent, is_revoked, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.userId,
        input.newJti,
        input.newRefreshTokenHash ?? null,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.newExpiresAt,
        now,
        now,
      ]
    );
  });
}

export async function revokeSessionByJti(db: DbClient, jti: string): Promise<void> {
  await db.run('UPDATE user_sessions SET is_revoked = TRUE, updated_at = ? WHERE token_jti = ?', [
    new Date().toISOString(),
    jti,
  ]);
}

export async function revokeAllUserSessions(db: DbClient, userId: string): Promise<number> {
  const info = await db.run(
    'UPDATE user_sessions SET is_revoked = TRUE, updated_at = ? WHERE user_id = ? AND is_revoked = FALSE',
    [new Date().toISOString(), userId]
  );
  return info.changes;
}

export async function getUserTransactions(
  db: DbClient,
  userId: string,
  limit = 50
): Promise<PointTransaction[]> {
  const rows = await db.query<Record<string, unknown>>(
    `
      SELECT t.*, p.username
      FROM virtual_point_transactions t
      JOIN profiles p ON p.id = t.user_id
      WHERE t.user_id = ?
      ORDER BY t.created_at DESC
      LIMIT ?
    `,
    [userId, limit]
  );

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    username: String(r.username),
    txType: r.tx_type as PointTxType,
    amount: Number(r.amount),
    balanceBefore: Number(r.balance_before),
    balanceAfter: Number(r.balance_after),
    reason: String(r.reason),
    referenceId: r.reference_id ? String(r.reference_id) : null,
    reversedTxId: r.reversed_tx_id ? String(r.reversed_tx_id) : null,
    createdBy: r.created_by ? String(r.created_by) : null,
    createdAt: toIsoString(r.created_at),
  }));
}

export async function claimDailyAllowance(
  db: DbClient,
  userId: string
): Promise<{ wallet: VirtualWallet; granted: number }> {
  return db.withTransaction(async () => {
    const cfg = (await db.get<{ daily_allowance_points: number; max_wallet_cap: number }>(
      'SELECT daily_allowance_points, max_wallet_cap FROM game_configurations LIMIT 1'
    ))!;
    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
    const wallet = await db.get<Record<string, unknown>>(
      `SELECT * FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
      [userId]
    );

    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    const dailyAllowance = Number(cfg.daily_allowance_points);
    const maxCap = Number(cfg.max_wallet_cap);
    const curBalance = Number(wallet.balance);

    if (dailyAllowance <= 0) {
      throw new AppError(400, 'DAILY_DISABLED', 'Daily demo allowance is currently disabled');
    }
    const lastClaim = toNullableIsoString(wallet.last_daily_claim_at);
    if (lastClaim) {
      const elapsed = Date.now() - new Date(lastClaim).getTime();
      if (elapsed < 24 * 3600 * 1000) {
        const remainingMin = Math.ceil((24 * 3600 * 1000 - elapsed) / 60000);
        throw new AppError(
          429,
          'DAILY_ALREADY_CLAIMED',
          `Daily demo points already claimed. Try again in ${remainingMin} minutes.`
        );
      }
    }

    const granted = Math.min(dailyAllowance, Math.max(0, maxCap - curBalance));
    if (granted <= 0) {
      throw new AppError(400, 'WALLET_AT_CAP', 'Demo wallet is already at maximum configured cap');
    }

    const now = new Date().toISOString();
    const after = curBalance + granted;
    await db.run(
      `
      UPDATE virtual_point_wallets
      SET balance = ?, total_issued = total_issued + ?, last_daily_claim_at = ?, updated_at = ?
      WHERE user_id = ?
    `,
      [after, granted, now, now, userId]
    );

    await db.run(
      `
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, created_at
      ) VALUES (?, ?, 'DAILY_ALLOWANCE', ?, ?, ?, 'Daily free demo-point allowance claim', ?)
    `,
      [crypto.randomUUID(), userId, granted, curBalance, after, now]
    );

    return { wallet: (await getWalletByUserId(db, userId))!, granted };
  });
}

export async function adjustWalletsByAdmin(
  db: DbClient,
  input: {
    adminId: string;
    userIds: string[];
    operation: 'credit' | 'debit';
    txType: 'ADMIN_CREDIT' | 'ADMIN_DEBIT' | 'PROMO_BONUS' | 'INITIAL_GRANT';
    amount: number;
    reason: string;
    idempotencyKey: string;
    ipAddress?: string;
  }
): Promise<Array<{ userId: string; wallet: VirtualWallet; txId: string }>> {
  return db.withTransaction(async () => {
    const existingBatch = await db.query<{ id: string; user_id: string }>(
      'SELECT id, user_id FROM virtual_point_transactions WHERE idempotency_key LIKE ?',
      [`${input.idempotencyKey}:%`]
    );

    if (existingBatch.length > 0) {
      const out: Array<{ userId: string; wallet: VirtualWallet; txId: string }> = [];
      for (const b of existingBatch) {
        out.push({
          userId: b.user_id,
          wallet: (await getWalletByUserId(db, b.user_id))!,
          txId: b.id,
        });
      }
      return out;
    }

    const cfg = (await db.get<{ max_wallet_cap: number }>(
      'SELECT max_wallet_cap FROM game_configurations LIMIT 1'
    ))!;
    const maxCap = Number(cfg.max_wallet_cap);
    const now = new Date().toISOString();
    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
    const results: Array<{ userId: string; wallet: VirtualWallet; txId: string }> = [];

    for (const userId of input.userIds) {
      const wallet = await db.get<{ balance: number }>(
        `SELECT balance FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
        [userId]
      );
      if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', `Wallet missing for user ${userId}`);

      const curBal = Number(wallet.balance);
      const signedAmount = input.operation === 'credit' ? input.amount : -input.amount;
      const balanceAfter = curBal + signedAmount;
      if (balanceAfter < 0) {
        throw new AppError(
          400,
          'INSUFFICIENT_BALANCE',
          `User ${userId} has insufficient demo points to deduct`
        );
      }
      if (balanceAfter > maxCap) {
        throw new AppError(
          400,
          'WALLET_CAP_EXCEEDED',
          `Balance would exceed configured cap (${maxCap})`
        );
      }

      await db.run(
        `
        UPDATE virtual_point_wallets
        SET balance = ?,
            total_issued = total_issued + ?,
            updated_at = ?
        WHERE user_id = ?
      `,
        [balanceAfter, input.operation === 'credit' ? input.amount : 0, now, userId]
      );

      const txId = crypto.randomUUID();
      await db.run(
        `
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, idempotency_key, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          txId,
          userId,
          input.txType,
          signedAmount,
          curBal,
          balanceAfter,
          input.reason,
          `${input.idempotencyKey}:${userId}`,
          input.adminId,
          now,
        ]
      );

      results.push({ userId, wallet: (await getWalletByUserId(db, userId))!, txId });
    }

    await db.run(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, ?, 'wallet', ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.adminId,
        `WALLET_${input.operation.toUpperCase()}`,
        input.userIds.join(','),
        input.reason,
        JSON.stringify({ amount: input.amount, txType: input.txType, count: input.userIds.length }),
        input.ipAddress ?? null,
        now,
      ]
    );

    return results;
  });
}

export async function reverseTransactionByAdmin(
  db: DbClient,
  input: { adminId: string; originalTxId: string; reason: string; ipAddress?: string }
): Promise<{ reversalTxId: string; wallet: VirtualWallet }> {
  return db.withTransaction(async () => {
    const orig = await db.get<{
      id: string;
      user_id: string;
      amount: number;
      tx_type: string;
      reason: string;
    }>('SELECT * FROM virtual_point_transactions WHERE id = ?', [input.originalTxId]);

    if (!orig) throw new AppError(404, 'TX_NOT_FOUND', 'Original transaction not found');

    const alreadyReversed = await db.get(
      'SELECT id FROM virtual_point_transactions WHERE reversed_tx_id = ?',
      [orig.id]
    );
    if (alreadyReversed) {
      throw new AppError(409, 'ALREADY_REVERSED', 'This transaction has already been reversed');
    }

    const lockSuffix = db.driver === 'postgres' ? ' FOR UPDATE' : '';
    const wallet = await db.get<{ balance: number }>(
      `SELECT balance FROM virtual_point_wallets WHERE user_id = ?${lockSuffix}`,
      [orig.user_id]
    );
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');

    const curBal = Number(wallet.balance);
    const compensatingAmount = -Number(orig.amount);
    const balanceAfter = curBal + compensatingAmount;
    if (balanceAfter < 0) {
      throw new AppError(
        400,
        'INSUFFICIENT_BALANCE_FOR_REVERSAL',
        'Reversal would result in a negative balance'
      );
    }

    const now = new Date().toISOString();
    const reversalTxId = crypto.randomUUID();
    await db.run('UPDATE virtual_point_wallets SET balance = ?, updated_at = ? WHERE user_id = ?', [
      balanceAfter,
      now,
      orig.user_id,
    ]);

    await db.run(
      `
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reversed_tx_id, created_by, created_at
      ) VALUES (?, ?, 'REVERSAL', ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        reversalTxId,
        orig.user_id,
        compensatingAmount,
        curBal,
        balanceAfter,
        `Reversal of ${orig.id}: ${input.reason}`,
        orig.id,
        input.adminId,
        now,
      ]
    );

    await db.run(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'WALLET_TX_REVERSAL', 'transaction', ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.adminId,
        orig.id,
        input.reason,
        JSON.stringify({ reversalTxId, compensatingAmount }),
        input.ipAddress ?? null,
        now,
      ]
    );

    return { reversalTxId, wallet: (await getWalletByUserId(db, orig.user_id))! };
  });
}

export async function listUsersForAdmin(
  db: DbClient,
  filters: { search?: string; status?: string; role?: string; presence?: string }
) {
  let sql = `
    SELECT p.id, p.username, p.display_name, p.email, p.status, p.can_participate, p.participation_note,
           p.admin_notes, p.suspended_reason, p.last_login_at, p.last_active_at, p.created_at,
           COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role,
           COALESCE(w.balance, 0) AS balance,
           COALESCE(w.total_issued, 0) AS total_issued,
           COALESCE(w.total_staked, 0) AS total_staked,
           COALESCE(w.total_won, 0) AS total_won,
           COALESCE(up.online_status, 'offline') AS online_status,
           (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id = p.id AND s.is_revoked = FALSE AND s.expires_at > ?) AS active_sessions
    FROM profiles p
    LEFT JOIN virtual_point_wallets w ON w.user_id = p.id
    LEFT JOIN user_presence up ON up.user_id = p.id
    WHERE 1=1
  `;
  const params: Array<string> = [new Date().toISOString()];

  if (filters.search) {
    sql +=
      ' AND (LOWER(CAST(p.id AS TEXT)) LIKE LOWER(?) OR LOWER(p.username) LIKE LOWER(?) OR LOWER(p.email) LIKE LOWER(?) OR LOWER(p.display_name) LIKE LOWER(?))';
    const q = `%${filters.search}%`;
    params.push(q, q, q, q);
  }
  if (filters.status && filters.status !== 'all') {
    sql += ' AND p.status = ?';
    params.push(filters.status);
  }
  sql += ' ORDER BY p.created_at DESC';

  const rows = await db.query<Record<string, unknown>>(sql, params);

  return rows
    .filter((r) => !filters.role || filters.role === 'all' || String(r.role) === filters.role)
    .filter((r) => {
      if (!filters.presence || filters.presence === 'all') return true;
      if (filters.presence === 'online') return String(r.online_status) === 'online';
      if (filters.presence === 'offline') return String(r.online_status) !== 'online';
      return true;
    })
    .map((r) => ({
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      email: String(r.email),
      status: r.status as 'active' | 'suspended',
      canParticipate: Boolean(r.can_participate),
      participationNote: r.participation_note ? String(r.participation_note) : null,
      adminNotes: r.admin_notes ? String(r.admin_notes) : null,
      suspendedReason: r.suspended_reason ? String(r.suspended_reason) : null,
      lastLoginAt: toNullableIsoString(r.last_login_at),
      lastActiveAt: toNullableIsoString(r.last_active_at ?? r.last_login_at),
      createdAt: toIsoString(r.created_at),
      role: r.role as UserRole,
      balance: Number(r.balance),
      totalIssued: Number(r.total_issued),
      totalStaked: Number(r.total_staked),
      totalWon: Number(r.total_won),
      onlineStatus: r.online_status as 'online' | 'stale' | 'offline',
      activeSessions: Number(r.active_sessions),
    }));
}

export async function getUserDetailForAdmin(db: DbClient, userId: string) {
  const user = await getUserById(db, userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const wallet = await getWalletByUserId(db, userId);
  const sessions = await db.query(
    'SELECT id, ip_address, user_agent, is_revoked, expires_at, created_at FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
    [userId]
  );
  const transactions = await getUserTransactions(db, userId, 30);
  const predictions = await db.query(
    `
      SELECT pp.*, gr.round_number
      FROM player_predictions pp
      JOIN game_rounds gr ON gr.id = pp.round_id
      WHERE pp.user_id = ?
      ORDER BY pp.created_at DESC LIMIT 30
    `,
    [userId]
  );
  const activityEvents = await db.query(
    'SELECT * FROM user_activity_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
    [userId]
  );

  const { passwordHash: _ignored, ...safeUser } = user;
  return { user: safeUser, wallet, sessions, transactions, predictions, activityEvents };
}

export async function updateUserStatusByAdmin(
  db: DbClient,
  input: {
    adminId: string;
    targetUserId: string;
    status: 'active' | 'suspended';
    reason: string;
    ipAddress?: string;
  }
): Promise<UserProfile> {
  return db.withTransaction(async () => {
    const target = await getUserById(db, input.targetUserId);
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    if (target.role === 'super_admin' && input.status === 'suspended') {
      throw new AppError(400, 'CANNOT_SUSPEND_ADMIN', 'Super Admin cannot be suspended via this action');
    }

    const now = new Date().toISOString();
    await db.run('UPDATE profiles SET status = ?, suspended_reason = ?, updated_at = ? WHERE id = ?', [
      input.status,
      input.status === 'suspended' ? input.reason : null,
      now,
      input.targetUserId,
    ]);
    if (input.status === 'suspended') {
      await db.run('UPDATE user_sessions SET is_revoked = TRUE, updated_at = ? WHERE user_id = ?', [
        now,
        input.targetUserId,
      ]);
    }

    await db.run(
      `
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
    `,
      [
        crypto.randomUUID(),
        input.adminId,
        input.status === 'suspended' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
        input.targetUserId,
        input.reason,
        JSON.stringify({ status: input.status }),
        input.ipAddress ?? null,
        now,
      ]
    );

    const updated = (await getUserById(db, input.targetUserId))!;
    const { passwordHash: _ignored, ...safeUser } = updated;
    return safeUser;
  });
}

export async function createSupportTicket(
  db: DbClient,
  userId: string,
  subject: string,
  message: string
): Promise<SupportTicket> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.run(
    `
    INSERT INTO support_tickets (id, user_id, subject, message, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'OPEN', ?, ?)
  `,
    [id, userId, subject, message, now, now]
  );

  return {
    id,
    userId,
    subject,
    message,
    status: 'OPEN',
    adminReply: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listSupportTickets(db: DbClient, userId?: string): Promise<SupportTicket[]> {
  const rows = userId
    ? await db.query<Record<string, unknown>>(
        `SELECT st.*, p.username FROM support_tickets st JOIN profiles p ON p.id = st.user_id WHERE st.user_id = ? ORDER BY st.created_at DESC`,
        [userId]
      )
    : await db.query<Record<string, unknown>>(
        `SELECT st.*, p.username FROM support_tickets st JOIN profiles p ON p.id = st.user_id ORDER BY st.created_at DESC`
      );

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    username: String(r.username),
    subject: String(r.subject),
    message: String(r.message),
    status: r.status as SupportTicket['status'],
    adminReply: r.admin_reply ? String(r.admin_reply) : null,
    createdAt: toIsoString(r.created_at),
    updatedAt: toIsoString(r.updated_at),
  }));
}
