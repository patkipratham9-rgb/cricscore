-- ============================================================================
-- Migration: Hard-lock ball-by-ball deliveries once a match is won / decided
-- Date: 2026-12-23
-- Table: public.ball_by_ball_events (deliveries) & public.matches
-- ============================================================================

-- 1. Track explicit Super Over state on matches so tie-breakers remain scorable
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS is_super_over BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. BEFORE INSERT trigger function blocking deliveries on decided matches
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

  -- Always block once match is marked COMPLETED
  IF UPPER(v_match.status::TEXT) = 'COMPLETED' THEN
    RAISE EXCEPTION 'MATCH_DECIDED: Scoring is locked because match % is already completed.', NEW.match_id
      USING ERRCODE = 'P0001';
  END IF;

  -- Allow scoring when Super Over is explicitly active
  IF COALESCE(v_match.is_super_over, FALSE) THEN
    RETURN NEW;
  END IF;

  -- Block if a winner is already recorded
  IF v_match.winner_team_id IS NOT NULL THEN
    RAISE EXCEPTION 'MATCH_DECIDED: Scoring is locked because a winner has already been decided for match %.', NEW.match_id
      USING ERRCODE = 'P0001';
  END IF;

  -- Block if 2nd-innings chase target is already achieved or chase is exhausted with defending team ahead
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
