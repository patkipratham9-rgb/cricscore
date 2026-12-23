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
        // Show banner cleanly if consent fetch fails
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
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  async function saveConsent(preferences: boolean, analytics: boolean) {
    setSaving(true);
    try {
      const res = await apiFetch(OP_PRIVACY_CONSENT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferences, analytics }),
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
      // Fallback: apply in-memory consent state cleanly if offline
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

      {/* Non-intrusive bottom cookie consent banner (first visit) */}
      {loaded && !hasConsented && !modalOpen && (
        <aside
          role="dialog"
          aria-label="Cookie consent notice"
          className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-4xl rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 shadow-[0_12px_32px_rgba(15,23,42,0.12)] sm:inset-x-6 sm:bottom-4 sm:p-5"
        >
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] text-[#1D4ED8]">
                <Cookie className="h-4 w-4" />
              </span>
              <div className="space-y-1">
                <p className="font-display text-sm font-bold text-[#0F172A]">
                  Cookie &amp; Telemetry Preferences
                </p>
                <p className="text-xs leading-relaxed text-[#64748B]">
                  We use essential HTTP-only cookies for authentication, CSRF
                  protection, and routing. Optional preferences and analytics
                  telemetry stay disabled until you opt in. See our{" "}
                  <Link
                    href="/privacy"
                    className="font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Privacy Policy
                  </Link>
                  .
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={saving}
                onClick={openPreferences}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]/50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#64748B]" />
                <span>Manage Preferences</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConsent(false, false)}
                className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#0F172A] transition hover:border-[#0F172A]/30"
              >
                Reject Optional
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConsent(true, true)}
                className="rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#1E40AF] disabled:opacity-60"
              >
                Accept All
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Manage Preferences Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-prefs-heading"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-[0_16px_48px_rgba(15,23,42,0.18)] sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2
                  id="cookie-prefs-heading"
                  className="font-display text-base font-bold text-[#0F172A]"
                >
                  Manage Cookie Preferences
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Stored server-side in a SameSite=Lax, Secure, HttpOnly cookie.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close cookie preferences"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] transition hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {/* Essential / Session */}
              <div className="flex items-start justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-[#059669]" />
                    <span className="text-xs font-bold text-[#0F172A]">
                      Essential / Session
                    </span>
                    <span className="rounded bg-[#059669]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#059669]">
                      Always Active
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#64748B]">
                    Required for HTTP-only authentication tokens, CSRF gate
                    protection, and role-based portal routing. Cannot be disabled.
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

              {/* Preferences */}
              <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 transition hover:border-[#1D4ED8]/40">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-[#0F172A]">
                    Preferences
                  </span>
                  <p className="text-[11px] leading-relaxed text-[#64748B]">
                    Remembers UI state, display preferences, and filter selections
                    across tournament views.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draftPrefs}
                  onChange={(e) => setDraftPrefs(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#1D4ED8]"
                />
              </label>

              {/* Analytics / Telemetry */}
              <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 transition hover:border-[#1D4ED8]/40">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-[#0F172A]">
                    Analytics / Telemetry
                  </span>
                  <p className="text-[11px] leading-relaxed text-[#64748B]">
                    Optional anonymized pageview telemetry (Google Analytics).
                    Scripts never load or initialize unless you opt in.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={draftAnalytics}
                  onChange={(e) => setDraftAnalytics(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#1D4ED8]"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] pt-4">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConsent(false, false)}
                className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#0F172A] transition hover:border-[#0F172A]/30"
              >
                Reject Optional
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConsent(true, true)}
                className="rounded-lg border border-[#1D4ED8]/40 bg-[#1D4ED8]/10 px-3 py-2 text-xs font-bold text-[#1D4ED8] transition hover:bg-[#1D4ED8]/15"
              >
                Accept All
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveConsent(draftPrefs, draftAnalytics)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#1E40AF] disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{saving ? "Saving..." : "Save Preferences"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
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
