-- =============================================================================
-- Migration: Account Deletion Audit Logs & Under-18 / Terms Compliance Columns
-- Date: 2026-12-23
-- =============================================================================

-- 1. Anonymized self-service account deletion log (ZERO PII stored)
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

-- Revoke all direct public / anon / authenticated write privileges
REVOKE ALL ON public.account_deletion_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.account_deletion_logs TO authenticated;

-- Allow ONLY verified ADMIN users (via server-controlled app_metadata.role) to read logs
DROP POLICY IF EXISTS "account_deletion_logs_admin_read_only" ON public.account_deletion_logs;
CREATE POLICY "account_deletion_logs_admin_read_only"
  ON public.account_deletion_logs
  FOR SELECT
  TO authenticated
  USING (
    upper(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')) = 'ADMIN'
  );

-- 2. Terms & Under-18 parent/guardian consent audit fields (idempotent)
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS guardian_consent_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guardian_email text;

ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS guardian_consent_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guardian_email text;
