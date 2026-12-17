# CricScore Technical Architecture

This document details the runtime architecture, database schema, security gateway, and scoring/auction engines powering CricScore.

## System Topology

```mermaid
flowchart LR
  Browser["Browser Client (Next.js App Router UI)"]
  MW["Edge Middleware (Stealth 404, Fetch Metadata, Rate Limit, RBAC)"]
  GW["Sealed RPC Gateway (/x/g, /x/u, /x/s)"]
  API["Internal Handlers (Auth, Scoring, Auction, Team, Admin)"]
  DB["Cloudflare D1 / Supabase PostgreSQL"]
  KV["Cloudflare KV / Supabase Storage"]

  Browser -->|"Encrypted Envelope POST /x/g"| MW
  Browser -->|"Signed Upload POST /x/u"| MW
  Browser -->|"Opaque Tick Stream GET /x/s"| MW
  MW --> GW
  GW -->|"Unseal + Anti-Replay + Dispatch"| API
  API --> DB
  API --> KV
```

## Database Schema & Triggers

The complete PostgreSQL schema lives in [`../schema.sql`](../schema.sql), with mirrored Cloudflare D1 tables provisioned in `cricscore-db`:

1. **`users` & `rate_limits`**: Stores `bcryptjs` (cost 12) password hashes, role (`ADMIN`, `TEAM`, `CONTROLLER`, `USER`), TOTP secrets, failed attempt counters, and 15-minute lockouts.
2. **`teams`**: Franchise metadata, logos, Team Principal contact details, coaching staff JSONB, purse limits, remaining purse, and computed standings (`matches_played`, `matches_won`, `matches_lost`, `matches_tied`, `points`, `net_run_rate`).
3. **`players`**: Player profiles, uploaded photo URLs, batting/bowling styles, `registration_status` (`PENDING`, `APPROVED`, `REJECTED`), `auction_status` (`POOL`, `UPCOMING`, `ON_BLOCK`, `SOLD`, `UNSOLD`), `base_price`, `sold_price`, and career summaries.
4. **`matches`**: Initializes both teams and both innings to `DEFAULT 0` runs, `DEFAULT 0` wickets, and `DEFAULT 0.0` overs with `CHECK` constraints enforcing `runs >= 0`, `wickets BETWEEN 0 AND 10`, and `overs >= 0.0`. A `BEFORE INSERT OR UPDATE` trigger (`trg_matches_sync_team_scores`) keeps team-level and innings-level scores and overs synchronized.
5. **`ball_by_ball_events`**: Ordered sequence of deliveries per match and innings, storing runs off bat, extras (`WIDE`, `NO_BALL`, `BYE`, `LEG_BYE`), wickets, dismissal types, and commentary.
6. **`player_match_stats` & `player_tournament_records`**: Per-match batting/bowling stats (`runs`, `balls_faced`, `fours`, `sixes`, `overs_bowled`, `runs_conceded`, `wickets`) automatically recalculate cumulative tournament stats (`runs`, `wickets`, `highest_score`, `best_bowling`, `matches_played`, `mvp_points`) via PostgreSQL trigger `trg_player_match_stats_sync`.
7. **`auction_bids`**: Tracks every bid placed, bid counts, increments applied, and winning bids, backed by atomic `finalize_auction_sale()` transaction locks (`FOR UPDATE`).
8. **`contact_messages` & `whatsapp_alert_logs`**: Persisted support ticket queue (`CRS-XXXXXX`) with admin replies and manual WhatsApp community alert feed.
9. **`security_audit_logs`**: Immutable append-only audit log guarded by `trg_audit_logs_immutable`.

## Security Gateway Design

- **Direct `/api/*` Cloaking:** Middleware intercepts every direct request to `/api/*` (and legacy `/_x/*`, `/_rt/*`, dotfiles, `.map`, `.sql`) and returns a stealth `404 Not Found`.
- **Single Sealed Endpoint (`POST /x/g`):** Client components import tree-shaken numeric opcodes (`OP_*`) that compile into bare integers. Requests are encrypted per call with a rotating keystream derived from `(gate cookie, timestamp, 96-bit nonce)` and verified with a 128-bit digest before in-process dispatch.
- **Anti-Replay Protection:** Both timestamp window (`60s`) and a server-side single-use nonce cache reject captured/replayed envelopes.
- **Zero-Trust Database Access:** All base tables in PostgreSQL enforce `FORCE ROW LEVEL SECURITY` with default-deny policies for `anon` and `authenticated`, ensuring zero browser database exposure.
