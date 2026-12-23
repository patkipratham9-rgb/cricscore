import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { User } from "@supabase/supabase-js";
import {
  extractAppMetadataRole,
  supabaseUserToSessionPayload,
} from "@/lib/supabase/rbac";

const mockGetUser = vi.fn();
const mockSignOut = vi.fn();
const mockCookieGet = vi.fn();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
    getAll: () => [],
    set: vi.fn(),
  })),
}));

vi.mock("@/lib/supabase/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase/server")>();
  return {
    ...actual,
    createClient: vi.fn(async () => ({
      auth: {
        getUser: mockGetUser,
        signOut: mockSignOut,
      },
    })),
  };
});

import { requireRole } from "@/lib/security/auth-guard";
import { POST as logoutPost } from "@/app/api/auth/logout/route";

describe("@supabase/ssr RBAC (app_metadata.role vs user_metadata)", () => {
  beforeEach(() => {
    mockGetUser.mockReset();
    mockSignOut.mockReset();
    mockCookieGet.mockReset();
    mockCookieGet.mockReturnValue(undefined);
  });

  it("extracts role strictly from app_metadata and ignores spoofed user_metadata", () => {
    const spoofedUser = {
      id: "u-spoof",
      email: "attacker@example.com",
      app_metadata: { role: "user" },
      user_metadata: { role: "ADMIN" },
    } as unknown as User;

    expect(extractAppMetadataRole(spoofedUser)).toBe("USER");
    const session = supabaseUserToSessionPayload(spoofedUser);
    expect(session.role).toBe("USER");

    const noAppRole = {
      id: "u-empty",
      email: "nobody@example.com",
      app_metadata: {},
      user_metadata: { role: "ADMIN" },
    } as unknown as User;
    expect(extractAppMetadataRole(noAppRole)).toBeNull();
    expect(supabaseUserToSessionPayload(noAppRole).role).toBe("USER");
  });

  it("returns 401 Unauthorized when supabase.auth.getUser() returns no user", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const guard = await requireRole(["ADMIN"]);
    expect("error" in guard).toBe(true);
    if ("error" in guard) {
      expect(guard.error.status).toBe(401);
    }
    expect(mockGetUser).toHaveBeenCalledTimes(1);
  });

  it("returns 403 Forbidden when app_metadata.role lacks permission even if user_metadata spoofs ADMIN", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "u-123",
          email: "fan@example.com",
          app_metadata: { role: "USER" },
          user_metadata: { role: "ADMIN" },
        },
      },
      error: null,
    });

    const guard = await requireRole(["ADMIN"]);
    expect("error" in guard).toBe(true);
    if ("error" in guard) {
      expect(guard.error.status).toBe(403);
    }
  });

  it("grants access when supabase.auth.getUser() returns verified app_metadata.role = ADMIN", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "u-admin-1",
          email: "admin@example.com",
          app_metadata: { role: "admin", two_factor_verified: true },
          user_metadata: {},
        },
      },
      error: null,
    });

    const guard = await requireRole(["ADMIN"]);
    expect("session" in guard).toBe(true);
    if ("session" in guard) {
      expect(guard.session.sub).toBe("u-admin-1");
      expect(guard.session.role).toBe("ADMIN");
    }
  });

  it("POST /api/auth/logout calls supabase.auth.signOut() and clears session & sb-* cookies", async () => {
    mockSignOut.mockResolvedValue({ error: null });

    const req = new NextRequest("https://cricscore.dev/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: "apex_session=oldjwt; sb-project-auth-token=oldtoken",
      },
    });
    const res = await logoutPost(req);
    expect(res.status).toBe(200);
    expect(mockSignOut).toHaveBeenCalledTimes(1);

    const setCookies = res.headers.getSetCookie().join("\n");
    expect(setCookies).toContain("apex_session=;");
    expect(setCookies).toContain("sb-project-auth-token=;");
    expect(setCookies).toContain("Max-Age=0");
    expect(setCookies).toContain("HttpOnly");
  });
});
