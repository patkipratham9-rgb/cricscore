import { describe, expect, it } from "vitest";
import {
  calculateNextBid,
  calculateNextBidDetails,
  getPriceBandIncrement,
  SLAB_1_ALT_STEP,
  SLAB_1_CEILING,
  SLAB_1_DEFAULT_STEP,
  SLAB_2_CEILING,
  SLAB_2_STEP,
  SLAB_3_CEILING,
  SLAB_3_STEP,
  SLAB_4_ALT_STEP,
  SLAB_4_DEFAULT_STEP,
  validateTeamPurseForBid,
} from "@/lib/auction";

describe("calculateNextBid - INR Price-Band Increment Engine", () => {
  describe("Slab 1: Up to ₹10,00,000 (<= ₹10L)", () => {
    it("applies +₹50,000 default increment across Slab 1", () => {
      expect(calculateNextBid(0)).toBe(50_000);
      expect(calculateNextBid(200_000)).toBe(250_000);
      expect(calculateNextBid(500_000)).toBe(550_000);
      expect(calculateNextBid(950_000)).toBe(1_000_000);
      expect(calculateNextBid(999_999)).toBe(1_049_999);
    });

    it("supports optional +₹25,000 low-band step toggle", () => {
      expect(calculateNextBid(200_000, { lowBandStep: SLAB_1_ALT_STEP })).toBe(225_000);
      expect(calculateNextBid(975_000, { lowBandStep: 25_000 })).toBe(1_000_000);
      expect(calculateNextBid(999_999, { lowBandStep: 25_000 })).toBe(1_024_999);
    });

    it("keeps default +₹50,000 when lowBandStep is explicitly 50,000", () => {
      expect(calculateNextBid(400_000, { lowBandStep: SLAB_1_DEFAULT_STEP })).toBe(450_000);
    });
  });

  describe("Slab 2: ₹10,00,000 to ₹20,00,000 (₹10L - ₹20L)", () => {
    it("transitions cleanly at the ₹10,00,000 boundary and applies +₹1,00,000", () => {
      expect(calculateNextBid(SLAB_1_CEILING)).toBe(1_100_000);
      expect(calculateNextBid(1_000_001)).toBe(1_100_001);
      expect(calculateNextBid(1_500_000)).toBe(1_600_000);
      expect(calculateNextBid(1_900_000)).toBe(2_000_000);
      expect(calculateNextBid(1_999_999)).toBe(2_099_999);
    });

    it("ignores lowBandStep and highBandStep toggles inside Slab 2", () => {
      expect(
        calculateNextBid(1_200_000, { lowBandStep: 25_000, highBandStep: 500_000 })
      ).toBe(1_200_000 + SLAB_2_STEP);
    });
  });

  describe("Slab 3: ₹20,00,000 to ₹50,00,000 (₹20L - ₹50L)", () => {
    it("transitions cleanly at the ₹20,00,000 boundary and applies +₹2,00,000", () => {
      expect(calculateNextBid(SLAB_2_CEILING)).toBe(2_200_000);
      expect(calculateNextBid(2_000_001)).toBe(2_200_001);
      expect(calculateNextBid(3_600_000)).toBe(3_800_000);
      expect(calculateNextBid(4_800_000)).toBe(5_000_000);
      expect(calculateNextBid(4_999_999)).toBe(5_199_999);
    });

    it("ignores lowBandStep and highBandStep toggles inside Slab 3", () => {
      expect(
        calculateNextBid(3_000_000, { lowBandStep: 25_000, highBandStep: 500_000 })
      ).toBe(3_000_000 + SLAB_3_STEP);
    });
  });

  describe("Slab 4: Above ₹50,00,000 (> ₹50L)", () => {
    it("transitions cleanly at the ₹50,00,000 boundary and applies +₹2,50,000 default", () => {
      expect(calculateNextBid(SLAB_3_CEILING)).toBe(5_250_000);
      expect(calculateNextBid(5_000_001)).toBe(5_250_001);
      expect(calculateNextBid(7_500_000)).toBe(7_750_000);
      expect(calculateNextBid(10_000_000)).toBe(10_250_000);
    });

    it("supports optional +₹5,00,000 high-band step toggle", () => {
      expect(calculateNextBid(5_000_000, { highBandStep: SLAB_4_ALT_STEP })).toBe(5_500_000);
      expect(calculateNextBid(6_500_000, { highBandStep: 500_000 })).toBe(7_000_000);
      expect(calculateNextBid(5_000_000, { highBandStep: SLAB_4_DEFAULT_STEP })).toBe(
        5_250_000
      );
    });
  });

  describe("Boundary & Defensive Input Handling", () => {
    it("clamps negative values to 0 and floors fractional rupees", () => {
      expect(calculateNextBid(-100_000)).toBe(50_000);
      expect(calculateNextBid(999_999.9)).toBe(1_049_999);
      expect(calculateNextBid(1_000_000.8)).toBe(1_100_000);
    });

    it("returns accurate slab metadata across all four boundaries", () => {
      expect(getPriceBandIncrement(999_999).slabIndex).toBe(1);
      expect(getPriceBandIncrement(1_000_000).slabIndex).toBe(2);
      expect(getPriceBandIncrement(1_999_999).slabIndex).toBe(2);
      expect(getPriceBandIncrement(2_000_000).slabIndex).toBe(3);
      expect(getPriceBandIncrement(4_999_999).slabIndex).toBe(3);
      expect(getPriceBandIncrement(5_000_000).slabIndex).toBe(4);
    });

    it("supports opening bid at base price, opening raise, and controller custom overrides", () => {
      const opening = calculateNextBidDetails(0, 500_000, 0);
      expect(opening.isOpeningBid).toBe(true);
      expect(opening.nextBid).toBe(500_000);
      expect(opening.increment).toBe(0);

      const openingRaise = calculateNextBidDetails(0, 500_000, 0, { openingRaise: true });
      expect(openingRaise.isOpeningBid).toBe(true);
      expect(openingRaise.nextBid).toBe(550_000);
      expect(openingRaise.increment).toBe(50_000);

      const override = calculateNextBidDetails(1_500_000, 500_000, 5, {
        customIncrement: 350_000,
      });
      expect(override.isCustomOverride).toBe(true);
      expect(override.nextBid).toBe(1_850_000);
      expect(override.increment).toBe(350_000);
    });
  });
});

