import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  COOKIE_CONSENT_NAME,
  parseCookieConsent,
  serializeCookieConsent,
} from "@/lib/cookie-consent";
import {
  calculateExactAge,
  isMinorAge,
  validateComplianceSubmission,
} from "@/lib/compliance";
import { POST as consentPost } from "@/app/api/privacy/consent/route";

const mockGetUser = vi.fn();
const mockSignOut = vi.fn();
const mockAdminDeleteUser = vi.fn();
const mockInsertLog = vi.fn();
const mockUpdateMatch = vi.fn();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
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
    getSupabaseServerClient: vi.fn(() => ({
      from: (table: string) => {
        if (table === "account_deletion_logs") {
          return { insert: mockInsertLog };
        }
        return {
          update: () => ({ eq: mockUpdateMatch }),
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
        };
      },
      auth: {
        admin: {
          deleteUser: mockAdminDeleteUser,
        },
      },
    })),
  };
});

import { POST as deleteAccountPost } from "@/app/api/account/delete/route";

describe("Cookie Consent Preferences & HttpOnly Cookie Storage", () => {
  it("serializes and parses cookie_consent values cleanly", () => {
    const raw = serializeCookieConsent({
      essential: true,
      preferences: true,
      analytics: false,
      updatedAt: "2026-12-23T12:00:00.000Z",
    });
    const parsed = parseCookieConsent(raw);
    expect(parsed).toEqual({
      essential: true,
      preferences: true,
      analytics: false,
      updatedAt: "2026-12-23T12:00:00.000Z",
    });
    expect(parseCookieConsent("malformed")).toBeNull();
  });

  it("POST /api/privacy/consent sets HttpOnly, SameSite=Lax, Secure cookie_consent", async () => {
    const req = new NextRequest("https://cricscore.dev/api/privacy/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: true, analytics: true }),
    });
    const res = await consentPost(req);
    expect(res.status).toBe(200);

    const cookie = res.cookies.get(COOKIE_CONSENT_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
    expect(cookie?.secure).toBe(true);
    const parsed = parseCookieConsent(cookie?.value);
    expect(parsed?.analytics).toBe(true);
    expect(parsed?.preferences).toBe(true);
  });
});

describe("Under-18 Age Gate & Terms Compliance Validator", () => {
  it("computes age accurately and enforces T&C + guardian consent for minors", () => {
    const minorYear = new Date().getFullYear() - 15;
    const adultYear = new Date().getFullYear() - 24;
    const minorDob = `${minorYear}-06-15`;
    const adultDob = `${adultYear}-06-15`;

    expect(calculateExactAge(minorDob)).toBeLessThan(18);
    expect(isMinorAge(minorDob)).toBe(true);
    expect(isMinorAge(adultDob)).toBe(false);

    // Rejects missing Terms acceptance
    const noTerms = validateComplianceSubmission({
      acceptedTerms: false,
      dateOfBirth: adultDob,
      requireAgeOrDob: true,
    });
    expect(noTerms.ok).toBe(false);

    // Rejects minor without guardian consent
    const minorNoConsent = validateComplianceSubmission({
      acceptedTerms: true,
      dateOfBirth: minorDob,
      guardianConsent: false,
      guardianEmail: "parent@example.com",
      requireAgeOrDob: true,
    });
    expect(minorNoConsent.ok).toBe(false);

    // Rejects minor without valid guardian email
    const minorBadEmail = validateComplianceSubmission({
      acceptedTerms: true,
      dateOfBirth: minorDob,
      guardianConsent: true,
      guardianEmail: "not-an-email",
      requireAgeOrDob: true,
    });
    expect(minorBadEmail.ok).toBe(false);

    // Accepts minor with T&C + guardian consent + valid guardian email
    const minorValid = validateComplianceSubmission({
      acceptedTerms: true,
      dateOfBirth: minorDob,
      guardianConsent: true,
      guardianEmail: "parent@example.com",
      requireAgeOrDob: true,
    });
    expect(minorValid.ok).toBe(true);
    if (minorValid.ok) {
      expect(minorValid.isMinor).toBe(true);
    }
  });
});

describe("Self-Service Account Deletion API (/api/account/delete)", () => {
  beforeEach(() => {
    mockGetUser.mockReset();
    mockSignOut.mockReset();
    mockAdminDeleteUser.mockReset();
    mockInsertLog.mockReset();
    mockUpdateMatch.mockReset();
    mockInsertLog.mockResolvedValue({ error: null });
    mockUpdateMatch.mockResolvedValue({ error: null });
    mockAdminDeleteUser.mockResolvedValue({ data: {}, error: null });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("returns 401 Unauthorized when caller is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const req = new NextRequest("https://cricscore.dev/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: "privacy_concerns",
        notes: "",
        confirmation: "DELETE",
      }),
    });
    const res = await deleteAccountPost(req);
    expect(res.status).toBe(401);
  });

  it("blocks ADMIN accounts from self-deletion with 403 Forbidden", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "admin-1",
          email: "01fe25bca104@kletech.ac.in",
          app_metadata: { role: "ADMIN" },
          user_metadata: {},
        },
      },
      error: null,
    });

    const req = new NextRequest("https://cricscore.dev/api/account/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: "other",
        notes: "",
        confirmation: "DELETE",
      }),
    });

    const res = await deleteAccountPost(req);
    expect(res.status).toBe(403);
    expect(mockAdminDeleteUser).not.toHaveBeenCalled();
    expect(mockInsertLog).not.toHaveBeenCalled();
  });

  it("logs anonymized exit reason (no PII), deletes user via admin API, and clears cookies", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "user-del-99",
          email: "leaving@example.com",
          app_metadata: { role: "USER" },
          user_metadata: {},
        },
      },
      error: null,
    });

    const req = new NextRequest("https://cricscore.dev/api/account/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: "apex_session=tok; sb-proj-auth-token=sbtok",
      },
      body: JSON.stringify({
        reason: "switching_accounts",
        notes: "Moving to a team account",
        confirmation: "DELETE",
      }),
    });

    const res = await deleteAccountPost(req);
    expect(res.status).toBe(200);

    // Anonymized log contains zero email/username/user_id PII
    expect(mockInsertLog).toHaveBeenCalledTimes(1);
    const logged = mockInsertLog.mock.calls[0][0] as Record<string, unknown>;
    expect(logged.reason).toBe("switching_accounts");
    expect(logged.role).toBe("USER");
    expect(logged.email).toBeUndefined();
    expect(logged.user_id).toBeUndefined();

    // Service-role auth admin delete + signOut called
    expect(mockAdminDeleteUser).toHaveBeenCalledWith("user-del-99");
    expect(mockSignOut).toHaveBeenCalledTimes(1);

    const setCookies = res.headers.getSetCookie().join("\n");
    expect(setCookies).toContain("apex_session=;");
    expect(setCookies).toContain("sb-proj-auth-token=;");
    expect(setCookies).toContain("Max-Age=0");
  });
});
