import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  attachRefreshCookie,
  attachSessionCookie,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signRefreshToken,
  signSessionToken,
  verifyRefreshToken,
  verifySessionToken,
} from "@/lib/security/jwt";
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

/**
 * Refreshes expired Supabase SSR access tokens using the refresh token cookie
 * and cryptographically verifies the user server-side via `supabase.auth.getUser()`
 * (never `getSession()`).
 *
 * When `isAdminRoute` is true (`/admin/**`), silent auto-refresh is strictly disabled:
 * if Supabase attempts to refresh an expired access token, the session is treated as
 * expired so the admin must explicitly re-authenticate.
 */
async function refreshSupabaseSession(
  request: NextRequest,
  isAdminRoute: boolean
): Promise<{
  response: NextResponse;
  supabaseSession: SessionPayload | null;
  pendingCookies: PendingCookie[];
}> {
  let response = NextResponse.next({ request });
  const pendingCookies: PendingCookie[] = [];

  const cfg = resolveSupabaseEdgeConfig();
  if (!cfg) {
    return { response, supabaseSession: null, pendingCookies };
  }

  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-"));
  const isProtected = matchPageRule(request.nextUrl.pathname) !== null;
  if (!hasSupabaseCookie && !isProtected) {
    return { response, supabaseSession: null, pendingCookies };
  }

  const secure = isHttpsRequest(request);
  let attemptedAdminRefresh = false;

  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        if (isAdminRoute) {
          // Strict Admin policy: never silently persist refreshed tokens on /admin/**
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

  try {
    // Always verify server-side with getUser() (never trust getSession() cookie data directly)
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user || attemptedAdminRefresh) {
      return { response, supabaseSession: null, pendingCookies };
    }

    return {
      response,
      supabaseSession: supabaseUserToSessionPayload(user),
      pendingCookies,
    };
  } catch {
    return { response, supabaseSession: null, pendingCookies };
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
  // 5. PAGE ROUTES: ROLE-DIFFERENTIATED TOKEN REFRESH + RBAC + GATE COOKIE
  // ---------------------------------------------------------------------------
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const { response, supabaseSession, pendingCookies } =
    await refreshSupabaseSession(request, isAdminRoute);

  // Seamless rotating refresh for standard (non-ADMIN) users when 1h access JWT expired
  let rotatedAccessToken: string | null = null;
  let rotatedRefreshToken: string | null = null;
  let rotatedRole: UserRole | null = null;
  let customSession: SessionPayload | null = null;
  let failureReason = "auth_required";

  if (!supabaseSession) {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      customSession = await verifySessionToken(token);
      if (!customSession) {
        failureReason = "session_expired";
      }
    }

    // Standard users (USER / TEAM / CONTROLLER) seamlessly refresh via rotating refresh token;
    // ADMIN sessions are strictly access-token-only and NEVER auto-refresh on /admin/**.
    if (!customSession && !isAdminRoute) {
      const refreshCookie = request.cookies.get(REFRESH_COOKIE_NAME)?.value;
      if (refreshCookie) {
        const refreshed = await verifyRefreshToken(refreshCookie);
        if (refreshed && refreshed.role !== "ADMIN") {
          customSession = refreshed;
          rotatedAccessToken = await signSessionToken(refreshed);
          rotatedRefreshToken = await signRefreshToken(refreshed);
          rotatedRole = refreshed.role;
        }
      }
    }
  }

  const pageRule = matchPageRule(pathname);
  if (pageRule) {
    const session: SessionPayload | null = supabaseSession ?? customSession;

    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", failureReason);
      const redirectRes = applyPendingCookies(
        request,
        NextResponse.redirect(loginUrl),
        pendingCookies
      );
      return ensureGateCookie(request, redirectRes);
    }

    if (
      session.role === "ADMIN" &&
      pageRule.requireAdmin2FA &&
      !session.twoFactorVerified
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

    if (!pageRule.roles.includes(session.role)) {
      const dashboardUrl = new URL("/dashboard", request.url);
      const redirectRes = applyPendingCookies(
        request,
        NextResponse.redirect(dashboardUrl),
        pendingCookies
      );
      return ensureGateCookie(request, redirectRes);
    }
  }

  if (rotatedAccessToken && rotatedRefreshToken && rotatedRole) {
    attachSessionCookie(response, rotatedAccessToken, request.url, rotatedRole);
    attachRefreshCookie(response, rotatedRefreshToken, request.url);
  }

  return ensureGateCookie(request, response);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|robots.txt|sitemap.xml).*)",
  ],
};
