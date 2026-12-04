import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Advertisement,
  AnnouncementItem,
  AuditLogEntry,
  AuthProviderConfig,
  PlatformSettings,
  PointTransaction,
} from '@wheel-platform/shared';
import { withTransaction } from './database.js';
import { AppError } from './userRepo.js';

export function getPlatformSettings(db: DatabaseSync): PlatformSettings {
  const r = db.prepare('SELECT * FROM platform_settings LIMIT 1').get() as Record<string, unknown>;
  return {
    id: String(r.id),
    platformName: String(r.platform_name),
    platformLogoUrl: String(r.platform_logo_url ?? ''),
    faviconUrl: String(r.favicon_url ?? ''),
    primaryColor: String(r.primary_color),
    accentColor: String(r.accent_color),
    backgroundStyle: String(r.background_style),
    gameTitle: String(r.game_title),
    gameDescription: String(r.game_description ?? ''),
    supportEmail: String(r.support_email ?? ''),
    supportTelegramUrl: String(r.support_telegram_url ?? ''),
    registrationEnabled: Boolean(r.registration_enabled),
    loginEnabled: Boolean(r.login_enabled),
    maintenanceMode: Boolean(r.maintenance_mode),
    announcementBanner: String(r.announcement_banner ?? ''),
    termsUrl: String(r.terms_url ?? '/terms'),
    privacyUrl: String(r.privacy_url ?? '/privacy'),
    footerContent: String(r.footer_content ?? ''),
    socialLinks: JSON.parse(String(r.social_links_json ?? '{}')) as Record<string, string>,
    allowConcurrentSessions: Boolean(r.allow_concurrent_sessions),
  };
}

export function updatePlatformSettings(
  db: DatabaseSync,
  adminId: string,
  patch: Partial<PlatformSettings>,
  ipAddress?: string
): PlatformSettings {
  return withTransaction(db, () => {
    const cur = getPlatformSettings(db);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE platform_settings SET
        platform_name = ?,
        platform_logo_url = ?,
        favicon_url = ?,
        primary_color = ?,
        accent_color = ?,
        background_style = ?,
        game_title = ?,
        game_description = ?,
        support_email = ?,
        support_telegram_url = ?,
        registration_enabled = ?,
        login_enabled = ?,
        maintenance_mode = ?,
        announcement_banner = ?,
        terms_url = ?,
        privacy_url = ?,
        footer_content = ?,
        social_links_json = ?,
        allow_concurrent_sessions = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      patch.platformName ?? cur.platformName,
      patch.platformLogoUrl ?? cur.platformLogoUrl,
      patch.faviconUrl ?? cur.faviconUrl,
      patch.primaryColor ?? cur.primaryColor,
      patch.accentColor ?? cur.accentColor,
      patch.backgroundStyle ?? cur.backgroundStyle,
      patch.gameTitle ?? cur.gameTitle,
      patch.gameDescription ?? cur.gameDescription,
      patch.supportEmail ?? cur.supportEmail,
      patch.supportTelegramUrl ?? cur.supportTelegramUrl,
      (patch.registrationEnabled ?? cur.registrationEnabled) ? 1 : 0,
      (patch.loginEnabled ?? cur.loginEnabled) ? 1 : 0,
      (patch.maintenanceMode ?? cur.maintenanceMode) ? 1 : 0,
      patch.announcementBanner ?? cur.announcementBanner,
      patch.termsUrl ?? cur.termsUrl,
      patch.privacyUrl ?? cur.privacyUrl,
      patch.footerContent ?? cur.footerContent,
      JSON.stringify(patch.socialLinks ?? cur.socialLinks),
      (patch.allowConcurrentSessions ?? cur.allowConcurrentSessions) ? 1 : 0,
      now,
      cur.id
    );

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'PLATFORM_SETTINGS_UPDATED', 'platform_settings', ?, 'Updated platform settings', ?, ?, ?)
    `).run(crypto.randomUUID(), adminId, cur.id, JSON.stringify(patch), ipAddress ?? null, now);

    return getPlatformSettings(db);
  });
}

export function listAdvertisements(db: DatabaseSync, onlyActive = false): Advertisement[] {
  const rows = db
    .prepare('SELECT * FROM advertisements ORDER BY priority DESC, created_at DESC')
    .all() as Array<Record<string, unknown>>;

  const nowMs = Date.now();
  return rows
    .map((r) => ({
      id: String(r.id),
      title: String(r.title),
      description: String(r.description ?? ''),
      imageUrl: r.image_url ? String(r.image_url) : null,
      videoUrl: r.video_url ? String(r.video_url) : null,
      destinationUrl: r.destination_url ? String(r.destination_url) : null,
      placement: r.placement as Advertisement['placement'],
      isEnabled: Boolean(r.is_enabled),
      priority: Number(r.priority),
      startsAt: r.starts_at ? String(r.starts_at) : null,
      endsAt: r.ends_at ? String(r.ends_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }))
    .filter((ad) => {
      if (!onlyActive) return true;
      if (!ad.isEnabled) return false;
      if (ad.startsAt && new Date(ad.startsAt).getTime() > nowMs) return false;
      if (ad.endsAt && new Date(ad.endsAt).getTime() < nowMs) return false;
      return true;
    });
}

export function upsertAdvertisement(
  db: DatabaseSync,
  adminId: string,
  input: Omit<Advertisement, 'id' | 'createdAt' | 'updatedAt'>,
  id?: string,
  ipAddress?: string
): Advertisement {
  return withTransaction(db, () => {
    const now = new Date().toISOString();
    const targetId = id ?? crypto.randomUUID();
    if (id) {
      const existing = db.prepare('SELECT id FROM advertisements WHERE id = ?').get(id);
      if (!existing) throw new AppError(404, 'AD_NOT_FOUND', 'Advertisement not found');
      db.prepare(`
        UPDATE advertisements SET
          title = ?, description = ?, image_url = ?, video_url = ?, destination_url = ?,
          placement = ?, is_enabled = ?, priority = ?, starts_at = ?, ends_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        input.title,
        input.description,
        input.imageUrl || null,
        input.videoUrl || null,
        input.destinationUrl || null,
        input.placement,
        input.isEnabled ? 1 : 0,
        input.priority,
        input.startsAt ?? null,
        input.endsAt ?? null,
        now,
        id
      );
    } else {
      db.prepare(`
        INSERT INTO advertisements (
          id, title, description, image_url, video_url, destination_url,
          placement, is_enabled, priority, starts_at, ends_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        targetId,
        input.title,
        input.description,
        input.imageUrl || null,
        input.videoUrl || null,
        input.destinationUrl || null,
        input.placement,
        input.isEnabled ? 1 : 0,
        input.priority,
        input.startsAt ?? null,
        input.endsAt ?? null,
        now,
        now
      );
    }

    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, ?, 'advertisement', ?, 'Admin advertisement upsert', ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      adminId,
      id ? 'AD_UPDATED' : 'AD_CREATED',
      targetId,
      JSON.stringify({ title: input.title, placement: input.placement, isEnabled: input.isEnabled }),
      ipAddress ?? null,
      now
    );

    return listAdvertisements(db, false).find((a) => a.id === targetId)!;
  });
}

export function deleteAdvertisement(
  db: DatabaseSync,
  adminId: string,
  id: string,
  ipAddress?: string
): void {
  withTransaction(db, () => {
    const info = db.prepare('DELETE FROM advertisements WHERE id = ?').run(id);
    if (info.changes === 0) throw new AppError(404, 'AD_NOT_FOUND', 'Advertisement not found');
    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'AD_DELETED', 'advertisement', ?, 'Deleted advertisement', '{}', ?, ?)
    `).run(crypto.randomUUID(), adminId, id, ipAddress ?? null, new Date().toISOString());
  });
}

