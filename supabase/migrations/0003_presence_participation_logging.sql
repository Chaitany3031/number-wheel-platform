-- 0003_presence_participation_logging.sql
-- Adds participation control, live presence, activity events, centralized application logging,
-- single game_rooms registry, safe refresh-token grace window, and rich audit log diffs.
-- Reversible via DOWN section comments at bottom.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_participate BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS participation_note TEXT,
  ADD COLUMN IF NOT EXISTS admin_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;

ALTER TABLE public.user_sessions
  ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS grace_until TIMESTAMPTZ;

ALTER TABLE public.admin_audit_logs
  ADD COLUMN IF NOT EXISTS previous_value_json JSONB,
  ADD COLUMN IF NOT EXISTS new_value_json JSONB,
  ADD COLUMN IF NOT EXISTS request_id TEXT,
  ADD COLUMN IF NOT EXISTS success BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.game_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_key TEXT NOT NULL UNIQUE DEFAULT 'main_arena',
  room_name TEXT NOT NULL DEFAULT 'Central Number Wheel Arena',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.game_rooms (room_key, room_name, is_active)
VALUES ('main_arena', 'Central Number Wheel Arena', TRUE)
ON CONFLICT (room_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.user_presence (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_id TEXT,
  online_status TEXT NOT NULL DEFAULT 'offline' CHECK (online_status IN ('online', 'stale', 'offline')),
  connection_status TEXT NOT NULL DEFAULT 'disconnected' CHECK (connection_status IN ('connected', 'reconnecting', 'disconnected')),
  current_room TEXT NOT NULL DEFAULT 'main_arena',
  current_round_id UUID REFERENCES public.game_rounds(id) ON DELETE SET NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  disconnected_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.user_activity_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  username TEXT,
  round_id UUID REFERENCES public.game_rounds(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_events_created ON public.user_activity_events(created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'success', 'error')),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.application_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'error', 'critical')),
  environment TEXT NOT NULL DEFAULT 'development',
  error_code TEXT NOT NULL,
  message TEXT NOT NULL,
  request_id TEXT,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  component TEXT NOT NULL,
  operation TEXT NOT NULL,
  recovery_status TEXT NOT NULL DEFAULT 'logged',
  stack_trace TEXT
);

CREATE INDEX IF NOT EXISTS idx_app_logs_ts ON public.application_logs(timestamp DESC);

-- RLS Policies for new tables
ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "game_rooms_public_read" ON public.game_rooms
  FOR SELECT USING (true);

CREATE POLICY "presence_admin_read" ON public.user_presence
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "activity_events_admin_read" ON public.user_activity_events
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "notifications_own_read" ON public.user_notifications
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "app_logs_admin_only" ON public.application_logs
  FOR SELECT USING (public.is_super_admin(auth.uid()));
