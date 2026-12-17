-- =============================================================================
-- CRICSCORE: Clean Base Bootstrap (PostgreSQL / Supabase)
-- Run AFTER schema.sql in the Supabase SQL Editor.
--
-- Contains ONLY default tournament configuration (no player, team, controller,
-- match, or admin credentials are stored in source control).
-- =============================================================================

INSERT INTO public.tournament_config (
  id,
  tournament_name,
  season_label,
  sport_format,
  max_teams,
  overs_per_innings,
  default_purse_limit,
  points_per_win,
  points_per_tie,
  rules_text,
  auction_live,
  active_auction_player_id
) VALUES (
  1,
  'Cricscore Premier League',
  'Season 01 · Official Tournament',
  'T20 Cricket',
  8,
  20,
  10000000,
  2,
  1,
  E'1. Each franchise fields 11 players per match with a 20-over innings limit.\n2. Powerplay applies for overs 1-6 (max 2 fielders outside 30-yard circle).\n3. Win = 2 pts, Tie/NR = 1 pt. Net Run Rate (NRR) resolves equal points.\n4. Live Auction purse ceiling is ₹10,000,000 per franchise.',
  FALSE,
  NULL
)
ON CONFLICT (id) DO NOTHING;

-- =============================================================================
-- OPTIONAL: Create your first ADMIN user manually in Supabase SQL Editor.
-- Replace <YOUR_ADMIN_USERNAME>, <YOUR_ADMIN_EMAIL>, and <YOUR_STRONG_PASSWORD>.
-- On first sign-in, Cricscore will automatically generate a fresh TOTP 2FA QR
-- code so you can pair your authenticator app.
-- =============================================================================
-- INSERT INTO public.users (
--   username,
--   email,
--   password_hash,
--   role,
--   display_name,
--   totp_secret,
--   totp_enabled
-- ) VALUES (
--   '<YOUR_ADMIN_USERNAME>',
--   '<YOUR_ADMIN_EMAIL>',
--   crypt('<YOUR_STRONG_PASSWORD>', gen_salt('bf', 12)),
--   'ADMIN',
--   'Tournament Administrator',
--   NULL,
--   FALSE
-- )
-- ON CONFLICT (username) DO NOTHING;
