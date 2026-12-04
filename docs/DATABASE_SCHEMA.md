# Database Schema Overview

See SQL migrations in `supabase/migrations/`:
- `0001_initial_schema.sql`: Core 15 tables (`profiles`, `user_roles`, `game_configurations`, `game_rounds`, `game_results`, `player_predictions`, `virtual_point_wallets`, `virtual_point_transactions`, `advertisements`, `platform_settings`, `admin_audit_logs`, `user_sessions`, `announcements`, `support_tickets`, `authentication_providers`).
- `0002_rls_policies.sql`: Row Level Security policies on all tables.
- `0003_presence_participation_logging.sql`: Adds `game_rooms`, `user_presence`, `user_activity_events`, `user_notifications`, `application_logs`, `profiles.can_participate`, `profiles.admin_notes`, `user_sessions.grace_until`, and `admin_audit_logs` diff/request tracking columns.
