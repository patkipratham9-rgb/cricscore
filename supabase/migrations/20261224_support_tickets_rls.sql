-- ============================================================================
-- Migration: Support Tickets with Strict Ownership RLS & IST Tracking
-- Date: 2026-12-24
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   VARCHAR(32) NOT NULL UNIQUE,
  user_id     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  name        VARCHAR(120) NOT NULL DEFAULT '',
  email       VARCHAR(160) NOT NULL DEFAULT '',
  category    VARCHAR(64) NOT NULL DEFAULT 'GENERAL',
  subject     VARCHAR(180) NOT NULL,
  message     TEXT NOT NULL,
  status      VARCHAR(32) NOT NULL DEFAULT 'OPEN'
                CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  admin_reply TEXT NOT NULL DEFAULT '',
  client_ip   VARCHAR(64),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id
  ON public.support_tickets (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_ticket_id
  ON public.support_tickets (ticket_id);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
  ON public.support_tickets (status, created_at DESC);

-- Backfill any existing contact_messages into support_tickets (idempotent)
INSERT INTO public.support_tickets (
  id, ticket_id, user_id, name, email, category, subject, message, status, admin_reply, client_ip, created_at, updated_at
)
SELECT
  cm.id,
  cm.ticket_code,
  cm.user_id,
  cm.name,
  cm.email,
  cm.category,
  cm.subject,
  cm.message,
  CASE
    WHEN cm.status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED') THEN cm.status
    ELSE 'OPEN'
  END,
  COALESCE(cm.admin_reply, ''),
  cm.client_ip,
  cm.created_at,
  COALESCE(cm.updated_at, cm.created_at)
FROM public.contact_messages cm
ON CONFLICT (ticket_id) DO NOTHING;

-- Strict RLS: users can only read/create their own tickets; admins can view/update all
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.support_tickets FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.support_tickets TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.support_tickets TO authenticated;

DROP POLICY IF EXISTS "support_tickets_own_select" ON public.support_tickets;
CREATE POLICY "support_tickets_own_select"
  ON public.support_tickets
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'admin'
  );

DROP POLICY IF EXISTS "support_tickets_own_insert" ON public.support_tickets;
CREATE POLICY "support_tickets_own_insert"
  ON public.support_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "support_tickets_admin_update" ON public.support_tickets;
CREATE POLICY "support_tickets_admin_update"
  ON public.support_tickets
  FOR UPDATE
  TO authenticated
  USING (LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'admin')
  WITH CHECK (LOWER(COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '')) = 'admin');
