import fs from "fs/promises";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const cookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    getAll: () =>
      Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value })),
    has: (name: string) => cookieJar.has(name),
  }),
}));

import { POST as adminMatchesPost } from "@/app/api/admin/matches/route";
import {
  DELETE as auctionBidDelete,
  POST as auctionBidPost,
} from "@/app/api/auction/console/bid/route";
import { POST as auctionHammerPost } from "@/app/api/auction/console/hammer/route";
import { POST as auctionStagePost } from "@/app/api/auction/console/stage/route";
import {
  DELETE as ballDelete,
  POST as ballPost,
} from "@/app/api/controller/matches/[id]/ball/route";
import { POST as lifecyclePost } from "@/app/api/controller/matches/[id]/lifecycle/route";
import { POST as tossPost } from "@/app/api/controller/matches/[id]/toss/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/security/jwt";
import { hashPassword } from "@/lib/security/password";
import {
  createPlayer,
  createTeam,
  createUser,
  getDashboardSnapshot,
  getPlayerById,
  getTeamById,
  listPlayerTournamentRecords,
  resetLocalStoreCacheForTests,
} from "@/lib/store";

const TEST_STORE_PATH = path.join(
  os.tmpdir(),
  `cricscore-vitest-match-auction-${process.pid}-${Date.now()}.json`
);

