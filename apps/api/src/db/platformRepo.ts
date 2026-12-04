import crypto from 'node:crypto';
import type {
  Advertisement,
  AnnouncementItem,
  AuditLogEntry,
  AuthProviderConfig,
  PlatformSettings,
  PointTransaction,
} from '@wheel-platform/shared';
import {
  parseJsonField,
  toIsoString,
  toNullableIsoString,
  type DbClient,
} from './dbClient.js';
import { AppError } from './userRepo.js';

export async function getPlatformSettings(db: DbClient): Promise<PlatformSettings> {
  const r = (await db.get<Record<string, unknown>>('SELECT * FROM platform_settings LIMIT 1'))!;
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
    socialLinks: parseJsonField<Record<string, string>>(r.social_links_json, {}),
    allowConcurrentSessions: Boolean(r.allow_concurrent_sessions),
  };
}

export async function updatePlatformSettings(
  db: DbClient,
  adminId: string,
  patch: Partial<PlatformSettings>,
  ipAddress?: string
): Promise<PlatformSettings> {
  return db.withTransaction(async () => {
    const cur = await getPlatformSettings(db);
    const now = new Date().toISOString();
    await db.run(
      `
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
    `,
      [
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
        patch.registrationEnabled ?? cur.registrationEnabled,
        patch.loginEnabled ?? cur.loginEnabled,
        patch.maintenanceMode ?? cur.maintenanceMode,
        patch.announcementBanner ?? cur.announcementBanner,
        patch.termsUrl ?? cur.termsUrl,
        patch.privacyUrl ?? cur.privacyUrl,
        patch.footerContent ?? cur.footerContent,
        JSON.stringify(patch.socialLinks ?? cur.socialLinks),
        patch.allowConcurrentSessions ?? cur.allowConcurrentSessions,
        now,
        cur.id,
      ]
    );

    await insertAuditLog(
      db,
      adminId,
      'PLATFORM_SETTINGS_UPDATED',
      'platform_settings',
      cur.id,
      'Updated platform settings',
      patch as Record<string, unknown>,
      ipAddress
    );

    return getPlatformSettings(db);
  });
}

export async function listAdvertisements(db: DbClient, onlyActive = false): Promise<Advertisement[]> {
  const rows = await db.query<Record<string, unknown>>(
    'SELECT * FROM advertisements ORDER BY priority DESC, created_at DESC'
  );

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
      startsAt: toNullableIsoString(r.starts_at),
      endsAt: toNullableIsoString(r.ends_at),
      createdAt: toIsoString(r.created_at),
      updatedAt: toIsoString(r.updated_at),
    }))
    .filter((ad) => {
      if (!onlyActive) return true;
      if (!ad.isEnabled) return false;
      if (ad.startsAt && new Date(ad.startsAt).getTime() > nowMs) return false;
      if (ad.endsAt && new Date(ad.endsAt).getTime() < nowMs) return false;
      return true;
    });
}

