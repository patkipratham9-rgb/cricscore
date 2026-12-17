# Cricscore: Multi-Role Tournament, Live Scoring & Franchise Auction Platform

**Premier Stage • Every Ball on the Page • Bid & Engage**

Cricscore is a full-stack, dark-mode sports broadcast tournament management, live ball-by-ball scoring, and franchise player auction web application built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS**, and **Cloudflare Workers (`vinext` + D1 + Workers KV)**, with optional **Supabase PostgreSQL + Storage** support.

- **Live Production Deployment:** https://cricscore.cricscore-live.workers.dev
- **Interactive Sample Webpage (GitHub Pages):** [docs/index.html](./docs/index.html)
- **Technical Architecture & Schema Guide:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)

---

## Core Modules & Role Portals

| Route | Access Role | Capabilities |
| :--- | :--- | :--- |
| `/dashboard` | Public / All | Live match broadcast card (score, overs, run rate, recent deliveries, full 1st/2nd innings scorecards, Run vs Over graphs), filterable fixture schedule, live franchise auction viewer with remaining purses, points table (P/W/L/NRR/Pts), and Tournament Records leaderboards (Top Runs, Wickets, MVP with player photos). |
| `/register-player` | Public | Standalone player auction registration with drag-and-drop headshot upload (JPG/PNG/WebP up to 5 MB, magic-byte validated), anti-bot protection, and a real-time **Check Status** tracker (`Submitted -> Admin Approved -> Auction Stage -> Sold / Unsold`) verified by Reference ID (`REG-XXXXXXXX`) + email or phone. |
| `/team` | `TEAM`, `ADMIN` | Franchise portal dynamically styled with each team's color: Team Principal and coaching staff management, remaining purse tracker, auction-acquired player cards with photos, tournament Runs/Wickets/Matches stats, per-player performance graphs, conditional live match scoreboard, and post-auction **Download CSV** & **Print / Save PDF** official squad exports. |
| `/controller` | `CONTROLLER`, `ADMIN` | Match lifecycle console: interactive 3D toss coin (`HEADS`/`TAILS`, `BAT`/`BOWL`), ball-by-ball scoring (`+0`, `+1`, `+2`, `+3`, `+4`, `+6`, `Wide`, `No Ball` with custom Free Hit siren audio, `Bye`, `Wicket`, `Swap Strike`, `Undo Last Ball`), innings switch, and match completion with automatic standings and tournament record synchronization. |
| `/auction` | `CONTROLLER`, `ADMIN` | Live player auction stage with full team directory (remaining purse, squad slots, mandatory slot reserves), approved/unsold player pool, **INR price-band bid increment engine**, Undo Last Bid, atomic `SOLD`/`UNSOLD` hammer controls, and **End Auction / Reopen** controls that unlock team squad downloads. |
| `/admin` | `ADMIN` (2FA required) | Hardened operations desk across 7 tabs: Registrations queue (approve/reject + assign INR base price), Teams & Credentials (hashed team logins + logo upload + cascading team erase), Matches & Referees, Auction & Stat Overrides, Contact Messages & Ticket Replies, WhatsApp Community Alerts manual queue with one-click share, and Settings (tournament rules, Change Admin Password, and TOTP 2FA QR vault). |
| `/contact` | Public | Anti-bot protected inquiry form generating unique `CRS-XXXXXX` tracking tickets with real-time status and Admin reply lookup. |

---

## INR Price-Band Auction Bid Engine

Tested in [`scripts/auction.test.ts`](./scripts/auction.test.ts) and implemented in [`src/lib/auction.ts`](./src/lib/auction.ts):

| Current Bid Band (INR) | Default Raise Per Bid | Optional Controller Toggle |
| :--- | :--- | :--- |
| Opening Bid (1st bid) | Locks at `base_price` | Optional `+₹50,000` opening raise |
| Up to `₹10,00,000` (`₹10 L`) | `+₹50,000` | `+₹25,000` |
| `₹10,00,000` to `₹20,00,000` (`₹10 L - ₹20 L`) | `+₹1,00,000` | Custom override |
| `₹20,00,000` to `₹50,00,000` (`₹20 L - ₹50 L`) | `+₹2,00,000` | Custom override |
| Above `₹50,00,000` (`> ₹50 L`) | `+₹2,50,000` | `+₹5,00,000` |

Purse validation guarantees every franchise preserves the minimum reserve required for remaining empty squad slots before any bid is accepted.

---

## Security & Database Hardening

