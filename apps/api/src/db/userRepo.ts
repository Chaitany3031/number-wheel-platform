import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  PointTransaction,
  PointTxType,
  SupportTicket,
  UserProfile,
  UserRole,
  VirtualWallet,
} from '@wheel-platform/shared';
import { withTransaction } from './database.js';
import { hashPassword } from '../utils/crypto.js';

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
  suspended_reason: string | null;
  last_login_at: string | null;
  created_at: string;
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
    suspendedReason: row.suspended_reason,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

export function getUserById(db: DatabaseSync, userId: string): (UserProfile & { passwordHash: string | null }) | null {
  const row = db
    .prepare(`
      SELECT p.*,
        COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role
      FROM profiles p
      WHERE p.id = ?
    `)
    .get(userId) as ProfileRow | undefined;

  if (!row) return null;
  return { ...mapProfile(row), passwordHash: row.password_hash };
}

export function getUserByIdentifier(
  db: DatabaseSync,
  identifier: string
): (UserProfile & { passwordHash: string | null }) | null {
  const row = db
    .prepare(`
      SELECT p.*,
        COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role
      FROM profiles p
      WHERE LOWER(p.email) = LOWER(?) OR LOWER(p.username) = LOWER(?)
      LIMIT 1
    `)
    .get(identifier, identifier) as ProfileRow | undefined;

  if (!row) return null;
  return { ...mapProfile(row), passwordHash: row.password_hash };
}

export function createPlayerUser(
  db: DatabaseSync,
  input: { username: string; displayName: string; email: string; password: string }
): { user: UserProfile; wallet: VirtualWallet } {
  return withTransaction(db, () => {
    const dup = db
      .prepare('SELECT id FROM profiles WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)')
      .get(input.email, input.username);
    if (dup) {
      throw new AppError(409, 'USER_EXISTS', 'Username or email is already registered');
    }

    const cfg = db
      .prepare('SELECT initial_demo_points, registration_bonus_points FROM game_configurations LIMIT 1')
      .get() as { initial_demo_points: number; registration_bonus_points: number } | undefined;

    const grant = Math.max(0, cfg?.registration_bonus_points ?? cfg?.initial_demo_points ?? 1000);
    const now = new Date().toISOString();
    const userId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO profiles (id, username, display_name, email, password_hash, status, last_login_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).run(userId, input.username, input.displayName, input.email.toLowerCase(), hashPassword(input.password), now, now, now);

    db.prepare(`
      INSERT INTO user_roles (id, user_id, role, created_at, updated_at)
      VALUES (?, ?, 'player', ?, ?)
    `).run(crypto.randomUUID(), userId, now, now);

    db.prepare(`
      INSERT INTO virtual_point_wallets (id, user_id, balance, total_issued, total_staked, total_won, created_at, updated_at)
      VALUES (?, ?, ?, ?, 0, 0, ?, ?)
    `).run(crypto.randomUUID(), userId, grant, grant, now, now);

    if (grant > 0) {
      db.prepare(`
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, created_at
        ) VALUES (?, ?, 'REGISTRATION_BONUS', ?, 0, ?, 'Welcome free-to-play demo points', ?)
      `).run(crypto.randomUUID(), userId, grant, grant, now);
    }

    const user = getUserById(db, userId)!;
    const wallet = getWalletByUserId(db, userId)!;
    return { user, wallet };
  });
}

export function getWalletByUserId(db: DatabaseSync, userId: string): VirtualWallet | null {
  const row = db
    .prepare('SELECT * FROM virtual_point_wallets WHERE user_id = ?')
    .get(userId) as
    | {
        user_id: string;
        balance: number;
        total_issued: number;
        total_staked: number;
        total_won: number;
        last_daily_claim_at: string | null;
      }
    | undefined;
  if (!row) return null;
  return {
    userId: row.user_id,
    balance: row.balance,
    totalIssued: row.total_issued,
    totalStaked: row.total_staked,
    totalWon: row.total_won,
    lastDailyClaimAt: row.last_daily_claim_at,
  };
}

