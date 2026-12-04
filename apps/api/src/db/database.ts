import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { computeCommitHash, deriveUnbiasedIndexFromSeed } from '@wheel-platform/shared';
import { env } from '../config/env.js';
import { createDbClient, type DbClient } from './dbClient.js';
import { generateCryptographicSeedHex, hashPassword } from '../utils/crypto.js';

let singletonDb: DbClient | null = null;

export function getDb(customSqlitePath?: string): DbClient {
  if (singletonDb) return singletonDb;
  singletonDb = createDbClient({ customSqlitePath });
  return singletonDb;
}

export function resetDbForTests(sqliteDb: DatabaseSync): DbClient {
  singletonDb = createDbClient({ sqliteDb });
  return singletonDb;
}

export async function closeDb(): Promise<void> {
  if (singletonDb) {
    await singletonDb.close();
    singletonDb = null;
  }
}

export async function seedInitialData(db: DbClient): Promise<void> {
  const now = new Date().toISOString();

  // 1. Game Configuration
  const existingConfig = await db.get('SELECT id FROM game_configurations LIMIT 1');
  if (!existingConfig) {
    if (db.driver === 'postgres') {
      await db.run(
        `
        INSERT INTO game_configurations (
          id, game_key, game_title, available_numbers, available_numbers_json,
          round_duration_sec, betting_duration_sec, betting_close_buffer_sec,
          spin_duration_sec, result_duration_sec, waiting_duration_sec,
          min_points, max_points, default_points, max_selections_per_round,
          allow_multiple_numbers, allow_edit_before_close, auto_next_round,
          payout_multiplier, result_mode, engine_state,
          initial_demo_points, registration_bonus_points, daily_allowance_points,
          promotional_bonus_points, max_wallet_cap, created_at, updated_at
        ) VALUES (?, ?, ?, ARRAY[0,1,2,3,4,5,6,7,8,9], ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, TRUE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          crypto.randomUUID(),
          'number_wheel_0_9',
          'FUN TARGET TIMER',
          JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
          60,
          45,
          2,
          6,
          4,
          3,
          1,
          5000,
          10,
          5,
          9.0,
          'RANDOM_CSPRNG',
          'RUNNING',
          1000,
          1000,
          250,
          100,
          1000000,
          now,
          now,
        ]
      );
    } else {
      await db.run(
        `
        INSERT INTO game_configurations (
          id, game_key, game_title, available_numbers_json,
          round_duration_sec, betting_duration_sec, betting_close_buffer_sec,
          spin_duration_sec, result_duration_sec, waiting_duration_sec,
          min_points, max_points, default_points, max_selections_per_round,
          allow_multiple_numbers, allow_edit_before_close, auto_next_round,
          payout_multiplier, result_mode, engine_state,
          initial_demo_points, registration_bonus_points, daily_allowance_points,
          promotional_bonus_points, max_wallet_cap, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, TRUE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          crypto.randomUUID(),
          'number_wheel_0_9',
          'FUN TARGET TIMER',
          JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
          60,
          45,
          2,
          6,
          4,
          3,
          1,
          5000,
          10,
          5,
          9.0,
          'RANDOM_CSPRNG',
          'RUNNING',
          1000,
          1000,
          250,
          100,
          1000000,
          now,
          now,
        ]
      );
    }
  }

  // 2. Platform Settings
  const existingSettings = await db.get('SELECT id FROM platform_settings LIMIT 1');
  if (!existingSettings) {
    await db.run(
      `
      INSERT INTO platform_settings (
        id, platform_name, platform_logo_url, favicon_url, primary_color, accent_color,
        background_style, game_title, game_description, support_email, support_telegram_url,
        registration_enabled, login_enabled, maintenance_mode, announcement_banner,
        terms_url, privacy_url, footer_content, social_links_json, allow_concurrent_sessions,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, FALSE, ?, ?, ?, ?, ?, TRUE, ?, ?)
    `,
      [
        crypto.randomUUID(),
        'Demo Number Wheel',
        '',
        '',
        '#16a34a',
        '#eab308',
        'dark-wood-casino',
        'FUN TARGET TIMER',
        'Free-to-play multiplayer 0–9 number prediction demonstration platform. Virtual demo points have zero monetary value.',
        'support@wheelplatform.demo',
        'https://t.me/demo_support_placeholder',
        'FOR AMUSEMENT ONLY • NO CASH VALUE • ALL PLAYERS SYNCHRONIZED TO ONE SERVER',
        '/terms',
        '/privacy',
        'Free-to-Play Client Demonstration Platform • Virtual Demo Points Have No Monetary Value',
        JSON.stringify({ twitter: '', youtube: '', telegram: 'https://t.me/demo_support_placeholder' }),
        now,
        now,
      ]
    );
  }

  // 3. Authentication Providers
  const providers = [
    ['email_password', 'Email & Password', true, true],
    ['supabase_auth', 'Supabase Auth', env.authProvider === 'supabase', Boolean(env.supabaseUrl)],
    ['google_oauth', 'Google OAuth', false, false],
    ['phone_otp', 'Phone OTP', false, false],
    ['clerk', 'Clerk Auth Adapter', false, false],
  ] as const;

  for (const [key, name, enabled, configured] of providers) {
    const exists = await db.get('SELECT id FROM authentication_providers WHERE provider_key = ?', [key]);
    if (!exists) {
      await db.run(
        `
        INSERT INTO authentication_providers (id, provider_key, display_name, is_enabled, is_configured, config_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, '{}', ?, ?)
      `,
        [crypto.randomUUID(), key, name, enabled, configured, now, now]
      );
    }
  }

  // 4. Single Central Game Room
  const existingRoom = await db.get("SELECT id FROM game_rooms WHERE room_key = 'main_arena'");
  if (!existingRoom) {
    await db.run(
      `
      INSERT INTO game_rooms (id, room_key, room_name, is_active, created_at, updated_at)
      VALUES (?, 'main_arena', 'Central Number Wheel Arena', TRUE, ?, ?)
    `,
      [crypto.randomUUID(), now, now]
    );
  }

  // 5. Announcements
  const existingAnnouncement = await db.get('SELECT id FROM announcements LIMIT 1');
  if (!existingAnnouncement) {
    await db.run(
      `
      INSERT INTO announcements (id, title, message, severity, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, TRUE, ?, ?)
    `,
      [
        crypto.randomUUID(),
        'Live Synchronized Demo Server',
        'All connected devices share one authoritative countdown timer, commit-reveal fairness proof, and winning outcome.',
        'info',
        now,
        now,
      ]
    );
  }

  // 6. Advertisements (6 placements)
  const existingAds = await db.get('SELECT id FROM advertisements LIMIT 1');
  if (!existingAds) {
    const sampleAds = [
      ['Demo Header Sponsor', 'Configurable Header Banner — Managed in Super Admin', 'header_banner', 100],
      ['Above Wheel Showcase', 'Free-to-Play Entertainment Platform • Zero Cash Value', 'above_game', 90],
      ['Below Arena Highlight', 'Supports external image URLs, video URLs, and priority scheduling', 'below_game', 80],
      ['Sidebar Partner Card', 'Dynamic non-monetary sponsor card controlled from database', 'sidebar', 70],
      ['Results Strip Ad', 'Appears seamlessly alongside recent winning numbers', 'between_results', 60],
      ['Mobile Compact Banner', 'Responsive mobile placement with zero horizontal scroll', 'mobile_ad', 50],
    ] as const;

    for (const [title, desc, placement, priority] of sampleAds) {
      await db.run(
        `
        INSERT INTO advertisements (
          id, title, description, image_url, video_url, destination_url,
          placement, is_enabled, priority, created_at, updated_at
        ) VALUES (?, ?, ?, NULL, NULL, 'https://example.com', ?, TRUE, ?, ?, ?)
      `,
        [crypto.randomUUID(), title, desc, placement, priority, now, now]
      );
    }
  }

  // 7. NEVER seed hardcoded demo credentials in production!
  const allowDemoSeed =
    env.nodeEnv !== 'production' && process.env.ALLOW_DEMO_SEED !== 'false';
  if (!allowDemoSeed) {
    return;
  }

  const existingAdmin = await db.get<{ id: string }>('SELECT id FROM profiles WHERE email = ?', [
    env.seedAdminEmail,
  ]);
  let adminId = existingAdmin?.id;
  if (!adminId) {
    adminId = crypto.randomUUID();
    const adminPassHash = hashPassword(env.seedAdminPassword);
    await db.run(
      `
      INSERT INTO profiles (id, username, display_name, email, password_hash, status, created_at, updated_at)
      VALUES (?, 'superadmin', 'Super Admin', ?, ?, 'active', ?, ?)
    `,
      [adminId, env.seedAdminEmail, adminPassHash, now, now]
    );
    await db.run(
      `
      INSERT INTO user_roles (id, user_id, role, assigned_by, created_at, updated_at)
      VALUES (?, ?, 'super_admin', ?, ?, ?)
    `,
      [crypto.randomUUID(), adminId, adminId, now, now]
    );
    await db.run(
      `
      INSERT INTO virtual_point_wallets (id, user_id, balance, total_issued, total_staked, total_won, created_at, updated_at)
      VALUES (?, ?, 10000, 10000, 0, 0, ?, ?)
    `,
      [crypto.randomUUID(), adminId, now, now]
    );
    await db.run(
      `
      INSERT INTO virtual_point_transactions (
        id, user_id, tx_type, amount, balance_before, balance_after, reason, created_by, created_at
      ) VALUES (?, ?, 'INITIAL_GRANT', 10000, 0, 10000, 'Initial Super Admin demo allowance', ?, ?)
    `,
      [crypto.randomUUID(), adminId, adminId, now]
    );
  }

  const demoPlayers = [
    ['player1', 'Demo Player 1', 'player1@wheelplatform.demo', 'Player@123'],
    ['player2', 'Demo Player 2', 'player2@wheelplatform.demo', 'Player@123'],
    ['player3', 'Demo Player 3', 'player3@wheelplatform.demo', 'Player@123'],
    ['player4', 'Demo Player 4', 'player4@wheelplatform.demo', 'Player@123'],
  ] as const;

  for (const [username, displayName, email, password] of demoPlayers) {
    const existing = await db.get('SELECT id FROM profiles WHERE username = ?', [username]);
    if (!existing) {
      const uid = crypto.randomUUID();
      await db.run(
        `
        INSERT INTO profiles (id, username, display_name, email, password_hash, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
      `,
        [uid, username, displayName, email, hashPassword(password), now, now]
      );
      await db.run(
        `
        INSERT INTO user_roles (id, user_id, role, assigned_by, created_at, updated_at)
        VALUES (?, ?, 'player', ?, ?, ?)
      `,
        [crypto.randomUUID(), uid, adminId, now, now]
      );
      await db.run(
        `
        INSERT INTO virtual_point_wallets (id, user_id, balance, total_issued, total_staked, total_won, created_at, updated_at)
        VALUES (?, ?, 1000, 1000, 0, 0, ?, ?)
      `,
        [crypto.randomUUID(), uid, now, now]
      );
      await db.run(
        `
        INSERT INTO virtual_point_transactions (
          id, user_id, tx_type, amount, balance_before, balance_after, reason, created_by, created_at
        ) VALUES (?, ?, 'INITIAL_GRANT', 1000, 0, 1000, 'Initial free-to-play demo points', ?, ?)
      `,
        [crypto.randomUUID(), uid, adminId, now]
      );
    }
  }

  // Seed 10 verifiable historical demo rounds in dev if empty
  const existingRounds = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM game_rounds');
  if (Number(existingRounds?.cnt ?? 0) === 0) {
    const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = 1; i <= 10; i++) {
      const roundId = crypto.randomUUID();
      const seed = generateCryptographicSeedHex();
      const commitHash = await computeCommitHash(seed, roundId);
      const winIdx = await deriveUnbiasedIndexFromSeed(seed, roundId, pool.length);
      const winningNumber = pool[winIdx];
      const ts = new Date(Date.now() - (11 - i) * 60_000).toISOString();

      await db.run(
        `
        INSERT INTO game_rounds (
          id, round_number, status, phase_started_at, phase_ends_at,
          commit_hash, secret_seed, algorithm_version, result_mode, is_manual_demo,
          total_predictions_count, total_points_staked, created_at, updated_at
        ) VALUES (?, ?, 'ROUND_COMPLETED', ?, ?, ?, ?, 'HMAC-SHA256-UNBIASED-V1', 'RANDOM_CSPRNG', FALSE, 0, 0, ?, ?)
      `,
        [roundId, i, ts, ts, commitHash, seed, ts, ts]
      );

      await db.run(
        `
        INSERT INTO game_results (
          id, round_id, round_number, winning_number, result_mode, is_manual_demo,
          algorithm_version, commit_hash, reveal_seed, total_staked, total_payout, winners_count,
          generated_at, created_at
        ) VALUES (?, ?, ?, ?, 'RANDOM_CSPRNG', FALSE, 'HMAC-SHA256-UNBIASED-V1', ?, ?, 0, 0, 0, ?, ?)
      `,
        [crypto.randomUUID(), roundId, i, winningNumber, commitHash, seed, ts, ts]
      );
    }
  }
}
