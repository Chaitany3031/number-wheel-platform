# Production Deployment Architecture

## 1. Selected Hosting Topology
- **Frontend (`apps/web`):** **Vercel** (Static SPA output `apps/web/dist`, HTTPS, global CDN, SPA rewrite via [vercel.json](../vercel.json)).
- **Backend + Authoritative Game Engine + WebSockets (`apps/api`):** **Railway** persistent Node.js service (`numReplicas: 1`, `/api/health` healthcheck via [railway.json](../railway.json)).
  - Why Railway over Render Free: Render's Free tier spins down after 15 minutes of inactivity (breaking a 60-second continuous countdown engine and dropping all WebSocket connections). Railway Hobby stays always-on with persistent `wss://` support and is already authenticated in this workspace (`@chaitany3031`).
- **Production Database & Auth (`supabase/`):** **Supabase PostgreSQL** (`DB_DRIVER=postgres`, `pg` connection pool + SSL + `SELECT ... FOR UPDATE` row locking + `pg_try_advisory_lock(9021001)` single-leader guard).

```
User Browsers (Desktop / Android / iOS)
  ├── HTTPS ──▶ Vercel CDN (apps/web/dist SPA)
  └── HTTPS + WSS ──▶ Railway Node.js Server (apps/api, 1 replica)
                        ├── Express REST API (/api/*)
                        ├── WebSocket Hub (/ws)
                        ├── GameEngine (250ms tick + pg advisory lock)
                        └── pg Pool (SSL) ──▶ Supabase PostgreSQL
```

## 2. Production Blockers Identified & Resolved
1. **No PostgreSQL runtime driver:** Implemented `PostgresDbClient` + `DbClient` abstraction in `apps/api/src/db/dbClient.ts` and migrated all repositories (`userRepo`, `gameRepo`, `platformRepo`, `presenceRepo`) + `GameEngine` + `WsHub` to `async/await` with standard `TRUE`/`FALSE` SQL booleans.
2. **PostgreSQL schema mismatches & RLS self-escalation gap:** Created `supabase/migrations/0004_production_pg_alignment.sql` aligning `game_rounds.secret_seed`, `paused_from_status`, `available_numbers_json`, `must_change_password`, explicit `SET search_path = public`, and a `BEFORE UPDATE` trigger guarding protected `profiles` columns.
3. **Hardcoded demo credentials in production:** Gated demo login quick-fill in `LoginPage.tsx` (`!import.meta.env.PROD`) and disabled demo user seeding when `NODE_ENV === 'production'`; added `npm run provision-admin --workspace=apps/api` with forced first-login password rotation.
4. **Vercel serverless conflict:** Removed Vercel serverless `/api` bridging; frontend points `VITE_API_URL` and `VITE_WS_URL` directly to the persistent Railway HTTPS/WSS backend.
5. **Single-leader protection:** Added `numReplicas: 1` in `railway.json` plus `pg_try_advisory_lock(9021001)` in `PostgresDbClient` so rolling deploys never run two concurrent round-transition loops.

## 3. Estimated Monthly Hosting Costs
| Component | Tier | Estimated Cost | Notes |
|-----------|------|----------------|-------|
| **Vercel** (Frontend SPA) | Hobby | **\$0 / month** | Unlimited HTTPS + custom domain for personal/demo projects (Pro \$20/mo if commercial team) |
| **Railway** (Persistent API + WS) | Hobby | **\$5 / month** | Includes \$5 usage credit; lightweight single Node.js container typically stays within \$5/mo |
| **Supabase** (PostgreSQL + Auth) | Free (Staging) / Pro (Prod) | **\$0 / month** (Free) or **\$25 / month** (Pro) | Free tier pauses after 7 days of inactivity & has no daily automatic backups; Pro adds 24/7 uptime + daily PITR backups |
| **Total** | | **~\$5/mo (Staging)** / **~\$30/mo (Prod with Supabase Pro)** | |

## 4. Backup, Restore & Rollback Procedures
- **Database Backup / Restore:**
  - On Supabase Pro: Automated daily backups + Point-in-Time Recovery (PITR) under **Project Settings → Database → Backups**.
  - Manual logical backup anytime: `pg_dump "$DATABASE_URL" --format=custom --file=backup_$(date +%F).dump`
  - Restore: `pg_restore --dbname="$DATABASE_URL" --clean --if-exists backup_YYYY-MM-DD.dump`
- **Deployment Rollback:**
  - **Railway:** Open Railway Dashboard → Service → **Deployments** → click **Redeploy / Rollback** on the previous healthy commit.
  - **Vercel:** Open Vercel Dashboard → **Deployments** → select previous passing deployment → **Promote to Production**.