export function createSession(
  db: DatabaseSync,
  input: {
    userId: string;
    tokenJti: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: string;
    allowConcurrent: boolean;
  }
): void {
  withTransaction(db, () => {
    const now = new Date().toISOString();
    if (!input.allowConcurrent) {
      db.prepare('UPDATE user_sessions SET is_revoked = 1, updated_at = ? WHERE user_id = ? AND is_revoked = 0').run(
        now,
        input.userId
      );
    }
    db.prepare(`
      INSERT INTO user_sessions (id, user_id, token_jti, ip_address, user_agent, is_revoked, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.userId,
      input.tokenJti,
      input.ipAddress ?? null,
      input.userAgent ?? null,
      input.expiresAt,
      now,
      now
    );
    db.prepare('UPDATE profiles SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, input.userId);
  });
}

export function isSessionActive(db: DatabaseSync, jti: string): boolean {
  const row = db
    .prepare('SELECT is_revoked, expires_at FROM user_sessions WHERE token_jti = ?')
    .get(jti) as { is_revoked: number; expires_at: string } | undefined;
  if (!row) return false;
  if (row.is_revoked === 1) return false;
  return new Date(row.expires_at).getTime() > Date.now();
}

export function revokeSessionByJti(db: DatabaseSync, jti: string): void {
  db.prepare('UPDATE user_sessions SET is_revoked = 1, updated_at = ? WHERE token_jti = ?').run(
    new Date().toISOString(),
    jti
  );
}

export function revokeAllUserSessions(db: DatabaseSync, userId: string): number {
  const info = db
    .prepare('UPDATE user_sessions SET is_revoked = 1, updated_at = ? WHERE user_id = ? AND is_revoked = 0')
    .run(new Date().toISOString(), userId);
  return Number(info.changes);
}

export function getUserTransactions(db: DatabaseSync, userId: string, limit = 50): PointTransaction[] {
  const rows = db
    .prepare(`
      SELECT t.*, p.username
      FROM virtual_point_transactions t
      JOIN profiles p ON p.id = t.user_id
      WHERE t.user_id = ?
      ORDER BY t.created_at DESC
      LIMIT ?
    `)
    .all(userId, limit) as Array<{
    id: string;
    user_id: string;
    username: string;
    tx_type: PointTxType;
    amount: number;
    balance_before: number;
    balance_after: number;
    reason: string;
    reference_id: string | null;
    reversed_tx_id: string | null;
    created_by: string | null;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    username: r.username,
    txType: r.tx_type,
    amount: r.amount,
    balanceBefore: r.balance_before,
    balanceAfter: r.balance_after,
    reason: r.reason,
    referenceId: r.reference_id,
    reversedTxId: r.reversed_tx_id,
    createdBy: r.created_by,
    createdAt: r.created_at,
  }));
}

export function claimDailyAllowance(
  db: DatabaseSync,
  userId: string
): { wallet: VirtualWallet; granted: number } {
  return withTransaction(db, () => {
    const cfg = db
      .prepare('SELECT daily_allowance_points, max_wallet_cap FROM game_configurations LIMIT 1')
      .get() as { daily_allowance_points: number; max_wallet_cap: number };
    const wallet = db
      .prepare('SELECT * FROM virtual_point_wallets WHERE user_id = ?')
      .get(userId) as
      | { balance: number; total_issued: number; last_daily_claim_at: string | null }
      | undefined;

    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    if (cfg.daily_allowance_points <= 0) {
      throw new AppError(400, 'DAILY_DISABLED', 'Daily demo allowance is currently disabled');
    }
    if (wallet.last_daily_claim_at) {
      const elapsed = Date.now() - new Date(wallet.last_daily_claim_at).getTime();
      if (elapsed < 24 * 3600 * 1000) {
        const remainingMin = Math.ceil((24 * 3600 * 1000 - elapsed) / 60000);
        throw new AppError(
          429,
          'DAILY_ALREADY_CLAIMED',
          `Daily demo points already claimed. Try again in ${remainingMin} minutes.`
        );
      }
    }

    const granted = Math.min(cfg.daily_allowance_points, Math.max(0, cfg.max_wallet_cap - wallet.balance));
    if (granted <= 0) {
      throw new AppError(400, 'WALLET_AT_CAP', 'Demo wallet is already at maximum configured cap');
    }

    const now = new Date().toISOString();
    const after = wallet.balance + granted;
    db.prepare(`
      UPDATE virtual_point_wallets
      SET balance = ?, total_issued = total_issued + ?, last_daily_claim_at = ?, updated_at = ?
      WHERE user_id = ?
    `).run(after, granted, now, now, userId);

    db.prepare(`
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, created_at
      ) VALUES (?, ?, 'DAILY_ALLOWANCE', ?, ?, ?, 'Daily free demo-point allowance claim', ?)
    `).run(crypto.randomUUID(), userId, granted, wallet.balance, after, now);

    return { wallet: getWalletByUserId(db, userId)!, granted };
  });
}

export function adjustWalletsByAdmin(
  db: DatabaseSync,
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
): Array<{ userId: string; wallet: VirtualWallet; txId: string }> {
  return withTransaction(db, () => {
    const existingBatch = db
      .prepare('SELECT id, user_id FROM virtual_point_transactions WHERE idempotency_key LIKE ?')
      .all(`${input.idempotencyKey}:%`) as Array<{ id: string; user_id: string }>;

    if (existingBatch.length > 0) {
      return existingBatch.map((b) => ({
        userId: b.user_id,
        wallet: getWalletByUserId(db, b.user_id)!,
        txId: b.id,
      }));
    }

    const cfg = db.prepare('SELECT max_wallet_cap FROM game_configurations LIMIT 1').get() as {
      max_wallet_cap: number;
    };
    const now = new Date().toISOString();
    const results: Array<{ userId: string; wallet: VirtualWallet; txId: string }> = [];

    for (const userId of input.userIds) {
      const wallet = db
        .prepare('SELECT balance FROM virtual_point_wallets WHERE user_id = ?')
        .get(userId) as { balance: number } | undefined;
      if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', `Wallet missing for user ${userId}`);

      const signedAmount = input.operation === 'credit' ? input.amount : -input.amount;
      const balanceAfter = wallet.balance + signedAmount;
      if (balanceAfter < 0) {
        throw new AppError(400, 'INSUFFICIENT_BALANCE', `User ${userId} has insufficient demo points to deduct`);
      }
      if (balanceAfter > cfg.max_wallet_cap) {
        throw new AppError(400, 'WALLET_CAP_EXCEEDED', `Balance would exceed configured cap (${cfg.max_wallet_cap})`);
      }

      db.prepare(`
        UPDATE virtual_point_wallets
        SET balance = ?,
            total_issued = total_issued + ?,
            updated_at = ?
        WHERE user_id = ?
      `).run(balanceAfter, input.operation === 'credit' ? input.amount : 0, now, userId);

      const txId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, idempotency_key, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        txId,
        userId,
        input.txType,
        signedAmount,
        wallet.balance,
        balanceAfter,
        input.reason,
        `${input.idempotencyKey}:${userId}`,
        input.adminId,
        now
      );

      results.push({ userId, wallet: getWalletByUserId(db, userId)!, txId });
    }

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, ?, 'wallet', ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.adminId,
      `WALLET_${input.operation.toUpperCase()}`,
      input.userIds.join(','),
      input.reason,
      JSON.stringify({ amount: input.amount, txType: input.txType, count: input.userIds.length }),
      input.ipAddress ?? null,
      now
    );

    return results;
  });
}

export function reverseTransactionByAdmin(
  db: DatabaseSync,
  input: { adminId: string; originalTxId: string; reason: string; ipAddress?: string }
): { reversalTxId: string; wallet: VirtualWallet } {
  return withTransaction(db, () => {
    const orig = db
      .prepare('SELECT * FROM virtual_point_transactions WHERE id = ?')
      .get(input.originalTxId) as
      | { id: string; user_id: string; amount: number; tx_type: string; reason: string }
      | undefined;

    if (!orig) throw new AppError(404, 'TX_NOT_FOUND', 'Original transaction not found');

    const alreadyReversed = db
      .prepare('SELECT id FROM virtual_point_transactions WHERE reversed_tx_id = ?')
      .get(orig.id);
    if (alreadyReversed) {
      throw new AppError(409, 'ALREADY_REVERSED', 'This transaction has already been reversed');
    }

    const wallet = db
      .prepare('SELECT balance FROM virtual_point_wallets WHERE user_id = ?')
      .get(orig.user_id) as { balance: number } | undefined;
    if (!wallet) throw new AppError(404, 'WALLET_NOT_FOUND', 'Wallet not found');

    const compensatingAmount = -orig.amount;
    const balanceAfter = wallet.balance + compensatingAmount;
    if (balanceAfter < 0) {
      throw new AppError(400, 'INSUFFICIENT_BALANCE_FOR_REVERSAL', 'Reversal would result in a negative balance');
    }

    const now = new Date().toISOString();
    const reversalTxId = crypto.randomUUID();
    db.prepare('UPDATE virtual_point_wallets SET balance = ?, updated_at = ? WHERE user_id = ?').run(
      balanceAfter,
      now,
      orig.user_id
    );

    db.prepare(`
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, reversed_tx_id, created_by, created_at
      ) VALUES (?, ?, 'REVERSAL', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reversalTxId,
      orig.user_id,
      compensatingAmount,
      wallet.balance,
      balanceAfter,
      `Reversal of ${orig.id}: ${input.reason}`,
      orig.id,
      input.adminId,
      now
    );

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'WALLET_TX_REVERSAL', 'transaction', ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.adminId,
      orig.id,
      input.reason,
      JSON.stringify({ reversalTxId, compensatingAmount }),
      input.ipAddress ?? null,
      now
    );

    return { reversalTxId, wallet: getWalletByUserId(db, orig.user_id)! };
  });
}

