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

import { GET as adminDatabaseGet } from "@/app/api/admin/database/route";
import {
  INSPECTABLE_TABLES,
  scrubSensitiveRow,
} from "@/lib/database-inspector.server";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/security/jwt";
import { hashPassword } from "@/lib/security/password";
import {
  createPlayer,
  createTeam,
  createUser,
  resetLocalStoreCacheForTests,
} from "@/lib/store";

const TEST_STORE_PATH = path.join(
  os.tmpdir(),
  `cricscore-vitest-admin-db-${process.pid}-${Date.now()}.json`
);

describe("Admin Database Status & Read-Only Inspector (/api/admin/database)", () => {
  let verifiedAdminToken = "";
  let unverifiedAdminToken = "";
  let userToken = "";
  let controllerToken = "";

  beforeAll(async () => {
    process.env.CRICSCORE_TEST_STORE_PATH = TEST_STORE_PATH;
    process.env.JWT_SECRET =
      "test-only-jwt-signing-key-64-chars-long-0123456789abcdef01234567";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetLocalStoreCacheForTests();

    const admin = await createUser({
      username: "db_admin",
      email: "db_admin@example.test",
      password_hash: await hashPassword("DbAdmin#2026"),
      role: "ADMIN",
      display_name: "DB Admin",
      totp_secret: "TESTSECRETBASE32VALUE",
      totp_enabled: true,
    });
    verifiedAdminToken = await signSessionToken({
      sub: admin.id,
      username: admin.username,
      email: admin.email,
      role: "ADMIN",
      displayName: admin.display_name,
      teamId: null,
      twoFactorVerified: true,
    });
    unverifiedAdminToken = await signSessionToken({
      sub: admin.id,
      username: admin.username,
      email: admin.email,
      role: "ADMIN",
      displayName: admin.display_name,
      teamId: null,
      twoFactorVerified: false,
    });

    const user = await createUser({
      username: "db_user",
      email: "db_user@example.test",
      password_hash: await hashPassword("DbUser#2026"),
      role: "USER",
      display_name: "Regular User",
    });
    userToken = await signSessionToken({
      sub: user.id,
      username: user.username,
      email: user.email,
      role: "USER",
      displayName: user.display_name,
      teamId: null,
      twoFactorVerified: false,
    });

    const ctrl = await createUser({
      username: "db_ctrl",
      email: "db_ctrl@example.test",
      password_hash: await hashPassword("DbCtrl#2026"),
      role: "CONTROLLER",
      display_name: "Match Controller",
    });
    controllerToken = await signSessionToken({
      sub: ctrl.id,
      username: ctrl.username,
      email: ctrl.email,
      role: "CONTROLLER",
      displayName: ctrl.display_name,
      teamId: null,
      twoFactorVerified: false,
    });

    const team = await createTeam({
      name: "Inspector Test XI",
      short_code: "ITX",
      purse_limit: 10_000_000,
    });
    await createPlayer({
      name: "Inspector Test Player",
      role: "BATTER",
      team_id: team.id,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
    });
  });

  beforeEach(() => {
    cookieJar.clear();
  });

  afterAll(async () => {
    resetLocalStoreCacheForTests();
    await fs.rm(TEST_STORE_PATH, { force: true });
  });

  it("blocks unauthenticated (401), non-admin (403), and unverified admin (403) callers", async () => {
    const req = () => new NextRequest("https://cricscore.test/api/admin/database?table=users");

    expect((await adminDatabaseGet(req())).status).toBe(401);

    cookieJar.set(SESSION_COOKIE_NAME, userToken);
    expect((await adminDatabaseGet(req())).status).toBe(403);

    cookieJar.set(SESSION_COOKIE_NAME, controllerToken);
    expect((await adminDatabaseGet(req())).status).toBe(403);

    cookieJar.set(SESSION_COOKIE_NAME, unverifiedAdminToken);
    expect((await adminDatabaseGet(req())).status).toBe(403);
  });

  it("rejects arbitrary or non-allowlisted table names with 400", async () => {
    cookieJar.set(SESSION_COOKIE_NAME, verifiedAdminToken);
    const badRes = await adminDatabaseGet(
      new NextRequest("https://cricscore.test/api/admin/database?table=pg_shadow")
    );
    expect(badRes.status).toBe(400);
  });

  it("returns all 7 table counts, player-photos bucket check, and scrubs password_hash/two_fa_secret/totp_secret", async () => {
    cookieJar.set(SESSION_COOKIE_NAME, verifiedAdminToken);

    const res = await adminDatabaseGet(
      new NextRequest("https://cricscore.test/api/admin/database?table=users&limit=10")
    );
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.readOnly).toBe(true);
    expect(json.storage.bucket).toBe("player-photos");
    expect(json.tableCounts.map((t: { table: string }) => t.table)).toEqual(
      Array.from(INSPECTABLE_TABLES)
    );
    expect(json.tableCounts.find((t: { table: string }) => t.table === "users").count).toBe(3);
    expect(json.tableCounts.find((t: { table: string }) => t.table === "teams").count).toBe(1);
    expect(json.tableCounts.find((t: { table: string }) => t.table === "players").count).toBe(1);

    // Ensure sensitive columns are strictly absent from both columns metadata and row objects
    expect(json.columns).not.toContain("password_hash");
    expect(json.columns).not.toContain("two_fa_secret");
    expect(json.columns).not.toContain("totp_secret");

    for (const row of json.rows as Record<string, unknown>[]) {
      expect("password_hash" in row).toBe(false);
      expect("two_fa_secret" in row).toBe(false);
      expect("totp_secret" in row).toBe(false);
    }

    // Defensive scrubber unit assertion
    const scrubbed = scrubSensitiveRow({
      id: "123",
      username: "admin",
      password_hash: "$2b$12$secret",
      two_fa_secret: "SECRET",
      totp_secret: "SECRET",
    });
    expect(scrubbed).toEqual({ id: "123", username: "admin" });
  });
});
