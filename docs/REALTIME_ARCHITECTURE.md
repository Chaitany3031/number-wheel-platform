# Real-Time Architecture

- **Transport:** Persistent WebSocket hub at `/ws` (`apps/api/src/websocket/wsHub.ts`) paired with PostgreSQL/Supabase Realtime readiness (`supabase/migrations/0003_presence_participation_logging.sql`).
- **Presence & Heartbeats:** Clients send `HEARTBEAT` every 15s and immediately upon browser `visibilitychange` / `online` wake events. The server sweeps connections every 10s and marks silent clients >35s as `stale`, and closed clients as `offline`, broadcasting `PRESENCE_SNAPSHOT`, `LIVE_EVENT`, and `ADMIN_NOTIFICATION` to connected Super Admins.
- **State Sync:** `WELCOME`, `SYNC_TICK`, `ROUND_STATE_CHANGED`, `ROUND_RESULT`, `ROUND_ACTIVITY`, `ANNOUNCEMENT_PUBLISHED`, and `PARTICIPATION_UPDATED` keep every desktop and mobile browser aligned to `serverNow`.
