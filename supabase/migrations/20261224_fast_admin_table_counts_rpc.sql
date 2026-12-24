-- Fast single-round-trip table counts RPC for Admin Database Inspector
-- Replaces 7 separate HTTP COUNT(*) requests with 1 PostgreSQL call.

CREATE OR REPLACE FUNCTION public.get_admin_table_counts()
RETURNS TABLE(table_name TEXT, row_count BIGINT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 'users'::TEXT, COUNT(*)::BIGINT FROM public.users
  UNION ALL
  SELECT 'teams'::TEXT, COUNT(*)::BIGINT FROM public.teams
  UNION ALL
  SELECT 'players'::TEXT, COUNT(*)::BIGINT FROM public.players
  UNION ALL
  SELECT 'matches'::TEXT, COUNT(*)::BIGINT FROM public.matches
  UNION ALL
  SELECT 'player_match_stats'::TEXT, COUNT(*)::BIGINT FROM public.player_match_stats
  UNION ALL
  SELECT 'player_tournament_records'::TEXT, COUNT(*)::BIGINT FROM public.player_tournament_records
  UNION ALL
  SELECT 'auction_bids'::TEXT, COUNT(*)::BIGINT FROM public.auction_bids;
$$;

REVOKE ALL ON FUNCTION public.get_admin_table_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_table_counts() TO service_role;
