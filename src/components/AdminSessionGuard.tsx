"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  apiFetch,
  OP_ADMIN_SESSION,
  OP_AUTH_LOGOUT,
} from "@/lib/client-api";

export const ADMIN_DRAFT_STORAGE_KEY = "cricscore_admin_draft_v1";

interface AdminSessionGuardProps {
  sessionExp?: number;
  nextPath?: string;
  onSaveDraft?: () => void;
  onSaveChanges?: () => Promise<void> | void;
}

/**
 * Silent strict access-token-only Admin session guard:
 * - Tracks exact server-side access-token expiration without silent auto-refresh.
 * - Renders ZERO visible countdown timers, clocks, or warning banners in the UI.
 * - Silently persists unsaved non-sensitive form drafts to sessionStorage before expiry.
 * - Automatically ends the session and redirects to /login?next=...&reason=session_expired
 *   the moment the admin access token expires.
 */
export function AdminSessionGuard({
  sessionExp,
  nextPath = "/admin",
  onSaveDraft,
}: AdminSessionGuardProps) {
  const router = useRouter();
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(
    typeof sessionExp === "number" ? sessionExp * 1000 : null
  );
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const autoSavedRef = useRef(false);
  const expiringTriggeredRef = useRef(false);
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;

  const triggerForceExpiry = useCallback(async () => {
    if (expiringTriggeredRef.current) return;
    expiringTriggeredRef.current = true;

    try {
      onSaveDraftRef.current?.();
    } catch {
      // ignore draft persistence errors
    }

    try {
      await apiFetch(OP_AUTH_LOGOUT, { method: "POST" });
    } catch {
      // ignore network error; proceed to login redirect
    }

    const target = `/login?next=${encodeURIComponent(nextPath)}&reason=session_expired`;
    router.replace(target);
    router.refresh();
  }, [nextPath, router]);

  // Silent server-side expiry sync (strict non-refreshing probe)
  const syncServerExpiry = useCallback(async () => {
    if (expiringTriggeredRef.current) return;
    try {
      const res = await apiFetch(OP_ADMIN_SESSION, {
        method: "GET",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        void triggerForceExpiry();
        return;
      }
      if (res.ok) {
        const out = (await res.json()) as {
          expiresAtMs?: number;
          serverNowMs?: number;
        };
        if (typeof out.expiresAtMs === "number") {
          setExpiresAtMs(out.expiresAtMs);
          if (typeof out.serverNowMs === "number") {
            setClockOffsetMs(out.serverNowMs - Date.now());
          }
        }
      }
    } catch {
      // ignore transient offline ticks
    }
  }, [triggerForceExpiry]);

  useEffect(() => {
    void syncServerExpiry();
    const syncTimer = window.setInterval(() => {
      void syncServerExpiry();
    }, 30_000);
    return () => window.clearInterval(syncTimer);
  }, [syncServerExpiry]);

  // Silent background check for auto-draft preservation and hard expiry redirect
  useEffect(() => {
    if (!expiresAtMs) return;

    const checkExpiry = () => {
      const alignedNow = Date.now() + clockOffsetMs;
      const msLeft = expiresAtMs - alignedNow;

      if (msLeft <= 60_000 && msLeft > 0 && !autoSavedRef.current) {
        autoSavedRef.current = true;
        try {
          onSaveDraftRef.current?.();
        } catch {
          // ignore
        }
      }

      if (msLeft <= 0) {
        void triggerForceExpiry();
      }
    };

    checkExpiry();
    const interval = window.setInterval(checkExpiry, 5000);
    return () => window.clearInterval(interval);
  }, [expiresAtMs, clockOffsetMs, triggerForceExpiry]);

  return null;
}
