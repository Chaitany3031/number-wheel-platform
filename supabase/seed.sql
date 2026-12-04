-- seed.sql
-- Demonstration seed data (fictional demo accounts & free-to-play settings only)

INSERT INTO public.game_configurations (
  game_key,
  game_title,
  available_numbers,
  round_duration_sec,
  betting_duration_sec,
  betting_close_buffer_sec,
  spin_duration_sec,
  result_duration_sec,
  waiting_duration_sec,
  min_points,
  max_points,
  default_points,
  max_selections_per_round,
  allow_multiple_numbers,
  allow_edit_before_close,
  auto_next_round,
  payout_multiplier,
  result_mode,
  engine_state,
  initial_demo_points,
  registration_bonus_points,
  daily_allowance_points,
  promotional_bonus_points
) VALUES (
  'number_wheel_0_9',
  'FUN TARGET TIMER',
  ARRAY[0,1,2,3,4,5,6,7,8,9],
  60,
  45,
  2,
  8,
  5,
  5,
  1,
  5000,
  10,
  5,
  TRUE,
  TRUE,
  TRUE,
  9.00,
  'RANDOM_CSPRNG',
  'RUNNING',
  1000,
  1000,
  250,
  100
) ON CONFLICT (game_key) DO NOTHING;

INSERT INTO public.platform_settings (
  platform_name,
  game_title,
  game_description,
  announcement_banner,
  footer_content
)
SELECT
  'Demo Number Wheel',
  'FUN TARGET TIMER',
  'Free-to-play multiplayer 0–9 number prediction platform. Virtual demo points carry no cash value.',
  'FOR AMUSEMENT ONLY • NO CASH VALUE • ALL PLAYERS SYNCHRONIZED TO ONE SERVER',
  'Free-to-Play Client Demonstration Platform • Virtual Demo Points Have No Monetary Value'
WHERE NOT EXISTS (SELECT 1 FROM public.platform_settings);

INSERT INTO public.authentication_providers (provider_key, display_name, is_enabled, is_configured)
VALUES
  ('email_password', 'Email & Password', TRUE, TRUE),
  ('supabase_auth', 'Supabase Auth', TRUE, TRUE),
  ('google_oauth', 'Google OAuth', FALSE, FALSE),
  ('phone_otp', 'Phone OTP', FALSE, FALSE),
  ('clerk', 'Clerk Auth Adapter', FALSE, FALSE)
ON CONFLICT (provider_key) DO NOTHING;

INSERT INTO public.announcements (title, message, severity, is_active)
SELECT
  'Welcome to the Free-to-Play Demo Arena',
  'All connected players share one live game server, timer, and cryptographic commit-reveal outcome.',
  'info',
  TRUE
WHERE NOT EXISTS (SELECT 1 FROM public.announcements);

INSERT INTO public.advertisements (title, description, destination_url, placement, is_enabled, priority)
SELECT * FROM (VALUES
  ('Demo Brand Banner', 'Configurable Header Sponsor Slot — Manage via Super Admin', 'https://example.com/sponsor-header', 'header_banner', TRUE, 100),
  ('Above Wheel Showcase', 'Free-to-Play Entertainment Platform — Zero Cash Value', 'https://example.com/above-game', 'above_game', TRUE, 90),
  ('Below Arena Highlight', 'External Video & Image Ad Slot Supported', 'https://example.com/below-game', 'below_game', TRUE, 80),
  ('Sidebar Promo Card', 'Configure scheduling, priority & URLs without editing code', 'https://example.com/sidebar', 'sidebar', TRUE, 70),
  ('History Feed Sponsor', 'Non-intrusive placement between previous round results', 'https://example.com/between-results', 'between_results', TRUE, 60),
  ('Mobile Compact Ad', 'Responsive mobile placement with zero layout overlap', 'https://example.com/mobile', 'mobile_ad', TRUE, 50)
) AS v(title, description, destination_url, placement, is_enabled, priority)
WHERE NOT EXISTS (SELECT 1 FROM public.advertisements);
