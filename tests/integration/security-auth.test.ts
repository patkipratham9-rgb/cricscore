import fs from "fs/promises";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll: () =>
      Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value })),
    has: (name: string) => cookieJar.has(name),
  }),
}));

import { GET as adminOverviewGet } from "@/app/api/admin/overview/route";
import { POST as adminMatchesPost } from "@/app/api/admin/matches/route";
import { POST as auctionBidPost } from "@/app/api/auction/console/bid/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as registerPost } from "@/app/api/auth/register/route";
import { POST as verify2faPost } from "@/app/api/auth/verify-2fa/route";
import { GET as controllerMatchesGet } from "@/app/api/controller/matches/route";
import {
  PENDING_2FA_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/security/jwt";
import {
  BCRYPT_SALT_ROUNDS,
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/security/password";
import { generateTotpToken } from "@/lib/security/totp";
import {
  createTeam,
  createUser,
  findUserByIdentifier,
  resetLocalStoreCacheForTests,
} from "@/lib/store";

const TEST_STORE_PATH = path.join(
  os.tmpdir(),
  `cricscore-vitest-security-${process.pid}-${Date.now()}.json`
);

function makeJsonRequest(
  url: string,
  body: unknown,
  options?: { ip?: string; cookies?: Record<string, string> }
): NextRequest {
  const headers = new Headers({
    "content-type": "application/json",
    "x-forwarded-for": options?.ip ?? "198.51.100.10",
  });
  if (options?.cookies) {
    headers.set(
      "cookie",
      Object.entries(options.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ")
    );
  }
  return new NextRequest(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("API Integration & Security Tests (Auth, Anti-Bot, Lockout, RBAC, 2FA)", () => {
  let adminUsername = "";
  let adminPassword = "";
  let userToken = "";
  let teamToken = "";
  let controllerToken = "";

  beforeAll(async () => {
    process.env.CRICSCORE_TEST_STORE_PATH = TEST_STORE_PATH;
    process.env.JWT_SECRET =
      "test-only-jwt-signing-key-64-chars-long-0123456789abcdef01234567";
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetLocalStoreCacheForTests();

    // Seed dedicated accounts with strict bcrypt-12 password hashes
    adminUsername = "sec_admin";
    adminPassword = "AdminSec#2026";
    const adminHash = await hashPassword(adminPassword);
    await createUser({
      username: adminUsername,
      email: "sec_admin@cricscore.test",
      password_hash: adminHash,
      role: "ADMIN",
      display_name: "Security Test Admin",
    });

    const userHash = await hashPassword("UserPass#2026");
    const normalUser = await createUser({
      username: "sec_user",
      email: "sec_user@cricscore.test",
      password_hash: userHash,
      role: "USER",
      display_name: "Standard Spectator",
    });
    userToken = await signSessionToken({
      sub: normalUser.id,
      username: normalUser.username,
      email: normalUser.email,
      role: "USER",
      displayName: normalUser.display_name,
      teamId: null,
      twoFactorVerified: false,
    });

    const team = await createTeam({
      name: "Security Strikers",
      short_code: "SEC",
      primary_color: "#2563EB",
      secondary_color: "#10B981",
      principal_name: "Principal One",
      principal_email: "principal@cricscore.test",
      purse_limit: 10_000_000,
    });
    const teamHash = await hashPassword("TeamPass#2026");
    const teamUser = await createUser({
      username: "sec_team",
      email: "sec_team@cricscore.test",
      password_hash: teamHash,
      role: "TEAM",
      display_name: "Security Strikers Portal",
      team_id: team.id,
    });
    teamToken = await signSessionToken({
      sub: teamUser.id,
      username: teamUser.username,
      email: teamUser.email,
      role: "TEAM",
      displayName: teamUser.display_name,
      teamId: team.id,
      twoFactorVerified: false,
    });

    const ctrlHash = await hashPassword("CtrlPass#2026");
    const ctrlUser = await createUser({
      username: "sec_controller",
      email: "sec_controller@cricscore.test",
      password_hash: ctrlHash,
      role: "CONTROLLER",
      display_name: "Match Referee",
    });
    controllerToken = await signSessionToken({
      sub: ctrlUser.id,
      username: ctrlUser.username,
      email: ctrlUser.email,
      role: "CONTROLLER",
      displayName: ctrlUser.display_name,
      teamId: null,
      twoFactorVerified: false,
    });
  });

  beforeEach(() => {
    cookieJar.clear();
  });

  afterAll(async () => {
    resetLocalStoreCacheForTests();
    await fs.rm(TEST_STORE_PATH, { force: true });
  });

  describe("1. Password Hashing (bcryptjs) & Weak/Plaintext Rejection", () => {
    it("hashes passwords with bcryptjs at 12 salt rounds and verifies correctly", async () => {
      const plain = "StrongCricket#99";
      const hash = await hashPassword(plain);

      expect(BCRYPT_SALT_ROUNDS).toBe(12);
      expect(hash).not.toBe(plain);
      expect(hash).toMatch(/^\$2[aby]\$12\$/);
      expect(await verifyPassword(plain, hash)).toBe(true);
      expect(await verifyPassword("WrongPass#99", hash)).toBe(false);
      // Plaintext stored in place of hash must fail verification
      expect(await verifyPassword(plain, plain)).toBe(false);
    });

    it("rejects short and weak passwords at helper and /api/auth/register levels", async () => {
      await expect(hashPassword("short")).rejects.toThrow(/at least 8/i);
      expect(validatePasswordStrength("alllowercase1")).toMatch(/uppercase/i);
      expect(validatePasswordStrength("NoDigitsHere")).toMatch(/numeric/i);
      expect(validatePasswordStrength("ValidPass1")).toBeNull();

      const weakRes = await registerPost(
        makeJsonRequest("https://cricscore.test/api/auth/register", {
          username: "weak_user_1",
          email: "weak1@cricscore.test",
          displayName: "Weak Password User",
          password: "weakpassword",
          dateOfBirth: "1998-06-10",
          acceptedTerms: true,
          turnstileToken: "dev-verified-token-001",
        })
      );
      expect(weakRes.status).toBe(400);

      const goodRes = await registerPost(
        makeJsonRequest("https://cricscore.test/api/auth/register", {
          username: "strong_user_1",
          email: "strong1@cricscore.test",
          displayName: "Strong User",
          password: "StrongPassword123",
          dateOfBirth: "1998-06-10",
          acceptedTerms: true,
          turnstileToken: "dev-verified-token-002",
        })
      );
      expect(goodRes.status).toBe(201);

      const stored = await findUserByIdentifier("strong_user_1");
      expect(stored).not.toBeNull();
      expect(stored!.password_hash).toMatch(/^\$2[aby]\$12\$/);
      expect(stored!.password_hash).not.toBe("StrongPassword123");
      expect(stored!.role).toBe("USER");

      const sessionCookie = goodRes.cookies.get(SESSION_COOKIE_NAME);
      expect(sessionCookie?.value).toBeTruthy();
      expect(sessionCookie?.httpOnly).toBe(true);
      expect(sessionCookie?.sameSite).toBe("strict");
      expect(sessionCookie?.secure).toBe(true);
    });
  });

  describe("2. Bot/CAPTCHA Rejection, Honeypot Rejection & 5-Attempt Lockout (429)", () => {
    it("rejects missing or invalid Turnstile tokens with 403", async () => {
      const missingToken = await loginPost(
        makeJsonRequest("https://cricscore.test/api/auth/login", {
          identifier: "sec_user",
          password: "UserPass#2026",
        })
      );
      expect(missingToken.status).toBe(403);

      const invalidToken = await loginPost(
        makeJsonRequest("https://cricscore.test/api/auth/login", {
          identifier: "sec_user",
          password: "UserPass#2026",
          turnstileToken: "forged-bot-token",
        })
      );
      expect(invalidToken.status).toBe(403);
    });

    it("rejects submissions when hidden honeypot fields are filled (403)", async () => {
      const botRes = await loginPost(
        makeJsonRequest("https://cricscore.test/api/auth/login", {
          identifier: "sec_user",
          password: "UserPass#2026",
          turnstileToken: "dev-verified-token-hp",
          website: "https://spam-bot.invalid",
        })
      );
      expect(botRes.status).toBe(403);
      const body = await botRes.json();
      expect(body.error).toMatch(/bot/i);
    });

    it("locks account for 15 minutes (429) on the 5th consecutive failed login attempt", async () => {
      const victimHash = await hashPassword("LockVictim#2026");
      await createUser({
        username: "lock_victim",
        email: "lock_victim@cricscore.test",
        password_hash: victimHash,
        role: "USER",
        display_name: "Lockout Test Account",
      });

      // Attempts 1 through 4 -> 401 with countdown
      for (let attempt = 1; attempt <= 4; attempt++) {
        const res = await loginPost(
          makeJsonRequest(
            "https://cricscore.test/api/auth/login",
            {
              identifier: "lock_victim",
              password: `WrongPassword#${attempt}`,
              turnstileToken: "dev-verified-token-lock",
            },
            { ip: `198.51.100.${20 + attempt}` }
          )
        );
        expect(res.status).toBe(401);
        const data = await res.json();
        expect(data.remainingAttempts).toBe(5 - attempt);
      }

      // 5th failed attempt -> 429 account locked for 15 minutes
      const fifth = await loginPost(
        makeJsonRequest(
          "https://cricscore.test/api/auth/login",
          {
            identifier: "lock_victim",
            password: "WrongPassword#5",
            turnstileToken: "dev-verified-token-lock",
          },
          { ip: "198.51.100.30" }
        )
      );
      expect(fifth.status).toBe(429);
      const fifthData = await fifth.json();
      expect(fifthData.locked).toBe(true);
      expect(fifthData.retryAfterSeconds).toBe(15 * 60);

      // Even the correct password must be blocked with 429 while locked
      const retryWhileLocked = await loginPost(
        makeJsonRequest(
          "https://cricscore.test/api/auth/login",
          {
            identifier: "lock_victim",
            password: "LockVictim#2026",
            turnstileToken: "dev-verified-token-lock",
          },
          { ip: "198.51.100.31" }
        )
      );
      expect(retryWhileLocked.status).toBe(429);
    });
  });

  describe("3. RBAC Enforcement (401/403) & Mandatory Admin TOTP 2FA", () => {
    it("returns 401 when unauthenticated requests hit /admin or /controller endpoints", async () => {
      const adminRes = await adminOverviewGet();
      expect(adminRes.status).toBe(401);

      const ctrlRes = await controllerMatchesGet();
      expect(ctrlRes.status).toBe(401);
    });

    it("returns 403 when USER or TEAM tokens hit /admin, /controller, or /auction endpoints", async () => {
      for (const [label, token] of [
        ["USER", userToken],
        ["TEAM", teamToken],
      ] as const) {
        cookieJar.set(SESSION_COOKIE_NAME, token);

        const adminRes = await adminOverviewGet();
        expect(adminRes.status, `${label} blocked from /api/admin/overview`).toBe(403);

        const adminMatchRes = await adminMatchesPost(
          makeJsonRequest("https://cricscore.test/api/admin/matches", {})
        );
        expect(adminMatchRes.status, `${label} blocked from POST /api/admin/matches`).toBe(403);

        const ctrlRes = await controllerMatchesGet();
        expect(ctrlRes.status, `${label} blocked from /api/controller/matches`).toBe(403);

        const bidRes = await auctionBidPost(
          makeJsonRequest("https://cricscore.test/api/auction/console/bid", {})
        );
        expect(bidRes.status, `${label} blocked from /api/auction/console/bid`).toBe(403);
      }

      // CONTROLLER is allowed on /controller but blocked from /admin
      cookieJar.set(SESSION_COOKIE_NAME, controllerToken);
      expect((await controllerMatchesGet()).status).toBe(200);
      expect((await adminOverviewGet()).status).toBe(403);
    });

    it("enforces mandatory Admin TOTP 2FA before granting /admin access", async () => {
      // Step 1: Password login issues pending 2FA challenge cookie, NOT session cookie
      const loginRes = await loginPost(
        makeJsonRequest(
          "https://cricscore.test/api/auth/login",
          {
            identifier: adminUsername,
            password: adminPassword,
            turnstileToken: "dev-verified-token-admin",
          },
          { ip: "198.51.100.55" }
        )
      );
      expect(loginRes.status).toBe(200);
      const loginJson = await loginRes.json();
      expect(loginJson.requires2FA).toBe(true);
      expect(loginRes.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined();

      const pendingCookie = loginRes.cookies.get(PENDING_2FA_COOKIE_NAME);
      expect(pendingCookie?.value).toBeTruthy();
      expect(pendingCookie?.httpOnly).toBe(true);
      expect(pendingCookie?.sameSite).toBe("strict");

      // Step 2: An ADMIN JWT without twoFactorVerified=true MUST be denied with 403
      const adminUser = (await findUserByIdentifier(adminUsername))!;
      const unverifiedAdminJwt = await signSessionToken({
        sub: adminUser.id,
        username: adminUser.username,
        email: adminUser.email,
        role: "ADMIN",
        displayName: adminUser.display_name,
        teamId: null,
        twoFactorVerified: false,
      });
      cookieJar.set(SESSION_COOKIE_NAME, unverifiedAdminJwt);
      const unverifiedRes = await adminOverviewGet();
      expect(unverifiedRes.status).toBe(403);

      // Step 3: Wrong 6-digit TOTP code rejected with 401
      const wrongCodeRes = await verify2faPost(
        makeJsonRequest(
          "https://cricscore.test/api/auth/verify-2fa",
          { code: "000000" },
          {
            ip: "198.51.100.55",
            cookies: { [PENDING_2FA_COOKIE_NAME]: pendingCookie!.value },
          }
        )
      );
      expect(wrongCodeRes.status).toBe(401);

      // Step 4: Valid TOTP code issues verified ADMIN session cookie and unlocks /admin
      const validTotpCode = generateTotpToken(adminUser.totp_secret!);
      const verifyRes = await verify2faPost(
        makeJsonRequest(
          "https://cricscore.test/api/auth/verify-2fa",
          { code: validTotpCode },
          {
            ip: "198.51.100.55",
            cookies: { [PENDING_2FA_COOKIE_NAME]: pendingCookie!.value },
          }
        )
      );
      expect(verifyRes.status).toBe(200);
      const verifiedSession = verifyRes.cookies.get(SESSION_COOKIE_NAME);
      expect(verifiedSession?.value).toBeTruthy();
      expect(verifiedSession?.httpOnly).toBe(true);
      expect(verifiedSession?.sameSite).toBe("strict");
      expect(verifiedSession?.secure).toBe(true);

      cookieJar.set(SESSION_COOKIE_NAME, verifiedSession!.value);
      const okAdminRes = await adminOverviewGet();
      expect(okAdminRes.status).toBe(200);
    });
  });
});
