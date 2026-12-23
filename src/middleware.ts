import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  attachRefreshCookie,
  attachSessionCapCookie,
  attachSessionCookie,
  clearAuthCookies,
  clearGuestFirstSeenCookie,
  createSessionCapBounds,
  getRemainingCapSeconds,
  REFRESH_COOKIE_NAME,
  SESSION_CAP_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_HARD_CAP_MS,
  signRefreshToken,
  signSessionCapToken,
  signSessionToken,
  verifyRefreshToken,
  verifySessionCapToken,
  verifySessionToken,
} from "@/lib/security/jwt";
import {
  GUEST_FIRST_SEEN_COOKIE,
  isGuestPromptExcludedPath,
  parseGuestFirstSeenMs,
} from "@/lib/guest-session";
import { GATE_COOKIE } from "@/lib/security/envelope";
import { supabaseUserToSessionPayload } from "@/lib/supabase/rbac";
import type { SessionPayload, UserRole } from "@/types";

interface RouteRule {
  prefix: string;
  roles: UserRole[];
  requireAdmin2FA?: boolean;
}

const PROTECTED_PAGE_ROUTES: RouteRule[] = [
  { prefix: "/admin", roles: ["ADMIN"], requireAdmin2FA: true },
  { prefix: "/team", roles: ["TEAM", "ADMIN"], requireAdmin2FA: true },
  { prefix: "/controller", roles: ["CONTROLLER", "ADMIN"], requireAdmin2FA: true },
  { prefix: "/auction", roles: ["CONTROLLER", "ADMIN"], requireAdmin2FA: true },
  { prefix: "/register-player", roles: ["USER", "TEAM", "CONTROLLER", "ADMIN"], requireAdmin2FA: true },
  { prefix: "/account", roles: ["USER", "TEAM", "CONTROLLER", "ADMIN"], requireAdmin2FA: true },
];

// Common vulnerability scanner / recon probe paths -> immediate stealth 404
const BLOCKED_PROBE_REGEX =
  /^\/(\.env|\.git|\.svn|\.hg|\.htaccess|\.DS_Store|wp-admin|wp-login|wp-content|xmlrpc\.php|phpmyadmin|pma|adminer|graphql|graphiql|swagger|openapi|api-docs|v1\/|v2\/|actuator|server-status|server-info|cgi-bin|config\.json|package\.json|backup|dump\.sql|schema\.sql|_x($|\/)|_rt($|\/))/i;

// Known automated attack & reconnaissance scanners -> immediate stealth 404
const BLOCKED_SCANNER_UA_REGEX =
  /(sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|ffuf|nuclei|burpsuite|acunetix|nessus|wpscan|wfuzz|havij|netsparker|appscan|hydra|metasploit)/i;

// Edge-local sliding-window IP rate limiter
const edgeRateBuckets = new Map<string, { count: number; resetAt: number }>();
const EDGE_RATE_WINDOW_MS = 60_000;
const EDGE_RATE_MAX_REQUESTS = 260;

function checkEdgeRateLimit(ip: string): boolean {
  const now = Date.now();
  if (edgeRateBuckets.size > 4000) {
    for (const [k, v] of edgeRateBuckets.entries()) {
      if (v.resetAt <= now) edgeRateBuckets.delete(k);
    }
  }
  const bucket = edgeRateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    edgeRateBuckets.set(ip, { count: 1, resetAt: now + EDGE_RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= EDGE_RATE_MAX_REQUESTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function extractClientIp(request: NextRequest): string {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function matchPageRule(pathname: string): RouteRule | null {
  // /auction/live is the dedicated spectator & registered-player auction room
  if (pathname === "/auction/live" || pathname.startsWith("/auction/live/")) {
    return null;
  }
  for (const rule of PROTECTED_PAGE_ROUTES) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      return rule;
    }
  }
  return null;
}

function stealthNotFound(): NextResponse {
  return NextResponse.json(
    { error: "Not Found" },
    {
      status: 404,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    }
  );
}

function generateGateToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeHost(raw: string | null): string {
  if (!raw) return "";
  return raw
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:(80|443)$/, "");
}

function isAllowedHostUrl(request: NextRequest, urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const targetHost = normalizeHost(parsed.host);
    const reqHost = normalizeHost(request.headers.get("host"));
    const fwdHost = normalizeHost(request.headers.get("x-forwarded-host"));
    if (!targetHost) return false;
    return targetHost === reqHost || (Boolean(fwdHost) && targetHost === fwdHost);
  } catch {
    return false;
  }
}

