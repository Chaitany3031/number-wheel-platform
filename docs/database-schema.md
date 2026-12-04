# Database Schema — PostgreSQL / Supabase

All 15 core tables use UUID primary keys (`gen_random_uuid()`), `created_at` / `updated_at` timestamps, foreign key constraints, check constraints preventing negative virtual-point balances, and Row Level Security (RLS) policies in `supabase/migrations/0001_initial_schema.sql` and `0002_rls_policies.sql`.

---

## Entity Relationship Overview

```
profiles (1) ────── (1) virtual_point_wallets (1) ────── (*) virtual_point_transactions
   │
   ├────── (*) user_roles (role: 'player' | 'super_admin')
   ├────── (*) user_sessions (session revocation & IP/device metadata)
   ├────── (*) player_predictions ──── (*) game_rounds (1) ──── (1) game_results
   └────── (*) support_tickets

game_configurations (singleton active config)
advertisements (placement slots, schedule, priority)
platform_settings (singleton branding, theme, maintenance, auth toggles)
authentication_providers (enabled providers & capability flags)
announcements (global active banners)
admin_audit_logs (immutable admin actions + reauth markers)
```

---

## Tables Summary

| # | Table | Purpose | Key Constraints / Indexes |
|---|-------|---------|---------------------------|
| 1 | `profiles` | Player & admin profile metadata (`username`, `display_name`, `email`, `status`: `active`/`suspended`) | Unique `username`, unique `email` |
| 2 | `user_roles` | Role assignments (`player`, `super_admin`) | Unique `(user_id, role)` |
| 3 | `game_configurations` | Editable game rules: durations, available numbers `[0..9]`, min/max/default points, max selections, `allow_multiple_numbers`, `allow_edit_before_close`, `auto_next_round`, `result_mode`, `payout_multiplier` | `CHECK` positive durations & limits |
| 4 | `game_rounds` | Authoritative round rows (`round_number`, `status`, `phase_started_at`, `phase_ends_at`, `paused_remaining_ms`, `commit_hash`, `result_mode`, `is_manual_demo`, `manual_override_number`) | Unique `round_number`, index on `status` |
| 5 | `game_results` | Immutable round outcomes (`round_id`, `winning_number`, `result_mode`, `is_manual_demo`, `algorithm_version`, `commit_hash`, `reveal_seed`, `generated_at`) | Unique `round_id`, append-only |
| 6 | `player_predictions` | Per-round player number selections (`round_id`, `user_id`, `selected_number`, `points_staked`, `payout_points`, `status`, `idempotency_key`) | Unique `(user_id, round_id, selected_number)` or idempotency key; `CHECK (points_staked > 0)` |
| 7 | `virtual_point_wallets` | Current demo-point balance per user (`balance`, `total_issued`, `total_staked`, `total_won`) | `CHECK (balance >= 0)` |
| 8 | `virtual_point_transactions` | Immutable financial-style ledger (`user_id`, `tx_type`, `amount`, `balance_before`, `balance_after`, `reason`, `reference_id`, `reversed_tx_id`, `created_by`, `idempotency_key`) | Unique `idempotency_key` (when non-null), append-only |
| 9 | `advertisements` | Configurable ads (`title`, `description`, `image_url`, `video_url`, `destination_url`, `placement`, `is_enabled`, `priority`, `starts_at`, `ends_at`) | Index on `(placement, is_enabled, priority)` |
| 10 | `platform_settings` | Branding, theme colors, background, support email/Telegram, maintenance mode, registration/login availability, footer & social links | Singleton config row |
| 11 | `admin_audit_logs` | Immutable log of admin actions (`admin_id`, `action`, `target_type`, `target_id`, `payload_json`, `reason`, `ip_address`) | Index on `created_at DESC` |
| 12 | `user_sessions` | Active & revoked sessions (`user_id`, `token_jti`, `ip_address`, `user_agent`, `is_revoked`, `expires_at`) | Unique `token_jti`, index on `user_id` |
| 13 | `announcements` | Platform announcement banners (`title`, `message`, `severity`, `is_active`, `starts_at`, `ends_at`) | Index on `is_active` |
| 14 | `support_tickets` | Player support inquiries (`user_id`, `subject`, `message`, `status`) | Index on `user_id` |
| 15 | `authentication_providers` | Pluggable auth methods (`provider_key`, `display_name`, `is_enabled`, `is_configured`, `config_json`) | Unique `provider_key` |

---

## Transactional Integrity & Concurrency

- **Prediction Submission:** Executed inside a database transaction with wallet row lock (`BEGIN IMMEDIATE` in SQLite / `SELECT ... FOR UPDATE` in PostgreSQL). Checks `round.status === 'BETTING_OPEN'`, `now < round.phase_ends_at`, idempotency key uniqueness, balance sufficiency, min/max rules, and max selections per round before debiting `virtual_point_wallets` and inserting into `virtual_point_transactions` + `player_predictions`.
- **Ledger Reversals:** Admin balance reversals insert a compensating `REVERSAL` entry linked via `reversed_tx_id` rather than mutating or deleting historical rows.
