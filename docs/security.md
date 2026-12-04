# Security Architecture & Threat Mitigations

## 1. Server Authority Guarantees
- **Timer & Phase Control:** Clients never compute or submit round transitions. All phases (`WAITING`, `BETTING_OPEN`, `BETTING_CLOSED`, `SPINNING`, `RESULT_DECLARED`, `ROUND_COMPLETED`) advance strictly on the backend clock and persist to the database.
- **No Client-Supplied Balances or Roles:** Every API endpoint extracts `userId` and `role` from the verified server session (`user_sessions` + `user_roles`), ignoring any role or balance field in request bodies.
- **Immutable Results & Commit-Reveal:** Random results use `crypto.randomBytes(32)` + `HMAC-SHA256` rejection sampling to prevent modulo bias. Commitment hashes are published before betting closes, and seeds are revealed after the spin so anyone can independently audit fairness.
- **Manual Demo Isolation:** Manual result selection (`MANUAL_DEMO`) is gated by `DEMO_SANDBOX_MODE=true`, requires Super Admin role + re-authentication header/token, stamps `is_manual_demo = true` on the round and result, broadcasts a `MANUAL DEMO RESULT` banner to all clients, and records an entry in `admin_audit_logs`.

## 2. Concurrency & Double-Spend Prevention
- All prediction placements and wallet adjustments execute inside atomic database transactions.
- **Idempotency Keys:** Every bet placement and admin wallet adjustment accepts/enforces an `idempotencyKey`. Replayed requests return the original outcome without deducting or crediting points twice.
- **Negative Balance Prevention:** Enforced both in application logic and via database `CHECK (balance >= 0)`.

## 3. Authentication & Session Security
- Passwords hashed with `crypto.scrypt` using a random 16-byte per-user salt (or delegated to Supabase Auth).
- JWTs verified with timing-safe signature checks and checked against `user_sessions` so an admin can revoke any session immediately.
- Suspended users are blocked on both REST requests and WebSocket messages.
- No public admin registration endpoint exists; Super Admin is provisioned solely via seed/CLI/DB migration.
- Sensitive admin operations (manual demo override, wallet reversals, role changes, session revocation) require recent re-authentication (`X-Admin-Reauth` / `reauthPassword` verification).

## 4. HTTP & API Protections
- Strict Zod schema validation on every endpoint (`packages/shared`).
- Helmet-style security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, CSP-compatible headers).
- Rate limiting on auth endpoints (`/api/auth/login`, `/api/auth/register`) and prediction submission endpoints.
- Parameterized SQL queries throughout (zero string interpolation in SQL).
- CORS restricted to configured frontend origins.
- Supabase service-role key never exposed to `apps/web`.