export function listAuthProviders(db: DatabaseSync): AuthProviderConfig[] {
  const rows = db
    .prepare('SELECT provider_key, display_name, is_enabled, is_configured FROM authentication_providers ORDER BY provider_key')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    providerKey: String(r.provider_key),
    displayName: String(r.display_name),
    isEnabled: Boolean(r.is_enabled),
    isConfigured: Boolean(r.is_configured),
  }));
}

export function toggleAuthProvider(
  db: DatabaseSync,
  adminId: string,
  providerKey: string,
  isEnabled: boolean,
  ipAddress?: string
): AuthProviderConfig[] {
  return withTransaction(db, () => {
    const existing = db
      .prepare('SELECT * FROM authentication_providers WHERE provider_key = ?')
      .get(providerKey) as { is_configured: number } | undefined;
    if (!existing) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Authentication provider not found');
    if (isEnabled && existing.is_configured === 0) {
      throw new AppError(
        400,
        'PROVIDER_NOT_CONFIGURED',
        `Provider "${providerKey}" does not have server credentials configured yet`
      );
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE authentication_providers SET is_enabled = ?, updated_at = ? WHERE provider_key = ?').run(
      isEnabled ? 1 : 0,
      now,
      providerKey
    );
    db.prepare(`
      INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
      VALUES (?, ?, 'AUTH_PROVIDER_TOGGLED', 'auth_provider', ?, 'Toggled auth method', ?, ?, ?)
    `).run(crypto.randomUUID(), adminId, providerKey, JSON.stringify({ isEnabled }), ipAddress ?? null, now);

    return listAuthProviders(db);
  });
}

export function listAnnouncements(db: DatabaseSync, onlyActive = false): AnnouncementItem[] {
  const sql = onlyActive
    ? 'SELECT * FROM announcements WHERE is_active = 1 ORDER BY created_at DESC'
    : 'SELECT * FROM announcements ORDER BY created_at DESC';
  const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    message: String(r.message),
    severity: r.severity as AnnouncementItem['severity'],
    isActive: Boolean(r.is_active),
    startsAt: r.starts_at ? String(r.starts_at) : null,
    endsAt: r.ends_at ? String(r.ends_at) : null,
    createdAt: String(r.created_at),
  }));
}

