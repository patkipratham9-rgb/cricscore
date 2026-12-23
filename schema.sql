-- =============================================================================
-- Cricscore: Multi-Role Tournament, Live Auction & Scoring Database Schema
-- Target: PostgreSQL 15+ / Supabase (with Realtime, RLS & Atomic RPC)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. ENUM TYPES
-- =============================================================================
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('ADMIN', 'TEAM', 'CONTROLLER', 'USER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE player_role AS ENUM ('BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE auction_player_status AS ENUM ('POOL', 'UPCOMING', 'ON_BLOCK', 'SOLD', 'UNSOLD');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TYPE auction_player_status ADD VALUE IF NOT EXISTS 'POOL';

DO $$ BEGIN
  CREATE TYPE player_registration_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE match_status AS ENUM ('UPCOMING', 'TOSS', 'LIVE', 'INNINGS_BREAK', 'COMPLETED', 'ABANDONED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE toss_decision_type AS ENUM ('BAT', 'BOWL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE extra_delivery_type AS ENUM ('NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE wicket_dismissal_type AS ENUM ('BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE bid_status AS ENUM ('ACTIVE', 'OUTBID', 'WON', 'UNDONE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =============================================================================
-- 2. CORE TABLES
-- =============================================================================

-- 2.1 TEAMS
CREATE TABLE IF NOT EXISTS public.teams (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                VARCHAR(120) NOT NULL UNIQUE,
  short_code          VARCHAR(8) NOT NULL UNIQUE,
  logo_url            TEXT DEFAULT '',
  primary_color       VARCHAR(24) NOT NULL DEFAULT '#28C5E5',
  secondary_color     VARCHAR(24) NOT NULL DEFAULT '#102A56',
  motto               VARCHAR(200) DEFAULT '',
  principal_name      VARCHAR(120) NOT NULL DEFAULT '',
  principal_email     VARCHAR(160) DEFAULT '',
  principal_phone     VARCHAR(40) DEFAULT '',
  coaching_staff      JSONB NOT NULL DEFAULT '[]'::jsonb,
  max_squad_size      INT NOT NULL DEFAULT 15 CHECK (max_squad_size >= 5 AND max_squad_size <= 30),
  purse_limit         BIGINT NOT NULL DEFAULT 10000000 CHECK (purse_limit >= 0),
  purse_remaining     BIGINT NOT NULL DEFAULT 10000000 CHECK (purse_remaining >= 0),
  matches_played      INT NOT NULL DEFAULT 0,
  matches_won         INT NOT NULL DEFAULT 0,
  matches_lost        INT NOT NULL DEFAULT 0,
  matches_tied        INT NOT NULL DEFAULT 0,
  points              INT NOT NULL DEFAULT 0,
  net_run_rate        NUMERIC(6, 3) NOT NULL DEFAULT 0.000,
  runs_scored         INT NOT NULL DEFAULT 0,
  overs_faced_balls   INT NOT NULL DEFAULT 0,
  runs_conceded       INT NOT NULL DEFAULT 0,
  overs_bowled_balls  INT NOT NULL DEFAULT 0,
  recent_form         JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.2 USERS (Strictly bcryptjs cost=12 hashed passwords, TOTP 2FA, Lockout)
CREATE TABLE IF NOT EXISTS public.users (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username               VARCHAR(64) NOT NULL UNIQUE,
  email                  VARCHAR(160) NOT NULL UNIQUE,
  password_hash          TEXT NOT NULL,
  role                   user_role NOT NULL DEFAULT 'USER',
  display_name           VARCHAR(120) NOT NULL,
  team_id                UUID REFERENCES public.teams(id) ON DELETE CASCADE,
  totp_secret            TEXT,
  totp_enabled           BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_attempts  INT NOT NULL DEFAULT 0,
  locked_until           TIMESTAMPTZ,
  last_login_at          TIMESTAMPTZ,
  last_login_ip          VARCHAR(64),
  is_active              BOOLEAN NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_username ON public.users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_users_role ON public.users (role);
CREATE INDEX IF NOT EXISTS idx_users_team_id ON public.users (team_id);

-- 2.3 IP RATE LIMITS (Anti-Bot & Brute Force Defense)
CREATE TABLE IF NOT EXISTS public.rate_limits (
  key           VARCHAR(160) PRIMARY KEY,
  attempts      INT NOT NULL DEFAULT 0,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.4 PLAYERS (Includes photo_url, bio/stats, registration approval, base_price, sold_price, bid_count, auction_status)
CREATE TABLE IF NOT EXISTS public.players (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                VARCHAR(120) NOT NULL,
  photo_url           TEXT DEFAULT '',
  age                 INT CHECK (age IS NULL OR (age >= 10 AND age <= 75)),
  date_of_birth       DATE,
  contact_phone       VARCHAR(40) DEFAULT '',
  contact_email       VARCHAR(160) DEFAULT '',
  team_id             UUID REFERENCES public.teams(id) ON DELETE CASCADE,
  role                player_role NOT NULL DEFAULT 'BATTER',
  jersey_number       INT CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
  nationality         VARCHAR(64) DEFAULT 'India',
  batting_style       VARCHAR(64) DEFAULT 'Right-Hand Bat',
  bowling_style       VARCHAR(64) DEFAULT 'Right-Arm Medium',
  stats_summary       TEXT DEFAULT '',
  registration_status player_registration_status NOT NULL DEFAULT 'APPROVED',
  base_price          BIGINT NOT NULL DEFAULT 200000 CHECK (base_price >= 0),
  sold_price          BIGINT NOT NULL DEFAULT 0 CHECK (sold_price >= 0),
  auction_price       BIGINT NOT NULL DEFAULT 0 CHECK (auction_price >= 0),
  bid_count           INT NOT NULL DEFAULT 0 CHECK (bid_count >= 0),
  auction_status      auction_player_status NOT NULL DEFAULT 'POOL',
  is_captain          BOOLEAN NOT NULL DEFAULT FALSE,
  is_playing_xi       BOOLEAN NOT NULL DEFAULT TRUE,
  matches_played      INT NOT NULL DEFAULT 0,
  runs_scored         INT NOT NULL DEFAULT 0,
  balls_faced         INT NOT NULL DEFAULT 0,
  fours               INT NOT NULL DEFAULT 0,
  sixes               INT NOT NULL DEFAULT 0,
  highest_score       INT NOT NULL DEFAULT 0,
  wickets_taken       INT NOT NULL DEFAULT 0,
  overs_bowled_balls  INT NOT NULL DEFAULT 0,
  runs_conceded       INT NOT NULL DEFAULT 0,
  best_bowling        VARCHAR(16) NOT NULL DEFAULT '0/0',
  catches             INT NOT NULL DEFAULT 0,
  mvp_points          NUMERIC(8, 2) NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_team_id ON public.players (team_id);
CREATE INDEX IF NOT EXISTS idx_players_auction_status ON public.players (auction_status);
CREATE INDEX IF NOT EXISTS idx_players_registration_status ON public.players (registration_status);
CREATE INDEX IF NOT EXISTS idx_players_runs ON public.players (runs_scored DESC);
CREATE INDEX IF NOT EXISTS idx_players_wickets ON public.players (wickets_taken DESC);
CREATE INDEX IF NOT EXISTS idx_players_mvp ON public.players (mvp_points DESC);

-- 2.5 TOURNAMENT CONFIGURATION (Singleton row id = 1)
CREATE TABLE IF NOT EXISTS public.tournament_config (
  id                        INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tournament_name           VARCHAR(160) NOT NULL DEFAULT 'Apex Premier League 2026',
  season_label              VARCHAR(40) NOT NULL DEFAULT 'Season 04',
  sport_format              VARCHAR(40) NOT NULL DEFAULT 'T20 Cricket',
  max_teams                 INT NOT NULL DEFAULT 8 CHECK (max_teams >= 2 AND max_teams <= 32),
  overs_per_innings         INT NOT NULL DEFAULT 20 CHECK (overs_per_innings >= 1 AND overs_per_innings <= 50),
  default_purse_limit       BIGINT NOT NULL DEFAULT 10000000 CHECK (default_purse_limit >= 0),
  min_slot_reserve          BIGINT NOT NULL DEFAULT 200000 CHECK (min_slot_reserve >= 0),
  points_per_win            INT NOT NULL DEFAULT 2,
  points_per_tie            INT NOT NULL DEFAULT 1,
  rules_text                TEXT NOT NULL DEFAULT 'Standard T20 League rules apply. Top 4 teams qualify for Playoffs. Net Run Rate (NRR) serves as the primary tie-breaker.',
  auction_live              BOOLEAN NOT NULL DEFAULT TRUE,
  active_auction_player_id  UUID REFERENCES public.players(id) ON DELETE SET NULL,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.6 MATCHES (Both teams initialize to 0 runs, 0 wickets, 0.0 overs with strict CHECK constraints)
CREATE TABLE IF NOT EXISTS public.matches (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_number          INT NOT NULL UNIQUE,
  title                 VARCHAR(160) NOT NULL,
  venue                 VARCHAR(160) NOT NULL,
  scheduled_at          TIMESTAMPTZ NOT NULL,
  status                match_status NOT NULL DEFAULT 'UPCOMING',
  overs_limit           INT NOT NULL DEFAULT 20 CHECK (overs_limit >= 1 AND overs_limit <= 50),
  team_a_id             UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  team_b_id             UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  team_a_runs           INT NOT NULL DEFAULT 0 CHECK (team_a_runs >= 0),
  team_a_wickets        INT NOT NULL DEFAULT 0 CHECK (team_a_wickets >= 0 AND team_a_wickets <= 10),
  team_a_overs          NUMERIC(4,1) NOT NULL DEFAULT 0.0 CHECK (team_a_overs >= 0.0),
  team_b_runs           INT NOT NULL DEFAULT 0 CHECK (team_b_runs >= 0),
  team_b_wickets        INT NOT NULL DEFAULT 0 CHECK (team_b_wickets >= 0 AND team_b_wickets <= 10),
  team_b_overs          NUMERIC(4,1) NOT NULL DEFAULT 0.0 CHECK (team_b_overs >= 0.0),
  controller_user_id    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  toss_winner_team_id   UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  toss_decision         toss_decision_type,
  current_innings       INT NOT NULL DEFAULT 1 CHECK (current_innings IN (1, 2)),
  batting_team_id       UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  bowling_team_id       UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  innings1_team_id      UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  innings1_runs         INT NOT NULL DEFAULT 0 CHECK (innings1_runs >= 0),
  innings1_wickets      INT NOT NULL DEFAULT 0 CHECK (innings1_wickets >= 0 AND innings1_wickets <= 10),
  innings1_balls        INT NOT NULL DEFAULT 0 CHECK (innings1_balls >= 0),
  innings1_overs        NUMERIC(4,1) NOT NULL DEFAULT 0.0 CHECK (innings1_overs >= 0.0),
  innings2_team_id      UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  innings2_runs         INT NOT NULL DEFAULT 0 CHECK (innings2_runs >= 0),
  innings2_wickets      INT NOT NULL DEFAULT 0 CHECK (innings2_wickets >= 0 AND innings2_wickets <= 10),
  innings2_balls        INT NOT NULL DEFAULT 0 CHECK (innings2_balls >= 0),
  innings2_overs        NUMERIC(4,1) NOT NULL DEFAULT 0.0 CHECK (innings2_overs >= 0.0),
  target_runs           INT CHECK (target_runs IS NULL OR target_runs >= 1),
  striker_player_id     UUID REFERENCES public.players(id) ON DELETE SET NULL,
  non_striker_player_id UUID REFERENCES public.players(id) ON DELETE SET NULL,
  current_bowler_id     UUID REFERENCES public.players(id) ON DELETE SET NULL,
  winner_team_id        UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  result_summary        TEXT DEFAULT '',
  player_of_match_id    UUID REFERENCES public.players(id) ON DELETE SET NULL,
  is_super_over         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_distinct_teams CHECK (team_a_id <> team_b_id)
);

CREATE INDEX IF NOT EXISTS idx_matches_status ON public.matches (status);
CREATE INDEX IF NOT EXISTS idx_matches_scheduled ON public.matches (scheduled_at ASC);
CREATE INDEX IF NOT EXISTS idx_matches_controller ON public.matches (controller_user_id);

-- 2.6b PLAYER MATCH STATS (Per-match batting & bowling records starting at 0 each match)
CREATE TABLE IF NOT EXISTS public.player_match_stats (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id           UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_id          UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id            UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  runs               INT NOT NULL DEFAULT 0 CHECK (runs >= 0),
  balls_faced        INT NOT NULL DEFAULT 0 CHECK (balls_faced >= 0),
  fours              INT NOT NULL DEFAULT 0 CHECK (fours >= 0),
  sixes              INT NOT NULL DEFAULT 0 CHECK (sixes >= 0),
  overs_bowled       NUMERIC(4,1) NOT NULL DEFAULT 0.0 CHECK (overs_bowled >= 0.0),
  overs_bowled_balls INT NOT NULL DEFAULT 0 CHECK (overs_bowled_balls >= 0),
  runs_conceded      INT NOT NULL DEFAULT 0 CHECK (runs_conceded >= 0),
  wickets            INT NOT NULL DEFAULT 0 CHECK (wickets >= 0 AND wickets <= 10),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_player_match_stats UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_player_match_stats_match ON public.player_match_stats (match_id);
CREATE INDEX IF NOT EXISTS idx_player_match_stats_player ON public.player_match_stats (player_id);

-- 2.6c PLAYER TOURNAMENT RECORDS (Auto-recalculated cumulative stats via PostgreSQL trigger)
CREATE TABLE IF NOT EXISTS public.player_tournament_records (
  player_id          UUID PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  runs               INT NOT NULL DEFAULT 0 CHECK (runs >= 0),
  balls_faced        INT NOT NULL DEFAULT 0 CHECK (balls_faced >= 0),
  fours              INT NOT NULL DEFAULT 0 CHECK (fours >= 0),
  sixes              INT NOT NULL DEFAULT 0 CHECK (sixes >= 0),
  wickets            INT NOT NULL DEFAULT 0 CHECK (wickets >= 0),
  overs_bowled       NUMERIC(5,1) NOT NULL DEFAULT 0.0 CHECK (overs_bowled >= 0.0),
  overs_bowled_balls INT NOT NULL DEFAULT 0 CHECK (overs_bowled_balls >= 0),
  runs_conceded      INT NOT NULL DEFAULT 0 CHECK (runs_conceded >= 0),
  highest_score      INT NOT NULL DEFAULT 0 CHECK (highest_score >= 0),
  best_bowling       VARCHAR(16) NOT NULL DEFAULT '0/0',
  matches_played     INT NOT NULL DEFAULT 0 CHECK (matches_played >= 0),
  mvp_points         NUMERIC(8,2) NOT NULL DEFAULT 0.00,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ptr_runs ON public.player_tournament_records (runs DESC);
CREATE INDEX IF NOT EXISTS idx_ptr_wickets ON public.player_tournament_records (wickets DESC);
CREATE INDEX IF NOT EXISTS idx_ptr_mvp ON public.player_tournament_records (mvp_points DESC);

-- 2.7 BALL-BY-BALL EVENTS
CREATE TABLE IF NOT EXISTS public.ball_by_ball_events (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id                 UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  innings_number           INT NOT NULL CHECK (innings_number IN (1, 2)),
  sequence_number          INT NOT NULL,
  over_number              INT NOT NULL CHECK (over_number >= 0),
  ball_in_over             INT NOT NULL CHECK (ball_in_over >= 0 AND ball_in_over <= 6),
  legal_ball               BOOLEAN NOT NULL DEFAULT TRUE,
  batting_team_id          UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  bowling_team_id          UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  striker_id               UUID REFERENCES public.players(id) ON DELETE SET NULL,
  non_striker_id           UUID REFERENCES public.players(id) ON DELETE SET NULL,
  bowler_id                UUID REFERENCES public.players(id) ON DELETE SET NULL,
  runs_off_bat             INT NOT NULL DEFAULT 0 CHECK (runs_off_bat >= 0 AND runs_off_bat <= 7),
  extra_runs               INT NOT NULL DEFAULT 0 CHECK (extra_runs >= 0 AND extra_runs <= 7),
  extra_type               extra_delivery_type NOT NULL DEFAULT 'NONE',
  is_wicket                BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type              wicket_dismissal_type,
  dismissed_player_id      UUID REFERENCES public.players(id) ON DELETE SET NULL,
  commentary               TEXT NOT NULL DEFAULT '',
  total_runs_after         INT NOT NULL DEFAULT 0,
  total_wickets_after      INT NOT NULL DEFAULT 0,
  total_legal_balls_after  INT NOT NULL DEFAULT 0,
  created_by_user_id       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_match_sequence UNIQUE (match_id, sequence_number)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON public.ball_by_ball_events (match_id, sequence_number DESC);

-- 2.8 AUCTION BIDS (Tracks tiered bid_count & increment_applied per bid)
CREATE TABLE IF NOT EXISTS public.auction_bids (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id          UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  team_id            UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  bid_amount         BIGINT NOT NULL CHECK (bid_amount > 0),
  bid_count          INT NOT NULL DEFAULT 1 CHECK (bid_count >= 1),
  increment_applied  BIGINT NOT NULL DEFAULT 50000 CHECK (increment_applied >= 0),
  placed_by_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status             bid_status NOT NULL DEFAULT 'ACTIVE',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auction_bids_player ON public.auction_bids (player_id, bid_amount DESC);
CREATE INDEX IF NOT EXISTS idx_auction_bids_created ON public.auction_bids (created_at DESC);

-- 2.9 CONTACT MESSAGES (Persisted Support & Tournament Desk Inquiries with Ticket Progress)
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code VARCHAR(24) NOT NULL UNIQUE,
  name        VARCHAR(120) NOT NULL,
  email       VARCHAR(160) NOT NULL,
  category    VARCHAR(60) NOT NULL DEFAULT 'GENERAL',
  subject     VARCHAR(180) NOT NULL,
  message     TEXT NOT NULL,
  status      VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  admin_reply TEXT NOT NULL DEFAULT '',
  client_ip   VARCHAR(64),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Deny all anon contact_messages" ON public.contact_messages;
CREATE POLICY "Deny all anon contact_messages" ON public.contact_messages FOR ALL TO anon, authenticated USING (FALSE);

-- =============================================================================
-- 3. ATOMIC AUCTION SALE TRANSACTION (PostgreSQL RPC)
-- Guarantees purse deduction, winning bid state, and player assignment occur
-- inside a single ACID transaction with row-level FOR UPDATE locks.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.finalize_auction_sale(
  p_player_id UUID,
  p_outcome TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_player public.players%ROWTYPE;
  v_bid public.auction_bids%ROWTYPE;
  v_team public.teams%ROWTYPE;
BEGIN
  -- Lock target player row
  SELECT * INTO v_player
  FROM public.players
  WHERE id = p_player_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player not found: %', p_player_id;
  END IF;

  IF p_outcome = 'UNSOLD' THEN
    UPDATE public.auction_bids
    SET status = 'CANCELLED'
    WHERE player_id = p_player_id AND status = 'ACTIVE';

    UPDATE public.players
    SET auction_status = 'UNSOLD',
        team_id = NULL,
        sold_price = 0,
        auction_price = 0,
        updated_at = NOW()
    WHERE id = p_player_id;

    UPDATE public.tournament_config
    SET active_auction_player_id = NULL,
        updated_at = NOW()
    WHERE id = 1 AND active_auction_player_id = p_player_id;

    RETURN jsonb_build_object(
      'player_id', p_player_id,
      'outcome', 'UNSOLD'
    );
  END IF;

  IF p_outcome <> 'SOLD' THEN
    RAISE EXCEPTION 'Invalid outcome: %. Expected SOLD or UNSOLD.', p_outcome;
  END IF;

  -- Lock winning active bid
  SELECT * INTO v_bid
  FROM public.auction_bids
  WHERE player_id = p_player_id AND status = 'ACTIVE'
  ORDER BY bid_amount DESC, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot mark SOLD without an active highest bid.';
  END IF;

  -- Lock winning team row
  SELECT * INTO v_team
  FROM public.teams
  WHERE id = v_bid.team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Winning team not found.';
  END IF;

  IF v_team.purse_remaining < v_bid.bid_amount THEN
    RAISE EXCEPTION 'Insufficient purse remaining for team % (% < %)',
      v_team.name, v_team.purse_remaining, v_bid.bid_amount;
  END IF;

  -- 1. Deduct team purse
  UPDATE public.teams
  SET purse_remaining = purse_remaining - v_bid.bid_amount,
      updated_at = NOW()
  WHERE id = v_team.id;

  -- 2. Mark winning bid WON
  UPDATE public.auction_bids
  SET status = 'WON'
  WHERE id = v_bid.id;

  -- 3. Assign player and record sold_price
  UPDATE public.players
  SET team_id = v_team.id,
      sold_price = v_bid.bid_amount,
      auction_price = v_bid.bid_amount,
      auction_status = 'SOLD',
      is_playing_xi = TRUE,
      updated_at = NOW()
  WHERE id = p_player_id;

  -- 4. Clear active auction slot
  UPDATE public.tournament_config
  SET active_auction_player_id = NULL,
      updated_at = NOW()
  WHERE id = 1 AND active_auction_player_id = p_player_id;

  RETURN jsonb_build_object(
    'player_id', p_player_id,
    'team_id', v_team.id,
    'sold_price', v_bid.bid_amount,
    'purse_remaining', v_team.purse_remaining - v_bid.bid_amount,
    'outcome', 'SOLD'
  );
END;
$$;

-- =============================================================================
-- 4. UPDATED_AT TRIGGERS
-- =============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_teams_updated_at ON public.teams;
CREATE TRIGGER trg_teams_updated_at BEFORE UPDATE ON public.teams
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_users_updated_at ON public.users;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_players_updated_at ON public.players;
CREATE TRIGGER trg_players_updated_at BEFORE UPDATE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_matches_updated_at ON public.matches;
CREATE TRIGGER trg_matches_updated_at BEFORE UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_config_updated_at ON public.tournament_config;
CREATE TRIGGER trg_config_updated_at BEFORE UPDATE ON public.tournament_config
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_player_match_stats_updated_at ON public.player_match_stats;
CREATE TRIGGER trg_player_match_stats_updated_at BEFORE UPDATE ON public.player_match_stats
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Keep matches overs (0.0 decimal notation) and team_a / team_b score columns synced
CREATE OR REPLACE FUNCTION public.sync_match_team_scores()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.innings1_overs := (NEW.innings1_balls / 6)::NUMERIC(4,1) + ((NEW.innings1_balls % 6)::NUMERIC / 10.0);
  NEW.innings2_overs := (NEW.innings2_balls / 6)::NUMERIC(4,1) + ((NEW.innings2_balls % 6)::NUMERIC / 10.0);

  IF NEW.innings1_team_id = NEW.team_a_id THEN
    NEW.team_a_runs := NEW.innings1_runs;
    NEW.team_a_wickets := NEW.innings1_wickets;
    NEW.team_a_overs := NEW.innings1_overs;
    NEW.team_b_runs := NEW.innings2_runs;
    NEW.team_b_wickets := NEW.innings2_wickets;
    NEW.team_b_overs := NEW.innings2_overs;
  ELSIF NEW.innings1_team_id = NEW.team_b_id THEN
    NEW.team_b_runs := NEW.innings1_runs;
    NEW.team_b_wickets := NEW.innings1_wickets;
    NEW.team_b_overs := NEW.innings1_overs;
    NEW.team_a_runs := NEW.innings2_runs;
    NEW.team_a_wickets := NEW.innings2_wickets;
    NEW.team_a_overs := NEW.innings2_overs;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_matches_sync_team_scores ON public.matches;
CREATE TRIGGER trg_matches_sync_team_scores
  BEFORE INSERT OR UPDATE ON public.matches
  FOR EACH ROW EXECUTE FUNCTION public.sync_match_team_scores();

-- =============================================================================
-- 4.1 PLAYER TOURNAMENT RECORDS AUTO-RECALCULATION TRIGGER
-- Any INSERT, UPDATE, or DELETE on player_match_stats automatically recalculates
-- and upserts cumulative career/tournament stats into player_tournament_records
-- and keeps summary columns on public.players in sync.
-- =============================================================================
CREATE OR REPLACE FUNCTION public.recalculate_player_tournament_record(p_player_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_runs           INT := 0;
  v_balls_faced    INT := 0;
  v_fours          INT := 0;
  v_sixes          INT := 0;
  v_wickets        INT := 0;
  v_total_balls    INT := 0;
  v_overs_bowled   NUMERIC(5,1) := 0.0;
  v_runs_conceded  INT := 0;
  v_highest_score  INT := 0;
  v_matches_played INT := 0;
  v_best_bowling   VARCHAR(16) := '0/0';
  v_mvp_points     NUMERIC(8,2) := 0.00;
BEGIN
  IF p_player_id IS NULL THEN
    RETURN;
  END IF;

  -- Skip if the parent player has been deleted
  IF NOT EXISTS (SELECT 1 FROM public.players WHERE id = p_player_id) THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(SUM(runs), 0),
    COALESCE(SUM(balls_faced), 0),
    COALESCE(SUM(fours), 0),
    COALESCE(SUM(sixes), 0),
    COALESCE(SUM(wickets), 0),
    COALESCE(SUM(
      CASE
        WHEN overs_bowled_balls > 0 THEN overs_bowled_balls
        ELSE (FLOOR(overs_bowled)::INT * 6 + ROUND((overs_bowled - FLOOR(overs_bowled)) * 10)::INT)
      END
    ), 0),
    COALESCE(SUM(runs_conceded), 0),
    COALESCE(MAX(runs), 0),
    COUNT(*)::INT
  INTO
    v_runs,
    v_balls_faced,
    v_fours,
    v_sixes,
    v_wickets,
    v_total_balls,
    v_runs_conceded,
    v_highest_score,
    v_matches_played
  FROM public.player_match_stats
  WHERE player_id = p_player_id;

  v_overs_bowled := (v_total_balls / 6)::NUMERIC(5,1) + ((v_total_balls % 6)::NUMERIC / 10.0);

  SELECT COALESCE(
    (
      SELECT (wickets::TEXT || '/' || runs_conceded::TEXT)
      FROM public.player_match_stats
      WHERE player_id = p_player_id AND wickets > 0
      ORDER BY wickets DESC, runs_conceded ASC
      LIMIT 1
    ),
    '0/0'
  ) INTO v_best_bowling;

  v_mvp_points := ROUND((v_runs + v_fours + (v_sixes * 2) + (v_wickets * 15))::NUMERIC, 2);

  INSERT INTO public.player_tournament_records (
    player_id,
    runs,
    balls_faced,
    fours,
    sixes,
    wickets,
    overs_bowled,
    overs_bowled_balls,
    runs_conceded,
    highest_score,
    best_bowling,
    matches_played,
    mvp_points,
    updated_at
  )
  VALUES (
    p_player_id,
    v_runs,
    v_balls_faced,
    v_fours,
    v_sixes,
    v_wickets,
    v_overs_bowled,
    v_total_balls,
    v_runs_conceded,
    v_highest_score,
    v_best_bowling,
    v_matches_played,
    v_mvp_points,
    NOW()
  )
  ON CONFLICT (player_id) DO UPDATE SET
    runs               = EXCLUDED.runs,
    balls_faced        = EXCLUDED.balls_faced,
    fours              = EXCLUDED.fours,
    sixes              = EXCLUDED.sixes,
    wickets            = EXCLUDED.wickets,
    overs_bowled       = EXCLUDED.overs_bowled,
    overs_bowled_balls = EXCLUDED.overs_bowled_balls,
    runs_conceded      = EXCLUDED.runs_conceded,
    highest_score      = EXCLUDED.highest_score,
    best_bowling       = EXCLUDED.best_bowling,
    matches_played     = EXCLUDED.matches_played,
    mvp_points         = EXCLUDED.mvp_points,
    updated_at         = NOW();

  -- Keep denormalized summary fields on public.players aligned
  UPDATE public.players
  SET
    matches_played     = v_matches_played,
    runs_scored        = v_runs,
    balls_faced        = v_balls_faced,
    fours              = v_fours,
    sixes              = v_sixes,
    highest_score      = v_highest_score,
    wickets_taken      = v_wickets,
    overs_bowled_balls = v_total_balls,
    runs_conceded      = v_runs_conceded,
    best_bowling       = v_best_bowling,
    mvp_points         = v_mvp_points,
    updated_at         = NOW()
  WHERE id = p_player_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sync_player_tournament_records()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_player_tournament_record(OLD.player_id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.player_id IS DISTINCT FROM NEW.player_id THEN
    PERFORM public.recalculate_player_tournament_record(OLD.player_id);
  END IF;

  PERFORM public.recalculate_player_tournament_record(NEW.player_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_player_match_stats_sync ON public.player_match_stats;
CREATE TRIGGER trg_player_match_stats_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.player_match_stats
  FOR EACH ROW EXECUTE FUNCTION public.trg_sync_player_tournament_records();

-- =============================================================================
-- 5. ZERO-TRUST ROW LEVEL SECURITY (RLS) & LEAST-PRIVILEGE DATABASE LOCKDOWN
-- All application reads & writes flow exclusively through the cloaked Next.js
-- backend using service_role. Direct PostgREST / anon / authenticated access to
-- every base table is strictly denied (USING FALSE WITH CHECK FALSE) so PII
-- (emails, phones, DOBs, hashes, TOTP secrets, controller IDs) can never be
-- enumerated even if an anon key were exposed.
-- =============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits FORCE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams FORCE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches FORCE ROW LEVEL SECURITY;
ALTER TABLE public.player_match_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_match_stats FORCE ROW LEVEL SECURITY;
ALTER TABLE public.player_tournament_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_tournament_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ball_by_ball_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ball_by_ball_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.auction_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auction_bids FORCE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages FORCE ROW LEVEL SECURITY;

-- Drop any legacy permissive public read policies
DROP POLICY IF EXISTS "Public read teams" ON public.teams;
DROP POLICY IF EXISTS "Public read players" ON public.players;
DROP POLICY IF EXISTS "Public read tournament_config" ON public.tournament_config;
DROP POLICY IF EXISTS "Public read matches" ON public.matches;
DROP POLICY IF EXISTS "Public read player_match_stats" ON public.player_match_stats;
DROP POLICY IF EXISTS "Public read player_tournament_records" ON public.player_tournament_records;
DROP POLICY IF EXISTS "Public read balls" ON public.ball_by_ball_events;
DROP POLICY IF EXISTS "Public read auction_bids" ON public.auction_bids;

-- Strict default-deny policies for anon and authenticated roles on all base tables
DROP POLICY IF EXISTS "Deny all anon users" ON public.users;
CREATE POLICY "Deny all anon users" ON public.users FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon rate_limits" ON public.rate_limits;
CREATE POLICY "Deny all anon rate_limits" ON public.rate_limits FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon teams" ON public.teams;
CREATE POLICY "Deny all anon teams" ON public.teams FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon players" ON public.players;
CREATE POLICY "Deny all anon players" ON public.players FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon tournament_config" ON public.tournament_config;
CREATE POLICY "Deny all anon tournament_config" ON public.tournament_config FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon matches" ON public.matches;
CREATE POLICY "Deny all anon matches" ON public.matches FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon player_match_stats" ON public.player_match_stats;
CREATE POLICY "Deny all anon player_match_stats" ON public.player_match_stats FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon player_tournament_records" ON public.player_tournament_records;
CREATE POLICY "Deny all anon player_tournament_records" ON public.player_tournament_records FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon balls" ON public.ball_by_ball_events;
CREATE POLICY "Deny all anon balls" ON public.ball_by_ball_events FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon auction_bids" ON public.auction_bids;
CREATE POLICY "Deny all anon auction_bids" ON public.auction_bids FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon contact_messages" ON public.contact_messages;
CREATE POLICY "Deny all anon contact_messages" ON public.contact_messages FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

-- Safe PII-scrubbed views (invoker security; no emails, phones, DOBs, hashes, or controller IDs)
CREATE OR REPLACE VIEW public.public_teams_safe
WITH (security_invoker = true) AS
SELECT
  id, name, short_code, logo_url, primary_color, secondary_color, motto,
  principal_name, max_squad_size, purse_limit, purse_remaining,
  matches_played, matches_won, matches_lost, matches_tied, points,
  net_run_rate, runs_scored, overs_faced_balls, runs_conceded,
  overs_bowled_balls, recent_form, created_at, updated_at
FROM public.teams;

CREATE OR REPLACE VIEW public.public_players_safe
WITH (security_invoker = true) AS
SELECT
  id, name, photo_url, age, team_id, role, jersey_number, nationality,
  batting_style, bowling_style, stats_summary, registration_status,
  base_price, sold_price, auction_price, bid_count, auction_status,
  is_captain, is_playing_xi, matches_played, runs_scored, balls_faced,
  fours, sixes, highest_score, wickets_taken, overs_bowled_balls,
  runs_conceded, best_bowling, catches, mvp_points, created_at, updated_at
FROM public.players
WHERE registration_status = 'APPROVED';

CREATE OR REPLACE VIEW public.public_matches_safe
WITH (security_invoker = true) AS
SELECT
  id, match_number, title, venue, scheduled_at, status, overs_limit,
  team_a_id, team_b_id, team_a_runs, team_a_wickets, team_a_overs,
  team_b_runs, team_b_wickets, team_b_overs, toss_winner_team_id,
  toss_decision, current_innings, batting_team_id, bowling_team_id,
  innings1_team_id, innings1_runs, innings1_wickets, innings1_balls, innings1_overs,
  innings2_team_id, innings2_runs, innings2_wickets, innings2_balls, innings2_overs,
  target_runs, striker_player_id, non_striker_player_id, current_bowler_id,
  winner_team_id, result_summary, player_of_match_id, created_at, updated_at
FROM public.matches;

-- =============================================================================
-- 6. SUPABASE REALTIME PUBLICATION
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'matches') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.matches;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'ball_by_ball_events') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ball_by_ball_events;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'auction_bids') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.auction_bids;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'teams') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.teams;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'players') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.players;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'tournament_config') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.tournament_config;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'player_match_stats') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.player_match_stats;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'player_tournament_records') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.player_tournament_records;
  END IF;
END $$;

-- =============================================================================
-- 7. SUPABASE STORAGE: PLAYER PHOTOS BUCKET & ACCESS POLICIES
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'player-photos',
  'player-photos',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read player photos" ON storage.objects;
CREATE POLICY "Public read player photos"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'player-photos');

DROP POLICY IF EXISTS "Service role manage player photos" ON storage.objects;
CREATE POLICY "Service role manage player photos"
  ON storage.objects FOR ALL
  TO service_role
  USING (bucket_id = 'player-photos')
  WITH CHECK (bucket_id = 'player-photos');

-- Team Logos Bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'team-logos',
  'team-logos',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read team logos" ON storage.objects;
CREATE POLICY "Public read team logos"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'team-logos');

DROP POLICY IF EXISTS "Service role manage team logos" ON storage.objects;
CREATE POLICY "Service role manage team logos"
  ON storage.objects FOR ALL
  TO service_role
  USING (bucket_id = 'team-logos')
  WITH CHECK (bucket_id = 'team-logos');

-- =============================================================================
-- 8. WHATSAPP COMMUNITY ALERTS (MANUAL QUEUE & ONE-CLICK SHARE)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.whatsapp_alert_config (
  id                              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled                         BOOLEAN NOT NULL DEFAULT TRUE,
  community_name                  TEXT NOT NULL DEFAULT 'Cricscore Community',
  public_live_url                 TEXT NOT NULL DEFAULT '',
  notify_next_match               BOOLEAN NOT NULL DEFAULT TRUE,
  notify_toss_result              BOOLEAN NOT NULL DEFAULT TRUE,
  notify_match_completed          BOOLEAN NOT NULL DEFAULT TRUE,
  include_next_match_after_result BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.whatsapp_alert_logs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type     TEXT NOT NULL CHECK (event_type IN ('NEXT_MATCH', 'TOSS_RESULT', 'MATCH_COMPLETED', 'BREAK', 'TEA_BREAK', 'LUNCH_BREAK', 'TEST')),
  match_id       UUID REFERENCES public.matches(id) ON DELETE SET NULL,
  headline       TEXT NOT NULL,
  message_text   TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'QUEUED_MANUAL' CHECK (status IN ('QUEUED_MANUAL')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_logs_created ON public.whatsapp_alert_logs (created_at DESC);

ALTER TABLE public.whatsapp_alert_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_alert_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_alert_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_alert_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny all anon whatsapp_alert_config" ON public.whatsapp_alert_config;
CREATE POLICY "Deny all anon whatsapp_alert_config"
  ON public.whatsapp_alert_config FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

DROP POLICY IF EXISTS "Deny all anon whatsapp_alert_logs" ON public.whatsapp_alert_logs;
CREATE POLICY "Deny all anon whatsapp_alert_logs"
  ON public.whatsapp_alert_logs FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

-- =============================================================================
-- 9. IMMUTABLE SECURITY AUDIT LOGS & HARDENED PRIVILEGE REVOCATION
-- Append-only audit table protected against UPDATE/DELETE tampering.
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type     VARCHAR(64) NOT NULL,
  actor_user_id  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_role     VARCHAR(24),
  target_type    VARCHAR(48),
  target_id      VARCHAR(80),
  client_ip      VARCHAR(64),
  metadata       JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.security_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON public.security_audit_logs (event_type);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'security_audit_logs is append-only; UPDATE and DELETE are prohibited.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.security_audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.security_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny all anon security_audit_logs" ON public.security_audit_logs;
CREATE POLICY "Deny all anon security_audit_logs"
  ON public.security_audit_logs FOR ALL TO anon, authenticated USING (FALSE) WITH CHECK (FALSE);

-- Revoke all direct schema object privileges from PUBLIC, anon, and authenticated;
-- allow execution & table access exclusively to backend service_role.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON FUNCTION public.finalize_auction_sale(UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.recalculate_player_tournament_record(UUID) TO service_role;

-- =============================================================================
-- 15. ANONYMIZED ACCOUNT DELETION LOGS (ADMIN READ-ONLY, ZERO PII)
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.account_deletion_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reason text NOT NULL CHECK (
    reason IN (
      'privacy_concerns',
      'not_using_platform',
      'missing_features',
      'switching_accounts',
      'other'
    )
  ),
  notes text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'USER',
  deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_logs_deleted_at
  ON public.account_deletion_logs (deleted_at DESC);

ALTER TABLE public.account_deletion_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_logs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_deletion_logs TO authenticated;

DROP POLICY IF EXISTS "account_deletion_logs_admin_read_only" ON public.account_deletion_logs;
CREATE POLICY "account_deletion_logs_admin_read_only"
  ON public.account_deletion_logs
  FOR SELECT
  TO authenticated
  USING (
    upper(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')) = 'ADMIN'
  );

-- =============================================================================
-- 16. HARD-LOCK BALL DELIVERIES ONCE MATCH IS DECIDED / WON
-- =============================================================================
CREATE OR REPLACE FUNCTION public.prevent_delivery_after_match_decided()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_match public.matches%ROWTYPE;
  v_target INT;
  v_max_balls INT;
BEGIN
  SELECT * INTO v_match
  FROM public.matches
  WHERE id = NEW.match_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Match % does not exist.', NEW.match_id
      USING ERRCODE = 'P0002';
  END IF;

  IF UPPER(v_match.status::TEXT) = 'COMPLETED' THEN
    RAISE EXCEPTION 'MATCH_DECIDED: Scoring is locked because match % is already completed.', NEW.match_id
      USING ERRCODE = 'P0001';
  END IF;

  IF COALESCE(v_match.is_super_over, FALSE) THEN
    RETURN NEW;
  END IF;

  IF v_match.winner_team_id IS NOT NULL THEN
    RAISE EXCEPTION 'MATCH_DECIDED: Scoring is locked because a winner has already been decided for match %.', NEW.match_id
      USING ERRCODE = 'P0001';
  END IF;

  IF v_match.current_innings = 2 THEN
    v_target := COALESCE(
      v_match.target_runs,
      CASE
        WHEN v_match.innings1_runs > 0 OR v_match.innings1_balls > 0
        THEN v_match.innings1_runs + 1
        ELSE NULL
      END
    );
    v_max_balls := GREATEST(1, COALESCE(v_match.overs_limit, 20)) * 6;

    IF v_target IS NOT NULL AND v_match.innings2_runs >= v_target THEN
      RAISE EXCEPTION 'MATCH_DECIDED: Target (%) already reached in 2nd innings for match %.', v_target, NEW.match_id
        USING ERRCODE = 'P0001';
    END IF;

    IF (v_match.innings2_wickets >= 10 OR v_match.innings2_balls >= v_max_balls)
       AND v_match.innings2_runs < v_match.innings1_runs THEN
      RAISE EXCEPTION 'MATCH_DECIDED: 2nd innings concluded with defending team ahead for match %.', NEW.match_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_deliveries_after_match_win ON public.ball_by_ball_events;
CREATE TRIGGER trg_lock_deliveries_after_match_win
  BEFORE INSERT ON public.ball_by_ball_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delivery_after_match_decided();
