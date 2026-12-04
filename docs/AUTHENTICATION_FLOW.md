# Authentication Flow

1. **Single Shared Client (`apps/web/src/services/authService.ts`):** Manages `wheel_platform_token` and `wheel_platform_expires_at` in `localStorage`, synchronizes changes across browser tabs via the `storage` event, and deduplicates refreshes through `refreshTokenSingleFlight()`.
2. **Backend Verification & Rotation (`apps/api/src/modules/auth/provider.ts`):**
   - `POST /api/auth/login` & `POST /api/auth/register` issue HMAC-SHA256 JWTs backed by `user_sessions` rows.
   - `POST /api/auth/refresh` rotates the session `jti` while granting a 30-second `grace_until` window to the previous `jti` so concurrent in-flight API calls succeed seamlessly.
   - `requireAuth` rejects revoked/expired sessions (`401 SESSION_INVALID`) and suspended accounts (`403`).
3. **Resilience:** Network interruptions or `5xx` server errors never clear the client's stored session.
