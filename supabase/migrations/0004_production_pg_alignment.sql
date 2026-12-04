-- 0004_production_pg_alignment.sql
-- Aligns PostgreSQL schema with backend repositories, adds forced password change support,
-- hardens RLS against self-escalation on profiles, and locks SECURITY DEFINER search_path.

-- 1. Profiles: forced password rotation flag for newly provisioned production admins
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Game rounds: align seed column name and pause state recovery column with backend
ALTER TABLE public.game_rounds
  ADD COLUMN IF NOT EXISTS paused_from_status TEXT CHECK (
    paused_from_status IS NULL OR paused_from_status IN (
      'WAITING', 'BETTING_OPEN', 'BETTING_CLOSED', 'SPINNING', 'RESULT_DECLARED', 'ROUND_COMPLETED', 'PAUSED'
    )
  );

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'game_rounds' AND column_name = 'secret_seed_encrypted'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'game_rounds' AND column_name = 'secret_seed'
  ) THEN
    ALTER TABLE public.game_rounds RENAME COLUMN secret_seed_encrypted TO secret_seed;
  END IF;
END $$;

-- 3. Game configurations: keep available_numbers INTEGER[] and also expose available_numbers_json compatibility
ALTER TABLE public.game_configurations
  ADD COLUMN IF NOT EXISTS available_numbers_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6,7,8,9]';

-- 4. Harden SECURITY DEFINER helper functions with explicit search_path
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
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS UUID AS $$
  SELECT id FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- 5. Prevent privilege/status self-escalation via PostgREST profile updates
CREATE OR REPLACE FUNCTION public.guard_profile_self_update()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('role', true) = 'service_role' OR public.is_super_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.can_participate IS DISTINCT FROM OLD.can_participate
     OR NEW.participation_note IS DISTINCT FROM OLD.participation_note
     OR NEW.admin_notes IS DISTINCT FROM OLD.admin_notes
     OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason
     OR NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id THEN
    RAISE EXCEPTION 'Unauthorized modification of protected profile fields';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_guard_profile_self_update ON public.profiles;
CREATE TRIGGER trg_guard_profile_self_update
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_self_update();
