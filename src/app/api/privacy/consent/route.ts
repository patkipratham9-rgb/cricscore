import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  COOKIE_CONSENT_MAX_AGE_SECONDS,
  COOKIE_CONSENT_NAME,
  DEFAULT_COOKIE_CONSENT,
  parseCookieConsent,
  serializeCookieConsent,
  type CookieConsentState,
} from "@/lib/cookie-consent";
import { shouldUseSecureCookie } from "@/lib/security/jwt";

const consentPayloadSchema = z.object({
  preferences: z.boolean(),
  analytics: z.boolean(),
});

export async function GET() {
  const cookieStore = await cookies();
  const existing = parseCookieConsent(cookieStore.get(COOKIE_CONSENT_NAME)?.value);
  return NextResponse.json(
    {
      consented: existing !== null,
      consent: existing ?? DEFAULT_COOKIE_CONSENT,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = consentPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid cookie consent preferences." },
        { status: 400 }
      );
    }

    const nextConsent: CookieConsentState = {
      essential: true,
      preferences: parsed.data.preferences,
      analytics: parsed.data.analytics,
      updatedAt: new Date().toISOString(),
    };

    const response = NextResponse.json(
      { ok: true, consented: true, consent: nextConsent },
      { headers: { "Cache-Control": "no-store" } }
    );

    // Store consent state in an HttpOnly, SameSite=Lax, Secure cookie
    response.cookies.set(COOKIE_CONSENT_NAME, serializeCookieConsent(nextConsent), {
      httpOnly: true,
      sameSite: "lax",
      secure: shouldUseSecureCookie(request.url),
      path: "/",
      maxAge: COOKIE_CONSENT_MAX_AGE_SECONDS,
    });

    return response;
  } catch {
    return NextResponse.json(
      { error: "Failed to save cookie preferences." },
      { status: 400 }
    );
  }
}