export async function upsertAdvertisement(
  db: DbClient,
  adminId: string,
  input: Omit<Advertisement, 'id' | 'createdAt' | 'updatedAt'>,
  id?: string,
  ipAddress?: string
): Promise<Advertisement> {
  return db.withTransaction(async () => {
    const now = new Date().toISOString();
    const targetId = id ?? crypto.randomUUID();
    if (id) {
      const existing = await db.get('SELECT id FROM advertisements WHERE id = ?', [id]);
      if (!existing) throw new AppError(404, 'AD_NOT_FOUND', 'Advertisement not found');
      await db.run(
        `
        UPDATE advertisements SET
          title = ?, description = ?, image_url = ?, video_url = ?, destination_url = ?,
          placement = ?, is_enabled = ?, priority = ?, starts_at = ?, ends_at = ?, updated_at = ?
        WHERE id = ?
      `,
        [
          input.title,
          input.description,
          input.imageUrl || null,
          input.videoUrl || null,
          input.destinationUrl || null,
          input.placement,
          input.isEnabled,
          input.priority,
          input.startsAt ?? null,
          input.endsAt ?? null,
          now,
          id,
        ]
      );
    } else {
      await db.run(
        `
        INSERT INTO advertisements (
          id, title, description, image_url, video_url, destination_url,
          placement, is_enabled, priority, starts_at, ends_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          targetId,
          input.title,
          input.description,
          input.imageUrl || null,
          input.videoUrl || null,
          input.destinationUrl || null,
          input.placement,
          input.isEnabled,
          input.priority,
          input.startsAt ?? null,
          input.endsAt ?? null,
          now,
          now,
        ]
      );
    }

    await insertAuditLog(
      db,
      adminId,
      id ? 'AD_UPDATED' : 'AD_CREATED',
      'advertisement',
      targetId,
      'Admin advertisement upsert',
      { title: input.title, placement: input.placement, isEnabled: input.isEnabled },
      ipAddress
    );

    const all = await listAdvertisements(db, false);
    return all.find((a) => a.id === targetId)!;
  });
}

export async function deleteAdvertisement(
  db: DbClient,
  adminId: string,
  id: string,
  ipAddress?: string
): Promise<void> {
  await db.withTransaction(async () => {
    const info = await db.run('DELETE FROM advertisements WHERE id = ?', [id]);
    if (info.changes === 0) throw new AppError(404, 'AD_NOT_FOUND', 'Advertisement not found');
    await insertAuditLog(db, adminId, 'AD_DELETED', 'advertisement', id, 'Deleted advertisement', {}, ipAddress);
  });
}

export async function listAuthProviders(db: DbClient): Promise<AuthProviderConfig[]> {
  const rows = await db.query<Record<string, unknown>>(
    'SELECT provider_key, display_name, is_enabled, is_configured FROM authentication_providers ORDER BY provider_key'
  );
  return rows.map((r) => ({
    providerKey: String(r.provider_key),
    displayName: String(r.display_name),
    isEnabled: Boolean(r.is_enabled),
    isConfigured: Boolean(r.is_configured),
  }));
}

export async function toggleAuthProvider(
  db: DbClient,
  adminId: string,
  providerKey: string,
  isEnabled: boolean,
  ipAddress?: string
): Promise<AuthProviderConfig[]> {
  return db.withTransaction(async () => {
    const existing = await db.get<{ is_configured: boolean | number }>(
      'SELECT is_configured FROM authentication_providers WHERE provider_key = ?',
      [providerKey]
    );
    if (!existing) throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Authentication provider not found');
    if (isEnabled && !existing.is_configured) {
      throw new AppError(
        400,
        'PROVIDER_NOT_CONFIGURED',
        `Provider "${providerKey}" does not have server credentials configured yet`
      );
    }
    const now = new Date().toISOString();
    await db.run(
      'UPDATE authentication_providers SET is_enabled = ?, updated_at = ? WHERE provider_key = ?',
      [isEnabled, now, providerKey]
    );
    await insertAuditLog(
      db,
      adminId,
      'AUTH_PROVIDER_TOGGLED',
      'auth_provider',
      providerKey,
      'Toggled auth method',
      { isEnabled },
      ipAddress
    );

    return listAuthProviders(db);
  });
}

export async function listAnnouncements(db: DbClient, onlyActive = false): Promise<AnnouncementItem[]> {
  const sql = onlyActive
    ? 'SELECT * FROM announcements WHERE is_active = TRUE ORDER BY created_at DESC'
    : 'SELECT * FROM announcements ORDER BY created_at DESC';
  const rows = await db.query<Record<string, unknown>>(sql);
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    message: String(r.message),
    severity: r.severity as AnnouncementItem['severity'],
    isActive: Boolean(r.is_active),
    startsAt: toNullableIsoString(r.starts_at),
    endsAt: toNullableIsoString(r.ends_at),
    createdAt: toIsoString(r.created_at),
  }));
}

export async function createAnnouncement(
  db: DbClient,
  adminId: string,
  input: { title: string; message: string; severity: 'info' | 'warning' | 'success'; isActive: boolean }
): Promise<AnnouncementItem> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.run(
    `
    INSERT INTO announcements (id, title, message, severity, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,
    [id, input.title, input.message, input.severity, input.isActive, now, now]
  );
  await insertAuditLog(db, adminId, 'ANNOUNCEMENT_CREATED', 'announcement', id, input.title, input);
  const all = await listAnnouncements(db, false);
  return all.find((a) => a.id === id)!;
}

export async function listAuditLogs(db: DbClient, limit = 100): Promise<AuditLogEntry[]> {
  const rows = await db.query<Record<string, unknown>>(
    `
      SELECT l.*, p.username AS admin_username
      FROM admin_audit_logs l
      JOIN profiles p ON p.id = l.admin_id
      ORDER BY l.created_at DESC
      LIMIT ?
    `,
    [limit]
  );

  return rows.map((r) => ({
    id: String(r.id),
    adminId: String(r.admin_id),
    adminUsername: String(r.admin_username),
    action: String(r.action),
    targetType: String(r.target_type),
    targetId: r.target_id ? String(r.target_id) : null,
    reason: String(r.reason ?? ''),
    previousValue: r.previous_value_json
      ? parseJsonField<Record<string, unknown> | null>(r.previous_value_json, null)
      : null,
    newValue: r.new_value_json
      ? parseJsonField<Record<string, unknown> | null>(r.new_value_json, null)
      : null,
    requestId: r.request_id ? String(r.request_id) : null,
    success: r.success !== undefined && r.success !== null ? Boolean(r.success) : true,
    payload: parseJsonField<Record<string, unknown>>(r.payload_json, {}),
    ipAddress: r.ip_address ? String(r.ip_address) : null,
    createdAt: toIsoString(r.created_at),
  }));
}

export async function listAllTransactionsForAdmin(db: DbClient, limit = 100): Promise<PointTransaction[]> {
  const rows = await db.query<Record<string, unknown>>(
    `
      SELECT t.*, p.username
      FROM virtual_point_transactions t
      JOIN profiles p ON p.id = t.user_id
      ORDER BY t.created_at DESC
      LIMIT ?
    `,
    [limit]
  );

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
    createdAt: toIsoString(r.created_at),
  }));
}

export async function getAdminOverviewMetrics(db: DbClient, onlinePlayersCount: number) {
  const usersAgg = (await db.get<{ total_users: number; active_users: number }>(`
    SELECT
      COUNT(*) AS total_users,
      SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_users
    FROM profiles
  `))!;

  const walletAgg = (await db.get<{ total_issued: number; circulating_points: number }>(`
    SELECT
      COALESCE(SUM(total_issued), 0) AS total_issued,
      COALESCE(SUM(balance), 0) AS circulating_points
    FROM virtual_point_wallets
  `))!;

  const roundsAgg = (await db.get<{ total_rounds: number }>(
    'SELECT COUNT(*) AS total_rounds FROM game_rounds'
  ))!;
  const predsAgg = (await db.get<{ total_predictions: number }>(
    "SELECT COUNT(*) AS total_predictions FROM player_predictions WHERE status != 'CANCELLED'"
  ))!;
  const adsAgg = (await db.get<{ total_ads: number; active_ads: number }>(`
    SELECT COUNT(*) AS total_ads,
           SUM(CASE WHEN is_enabled = TRUE THEN 1 ELSE 0 END) AS active_ads
    FROM advertisements
  `))!;

  const numberFrequency = await db.query<{ number: number; count: number }>(`
    SELECT winning_number AS number, COUNT(*) AS count
    FROM game_results
    GROUP BY winning_number
    ORDER BY winning_number ASC
  `);

  const recentRoundsChart = await db.query<{
    roundNumber: number;
    winningNumber: number;
    totalStaked: number;
    totalPayout: number;
  }>(`
    SELECT round_number AS "roundNumber", winning_number AS "winningNumber", total_staked AS "totalStaked", total_payout AS "totalPayout"
    FROM game_results
    ORDER BY round_number DESC
    LIMIT 12
  `);

  return {
    totalUsers: Number(usersAgg.total_users),
    activeUsers: Number(usersAgg.active_users ?? 0),
    onlinePlayers: onlinePlayersCount,
    totalRounds: Number(roundsAgg.total_rounds),
    totalDemoPointsIssued: Number(walletAgg.total_issued),
    totalDemoPointsInCirculation: Number(walletAgg.circulating_points),
    totalPredictionsSubmitted: Number(predsAgg.total_predictions),
    adsSummary: { total: Number(adsAgg.total_ads), active: Number(adsAgg.active_ads ?? 0) },
    numberFrequency: numberFrequency.map((n) => ({
      number: Number(n.number),
      count: Number(n.count),
    })),
    recentRoundsChart: [...recentRoundsChart]
      .reverse()
      .map((r) => ({
        roundNumber: Number(r.roundNumber),
        winningNumber: Number(r.winningNumber),
        totalStaked: Number(r.totalStaked),
        totalPayout: Number(r.totalPayout),
      })),
    recentAuditLogs: await listAuditLogs(db, 10),
  };
}

export async function insertAuditLog(
  db: DbClient,
  adminId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  reason: string,
  payload: Record<string, unknown>,
  ipAddress?: string,
  extra?: {
    previousValue?: Record<string, unknown> | null;
    newValue?: Record<string, unknown> | null;
    requestId?: string | null;
    success?: boolean;
  }
): Promise<void> {
  await db.run(
    `
    INSERT INTO admin_audit_logs (
      id, admin_id, action, target_type, target_id, reason, payload_json,
      previous_value_json, new_value_json, request_id, success, ip_address, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      crypto.randomUUID(),
      adminId,
      action,
      targetType,
      targetId,
      reason,
      JSON.stringify(payload),
      extra?.previousValue ? JSON.stringify(extra.previousValue) : null,
      extra?.newValue ? JSON.stringify(extra.newValue) : null,
      extra?.requestId ?? null,
      extra?.success !== false,
      ipAddress ?? null,
      new Date().toISOString(),
    ]
  );
}
