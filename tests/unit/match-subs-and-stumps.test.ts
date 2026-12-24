import { describe, expect, it } from "vitest";
import {
  buildMatchResumedEvent,
  buildMatchSuspendedEvent,
  buildPlayerSubstitutionEvent,
} from "@/lib/notifications";
import { isMatchDecided } from "@/lib/scoring";
import type {
  MatchRecord,
  MatchSubstitutionRecord,
  PlayerRecord,
  TeamRecord,
} from "@/types";

function makeMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: "match-stumps-1",
    match_number: 7,
    title: "Match 7 · Group A",
    venue: "Chinnaswamy Ground",
    scheduled_at: "2026-12-24T04:00:00.000Z",
    resume_at: null,
    status: "LIVE",
    overs_limit: 20,
    team_a_id: "team-a",
    team_b_id: "team-b",
    toss_winner_team_id: "team-a",
    toss_decision: "BAT",
    batting_team_id: "team-a",
    bowling_team_id: "team-b",
    innings1_team_id: "team-a",
    innings2_team_id: "team-b",
    current_innings: 1,
    innings1_runs: 84,
    innings1_wickets: 2,
    innings1_balls: 54,
    innings2_runs: 0,
    innings2_wickets: 0,
    innings2_balls: 0,
    target_runs: null,
    striker_player_id: "p-1",
    non_striker_player_id: "p-2",
    current_bowler_id: "p-9",
    winner_team_id: null,
    result_summary: "",
    player_of_match_id: null,
    controller_user_id: "ctrl-1",
    is_super_over: false,
    created_at: "2026-12-24T04:00:00.000Z",
    updated_at: "2026-12-24T10:30:00.000Z",
    ...overrides,
  };
}

const teamA: TeamRecord = {
  id: "team-a",
  name: "Hubballi Hawks",
  short_code: "HHK",
  primary_color: "#1D4ED8",
  secondary_color: "#0F172A",
  motto: "Play Bold",
  principal_name: "Rajesh",
  principal_email: "",
  principal_phone: "",
  coaching_staff: [],
  max_squad_size: 15,
  purse_limit: 10000000,
  purse_remaining: 5000000,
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
  created_at: "2026-12-24T00:00:00.000Z",
  updated_at: "2026-12-24T00:00:00.000Z",
};

const teamB: TeamRecord = {
  ...teamA,
  id: "team-b",
  name: "Dharwad Dragons",
  short_code: "DRG",
};

const outPlayer: PlayerRecord = {
  id: "p-1",
  name: "Aarav Kulkarni",
  role: "BATTER",
  jersey_number: 18,
  batting_style: "Right-Hand Bat",
  bowling_style: "None",
  nationality: "India",
  base_price: 500000,
  sold_price: 1000000,
  auction_price: 1000000,
  bid_count: 3,
  auction_status: "SOLD",
  team_id: "team-a",
  is_captain: true,
  is_playing_xi: true,
  matches_played: 1,
  runs_scored: 42,
  balls_faced: 28,
  fours: 5,
  sixes: 1,
  highest_score: 42,
  wickets_taken: 0,
  overs_bowled_balls: 0,
  runs_conceded: 0,
  best_bowling: "0/0",
  catches: 0,
  mvp_points: 50,
  created_at: "2026-12-24T00:00:00.000Z",
  updated_at: "2026-12-24T00:00:00.000Z",
};

const inPlayer: PlayerRecord = {
  ...outPlayer,
  id: "p-5",
  name: "Rohan Desai",
  is_captain: false,
  runs_scored: 0,
  balls_faced: 0,
};

describe("Match Substitutions & Stumps (Continue Tomorrow)", () => {
  it("keeps isMatchDecided() false when a match is SUSPENDED (Stumps)", () => {
    const suspendedInn1 = makeMatch({
      status: "SUSPENDED",
      resume_at: "2026-12-25T04:00:00.000Z",
    });
    expect(isMatchDecided(suspendedInn1)).toBe(false);

    const suspendedMidChase = makeMatch({
      status: "SUSPENDED",
      current_innings: 2,
      innings1_runs: 150,
      innings1_wickets: 6,
      innings1_balls: 120,
      target_runs: 151,
      innings2_runs: 98,
      innings2_wickets: 3,
      innings2_balls: 72,
      resume_at: "2026-12-25T04:00:00.000Z",
    });
    expect(isMatchDecided(suspendedMidChase)).toBe(false);
  });

  it("still marks a match decided if winner_team_id is set or target reached", () => {
    const wonChase = makeMatch({
      status: "LIVE",
      current_innings: 2,
      target_runs: 151,
      innings2_runs: 152,
      innings2_wickets: 4,
      innings2_balls: 112,
    });
    expect(isMatchDecided(wonChase)).toBe(true);
  });

  it("emits a deduplicated match-moment notification with match_id:sub:<sub_id> key", () => {
    const match = makeMatch();
    const sub: MatchSubstitutionRecord = {
      id: "sub-uuid-42",
      match_id: match.id,
      team_id: teamA.id,
      out_player_id: outPlayer.id,
      in_player_id: inPlayer.id,
      reason: "Concussion Sub",
      over_ball: "9.0",
      created_by: "ctrl-1",
      created_at: "2026-12-24T10:30:00.000Z",
    };

    const event = buildPlayerSubstitutionEvent({
      match,
      sub,
      team: teamA,
      outPlayer,
      inPlayer,
      teamA,
      teamB,
    });

    expect(event.category).toBe("MOMENT");
    expect(event.event_type).toBe("PLAYER_SUBSTITUTION");
    expect(event.idempotency_key).toBe(`${match.id}:sub:${sub.id}`);
    expect(event.title).toContain(inPlayer.name);
    expect(event.title).toContain(outPlayer.name);
    expect(event.body).toContain("Concussion Sub");
    expect(event.body).toContain("9.0 ov");
  });

  it("emits deduplicated schedule notifications for match suspend and resume in IST", () => {
    const suspended = makeMatch({
      status: "SUSPENDED",
      resume_at: "2026-12-25T04:00:00.000Z", // 09:30 AM IST
    });

    const suspendEvent = buildMatchSuspendedEvent({
      match: suspended,
      teamA,
      teamB,
    });

    expect(suspendEvent.category).toBe("SCHEDULE");
    expect(suspendEvent.event_type).toBe("MATCH_SUSPENDED");
    expect(suspendEvent.idempotency_key).toBe(
      `${suspended.id}:suspended:${suspended.resume_at}`
    );
    expect(suspendEvent.title).toContain("Match will continue tomorrow");
    expect(suspendEvent.body).toContain("IST");

    const resumed = makeMatch({
      status: "LIVE",
      resume_at: null,
      updated_at: "2026-12-25T04:05:12.000Z",
    });

    const resumeEvent = buildMatchResumedEvent({
      match: resumed,
      teamA,
      teamB,
    });

    expect(resumeEvent.category).toBe("SCHEDULE");
    expect(resumeEvent.event_type).toBe("MATCH_RESUMED");
    expect(resumeEvent.idempotency_key).toBe(
      `${resumed.id}:resumed:2026-12-25T04:05`
    );
  });
});
