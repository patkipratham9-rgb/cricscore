/**
 * CricScore: INR Price-Band Live Auction Bid Increment Engine
 *
 * Opening Bid (bidCount === 0):
 *   - Locks at player's `base_price` (or `base_price + ₹50,000` if `openingRaise` is enabled).
 *
 * Price-Band Escalation Rules (for subsequent bids based on `currentBid`):
 *   - Slab 1: Up to ₹10,00,000 (₹10 lakh)          -> +₹50,000 (toggleable to +₹25,000)
 *   - Slab 2: ₹10,00,000 to ₹20,00,000 (₹10L–₹20L) -> +₹1,00,000 (+₹1 lakh)
 *   - Slab 3: ₹20,00,000 to ₹50,00,000 (₹20L–₹50L) -> +₹2,00,000 (+₹2 lakh)
 *   - Slab 4: Above ₹50,00,000 (Above ₹50 lakh)    -> +₹2,50,000 (+₹2.5 lakh, toggleable to +₹5,00,000)
 *
 * Controllers may also supply an optional positive `customIncrement` override.
 */

export type LowBandStep = 25_000 | 50_000;
export type HighBandStep = 250_000 | 500_000;

export interface AuctionBidOptions {
  lowBandStep?: LowBandStep;
  highBandStep?: HighBandStep;
  openingRaise?: boolean;
  customIncrement?: number | null;
}

export interface BidCalculationResult {
  nextBid: number;
  increment: number;
  nextBidNumber: number;
  slabIndex: number;
  slabRange: string;
  tierIndex: number;
  tierLabel: string;
  isOpeningBid: boolean;
  isCustomOverride: boolean;
}

export interface PurseValidationResult {
  canBid: boolean;
  maxAllowedBid: number;
  reservedAmount: number;
  slotsRemaining: number;
  reason?: string;
}

export const SLAB_1_CEILING = 1_000_000; // ₹10 Lakh
export const SLAB_2_CEILING = 2_000_000; // ₹20 Lakh
export const SLAB_3_CEILING = 5_000_000; // ₹50 Lakh

export const SLAB_1_DEFAULT_STEP: LowBandStep = 50_000;
export const SLAB_1_ALT_STEP: LowBandStep = 25_000;
export const SLAB_2_STEP = 100_000; // ₹1 Lakh
export const SLAB_3_STEP = 200_000; // ₹2 Lakh
export const SLAB_4_DEFAULT_STEP: HighBandStep = 250_000; // ₹2.5 Lakh
export const SLAB_4_ALT_STEP: HighBandStep = 500_000; // ₹5 Lakh
export const OPENING_RAISE_STEP = 50_000;

export const DEFAULT_MIN_SQUAD_TARGET = 11;
export const DEFAULT_MAX_SQUAD_SIZE = 15;
export const DEFAULT_MIN_SLOT_RESERVE = 200_000;

