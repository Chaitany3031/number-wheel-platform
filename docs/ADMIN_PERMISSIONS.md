# Admin Permissions & Audit Controls

- **Roles:** `super_admin` (full control) and `player` (public game state + permitted free-play predictions). Verified strictly server-side via `user_roles` in `requireSuperAdmin`.
- **Participation Control:** `PATCH /api/admin/users/:id/participation` toggles `profiles.can_participate` and broadcasts `PARTICIPATION_UPDATED` over WebSocket. `submitPredictionAtomic` and `cancelPredictionAtomic` enforce `can_participate = 1` on the backend.
- **Append-Only Audit Logs:** `admin_audit_logs` records `admin_id`, `action`, `target_type`, `target_id`, `previous_value_json`, `new_value_json`, `request_id`, `success`, `reason`, `ip_address`, and `created_at` with no UI delete/edit endpoints.
