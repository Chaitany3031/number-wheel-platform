# Error Prevention & Recovery Guide

## 1. Unexpected Logout & "Save Failed – Session expired or revoked"
- **Root Causes Identified:**
  1. `apps/web/src/context/AuthContext.tsx` called `forceClearAuth()` inside the `catch` block of `refreshMe()` on *any* error (including transient network interruptions or 5xx responses), wiping the stored token.
  2. There was no `/api/auth/refresh` endpoint or client-side single-flight refresh lock, so near-expiry or concurrent refreshes had no grace window.
  3. `apps/api/src/config/env.ts` resolved `SQLITE_PATH` via `process.cwd()`, which could open a separate empty SQLite file if the server was launched from a different working directory.
  4. Admin save forms surfaced generic `"Save Failed"` toast titles without distinguishing `401` session expiration, `403` permissions, `400` validation errors, `5xx` outages, or network drops.
- **Files Changed:**
  - `apps/api/src/config/env.ts` (anchor SQLite path to `apps/api` root)
  - `apps/api/src/db/userRepo.ts` (`rotateSessionToken` with 30s `grace_until` window)
  - `apps/api/src/modules/auth/provider.ts` & `apps/api/src/routes/authRoutes.ts` (`POST /api/auth/refresh`)
  - `apps/web/src/services/authService.ts` (single shared auth client, cross-tab `storage` listener, single-flight refresh lock)
  - `apps/web/src/services/api.ts` & `apps/web/src/context/AuthContext.tsx` (only clear auth on genuine 401/403 after single-flight refresh; actionable error mapping via `formatActionableError`)
- **How to Reproduce & Test:**
  - Log in as Super Admin, simulate concurrent `/api/auth/refresh` calls, verify both the rotated token and grace-window in-flight token succeed, verify network errors do not clear `localStorage`, and verify revoked sessions return HTTP `401` and prompt clean re-login.
- **Recovery Procedure:**
  - If a session is legitimately revoked or expired, `AppShell` displays a persistent re-authentication banner without discarding unsaved UI context until the user signs back in.

## 2. Missing Real-Time User Presence & Admin Monitoring
- **Root Causes Identified:**
  1. `apps/api/src/websocket/wsHub.ts` tracked only an in-memory `onlineCount` integer and did not persist or broadcast user presence, joins, disconnects, reconnects, or participation events.
  2. There was no per-user `can_participate` flag, live monitor page, or system health/error telemetry view.
- **Database & Code Fixes:**
  - Added `supabase/migrations/0003_presence_participation_logging.sql` and `applySqliteColumnMigrations()` in `apps/api/src/db/sqliteSchema.ts` (`game_rooms`, `user_presence`, `user_activity_events`, `user_notifications`, `application_logs`, plus `profiles.can_participate`, `profiles.admin_notes`, and rich `admin_audit_logs` diffs).
  - Updated `WsHub` with 15s heartbeats, 35s stale detection, reconnect tracking, and immediate `PRESENCE_SNAPSHOT` / `LIVE_EVENT` / `ADMIN_NOTIFICATION` broadcasts to Super Admin sockets.
  - Added `/admin/live` (`AdminLiveMonitorPage.tsx`) and `/admin/health` (`AdminSystemHealthPage.tsx`).

## 3. Asynchronous SQLite Teardown Race in WebSocket Close Handler
- **Root Cause:** Closing a test DB handle immediately after `ws.close()` triggered `ws.on('close')` -> `upsertUserPresence(db)` against an already-closed `DatabaseSync`.
- **Fix:** Added `isClosed` guard and `this.dbRef = null` inside `WsHub.close()` before terminating sockets.
