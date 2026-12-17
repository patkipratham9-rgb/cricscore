/**
 * Cricscore: INR Price-Band Live Auction Bid Increment Engine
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

export const SLAB_1_CEILING = 1_000_000; // ₹10 lakh
export const SLAB_2_CEILING = 2_000_000; // ₹20 lakh
export const SLAB_3_CEILING = 5_000_000; // ₹50 lakh

export const SLAB_1_DEFAULT_STEP: LowBandStep = 50_000;
export const SLAB_1_ALT_STEP: LowBandStep = 25_000;
export const SLAB_2_STEP = 100_000; // ₹1 lakh
export const SLAB_3_STEP = 200_000; // ₹2 lakh
export const SLAB_4_DEFAULT_STEP: HighBandStep = 250_000; // ₹2.5 lakh
export const SLAB_4_ALT_STEP: HighBandStep = 500_000; // ₹5 lakh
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
