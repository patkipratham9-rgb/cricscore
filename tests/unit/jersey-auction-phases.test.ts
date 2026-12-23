import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
    getAll: () => [],
    set: vi.fn(),
  })),
}));

import {
  canManageTeamJerseys,
  detectDuplicateJerseys,
  normalizeJerseyNumber,
  suggestAvailableJerseyNumbers,
} from "@/lib/jersey";
import {
  computeAuctionPhaseState,
  computeTeamSquadComposition,
  evaluateTeamBidEligibility,
} from "@/lib/auction";
import { extractAppMetadataRole } from "@/lib/supabase/rbac";
import { POST as registerPlayerPost } from "@/app/api/register-player/route";
import { POST as resolveJerseyPost } from "@/app/api/team/jersey/route";

describe("Part A: Duplicate Jersey Number Detection & Team-Head RBAC", () => {
  const teamA = "11111111-1111-4111-8111-111111111111";
  const teamB = "22222222-2222-4222-8222-222222222222";

  it("normalizes integer and string jersey representations consistently", () => {
    expect(normalizeJerseyNumber("07")).toBe(7);
    expect(normalizeJerseyNumber(7)).toBe(7);
    expect(normalizeJerseyNumber(" 45 ")).toBe(45);
    expect(normalizeJerseyNumber(0)).toBe(0);
    expect(normalizeJerseyNumber(1000)).toBeNull();
    expect(normalizeJerseyNumber(-1)).toBeNull();
    expect(normalizeJerseyNumber("abc")).toBeNull();
    expect(normalizeJerseyNumber(null)).toBeNull();
  });

  it("detects duplicate jersey numbers within the same squad and suggests unused numbers", () => {
    const squad = [
      { id: "p1", name: "Rohit", team_id: teamA, jersey_number: 45 },
      { id: "p2", name: "Virat", team_id: teamA, jersey_number: 18 },
      { id: "p3", name: "Shubman", team_id: teamA, jersey_number: 45 },
      { id: "p4", name: "Other Team", team_id: teamB, jersey_number: 18 },
    ];

    const report = detectDuplicateJerseys(squad, teamA);
    expect(report.hasDuplicates).toBe(true);
    expect(report.duplicateNumbers).toEqual([45]);
    expect(report.conflictingPlayerIds.has("p1")).toBe(true);
    expect(report.conflictingPlayerIds.has("p3")).toBe(true);
    expect(report.conflictingPlayerIds.has("p2")).toBe(false);

    const suggestions = suggestAvailableJerseyNumbers(squad, teamA, 3);
    expect(suggestions).toEqual([1, 2, 3]);
  });

  it("allows only authenticated team_head / team_principal of that team or ADMIN", () => {
    expect(canManageTeamJerseys({ role: "TEAM", teamId: teamA }, teamA)).toBe(true);
    expect(canManageTeamJerseys({ role: "ADMIN", teamId: null }, teamA)).toBe(true);
    expect(canManageTeamJerseys({ role: "TEAM", teamId: teamB }, teamA)).toBe(false);
    expect(canManageTeamJerseys({ role: "USER", teamId: teamA }, teamA)).toBe(false);
    expect(canManageTeamJerseys({ role: "CONTROLLER", teamId: teamA }, teamA)).toBe(false);
    expect(canManageTeamJerseys(null, teamA)).toBe(false);

    // app_metadata role aliases
    expect(extractAppMetadataRole({ app_metadata: { role: "team_head" } })).toBe("TEAM");
    expect(extractAppMetadataRole({ app_metadata: { role: "team_principal" } })).toBe("TEAM");
  });

  it("rejects unauthenticated requests to POST /api/team/jersey with 401", async () => {
    const req = new NextRequest("http://localhost:3000/api/team/jersey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: "11111111-1111-4111-8111-111111111111",
        newNumber: 99,
      }),
    });
    const res = await resolveJerseyPost(req);
    expect(res.status).toBe(401);
  });
});

