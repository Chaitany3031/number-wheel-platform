# Deployment Guide

## Architecture Split
- **Frontend (`apps/web`):** Static/SPA Vite build deployed to **Vercel** (or Netlify / Cloudflare Pages).
- **Backend (`apps/api`):** Persistent Node.js + WebSocket server deployed to **Railway** or **Render** (must NOT run in stateless serverless functions because it hosts the authoritative game clock and WebSocket hub).
- **Database & Auth (`supabase/`):** **Supabase PostgreSQL** + **Supabase Auth** (with local persistent SQLite fallback for local/CI demos).

---

## 1. Supabase Setup
1. Create a Supabase project.
2. Run SQL migrations in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_policies.sql`
3. Run `supabase/seed.sql` in the SQL Editor (or via `supabase db push`).
4. Copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` into the backend environment only (`apps/api`). Never expose `SUPABASE_SERVICE_ROLE_KEY` to `apps/web`.

## 2. Backend Deployment (Railway / Render)
- Root / Build Command: `npm install && npm run build --workspace=packages/shared && npm run build --workspace=apps/api`
- Start Command: `npm run start --workspace=apps/api`
- Required Environment Variables:
  - `PORT=4000`
  - `NODE_ENV=production`
  - `CORS_ORIGIN=https://your-frontend.vercel.app`
  - `JWT_SECRET=<64-char-random-secret>`
  - `DB_DRIVER=postgres` (or `sqlite` for standalone local demo)
  - `DATABASE_URL=<supabase-postgres-connection-string>`
  - `AUTH_PROVIDER=supabase` (or `local` for standalone demo)
  - `SUPABASE_URL=...`
  - `SUPABASE_ANON_KEY=...`
  - `SUPABASE_SERVICE_ROLE_KEY=...`
  - `DEMO_SANDBOX_MODE=false` (set `true` ONLY in isolated non-production client demo environments to demonstrate manual overrides)

## 3. Frontend Deployment (Vercel)
- Build Command: `npm run build --workspace=packages/shared && npm run build --workspace=apps/web`
- Output Directory: `apps/web/dist`
- Environment Variables:
  - `VITE_API_URL=https://your-api.up.railway.app`
  - `VITE_WS_URL=wss://your-api.up.railway.app/ws`
  - `VITE_SUPABASE_URL=...` (only if using Supabase client auth)
  - `VITE_SUPABASE_ANON_KEY=...`
