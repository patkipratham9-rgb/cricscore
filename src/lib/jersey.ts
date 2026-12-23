import type { PlayerRecord, SessionPayload } from "@/types";

export interface JerseyCollisionMember {
  id: string;
  name: string;
}

export interface DuplicateJerseyReport {
  hasDuplicates: boolean;
  conflictCount: number;
  duplicateNumbers: number[];
  conflictingPlayerIds: Set<string>;
  collisionsByNumber: Record<number, JerseyCollisionMember[]>;
}

/**
 * Normalizes a jersey number from numeric or string form into a canonical
 * integer (0-999) matching `public.players.jersey_number`.
 */
export function normalizeJerseyNumber(
  value: number | string | null | undefined
): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const rounded = Math.trunc(value);
    return rounded >= 0 && rounded <= 999 ? rounded : null;
  }
  const trimmed = value.trim();
  if (!trimmed || !/^\d{1,3}$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 999 ? parsed : null;
}

/**
 * Detects duplicate jersey numbers within the same team squad.
 */
export function detectDuplicateJerseys(
  players: Array<Pick<PlayerRecord, "id" | "name" | "team_id" | "jersey_number">>,
  teamId?: string | null
): DuplicateJerseyReport {
  const buckets = new Map<number, JerseyCollisionMember[]>();

  for (const player of players) {
    if (teamId && player.team_id !== teamId) continue;
    const normalized = normalizeJerseyNumber(player.jersey_number);
    if (normalized === null) continue;
    const list = buckets.get(normalized) ?? [];
    list.push({ id: player.id, name: player.name });
    buckets.set(normalized, list);
  }

  const duplicateNumbers: number[] = [];
  const conflictingPlayerIds = new Set<string>();
  const collisionsByNumber: Record<number, JerseyCollisionMember[]> = {};

  for (const [num, members] of buckets.entries()) {
    if (members.length > 1) {
      duplicateNumbers.push(num);
      collisionsByNumber[num] = members;
      for (const m of members) {
        conflictingPlayerIds.add(m.id);
      }
    }
  }

  duplicateNumbers.sort((a, b) => a - b);

  return {
    hasDuplicates: duplicateNumbers.length > 0,
    conflictCount: conflictingPlayerIds.size,
    duplicateNumbers,
    conflictingPlayerIds,
    collisionsByNumber,
  };
}

/**
 * Checks whether the caller is authorized to resolve duplicate jersey numbers
 * on `teamId`. Only the authenticated team_head / team_principal (TEAM role)
 * for that exact team or an ADMIN fallback is permitted.
 */
export function canManageTeamJerseys(
  session: Pick<SessionPayload, "role" | "teamId"> | null | undefined,
  teamId: string | null | undefined
): boolean {
  if (!session || !teamId) return false;
  if (session.role === "ADMIN") return true;
  if (session.role === "TEAM" && session.teamId === teamId) return true;
  return false;
}

/**
 * Returns up to `count` unused jersey numbers on the given squad for quick selection.
 */
export function suggestAvailableJerseyNumbers(
  players: Array<Pick<PlayerRecord, "team_id" | "jersey_number">>,
  teamId: string | null | undefined,
  count = 6
): number[] {
  const taken = new Set<number>();
  for (const p of players) {
    if (teamId && p.team_id !== teamId) continue;
    const num = normalizeJerseyNumber(p.jersey_number);
    if (num !== null) taken.add(num);
  }

  const suggestions: number[] = [];
  for (let candidate = 1; candidate <= 99 && suggestions.length < count; candidate++) {
    if (!taken.has(candidate)) {
      suggestions.push(candidate);
    }
  }
  return suggestions;
}
