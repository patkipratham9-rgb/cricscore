-- ============================================================================
-- Migration: Injured Player Substitutions & Match Stumps / Suspended State
-- Date: 2026-12-24
-- ============================================================================

-- 1. Extend match_status enum with SUSPENDED (Stumps / Continue Tomorrow)
ALTER TYPE public.match_status ADD VALUE IF NOT EXISTS 'SUSPENDED';

-- 2. Add resume_at timestamp on matches
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS resume_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_matches_status_resume
  ON public.matches (status, resume_at);

-- 3. Match substitutions table (preserves injured player stats, tracks active sub)
CREATE TABLE IF NOT EXISTS public.match_substitutions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id      UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  team_id       UUID NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  out_player_id UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  in_player_id  UUID NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  reason        TEXT NOT NULL DEFAULT 'Injury',
  over_ball     TEXT NOT NULL DEFAULT '0.0',
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_distinct_sub_players CHECK (out_player_id <> in_player_id)
);

CREATE INDEX IF NOT EXISTS idx_match_substitutions_match_id
  ON public.match_substitutions (match_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_substitutions_team_id
  ON public.match_substitutions (team_id);

CREATE INDEX IF NOT EXISTS idx_match_substitutions_players
  ON public.match_substitutions (out_player_id, in_player_id);

-- 4. Strict RLS: public read of non-PII match state, controller/admin mutations only
ALTER TABLE public.match_substitutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_substitutions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.match_substitutions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.match_substitutions TO service_role;
GRANT SELECT ON public.match_substitutions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.match_substitutions TO authenticated;

DROP POLICY IF EXISTS "match_substitutions_public_select" ON public.match_substitutions;
CREATE POLICY "match_substitutions_public_select"
  ON public.match_substitutions
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "match_substitutions_controller_admin_insert" ON public.match_substitutions;
CREATE POLICY "match_substitutions_controller_admin_insert"
  ON public.match_substitutions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) IN ('controller', 'admin')
  );

DROP POLICY IF EXISTS "match_substitutions_controller_admin_update" ON public.match_substitutions;
CREATE POLICY "match_substitutions_controller_admin_update"
  ON public.match_substitutions
  FOR UPDATE
  TO authenticated
  USING (
    LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) IN ('controller', 'admin')
  )
  WITH CHECK (
    LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) IN ('controller', 'admin')
  );

DROP POLICY IF EXISTS "match_substitutions_controller_admin_delete" ON public.match_substitutions;
CREATE POLICY "match_substitutions_controller_admin_delete"
  ON public.match_substitutions
  FOR DELETE
  TO authenticated
  USING (
    LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) IN ('controller', 'admin')
  );
