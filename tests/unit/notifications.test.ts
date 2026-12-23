import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  buildAuctionLotLiveEvents,
  buildAuctionOutcomeEvents,
  buildMatchReminderEvent,
  buildMatchScheduledEvent,
  buildNotificationIdempotencyKey,
  buildTossNotificationEvent,
  createDefaultNotificationPreferences,
  detectExcitingMomentEvents,
  shouldDeliverNotificationToUser,
} from "@/lib/notifications";
import type { BallEventRecord, MatchRecord, PlayerRecord, TeamRecord } from "@/types";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: () => undefined,
    getAll: () => [],
    set: () => {},
  })),
  headers: vi.fn(async () => new Headers()),
}));

function makeTeam(id: string, name: string, shortCode: string): TeamRecord {
  const now = new Date().toISOString();
  return {
    id,
    name,
    short_code: shortCode,
    logo_url: "",
    primary_color: "#1D4ED8",
    secondary_color: "#FFFFFF",
    motto: "Play Bold",
    principal_name: "Principal",
    principal_email: "",
    principal_phone: "",
    coaching_staff: [],
    purse_limit: 10000000,
    purse_remaining: 8000000,
    max_squad_size: 15,
    matches_played: 0,
    matches_won: 0,
    matches_lost: 0,
    matches_tied: 0,
    points: 0,
    net_run_rate: 0,
    runs_scored: 0,
    overs_faced_balls: 0,
    runs_conceded: 0,
    overs_bowled_balls: 0,
    recent_form: [],
    created_at: now,
    updated_at: now,
  };
}

function makePlayer(id: string, name: string, teamId: string | null): PlayerRecord {
  const now = new Date().toISOString();
  return {
    id,
    name,
    role: "BATTER",
    jersey_number: 7,
    nationality: "India",
    photo_url: "",
    batting_style: "Right-Hand Bat",
    bowling_style: "None",
    stats_summary: "",
    registration_status: "APPROVED",
    team_id: teamId,
    base_price: 500000,
    sold_price: 0,
    auction_price: 0,
    auction_status: "ON_BLOCK",
    bid_count: 1,
    is_captain: false,
    is_playing_xi: true,
    matches_played: 0,
    runs_scored: 0,
    balls_faced: 0,
    fours: 0,
    sixes: 0,
    highest_score: 0,
    wickets_taken: 0,
    overs_bowled_balls: 0,
    runs_conceded: 0,
    best_bowling: "0/0",
    catches: 0,
    mvp_points: 0,
    created_at: now,
    updated_at: now,
  };
}

function makeMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  const now = new Date().toISOString();
  return {
    id: "match-1",
    match_number: 1,
    title: "Match 1 - League Opener",
    venue: "M. Chinnaswamy Stadium",
    scheduled_at: "2026-12-25T13:30:00.000Z", // 7:00 PM IST
    status: "LIVE",
    overs_limit: 5,
    team_a_id: "team-a",
    team_b_id: "team-b",
    team_a_runs: 60,
    team_a_wickets: 3,
    team_a_overs: 5.0,
    team_b_runs: 50,
    team_b_wickets: 2,
    team_b_overs: 4.1,
    controller_user_id: null,
    toss_winner_team_id: "team-a",
    toss_decision: "BAT",
    current_innings: 2,
    batting_team_id: "team-b",
    bowling_team_id: "team-a",
    innings1_team_id: "team-a",
    innings1_runs: 60,
    innings1_wickets: 3,
    innings1_balls: 30,
    innings1_overs: 5.0,
    innings2_team_id: "team-b",
    innings2_runs: 50,
    innings2_wickets: 2,
    innings2_balls: 25,
    innings2_overs: 4.1,
    target_runs: 61,
    striker_player_id: "player-bat",
    non_striker_player_id: "player-ns",
    current_bowler_id: "player-bowl",
    winner_team_id: null,
    result_summary: "",
    player_of_match_id: null,
    is_super_over: false,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeBall(overrides: Partial<BallEventRecord> = {}): BallEventRecord {
  return {
    id: "ball-1",
    match_id: "match-1",
    innings_number: 2,
    sequence_number: 26,
    over_number: 4,
    ball_in_over: 2,
    legal_ball: true,
    batting_team_id: "team-b",
    bowling_team_id: "team-a",
    striker_id: "player-bat",
    non_striker_id: "player-ns",
    bowler_id: "player-bowl",
    runs_off_bat: 0,
    extra_runs: 0,
    extra_type: "NONE",
    is_wicket: false,
    wicket_type: null,
    dismissed_player_id: null,
    commentary: "",
    total_runs_after: 50,
    total_wickets_after: 2,
    total_legal_balls_after: 26,
    created_by_user_id: "ctrl-1",
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

describe("Notification Engine & Targeting", () => {
  const teamA = makeTeam("team-a", "Hubballi Hawks", "HHK");
  const teamB = makeTeam("team-b", "Dharwad Dragons", "DRG");
  const teamC = makeTeam("team-c", "Belagavi Blazers", "BLZ");
  const teamMap = new Map([
    [teamA.id, teamA],
    [teamB.id, teamB],
    [teamC.id, teamC],
  ]);

  const batter = makePlayer("player-bat", "Virat K", "team-b");
  const bowler = makePlayer("player-bowl", "Jasprit B", "team-a");
  const playerMap = new Map([
    [batter.id, batter],
    [bowler.id, bowler],
  ]);

  it("formats schedule & reminder alerts in IST with deterministic idempotency keys", () => {
    const match = makeMatch({ status: "UPCOMING" });
    const sched = buildMatchScheduledEvent(match, teamA, teamB);
    const rem = buildMatchReminderEvent(match, teamA, teamB);
    const toss = buildTossNotificationEvent(match, teamA, teamB, teamA);

    expect(sched.idempotency_key).toBe("match-1:MATCH_SCHEDULED");
    expect(sched.body).toContain("IST");
    expect(rem.idempotency_key).toBe("match-1:MATCH_REMINDER");
    expect(rem.body).toContain("IST");
    expect(toss.idempotency_key).toBe("match-1:TOSS_RESULT");
    expect(toss.title).toContain("HHK chose to BAT");
  });

  it("detects wickets, 50/100 milestones, final-over chase tension, and match-won alerts", () => {
    const prev = makeMatch({ innings2_runs: 46, innings2_balls: 24 });
    const priorBalls: BallEventRecord[] = [
      makeBall({
        id: "b-prev",
        sequence_number: 1,
        runs_off_bat: 46,
        total_runs_after: 46,
        total_legal_balls_after: 24,
      }),
    ];
    const fiftyBall = makeBall({
      id: "b-50",
      sequence_number: 25,
      over_number: 4,
      ball_in_over: 1,
      runs_off_bat: 4,
      total_runs_after: 50,
      total_legal_balls_after: 25,
    });
    const updatedAfter50 = makeMatch({ innings2_runs: 50, innings2_balls: 25 });

    const events50 = detectExcitingMomentEvents({
      previousMatch: prev,
      updatedMatch: updatedAfter50,
      ball: fiftyBall,
      allMatchBalls: [...priorBalls, fiftyBall],
      teamMap,
      playerMap,
    });
    expect(events50.some((e) => e.event_type === "MILESTONE_50")).toBe(true);
    expect(events50.some((e) => e.event_type === "FINAL_OVER_TENSION")).toBe(true);
    expect(
      events50.find((e) => e.event_type === "MILESTONE_50")?.idempotency_key
    ).toBe("match-1:25:MILESTONE_50");

    // Wicket detection
    const wktBall = makeBall({
      sequence_number: 26,
      is_wicket: true,
      wicket_type: "BOWLED",
      dismissed_player_id: batter.id,
      total_wickets_after: 3,
      total_legal_balls_after: 26,
    });
    const eventsWkt = detectExcitingMomentEvents({
      previousMatch: updatedAfter50,
      updatedMatch: makeMatch({ innings2_runs: 50, innings2_wickets: 3, innings2_balls: 26 }),
      ball: wktBall,
      allMatchBalls: [...priorBalls, fiftyBall, wktBall],
      teamMap,
      playerMap,
    });
    expect(eventsWkt.some((e) => e.event_type === "WICKET")).toBe(true);
    expect(
      eventsWkt.find((e) => e.event_type === "WICKET")?.idempotency_key
    ).toBe("match-1:26:WICKET");

    // Match won detection on target completion
    const winningBall = makeBall({
      sequence_number: 27,
      runs_off_bat: 6,
      total_runs_after: 62,
      total_legal_balls_after: 27,
    });
    const eventsWon = detectExcitingMomentEvents({
      previousMatch: makeMatch({ innings2_runs: 56, innings2_balls: 26 }),
      updatedMatch: makeMatch({
        innings2_runs: 62,
        innings2_balls: 27,
        winner_team_id: "team-b",
        result_summary: "Dharwad Dragons won by 8 wickets",
      }),
      ball: winningBall,
      allMatchBalls: [winningBall],
      teamMap,
      playerMap,
    });
    expect(eventsWon.some((e) => e.event_type === "MATCH_WON")).toBe(true);
    expect(eventsWon.some((e) => e.event_type === "FINAL_OVER_TENSION")).toBe(false);
  });

  it("suppresses ALL post-win extra-run alerts once a match is already decided", () => {
    const alreadyWon = makeMatch({
      innings2_runs: 62,
      innings2_balls: 27,
      winner_team_id: "team-b",
      result_summary: "Dharwad Dragons won by 8 wickets",
    });
    const extraBall = makeBall({
      sequence_number: 28,
      runs_off_bat: 6,
      is_wicket: true,
      total_runs_after: 68,
    });
    const events = detectExcitingMomentEvents({
      previousMatch: alreadyWon,
      updatedMatch: makeMatch({ innings2_runs: 68, winner_team_id: "team-b" }),
      ball: extraBall,
      allMatchBalls: [extraBall],
      teamMap,
      playerMap,
    });
    expect(events).toEqual([]);
  });

  it("honors per-user toggles, team follows, Phase 2 unlock, and Player Reference ID alerts", () => {
    const pref = createDefaultNotificationPreferences("user-1");
    pref.moments_enabled = false;
    pref.followed_team_ids = ["team-c"];

    const schedForAB = buildMatchScheduledEvent(makeMatch(), teamA, teamB);
    expect(
      shouldDeliverNotificationToUser({
        pref,
        event: schedForAB,
        userId: "user-1",
      })
    ).toBe(false);

    // Following team-a enables AB schedule alerts
    pref.followed_team_ids = ["team-a"];
    expect(
      shouldDeliverNotificationToUser({
        pref,
        event: schedForAB,
        userId: "user-1",
      })
    ).toBe(true);

    // Moments disabled suppresses wicket alerts even for followed teams
    const wicketEvent = {
      category: "MOMENT" as const,
      event_type: "WICKET" as const,
      title: "Wicket!",
      body: "Out",
      href: "/dashboard",
      team_ids: ["team-a", "team-b"],
      idempotency_key: buildNotificationIdempotencyKey({
        matchId: "match-1",
        sequence: 5,
        eventType: "WICKET",
      }),
    };
    expect(
      shouldDeliverNotificationToUser({
        pref,
        event: wicketEvent,
        userId: "user-1",
      })
    ).toBe(false);

    // Auction lot live + Player Reference ID direct alert + Phase 2 unlock
    const lotEvents = buildAuctionLotLiveEvents(batter, ["user-1"]);
    const refEvent = lotEvents.find((e) => e.event_type === "PLAYER_REF_UPDATE")!;
    expect(refEvent.reference_id).toMatch(/^REG-/);
    expect(
      shouldDeliverNotificationToUser({
        pref,
        event: refEvent,
        userId: "user-1",
        ownedPlayerIds: new Set([batter.id]),
      })
    ).toBe(true);
    expect(
      shouldDeliverNotificationToUser({
        pref,
        event: refEvent,
        userId: "other-user",
      })
    ).toBe(false);

    // Phase 2 unlock delivers to all users with auction_enabled regardless of team follows
    const soldAndUnlock = buildAuctionOutcomeEvents({
      player: batter,
      outcome: "SOLD",
      winningTeam: teamB,
      soldPrice: 1200000,
      ownerUserIds: ["user-1"],
      unlockedPhase2: true,
    });
    const phase2Event = soldAndUnlock.find(
      (e) => e.event_type === "AUCTION_PHASE2_UNLOCKED"
    )!;
    expect(phase2Event).toBeDefined();
    expect(
      shouldDeliverNotificationToUser({
        pref: { ...pref, followed_team_ids: ["team-c"], auction_enabled: true },
        event: phase2Event,
        userId: "user-1",
      })
    ).toBe(true);
  });

  it("enforces 401 Unauthorized on notification & preferences API routes for unauthenticated callers", async () => {
    const notificationsRoute = await import("@/app/api/notifications/route");
    const prefsRoute = await import("@/app/api/notifications/preferences/route");

    const resList = await notificationsRoute.GET(
      new NextRequest("http://localhost:3000/api/notifications")
    );
    expect(resList.status).toBe(401);

    const resMark = await notificationsRoute.PATCH(
      new NextRequest("http://localhost:3000/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ markAll: true }),
      })
    );
    expect(resMark.status).toBe(401);

    const resPrefs = await prefsRoute.PATCH(
      new NextRequest("http://localhost:3000/api/notifications/preferences", {
        method: "PATCH",
        body: JSON.stringify({ schedule_enabled: false }),
      })
    );
    expect(resPrefs.status).toBe(401);
  });

  it("deduplicates notifications by idempotency key and retracts cleanly on undo/reopen", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const prevPath = process.env.CRICSCORE_TEST_STORE_PATH;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    process.env.CRICSCORE_TEST_STORE_PATH = `/tmp/cricscore-notif-test-${Date.now()}.json`;

    try {
      const store = await import("@/lib/store");
      store.resetLocalStoreCacheForTests();
      const createdUser = await store.createUser({
        username: "notif_tester",
        email: "notif_tester@example.com",
        password_hash: "$2a$12$abcdefghijklmnopqrstuv123456789012345678901234567890",
        role: "USER",
        display_name: "Notification Tester",
      });
      const userId = createdUser.id;

      const wicketEvent = {
        category: "MOMENT" as const,
        event_type: "WICKET" as const,
        title: "Wicket! Batter out (HHK vs DRG)",
        body: "Bowled on delivery 12.",
        href: "/dashboard",
        match_id: "match-dedup-1",
        team_ids: ["team-a", "team-b"],
        idempotency_key: buildNotificationIdempotencyKey({
          matchId: "match-dedup-1",
          sequence: 12,
          eventType: "WICKET",
        }),
      };

      // Fan out twice — duplicate key must be ignored
      const firstInsert = await store.fanOutNotificationEvents([wicketEvent]);
      const secondInsert = await store.fanOutNotificationEvents([wicketEvent]);
      expect(firstInsert).toBeGreaterThan(0);
      expect(secondInsert).toBe(0);

      const inbox1 = await store.listUserNotifications(userId);
      const matching = inbox1.notifications.filter(
        (n) => n.idempotency_key === "match-dedup-1:12:WICKET"
      );
      expect(matching).toHaveLength(1);
      expect(inbox1.unreadCount).toBeGreaterThanOrEqual(1);

      // Retract delivery 12 (simulating Undo Last Delivery)
      const retracted = await store.retractMatchNotifications("match-dedup-1", {
        sequenceNumber: 12,
        includeMatchWon: true,
      });
      expect(retracted).toBeGreaterThan(0);

      const inbox2 = await store.listUserNotifications(userId);
      expect(
        inbox2.notifications.some(
          (n) => n.idempotency_key === "match-dedup-1:12:WICKET"
        )
      ).toBe(false);

      // Re-scoring delivery 12 cleanly emits a fresh alert with the same idempotency key
      const reInserted = await store.fanOutNotificationEvents([wicketEvent]);
      expect(reInserted).toBeGreaterThan(0);

      // Mark read clears unread count
      const marked = await store.markUserNotificationsRead(userId, { markAll: true });
      expect(marked.updated).toBeGreaterThanOrEqual(1);
      const inbox3 = await store.listUserNotifications(userId);
      expect(inbox3.unreadCount).toBe(0);
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      process.env.CRICSCORE_TEST_STORE_PATH = prevPath;
    }
  });
});
