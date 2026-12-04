-- 0001_initial_schema.sql
-- Complete normalized PostgreSQL / Supabase schema for the Single-Server Number Wheel Gaming Platform
-- Free-to-Play Virtual Demo Points Only (No Cash Value)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper function to maintain updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  suspended_reason TEXT,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. user_roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('player', 'super_admin')),
  assigned_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);

-- 3. game_configurations
CREATE TABLE IF NOT EXISTS public.game_configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_key TEXT NOT NULL UNIQUE DEFAULT 'number_wheel_0_9',
  game_title TEXT NOT NULL DEFAULT 'Fun Target Number Wheel',
  available_numbers INTEGER[] NOT NULL DEFAULT ARRAY[0,1,2,3,4,5,6,7,8,9],
  round_duration_sec INTEGER NOT NULL DEFAULT 60 CHECK (round_duration_sec >= 15),
  betting_duration_sec INTEGER NOT NULL DEFAULT 45 CHECK (betting_duration_sec >= 5),
  betting_close_buffer_sec INTEGER NOT NULL DEFAULT 2 CHECK (betting_close_buffer_sec >= 1),
  spin_duration_sec INTEGER NOT NULL DEFAULT 8 CHECK (spin_duration_sec >= 3),
  result_duration_sec INTEGER NOT NULL DEFAULT 5 CHECK (result_duration_sec >= 2),
  waiting_duration_sec INTEGER NOT NULL DEFAULT 5 CHECK (waiting_duration_sec >= 1),
  min_points INTEGER NOT NULL DEFAULT 1 CHECK (min_points >= 1),
  max_points INTEGER NOT NULL DEFAULT 5000 CHECK (max_points >= 1),
  default_points INTEGER NOT NULL DEFAULT 10 CHECK (default_points >= 1),
  max_selections_per_round INTEGER NOT NULL DEFAULT 5 CHECK (max_selections_per_round >= 1),
  allow_multiple_numbers BOOLEAN NOT NULL DEFAULT TRUE,
  allow_edit_before_close BOOLEAN NOT NULL DEFAULT TRUE,
  auto_next_round BOOLEAN NOT NULL DEFAULT TRUE,
  payout_multiplier NUMERIC(6,2) NOT NULL DEFAULT 9.00 CHECK (payout_multiplier >= 1.00),
  result_mode TEXT NOT NULL DEFAULT 'RANDOM_CSPRNG' CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  engine_state TEXT NOT NULL DEFAULT 'RUNNING' CHECK (engine_state IN ('RUNNING', 'PAUSED', 'STOPPED')),
  initial_demo_points INTEGER NOT NULL DEFAULT 1000 CHECK (initial_demo_points >= 0),
  registration_bonus_points INTEGER NOT NULL DEFAULT 1000 CHECK (registration_bonus_points >= 0),
  daily_allowance_points INTEGER NOT NULL DEFAULT 250 CHECK (daily_allowance_points >= 0),
  promotional_bonus_points INTEGER NOT NULL DEFAULT 100 CHECK (promotional_bonus_points >= 0),
  max_wallet_cap INTEGER NOT NULL DEFAULT 1000000 CHECK (max_wallet_cap >= 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. game_rounds
CREATE TABLE IF NOT EXISTS public.game_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_number BIGINT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN (
    'WAITING',
    'BETTING_OPEN',
    'BETTING_CLOSED',
    'SPINNING',
    'RESULT_DECLARED',
    'ROUND_COMPLETED',
    'PAUSED'
  )),
  phase_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  phase_ends_at TIMESTAMPTZ,
  paused_remaining_ms INTEGER,
  commit_hash TEXT NOT NULL,
  secret_seed_encrypted TEXT NOT NULL,
  algorithm_version TEXT NOT NULL DEFAULT 'HMAC-SHA256-UNBIASED-V1',
  result_mode TEXT NOT NULL DEFAULT 'RANDOM_CSPRNG' CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  is_manual_demo BOOLEAN NOT NULL DEFAULT FALSE,
  manual_override_number INTEGER CHECK (manual_override_number IS NULL OR (manual_override_number >= 0 AND manual_override_number <= 9)),
  manual_override_by UUID REFERENCES public.profiles(id),
  total_predictions_count INTEGER NOT NULL DEFAULT 0,
  total_points_staked BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_rounds_status ON public.game_rounds(status);
CREATE INDEX IF NOT EXISTS idx_game_rounds_number_desc ON public.game_rounds(round_number DESC);

