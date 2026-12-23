"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Lock, Save } from "lucide-react";
import {
  apiFetch,
  OP_ADMIN_SESSION,
  OP_AUTH_LOGOUT,
} from "@/lib/client-api";

export const ADMIN_DRAFT_STORAGE_KEY = "cricscore_admin_draft_v1";

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface AdminSessionGuardProps {
  sessionExp?: number;
  nextPath?: string;
  onSaveDraft?: () => void;
  onSaveChanges?: () => Promise<void> | void;
}

/**
 * Strict access-token-only Admin session countdown & lock guard:
 * - Tracks exact server-side access-token expiration without silent auto-refresh.
 * - Shows a live 00:60 warning banner/modal with one-click Save Draft / Save Changes
 *   and auto-persists non-sensitive form drafts to sessionStorage (never tokens).
 * - Locks the UI, clears cookies, and redirects to /login?next=...&reason=session_expired
 *   the moment the access token expires.
 */
export function AdminSessionGuard({
  sessionExp,
  nextPath = "/admin",
  onSaveDraft,
  onSaveChanges,
}: AdminSessionGuardProps) {
  const router = useRouter();
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(
    typeof sessionExp === "number" ? sessionExp * 1000 : null
  );
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(() => {
    if (typeof sessionExp !== "number") return null;
    return Math.max(0, Math.floor((sessionExp * 1000 - Date.now()) / 1000));
  });
  const [expired, setExpired] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSavedNotice, setDraftSavedNotice] = useState(false);

  const autoSavedRef = useRef(false);
  const expiringTriggeredRef = useRef(false);
  const onSaveDraftRef = useRef(onSaveDraft);
  onSaveDraftRef.current = onSaveDraft;

  const triggerForceExpiry = useCallback(async () => {
    if (expiringTriggeredRef.current) return;
    expiringTriggeredRef.current = true;
    setExpired(true);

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

  // Sync exact server-side expiry timestamp (strict non-refreshing probe)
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
      // ignore transient offline ticks; local countdown still enforces expiry
    }
  }, [triggerForceExpiry]);

  useEffect(() => {
    void syncServerExpiry();
    const syncTimer = window.setInterval(() => {
      void syncServerExpiry();
    }, 30_000);
    return () => window.clearInterval(syncTimer);
  }, [syncServerExpiry]);

  // 1-second precision countdown loop
  useEffect(() => {
    if (!expiresAtMs) return;

    const tick = () => {
      const alignedNow = Date.now() + clockOffsetMs;
      const secsLeft = Math.max(0, Math.ceil((expiresAtMs - alignedNow) / 1000));
      setRemainingSeconds(secsLeft);

      if (secsLeft <= 60 && secsLeft > 0 && !autoSavedRef.current) {
        autoSavedRef.current = true;
        try {
          onSaveDraftRef.current?.();
          setDraftSavedNotice(true);
        } catch {
          // ignore
        }
      }

      if (secsLeft <= 0) {
        void triggerForceExpiry();
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [expiresAtMs, clockOffsetMs, triggerForceExpiry]);

  async function handleSaveNow() {
    setSavingDraft(true);
    try {
      onSaveDraftRef.current?.();
      if (onSaveChanges) {
        await onSaveChanges();
      }
      setDraftSavedNotice(true);
    } finally {
      setSavingDraft(false);
    }
  }

  const showWarning =
    !expired && remainingSeconds !== null && remainingSeconds > 0 && remainingSeconds <= 60;

  return (
    <>
      {/* Compact Top-Right Lock + Session Timer */}
      {remainingSeconds !== null && !showWarning && !expired && (
        <div className="flex justify-end">
          <span
            title="Admin session time remaining"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#0F172A] shadow-[0_1px_6px_rgba(15,23,42,0.05)]"
          >
            <Lock className="h-3.5 w-3.5 text-[#1D4ED8]" />
            <span>{formatCountdown(remainingSeconds)}</span>
          </span>
        </div>
      )}

      {/* 60-Second Warning Banner / Modal */}
      {showWarning && (
        <div
          role="alertdialog"
          aria-live="assertive"
          aria-labelledby="admin-expiry-warning-title"
          className="sticky top-16 z-40 rounded-xl border-2 border-[#EA580C] bg-[#FFF7ED] p-4 shadow-[0_10px_30px_rgba(234,88,12,0.18)]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C] text-white">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="admin-expiry-warning-title"
                    className="font-display text-sm font-black uppercase tracking-wider text-[#9A3412]"
                  >
                    Admin Session Expiring Soon
                  </h2>
                  <span className="rounded-md bg-[#DC2626] px-2 py-0.5 font-mono text-sm font-black tabular-nums text-white">
                    {formatCountdown(remainingSeconds)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#7C2D12]">
                  Admin sessions do not auto-refresh. Save your work now. Unsaved
                  form drafts are backed up locally in this browser tab so you can
                  resume immediately after signing back in.
                </p>
                {draftSavedNotice && (
                  <p className="inline-flex items-center gap-1 text-[11px] font-bold text-[#059669]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Draft backed up in session storage (zero tokens stored).
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingDraft}
                onClick={() => void handleSaveNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#1E40AF] disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingDraft ? "Saving..." : "Save Draft / Save Changes"}</span>
              </button>
              <button
                type="button"
                onClick={() => void triggerForceExpiry()}
                className="rounded-lg border border-[#EA580C]/50 bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#9A3412] transition hover:bg-[#FFEDD5]"
              >
                Sign In Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full UI Lock Overlay on Expiry */}
      {expired && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-expired-lock-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/70 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-xl border border-[#DC2626]/40 bg-[#FFFFFF] p-6 text-center shadow-[0_20px_50px_rgba(15,23,42,0.25)]">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#DC2626]/10 text-[#DC2626]">
              <Lock className="h-6 w-6" />
            </span>
            <h2
              id="admin-expired-lock-title"
              className="mt-3 font-display text-lg font-black text-[#0F172A]"
            >
              Admin Session Expired
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">
              Your access token has expired and admin mutations are now locked.
              Any unsaved draft was preserved locally. Redirecting you to sign in
              again...
            </p>
          </div>
        </div>
      )}
    </>
  );
}
