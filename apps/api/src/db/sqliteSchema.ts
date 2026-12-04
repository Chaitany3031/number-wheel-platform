export const SQLITE_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  auth_user_id TEXT UNIQUE,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  suspended_reason TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('player', 'super_admin')),
  assigned_by TEXT REFERENCES profiles(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);

CREATE TABLE IF NOT EXISTS game_configurations (
  id TEXT PRIMARY KEY,
  game_key TEXT NOT NULL UNIQUE,
  game_title TEXT NOT NULL,
  available_numbers_json TEXT NOT NULL,
  round_duration_sec INTEGER NOT NULL CHECK (round_duration_sec >= 15),
  betting_duration_sec INTEGER NOT NULL CHECK (betting_duration_sec >= 5),
  betting_close_buffer_sec INTEGER NOT NULL CHECK (betting_close_buffer_sec >= 1),
  spin_duration_sec INTEGER NOT NULL CHECK (spin_duration_sec >= 3),
  result_duration_sec INTEGER NOT NULL CHECK (result_duration_sec >= 2),
  waiting_duration_sec INTEGER NOT NULL CHECK (waiting_duration_sec >= 1),
  min_points INTEGER NOT NULL CHECK (min_points >= 1),
  max_points INTEGER NOT NULL CHECK (max_points >= 1),
  default_points INTEGER NOT NULL CHECK (default_points >= 1),
  max_selections_per_round INTEGER NOT NULL CHECK (max_selections_per_round >= 1),
  allow_multiple_numbers INTEGER NOT NULL DEFAULT 1,
  allow_edit_before_close INTEGER NOT NULL DEFAULT 1,
  auto_next_round INTEGER NOT NULL DEFAULT 1,
  payout_multiplier REAL NOT NULL CHECK (payout_multiplier >= 1.0),
  result_mode TEXT NOT NULL DEFAULT 'RANDOM_CSPRNG' CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  engine_state TEXT NOT NULL DEFAULT 'RUNNING' CHECK (engine_state IN ('RUNNING', 'PAUSED', 'STOPPED')),
  initial_demo_points INTEGER NOT NULL CHECK (initial_demo_points >= 0),
  registration_bonus_points INTEGER NOT NULL CHECK (registration_bonus_points >= 0),
  daily_allowance_points INTEGER NOT NULL CHECK (daily_allowance_points >= 0),
  promotional_bonus_points INTEGER NOT NULL CHECK (promotional_bonus_points >= 0),
  max_wallet_cap INTEGER NOT NULL CHECK (max_wallet_cap >= 1000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_rounds (
  id TEXT PRIMARY KEY,
  round_number INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN (
    'WAITING', 'BETTING_OPEN', 'BETTING_CLOSED', 'SPINNING', 'RESULT_DECLARED', 'ROUND_COMPLETED', 'PAUSED'
  )),
  phase_started_at TEXT NOT NULL,
  phase_ends_at TEXT,
  paused_remaining_ms INTEGER,
  paused_from_status TEXT,
  commit_hash TEXT NOT NULL,
  secret_seed TEXT NOT NULL,
  algorithm_version TEXT NOT NULL,
  result_mode TEXT NOT NULL CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  is_manual_demo INTEGER NOT NULL DEFAULT 0,
  manual_override_number INTEGER CHECK (manual_override_number IS NULL OR (manual_override_number >= 0 AND manual_override_number <= 9)),
  manual_override_by TEXT REFERENCES profiles(id),
  total_predictions_count INTEGER NOT NULL DEFAULT 0,
  total_points_staked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_game_rounds_status ON game_rounds(status);
CREATE INDEX IF NOT EXISTS idx_game_rounds_number_desc ON game_rounds(round_number DESC);

CREATE TABLE IF NOT EXISTS game_results (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL UNIQUE REFERENCES game_rounds(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL UNIQUE,
  winning_number INTEGER NOT NULL CHECK (winning_number >= 0 AND winning_number <= 9),
  result_mode TEXT NOT NULL CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  is_manual_demo INTEGER NOT NULL DEFAULT 0,
  algorithm_version TEXT NOT NULL,
  commit_hash TEXT NOT NULL,
  reveal_seed TEXT NOT NULL,
  total_staked INTEGER NOT NULL DEFAULT 0,
  total_payout INTEGER NOT NULL DEFAULT 0,
  winners_count INTEGER NOT NULL DEFAULT 0,
  generated_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_game_results_generated ON game_results(generated_at DESC);

CREATE TABLE IF NOT EXISTS player_predictions (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES game_rounds(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  selected_number INTEGER NOT NULL CHECK (selected_number >= 0 AND selected_number <= 9),
  points_staked INTEGER NOT NULL CHECK (points_staked > 0),
  payout_points INTEGER NOT NULL DEFAULT 0 CHECK (payout_points >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'WON', 'LOST', 'CANCELLED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (round_id, user_id, selected_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_round ON player_predictions(round_id);
CREATE INDEX IF NOT EXISTS idx_predictions_user ON player_predictions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS virtual_point_wallets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_issued INTEGER NOT NULL DEFAULT 0 CHECK (total_issued >= 0),
  total_staked INTEGER NOT NULL DEFAULT 0 CHECK (total_staked >= 0),
  total_won INTEGER NOT NULL DEFAULT 0 CHECK (total_won >= 0),
  last_daily_claim_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS virtual_point_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL CHECK (tx_type IN (
    'INITIAL_GRANT', 'REGISTRATION_BONUS', 'DAILY_ALLOWANCE', 'PROMO_BONUS',
    'ADMIN_CREDIT', 'ADMIN_DEBIT', 'PREDICTION_STAKE', 'PREDICTION_REFUND',
    'PREDICTION_WIN', 'REVERSAL'
  )),
  amount INTEGER NOT NULL,
  balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  reference_id TEXT,
  reversed_tx_id TEXT REFERENCES virtual_point_transactions(id),
  idempotency_key TEXT UNIQUE,
  created_by TEXT REFERENCES profiles(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vpt_user_created ON virtual_point_transactions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS advertisements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  video_url TEXT,
  destination_url TEXT,
  placement TEXT NOT NULL CHECK (placement IN (
    'header_banner', 'above_game', 'below_game', 'sidebar', 'between_results', 'mobile_ad'
  )),
  is_enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 10,
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id TEXT PRIMARY KEY,
  platform_name TEXT NOT NULL,
  platform_logo_url TEXT NOT NULL DEFAULT '',
  favicon_url TEXT NOT NULL DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#16a34a',
  accent_color TEXT NOT NULL DEFAULT '#eab308',
  background_style TEXT NOT NULL DEFAULT 'dark-wood-casino',
  game_title TEXT NOT NULL DEFAULT 'FUN TARGET TIMER',
  game_description TEXT NOT NULL DEFAULT '',
  support_email TEXT NOT NULL DEFAULT '',
  support_telegram_url TEXT NOT NULL DEFAULT '',
  registration_enabled INTEGER NOT NULL DEFAULT 1,
  login_enabled INTEGER NOT NULL DEFAULT 1,
  maintenance_mode INTEGER NOT NULL DEFAULT 0,
  announcement_banner TEXT NOT NULL DEFAULT '',
  terms_url TEXT NOT NULL DEFAULT '/terms',
  privacy_url TEXT NOT NULL DEFAULT '/privacy',
  footer_content TEXT NOT NULL DEFAULT '',
  social_links_json TEXT NOT NULL DEFAULT '{}',
  allow_concurrent_sessions INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES profiles(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created_desc ON admin_audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_jti TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  is_revoked INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions(user_id, is_revoked);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success')),
  is_active INTEGER NOT NULL DEFAULT 1,
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  admin_reply TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authentication_providers (
  id TEXT PRIMARY KEY,
  provider_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 0,
  is_configured INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_rooms (
  id TEXT PRIMARY KEY,
  room_key TEXT NOT NULL UNIQUE,
  room_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_presence (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  session_id TEXT,
  online_status TEXT NOT NULL DEFAULT 'offline' CHECK (online_status IN ('online', 'stale', 'offline')),
  connection_status TEXT NOT NULL DEFAULT 'disconnected' CHECK (connection_status IN ('connected', 'reconnecting', 'disconnected')),
  current_room TEXT NOT NULL DEFAULT 'main_arena',
  current_round_id TEXT REFERENCES game_rounds(id) ON DELETE SET NULL,
  joined_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  disconnected_at TEXT
);

CREATE TABLE IF NOT EXISTS user_activity_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  username TEXT,
  round_id TEXT REFERENCES game_rounds(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activity_events_created ON user_activity_events(created_at DESC);

CREATE TABLE IF NOT EXISTS user_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success', 'error')),
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS application_logs (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'error', 'critical')),
  environment TEXT NOT NULL DEFAULT 'development',
  error_code TEXT NOT NULL,
  message TEXT NOT NULL,
  request_id TEXT,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  component TEXT NOT NULL,
  operation TEXT NOT NULL,
  recovery_status TEXT NOT NULL DEFAULT 'logged',
  stack_trace TEXT
);

CREATE INDEX IF NOT EXISTS idx_app_logs_ts ON application_logs(timestamp DESC);
`;

export function applySqliteColumnMigrations(db: import('node:sqlite').DatabaseSync): void {
  const ensureColumn = (table: string, col: string, ddl: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    }
  };

  ensureColumn('profiles', 'can_participate', 'can_participate INTEGER NOT NULL DEFAULT 1');
  ensureColumn('profiles', 'participation_note', 'participation_note TEXT');
  ensureColumn('profiles', 'admin_notes', 'admin_notes TEXT');
  ensureColumn('profiles', 'last_active_at', 'last_active_at TEXT');
  ensureColumn('profiles', 'must_change_password', 'must_change_password INTEGER NOT NULL DEFAULT 0');

  ensureColumn('user_sessions', 'refresh_token_hash', 'refresh_token_hash TEXT');
  ensureColumn('user_sessions', 'grace_until', 'grace_until TEXT');

  ensureColumn('admin_audit_logs', 'previous_value_json', 'previous_value_json TEXT');
  ensureColumn('admin_audit_logs', 'new_value_json', 'new_value_json TEXT');
  ensureColumn('admin_audit_logs', 'request_id', 'request_id TEXT');
  ensureColumn('admin_audit_logs', 'success', 'success INTEGER NOT NULL DEFAULT 1');
}