describe("Part B: Two-Phase Live Auction & Mandatory Playing XI Quotas", () => {
  const t1 = { id: "team-1", max_squad_size: 15 };
  const t2 = { id: "team-2", max_squad_size: 15 };
  const teams = [t1, t2];

  function buildPlayers(teamId: string, spec: { bat?: number; wk?: number; ar?: number; bowl?: number }) {
    const out: Array<{ team_id: string; role: string }> = [];
    for (let i = 0; i < (spec.bat ?? 0); i++) out.push({ team_id: teamId, role: "BATTER" });
    for (let i = 0; i < (spec.wk ?? 0); i++) out.push({ team_id: teamId, role: "WICKET_KEEPER" });
    for (let i = 0; i < (spec.ar ?? 0); i++) out.push({ team_id: teamId, role: "ALL_ROUNDER" });
    for (let i = 0; i < (spec.bowl ?? 0); i++) out.push({ team_id: teamId, role: "BOWLER" });
    return out;
  }

  it("reserves the 5th batter slot for a Wicketkeeper-Batter when team has 4 pure batters and 0 WKs", () => {
    const players = buildPlayers(t1.id, { bat: 4, wk: 0, ar: 1, bowl: 2 });
    const comp = computeTeamSquadComposition(players, t1.id);
    expect(comp.batters).toBe(4);
    expect(comp.wicketkeepers).toBe(0);
    expect(comp.wkSlotReserved).toBe(true);

    const batCheck = evaluateTeamBidEligibility({
      teams,
      players,
      teamId: t1.id,
      playerRole: "BATTER",
    });
    expect(batCheck.eligible).toBe(false);
    expect(batCheck.code).toBe("WK_SLOT_RESERVED");

    const wkCheck = evaluateTeamBidEligibility({
      teams,
      players,
      teamId: t1.id,
      playerRole: "WICKET_KEEPER",
    });
    expect(wkCheck.eligible).toBe(true);
  });

  it("enforces Phase 1 quotas (5 BAT/WK, 2 AR, 4 BOWL)", () => {
    const players = buildPlayers(t1.id, { bat: 4, wk: 1, ar: 2, bowl: 4 });
    // Still 11 players -> team 1 is locked, let's test quota full at 10 players (e.g. 4 bat, 1 wk, 2 ar, 3 bowl)
    const tenPlayers = buildPlayers(t1.id, { bat: 4, wk: 1, ar: 2, bowl: 3 });

    expect(
      evaluateTeamBidEligibility({ teams, players: tenPlayers, teamId: t1.id, playerRole: "BATTER" }).code
    ).toBe("QUOTA_FULL");
    expect(
      evaluateTeamBidEligibility({ teams, players: tenPlayers, teamId: t1.id, playerRole: "ALL_ROUNDER" }).code
    ).toBe("QUOTA_FULL");
    expect(
      evaluateTeamBidEligibility({ teams, players: tenPlayers, teamId: t1.id, playerRole: "BOWLER" }).eligible
    ).toBe(true);

    // At 11 players while team-2 has 0 -> team-1 locked at Wait Gate
    const waitGate = evaluateTeamBidEligibility({
      teams,
      players,
      teamId: t1.id,
      playerRole: "BOWLER",
    });
    expect(waitGate.eligible).toBe(false);
    expect(waitGate.code).toBe("PLAYING_XI_LOCKED");
    expect(waitGate.lockedForWaitGate).toBe(true);
    expect(waitGate.statusBadge).toContain("Playing XI Complete");
  });

  it("unlocks Phase 2 (Extras Round) automatically once EVERY team reaches 11 players", () => {
    const allPhase1Done = [
      ...buildPlayers(t1.id, { bat: 4, wk: 1, ar: 2, bowl: 4 }),
      ...buildPlayers(t2.id, { bat: 3, wk: 2, ar: 2, bowl: 4 }),
    ];

    const phaseState = computeAuctionPhaseState(teams, allPhase1Done);
    expect(phaseState.phase).toBe(2);
    expect(phaseState.allTeamsPhase1Complete).toBe(true);

    // Any role is now eligible up to max_squad_size (15)
    const extraBatter = evaluateTeamBidEligibility({
      teams,
      players: allPhase1Done,
      teamId: t1.id,
      playerRole: "BATTER",
    });
    expect(extraBatter.eligible).toBe(true);
    expect(extraBatter.phase).toBe(2);
  });
});

describe("Part D: Login-Gated Player Registration", () => {
  it("blocks unauthenticated POST /api/register-player with 401 Unauthorized", async () => {
    const req = new NextRequest("http://localhost:3000/api/register-player", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Unauthenticated Player",
        contact_phone: "9999999999",
        contact_email: "guest@example.com",
        role: "BATTER",
        batting_style: "Right-Hand Bat",
        bowling_style: "None",
        stats_summary: "Scored 500 runs in local district league.",
        age: 22,
        acceptedTerms: true,
      }),
    });
    const res = await registerPlayerPost(req);
    expect(res.status).toBe(401);
  });

  it("enforces one active auction registration per user and throws DuplicatePlayerRegistrationError with existing Reference ID", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevPath = process.env.CRICSCORE_TEST_STORE_PATH;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    process.env.CRICSCORE_TEST_STORE_PATH = `/tmp/cricscore-one-reg-${Date.now()}.json`;

    try {
      const store = await import("@/lib/store");
      store.resetLocalStoreCacheForTests();

      const first = await store.createPlayer({
        name: "First Entry",
        role: "BATTER",
        registered_by_user_id: "user-unique-1",
        registration_status: "PENDING",
        auction_status: "POOL",
        base_price: 0,
      });

      const found = await store.findActivePlayerRegistrationByUser("user-unique-1");
      expect(found?.id).toBe(first.id);

      await expect(
        store.createPlayer({
          name: "Duplicate Entry",
          role: "BOWLER",
          registered_by_user_id: "user-unique-1",
          registration_status: "PENDING",
          auction_status: "POOL",
          base_price: 0,
        })
      ).rejects.toMatchObject({
        code: "DUPLICATE_REGISTRATION",
        referenceId: `REG-${first.id.slice(0, 8).toUpperCase()}`,
      });
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      process.env.CRICSCORE_TEST_STORE_PATH = prevPath;
    }
  });
});
