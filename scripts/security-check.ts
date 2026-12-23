import fs from "fs";
import path from "path";

interface SecurityFinding {
  severity: "ERROR" | "WARN";
  category: "SECRETS" | "ROUTE_AUTH" | "COOKIES" | "CRYPTO_RLS";
  file: string;
  line?: number;
  message: string;
}

const ROOT = process.cwd();
const findings: SecurityFinding[] = [];

const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".local-data",
  ".cloudflare",
  ".vinext",
  ".wrangler",
  ".agents",
  "dist",
  "out",
  "hackfest",
  "DevOps",
]);

function walkFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function rel(filePath: string): string {
  return path.relative(ROOT, filePath).split(path.sep).join("/");
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split("\n").length;
}

/* =========================================================================
   CHECK 1: HARDCODED SECRETS & CLIENT-SIDE SECRET EXPOSURE
   ========================================================================= */
function scanForHardcodedSecrets(): number {
  const targetFiles = walkFiles(ROOT, (f) => {
    const r = rel(f);
    if (r === "package-lock.json" || r.startsWith("tests/")) return false;
    return /\.(ts|tsx|js|mjs|cjs|json|sql|md|html|yml|yaml)$/.test(f);
  });

  const secretPatterns: Array<{ name: string; regex: RegExp; allow?: (match: string, file: string) => boolean }> = [
    {
      name: "AWS Access Key ID",
      regex: /\bAKIA[0-9A-Z]{16}\b/g,
    },
    {
      name: "Private Key PEM Block",
      regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g,
    },
    {
      name: "GitHub Personal Access Token",
      regex: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    },
    {
      name: "Stripe Live Secret Key",
      regex: /\bsk_live_[0-9A-Za-z]{16,}\b/g,
    },
    {
      name: "Hardcoded JWT / Supabase Service Key Literal",
      regex: /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g,
    },
    {
      name: "Hardcoded Production Turnstile Secret",
      regex: /TURNSTILE_SECRET_KEY\s*[:=]\s*["']?0x[0-9A-Za-z_-]{16,}/g,
    },
    {
      name: "Hardcoded Supabase Service Role Assignment",
      regex: /SUPABASE_SERVICE_ROLE_KEY\s*=\s*["']?(?!your-supabase)[A-Za-z0-9._-]{32,}/g,
    },
    {
      name: "Server Secret Exposed via NEXT_PUBLIC_ Prefix",
      regex: /\bNEXT_PUBLIC_(?:JWT_SECRET|SUPABASE_SERVICE_ROLE_KEY|TURNSTILE_SECRET_KEY)\b/g,
    },
    {
      name: "Hardcoded Seed Admin/Team/Controller Credential or Static TOTP Secret",
      regex: /\b(?:Admin@Apex2026!|TeamMS@2026!|Ctrl@2026!|JBSWY3DPEHPK3PXP)\b/g,
    },
  ];

  for (const file of targetFiles) {
    const r = rel(file);
    if (r === "scripts/security-check.ts") continue;
    const content = fs.readFileSync(file, "utf8");

    for (const rule of secretPatterns) {
      rule.regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.regex.exec(content)) !== null) {
        if (rule.allow?.(match[0], r)) continue;
        findings.push({
          severity: "ERROR",
          category: "SECRETS",
          file: r,
          line: lineOf(content, match.index),
          message: `Potential hardcoded secret (${rule.name}).`,
        });
      }
    }

    // Ensure client components never reference server-only secrets
    const isClientComponent = /^\s*["']use client["']/.test(content);
    if (isClientComponent) {
      const serverEnvRef = /\bprocess\.env\.(JWT_SECRET|SUPABASE_SERVICE_ROLE_KEY|TURNSTILE_SECRET_KEY)\b/g;
      let m: RegExpExecArray | null;
      while ((m = serverEnvRef.exec(content)) !== null) {
        findings.push({
          severity: "ERROR",
          category: "SECRETS",
          file: r,
          line: lineOf(content, m.index),
          message: `Client component references server-only secret process.env.${m[1]}.`,
        });
      }
    }
  }

  // Ensure secret files are gitignored
  const gitignorePath = path.join(ROOT, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    findings.push({
      severity: "ERROR",
      category: "SECRETS",
      file: ".gitignore",
      message: "Missing .gitignore file.",
    });
  } else {
    const gi = fs.readFileSync(gitignorePath, "utf8");
    for (const pattern of [".env", ".cf-secrets.env", ".local-data/"]) {
      if (!gi.includes(pattern)) {
        findings.push({
          severity: "ERROR",
          category: "SECRETS",
          file: ".gitignore",
          message: `.gitignore is missing mandatory secret/data exclusion: ${pattern}`,
        });
      }
    }
  }

  // Flag dev fallback JWT secret warning (non-blocking if guarded by env precedence)
  const jwtFile = path.join(ROOT, "src/lib/security/jwt.ts");
  if (fs.existsSync(jwtFile)) {
    const jwtSrc = fs.readFileSync(jwtFile, "utf8");
    if (jwtSrc.includes("dev-only-insecure-fallback-secret")) {
      findings.push({
        severity: "WARN",
        category: "SECRETS",
        file: "src/lib/security/jwt.ts",
        message:
          "Development fallback JWT secret exists; ensure JWT_SECRET is always set in production (e.g. .cf-secrets.env or platform secrets).",
      });
    }
  }

  return targetFiles.length;
}

/* =========================================================================
   CHECK 2: API ROUTE HANDLER AUTH & RBAC ENFORCEMENT
   ========================================================================= */
const EXPLICIT_PUBLIC_ROUTES = new Set<string>([
  "src/app/api/auth/login/route.ts",
  "src/app/api/auth/register/route.ts",
  "src/app/api/auth/logout/route.ts",
  "src/app/api/auth/me/route.ts", // uses getServerSession
  "src/app/api/auth/verify-2fa/route.ts", // uses verifyPending2FAToken
  "src/app/api/auth/2fa-qr/route.ts", // uses verifyPending2FAToken
  "src/app/api/contact/route.ts", // public Turnstile + honeypot form
  "src/app/api/contact/status/route.ts", // rate-limited ticket lookup
  "src/app/api/dashboard/route.ts", // public live broadcast feed
  "src/app/api/auction/viewer/route.ts", // public scrubbed read-only live auction room feed (personal registrations gated by getServerSession)
  "src/app/api/realtime/stream/route.ts", // opaque SSE tick stream
  "src/app/api/register-player/status/route.ts", // rate-limited player status lookup
  "src/app/api/privacy/consent/route.ts", // public HttpOnly cookie consent preferences
  "src/app/api/uploads/player-photo/[filename]/route.ts", // public headshot serving
  "src/app/api/uploads/team-logo/[filename]/route.ts", // public team logo serving
  "src/app/api/gw/route.ts", // unified encrypted RPC dispatcher (enforces per-opcode RBAC downstream)
  "src/app/api/up/route.ts", // signed multipart upload gateway (delegates to validated upload handlers)
  "src/app/x/g/route.ts", // direct encrypted RPC gateway wrapper
  "src/app/x/s/route.ts", // direct opaque SSE stream wrapper
  "src/app/x/u/route.ts", // direct upload gateway wrapper
]);

function scanRouteHandlers(): number {
  const apiDir = path.join(ROOT, "src/app/api");
  const xDir = path.join(ROOT, "src/app/x");
  const routeFiles = [
    ...walkFiles(apiDir, (f) => path.basename(f) === "route.ts"),
    ...walkFiles(xDir, (f) => path.basename(f) === "route.ts"),
  ];

  const httpMethodRegex = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g;

  for (const file of routeFiles) {
    const r = rel(file);
    const content = fs.readFileSync(file, "utf8");

    if (EXPLICIT_PUBLIC_ROUTES.has(r)) {
      // Sanity-check key auth/session routes still verify tokens
      if (r.endsWith("verify-2fa/route.ts") && !content.includes("verifyPending2FAToken")) {
        findings.push({
          severity: "ERROR",
          category: "ROUTE_AUTH",
          file: r,
          message: "2FA verification handler must call verifyPending2FAToken.",
        });
      }
      if (r.endsWith("login/route.ts") && !content.includes("verifyTurnstileToken")) {
        findings.push({
          severity: "ERROR",
          category: "ROUTE_AUTH",
          file: r,
          message: "Login route must enforce verifyTurnstileToken.",
        });
      }
      continue;
    }

    // Protected route: count HTTP method handlers and verify requireRole() calls
    const methods = Array.from(content.matchAll(httpMethodRegex)).map((m) => m[1]);
    const requireRoleCalls = Array.from(
      content.matchAll(/requireRole\s*\(\s*\[([^\]]+)\]\s*\)/g)
    );

    if (methods.length === 0) continue;

    if (requireRoleCalls.length < methods.length) {
      findings.push({
        severity: "ERROR",
        category: "ROUTE_AUTH",
        file: r,
        message: `Found ${methods.length} HTTP handler(s) (${methods.join(", ")}) but only ${requireRoleCalls.length} requireRole(...) guard(s).`,
      });
    }

    // Strict prefix-level role policy checks
    if (r.startsWith("src/app/api/admin/")) {
      for (const call of requireRoleCalls) {
        const rolesText = call[1];
        if (!rolesText.includes('"ADMIN"') || /"(?:USER|TEAM|CONTROLLER)"/.test(rolesText)) {
          findings.push({
            severity: "ERROR",
            category: "ROUTE_AUTH",
            file: r,
            line: lineOf(content, call.index ?? 0),
            message: `Admin endpoint allows non-ADMIN role in requireRole([${rolesText}]).`,
          });
        }
      }
    }

    if (r.startsWith("src/app/api/controller/") || r.startsWith("src/app/api/auction/console/")) {
      for (const call of requireRoleCalls) {
        const rolesText = call[1];
        if (/"(?:USER|TEAM)"/.test(rolesText)) {
          findings.push({
            severity: "ERROR",
            category: "ROUTE_AUTH",
            file: r,
            line: lineOf(content, call.index ?? 0),
            message: `Controller/Auction console endpoint must not allow USER or TEAM roles: [${rolesText}].`,
          });
        }
      }
    }
  }

  return routeFiles.length;
}