function isHttpsRequest(request: NextRequest): boolean {
  return (
    request.nextUrl.protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https"
  );
}

function ensureGateCookie(request: NextRequest, response: NextResponse): NextResponse {
  const existing = request.cookies.get(GATE_COOKIE)?.value;
  if (!existing || existing.length < 16) {
    response.cookies.set(GATE_COOKIE, generateGateToken(), {
      httpOnly: false,
      secure: isHttpsRequest(request),
      sameSite: "strict",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
  }
  return response;
}

function verifySameOriginGateway(request: NextRequest): boolean {
  const fetchDest = request.headers.get("sec-fetch-dest") || "";
  const fetchSite = request.headers.get("sec-fetch-site") || "";
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const gateCookie = request.cookies.get(GATE_COOKIE)?.value || "";

  if (
    fetchDest === "document" ||
    fetchDest === "iframe" ||
    fetchDest === "object" ||
    fetchDest === "embed"
  ) {
    return false;
  }
  if (fetchSite && fetchSite !== "same-origin") {
    return false;
  }
  if (origin && !isAllowedHostUrl(request, origin)) {
    return false;
  }
  if (referer && !isAllowedHostUrl(request, referer)) {
    return false;
  }
  if (
    request.method !== "GET" &&
    fetchSite !== "same-origin" &&
    !origin &&
    !referer
  ) {
    return false;
  }
  if (gateCookie.length < 16) {
    return false;
  }
  return true;
}

function resolveSupabaseEdgeConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (
    !url ||
    !anonKey ||
    url.includes("your-project-id") ||
    anonKey.includes("your-supabase")
  ) {
    return null;
  }
  return { url, anonKey };
}

interface PendingCookie {
  name: string;
  value: string;
  options?: Record<string, unknown>;
}

function clearAllSessionCookiesOnResponse(
  request: NextRequest,
  target: NextResponse
): NextResponse {
  clearAuthCookies(target, request.url);
  const secure = isHttpsRequest(request);
  for (const c of request.cookies.getAll()) {
    if (c.name.startsWith("sb-")) {
      target.cookies.set(c.name, "", {
        httpOnly: true,
        secure,
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
    }
  }
  return target;
}

function ensureGuestFirstSeenCookie(
  request: NextRequest,
  response: NextResponse,
  isAuthenticated: boolean
): NextResponse {
  const existingRaw = request.cookies.get(GUEST_FIRST_SEEN_COOKIE)?.value;
  if (isAuthenticated) {
    if (existingRaw) {
      clearGuestFirstSeenCookie(response, request.url);
    }
    return response;
  }

  if (isGuestPromptExcludedPath(request.nextUrl.pathname)) {
    return response;
  }

  if (parseGuestFirstSeenMs(existingRaw) === null) {
    response.cookies.set(GUEST_FIRST_SEEN_COOKIE, String(Date.now()), {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
  }
  return response;
}

/**
 * Refreshes expired Supabase SSR access tokens within the 48-hour hard cap
 * and cryptographically verifies the user server-side via `supabase.auth.getUser()`
 * (never `getSession()`).
 *
 * - Enforces the 48-hour absolute hard cap (`capExpired` / `user.last_sign_in_at + 48h`):
 *   once expired, calls `supabase.auth.signOut()` and never rotates past 48h.
 * - Preserves stricter Admin policy on `/admin/**`: never silently refreshes expired
 *   admin access tokens.
 */
async function refreshSupabaseSession(
  request: NextRequest,
  isAdminRoute: boolean,
  capExpired: boolean
): Promise<{
  response: NextResponse;
  supabaseSession: SessionPayload | null;
  pendingCookies: PendingCookie[];
  hardCapExpired: boolean;
}> {
  let response = NextResponse.next({ request });
  const pendingCookies: PendingCookie[] = [];

  const cfg = resolveSupabaseEdgeConfig();
  if (!cfg) {
    return {
      response,
      supabaseSession: null,
      pendingCookies,
      hardCapExpired: capExpired,
    };
  }

  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-"));
  const isProtected = matchPageRule(request.nextUrl.pathname) !== null;
  if (!hasSupabaseCookie && !isProtected) {
    return {
      response,
      supabaseSession: null,
      pendingCookies,
      hardCapExpired: capExpired,
    };
  }

  const secure = isHttpsRequest(request);
  let attemptedAdminRefresh = false;

  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        if (isAdminRoute || capExpired) {
          // Strict Admin policy & 48h cap: never silently persist refreshed tokens
          attemptedAdminRefresh = true;
          return;
        }
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        pendingCookies.length = 0;
        for (const { name, value, options } of cookiesToSet) {
          pendingCookies.push({ name, value, options });
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            sameSite: "strict",
            secure,
          });
        }
      },
    },
  });

  if (capExpired) {
    if (hasSupabaseCookie) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    return {
      response,
      supabaseSession: null,
      pendingCookies: [],
      hardCapExpired: true,
    };
  }

  try {
    // Always verify server-side with getUser() (never trust getSession() cookie data directly)
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user || attemptedAdminRefresh) {
      return {
        response,
        supabaseSession: null,
        pendingCookies,
        hardCapExpired: false,
      };
    }

    // Fallback 48-hour hard cap check on Supabase last_sign_in_at
    const lastSignInMs = user.last_sign_in_at ? Date.parse(user.last_sign_in_at) : NaN;
    if (
      Number.isFinite(lastSignInMs) &&
      Date.now() >= lastSignInMs + SESSION_HARD_CAP_MS
    ) {
      await supabase.auth.signOut().catch(() => undefined);
      return {
        response,
        supabaseSession: null,
        pendingCookies: [],
        hardCapExpired: true,
      };
    }

    const mapped = supabaseUserToSessionPayload(user);
    if (Number.isFinite(lastSignInMs)) {
      mapped.sessionStartedAt = lastSignInMs;
      mapped.sessionExpiresAt = lastSignInMs + SESSION_HARD_CAP_MS;
    }

    return {
      response,
      supabaseSession: mapped,
      pendingCookies,
      hardCapExpired: false,
    };
  } catch {
    return {
      response,
      supabaseSession: null,
      pendingCookies,
      hardCapExpired: false,
    };
  }
}

