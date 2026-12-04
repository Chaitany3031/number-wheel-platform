# System Architecture — Single-Server Number Wheel Gaming Platform

> **Compliance Notice:** This application is built strictly as a **free-to-play virtual demo-point platform** ("For Amusement Only / No Cash Value"). Virtual demo points cannot be purchased, sold, transferred, redeemed, or withdrawn, and no real-money payment collection is active.

---

## 1. High-Level Overview

The platform operates as a **single-authoritative-server multiplayer application**. Every client (Android, iOS, tablet, desktop) connects to the same backend game engine and database. There are never independent per-client timers, local results, or private rooms.

```
┌───────────────────────────────────────────────────────────────────────────┐
│                         CLIENT TIER (apps/web)                            │
│   React 18 + TypeScript + Vite + Tailwind CSS + Lucide + Framer Motion    │
│   • Player Arena (0–9 Wheel, Timer, Chips, Predictions, History, Ads)     │
│   • Super Admin Dashboard (Overview, Game Control, Users, Points, Ads)    │
└───────────────┬───────────────────────────────────────────┬───────────────┘
                │ HTTPS REST API (Zod-validated)            │ WebSocket (WS)
                ▼                                           ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                   CENTRALIZED GAME ENGINE & API (apps/api)                │
│   Node.js + TypeScript + Fastify/Express + ws                             │
│   • Single Global Round State Machine (WAITING → BETTING_OPEN → ...)      │
│   • Authoritative Server Timer (100ms tick + server timestamp sync)       │
│   • Commit-Reveal CSPRNG Result Engine (Mode A)                           │
│   • Isolated Demo-Only Manual Override (Mode B, sandbox flag + audit log) │
│   • Auth Provider Abstraction (Supabase Auth / Local Demo / Clerk-ready)  │
│   • Disabled PaymentProvider Adapter (Future compliance-gated interface)  │
└───────────────┬───────────────────────────────────────────┬───────────────┘
                │ SQL / Transactions / Row Locking          │ Realtime Sync
                ▼                                           ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                     PERSISTENCE & AUTH LAYER (supabase/)                  │
│   • PostgreSQL (Supabase) + Row Level Security (RLS)                      │
│   • Atomic Virtual Point Ledger (immutable transactions, non-neg check)   │
│   • Fallback Local Persistent SQLite Driver (for zero-config local demos) │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Architectural Principles

1. **Single Source of Truth:**
   - The backend holds the active `game_round`, `phase`, `phase_ends_at`, and `server_now`.
   - Clients compute remaining countdowns as `max(0, phaseEndsAt - (Date.now() + clockOffsetMs))`, synced on WebSocket connect, state transitions, and periodic `SYNC_TICK` heartbeats.
   - Refreshing any browser restores the exact live phase, countdown, user bets, and recent history immediately.
   - Restarting the backend reloads the active round and timer configuration from the persistent database and resumes or gracefully settles the round.

2. **Configurable Game Platform:**
   - Game parameters (available numbers, round/betting/spin/result/wait durations, min/max/default points, max selections per round, multi-number toggle, edit-before-close toggle, payout multiplier) live in `game_configurations` in the database.
   - Platform branding, theme colors, logo/favicon URLs, maintenance mode, and auth toggles live in `platform_settings`.
   - Ad slots (`header_banner`, `above_game`, `below_game`, `sidebar`, `between_results`, `mobile_ad`) are dynamically driven by the `advertisements` table.

3. **Result Integrity & Mode Separation:**
   - **Mode A — Cryptographic Random (`RANDOM_CSPRNG`)**: Default automatic mode. Before betting closes, the server generates a 32-byte cryptographic seed (`crypto.randomBytes(32)`), commits `SHA-256(seed + ":" + roundId)` (`commit_hash`), and broadcasts the commitment. When `BETTING_OPEN` ends, the winning number is derived deterministically from `HMAC-SHA256(seed, roundId + ":result")` mapped uniformly without modulo bias over the active number pool. After spin completion, `reveal_seed` is published so any player can verify `SHA-256(reveal_seed + ":" + roundId) === commit_hash` and recompute the winning number.
   - **Mode B — Manual Demo Result (`MANUAL_DEMO`)**: Only permitted when `DEMO_SANDBOX_MODE=true` on the server and explicitly toggled by Super Admin. Every UI and payload marks the round `MANUAL DEMO RESULT` (`is_manual_demo = true`), logs to `admin_audit_logs`, and cannot be enabled when `NODE_ENV === 'production'` unless `ALLOW_DEMO_MANUAL_MODE=true` is explicitly configured for a non-production showcase.

4. **Authentication Provider Abstraction:**
   - `IAuthProvider` interface in `apps/api/src/modules/auth/provider.ts`:
     - `verifyToken(token)`
     - `register(credentials)`
     - `login(credentials)`
     - `logout(sessionId)`
     - `revokeUserSessions(userId)`
   - Implementations:
     - `SupabaseAuthProvider` (active when `AUTH_PROVIDER=supabase` and Supabase credentials are configured)
     - `LocalJwtAuthProvider` (active for self-contained local demo & automated testing, using `scrypt` password hashing + HMAC-SHA256 JWTs + revocable `user_sessions` rows)
     - `ClerkAuthProvider` (stubbed adapter ready for future Clerk integration)

5. **Disabled Payment Architecture:**
   - `IPaymentProvider` (`createPayment`, `verifyPayment`, `getPaymentStatus`, `refundPayment`, `handleWebhook`) exists in `apps/api/src/modules/payments/payment-provider.ts` with `DisabledPaymentProvider` throwing `PAYMENT_DISABLED_COMPLIANCE` on any invocation. No payment routes are exposed to players.

---

## 3. Global Game Lifecycle State Machine

```
[IDLE / PAUSED] ──(Admin Start / Auto-next)──▶ WAITING (inter-round pause)
                                                   │
                                                   ▼
                                             BETTING_OPEN (commit_hash published; predictions accepted)
                                                   │
                                                   ▼
                                            BETTING_CLOSED (predictions locked; 2s lock buffer)
                                                   │
                                                   ▼
                                               SPINNING (winning_number computed/selected; wheel animates)
                                                   │
                                                   ▼
                                            RESULT_DECLARED (reveal_seed + payouts settled atomically)
                                                   │
                                                   ▼
                                            ROUND_COMPLETED (persisted to history; broadcasts summary)
                                                   │
                              ┌────────────────────┴────────────────────┐
                              ▼ (auto_next_round = true & running)      ▼ (paused/stopped)
                           WAITING                                   PAUSED
```

---

## 4. Monorepo Folder Structure

```
game-platform/
├── apps/
│   ├── web/                # React + Vite + Tailwind + Framer Motion frontend
│   └── api/                # Node.js + TypeScript + Express + ws authoritative backend
├── packages/
│   └── shared/             # Shared TypeScript types, Zod schemas, commit-reveal verifier
├── supabase/
│   ├── migrations/         # PostgreSQL DDL, constraints, indexes, and RLS policies
│   ├── seed.sql            # Demo accounts, config, sample ads, and initial settings
│   └── config.toml         # Supabase CLI local configuration
├── docs/                   # Architecture, DB schema, security, API, deployment, roadmap, tracker
├── tests/                  # Playwright E2E, multi-client sync, and security tests
├── .env.example
└── package.json            # npm workspaces root
```