export function listUsersForAdmin(
  db: DatabaseSync,
  filters: { search?: string; status?: string; role?: string }
) {
  let sql = `
    SELECT p.id, p.username, p.display_name, p.email, p.status, p.suspended_reason, p.last_login_at, p.created_at,
           COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role,
           COALESCE(w.balance, 0) AS balance,
           COALESCE(w.total_issued, 0) AS total_issued,
           COALESCE(w.total_staked, 0) AS total_staked,
           COALESCE(w.total_won, 0) AS total_won,
           (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id = p.id AND s.is_revoked = 0 AND s.expires_at > ?) AS active_sessions
    FROM profiles p
    LEFT JOIN virtual_point_wallets w ON w.user_id = p.id
    WHERE 1=1
  `;
  const params: Array<string> = [new Date().toISOString()];

  if (filters.search) {
    sql += ' AND (LOWER(p.username) LIKE LOWER(?) OR LOWER(p.email) LIKE LOWER(?) OR LOWER(p.display_name) LIKE LOWER(?))';
    const q = `%${filters.search}%`;
    params.push(q, q, q);
  }
  if (filters.status && filters.status !== 'all') {
    sql += ' AND p.status = ?';
    params.push(filters.status);
  }
  sql += ' ORDER BY p.created_at DESC';

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string;
    username: string;
    display_name: string;
    email: string;
    status: 'active' | 'suspended';
    suspended_reason: string | null;
    last_login_at: string | null;
    created_at: string;
    role: UserRole;
    balance: number;
    total_issued: number;
    total_staked: number;
    total_won: number;
    active_sessions: number;
  }>;

  return rows
    .filter((r) => !filters.role || filters.role === 'all' || r.role === filters.role)
    .map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      email: r.email,
      status: r.status,
      suspendedReason: r.suspended_reason,
      lastLoginAt: r.last_login_at,
      createdAt: r.created_at,
      role: r.role,
      balance: r.balance,
      totalIssued: r.total_issued,
      totalStaked: r.total_staked,
      totalWon: r.total_won,
      activeSessions: r.active_sessions,
    }));
}