- **Password Security:** All user, team, controller, and admin passwords are hashed with `bcryptjs` (12 salt rounds) before persistence; plaintext passwords are never stored. Admins can rotate their password inside `/admin` -> **Settings**.
- **Session & RBAC Security:** Signed HS256 JWT cookies (`HttpOnly`, `Secure`, `SameSite=Strict`), mandatory RFC 6238 6-digit TOTP 2FA for `ADMIN` sessions, server-side role guards (`requireRole`), and deleted/inactive user session invalidation.
- **Anti-Bot & Brute-Force Defense:** Cloudflare Turnstile verification, hidden honeypot fields (`website`, `company_fax`), per-endpoint IP rate limiting, and 15-minute account lockouts after 5 failed attempts.
- **API Cloaking & Anti-Reverse-Engineering:**
  - All direct `/api/*` probes, legacy paths, source maps (`.map`), recon paths (`/.env`, `/.git`, `/wp-admin`, `/graphql`, `/swagger`), and scanner User-Agents receive stealth `404` responses.
  - All browser RPC traffic travels through a single opaque endpoint (`POST /x/g`) inside a per-request stream-cipher envelope (`{ n, t, p, s }`) bound to a same-origin gate cookie, 60-second timestamp window, and single-use anti-replay nonce.
  - Production client bundles have zero source maps, zero `/api/` strings, zero client-side endpoint dictionaries (tree-shaken numeric opcodes), and zero direct browser-to-database credentials.
- **Database Integrity ([`schema.sql`](./schema.sql)):**
  - Zero-Trust PostgreSQL Row Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`, default-deny for `anon` and `authenticated`) and `REVOKE ALL` from public roles so reads and writes flow strictly through the server.
  - `matches` enforces `DEFAULT 0` runs, `DEFAULT 0` wickets, and `DEFAULT 0.0` overs with `CHECK` constraints preventing negative runs or wickets above `10`.
  - `player_match_stats` and `player_tournament_records` include an automatic PostgreSQL `AFTER INSERT OR UPDATE OR DELETE` trigger that recalculates and upserts cumulative runs, wickets, highest score, best bowling, matches played, and MVP points.
  - Append-only `security_audit_logs` protected against `UPDATE`/`DELETE` via trigger.

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
```bash
cp .env.example .env.local
```
Set a strong 64-character `JWT_SECRET` in `.env.local`. Optionally provide Supabase (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and Cloudflare Turnstile (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) credentials. Without Supabase configured, Cricscore runs in local fallback mode using `.local-data/store.json` (owner-only `0600` permissions).

### 3. Run Verification & Dev Server
```bash
npm run typecheck
npm run test:auction
npm run dev
```
Open http://localhost:3000/dashboard.

---

## Deploying to Cloudflare Workers (`vinext` + D1 + KV)

Cricscore is configured with [`cloudflare.config.ts`](./cloudflare.config.ts) and [`vite.config.ts`](./vite.config.ts) using `vinext`, `@cloudflare/vite-plugin`, Cloudflare D1 (`DB`), and Workers KV (`MEDIA_KV`):

```bash
# 1. Authenticate Cloudflare CLI
npx cf auth login

# 2. Build the Workers bundle
npm run build:vinext

# 3. Create a gitignored secrets file containing JWT_SECRET=<64-hex-chars>
#    then deploy to Cloudflare Workers
npx cf deploy --prebuilt --secrets-file .cf-secrets.env
```

---

## Testing & Security Verification

### 1. Unit & API Integration Tests (Vitest)
```bash
# Run full automated suite (unit + integration)
npm test

# Run only INR bid increment & purse validation unit tests
npm run test:unit

# Run only API security, RBAC, 2FA, scoring & records integration tests
npm run test:integration
```

### 2. Static Security Verification (`security:check`)
Scans the codebase for hardcoded secrets, missing `requireRole` guards on API route handlers, insecure cookie flags (`httpOnly`, `sameSite: "strict"`, `secure`), bcrypt-12 invariants, middleware RBAC coverage, and PostgreSQL RLS enforcement:
```bash
npm run security:check
```

### 3. Dependency Vulnerability Audit (`npm audit`)
```bash
# Inspect all dependency advisories
npm audit

# Fail CI only on high or critical vulnerabilities
npm audit --audit-level=high

# Apply safe non-breaking fixes
npm audit fix
```

### 4. Browser Smoke Tests (Playwright)
With the app running locally (`npm run dev` or `npm run start`), install Playwright once and execute `tests/e2e/smoke.spec.ts`:
```bash
# One-time setup
npm install -D @playwright/test
npx playwright install chromium

# Run smoke tests against localhost:3000
npx playwright test tests/e2e/smoke.spec.ts

# Or target the live Cloudflare Workers deployment
PLAYWRIGHT_BASE_URL=https://cricscore.cricscore-live.workers.dev npx playwright test tests/e2e/smoke.spec.ts
```

---

## Contact

Tournament Desk & Support: [01fe25bca104@kletech.ac.in](mailto:01fe25bca104@kletech.ac.in)
