# Development Roadmap & Architecture Plan

## Phase 1: Planning & Documentation (Current)
- Produce [architecture.md](file:///C:/Users/chaitanya/.gemini/antigravity/scratch/game-platform/docs/architecture.md), [database-schema.md](file:///C:/Users/chaitanya/.gemini/antigravity/scratch/game-platform/docs/database-schema.md), [security.md](file:///C:/Users/chaitanya/.gemini/antigravity/scratch/game-platform/docs/security.md), `roadmap.md`, `api-documentation.md`, `deployment.md`, and `progress-tracker.md`.
- Establish npm workspaces monorepo layout (`apps/web`, `apps/api`, `packages/shared`, `supabase/`).

## Phase 2: Project Foundation, Migrations & Auth
- Initialize TypeScript configs, Tailwind CSS, shared Zod schemas & commit-reveal verification utilities.
- Write complete PostgreSQL / Supabase migrations (`0001_initial_schema.sql`, `0002_rls_policies.sql`) and `supabase/seed.sql`.
- Build dual-mode database adapter (PostgreSQL/Supabase when configured, Node built-in persistent SQLite for zero-dependency local/CI runs) implementing identical schema & atomic transactions.
- Implement `IAuthProvider` abstraction (`LocalJwtAuthProvider`, `SupabaseAuthProvider`, `ClerkAuthProvider` stub), rate limiting, RBAC middleware, and session revocation.

## Phase 3: Centralized Real-Time Game Engine
- Implement persistent `GameEngine` singleton in `apps/api`:
  - Restores active round & config from DB on startup.
  - Manages lifecycle (`WAITING` → `BETTING_OPEN` → `BETTING_CLOSED` → `SPINNING` → `RESULT_DECLARED` → `ROUND_COMPLETED` → `PAUSED`).
  - Commit-reveal CSPRNG (Mode A) and demo-only manual override (Mode B).
  - WebSocket server broadcasting synchronized server timestamps, round transitions, live prediction counts, announcements, and config updates.

## Phase 4: Player Interface
- Build casino-inspired green-and-gold UI matching the reference video:
  - Dark textured background, responsive animated SVG 0–9 wheel with gold lights & pointer, digital countdown synced to server time, chip selectors (`1`–`5000`), number buttons (`1..9, 0`), `BALANCE` / `TOTAL BET` / `WINNING`, `Last 10 Data` strip, commit-reveal fairness verifier modal, prediction & transaction history, ad placements, and mobile-first responsive layout.
- Login, Registration, Profile, Support Ticket submission, and Live Announcements.

## Phase 5: Super Admin Dashboard
- Role-protected `/admin` suite with dark SaaS sidebar:
  - **Overview:** live KPIs, online players, total demo points issued/circulating, Recharts round/prediction analytics, recent audit feed.
  - **Game Control:** Start/Pause/Resume/Stop, live timer & betting duration editor, number selection rules, point limits, auto-next-round toggle, Mode A / Mode B (Demo Manual Result) controls.
  - **User Management:** search/filter, details, login sessions, suspend/reactivate, revoke sessions, issue/deduct points with mandatory reason.
  - **Virtual Point Ledger:** global bonuses, initial/daily allowances, transaction log, auditable compensating reversals.
  - **Advertisements:** full CRUD for all 6 placements, image/video URLs, scheduling, priority, enable/disable.
  - **Platform Settings & Audit Logs:** branding, theme colors, maintenance mode, auth provider toggles, announcements, immutable audit trail.

## Phase 6: Security Hardening & Automated Testing
- Unit & integration tests for commit-reveal RNG, atomic bets, negative balance prevention, duplicate idempotency, RBAC, and server restart recovery.
- Playwright multi-browser E2E tests verifying synchronized timers, shared results across clients, refresh recovery, and API tamper resistance.

## Phase 7: Final Polish & Deployment Readiness
- Loading/empty/error states, toast notifications, responsive mobile QA, complete `README.md`, `api-documentation.md`, and `deployment.md`.
