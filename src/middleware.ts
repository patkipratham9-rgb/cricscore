import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/security/jwt";
import { GATE_COOKIE } from "@/lib/security/envelope";
import type { UserRole } from "@/types";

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
  // 5. PAGE ROUTES: RBAC + GATE COOKIE ISSUANCE
  // ---------------------------------------------------------------------------
  const pageRule = matchPageRule(pathname);
  if (pageRule) {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!token) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", "auth_required");
      return ensureGateCookie(request, NextResponse.redirect(loginUrl));
    }

    const session = await verifySessionToken(token);
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", "session_expired");
      return ensureGateCookie(request, NextResponse.redirect(loginUrl));
    }

    if (
      session.role === "ADMIN" &&
      pageRule.requireAdmin2FA &&
      !session.twoFactorVerified
    ) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      loginUrl.searchParams.set("reason", "admin_2fa_required");
      return ensureGateCookie(request, NextResponse.redirect(loginUrl));
    }

    if (!pageRule.roles.includes(session.role)) {
      const dashboardUrl = new URL("/dashboard", request.url);
      return ensureGateCookie(request, NextResponse.redirect(dashboardUrl));
    }
  }

  return ensureGateCookie(request, NextResponse.next());
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon|apple-icon|opengraph-image|robots.txt|sitemap.xml).*)",
  ],
};
