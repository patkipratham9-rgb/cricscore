export const GUEST_FIRST_SEEN_COOKIE = "guest_first_seen";
export const GUEST_STORAGE_KEY = "cricscore_guest_first_seen";
export const GUEST_PROMPT_DELAY_MS = 10 * 60 * 1000; // 10 minutes (600,000 ms)

/**
 * Auth and public legal routes excluded from triggering the silent guest login prompt.
 */
export function isGuestPromptExcludedPath(pathname: string): boolean {
  const normalized = (pathname || "/").split("?")[0].trim().toLowerCase();
  return (
    normalized === "/login" ||
    normalized.startsWith("/login/") ||
    normalized === "/signup" ||
    normalized.startsWith("/signup/") ||
    normalized === "/auth" ||
    normalized.startsWith("/auth/") ||
    normalized === "/terms" ||
    normalized.startsWith("/terms/") ||
    normalized === "/privacy" ||
    normalized.startsWith("/privacy/")
  );
}

/**
 * Parses a valid positive epoch millisecond timestamp from a cookie or storage string.
 */
export function parseGuestFirstSeenMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  // Sanity-check timestamp is between 2024 and year 2100
  if (parsed < 1_700_000_000_000 || parsed > 4_102_444_800_000) return null;
  return parsed;
}

/**
 * Pure check determining whether the 10-minute silent guest browsing threshold has elapsed.
 */
export function hasGuestPromptElapsed(
  firstSeenMs: number | null | undefined,
  nowMs: number = Date.now(),
  thresholdMs: number = GUEST_PROMPT_DELAY_MS
): boolean {
  if (typeof firstSeenMs !== "number" || !Number.isFinite(firstSeenMs) || firstSeenMs <= 0) {
    return false;
  }
  return nowMs - firstSeenMs >= thresholdMs;
}