describe("validateTeamPurseForBid - Purse & Squad Reserve Guard", () => {
  it("allows a bid within maxAllowedBid while preserving mandatory slot reserves", () => {
    // Target 11, current 4 -> after buying 1 player, 6 mandatory slots remain
    // 6 * ₹2,00,000 = ₹12,00,000 reserve; maxAllowedBid = ₹42,50,000 - ₹12,00,000 = ₹30,50,000
    const res = validateTeamPurseForBid({
      purseRemaining: 4_250_000,
      currentSquadCount: 4,
      proposedBid: 3_050_000,
      maxSquadSize: 15,
      minSquadTarget: 11,
      minSlotReserve: 200_000,
    });

    expect(res.canBid).toBe(true);
    expect(res.reservedAmount).toBe(1_200_000);
    expect(res.maxAllowedBid).toBe(3_050_000);
    expect(res.slotsRemaining).toBe(11);
  });

  it("blocks a bid that breaches mandatory remaining squad slot reserve", () => {
    const res = validateTeamPurseForBid({
      purseRemaining: 4_250_000,
      currentSquadCount: 4,
      proposedBid: 3_100_000,
      maxSquadSize: 15,
      minSquadTarget: 11,
      minSlotReserve: 200_000,
    });

    expect(res.canBid).toBe(false);
    expect(res.maxAllowedBid).toBe(3_050_000);
    expect(res.reason).toContain("reserved");
  });

  it("blocks a bid exceeding total purseRemaining", () => {
    const res = validateTeamPurseForBid({
      purseRemaining: 1_000_000,
      currentSquadCount: 11,
      proposedBid: 1_050_000,
      maxSquadSize: 15,
      minSquadTarget: 11,
    });

    expect(res.canBid).toBe(false);
    expect(res.reservedAmount).toBe(0);
    expect(res.reason).toContain("Exceeds remaining purse");
  });

  it("blocks bidding when the team squad has reached maxSquadSize", () => {
    const res = validateTeamPurseForBid({
      purseRemaining: 10_000_000,
      currentSquadCount: 15,
      proposedBid: 200_000,
      maxSquadSize: 15,
    });

    expect(res.canBid).toBe(false);
    expect(res.slotsRemaining).toBe(0);
    expect(res.maxAllowedBid).toBe(0);
    expect(res.reason).toContain("Squad full");
  });

  it("allows full purse spending once minimum squad target is already met", () => {
    const res = validateTeamPurseForBid({
      purseRemaining: 2_500_000,
      currentSquadCount: 10,
      proposedBid: 2_500_000,
      maxSquadSize: 15,
      minSquadTarget: 11,
      minSlotReserve: 200_000,
    });

    // Buying player #11 satisfies minSquadTarget (11 - 10 - 1 = 0 slots needing reserve)
    expect(res.canBid).toBe(true);
    expect(res.reservedAmount).toBe(0);
    expect(res.maxAllowedBid).toBe(2_500_000);
  });
});
