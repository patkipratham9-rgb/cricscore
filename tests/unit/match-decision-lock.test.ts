import { describe, expect, it } from "vitest";
import { getMatchDecisionInfo, isMatchDecided } from "@/lib/scoring";
import type { MatchRecord } from "@/types";

function makeMatch(overrides: Partial<MatchRecord> = {}): MatchRecord {
  const now = new Date().toISOString();
  return {
    id: "00000000-0000-4000-8000-000000000001",
    match_number: 1,
    title: "Qualifier 1",
    venue: "Central Stadium",
    scheduled_at: now,
    status: "LIVE",
    overs_limit: 20,
    team_a_id: "00000000-0000-4000-8000-000000000010",
    team_b_id: "00000000-0000-4000-8000-000000000020",
    controller_user_id: null,
    toss_winner_team_id: "00000000-0000-4000-8000-000000000010",
    toss_decision: "BAT",
    current_innings: 1,
    batting_team_id: "00000000-0000-4000-8000-000000000010",
    bowling_team_id: "00000000-0000-4000-8000-000000000020",
    innings1_team_id: "00000000-0000-4000-8000-000000000010",
    innings1_runs: 145,
    innings1_wickets: 6,
    innings1_balls: 120,
    innings2_team_id: "00000000-0000-4000-8000-000000000020",
    innings2_runs: 0,
    innings2_wickets: 0,
    innings2_balls: 0,
    target_runs: null,
    striker_player_id: null,
    non_striker_player_id: null,
    current_bowler_id: null,
    winner_team_id: null,
    result_summary: "",
    player_of_match_id: null,
    is_super_over: false,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("isMatchDecided & getMatchDecisionInfo (Hard-Lock Scoring)", () => {
  it("keeps an active 1st-innings LIVE match unlocked", () => {
    const m = makeMatch({ status: "LIVE", current_innings: 1 });
    expect(isMatchDecided(m)).toBe(false);
    expect(getMatchDecisionInfo(m).decided).toBe(false);
  });

  it("locks when status is COMPLETED (case-insensitive)", () => {
    const upper = makeMatch({ status: "COMPLETED", result_summary: "Team A won" });
    expect(isMatchDecided(upper)).toBe(true);
    expect(getMatchDecisionInfo(upper).reason).toBe("COMPLETED");

    expect(isMatchDecided({ status: "completed" })).toBe(true);
  });

  it("locks when winner_team_id or camelCase winnerTeamId is set", () => {
    const m = makeMatch({
      status: "LIVE",
      winner_team_id: "00000000-0000-4000-8000-000000000010",
    });
    expect(isMatchDecided(m)).toBe(true);
    expect(getMatchDecisionInfo(m).reason).toBe("WINNER_DECLARED");

    expect(
      isMatchDecided({
        status: "LIVE",
        winnerTeamId: "00000000-0000-4000-8000-000000000020",
      })
    ).toBe(true);
  });

  it("keeps 2nd innings unlocked while chase is still short of target", () => {
    const m = makeMatch({
      status: "LIVE",
      current_innings: 2,
      batting_team_id: "00000000-0000-4000-8000-000000000020",
      bowling_team_id: "00000000-0000-4000-8000-000000000010",
      innings1_runs: 150,
      target_runs: 151,
      innings2_runs: 150,
      innings2_wickets: 5,
      innings2_balls: 114,
    });
    expect(isMatchDecided(m)).toBe(false);
  });

  it("immediately locks when 2nd-innings chasing team reaches or passes target", () => {
    const m = makeMatch({
      status: "LIVE",
      current_innings: 2,
      batting_team_id: "00000000-0000-4000-8000-000000000020",
      bowling_team_id: "00000000-0000-4000-8000-000000000010",
      innings1_runs: 150,
      target_runs: 151,
      innings2_runs: 154,
      innings2_wickets: 4,
      innings2_balls: 112,
    });
    const info = getMatchDecisionInfo(m);
    expect(info.decided).toBe(true);
    expect(info.reason).toBe("TARGET_CHASED");
    expect(info.winnerTeamId).toBe(m.innings2_team_id);
    expect(info.summary).toContain("won by 6 wickets");
  });

  it("immediately locks when chasing team is all out or overs finish below target", () => {
    const allOut = makeMatch({
      status: "LIVE",
      current_innings: 2,
      innings1_runs: 160,
      target_runs: 161,
      innings2_runs: 148,
      innings2_wickets: 10,
      innings2_balls: 105,
    });
    const allOutInfo = getMatchDecisionInfo(allOut);
    expect(allOutInfo.decided).toBe(true);
    expect(allOutInfo.reason).toBe("DEFENDING_WIN");
    expect(allOutInfo.winnerTeamId).toBe(allOut.innings1_team_id);
    expect(allOutInfo.summary).toContain("won by 12 runs");

    const oversDone = makeMatch({
      status: "LIVE",
      current_innings: 2,
      overs_limit: 10,
      innings1_runs: 95,
      target_runs: 96,
      innings2_runs: 90,
      innings2_wickets: 6,
      innings2_balls: 60,
    });
    expect(isMatchDecided(oversDone)).toBe(true);
  });

  it("keeps scoring unlocked when Super Over is explicitly active on an in-progress match", () => {
    const tiedSuperOver = makeMatch({
      status: "LIVE",
      current_innings: 2,
      overs_limit: 20,
      innings1_runs: 150,
      target_runs: 151,
      innings2_runs: 152,
      innings2_wickets: 7,
      innings2_balls: 120,
      is_super_over: true,
    });
    expect(isMatchDecided(tiedSuperOver)).toBe(false);
    expect(isMatchDecided(makeMatch({ status: "LIVE", current_innings: 2, innings1_runs: 100, target_runs: 101, innings2_runs: 101 }), { superOverActive: true })).toBe(false);
  });

  it("still locks a COMPLETED match even if is_super_over flag was true", () => {
    const doneSuperOver = makeMatch({
      status: "COMPLETED",
      is_super_over: true,
      winner_team_id: "00000000-0000-4000-8000-000000000010",
    });
    expect(isMatchDecided(doneSuperOver)).toBe(true);
  });
});
