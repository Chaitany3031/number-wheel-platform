# Deployment Checklist

1. Apply `supabase/migrations/0001_initial_schema.sql`, `0002_rls_policies.sql`, and `0003_presence_participation_logging.sql` + `supabase/seed.sql`.
2. Configure backend env (`apps/api` on Railway/Render): `PORT`, `NODE_ENV=production`, `CORS_ORIGIN`, `JWT_SECRET` (64+ chars), `SESSION_TTL_HOURS`, `DB_DRIVER`, `DATABASE_URL`, `AUTH_PROVIDER`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_SANDBOX_MODE=false`.
3. Never expose `SUPABASE_SERVICE_ROLE_KEY` or `JWT_SECRET` in `apps/web` or `VITE_*` variables.
4. Deploy `apps/web` to Vercel with `VITE_API_URL` and `VITE_WS_URL` pointing to the persistent Node.js backend.
5. Verify `/api/health` returns `200 OK` and check `/admin/health` after deployment.
