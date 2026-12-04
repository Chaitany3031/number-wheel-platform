# PostgreSQL Migration Compatibility Report

## Migration Files Audited (`supabase/migrations/`)
1. `0001_initial_schema.sql` — 15 core tables (`UUID` PKs, foreign keys, `CHECK (balance >= 0)`, unique constraints, indexes).
2. `0002_rls_policies.sql` — Enables RLS on all 15 tables with user-isolation policies and `is_super_admin` / `current_profile_id` helpers.
3. `0003_presence_participation_logging.sql` — Adds `game_rooms`, `user_presence`, `user_activity_events`, `user_notifications`, `application_logs`, `profiles.can_participate`, `admin_notes`, `user_sessions.grace_until`, and `admin_audit_logs` diff/request tracking + RLS policies.
4. `0004_production_pg_alignment.sql` — Fixes SQLite-vs-PostgreSQL discrepancies discovered during audit:
   - Renames `game_rounds.secret_seed_encrypted` → `secret_seed` (matching `gameRepo.ts`).
   - Adds `game_rounds.paused_from_status` and `profiles.must_change_password`.
   - Adds `game_configurations.available_numbers_json` alongside `available_numbers INTEGER[]`.
   - Adds `SET search_path = public` to `SECURITY DEFINER` functions.
   - Adds `trg_guard_profile_self_update` so authenticated non-admin PostgREST clients cannot modify `status`, `can_participate`, `admin_notes`, or `suspended_reason`.

## SQL Dialect Compatibility Fixes Applied in `apps/api/src/db/`
- Replaced `= 0` / `= 1` integer-boolean comparisons with SQL-standard `= FALSE` / `= TRUE` and `NOT is_active` (verified against both `node:sqlite` and PostgreSQL `BOOLEAN` columns).
- Replaced SQLite scalar `MAX(0, col - delta)` with JS-computed `Math.max(0, ...)` inside locked transactions (`SELECT ... FOR UPDATE` in PostgreSQL).
- Translated `?` positional placeholders to `$1..$n` in `PostgresDbClient` outside quoted string literals.
- Normalized `Date` timestamps via `toIsoString()` and `JSONB` vs `TEXT` payloads via `parseJsonField()`.

## Migration Execution Status
- **SQLite (Local Dev/Test):** Applied & verified (`5/5` API tests + Playwright E2E passing).
- **Supabase PostgreSQL (Cloud Staging/Production):** **PENDING USER ACTION / APPROVAL** — Ready to apply via `npm run migrate:pg --workspace=apps/api` (or Supabase SQL Editor) once Supabase `DATABASE_URL` is configured.
