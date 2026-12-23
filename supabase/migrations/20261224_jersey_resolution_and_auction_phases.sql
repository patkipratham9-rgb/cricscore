-- ============================================================================
-- Migration: Duplicate Jersey Resolution, Audit Trail, Login-Linked Registration,
--            and Two-Phase Auction Squad-Quota Enforcement
-- Date: 2026-12-24
-- ============================================================================

-- 1. Link player registrations to the authenticated user & track jersey conflicts
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS registered_by_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS jersey_conflict BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_players_registered_by_user
  ON public.players (registered_by_user_id);

-- 2. Audit log table for Team-Head / Admin duplicate jersey reassignments
CREATE TABLE IF NOT EXISTS public.jersey_number_changes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id    UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  player_id  UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  old_number INT,
  new_number INT NOT NULL CHECK (new_number >= 0 AND new_number <= 999),
  changed_by TEXT NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jersey_changes_team
  ON public.jersey_number_changes (team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_jersey_changes_player
  ON public.jersey_number_changes (player_id, created_at DESC);

ALTER TABLE public.jersey_number_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jersey_number_changes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.jersey_number_changes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.jersey_number_changes TO service_role;
GRANT SELECT ON public.jersey_number_changes TO authenticated;

DROP POLICY IF EXISTS "jersey_changes_admin_or_team_head_read" ON public.jersey_number_changes;
CREATE POLICY "jersey_changes_admin_or_team_head_read"
  ON public.jersey_number_changes
  FOR SELECT
  TO authenticated
  USING (
    UPPER(COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '')) = 'ADMIN'
    OR (
      UPPER(COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '')) IN ('TEAM', 'TEAM_HEAD', 'TEAM_PRINCIPAL')
      AND (auth.jwt() -> 'app_metadata' ->> 'team_id')::UUID = team_id
    )
  );

-- 3. Mark any pre-existing duplicate jersey rows so the partial unique index installs cleanly
WITH ranked_dups AS (
  SELECT
    id,
    ROW_NUMBER() OVER (PARTITION BY team_id, jersey_number ORDER BY created_at ASC, id ASC) AS rn
  FROM public.players
  WHERE team_id IS NOT NULL AND jersey_number IS NOT NULL
)
UPDATE public.players p
SET jersey_conflict = TRUE
FROM ranked_dups r
WHERE p.id = r.id AND r.rn > 1;

-- Partial unique index guaranteeing resolved squad jersey numbers can never collide
CREATE UNIQUE INDEX IF NOT EXISTS uq_players_team_jersey_unique
  ON public.players (team_id, jersey_number)
  WHERE team_id IS NOT NULL AND jersey_number IS NOT NULL AND jersey_conflict = FALSE;

-- Trigger enforcing squad-level jersey uniqueness on every jersey_number update
CREATE OR REPLACE FUNCTION public.enforce_unique_team_jersey_on_save()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.team_id IS NOT NULL AND NEW.jersey_number IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.players
      WHERE team_id = NEW.team_id
        AND jersey_number = NEW.jersey_number
        AND id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'JERSEY_ALREADY_TAKEN: Jersey #% is already assigned to another player on this team.', NEW.jersey_number
        USING ERRCODE = '23505';
    END IF;
    NEW.jersey_conflict := FALSE;
  ELSE
    NEW.jersey_conflict := FALSE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_unique_team_jersey_on_save ON public.players;
CREATE TRIGGER trg_enforce_unique_team_jersey_on_save
  BEFORE UPDATE OF jersey_number ON public.players
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_unique_team_jersey_on_save();

-- 4. Upgrade atomic finalize_auction_sale RPC to enforce Two-Phase Playing XI quotas & 11-player Wait Gate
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
  v_batters INT := 0;
  v_wks INT := 0;
  v_all_rounders INT := 0;
  v_bowlers INT := 0;
  v_total INT := 0;
  v_incomplete_teams INT := 0;
  v_max_squad INT := 15;
  v_has_jersey_collision BOOLEAN := FALSE;