/* =========================================================================
   CHECK 3: COOKIE SECURITY & CLIENT STORAGE AUDIT
   ========================================================================= */
function scanCookieSettings(): number {
  const srcFiles = walkFiles(path.join(ROOT, "src"), (f) => /\.(ts|tsx)$/.test(f));
  let cookieSetCalls = 0;

  for (const file of srcFiles) {
    const r = rel(file);
    const content = fs.readFileSync(file, "utf8");

    // Check every outgoing response.cookies.set / cookieStore.set options block
    const cookieRegex = /(?:(?<!request)\.cookies|cookieStore)\.set\s*\(\s*([^,]+),[^;]*?\{([\s\S]*?)\}\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = cookieRegex.exec(content)) !== null) {
      cookieSetCalls += 1;
      const cookieKeyExpr = match[1].trim();
      const optionsBlock = match[2];
      const line = lineOf(content, match.index);
      const isDoubleSubmitCsrfCookie =
        r === "src/middleware.ts" && cookieKeyExpr === "GATE_COOKIE";
      const isConsentPreferenceCookie =
        r === "src/app/api/privacy/consent/route.ts" &&
        cookieKeyExpr === "COOKIE_CONSENT_NAME";
      const isRotatingRefreshCookie =
        cookieKeyExpr === "REFRESH_COOKIE_NAME" ||
        cookieKeyExpr === "SESSION_CAP_COOKIE_NAME" ||
        cookieKeyExpr === "GUEST_FIRST_SEEN_COOKIE";

      if (!isDoubleSubmitCsrfCookie && !/httpOnly\s*:\s*true\b/.test(optionsBlock)) {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          line,
          message: `Auth/session cookie (${cookieKeyExpr}) set without \`httpOnly: true\`.`,
        });
      }
      if (isConsentPreferenceCookie || isRotatingRefreshCookie) {
        if (!/sameSite\s*:\s*["'](?:lax|strict)["']/i.test(optionsBlock)) {
          findings.push({
            severity: "ERROR",
            category: "COOKIES",
            file: r,
            line,
            message: `Cookie (${cookieKeyExpr}) must set \`sameSite: "lax"\` or \`"strict"\`.`,
          });
        }
      } else if (!/sameSite\s*:\s*["']strict["']/i.test(optionsBlock)) {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          line,
          message: `Cookie (${cookieKeyExpr}) set without \`sameSite: "strict"\`.`,
        });
      }
      if (/\bsecure\s*:\s*false\b/.test(optionsBlock) || !/\bsecure\b/.test(optionsBlock)) {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          line,
          message: `Cookie (${cookieKeyExpr}) missing \`secure\` flag or hardcoding \`secure: false\`.`,
        });
      }
    }

    // Never trust supabase.auth.getSession() for server-side authentication or RBAC
    if (/\bauth\.getSession\s*\(/.test(content)) {
      findings.push({
        severity: "ERROR",
        category: "ROUTE_AUTH",
        file: r,
        message: "Use supabase.auth.getUser() instead of getSession() for server-side verification.",
      });
    }

    // Disallow client-side document.cookie writes, session cookie reads, or localStorage JWT storage
    if (/^\s*["']use client["']/.test(content)) {
      if (/\bdocument\.cookie\s*=/.test(content)) {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          message: "Client component mutates document.cookie directly.",
        });
      }
      if (/\bdocument\.cookie\b/.test(content) && r !== "src/lib/client-api.ts") {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          message: "Unexpected client component access to document.cookie.",
        });
      }
      if (/localStorage\.setItem\s*\(\s*["'][^"']*(?:token|jwt|session|password)/i.test(content)) {
        findings.push({
          severity: "ERROR",
          category: "COOKIES",
          file: r,
          message: "Client component writes sensitive auth/session value to localStorage.",
        });
      }
    }
  }

  return cookieSetCalls;
}

