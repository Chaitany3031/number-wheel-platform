# Single-Server Number Wheel Gaming Platform (Free-to-Play Demo)

A full-stack, single-server multiplayer 0–9 number-prediction game platform with real-time WebSocket synchronization, cryptographic commit-reveal randomness, virtual demo-point ledger, configurable advertisements, and a centralized Super Admin Dashboard.

> **Compliance Notice:** Built strictly as a **free-to-play virtual demo-point platform** (*"For Amusement Only • No Cash Value"*). Virtual demo points cannot be purchased, transferred, redeemed, or withdrawn. Payment integration is represented exclusively by a disabled placeholder (`apps/api/src/modules/payments/payment-provider.ts`).

---

## Key Features

- **Single Authoritative Game Server:** One global round, one server-authoritative countdown timer, one shared winning number across all connected devices (`apps/api/src/modules/game/gameEngine.ts`).
- **Animated 0–9 Casino Wheel:** Responsive SVG green-and-gold wheel with perimeter lights, golden pointer, chip selectors (`1`–`5000`), and touch-friendly `1..9, 0` controls (`apps/web/src/features/game/NumberWheel.tsx`).
- **Dual Result Modes:**
  - **Mode A (Default): Cryptographic CSPRNG + Commit-Reveal** (`HMAC-SHA256` unbiased rejection sampling; verify any round in-browser).
  - **Mode B (Isolated Demo Sandbox Only): Manual Demo Result** — requires `DEMO_SANDBOX_MODE=true`, Super Admin re-authentication, logs to `admin_audit_logs`, and marks rounds `MANUAL DEMO RESULT`.
- **Super Admin Dashboard (`/admin`):**
  - Overview KPIs & Recharts analytics
  - Live Game Control (Start / Pause / Resume / Stop / Next Round / Timers / Rules)
  - User Management (search, inspect sessions, suspend/reactivate, revoke sessions)
  - Virtual Demo-Point Ledger (allowances, bulk credit/debit, auditable compensating reversals)
  - Advertisement Management (6 configurable placements with image/video URLs & scheduling)
  - Platform Settings, Auth Provider Toggles, Announcements & Support Tickets
- **Database & Auth:** Complete PostgreSQL / Supabase migrations + RLS policies (`supabase/migrations/`) alongside a zero-config persistent SQLite driver + `IAuthProvider` abstraction (`LocalJwtAuthProvider`, `SupabaseAuthProvider`, `ClerkAuthProvider` placeholder).

---

## Quick Start (Local Demo)

```bash
# 1. Install dependencies
npm install

# 2. Build shared workspace package
npm run build --workspace=packages/shared

# 3. Start both backend API (port 4000) and frontend Vite app (port 5173)
npm run dev
```

Open `http://localhost:5173` in multiple browsers or mobile viewports to observe synchronized timers and results.

### Demo Accounts (Seeded Automatically)
- **Super Admin:** `admin@wheelplatform.demo` / `SuperAdmin@Demo2026!`
- **Demo Players:** `player1` .. `player4` / `Player@123` (1,000 initial virtual demo points each)

---

## Verification & Automated Tests

```bash
# Typecheck & build all workspaces
npm run typecheck
npm run build

# Run backend API, concurrency, security, recovery & RLS tests
npm run test:api

# Run Playwright multi-browser E2E test suite
npm run test:e2e
```

---

## Documentation
- [Architecture](docs/architecture.md)
- [Database Schema](docs/database-schema.md)
- [Security Architecture](docs/security.md)
- [API & WebSocket Reference](docs/api-documentation.md)
- [Deployment Guide](docs/deployment.md)
- [Development Roadmap](docs/roadmap.md)
- [Progress Tracker](docs/progress-tracker.md)
