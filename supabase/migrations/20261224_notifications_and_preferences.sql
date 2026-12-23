-- ============================================================================
-- Migration: Match Schedule, Exciting-Moment & Auction Notification System
-- Date: 2026-12-24
-- Features:
--   - Per-user notification preferences (schedule, moments, auction, team follows, Reference ID alerts)
--   - Per-user notifications inbox with read/unread tracking & retraction for undone deliveries
--   - Strict (user_id, idempotency_key) uniqueness for deduplication
--   - Strict RLS with (SELECT auth.uid()) initPlan caching
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id                 UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  schedule_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
  moments_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  auction_enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  followed_team_ids       UUID[] NOT NULL DEFAULT '{}',
  player_reference_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category        TEXT NOT NULL CHECK (category IN ('SCHEDULE', 'MOMENT', 'AUCTION')),
  event_type      TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  href            TEXT NOT NULL DEFAULT '/dashboard',
  match_id        UUID REFERENCES public.matches(id) ON DELETE CASCADE,
  team_ids        UUID[] NOT NULL DEFAULT '{}',
  player_id       UUID REFERENCES public.players(id) ON DELETE SET NULL,
  reference_id    TEXT,
  idempotency_key TEXT NOT NULL,
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  read_at         TIMESTAMPTZ,
  retracted       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_notifications_dedup UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_inbox
  ON public.user_notifications (user_id, retracted, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_unread
  ON public.user_notifications (user_id, is_read)
  WHERE retracted = FALSE;

CREATE INDEX IF NOT EXISTS idx_user_notifications_match_key
  ON public.user_notifications (match_id, idempotency_key);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_preferences FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.notification_preferences TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.notification_preferences TO authenticated;

DROP POLICY IF EXISTS "notification_preferences_own_select" ON public.notification_preferences;
CREATE POLICY "notification_preferences_own_select"
  ON public.notification_preferences
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "notification_preferences_own_insert" ON public.notification_preferences;
CREATE POLICY "notification_preferences_own_insert"
  ON public.notification_preferences
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "notification_preferences_own_update" ON public.notification_preferences;
CREATE POLICY "notification_preferences_own_update"
  ON public.notification_preferences
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_notifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_notifications TO service_role;
GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;

DROP POLICY IF EXISTS "user_notifications_own_select" ON public.user_notifications;
CREATE POLICY "user_notifications_own_select"
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id AND retracted = FALSE);

DROP POLICY IF EXISTS "user_notifications_own_update" ON public.user_notifications;
CREATE POLICY "user_notifications_own_update"
  ON public.user_notifications
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
