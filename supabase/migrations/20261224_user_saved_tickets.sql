-- ============================================================================
-- Migration: Save Contact & Tracked Ticket IDs to User Account & Privacy Panel
-- Date: 2026-12-24
-- ============================================================================

ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contact_messages_user_id
  ON public.contact_messages (user_id);

CREATE TABLE IF NOT EXISTS public.user_saved_tickets (
  user_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ticket_code VARCHAR(32) NOT NULL,
  saved_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, ticket_code)
);

CREATE INDEX IF NOT EXISTS idx_user_saved_tickets_user
  ON public.user_saved_tickets (user_id, saved_at DESC);

ALTER TABLE public.user_saved_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_tickets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_saved_tickets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_saved_tickets TO service_role;
GRANT SELECT, INSERT, DELETE ON public.user_saved_tickets TO authenticated;

DROP POLICY IF EXISTS "user_saved_tickets_own_select" ON public.user_saved_tickets;
CREATE POLICY "user_saved_tickets_own_select"
  ON public.user_saved_tickets
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_saved_tickets_own_insert" ON public.user_saved_tickets;
CREATE POLICY "user_saved_tickets_own_insert"
  ON public.user_saved_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_saved_tickets_own_delete" ON public.user_saved_tickets;
CREATE POLICY "user_saved_tickets_own_delete"
  ON public.user_saved_tickets
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