function formatStepShort(amount: number): string {
  if (amount >= 100_000) {
    const lakhs = amount / 100_000;
    const formatted = Number.isInteger(lakhs) ? String(lakhs) : lakhs.toFixed(1);
    return `₹${formatted} L`;
  }
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function getPriceBandIncrement(
  currentBid: number,
  options?: Pick<AuctionBidOptions, "lowBandStep" | "highBandStep" | "customIncrement">
): {
  increment: number;
  slabIndex: number;
  slabRange: string;
  tierLabel: string;
  isCustomOverride: boolean;
} {
  const custom = options?.customIncrement;
  if (typeof custom === "number" && Number.isFinite(custom) && custom > 0) {
    const rounded = Math.round(custom);
    return {
      increment: rounded,
      slabIndex: 0,
      slabRange: "Custom Override",
      tierLabel: `Controller Override (+₹${rounded.toLocaleString("en-IN")})`,
      isCustomOverride: true,
    };
  }

  const safeBid = Math.max(0, Math.floor(currentBid));
  const lowStep: LowBandStep =
    options?.lowBandStep === SLAB_1_ALT_STEP ? SLAB_1_ALT_STEP : SLAB_1_DEFAULT_STEP;
  const highStep: HighBandStep =
    options?.highBandStep === SLAB_4_ALT_STEP ? SLAB_4_ALT_STEP : SLAB_4_DEFAULT_STEP;

  if (safeBid < SLAB_1_CEILING) {
    return {
      increment: lowStep,
      slabIndex: 1,
      slabRange: "Up to ₹10L",
      tierLabel: `Slab 1 (Up to ₹10L) · +${formatStepShort(lowStep)}`,
      isCustomOverride: false,
    };
  }
  if (safeBid < SLAB_2_CEILING) {
    return {
      increment: SLAB_2_STEP,
      slabIndex: 2,
      slabRange: "₹10L – ₹20L",
      tierLabel: "Slab 2 (₹10L – ₹20L) · +₹1 L",
      isCustomOverride: false,
    };
  }
  if (safeBid < SLAB_3_CEILING) {
    return {
      increment: SLAB_3_STEP,
      slabIndex: 3,
      slabRange: "₹20L – ₹50L",
      tierLabel: "Slab 3 (₹20L – ₹50L) · +₹2 L",
      isCustomOverride: false,
    };
  }
  return {
    increment: highStep,
    slabIndex: 4,
    slabRange: "Above ₹50L",
    tierLabel: `Slab 4 (Above ₹50L) · +${formatStepShort(highStep)}`,
    isCustomOverride: false,
  };
}

/**
 * Pure INR price-band next-bid calculator.
 * Given an active `currentBid`, returns the exact raised bid according to the
 * active INR slab (<= ₹10L, ₹10L-₹20L, ₹20L-₹50L, > ₹50L).
 */
export function calculateNextBid(
  currentBid: number,
  options?: {
    lowBandStep?: LowBandStep;
    highBandStep?: HighBandStep;
  }
): number {
  const safeCurrent = Math.max(0, Math.floor(currentBid));
  const band = getPriceBandIncrement(safeCurrent, options);
  return safeCurrent + band.increment;
}

/**
 * Computes full next-bid metadata for the Auction Stage & Live Viewer,
 * handling both the Opening Bid (`bidCount === 0`) and Price-Band Raises (`bidCount >= 1`).
 */
export function calculateNextBidDetails(
  currentBid: number,
  basePrice: number,
  bidCount: number,
  options?: AuctionBidOptions | number | null
): BidCalculationResult {
  const normalizedOpts: AuctionBidOptions =
    typeof options === "number"
      ? { customIncrement: options }
      : options && typeof options === "object"
        ? options
        : {};

  const safeBase = Math.max(0, Math.floor(basePrice));
  const safeCurrent = Math.max(0, Math.floor(currentBid));
  const safeCount = Math.max(0, Math.floor(bidCount));
  const nextBidNumber = safeCount + 1;

  // Opening bid (first team bidding on a newly staged player)
  if (safeCount === 0 && safeCurrent === 0) {
    const custom = normalizedOpts.customIncrement;
    if (typeof custom === "number" && Number.isFinite(custom) && custom > 0) {
      const inc = Math.round(custom);
      return {
        nextBid: safeBase + inc,
        increment: inc,
        nextBidNumber,
        slabIndex: 0,
        slabRange: "Opening Override",
        tierIndex: 0,
        tierLabel: `Opening Override (+₹${inc.toLocaleString("en-IN")})`,
        isOpeningBid: true,
        isCustomOverride: true,
      };
    }

    if (normalizedOpts.openingRaise) {
      return {
        nextBid: safeBase + OPENING_RAISE_STEP,
        increment: OPENING_RAISE_STEP,
        nextBidNumber,
        slabIndex: 1,
        slabRange: "Opening Raise",
        tierIndex: 1,
        tierLabel: "Opening Bid · Base + ₹50,000",
        isOpeningBid: true,
        isCustomOverride: false,
      };
    }

    const previewBand = getPriceBandIncrement(safeBase, normalizedOpts);
    return {
      nextBid: safeBase,
      increment: 0,
      nextBidNumber,
      slabIndex: previewBand.slabIndex,
      slabRange: previewBand.slabRange,
      tierIndex: previewBand.slabIndex,
      tierLabel: `Opening Bid · Base Price (${previewBand.slabRange})`,
      isOpeningBid: true,
      isCustomOverride: false,
    };
  }

  // Subsequent bids: apply INR price-band increment on top of current highest bid
  const anchorAmount = Math.max(safeCurrent, safeBase);
  const band = getPriceBandIncrement(anchorAmount, normalizedOpts);

  return {
    nextBid: anchorAmount + band.increment,
    increment: band.increment,
    nextBidNumber,
    slabIndex: band.slabIndex,
    slabRange: band.slabRange,
    tierIndex: band.slabIndex,
    tierLabel: band.tierLabel,
    isOpeningBid: false,
    isCustomOverride: band.isCustomOverride,
  };
}

/**
 * Validates whether a team can safely place `proposedBid` while keeping
 * minimum reserve funds for remaining Playing XI slots.
 */
export function validateTeamPurseForBid(params: {
  purseRemaining: number;
  currentSquadCount: number;
  proposedBid: number;
  maxSquadSize?: number;
  minSquadTarget?: number;
  minSlotReserve?: number;
}): PurseValidationResult {
  const maxSquad = params.maxSquadSize ?? DEFAULT_MAX_SQUAD_SIZE;
  const minTarget = Math.min(maxSquad, params.minSquadTarget ?? DEFAULT_MIN_SQUAD_TARGET);
  const reservePerSlot = params.minSlotReserve ?? DEFAULT_MIN_SLOT_RESERVE;

  const slotsRemaining = Math.max(0, maxSquad - params.currentSquadCount);
  if (slotsRemaining <= 0) {
    return {
      canBid: false,
      maxAllowedBid: 0,
      reservedAmount: 0,
      slotsRemaining: 0,
      reason: `Squad full (${params.currentSquadCount}/${maxSquad} players).`,
    };
  }

  const slotsNeedingReserve = Math.max(0, minTarget - params.currentSquadCount - 1);
  const reservedAmount = slotsNeedingReserve * reservePerSlot;
  const maxAllowedBid = Math.max(0, params.purseRemaining - reservedAmount);

  if (params.proposedBid > params.purseRemaining) {
    return {
      canBid: false,
      maxAllowedBid,
      reservedAmount,
      slotsRemaining,
      reason: `Exceeds remaining purse (₹${params.purseRemaining.toLocaleString("en-IN")}).`,
    };
  }

  if (params.proposedBid > maxAllowedBid) {
    return {
      canBid: false,
      maxAllowedBid,
      reservedAmount,
      slotsRemaining,
      reason: `Must keep ₹${reservedAmount.toLocaleString(
        "en-IN"
      )} reserved for ${slotsNeedingReserve} remaining mandatory squad slot(s). Max safe bid: ₹${maxAllowedBid.toLocaleString(
        "en-IN"
      )}.`,
    };
  }

  return {
    canBid: true,
    maxAllowedBid,
    reservedAmount,
    slotsRemaining,
  };
}

// =============================================================================
// TWO-PHASE LIVE AUCTION & MANDATORY PLAYING XI SQUAD COMPOSITION RULES
// =============================================================================
// Phase 1 (Mandatory 11-Player Playing XI per team):
//   - 5 Batters total (BATTER + WICKET_KEEPER), including at least 1 WICKET_KEEPER
//     -> If wicketkeepers === 0 and batters === 4, the 5th batter slot is strictly
//        reserved for a WICKET_KEEPER.
//   - 2 All-Rounders (ALL_ROUNDER)
//   - 4 Specialist Bowlers (BOWLER)
//   - Once a team hits 11 players in Phase 1, it is locked ("Playing XI Complete")
//     until EVERY team in the auction completes its 11-player Playing XI.
// Phase 2 (Extras Round):
//   - Unlocks automatically once all teams have >= 11 players.
//   - Teams may bid on any role up to max_squad_size (purse permitting).

export const PHASE1_QUOTAS = {
  TOTAL_XI: 11,
  BATTER_POOL: 5,
  MIN_WICKETKEEPERS: 1,
  ALL_ROUNDERS: 2,
  BOWLERS: 4,
} as const;

export type AuctionPhaseNumber = 1 | 2;

export type AuctionEligibilityCode =
  | "ELIGIBLE"
  | "SQUAD_FULL"
  | "PLAYING_XI_LOCKED"
  | "QUOTA_FULL"
  | "WK_SLOT_RESERVED";

export interface TeamSquadComposition {
  batters: number; // Combined BATTER + WICKET_KEEPER
  pureBatters: number; // BATTER only
  wicketkeepers: number; // WICKET_KEEPER only
  allRounders: number;
  bowlers: number;
  totalPlayers: number;
  phase1Complete: boolean;
  wkSlotReserved: boolean;
  remaining: {
    batters: number;
    wicketkeepers: number;
    allRounders: number;
    bowlers: number;
    toPlayingXI: number;
  };
}

export interface AuctionPhaseSummary {
  phase: AuctionPhaseNumber;
  allTeamsPhase1Complete: boolean;
  teamsCompletedCount: number;
  totalTeamsCount: number;
  compositionsByTeam: Record<string, TeamSquadComposition>;
}

export interface AuctionRoleEligibilityResult {
  eligible: boolean;
  code: AuctionEligibilityCode;
  phase: AuctionPhaseNumber;
  allTeamsPhase1Complete: boolean;
  lockedForWaitGate: boolean;
  statusBadge: string | null;
  reason?: string;
  composition: TeamSquadComposition;
}

export function computeTeamSquadComposition(
  players: Array<{ team_id: string | null; role: string }>,
  teamId: string
): TeamSquadComposition {
  let pureBatters = 0;
  let wicketkeepers = 0;
  let allRounders = 0;
  let bowlers = 0;

  for (const p of players) {
    if (p.team_id !== teamId) continue;
    if (p.role === "BATTER") pureBatters += 1;
    else if (p.role === "WICKET_KEEPER") wicketkeepers += 1;
    else if (p.role === "ALL_ROUNDER") allRounders += 1;
    else if (p.role === "BOWLER") bowlers += 1;
  }

  const batters = pureBatters + wicketkeepers;
  const totalPlayers = batters + allRounders + bowlers;
  const phase1Complete = totalPlayers >= PHASE1_QUOTAS.TOTAL_XI;
  const wkSlotReserved =
    !phase1Complete &&
    wicketkeepers < PHASE1_QUOTAS.MIN_WICKETKEEPERS &&
    batters >= PHASE1_QUOTAS.BATTER_POOL - PHASE1_QUOTAS.MIN_WICKETKEEPERS;

  return {
    batters,
    pureBatters,
    wicketkeepers,
    allRounders,
    bowlers,
    totalPlayers,
    phase1Complete,
    wkSlotReserved,
    remaining: {
      batters: Math.max(0, PHASE1_QUOTAS.BATTER_POOL - batters),
      wicketkeepers: Math.max(0, PHASE1_QUOTAS.MIN_WICKETKEEPERS - wicketkeepers),
      allRounders: Math.max(0, PHASE1_QUOTAS.ALL_ROUNDERS - allRounders),
      bowlers: Math.max(0, PHASE1_QUOTAS.BOWLERS - bowlers),
      toPlayingXI: Math.max(0, PHASE1_QUOTAS.TOTAL_XI - totalPlayers),
    },
  };
}

export function computeAuctionPhaseState(
  teams: Array<{ id: string }>,
  players: Array<{ team_id: string | null; role: string }>
): AuctionPhaseSummary {
  const compositionsByTeam: Record<string, TeamSquadComposition> = {};
  let teamsCompletedCount = 0;

  for (const t of teams) {
    const comp = computeTeamSquadComposition(players, t.id);
    compositionsByTeam[t.id] = comp;
    if (comp.phase1Complete) {
      teamsCompletedCount += 1;
    }
  }

  const totalTeamsCount = teams.length;
  const allTeamsPhase1Complete =
    totalTeamsCount > 0 && teamsCompletedCount === totalTeamsCount;

  return {
    phase: allTeamsPhase1Complete ? 2 : 1,
    allTeamsPhase1Complete,
    teamsCompletedCount,
    totalTeamsCount,
    compositionsByTeam,
  };
}

export function evaluateTeamBidEligibility(params: {
  teams: Array<{ id: string; max_squad_size?: number }>;
  players: Array<{ team_id: string | null; role: string }>;
  teamId: string;
  playerRole?: string | null;
  maxSquadSize?: number;
}): AuctionRoleEligibilityResult {
  const phaseState = computeAuctionPhaseState(params.teams, params.players);
  const teamObj = params.teams.find((t) => t.id === params.teamId);
  const maxSquad =
    params.maxSquadSize ?? teamObj?.max_squad_size ?? DEFAULT_MAX_SQUAD_SIZE;
  const composition =
    phaseState.compositionsByTeam[params.teamId] ??
    computeTeamSquadComposition(params.players, params.teamId);

  if (composition.totalPlayers >= maxSquad) {
    return {
      eligible: false,
      code: "SQUAD_FULL",
      phase: phaseState.phase,
      allTeamsPhase1Complete: phaseState.allTeamsPhase1Complete,
      lockedForWaitGate: false,
      statusBadge: `Squad Full (${composition.totalPlayers}/${maxSquad})`,
      reason: `Squad full (${composition.totalPlayers}/${maxSquad} players).`,
      composition,
    };
  }

  if (phaseState.phase === 1) {
    if (composition.totalPlayers >= PHASE1_QUOTAS.TOTAL_XI) {
      return {
        eligible: false,
        code: "PLAYING_XI_LOCKED",
        phase: 1,
        allTeamsPhase1Complete: false,
        lockedForWaitGate: true,
        statusBadge: "Playing XI Complete · Waiting for other teams",
        reason:
          "Playing XI Complete (11/11). Waiting for all other teams to finish their Playing XI before Phase 2 (Extras Round) unlocks.",
        composition,
      };
    }

    const role = params.playerRole;
    if (role === "BATTER") {
      if (composition.batters >= PHASE1_QUOTAS.BATTER_POOL) {
        return {
          eligible: false,
          code: "QUOTA_FULL",
          phase: 1,
          allTeamsPhase1Complete: false,
          lockedForWaitGate: false,
          statusBadge: "Batters Full (5/5)",
          reason:
            "Phase 1 Batters quota is full (5/5). Focus on remaining All-Rounder or Bowler slots.",
          composition,
        };
      }
      if (
        composition.wicketkeepers < PHASE1_QUOTAS.MIN_WICKETKEEPERS &&
        composition.batters >=
          PHASE1_QUOTAS.BATTER_POOL - PHASE1_QUOTAS.MIN_WICKETKEEPERS
      ) {
        return {
          eligible: false,
          code: "WK_SLOT_RESERVED",
          phase: 1,
          allTeamsPhase1Complete: false,
          lockedForWaitGate: false,
          statusBadge: "5th Batter Reserved for WK",
          reason:
            "Final batter slot (5th) is reserved for a Wicketkeeper-Batter (0/1 Wicketkeeper acquired).",
          composition,
        };
      }
    } else if (role === "WICKET_KEEPER") {
      if (composition.batters >= PHASE1_QUOTAS.BATTER_POOL) {
        return {
          eligible: false,
          code: "QUOTA_FULL",
          phase: 1,
          allTeamsPhase1Complete: false,
          lockedForWaitGate: false,
          statusBadge: "Batters/WK Full (5/5)",
          reason:
            "Phase 1 Batters & Wicketkeeper quota is full (5/5).",
          composition,
        };
      }
    } else if (role === "ALL_ROUNDER") {
      if (composition.allRounders >= PHASE1_QUOTAS.ALL_ROUNDERS) {
        return {
          eligible: false,
          code: "QUOTA_FULL",
          phase: 1,
          allTeamsPhase1Complete: false,
          lockedForWaitGate: false,
          statusBadge: "All-Rounders Full (2/2)",
          reason:
            "Phase 1 All-Rounders quota is full (2/2).",
          composition,
        };
      }
    } else if (role === "BOWLER") {
      if (composition.bowlers >= PHASE1_QUOTAS.BOWLERS) {
        return {
          eligible: false,
          code: "QUOTA_FULL",
          phase: 1,
          allTeamsPhase1Complete: false,
          lockedForWaitGate: false,
          statusBadge: "Bowlers Full (4/4)",
          reason:
            "Phase 1 Specialist Bowlers quota is full (4/4).",
          composition,
        };
      }
    }
  }

  return {
    eligible: true,
    code: "ELIGIBLE",
    phase: phaseState.phase,
    allTeamsPhase1Complete: phaseState.allTeamsPhase1Complete,
    lockedForWaitGate: false,
    statusBadge: phaseState.phase === 2 ? "Phase 2 · Extras Open" : null,
    composition,
  };
}
