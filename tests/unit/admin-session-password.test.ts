import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  getAdminAccessTtlSeconds,
  isSessionRevoked,
  revokeUserSessions,
  signRefreshToken,
  signSessionToken,
  USER_ACCESS_TTL_SECONDS,
  verifyRefreshToken,
  verifySessionToken,
} from "@/lib/security/jwt";
import { generateTotpSecret, generateTotpToken } from "@/lib/security/totp";
import { hashPassword } from "@/lib/security/password";

const mockFindUserById = vi.fn();
const mockUpdateUser = vi.fn();
const mockClearIpRateLimit = vi.fn();
const mockCheckIpRateLimit = vi.fn();
const mockRecordIpFailure = vi.fn();
const mockRecordSecurityAuditEvent = vi.fn();
const mockRequireRole = vi.fn();
const mockSbGetUser = vi.fn();
const mockSbSignOut = vi.fn();

vi.mock("@/lib/security/auth-guard", () => ({
  requireRole: (...args: unknown[]) => mockRequireRole(...args),
}));

vi.mock("@/lib/store", () => ({
  findUserById: (...args: unknown[]) => mockFindUserById(...args),
  updateUser: (...args: unknown[]) => mockUpdateUser(...args),
  clearIpRateLimit: (...args: unknown[]) => mockClearIpRateLimit(...args),
  checkIpRateLimit: (...args: unknown[]) => mockCheckIpRateLimit(...args),
  recordIpFailure: (...args: unknown[]) => mockRecordIpFailure(...args),
  recordSecurityAuditEvent: (...args: unknown[]) =>
    mockRecordSecurityAuditEvent(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockSbGetUser,
      signOut: mockSbSignOut,
      mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() },
      updateUser: vi.fn(),
    },
  })),
}));

import { POST as adminPasswordPost } from "@/app/api/admin/password/route";
import { GET as adminSessionGet } from "@/app/api/admin/session/route";

describe("Role-Differentiated Token Lifetimes & Revocation", () => {
  it("issues 1h access + 7d rotating refresh tokens for standard users, and blocks refresh tokens for ADMIN", async () => {
    const userPayload = {
      sub: "user-std-1",
      username: "fan_one",
      email: "fan@example.com",
      role: "USER" as const,
      displayName: "Fan One",
      teamId: null,
      twoFactorVerified: false,
    };

    const userAccess = await signSessionToken(userPayload);
    const verifiedUser = await verifySessionToken(userAccess);
    expect(verifiedUser).not.toBeNull();
    const userTtl = (verifiedUser!.exp! - verifiedUser!.iat!);
    expect(userTtl).toBe(USER_ACCESS_TTL_SECONDS);

    const refresh = await signRefreshToken(userPayload);
    const verifiedRefresh = await verifyRefreshToken(refresh);
    expect(verifiedRefresh?.sub).toBe("user-std-1");
    // Refresh token must NEVER be accepted as an access token
    expect(await verifySessionToken(refresh)).toBeNull();

    const adminPayload = {
      sub: "admin-strict-1",
      username: "admin",
      email: "admin@example.com",
      role: "ADMIN" as const,
      displayName: "Admin",
      teamId: null,
      twoFactorVerified: true,
    };

    const adminAccess = await signSessionToken(adminPayload);
    const verifiedAdmin = await verifySessionToken(adminAccess);
    expect(verifiedAdmin).not.toBeNull();
    expect(verifiedAdmin!.exp! - verifiedAdmin!.iat!).toBe(getAdminAccessTtlSeconds());

    // Admin must NEVER be allowed to mint a refresh token
    await expect(signRefreshToken(adminPayload)).rejects.toThrow(/access-token-only/i);
  });

  it("immediately invalidates existing JWTs once revokeUserSessions(userId) is called", async () => {
    const payload = {
      sub: "admin-revoke-test",
      username: "admin_rev",
      email: "rev@example.com",
      role: "ADMIN" as const,
      displayName: "Admin Rev",
      teamId: null,
      twoFactorVerified: true,
    };
    const token = await signSessionToken(payload);
    const before = await verifySessionToken(token);
    expect(before).not.toBeNull();

    revokeUserSessions("admin-revoke-test");
    expect(isSessionRevoked("admin-revoke-test", before!.iat)).toBe(true);
    expect(await verifySessionToken(token)).toBeNull();
  });
});