BEGIN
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
        jersey_conflict = FALSE,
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

  SELECT * INTO v_bid
  FROM public.auction_bids
  WHERE player_id = p_player_id AND status = 'ACTIVE'
  ORDER BY bid_amount DESC, created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot mark SOLD without an active highest bid.';
  END IF;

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

  -- Compute current squad counts for the winning team
  SELECT
    COALESCE(SUM(CASE WHEN role IN ('BATTER', 'WICKET_KEEPER') THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN role = 'WICKET_KEEPER' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN role = 'ALL_ROUNDER' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN role = 'BOWLER' THEN 1 ELSE 0 END), 0),
    COUNT(*)::INT
  INTO v_batters, v_wks, v_all_rounders, v_bowlers, v_total
  FROM public.players
  WHERE team_id = v_team.id;

  v_max_squad := COALESCE(v_team.max_squad_size, 15);
  IF v_total >= v_max_squad THEN
    RAISE EXCEPTION 'AUCTION_QUOTA: % squad is full (%/%).', v_team.name, v_total, v_max_squad
      USING ERRCODE = 'P0001';
  END IF;

  -- Check if any team has fewer than 11 players (Phase 1 active)
  SELECT COUNT(*)::INT INTO v_incomplete_teams
  FROM public.teams t
  WHERE (
    SELECT COUNT(*)
    FROM public.players p
    WHERE p.team_id = t.id
  ) < 11;

  IF v_incomplete_teams > 0 THEN
    -- Phase 1 Wait Gate at 11 players
    IF v_total >= 11 THEN
      RAISE EXCEPTION 'PLAYING_XI_LOCKED: % has completed its 11-player Playing XI and must wait for other teams before Phase 2.', v_team.name
        USING ERRCODE = 'P0001';
    END IF;

    -- Phase 1 Role Quotas: 5 Batters (min 1 WK), 2 All-Rounders, 4 Bowlers
    IF v_player.role = 'BATTER' THEN
      IF v_batters >= 5 THEN
        RAISE EXCEPTION 'AUCTION_QUOTA: Phase 1 Batters quota is full (5/5) for %.', v_team.name
          USING ERRCODE = 'P0001';
      END IF;
      IF v_wks = 0 AND v_batters >= 4 THEN
        RAISE EXCEPTION 'AUCTION_QUOTA: Final batter slot is reserved for a Wicketkeeper-Batter for %.', v_team.name
          USING ERRCODE = 'P0001';
      END IF;
    ELSIF v_player.role = 'WICKET_KEEPER' THEN
      IF v_batters >= 5 THEN
        RAISE EXCEPTION 'AUCTION_QUOTA: Phase 1 Batters/WK quota is full (5/5) for %.', v_team.name
          USING ERRCODE = 'P0001';
      END IF;
    ELSIF v_player.role = 'ALL_ROUNDER' THEN
      IF v_all_rounders >= 2 THEN
        RAISE EXCEPTION 'AUCTION_QUOTA: Phase 1 All-Rounders quota is full (2/2) for %.', v_team.name
          USING ERRCODE = 'P0001';
      END IF;
    ELSIF v_player.role = 'BOWLER' THEN
      IF v_bowlers >= 4 THEN
        RAISE EXCEPTION 'AUCTION_QUOTA: Phase 1 Specialist Bowlers quota is full (4/4) for %.', v_team.name
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  -- Detect if incoming preferred jersey collides with an existing teammate
  IF v_player.jersey_number IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.players
      WHERE team_id = v_team.id
        AND jersey_number = v_player.jersey_number
        AND id <> v_player.id
    ) INTO v_has_jersey_collision;
  END IF;

  UPDATE public.teams
  SET purse_remaining = purse_remaining - v_bid.bid_amount,
      updated_at = NOW()
  WHERE id = v_team.id;

  UPDATE public.auction_bids
  SET status = 'WON'
  WHERE id = v_bid.id;

  UPDATE public.players
  SET team_id = v_team.id,
      sold_price = v_bid.bid_amount,
      auction_price = v_bid.bid_amount,
      auction_status = 'SOLD',
      is_playing_xi = (v_total < 11),
      jersey_conflict = v_has_jersey_collision,
      updated_at = NOW()
  WHERE id = p_player_id;

  UPDATE public.tournament_config
  SET active_auction_player_id = NULL,
      updated_at = NOW()
  WHERE id = 1 AND active_auction_player_id = p_player_id;

  RETURN jsonb_build_object(
    'player_id', p_player_id,
    'team_id', v_team.id,
    'sold_price', v_bid.bid_amount,
    'outcome', 'SOLD',
    'jersey_conflict', v_has_jersey_collision
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.finalize_auction_sale(UUID, TEXT) TO service_role;