export function getUserDetailForAdmin(db: DatabaseSync, userId: string) {
  const user = getUserById(db, userId);
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  const wallet = getWalletByUserId(db, userId);
  const sessions = db
    .prepare('SELECT id, ip_address, user_agent, is_revoked, expires_at, created_at FROM user_sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(userId);
  const transactions = getUserTransactions(db, userId, 30);
  const predictions = db
    .prepare(`
      SELECT pp.*, gr.round_number
      FROM player_predictions pp
      JOIN game_rounds gr ON gr.id = pp.round_id
      WHERE pp.user_id = ?
      ORDER BY pp.created_at DESC LIMIT 30
    `)
    .all(userId);

  const { passwordHash: _ignored, ...safeUser } = user;
  return { user: safeUser, wallet, sessions, transactions, predictions };
}

export function updateUserStatusByAdmin(
  db: DatabaseSync,
  input: { adminId: string; targetUserId: string; status: 'active' | 'suspended'; reason: string; ipAddress?: string }
): UserProfile {
  return withTransaction(db, () => {
    const target = getUserById(db, input.targetUserId);
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    if (target.role === 'super_admin' && input.status === 'suspended') {
      throw new AppError(400, 'CANNOT_SUSPEND_ADMIN', 'Super Admin cannot be suspended via this action');
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE profiles SET status = ?, suspended_reason = ?, updated_at = ? WHERE id = ?').run(
      input.status,
      input.status === 'suspended' ? input.reason : null,
      now,
      input.targetUserId
    );
    if (input.status === 'suspended') {
      db.prepare('UPDATE user_sessions SET is_revoked = 1, updated_at = ? WHERE user_id = ?').run(
        now,
        input.targetUserId
      );
    }

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      input.adminId,
      input.status === 'suspended' ? 'USER_SUSPENDED' : 'USER_REACTIVATED',
      input.targetUserId,
      input.reason,
      JSON.stringify({ status: input.status }),
      input.ipAddress ?? null,
      now
    );

    const { passwordHash: _ignored, ...safeUser } = getUserById(db, input.targetUserId)!;
    return safeUser;
  });
}

export function createSupportTicket(
  db: DatabaseSync,
  userId: string,
  subject: string,
  message: string
): SupportTicket {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_tickets (id, user_id, subject, message, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'OPEN', ?, ?)
  `).run(id, userId, subject, message, now, now);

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

export function listSupportTickets(db: DatabaseSync, userId?: string): SupportTicket[] {
  const sql = userId
    ? `SELECT st.*, p.username FROM support_tickets st JOIN profiles p ON p.id = st.user_id WHERE st.user_id = ? ORDER BY st.created_at DESC`
    : `SELECT st.*, p.username FROM support_tickets st JOIN profiles p ON p.id = st.user_id ORDER BY st.created_at DESC`;
  const rows = (userId ? db.prepare(sql).all(userId) : db.prepare(sql).all()) as Array<{
    id: string;
    user_id: string;
    username: string;
    subject: string;
    message: string;
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
    admin_reply: string | null;
    created_at: string;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    username: r.username,
    subject: r.subject,
    message: r.message,
    status: r.status,
    adminReply: r.admin_reply,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}
