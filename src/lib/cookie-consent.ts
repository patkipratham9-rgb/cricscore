export const COOKIE_CONSENT_NAME = "cookie_consent";
export const COOKIE_CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 180; // 180 days
export const OPEN_COOKIE_PREFERENCES_EVENT = "cricscore:open-cookie-preferences";

export interface CookieConsentState {
  essential: true;
  preferences: boolean;
  analytics: boolean;
  updatedAt: string;
}

export const DEFAULT_COOKIE_CONSENT: CookieConsentState = {
  essential: true,
  preferences: false,
  analytics: false,
  updatedAt: "",
};

/**
 * Parses a serialized `cookie_consent` cookie value (`p=1&a=0&t=...` or JSON).
 * Returns `null` when absent or malformed so the banner displays on first visit.
 */
export function parseCookieConsent(raw: string | undefined | null): CookieConsentState | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed) as Partial<CookieConsentState>;
      if (typeof parsed.preferences !== "boolean" || typeof parsed.analytics !== "boolean") {
        return null;
      }
      return {
        essential: true,
        preferences: parsed.preferences,
        analytics: parsed.analytics,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      };
    }

    const params = new URLSearchParams(trimmed);
    const p = params.get("p");
    const a = params.get("a");
    if ((p !== "0" && p !== "1") || (a !== "0" && a !== "1")) {
      return null;
    }
    return {
      essential: true,
      preferences: p === "1",
      analytics: a === "1",
      updatedAt: params.get("t") || "",
    };
  } catch {
    return null;
  }
}

export function serializeCookieConsent(consent: CookieConsentState): string {
  const params = new URLSearchParams({
    e: "1",
    p: consent.preferences ? "1" : "0",
    a: consent.analytics ? "1" : "0",
    t: consent.updatedAt || new Date().toISOString(),
  });
  return params.toString();
}
