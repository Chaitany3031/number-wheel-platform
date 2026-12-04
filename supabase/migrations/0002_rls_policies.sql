-- 0002_rls_policies.sql
-- Row Level Security policies protecting server-authoritative state and user isolation.
-- Note: The Node.js authoritative backend uses the service role strictly on the server
-- and NEVER exposes service-role keys to browser clients.

CREATE OR REPLACE FUNCTION public.is_super_admin(check_auth_uid UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.auth_user_id = check_auth_uid
      AND ur.role = 'super_admin'
      AND p.status = 'active'
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS UUID AS $$
  SELECT id FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Enable RLS on all 15 tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_point_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virtual_point_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advertisements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.authentication_providers ENABLE ROW LEVEL SECURITY;

-- Profiles: users read own profile; super_admin reads all
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth_user_id = auth.uid() OR public.is_super_admin(auth.uid()));

CREATE POLICY "profiles_update_own_display" ON public.profiles
  FOR UPDATE USING (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());

-- User roles: users can read own roles only; only service role / super_admin modifies
CREATE POLICY "user_roles_select_own" ON public.user_roles
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

-- Publicly readable game configuration, rounds, results, ads, settings, announcements
CREATE POLICY "game_config_public_read" ON public.game_configurations
  FOR SELECT USING (true);

CREATE POLICY "game_rounds_public_read" ON public.game_rounds
  FOR SELECT USING (true);

CREATE POLICY "game_results_public_read" ON public.game_results
  FOR SELECT USING (true);

CREATE POLICY "ads_public_read_enabled" ON public.advertisements
  FOR SELECT USING (is_enabled = true OR public.is_super_admin(auth.uid()));

CREATE POLICY "platform_settings_public_read" ON public.platform_settings
  FOR SELECT USING (true);

CREATE POLICY "announcements_public_read" ON public.announcements
  FOR SELECT USING (is_active = true OR public.is_super_admin(auth.uid()));

CREATE POLICY "auth_providers_public_read" ON public.authentication_providers
  FOR SELECT USING (true);

-- Player predictions: players read own predictions only; inserts/updates happen strictly via backend transaction
CREATE POLICY "predictions_select_own" ON public.player_predictions
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

-- Wallets & transactions: players read own only; immutable from client side
CREATE POLICY "wallets_select_own" ON public.virtual_point_wallets
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "vpt_select_own" ON public.virtual_point_transactions
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

-- Sessions & audit logs
CREATE POLICY "sessions_select_own" ON public.user_sessions
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "audit_logs_admin_only" ON public.admin_audit_logs
  FOR SELECT USING (public.is_super_admin(auth.uid()));

-- Support tickets: players read/create own; admin manages all
CREATE POLICY "tickets_select_own" ON public.support_tickets
  FOR SELECT USING (user_id = public.current_profile_id() OR public.is_super_admin(auth.uid()));

CREATE POLICY "tickets_insert_own" ON public.support_tickets
  FOR INSERT WITH CHECK (user_id = public.current_profile_id());
