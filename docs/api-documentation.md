# API & WebSocket Documentation

Base URL: `http://localhost:4000` (configurable via `PORT` / `VITE_API_URL`)

All protected endpoints require `Authorization: Bearer <token>`.

---

## 1. Health & Public Config
- `GET /api/health` — Returns `{ status: "ok", serverTime, enginePhase, roundNumber, dbDriver }`.
- `GET /api/public/bootstrap` — Returns public `platform_settings`, active `announcements`, active `advertisements`, `authentication_providers`, and current `game_state` snapshot.

## 2. Authentication (`/api/auth`)
- `POST /api/auth/register` — Register a new player account (auto-assigns `player` role & initial free demo points). Rate limited.
- `POST /api/auth/login` — Authenticate player or Super Admin; returns JWT + session metadata + profile + wallet. Rate limited.
- `POST /api/auth/logout` — Revoke current session (`user_sessions.is_revoked = true`).
- `GET /api/auth/me` — Return authenticated user's profile, role, wallet balance, and active sessions.

## 3. Game & Predictions (`/api/game`, `/api/predictions`)
- `GET /api/game/state` — Authoritative live game state (`round`, `config`, `serverNow`, `recentResults`, `myPredictions`).
- `GET /api/game/history` — Paginated immutable `game_results` with `commit_hash` and `reveal_seed` for verification.
- `GET /api/game/verify/:roundId` — Server-side helper verifying `SHA-256(reveal_seed + ":" + roundId) === commit_hash` and recomputing winning number.
- `POST /api/predictions` — Submit or update a demo prediction (`{ roundId, selectedNumber, pointsStaked, idempotencyKey }`). Validated atomically inside a DB transaction.
- `DELETE /api/predictions/:predictionId` — Cancel/refund an existing prediction before `BETTING_OPEN` closes (only when `allow_edit_before_close` is enabled).
- `GET /api/predictions/mine` — Authenticated player's prediction history.
- `GET /api/wallet/transactions` — Authenticated player's immutable virtual demo-point ledger.
- `POST /api/wallet/claim-daily` — Claim configured daily free demo-point allowance (once per 24h).
- `POST /api/support/tickets` — Submit a player support ticket; `GET /api/support/tickets/mine` lists own tickets.

## 4. Super Admin (`/api/admin`, requires `super_admin` role)
Sensitive actions (`manual-result`, `wallet/reverse`, `sessions/revoke`) require `reauthPassword` or `X-Admin-Reauth` token.
- `GET /api/admin/overview` — KPIs, online users, total issued/circulating demo points, hourly round/prediction chart data, recent audit logs.
- `POST /api/admin/game/control` — `{ action: "start" | "pause" | "resume" | "stop" | "next_round" }`.
- `PUT /api/admin/game/config` — Update durations, available numbers, point limits, multi-select, edit rules, auto-next, payout multiplier, result mode.
- `POST /api/admin/game/manual-result` — Set demonstration manual override number (`DEMO_SANDBOX_MODE=true` only; logged to `admin_audit_logs`).
- `GET /api/admin/users` — Search/filter users with wallets, roles, and session counts.
- `GET /api/admin/users/:id` — Full user detail, login sessions, prediction history, and point transactions.
- `PATCH /api/admin/users/:id/status` — Suspend or reactivate user (`reason` required).
- `POST /api/admin/users/:id/revoke-sessions` — Immediately revoke all active sessions for a user.
- `POST /api/admin/wallet/adjust` — Issue or deduct demo points for single or multiple users (`reason` & `idempotencyKey` required).
- `POST /api/admin/wallet/reverse` — Create a compensating reversal transaction (`originalTxId`, `reason`).
- `GET /api/admin/wallet/transactions` — Platform-wide virtual point ledger.
- `GET/POST/PUT/DELETE /api/admin/ads` — Full advertisement CRUD across all 6 placement slots.
- `PUT /api/admin/settings` — Update `platform_settings`, `authentication_providers`, and `announcements`.
- `GET /api/admin/audit-logs` — Immutable administrative audit trail.
- `GET/PATCH /api/admin/support-tickets` — View & resolve player support tickets.

## 5. WebSocket Protocol (`/ws`)
- Query param optional: `?token=<jwt>` (anonymous guests can watch the live timer/wheel; authenticated users receive personal prediction & wallet events).
- **Server → Client Messages:**
  - `WELCOME` — Initial `serverNow`, `state`, `config`, `recentResults`, `onlineCount`.
  - `SYNC_TICK` — Periodic heartbeat (`serverNow`, `roundId`, `status`, `phaseEndsAt`, `onlineCount`).
  - `ROUND_STATE_CHANGED` — Immediate broadcast on every phase transition (`WAITING`, `BETTING_OPEN`, `BETTING_CLOSED`, `SPINNING`, `RESULT_DECLARED`, `ROUND_COMPLETED`, `PAUSED`).
  - `ROUND_RESULT` — Winning number, `isManualDemo`, `commitHash`, `revealSeed`, payout summary.
  - `CONFIG_UPDATED` — Updated `game_configurations` or `platform_settings` or `advertisements`.
  - `WALLET_UPDATED` — Targeted balance update to the affected user's connections.
  - `SESSION_REVOKED` — Forces immediate logout if an admin revokes the user's session.
