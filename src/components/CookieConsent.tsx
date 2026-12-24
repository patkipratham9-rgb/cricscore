"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Cookie, Lock, SlidersHorizontal, X } from "lucide-react";
import { apiFetch, OP_PRIVACY_CONSENT } from "@/lib/client-api";
import {
  DEFAULT_COOKIE_CONSENT,
  OPEN_COOKIE_PREFERENCES_EVENT,
  type CookieConsentState,
} from "@/lib/cookie-consent";

interface CookieConsentContextValue {
  consent: CookieConsentState;
  hasConsented: boolean;
  openPreferences: () => void;
}

const CookieConsentContext = createContext<CookieConsentContextValue>({
  consent: DEFAULT_COOKIE_CONSENT,
  hasConsented: false,
  openPreferences: () => {},
});

export function useCookieConsent(): CookieConsentContextValue {
  return useContext(CookieConsentContext);
}

interface CookieConsentProviderProps {
  initialConsent?: CookieConsentState | null;
  children: ReactNode;
}

export function CookieConsentProvider({
  initialConsent = null,
  children,
}: CookieConsentProviderProps) {
  const prefersReducedMotion = useReducedMotion();
  const [consent, setConsent] = useState<CookieConsentState>(
    initialConsent ?? DEFAULT_COOKIE_CONSENT
  );
  const [hasConsented, setHasConsented] = useState<boolean>(
    initialConsent !== null
  );
  const [loaded, setLoaded] = useState<boolean>(initialConsent !== null);
  const [modalOpen, setModalOpen] = useState(false);
  const [draftPrefs, setDraftPrefs] = useState(
    initialConsent?.preferences ?? false
  );
  const [draftAnalytics, setDraftAnalytics] = useState(
    initialConsent?.analytics ?? false
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initialConsent !== null) return;
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch(OP_PRIVACY_CONSENT, {
          method: "GET",
          cache: "no-store",
        });
        if (!active) return;
        if (res.ok) {
          const out = (await res.json()) as {
            consented?: boolean;
            consent?: CookieConsentState;
          };
          if (out.consented && out.consent) {
            setConsent(out.consent);
            setHasConsented(true);
            setDraftPrefs(out.consent.preferences);
            setDraftAnalytics(out.consent.analytics);
          }
        }
      } catch {
        // Show mandatory banner cleanly if fetch fails
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialConsent]);

  const openPreferences = useCallback(() => {
    setDraftPrefs(consent.preferences);
    setDraftAnalytics(consent.analytics);
    setModalOpen(true);
  }, [consent.analytics, consent.preferences]);

  useEffect(() => {
    const onOpen = () => openPreferences();
    window.addEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpen);
    return () => {
      window.removeEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpen);
    };
  }, [openPreferences]);

  useEffect(() => {
    if (!modalOpen || !hasConsented) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen, hasConsented]);

  async function saveConsent(preferences: boolean, analytics: boolean) {
    setSaving(true);
    try {
      const res = await apiFetch(OP_PRIVACY_CONSENT, {
        method: "POST",
        body: { preferences, analytics },
      });
      if (res.ok) {
        const out = (await res.json()) as { consent?: CookieConsentState };
        setConsent(
          out.consent ?? {
            essential: true,
            preferences,
            analytics,
            updatedAt: new Date().toISOString(),
          }
        );
        setHasConsented(true);
        setModalOpen(false);
      }
    } catch {
      setConsent({
        essential: true,
        preferences,
        analytics,
        updatedAt: new Date().toISOString(),
      });
      setHasConsented(true);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <CookieConsentContext.Provider
      value={{ consent, hasConsented, openPreferences }}
    >
      {children}

      {/* Mandatory first-visit bottom cookie consent banner (Agree / Disagree) */}
      <AnimatePresence>
        {loaded && !hasConsented && !modalOpen && (
          <motion.aside
            role="dialog"
            aria-label="Cookie consent"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-4xl rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-[0_14px_36px_rgba(15,23,42,0.18)] sm:inset-x-6 sm:p-5"
          >
            <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 text-[#1D4ED8]">
                  <Cookie className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="space-y-0.5">
                  <p className="font-display text-sm font-bold text-[#0F172A]">
                    Cookie Consent
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Essential cookies power login and security. Choose Agree or
                    Disagree for optional preferences &amp; analytics.{" "}
                    <Link
                      href="/privacy"
                      className="font-semibold text-[#1D4ED8] hover:underline"
                    >
                      Privacy Policy
                    </Link>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={saving}
                  onClick={openPreferences}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]/50"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                  <span>Manage</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConsent(false, false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#DC2626]/45 bg-[#DC2626]/10 px-4 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626]/15 disabled:opacity-60"
                >
                  Disagree
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConsent(true, true)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#059669] px-4 text-xs font-bold text-white transition hover:bg-[#047857] disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Agree</span>
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Manage Preferences Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-prefs-heading"
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B1120]/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }
              }
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-lg rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-[0_16px_48px_rgba(15,23,42,0.22)] sm:p-6"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
                <h2
                  id="cookie-prefs-heading"
                  className="font-display text-base font-bold text-[#0F172A]"
                >
                  Cookie Preferences
                </h2>
                {hasConsented && (
                  <button
                    type="button"
                    aria-label="Close cookie preferences"
                    onClick={() => setModalOpen(false)}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] transition hover:text-[#0F172A]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="flex items-start justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                      <span className="text-xs font-bold text-[#0F172A]">
                        Essential / Session
                      </span>
                      <span className="rounded bg-[#059669]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#059669]">
                        Required
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      Authentication, CSRF gate, and role routing.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked
                    disabled
                    aria-label="Essential cookies always enabled"
                    className="mt-1 h-4 w-4 accent-[#059669]"
                  />
                </div>

                <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 transition hover:border-[#1D4ED8]/40">
                  <div>
                    <span className="text-xs font-bold text-[#0F172A]">
                      Preferences
                    </span>
                    <p className="text-[11px] text-[#64748B]">
                      UI filters and display preferences.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftPrefs}
                    onChange={(e) => setDraftPrefs(e.target.checked)}
                    className="h-4 w-4 accent-[#1D4ED8]"
                  />
                </label>

                <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 transition hover:border-[#1D4ED8]/40">
                  <div>
                    <span className="text-xs font-bold text-[#0F172A]">
                      Analytics
                    </span>
                    <p className="text-[11px] text-[#64748B]">
                      Optional anonymized page telemetry.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftAnalytics}
                    onChange={(e) => setDraftAnalytics(e.target.checked)}
                    className="h-4 w-4 accent-[#1D4ED8]"
                  />
                </label>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] pt-4">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConsent(false, false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#DC2626]/45 bg-[#DC2626]/10 px-4 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626]/15"
                >
                  Disagree
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConsent(true, true)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#059669]/45 bg-[#059669]/10 px-4 text-xs font-bold text-[#059669] transition hover:bg-[#059669]/15"
                >
                  Agree All
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveConsent(draftPrefs, draftAnalytics)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-xs font-bold text-white transition hover:bg-[#1E40AF] disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{saving ? "Saving..." : "Save"}</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </CookieConsentContext.Provider>
  );
}

export function CookiePreferencesTrigger({ className = "" }: { className?: string }) {
  const { openPreferences } = useCookieConsent();
  return (
    <button
      type="button"
      onClick={openPreferences}
      className={className || "transition hover:text-[#1D4ED8]"}
    >
      Cookie Preferences
    </button>
  );
}
