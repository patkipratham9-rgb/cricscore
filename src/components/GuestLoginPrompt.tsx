"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, ShieldCheck, UserPlus, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { apiFetch, OP_AUTH_ME } from "@/lib/client-api";
import {
  GUEST_PROMPT_DELAY_MS,
  GUEST_STORAGE_KEY,
  hasGuestPromptElapsed,
  isGuestPromptExcludedPath,
  parseGuestFirstSeenMs,
} from "@/lib/guest-session";

/**
 * Silent 10-minute guest login prompt:
 * - Tracks guest arrival silently via server HttpOnly `guest_first_seen` cookie
 *   with sessionStorage fallback (NEVER renders any timer, clock, or remaining-time UI).
 * - Clears guest timestamp immediately once authenticated.
 * - Excludes auth routes (/login, /signup, /auth/**) and legal pages (/terms, /privacy).
 */
export function GuestLoginPrompt() {
  const pathname = usePathname() || "/";
  const reducedMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const dismissedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const isExcluded = isGuestPromptExcludedPath(pathname);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isExcluded) {
      setOpen(false);
      return;
    }

    let cancelled = false;

    async function evaluateGuestStatus() {
      try {
        const res = await apiFetch(OP_AUTH_ME, {
          method: "GET",
          cache: "no-store",
        });
        if (cancelled) return;
        if (!res.ok) return;

        const data = (await res.json()) as {
          authenticated?: boolean;
          guestFirstSeenMs?: number | null;
        };

        if (cancelled) return;

        if (data.authenticated) {
          try {
            window.sessionStorage.removeItem(GUEST_STORAGE_KEY);
          } catch {
            // ignore storage errors
          }
          setOpen(false);
          return;
        }

        // Unauthenticated visitor: anchor to earliest known arrival timestamp
        let firstSeenMs: number | null =
          typeof data.guestFirstSeenMs === "number" && data.guestFirstSeenMs > 0
            ? data.guestFirstSeenMs
            : null;

        try {
          const stored = parseGuestFirstSeenMs(
            window.sessionStorage.getItem(GUEST_STORAGE_KEY)
          );
          if (stored !== null && (firstSeenMs === null || stored < firstSeenMs)) {
            firstSeenMs = stored;
          }
          if (firstSeenMs === null) {
            firstSeenMs = Date.now();
          }
          window.sessionStorage.setItem(GUEST_STORAGE_KEY, String(firstSeenMs));
        } catch {
          if (firstSeenMs === null) {
            firstSeenMs = Date.now();
          }
        }

        if (dismissedRef.current) return;

        const now = Date.now();
        if (hasGuestPromptElapsed(firstSeenMs, now, GUEST_PROMPT_DELAY_MS)) {
          setOpen(true);
          return;
        }

        const remainingMs = Math.max(1000, firstSeenMs + GUEST_PROMPT_DELAY_MS - now);
        timerRef.current = window.setTimeout(() => {
          if (!cancelled && !dismissedRef.current && !isGuestPromptExcludedPath(window.location.pathname)) {
            setOpen(true);
          }
        }, remainingMs);
      } catch {
        // Silent failure — never disrupt browsing
      }
    }

    void evaluateGuestStatus();

    return () => {
      cancelled = true;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [pathname, isExcluded]);

  function handleDismiss() {
    dismissedRef.current = true;
    setOpen(false);
  }

  const nextParam = encodeURIComponent(pathname || "/dashboard");

  return (
    <AnimatePresence>
      {open && !isExcluded && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-login-prompt-title"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="broadcast-card relative w-full max-w-md p-6"
          >
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close sign in prompt"
              className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#64748B] transition hover:bg-[#EEF2F7] hover:text-[#0F172A]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 text-[#1D4ED8]">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div className="pr-6">
                <p className="text-[10px] font-bold uppercase tracking-widest text-[#1D4ED8]">
                  CricScore Access
                </p>
                <h2
                  id="guest-login-prompt-title"
                  className="font-display text-lg font-bold text-[#0F172A]"
                >
                  Sign in to unlock full tournament access
                </h2>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#64748B]">
              Create a free account or sign in to register for the player auction,
              track your Reference ID in your User Panel, and follow personalized
              live auction status updates.
            </p>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <Link
                href={`/login?next=${nextParam}`}
                onClick={() => setOpen(false)}
                className="broadcast-btn-primary min-h-[44px] flex-1 text-xs"
              >
                <LogIn className="h-4 w-4" />
                <span>Sign In</span>
              </Link>
              <Link
                href={`/login?mode=register&next=${nextParam}`}
                onClick={() => setOpen(false)}
                className="broadcast-btn-secondary min-h-[44px] flex-1 text-xs"
              >
                <UserPlus className="h-4 w-4 text-[#1D4ED8]" />
                <span>Create Account</span>
              </Link>
            </div>

            <button
              type="button"
              onClick={handleDismiss}
              className="mt-3 w-full py-1.5 text-center text-xs font-medium text-[#64748B] transition hover:text-[#0F172A]"
            >
              Continue browsing as guest
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