function makeRequest(url: string, method: "POST" | "DELETE", body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("API Integration: Match 0/0 Init, Live Scoring, Auction & player_tournament_records Sync", () => {
  let adminToken = "";
  let controllerToken = "";
  let controllerId = "";
  let teamAId = "";
  let teamBId = "";
  let batterA1Id = "";
  let batterA2Id = "";
  let batterA3Id = "";
  let bowlerB1Id = "";
  let batterB1Id = "";
  let batterB2Id = "";
  let bowlerA1Id = "";
  let auctionPlayerId = "";

  beforeAll(async () => {
    process.env.CRICSCORE_TEST_STORE_PATH = TEST_STORE_PATH;
    process.env.JWT_SECRET =
      "test-only-jwt-signing-key-64-chars-long-0123456789abcdef01234567";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetLocalStoreCacheForTests();

    const admin = await createUser({
      username: "match_admin",
      email: "match_admin@cricscore.test",
      password_hash: await hashPassword("AdminMatch#2026"),
      role: "ADMIN",
      display_name: "Tournament Director",
    });
    adminToken = await signSessionToken({
      sub: admin.id,
      username: admin.username,
      email: admin.email,
      role: "ADMIN",
      displayName: admin.display_name,
      teamId: null,
      twoFactorVerified: true,
    });

    const controller = await createUser({
      username: "match_ctrl",
      email: "match_ctrl@cricscore.test",
      password_hash: await hashPassword("CtrlMatch#2026"),
      role: "CONTROLLER",
      display_name: "Official Scorer",
    });
    controllerId = controller.id;
    controllerToken = await signSessionToken({
      sub: controller.id,
      username: controller.username,
      email: controller.email,
      role: "CONTROLLER",
      displayName: controller.display_name,
      teamId: null,
      twoFactorVerified: false,
    });

    const teamA = await createTeam({
      name: "Test Franchise Alpha",
      short_code: "TFA",
      primary_color: "#2563EB",
      secondary_color: "#F97316",
      principal_name: "Test Principal A",
      principal_email: "team_a@example.test",
      purse_limit: 10_000_000,
    });
    teamAId = teamA.id;

    const teamB = await createTeam({
      name: "Test Franchise Beta",
      short_code: "TFB",
      primary_color: "#10B981",
      secondary_color: "#1E293B",
      principal_name: "Test Principal B",
      principal_email: "team_b@example.test",
      purse_limit: 10_000_000,
    });
    teamBId = teamB.id;

    // Create synthetic squad players for Team A and Team B
    const pA1 = await createPlayer({
      name: "Test Batter A1",
      role: "BATTER",
      jersey_number: 1,
      team_id: teamAId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 1_200_000,
    });
    const pA2 = await createPlayer({
      name: "Test Batter A2",
      role: "BATTER",
      jersey_number: 2,
      team_id: teamAId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 900_000,
    });
    const pA3 = await createPlayer({
      name: "Test AllRounder A3",
      role: "ALL_ROUNDER",
      jersey_number: 3,
      team_id: teamAId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 800_000,
    });
    const pA4 = await createPlayer({
      name: "Test Bowler A4",
      role: "BOWLER",
      jersey_number: 4,
      team_id: teamAId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 700_000,
    });

    const pB1 = await createPlayer({
      name: "Test Batter B1",
      role: "BATTER",
      jersey_number: 11,
      team_id: teamBId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 1_500_000,
    });
    const pB2 = await createPlayer({
      name: "Test Keeper B2",
      role: "WICKET_KEEPER",
      jersey_number: 12,
      team_id: teamBId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 1_000_000,
    });
    const pB3 = await createPlayer({
      name: "Test Bowler B3",
      role: "BOWLER",
      jersey_number: 13,
      team_id: teamBId,
      registration_status: "APPROVED",
      auction_status: "SOLD",
      base_price: 500_000,
      auction_price: 1_100_000,
    });

    batterA1Id = pA1.id;
    batterA2Id = pA2.id;
    batterA3Id = pA3.id;
    bowlerA1Id = pA4.id;
    batterB1Id = pB1.id;
    batterB2Id = pB2.id;
    bowlerB1Id = pB3.id;

    // Approved pool player ready for live auction
    const poolPlayer = await createPlayer({
      name: "Test Pool Player",
      role: "ALL_ROUNDER",
      jersey_number: 21,
      team_id: null,
      registration_status: "APPROVED",
      auction_status: "POOL",
      base_price: 950_000,
    });
    auctionPlayerId = poolPlayer.id;
  });

  beforeEach(() => {
    cookieJar.clear();
  });

  afterAll(async () => {
    resetLocalStoreCacheForTests();
    await fs.rm(TEST_STORE_PATH, { force: true });
  });

  it("executes live auction staging, INR slab bidding, undo, and SOLD purse deduction", async () => {
    cookieJar.set(SESSION_COOKIE_NAME, controllerToken);

    const teamBBefore = (await getTeamById(teamBId))!;
    const initialPurseB = teamBBefore.purse_remaining;

    // 1. Stage player onto the auction block
    const stageRes = await auctionStagePost(
      makeRequest("https://cricscore.test/api/auction/console/stage", "POST", {
        playerId: auctionPlayerId,
      })
    );
    expect(stageRes.status).toBe(200);
    const stageJson = await stageRes.json();
    expect(stageJson.player.auction_status).toBe("ON_BLOCK");

    // 2. Bid 1 (Opening at base price ₹9,50,000 by Team A)
    const bid1 = await auctionBidPost(
      makeRequest("https://cricscore.test/api/auction/console/bid", "POST", {
        playerId: auctionPlayerId,
        teamId: teamAId,
      })
    );
    expect(bid1.status).toBe(201);
    const bid1Json = await bid1.json();
    expect(bid1Json.bid.bid_amount).toBe(950_000);

    // 3. Bid 2 (Slab 1 +₹50,000 -> ₹10,00,000 by Team B)
    const bid2 = await auctionBidPost(
      makeRequest("https://cricscore.test/api/auction/console/bid", "POST", {
        playerId: auctionPlayerId,
        teamId: teamBId,
      })
    );
    expect(bid2.status).toBe(201);
    expect((await bid2.json()).bid.bid_amount).toBe(1_000_000);

    // 4. Bid 3 (Slab 2 +₹1,00,000 -> ₹11,00,000 by Team A)
    const bid3 = await auctionBidPost(
      makeRequest("https://cricscore.test/api/auction/console/bid", "POST", {
        playerId: auctionPlayerId,
        teamId: teamAId,
      })
    );
    expect(bid3.status).toBe(201);
    expect((await bid3.json()).bid.bid_amount).toBe(1_100_000);

    // 5. Undo Bid 3 -> reverts to Team B at ₹10,00,000
    const undoRes = await auctionBidDelete(
      makeRequest(
        `https://cricscore.test/api/auction/console/bid?playerId=${auctionPlayerId}`,
        "DELETE"
      )
    );
    expect(undoRes.status).toBe(200);

    // 6. Hammer SOLD -> assigns player to Team B and deducts ₹10,00,000 from Team B purse
    const hammerRes = await auctionHammerPost(
      makeRequest("https://cricscore.test/api/auction/console/hammer", "POST", {
        playerId: auctionPlayerId,
        outcome: "SOLD",
      })
    );
    expect(hammerRes.status).toBe(200);

    const soldPlayer = (await getPlayerById(auctionPlayerId))!;
    expect(soldPlayer.auction_status).toBe("SOLD");
    expect(soldPlayer.team_id).toBe(teamBId);
    expect(soldPlayer.sold_price).toBe(1_000_000);

    const teamBAfter = (await getTeamById(teamBId))!;
    expect(teamBAfter.purse_remaining).toBe(initialPurseB - 1_000_000);
  });

  it("initializes match at 0/0 (0.0 overs), scores live balls, completes match, and syncs player_tournament_records", async () => {
    // 1. Admin creates match -> must start strictly at 0/0 and 0.0 overs
    cookieJar.set(SESSION_COOKIE_NAME, adminToken);
    const createRes = await adminMatchesPost(
      makeRequest("https://cricscore.test/api/admin/matches", "POST", {
        title: "Test Match 1: Alpha vs Beta",
        venue: "Test Stadium",
        scheduled_at: new Date(Date.now() + 3600_000).toISOString(),
        overs_limit: 5,
        team_a_id: teamAId,
        team_b_id: teamBId,
        controller_user_id: controllerId,
      })
    );
    expect(createRes.status).toBe(201);
    const { match: createdMatch } = await createRes.json();

    expect(createdMatch.status).toBe("UPCOMING");
    expect(createdMatch.team_a_runs).toBe(0);
    expect(createdMatch.team_a_wickets).toBe(0);
    expect(createdMatch.team_a_overs).toBe(0);
    expect(createdMatch.team_b_runs).toBe(0);
    expect(createdMatch.team_b_wickets).toBe(0);
    expect(createdMatch.team_b_overs).toBe(0);
    expect(createdMatch.innings1_runs).toBe(0);
    expect(createdMatch.innings1_wickets).toBe(0);
    expect(createdMatch.innings1_balls).toBe(0);
    expect(createdMatch.innings2_runs).toBe(0);
    expect(createdMatch.innings2_wickets).toBe(0);
    expect(createdMatch.innings2_balls).toBe(0);

    const matchId: string = createdMatch.id;
    const ctx = { params: Promise.resolve({ id: matchId }) };

    // 2. Controller records toss (Team A wins & elects to BAT) -> transitions to LIVE
    cookieJar.set(SESSION_COOKIE_NAME, controllerToken);
    const tossRes = await tossPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/toss`, "POST", {
        tossWinnerTeamId: teamAId,
        tossDecision: "BAT",
        targetStatus: "LIVE",
        strikerId: batterA1Id,
        nonStrikerId: batterA2Id,
        bowlerId: bowlerB1Id,
      }),
      ctx
    );
    expect(tossRes.status).toBe(200);
    expect((await tossRes.json()).match.status).toBe("LIVE");

    // 3. Innings 1 deliveries: +6, +4, WIDE (+1), Wicket (BOWLED)
    const b1 = await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 6,
      }),
      ctx
    );
    expect(b1.status).toBe(201);

    const b2 = await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 4,
      }),
      ctx
    );
    expect(b2.status).toBe(201);

    const b3Wide = await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 0,
        extraType: "WIDE",
        extraRuns: 1,
      }),
      ctx
    );
    expect(b3Wide.status).toBe(201);

    const b4Wicket = await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 0,
        isWicket: true,
        wicketType: "BOWLED",
        nextBatterId: batterA3Id,
      }),
      ctx
    );
    expect(b4Wicket.status).toBe(201);
    const afterInnings1Balls = (await b4Wicket.json()).match;
    expect(afterInnings1Balls.innings1_runs).toBe(11);
    expect(afterInnings1Balls.innings1_wickets).toBe(1);
    expect(afterInnings1Balls.innings1_balls).toBe(3); // Wide does not consume legal ball

    // Verify Undo Last Ball works and then re-apply the wicket
    const undoBall = await ballDelete(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "DELETE"),
      ctx
    );
    expect(undoBall.status).toBe(200);
    expect((await undoBall.json()).match.innings1_wickets).toBe(0);

    await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 0,
        isWicket: true,
        wicketType: "BOWLED",
        nextBatterId: batterA3Id,
      }),
      ctx
    );

    // 4. Switch to Innings 2 & set Team B openers + Team A bowler
    const switchRes = await lifecyclePost(
      makeRequest(
        `https://cricscore.test/api/controller/matches/${matchId}/lifecycle`,
        "POST",
        { action: "SWITCH_INNINGS" }
      ),
      ctx
    );
    expect(switchRes.status).toBe(200);

    await lifecyclePost(
      makeRequest(
        `https://cricscore.test/api/controller/matches/${matchId}/lifecycle`,
        "POST",
        {
          action: "UPDATE_PLAYERS",
          strikerId: batterB1Id,
          nonStrikerId: batterB2Id,
          bowlerId: bowlerA1Id,
        }
      ),
      ctx
    );

    // Team B chases target of 12 with 6 + 6
    await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 6,
      }),
      ctx
    );
    const winningBall = await ballPost(
      makeRequest(`https://cricscore.test/api/controller/matches/${matchId}/ball`, "POST", {
        runsOffBat: 6,
      }),
      ctx
    );
    expect((await winningBall.json()).match.innings2_runs).toBe(12);

    // 5. Complete match & verify points table + player_tournament_records sync
    const completeRes = await lifecyclePost(
      makeRequest(
        `https://cricscore.test/api/controller/matches/${matchId}/lifecycle`,
        "POST",
        {
          action: "COMPLETE_MATCH",
          winnerTeamId: teamBId,
          playerOfMatchId: batterB1Id,
        }
      ),
      ctx
    );
    expect(completeRes.status).toBe(200);
    const { match: finalMatch } = await completeRes.json();
    expect(finalMatch.status).toBe("COMPLETED");
    expect(finalMatch.winner_team_id).toBe(teamBId);

    const tournamentRecords = await listPlayerTournamentRecords();
    const a1Record = tournamentRecords[batterA1Id];
    const b1Record = tournamentRecords[batterB1Id];
    const bowlerRecord = tournamentRecords[bowlerB1Id];

    expect(a1Record?.runs).toBe(10);
    expect(a1Record?.fours).toBe(1);
    expect(a1Record?.sixes).toBe(1);
    expect(a1Record?.highest_score).toBe(10);
    expect(a1Record?.matches_played).toBe(1);

    expect(b1Record?.runs).toBe(12);
    expect(b1Record?.sixes).toBe(2);
    expect(b1Record?.highest_score).toBe(12);
    expect(b1Record?.matches_played).toBe(1);

    expect(bowlerRecord?.wickets).toBe(1);
    expect(bowlerRecord?.best_bowling).toMatch(/^1\/\d+/);

    // Dashboard snapshot and player profiles must reflect synced tournament records
    const dashboard = await getDashboardSnapshot();
    const dashBatterB1 = dashboard.players.find((p) => p.id === batterB1Id);
    const dashBowlerB1 = dashboard.players.find((p) => p.id === bowlerB1Id);
    expect(dashBatterB1?.runs_scored).toBe(12);
    expect(dashBowlerB1?.wickets_taken).toBe(1);
    expect(dashboard.playerTournamentRecords?.[batterB1Id]?.runs).toBe(12);
    expect(dashboard.playerTournamentRecords?.[bowlerB1Id]?.wickets).toBe(1);

    const updatedTeamB = (await getTeamById(teamBId))!;
    const updatedTeamA = (await getTeamById(teamAId))!;
    expect(updatedTeamB.matches_won).toBe(1);
    expect(updatedTeamB.points).toBe(2);
    expect(updatedTeamA.matches_lost).toBe(1);
  });
});
