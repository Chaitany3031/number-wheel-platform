import crypto from 'node:crypto';
import type {
  LiveActivityEvent,
  PresenceStatus,
  UserPresenceRecord,
  UserRole,
  UserStatus,
} from '@wheel-platform/shared';
import { parseJsonField, toIsoString, type DbClient } from './dbClient.js';
import { AppError, getUserById } from './userRepo.js';
import { insertAuditLog } from './platformRepo.js';

export async function recordActivityEvent(
  db: DbClient,
  input: {
    eventType: string;
    userId?: string | null;
    username?: string | null;
    roundId?: string | null;
    message: string;
    metadata?: Record<string, unknown>;
  }
): Promise<LiveActivityEvent> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const metadata = input.metadata ?? {};
  await db.run(
    `
    INSERT INTO user_activity_events (
      id, event_type, user_id, username, round_id, message, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      id,
      input.eventType,
      input.userId ?? null,
      input.username ?? null,
      input.roundId ?? null,
      input.message,
      JSON.stringify(metadata),
      createdAt,
    ]
  );

  return {
    id,
    eventType: input.eventType,
    userId: input.userId ?? null,
    username: input.username ?? null,
    roundId: input.roundId ?? null,
    message: input.message,
    metadata,
    createdAt,
  };
}

export async function listActivityEvents(
  db: DbClient,
  opts?: { userId?: string; limit?: number }
): Promise<LiveActivityEvent[]> {
  const limit = opts?.limit ?? 80;
  const rows = opts?.userId
    ? await db.query<Record<string, unknown>>(
        'SELECT * FROM user_activity_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
        [opts.userId, limit]
      )
    : await db.query<Record<string, unknown>>(
        'SELECT * FROM user_activity_events ORDER BY created_at DESC LIMIT ?',
        [limit]
      );

  return rows.map((r) => ({
    id: String(r.id),
    eventType: String(r.event_type),
    userId: r.user_id ? String(r.user_id) : null,
    username: r.username ? String(r.username) : null,
    roundId: r.round_id ? String(r.round_id) : null,
    message: String(r.message),
    metadata: parseJsonField<Record<string, unknown>>(r.metadata_json, {}),
    createdAt: toIsoString(r.created_at),
  }));
}

export async function upsertUserPresence(
  db: DbClient,
  input: {
    userId: string;
    sessionId: string | null;
    onlineStatus: PresenceStatus;
    connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
    currentRoundId?: string | null;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await db.get<{ user_id: string }>(
    'SELECT user_id FROM user_presence WHERE user_id = ?',
    [input.userId]
  );

  if (existing) {
    await db.run(
      `
      UPDATE user_presence
      SET session_id = ?,
          online_status = ?,
          connection_status = ?,
          current_round_id = COALESCE(?, current_round_id),
          last_seen_at = ?,
          disconnected_at = CASE WHEN ? = 'offline' THEN ? ELSE NULL END
      WHERE user_id = ?
    `,
      [
        input.sessionId,
        input.onlineStatus,
        input.connectionStatus,
        input.currentRoundId ?? null,
        now,
        input.onlineStatus,
        now,
        input.userId,
      ]
    );
  } else {
    await db.run(
      `
      INSERT INTO user_presence (
        user_id, session_id, online_status, connection_status, current_room,
        current_round_id, joined_at, last_seen_at, disconnected_at
      ) VALUES (?, ?, ?, ?, 'main_arena', ?, ?, ?, NULL)
    `,
      [
        input.userId,
        input.sessionId,
        input.onlineStatus,
        input.connectionStatus,
        input.currentRoundId ?? null,
        now,
        now,
      ]
    );
  }

  await db.run('UPDATE profiles SET last_active_at = ?, updated_at = ? WHERE id = ?', [
    now,
    now,
    input.userId,
  ]);
}

export async function touchPresenceHeartbeat(
  db: DbClient,
  userId: string,
  roundId?: string | null
): Promise<void> {
  const now = new Date().toISOString();
  await db.run(
    `
    UPDATE user_presence
    SET online_status = 'online',
        connection_status = 'connected',
        current_round_id = COALESCE(?, current_round_id),
        last_seen_at = ?,
        disconnected_at = NULL
    WHERE user_id = ?
  `,
    [roundId ?? null, now, userId]
  );
  await db.run('UPDATE profiles SET last_active_at = ? WHERE id = ?', [now, userId]);
}

export async function listLivePresences(
  db: DbClient,
  currentRoundId: string | null,
  currentRoundNumber: number | null
): Promise<UserPresenceRecord[]> {
  const rows = await db.query<Record<string, unknown>>(
    `
      SELECT
        p.id AS user_id,
        p.username,
        p.display_name,
        p.status AS account_status,
        p.can_participate,
        p.last_active_at,
        p.created_at,
        COALESCE((SELECT role FROM user_roles ur WHERE ur.user_id = p.id ORDER BY CASE role WHEN 'super_admin' THEN 0 ELSE 1 END LIMIT 1), 'player') AS role,
        up.session_id,
        COALESCE(up.online_status, 'offline') AS online_status,
        COALESCE(up.connection_status, 'disconnected') AS connection_status,
        COALESCE(up.current_room, 'main_arena') AS current_room,
        COALESCE(up.joined_at, p.created_at) AS joined_at,
        COALESCE(up.last_seen_at, p.last_login_at, p.created_at) AS last_seen_at,
        (SELECT COUNT(*) FROM player_predictions pp WHERE pp.user_id = p.id AND pp.round_id = ? AND pp.status != 'CANCELLED') AS round_picks
      FROM profiles p
      LEFT JOIN user_presence up ON up.user_id = p.id
      ORDER BY
        CASE COALESCE(up.online_status, 'offline') WHEN 'online' THEN 0 WHEN 'stale' THEN 1 ELSE 2 END,
        last_seen_at DESC
    `,
    [currentRoundId]
  );

  return rows.map((r) => ({
    userId: String(r.user_id),
    sessionId: r.session_id ? String(r.session_id) : null,
    username: String(r.username),
    displayName: String(r.display_name),
    role: r.role as UserRole,
    accountStatus: r.account_status as UserStatus,
    onlineStatus: r.online_status as PresenceStatus,
    connectionStatus: r.connection_status as UserPresenceRecord['connectionStatus'],
    currentRoom: String(r.current_room),
    currentRoundId,
    currentRoundNumber,
    canParticipate: Boolean(r.can_participate),
    hasParticipatedCurrentRound: Number(r.round_picks ?? 0) > 0,
    joinedAt: toIsoString(r.joined_at),
    lastSeenAt: toIsoString(r.last_seen_at),
    lastActiveAt: r.last_active_at ? toIsoString(r.last_active_at) : toIsoString(r.last_seen_at),
  }));
}

export async function updateParticipationByAdmin(
  db: DbClient,
  input: {
    adminId: string;
    targetUserId: string;
    canParticipate: boolean;
    reason: string;
    requestId?: string;
    ipAddress?: string;
  }
) {
  return db.withTransaction(async () => {
    const target = await getUserById(db, input.targetUserId);
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

    const prev = { canParticipate: target.canParticipate, participationNote: target.participationNote ?? null };
    const next = { canParticipate: input.canParticipate, participationNote: input.reason };
    const now = new Date().toISOString();

    await db.run(
      `
      UPDATE profiles
      SET can_participate = ?, participation_note = ?, updated_at = ?
      WHERE id = ?
    `,
      [input.canParticipate, input.reason, now, input.targetUserId]
    );

    await insertAuditLog(
      db,
      input.adminId,
      input.canParticipate ? 'PARTICIPATION_ENABLED' : 'PARTICIPATION_DISABLED',
      'user_participation',
      input.targetUserId,
      input.reason,
      { username: target.username, canParticipate: input.canParticipate },
      input.ipAddress,
      { previousValue: prev, newValue: next, requestId: input.requestId, success: true }
    );

    const updated = (await getUserById(db, input.targetUserId))!;
    const { passwordHash: _ignored, ...safeUser } = updated;
    return safeUser;
  });
}

export async function updateAdminNotesByAdmin(
  db: DbClient,
  input: {
    adminId: string;
    targetUserId: string;
    adminNotes: string;
    reason: string;
    requestId?: string;
    ipAddress?: string;
  }
) {
  return db.withTransaction(async () => {
    const target = await getUserById(db, input.targetUserId);
    if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    const now = new Date().toISOString();

    await db.run('UPDATE profiles SET admin_notes = ?, updated_at = ? WHERE id = ?', [
      input.adminNotes,
      now,
      input.targetUserId,
    ]);

    await insertAuditLog(
      db,
      input.adminId,
      'ADMIN_NOTES_UPDATED',
      'user_profile',
      input.targetUserId,
      input.reason,
      { username: target.username },
      input.ipAddress,
      {
        previousValue: { adminNotes: target.adminNotes ?? '' },
        newValue: { adminNotes: input.adminNotes },
        requestId: input.requestId,
        success: true,
      }
    );

    const updated = (await getUserById(db, input.targetUserId))!;
    const { passwordHash: _ignored, ...safeUser } = updated;
    return safeUser;
  });
}
