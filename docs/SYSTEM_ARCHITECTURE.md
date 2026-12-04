# System Architecture (Authoritative Single-Server Model)

1. **One Central Game Room (`game_rooms.room_key = 'main_arena'`):** Every player and Super Admin connects to one shared server (`apps/api`) and one persistent database (`apps/api/data/game-platform.sqlite` or Supabase PostgreSQL).
2. **Server-Authoritative Engine (`apps/api/src/modules/game/gameEngine.ts`):** Manages `WAITING` → `BETTING_OPEN` → `BETTING_CLOSED` → `SPINNING` → `RESULT_DECLARED` → `ROUND_COMPLETED` / `PAUSED` with 250ms tick precision and persistent restart recovery.
3. **Free-to-Play Compliance:** Virtual demo points have zero cash value. Payment operations remain permanently disabled via `DisabledPaymentProvider` (`apps/api/src/modules/payments/payment-provider.ts`).