/* =========================================================================
   CHECK 4: BCRYPT-12, MIDDLEWARE RBAC & POSTGRESQL RLS VERIFICATION
   ========================================================================= */
function verifyCoreSecurityInvariants(): void {
  const passwordFile = path.join(ROOT, "src/lib/security/password.ts");
  const passwordSrc = fs.readFileSync(passwordFile, "utf8");
  if (!passwordSrc.includes("bcryptjs") || !/BCRYPT_SALT_ROUNDS\s*=\s*12\b/.test(passwordSrc)) {
    findings.push({
      severity: "ERROR",
      category: "CRYPTO_RLS",
      file: "src/lib/security/password.ts",
      message: "Password hashing must use bcryptjs with BCRYPT_SALT_ROUNDS = 12.",
    });
  }

  const middlewareFile = path.join(ROOT, "src/middleware.ts");
  const middlewareSrc = fs.readFileSync(middlewareFile, "utf8");
  for (const protectedPath of ["/admin", "/team", "/controller", "/auction"]) {
    if (!middlewareSrc.includes(protectedPath)) {
      findings.push({
        severity: "ERROR",
        category: "ROUTE_AUTH",
        file: "src/middleware.ts",
        message: `Middleware missing RBAC protection rule for ${protectedPath}.`,
      });
    }
  }

  const schemaFile = path.join(ROOT, "schema.sql");
  if (fs.existsSync(schemaFile)) {
    const schemaSrc = fs.readFileSync(schemaFile, "utf8");
    if (!schemaSrc.includes("FORCE ROW LEVEL SECURITY")) {
      findings.push({
        severity: "ERROR",
        category: "CRYPTO_RLS",
        file: "schema.sql",
        message: "schema.sql is missing FORCE ROW LEVEL SECURITY enforcement.",
      });
    }
    if (!schemaSrc.includes("player_tournament_records")) {
      findings.push({
        severity: "ERROR",
        category: "CRYPTO_RLS",
        file: "schema.sql",
        message: "schema.sql is missing player_tournament_records table/trigger.",
      });
    }
  }
}

