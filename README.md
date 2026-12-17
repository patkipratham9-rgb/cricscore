# CricScore: Multi-Role Tournament, Live Scoring & Franchise Auction Platform

**Premier Stage • Every Ball on the Page • Bid & Engage**

CricScore is a production-ready, multi-role cricket tournament management, live ball-by-ball scoring, and franchise player auction web application built with **Next.js 15 (App Router)**, **TypeScript**, **Tailwind CSS ("Daylight Stadium" Light-Mode UI)**, **Supabase (PostgreSQL, Storage & Realtime)**, and **Cloudflare Workers (`vinext` + D1 + Workers KV)**.

- **Live Production Deployment:** https://cricscore.cricscore-live.workers.dev
- **Interactive Sample Webpage (GitHub Pages):** [docs/index.html](./docs/index.html)
- **Technical Architecture & Schema Guide:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)

---

## What's New in the Latest Release

- **"Daylight Stadium" Light-Mode Broadcast UI:** Crisp `#F4F6FA` canvas, pure white `#FFFFFF` elevated cards, `#EEF2F7` inner wells, `#E2E8F0` borders, Deep Royal Blue (`#1D4ED8`), Broadcast Orange (`#EA580C`), Deep Emerald (`#059669`), and Crimson (`#DC2626`) accents paired with `Space Grotesk`, `Inter`, and `JetBrains Mono` (`tabular-nums`).
- **Admin-Only Database Status & Table Inspector (`/admin/database`):** Live server-side Supabase PostgreSQL health and query latency check, `player-photos` Storage bucket verification, single-click live row counts across all core tables, instant row filtering, formula-safe CSV export, and strict redaction of `password_hash`, `two_fa_secret`, and `totp_secret`.
- **Expanded Team Portal Live Auction Spotlight (`/team`):** Displays the active player on the block with full portrait, playing role, jersey number, age, nationality, batting/bowling styles, base price, career stats, bio summary, current highest bid, and leading franchise.
- **Match Referee & Match Controller Designations:** Admins can choose between **Match Referee** and **Match Controller** account types before assigning officials to scheduled fixtures.
- **Streamlined WhatsApp Community Alerts with Break Announcements:** One-click **Break**, **Tea Break**, and **Lunch Break** alerts (with optional resume time/note) alongside Next Match, Toss Result, Final Winner, and Man of the Match share cards.
- **Exact Ball-by-Ball Match & Career Statistics:** Full Scoreboard, Team Members (displaying both exact **This Match** calculated figures and **Career** totals), and interactive Innings 1 & Innings 2 **Runs vs Overs** (Manhattan & Worm) SVG charts with informative pre-innings empty states.
- **Automated Verification Suite & Clean Codebase:** 30 automated Vitest unit & integration tests, Playwright E2E smoke tests, static security audit (`npm run security:check`), and deduplicated shared media/CSV helpers (`src/lib/media-validation.ts`, `src/lib/csv.ts`).

---

## Core Modules & Role Portals

| Route | Access Role | Capabilities |
| :--- | :--- | :--- |
| `/dashboard` | Public / All | Live match broadcast card (score, overs, run rate, recent deliveries, full 1st/2nd innings scorecards, Team Members with Match + Career stats, and Manhattan/Worm Run vs Over graphs), filterable fixture schedule, live franchise auction tracker with remaining purses, points table (`P`/`W`/`L`/`NRR`/`Pts`), and Tournament Records leaderboards (Top Scorers, Most Wickets, MVP). |
| `/register-player` | Public | Standalone player auction registration with drag-and-drop headshot upload (JPG/PNG/WebP up to 5 MB, magic-byte validated to Supabase Storage `player-photos`), anti-bot protection, and a real-time **Check Status** tracker (`Submitted -> Admin Approved -> Auction Stage -> Sold / Unsold`) verified by Reference ID (`REG-XXXXXXXX`) + email or phone. |
| `/team` | `TEAM`, `ADMIN` | Franchise portal softly tinted with each team's primary jersey color: Team Principal and coaching staff management, remaining purse tracker, expanded **Live Auction Spotlight** showing full details of the active player on the block, acquired squad cards with photos and tournament stats, per-player analytics graphs, conditional live match scoreboard, and post-auction **Download CSV** & **Print / Save PDF** official squad exports. |
| `/controller` | `CONTROLLER`, `ADMIN` | Match lifecycle console: interactive 3D toss coin (`HEADS`/`TAILS`, `BAT`/`BOWL`), ball-by-ball scoring (`+0`, `+1`, `+2`, `+3`, `+4`, `+6`, `Wide`, `No Ball` with custom 5-second Free Hit siren audio, `Bye`, `Wicket`, `Swap Strike`, `Undo Last Ball`), innings switch, and match completion with automatic standings and tournament record synchronization. |
| `/auction` | `CONTROLLER`, `ADMIN` | Live player auction stage with full team directory (remaining purse, squad slots, mandatory slot reserves), approved/unsold player pool, **INR price-band bid increment engine**, full-height Block Bid History, Undo Last Bid, atomic `SOLD`/`UNSOLD` hammer controls, and **End Auction / Reopen** controls that unlock team squad downloads. |
| `/admin` | `ADMIN` (2FA required) | Hardened operations desk across 7 tabs: Registrations queue (approve/reject + assign INR base price), Teams & Credentials (hashed team logins + logo upload + cascading team erase), Matches & Officials (Match Referee / Match Controller creation & fixture scheduling), Auction & Overrides, Contact Messages & Ticket Replies, WhatsApp Community Alerts (Match + Break / Tea Break / Lunch Break share queue), and Settings (tournament rules, Change Admin Password, and TOTP 2FA QR vault). |
| `/admin/database` | `ADMIN` (2FA required) | Read-only database health and table inspector connected to Supabase PostgreSQL: live connection & latency check, `player-photos` bucket check, live row counts (`users`, `teams`, `players`, `matches`, `player_match_stats`, `player_tournament_records`, `auction_bids`), row search, CSV export, and strict redaction of sensitive credential columns. |
| `/contact` | Public | Anti-bot protected inquiry form generating unique tracking tickets (`CRS-XXXXXX`) with real-time status and Admin reply lookup. |