describe("Strict Admin Session Endpoint (/api/admin/session)", () => {
  beforeEach(() => {
    mockRequireRole.mockReset();
  });

  it("returns exact exp & remainingSeconds for a valid Admin access token and 401 when expired", async () => {
    const futureExp = Math.floor(Date.now() / 1000) + 120;
    mockRequireRole.mockResolvedValue({
      session: {
        sub: "admin-1",
        username: "admin",
        email: "admin@example.com",
        role: "ADMIN",
        displayName: "Admin",
        teamId: null,
        twoFactorVerified: true,
        exp: futureExp,
      },
    });

    const okRes = await adminSessionGet();
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.authenticated).toBe(true);
    expect(okJson.exp).toBe(futureExp);
    expect(okJson.remainingSeconds).toBeGreaterThan(100);

    // Expired token -> 401 Unauthorized
    mockRequireRole.mockResolvedValue({
      session: {
        sub: "admin-1",
        username: "admin",
        email: "admin@example.com",
        role: "ADMIN",
        displayName: "Admin",
        teamId: null,
        twoFactorVerified: true,
        exp: Math.floor(Date.now() / 1000) - 5,
      },
    });
    const expRes = await adminSessionGet();
    expect(expRes.status).toBe(401);
  });
});

describe("Hardened Admin Password Change with 2-Step Verification (/api/admin/password)", () => {
  beforeEach(() => {
    mockRequireRole.mockReset();
    mockFindUserById.mockReset();
    mockUpdateUser.mockReset();
    mockClearIpRateLimit.mockReset();
    mockCheckIpRateLimit.mockReset();
    mockRecordIpFailure.mockReset();
    mockRecordSecurityAuditEvent.mockReset();
    mockSbGetUser.mockReset();
    mockSbSignOut.mockReset();

    mockCheckIpRateLimit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
    mockSbGetUser.mockResolvedValue({ data: { user: null }, error: null });
    mockSbSignOut.mockResolvedValue({ error: null });
  });

  it("rejects missing/invalid TOTP 2FA code, accepts valid password + TOTP, and invalidates sessions", async () => {
    const totpSecret = generateTotpSecret();
    const currentHash = await hashPassword("OldAdmin#2026");

    mockRequireRole.mockResolvedValue({
      session: {
        sub: "admin-pw-1",
        username: "admin",
        email: "admin@example.com",
        role: "ADMIN",
        displayName: "Admin",
        teamId: null,
        twoFactorVerified: true,
        iat: Math.floor(Date.now() / 1000),
      },
    });

    mockFindUserById.mockResolvedValue({
      id: "admin-pw-1",
      username: "admin",
      email: "admin@example.com",
      password_hash: currentHash,
      role: "ADMIN",
      display_name: "Admin",
      team_id: null,
      totp_secret: totpSecret,
      totp_enabled: true,
      is_active: true,
    });

    // 1. Missing TOTP code -> 400
    const missingTotpRes = await adminPasswordPost(
      new NextRequest("https://cricscore.dev/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: "OldAdmin#2026",
          newPassword: "NewAdmin#2027",
          confirmPassword: "NewAdmin#2027",
        }),
      })
    );
    expect(missingTotpRes.status).toBe(400);

    // 2. Wrong TOTP code -> 401
    const wrongTotpRes = await adminPasswordPost(
      new NextRequest("https://cricscore.dev/api/admin/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: "OldAdmin#2026",
          newPassword: "NewAdmin#2027",
          confirmPassword: "NewAdmin#2027",
          totpCode: "000000",
        }),
      })
    );
    expect(wrongTotpRes.status).toBe(401);
    expect(mockUpdateUser).not.toHaveBeenCalled();

    // 3. Valid current password + strong new password + valid 6-digit TOTP -> 200 + clears cookies + revokes sessions
    const validTotp = generateTotpToken(totpSecret);
    const okRes = await adminPasswordPost(
      new NextRequest("https://cricscore.dev/api/admin/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: "apex_session=active; sb-proj-auth-token=sbactive",
        },
        body: JSON.stringify({
          currentPassword: "OldAdmin#2026",
          newPassword: "NewAdmin#2027",
          confirmPassword: "NewAdmin#2027",
          totpCode: validTotp,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const out = await okRes.json();
    expect(out.requiresRelogin).toBe(true);
    expect(out.redirectTo).toContain("password_changed");
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockSbSignOut).toHaveBeenCalledWith({ scope: "global" });

    const setCookies = okRes.headers.getSetCookie().join("\n");
    expect(setCookies).toContain("apex_session=;");
    expect(setCookies).toContain("apex_refresh=;");
    expect(setCookies).toContain("sb-proj-auth-token=;");
    expect(setCookies).toContain("Max-Age=0");
  });
});
