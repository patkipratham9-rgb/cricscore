import { NextResponse, type NextRequest } from "next/server";
import { clearAuthCookies, shouldUseSecureCookie } from "@/lib/security/jwt";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
  } catch {
    // Proceed to clear local session cookies even if upstream Supabase signOut fails
  }

  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
  clearAuthCookies(response, request.url);

  // Explicitly expire any Supabase SSR auth cookies present on the request
  const secure = shouldUseSecureCookie(request.url);
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      response.cookies.set(cookie.name, "", {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
    }
  }

  return response;
}