export function createAnnouncement(
  db: DatabaseSync,
  adminId: string,
  input: { title: string; message: string; severity: 'info' | 'warning' | 'success'; isActive: boolean }
): AnnouncementItem {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO announcements (id, title, message, severity, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.title, input.message, input.severity, input.isActive ? 1 : 0, now, now);
  db.prepare(`
    INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, created_at)
    VALUES (?, ?, 'ANNOUNCEMENT_CREATED', 'announcement', ?, ?, ?, ?)
  `).run(crypto.randomUUID(), adminId, id, input.title, JSON.stringify(input), now);
  return listAnnouncements(db, false).find((a) => a.id === id)!;
}

export function listAuditLogs(db: DatabaseSync, limit = 100): AuditLogEntry[] {
  const rows = db
    .prepare(`
      SELECT l.*, p.username AS admin_username
      FROM admin_audit_logs l
      JOIN profiles p ON p.id = l.admin_id
      ORDER BY l.created_at DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    adminId: String(r.admin_id),
    adminUsername: String(r.admin_username),
    action: String(r.action),
    targetType: String(r.target_type),
    targetId: r.target_id ? String(r.target_id) : null,
    reason: String(r.reason ?? ''),
    payload: JSON.parse(String(r.payload_json ?? '{}')) as Record<string, unknown>,
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    createdAt: String(r.created_at),
  }));
}

export function listAllTransactionsForAdmin(db: DatabaseSync, limit = 100): PointTransaction[] {
  const rows = db
    .prepare(`
      SELECT t.*, p.username
      FROM virtual_point_transactions t
      JOIN profiles p ON p.id = t.user_id
      ORDER BY t.created_at DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    username: String(r.username),
    txType: r.tx_type as PointTransaction['txType'],
    amount: Number(r.amount),
    balanceBefore: Number(r.balance_before),
    balanceAfter: Number(r.balance_after),
    reason: String(r.reason),
    referenceId: r.reference_id ? String(r.reference_id) : null,
    reversedTxId: r.reversed_tx_id ? String(r.reversed_tx_id) : null,
    createdBy: r.created_by ? String(r.created_by) : null,
    createdAt: String(r.created_at),
  }));
}

export function getAdminOverviewMetrics(db: DatabaseSync, onlinePlayersCount: number) {
  const usersAgg = db
    .prepare(`
      SELECT
        COUNT(*) AS total_users,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users
      FROM profiles
    `)
    .get() as { total_users: number; active_users: number };

  const walletAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_issued), 0) AS total_issued,
        COALESCE(SUM(balance), 0) AS circulating_points
      FROM virtual_point_wallets
    `)
    .get() as { total_issued: number; circulating_points: number };

  const roundsAgg = db.prepare('SELECT COUNT(*) AS total_rounds FROM game_rounds').get() as {
    total_rounds: number;
  };
  const predsAgg = db
    .prepare("SELECT COUNT(*) AS total_predictions FROM player_predictions WHERE status != 'CANCELLED'")
    .get() as { total_predictions: number };
  const adsAgg = db
    .prepare(`
      SELECT COUNT(*) AS total_ads,
             SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END) AS active_ads
      FROM advertisements
    `)
    .get() as { total_ads: number; active_ads: number };

  const numberFrequency = db
    .prepare(`
      SELECT winning_number AS number, COUNT(*) AS count
      FROM game_results
      GROUP BY winning_number
      ORDER BY winning_number ASC
    `)
    .all() as Array<{ number: number; count: number }>;

  const recentRoundsChart = db
    .prepare(`
      SELECT round_number AS roundNumber, winning_number AS winningNumber, total_staked AS totalStaked, total_payout AS totalPayout
      FROM game_results
      ORDER BY round_number DESC
      LIMIT 12
    `)
    .all() as Array<{ roundNumber: number; winningNumber: number; totalStaked: number; totalPayout: number }>;

  return {
    totalUsers: usersAgg.total_users,
    activeUsers: usersAgg.active_users,
    onlinePlayers: onlinePlayersCount,
    totalRounds: roundsAgg.total_rounds,
    totalDemoPointsIssued: walletAgg.total_issued,
    totalDemoPointsInCirculation: walletAgg.circulating_points,
    totalPredictionsSubmitted: predsAgg.total_predictions,
    adsSummary: { total: adsAgg.total_ads, active: adsAgg.active_ads ?? 0 },
    numberFrequency,
    recentRoundsChart: [...recentRoundsChart].reverse(),
    recentAuditLogs: listAuditLogs(db, 10),
  };
}

export function insertAuditLog(
  db: DatabaseSync,
  adminId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  reason: string,
  payload: Record<string, unknown>,
  ipAddress?: string
): void {
  db.prepare(`
    INSERT INTO admin_audit_logs (id, admin_id, action, target_type, target_id, reason, payload_json, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    adminId,
    action,
    targetType,
    targetId,
    reason,
    JSON.stringify(payload),
    ipAddress ?? null,
    new Date().toISOString()
  );
}