/* =========================================================================
   MAIN RUNNER
   ========================================================================= */
function main(): void {
  console.log("CricScore Security Verification Check");
  console.log("------------------------------------------------------------");

  const scannedFiles = scanForHardcodedSecrets();
  const checkedRoutes = scanRouteHandlers();
  const checkedCookies = scanCookieSettings();
  verifyCoreSecurityInvariants();

  const errors = findings.filter((f) => f.severity === "ERROR");
  const warnings = findings.filter((f) => f.severity === "WARN");

  console.log(`Scanned files for secrets:        ${scannedFiles}`);
  console.log(`Audited API/gateway routes:       ${checkedRoutes}`);
  console.log(`Verified Set-Cookie calls:        ${checkedCookies}`);
  console.log(`Core crypto/RLS/RBAC invariants:  checked`);
  console.log("------------------------------------------------------------");

  if (warnings.length > 0) {
    console.log(`\nWARNINGS (${warnings.length}):`);
    for (const w of warnings) {
      const loc = w.line ? `${w.file}:${w.line}` : w.file;
      console.log(`  [WARN] [${w.category}] ${loc} -> ${w.message}`);
    }
  }

  if (errors.length > 0) {
    console.error(`\nERRORS (${errors.length}):`);
    for (const e of errors) {
      const loc = e.line ? `${e.file}:${e.line}` : e.file;
      console.error(`  [FAIL] [${e.category}] ${loc} -> ${e.message}`);
    }
    console.error("\nSecurity verification FAILED.");
    process.exit(1);
  }

  console.log("\nALL SECURITY CHECKS PASSED (0 errors).");
}

main();
