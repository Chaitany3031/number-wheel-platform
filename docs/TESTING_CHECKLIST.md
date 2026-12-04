# Testing Checklist

- [x] `npm run typecheck` across `packages/shared`, `apps/api`, `apps/web`
- [x] `npm run build` across all workspaces
- [x] `npm run test:api`:
  - Shared global state, atomic predictions, idempotency, RBAC
  - Concurrent predictions & negative balance prevention
  - Token refresh rotation + concurrent grace window + session revocation
  - Live presence tracking & participation disable enforcement (`can_participate = false`)
  - Redacted application error logging & `/api/admin/system-health`
  - Server restart recovery & RLS policy coverage
- [x] `npm run test:e2e` (Playwright multi-browser):
  - Admin + Desktop Player + Mobile Player simultaneous sync
  - Live presence visibility on `/admin/live`
  - Live announcement broadcast without refresh
  - Admin blocking Player A participation while Player B continues
  - Refresh persistence & RBAC tamper rejection
