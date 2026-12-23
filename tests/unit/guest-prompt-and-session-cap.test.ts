import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  GUEST_PROMPT_DELAY_MS,
  hasGuestPromptElapsed,
  isGuestPromptExcludedPath,
  parseGuestFirstSeenMs,
} from "@/lib/guest-session";
import {
  createSessionCapBounds,
  getAdminAccessTtlSeconds,
  getRemainingCapSeconds,
  SESSION_HARD_CAP_MS,
  SESSION_HARD_CAP_SECONDS,
  signRefreshToken,
  signSessionCapToken,
  signSessionToken,
  verifyRefreshToken,
  verifySessionCapToken,
  verifySessionToken,
} from "@/lib/security/jwt";
import type { SessionPayload } from "@/types";

describe("Part A: Silent Guest Login Prompt (10 Minutes, Zero Visible Timer)", () => {
  it("excludes auth routes (/login, /signup, /auth/**) and legal pages (/terms, /privacy)", () => {
    expect(isGuestPromptExcludedPath("/login")).toBe(true);
    expect(isGuestPromptExcludedPath("/login?next=/dashboard")).toBe(true);
    expect(isGuestPromptExcludedPath("/signup")).toBe(true);
    expect(isGuestPromptExcludedPath("/auth/callback")).toBe(true);
    expect(isGuestPromptExcludedPath("/terms")).toBe(true);
    expect(isGuestPromptExcludedPath("/privacy")).toBe(true);

    expect(isGuestPromptExcludedPath("/dashboard")).toBe(false);
    expect(isGuestPromptExcludedPath("/auction/live")).toBe(false);
    expect(isGuestPromptExcludedPath("/contact")).toBe(false);
  });

  it("triggers strictly at or after 10 minutes (600,000 ms) and validates timestamps", () => {
    const t0 = 1_798_000_000_000;
    expect(GUEST_PROMPT_DELAY_MS).toBe(600_000);
    expect(parseGuestFirstSeenMs(String(t0))).toBe(t0);
    expect(parseGuestFirstSeenMs("not-a-timestamp")).toBeNull();
    expect(parseGuestFirstSeenMs("12345")).toBeNull();

    expect(hasGuestPromptElapsed(t0, t0 + 599_999)).toBe(false);
    expect(hasGuestPromptElapsed(t0, t0 + 600_000)).toBe(true);
    expect(hasGuestPromptElapsed(t0, t0 + 900_000)).toBe(true);
  });

  it("contains no visible countdown timer or remaining-time UI in GuestLoginPrompt or AdminSessionGuard", () => {
    const guestSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/GuestLoginPrompt.tsx"),
      "utf8"
    );
    const adminGuardSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/AdminSessionGuard.tsx"),
      "utf8"
    );

    for (const src of [guestSrc, adminGuardSrc]) {
      expect(src).not.toMatch(/minutes left/i);
      expect(src).not.toMatch(/formatCountdown/i);
      expect(src).not.toMatch(/00:60/);
      expect(src).not.toMatch(/time remaining/i);
    }
    expect(adminGuardSrc).toContain("return null;");
  });
});

describe("Part B: Strict 48-Hour Hard Cap Session Lifecycle & Admin Precedence", () => {
  const baseUser: SessionPayload = {
    sub: "user-48h-test",
    username: "spectator1",
    email: "spectator1@example.com",
    role: "USER",
    displayName: "Spectator One",
    teamId: null,
    twoFactorVerified: false,
  };

  it("sets a 48-hour hard cap for standard users and preserves stricter Admin TTL precedence", () => {
    const now = Date.now();
    const userCap = createSessionCapBounds("USER", now);
    expect(userCap.ttlSeconds).toBe(SESSION_HARD_CAP_SECONDS);
    expect(userCap.sessionExpiresAt - userCap.sessionStartedAt).toBe(SESSION_HARD_CAP_MS);

    const adminCap = createSessionCapBounds("ADMIN", now);
    expect(adminCap.ttlSeconds).toBe(getAdminAccessTtlSeconds());
    expect(adminCap.ttlSeconds).toBeLessThan(SESSION_HARD_CAP_SECONDS);
  });

  it("signs and verifies server-side session cap token and rejects expired caps", async () => {
    const now = Date.now();
    const validToken = await signSessionCapToken({
      sub: baseUser.sub,
      role: "USER",
      sessionStartedAt: now,
      sessionExpiresAt: now + SESSION_HARD_CAP_MS,
    });
    const verified = await verifySessionCapToken(validToken);
    expect(verified).not.toBeNull();
    expect(verified?.sub).toBe(baseUser.sub);
    expect(verified?.sessionExpiresAt).toBe(now + SESSION_HARD_CAP_MS);

    const expiredToken = await signSessionCapToken({
      sub: baseUser.sub,
      role: "USER",
      sessionStartedAt: now - SESSION_HARD_CAP_MS - 10_000,
      sessionExpiresAt: now - 5_000,
    });
    expect(await verifySessionCapToken(expiredToken)).toBeNull();
  });

  it("allows refresh rotation ONLY within the original 48-hour cap and never extends past it", async () => {
    const now = Date.now();
    const bounds = {
      sessionStartedAt: now - 47 * 60 * 60 * 1000, // 47 hours ago
      sessionExpiresAt: now + 60 * 60 * 1000, // 1 hour left in 48h cap
    };

    const refresh = await signRefreshToken(baseUser, bounds);
    const verifiedRefresh = await verifyRefreshToken(refresh);
    expect(verifiedRefresh).not.toBeNull();
    expect(verifiedRefresh?.sessionExpiresAt).toBe(bounds.sessionExpiresAt);
    expect(getRemainingCapSeconds(verifiedRefresh?.sessionExpiresAt, now)).toBeLessThanOrEqual(
      3600
    );

    const access = await signSessionToken({ ...baseUser, ...bounds });
    const verifiedAccess = await verifySessionToken(access);
    expect(verifiedAccess?.sessionExpiresAt).toBe(bounds.sessionExpiresAt);

    // Past 48-hour cap -> refresh and access issuance MUST fail
    const expiredBounds = {
      sessionStartedAt: now - SESSION_HARD_CAP_MS - 60_000,
      sessionExpiresAt: now - 1000,
    };
    await expect(signRefreshToken(baseUser, expiredBounds)).rejects.toThrow(/48-hour/i);
    await expect(signSessionToken({ ...baseUser, ...expiredBounds })).rejects.toThrow(
      /48-hour/i
    );
  });
});