---

## INR Price-Band Auction Bid Engine

Unit-tested in [`tests/unit/auction.test.ts`](./tests/unit/auction.test.ts) and implemented in [`src/lib/auction.ts`](./src/lib/auction.ts):

| Current Bid Band (INR) | Default Raise Per Bid | Optional Controller Toggle |
| :--- | :--- | :--- |
| Opening Bid (1st bid) | Locks at `base_price` | Optional `+₹50,000` opening raise |
| Up to `₹10,00,000` (`₹10 Lakh`) | `+₹50,000` | `+₹25,000` |
| `₹10,00,000` to `₹20,00,000` (`₹10 Lakh - ₹20 Lakh`) | `+₹1,00,000` (`+₹1 Lakh`) | Custom override |
| `₹20,00,000` to `₹50,00,000` (`₹20 Lakh - ₹50 Lakh`) | `+₹2,00,000` (`+₹2 Lakh`) | Custom override |
| Above `₹50,00,000` (`> ₹50 Lakh`) | `+₹2,50,000` (`+₹2.5 Lakh`) | `+₹5,00,000` (`+₹5 Lakh`) |

Purse validation guarantees every franchise preserves the minimum reserve required for remaining empty squad slots before any bid is accepted.

---

## Security & Database Hardening

- **Password Security:** All user, team, controller, and admin passwords are hashed with `bcryptjs` (12 salt rounds) before persistence; plaintext passwords are never stored. Admins can rotate their password inside `/admin` -> **Settings**.
- **Session & RBAC Security:** Signed HS256 JWT cookies (`HttpOnly`, `Secure`, `SameSite=Strict`), mandatory RFC 6238 6-digit TOTP 2FA for `ADMIN` sessions, server-side role guards (`requireRole`), and deleted/inactive user session invalidation.
- **Anti-Bot & Brute-Force Defense:** Cloudflare Turnstile verification, hidden honeypot fields (`website`, `company_fax`), per-endpoint IP rate limiting, and 15-minute account lockouts after 5 failed attempts (`HTTP 429`).
- **API Cloaking & Anti-Reverse-Engineering:**
  - All direct `/api/*` probes, legacy paths, source maps (`.map`), recon paths (`/.env`, `/.git`, `/wp-admin`, `/graphql`, `/swagger`), and scanner User-Agents receive stealth `404` responses.
  - All browser RPC traffic travels through a single opaque endpoint (`POST /x/g`) inside a per-request stream-cipher envelope (`{ n, t, p, s }`) bound to a same-origin gate cookie, 60-second timestamp window, and single-use anti-replay nonce.
  - Production client bundles have zero source maps, zero `/api/` strings, zero client-side endpoint dictionaries (tree-shaken numeric opcodes), and zero direct browser-to-database credentials.
- **Database Integrity ([`schema.sql`](./schema.sql)):**
  - Zero-Trust PostgreSQL Row Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`, default-deny for `anon` and `authenticated`) and `REVOKE ALL` from public roles so reads and writes flow strictly through the server.
  - `matches` enforces `DEFAULT 0` runs, `DEFAULT 0` wickets, and `DEFAULT 0.0` overs with `CHECK` constraints preventing negative runs or wickets above `10`, paired with `trg_matches_sync_team_scores`.
  - `player_match_stats` and `player_tournament_records` include an automatic PostgreSQL `AFTER INSERT OR UPDATE OR DELETE` trigger (`trg_player_match_stats_sync`) that recalculates and upserts cumulative runs, wickets, highest score, best bowling, matches played, and MVP points.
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
Set a strong 64-character `JWT_SECRET` in `.env.local`. Configure Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and optional Cloudflare Turnstile (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) credentials. Without Supabase configured, CricScore runs in local fallback mode using `.local-data/store.json` (owner-only `0600` permissions).

### 3. Run Verification & Dev Server
```bash
npm run typecheck
npm test
npm run security:check
npm run dev
```
Open http://localhost:3000/dashboard.

---

## Deploying to Cloudflare Workers (`vinext` + D1 + KV)

CricScore is configured with [`cloudflare.config.ts`](./cloudflare.config.ts) and [`vite.config.ts`](./vite.config.ts) using `vinext`, `@cloudflare/vite-plugin`, Cloudflare D1 (`DB`), and Workers KV (`MEDIA_KV`):

```bash
# 1. Authenticate Cloudflare CLI
npx cf auth login

# 2. Build the Workers bundle
npm run build:vinext

# 3. Create a gitignored secrets file containing JWT_SECRET=<64-hex-chars>
#    and set CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_D1_DATABASE_ID / CLOUDFLARE_KV_NAMESPACE_ID
#    in your shell environment, then deploy to Cloudflare Workers:
npx cf deploy --prebuilt --secrets-file .cf-secrets.env
```

---

## Testing & Security Verification

### 1. Unit & API Integration Tests (Vitest)
```bash
# Run full automated suite (30 tests: unit + integration)
npm test

# Run only INR bid increment & purse validation unit tests
npm run test:unit

# Run only API security, RBAC, 2FA, scoring, database inspector & records integration tests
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
