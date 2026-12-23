-- ============================================================================
-- Migration: B-Tree Foreign-Key / RLS Predicate Indexes & RLS initPlan Caching
-- Date: 2026-12-24
-- ============================================================================

-- 1. Missing B-tree indexes on foreign-key & RLS predicate columns
--    (team_id, player_id, user_id, match_id, actor/creases/bidder lookups)
CREATE INDEX IF NOT EXISTS idx_users_team_id
  ON public.users (team_id);

CREATE INDEX IF NOT EXISTS idx_matches_team_a_id
  ON public.matches (team_a_id);

CREATE INDEX IF NOT EXISTS idx_matches_team_b_id
  ON public.matches (team_b_id);

CREATE INDEX IF NOT EXISTS idx_matches_winner_team_id
  ON public.matches (winner_team_id);

CREATE INDEX IF NOT EXISTS idx_matches_player_of_match_id
  ON public.matches (player_of_match_id);

CREATE INDEX IF NOT EXISTS idx_ball_events_match_seq
  ON public.ball_by_ball_events (match_id, sequence_number ASC);

CREATE INDEX IF NOT EXISTS idx_ball_events_batting_team_id
  ON public.ball_by_ball_events (batting_team_id);

CREATE INDEX IF NOT EXISTS idx_ball_events_bowling_team_id
  ON public.ball_by_ball_events (bowling_team_id);

CREATE INDEX IF NOT EXISTS idx_ball_events_striker_id
  ON public.ball_by_ball_events (striker_id);

CREATE INDEX IF NOT EXISTS idx_ball_events_bowler_id
  ON public.ball_by_ball_events (bowler_id);

CREATE INDEX IF NOT EXISTS idx_ball_events_created_by_user_id
  ON public.ball_by_ball_events (created_by_user_id);

CREATE INDEX IF NOT EXISTS idx_auction_bids_player_status_amount
  ON public.auction_bids (player_id, status, bid_amount DESC);

CREATE INDEX IF NOT EXISTS idx_auction_bids_team_id
  ON public.auction_bids (team_id);

CREATE INDEX IF NOT EXISTS idx_auction_bids_placed_by_user_id
  ON public.auction_bids (placed_by_user_id);

CREATE INDEX IF NOT EXISTS idx_player_match_stats_team_id
  ON public.player_match_stats (team_id);

-- 2. Wrap auth.uid() and auth.jwt() inside (SELECT ...) initPlans in RLS policies
--    so PostgreSQL evaluates JWT claims once per query instead of once per row.
DROP POLICY IF EXISTS "account_deletion_logs_admin_read_only" ON public.account_deletion_logs;
CREATE POLICY "account_deletion_logs_admin_read_only"
  ON public.account_deletion_logs
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND UPPER(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '')) = 'ADMIN'
  );

DROP POLICY IF EXISTS "jersey_changes_admin_or_team_head_read" ON public.jersey_number_changes;
CREATE POLICY "jersey_changes_admin_or_team_head_read"
  ON public.jersey_number_changes
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) IS NOT NULL
    AND (
      UPPER(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '')) = 'ADMIN'
      OR (
        UPPER(COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '')) IN ('TEAM', 'TEAM_HEAD', 'TEAM_PRINCIPAL')
        AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'team_id')::UUID = team_id
      )
    )
  );
