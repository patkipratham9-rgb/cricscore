-- ============================================================================
-- Migration: Enforce One Active Auction Registration Per Authenticated User
-- Date: 2026-12-24
-- ============================================================================

-- 1. Remove duplicate pending registrations for the same user (keep earliest).
WITH ranked AS (
  SELECT
    id,
    registration_status,
    ROW_NUMBER() OVER (
      PARTITION BY registered_by_user_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.players
  WHERE registered_by_user_id IS NOT NULL
    AND COALESCE(registration_status, 'APPROVED') <> 'REJECTED'
)
DELETE FROM public.players
WHERE id IN (
  SELECT id
  FROM ranked
  WHERE rn > 1 AND COALESCE(registration_status, 'PENDING') = 'PENDING'
);

-- If any non-pending duplicate remains, preserve the player row while unlinking extra owner reference.
WITH ranked_non_pending AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY registered_by_user_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.players
  WHERE registered_by_user_id IS NOT NULL
    AND COALESCE(registration_status, 'APPROVED') <> 'REJECTED'
)
UPDATE public.players
SET registered_by_user_id = NULL
WHERE id IN (SELECT id FROM ranked_non_pending WHERE rn > 1);

-- 2. Partial unique index enforcing a single active registration per user.
CREATE UNIQUE INDEX IF NOT EXISTS uq_players_one_active_registration_per_user
  ON public.players (registered_by_user_id)
  WHERE registered_by_user_id IS NOT NULL
    AND COALESCE(registration_status, 'APPROVED') <> 'REJECTED';