-- 5. game_results (immutable outcome archive)
CREATE TABLE IF NOT EXISTS public.game_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id UUID NOT NULL UNIQUE REFERENCES public.game_rounds(id) ON DELETE CASCADE,
  round_number BIGINT NOT NULL UNIQUE,
  winning_number INTEGER NOT NULL CHECK (winning_number >= 0 AND winning_number <= 9),
  result_mode TEXT NOT NULL CHECK (result_mode IN ('RANDOM_CSPRNG', 'MANUAL_DEMO')),
  is_manual_demo BOOLEAN NOT NULL DEFAULT FALSE,
  algorithm_version TEXT NOT NULL,
  commit_hash TEXT NOT NULL,
  reveal_seed TEXT NOT NULL,
  total_staked BIGINT NOT NULL DEFAULT 0,
  total_payout BIGINT NOT NULL DEFAULT 0,
  winners_count INTEGER NOT NULL DEFAULT 0,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_results_generated_at ON public.game_results(generated_at DESC);

-- 6. player_predictions
CREATE TABLE IF NOT EXISTS public.player_predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id UUID NOT NULL REFERENCES public.game_rounds(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  selected_number INTEGER NOT NULL CHECK (selected_number >= 0 AND selected_number <= 9),
  points_staked INTEGER NOT NULL CHECK (points_staked > 0),
  payout_points INTEGER NOT NULL DEFAULT 0 CHECK (payout_points >= 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'WON', 'LOST', 'CANCELLED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (round_id, user_id, selected_number)
);

CREATE INDEX IF NOT EXISTS idx_player_predictions_round ON public.player_predictions(round_id);
CREATE INDEX IF NOT EXISTS idx_player_predictions_user ON public.player_predictions(user_id, created_at DESC);

-- 7. virtual_point_wallets
CREATE TABLE IF NOT EXISTS public.virtual_point_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_issued BIGINT NOT NULL DEFAULT 0 CHECK (total_issued >= 0),
  total_staked BIGINT NOT NULL DEFAULT 0 CHECK (total_staked >= 0),
  total_won BIGINT NOT NULL DEFAULT 0 CHECK (total_won >= 0),
  last_daily_claim_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. virtual_point_transactions (immutable financial-style ledger)
CREATE TABLE IF NOT EXISTS public.virtual_point_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL CHECK (tx_type IN (
    'INITIAL_GRANT',
    'REGISTRATION_BONUS',
    'DAILY_ALLOWANCE',
    'PROMO_BONUS',
    'ADMIN_CREDIT',
    'ADMIN_DEBIT',
    'PREDICTION_STAKE',
    'PREDICTION_REFUND',
    'PREDICTION_WIN',
    'REVERSAL'
  )),
  amount BIGINT NOT NULL,
  balance_before BIGINT NOT NULL CHECK (balance_before >= 0),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  reference_id TEXT,
  reversed_tx_id UUID REFERENCES public.virtual_point_transactions(id),
  idempotency_key TEXT UNIQUE,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vpt_user_created ON public.virtual_point_transactions(user_id, created_at DESC);

-- 9. advertisements
CREATE TABLE IF NOT EXISTS public.advertisements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  video_url TEXT,
  destination_url TEXT,
  placement TEXT NOT NULL CHECK (placement IN (
    'header_banner',
    'above_game',
    'below_game',
    'sidebar',
    'between_results',
    'mobile_ad'
  )),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 10,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ads_placement ON public.advertisements(placement, is_enabled, priority DESC);

-- 10. platform_settings
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_name TEXT NOT NULL DEFAULT 'Demo Number Wheel',
  platform_logo_url TEXT DEFAULT '',
  favicon_url TEXT DEFAULT '',
  primary_color TEXT NOT NULL DEFAULT '#16a34a',
  accent_color TEXT NOT NULL DEFAULT '#eab308',
  background_style TEXT NOT NULL DEFAULT 'dark-wood-casino',
  game_title TEXT NOT NULL DEFAULT 'FUN TARGET TIMER',
  game_description TEXT NOT NULL DEFAULT 'Free-to-play multiplayer 0-9 number prediction showcase. Virtual demo points have zero monetary value.',
  support_email TEXT NOT NULL DEFAULT 'support@wheelplatform.demo',
  support_telegram_url TEXT DEFAULT 'https://t.me/demo_support_placeholder',
  registration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  login_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  announcement_banner TEXT NOT NULL DEFAULT 'FOR AMUSEMENT ONLY • NO CASH VALUE • DEMO VIRTUAL POINTS ONLY',
  terms_url TEXT DEFAULT '/terms',
  privacy_url TEXT DEFAULT '/privacy',
  footer_content TEXT NOT NULL DEFAULT 'Free-to-Play Client Demonstration Platform • Virtual Demo Points Have No Cash Value',
  social_links_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  allow_concurrent_sessions BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. admin_audit_logs
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.profiles(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  reason TEXT NOT NULL DEFAULT '',
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_created_desc ON public.admin_audit_logs(created_at DESC);

-- 12. user_sessions
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_jti TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON public.user_sessions(user_id, is_revoked);

-- 13. announcements
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. support_tickets
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  admin_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON public.support_tickets(user_id);

-- 15. authentication_providers
CREATE TABLE IF NOT EXISTS public.authentication_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_configured BOOLEAN NOT NULL DEFAULT FALSE,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