function applyPendingCookies(
  request: NextRequest,
  target: NextResponse,
  pendingCookies: PendingCookie[]
): NextResponse {
  const secure = isHttpsRequest(request);
  for (const { name, value, options } of pendingCookies) {
    target.cookies.set(name, value, {
      ...options,
      httpOnly: true,
      sameSite: "strict",
      secure,
    });
  }
  return target;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ---------------------------------------------------------------------------
  // 0. RECON, SOURCE-MAP & AUTOMATED SCANNER DEFENSE
  // ---------------------------------------------------------------------------
  const ua = request.headers.get("user-agent") || "";
  if (
    BLOCKED_SCANNER_UA_REGEX.test(ua) ||
    BLOCKED_PROBE_REGEX.test(pathname) ||
    pathname.endsWith(".map") ||
    pathname.endsWith(".sql") ||
    pathname.endsWith(".bak")
  ) {
    return stealthNotFound();
  }

  // ---------------------------------------------------------------------------
  // 1. CLOAK ALL DIRECT /api/* ACCESS (stealth 404 on every direct /api/* call)
  // ---------------------------------------------------------------------------
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    const isMediaGet =
      request.method === "GET" &&
      (pathname.startsWith("/api/uploads/player-photo/") ||
        pathname.startsWith("/api/uploads/team-logo/"));

    if (isMediaGet) {
      const fetchDest = request.headers.get("sec-fetch-dest") || "";
      const fetchSite = request.headers.get("sec-fetch-site") || "";
      const referer = request.headers.get("referer");
      const sameOrigin =
        fetchSite === "same-origin" ||
        (Boolean(referer) && isAllowedHostUrl(request, referer!));

      if (fetchDest === "image" && sameOrigin) {
        const res = NextResponse.next();
        res.headers.set("X-Robots-Tag", "noindex, nofollow");
        return res;
      }
    }

    return stealthNotFound();
  }

  // ---------------------------------------------------------------------------
  // 2. OPAQUE MEDIA GATEWAY (/m/p/:file, /m/t/:file direct; /_m/* legacy)
  // ---------------------------------------------------------------------------
  if (pathname.startsWith("/m/")) {
    if (request.method !== "GET") return stealthNotFound();
    const fetchDest = request.headers.get("sec-fetch-dest") || "";
    const fetchSite = request.headers.get("sec-fetch-site") || "";
    const referer = request.headers.get("referer");

    if (fetchDest && fetchDest !== "image") return stealthNotFound();
    if (fetchSite && fetchSite !== "same-origin") return stealthNotFound();
    if (referer && !isAllowedHostUrl(request, referer)) return stealthNotFound();

    const parts = pathname.split("/").filter(Boolean);
    if (parts.length !== 3 || (parts[1] !== "p" && parts[1] !== "t")) {
      return stealthNotFound();
    }
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(parts[2])) return stealthNotFound();

    const res = NextResponse.next();
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }

  if (pathname.startsWith("/_m/")) {
    if (request.method !== "GET") return stealthNotFound();
    const fetchDest = request.headers.get("sec-fetch-dest") || "";
    const fetchSite = request.headers.get("sec-fetch-site") || "";
    const referer = request.headers.get("referer");

    if (fetchDest && fetchDest !== "image") return stealthNotFound();
    if (fetchSite && fetchSite !== "same-origin") return stealthNotFound();
    if (referer && !isAllowedHostUrl(request, referer)) return stealthNotFound();

    const parts = pathname.split("/").filter(Boolean);
    if (parts.length !== 3) return stealthNotFound();
    const bucket = parts[1];
    const file = parts[2];
    if (!/^[a-zA-Z0-9._-]{1,120}$/.test(file)) return stealthNotFound();

    const target =
      bucket === "p"
        ? `/api/uploads/player-photo/${file}`
        : bucket === "t"
          ? `/api/uploads/team-logo/${file}`
          : null;

    if (!target) return stealthNotFound();

    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = target;
    const res = NextResponse.rewrite(rewriteUrl);
    res.headers.set("X-Robots-Tag", "noindex, nofollow");
    return res;
  }

  // ---------------------------------------------------------------------------
  // 3. OPAQUE REALTIME SSE GATEWAY (GET /x/s -> direct handler, no rewrite header)
  // ---------------------------------------------------------------------------
  if (pathname === "/x/s" || pathname === "/_s") {
    if (request.method !== "GET") return stealthNotFound();
    const clientIp = extractClientIp(request);
    if (!checkEdgeRateLimit(`rt:${clientIp}`)) return stealthNotFound();
    if (!verifySameOriginGateway(request)) return stealthNotFound();

    if (pathname === "/x/s") {
      const res = NextResponse.next();
      res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return res;
    }

    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = "/api/realtime/stream";
    const res = NextResponse.rewrite(rewriteUrl);
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    return res;
  }

  // ---------------------------------------------------------------------------
  // 4. SINGLE UNIFIED SEALED RPC GATEWAY (POST /x/g -> direct, no rewrite header)
  // & SIGNED MULTIPART UPLOAD GATEWAY (POST /x/u -> direct, no rewrite header)
  // ---------------------------------------------------------------------------
  if (
    pathname === "/x/g" ||
    pathname === "/x/u" ||
    pathname === "/_g" ||
    pathname === "/_u"
  ) {
    if (request.method !== "POST") return stealthNotFound();
    const clientIp = extractClientIp(request);
    if (!checkEdgeRateLimit(`gw:${clientIp}`)) {
      return NextResponse.json(
        { error: "Too many requests." },
        {
          status: 429,
          headers: {
            "Retry-After": "60",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex, nofollow, noarchive",
          },
        }
      );
    }
    if (!verifySameOriginGateway(request)) return stealthNotFound();

    if (pathname === "/x/g" || pathname === "/x/u") {
      const res = NextResponse.next();
      res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
      res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return res;
    }

    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = pathname === "/_g" ? "/api/gw" : "/api/up";
    const res = NextResponse.rewrite(rewriteUrl);
    res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    return res;
  }

  // ---------------------------------------------------------------------------
  // 5. PAGE ROUTES: 48-HOUR HARD CAP + ROLE-DIFFERENTIATED REFRESH + RBAC + GUEST TRACKING
  // ---------------------------------------------------------------------------
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const rawCapCookie = request.cookies.get(SESSION_CAP_COOKIE_NAME)?.value;
  const verifiedCap = rawCapCookie ? await verifySessionCapToken(rawCapCookie) : null;
  const capCookieExpired = Boolean(rawCapCookie && !verifiedCap);

  const { response, supabaseSession, pendingCookies, hardCapExpired } =
    await refreshSupabaseSession(request, isAdminRoute, capCookieExpired);

  // Seamless rotating refresh for standard (non-ADMIN) users ONLY within the 48-hour hard cap
  let rotatedAccessToken: string | null = null;
  let rotatedRefreshToken: string | null = null;
  let rotatedRole: UserRole | null = null;
  let rotatedCapRemainingSec: number | undefined;
  let customSession: SessionPayload | null = null;
  let failureReason = hardCapExpired ? "session_expired" : "auth_required";
  let sessionExpiredNow = hardCapExpired;

  if (!supabaseSession && !hardCapExpired) {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      customSession = await verifySessionToken(token);
      if (!customSession) {
        failureReason = "session_expired";
      }
    }

    // Standard users (USER / TEAM / CONTROLLER) seamlessly refresh via rotating refresh token
    // strictly inside the 48-hour hard cap; ADMIN sessions are access-token-only.
    if (!customSession && !isAdminRoute) {
      const refreshCookie = request.cookies.get(REFRESH_COOKIE_NAME)?.value;
      if (refreshCookie) {
        const refreshed = await verifyRefreshToken(refreshCookie);
        if (refreshed && refreshed.role !== "ADMIN") {
          const capExp =
            verifiedCap && verifiedCap.sub === refreshed.sub
              ? verifiedCap.sessionExpiresAt
              : refreshed.sessionExpiresAt;
          const remSec = getRemainingCapSeconds(capExp);
          if (remSec > 0) {
            const capBounds = {
              sessionStartedAt:
                verifiedCap?.sessionStartedAt ?? refreshed.sessionStartedAt,
              sessionExpiresAt: capExp,
            };
            customSession = { ...refreshed, ...capBounds };
            rotatedAccessToken = await signSessionToken(customSession);
            rotatedRefreshToken = await signRefreshToken(customSession, capBounds);
            rotatedRole = refreshed.role;
            rotatedCapRemainingSec = remSec;
          } else {
            failureReason = "session_expired";
            sessionExpiredNow = true;
          }
        } else {
          failureReason = "session_expired";
          sessionExpiredNow = true;
        }
      }
    }
  }

  const activeSession: SessionPayload | null = supabaseSession ?? customSession;

  // If a previously authenticated session just crossed the 48-hour hard cap,
  // revoke cookies immediately and redirect non-auth page requests to /login?reason=session_expired
  if (sessionExpiredNow && !activeSession) {
    if (!isGuestPromptExcludedPath(pathname)) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("reason", "session_expired");
      loginUrl.searchParams.set("next", pathname);
      const redirectRes = clearAllSessionCookiesOnResponse(
        request,
        NextResponse.redirect(loginUrl)
      );
      return ensureGateCookie(request, redirectRes);
    }
    clearAllSessionCookiesOnResponse(request, response);
  }

  const pageRule = matchPageRule(pathname);
  if (pageRule) {
    if (!activeSession) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", failureReason);
      const redirectRes = applyPendingCookies(
        request,
        NextResponse.redirect(loginUrl),
        pendingCookies
      );
      if (failureReason === "session_expired") {
        clearAllSessionCookiesOnResponse(request, redirectRes);
      }
      return ensureGateCookie(request, redirectRes);
    }

    if (
      activeSession.role === "ADMIN" &&
      pageRule.requireAdmin2FA &&
      !activeSession.twoFactorVerified
    ) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", "admin_2fa_required");
      const redirectRes = applyPendingCookies(
        request,
        NextResponse.redirect(loginUrl),
        pendingCookies
      );
      return ensureGateCookie(request, redirectRes);
    }

    if (!pageRule.roles.includes(activeSession.role)) {
      const dashboardUrl = new URL("/dashboard", request.url);
      const redirectRes = applyPendingCookies(
        request,
        NextResponse.redirect(dashboardUrl),
        pendingCookies
      );
      return ensureGateCookie(request, redirectRes);
    }
  }

  // Stamp a server-side 48-hour hard-cap cookie if a direct Supabase login did not set one yet
  if (supabaseSession && !verifiedCap && !rawCapCookie) {
    const capBounds = createSessionCapBounds(
      supabaseSession.role,
      supabaseSession.sessionStartedAt ?? Date.now()
    );
    const remSec = getRemainingCapSeconds(capBounds.sessionExpiresAt);
    if (remSec > 0) {
      const capToken = await signSessionCapToken({
        sub: supabaseSession.sub,
        role: supabaseSession.role,
        sessionStartedAt: capBounds.sessionStartedAt,
        sessionExpiresAt: capBounds.sessionExpiresAt,
      });
      attachSessionCapCookie(response, capToken, remSec, request.url);
    }
  }

  if (rotatedAccessToken && rotatedRefreshToken && rotatedRole) {
    attachSessionCookie(
      response,
      rotatedAccessToken,
      request.url,
      rotatedRole,
      rotatedCapRemainingSec
    );
    attachRefreshCookie(
      response,
      rotatedRefreshToken,
      request.url,
      rotatedCapRemainingSec
    );
  }

  ensureGuestFirstSeenCookie(request, response, Boolean(activeSession));
  return ensureGateCookie(request, response);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|robots.txt|sitemap.xml).*)",
  ],
};
