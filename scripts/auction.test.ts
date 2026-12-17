import assert from "assert";
import {
  calculateNextBid,
  calculateNextBidDetails,
  validateTeamPurseForBid,
} from "../src/lib/auction";

function runAuctionUnitTests() {
  console.log("Testing Slab 1 (Up to ₹10,00,000: +₹50,000 default / +₹25,000 toggle)...");
  assert.strictEqual(calculateNextBid(500_000), 550_000);
  assert.strictEqual(calculateNextBid(950_000), 1_000_000, "₹9.5L + ₹50K must reach ₹10L");
  assert.strictEqual(
    calculateNextBid(500_000, { lowBandStep: 25_000 }),
    525_000,
    "Optional +₹25,000 toggle under ₹10L"
  );

  console.log("Testing Slab 2 (₹10,00,000 to ₹20,00,000: +₹1,00,000 per bid)...");
  assert.strictEqual(calculateNextBid(1_000_000), 1_100_000, "₹10L -> ₹11L");
  assert.strictEqual(calculateNextBid(1_500_000), 1_600_000, "₹15L -> ₹16L");
  assert.strictEqual(calculateNextBid(1_900_000), 2_000_000, "₹19L -> ₹20L");

  console.log("Testing Slab 3 (₹20,00,000 to ₹50,00,000: +₹2,00,000 per bid)...");
  assert.strictEqual(calculateNextBid(2_000_000), 2_200_000, "₹20L -> ₹22L");
  assert.strictEqual(calculateNextBid(3_600_000), 3_800_000, "₹36L -> ₹38L");
  assert.strictEqual(calculateNextBid(4_800_000), 5_000_000, "₹48L -> ₹50L");

  console.log("Testing Slab 4 (Above ₹50,00,000: +₹2,50,000 default / +₹5,00,000 toggle)...");
  assert.strictEqual(calculateNextBid(5_000_000), 5_250_000, "₹50L -> ₹52.5L");
  assert.strictEqual(calculateNextBid(6_500_000), 6_750_000, "₹65L -> ₹67.5L");
  assert.strictEqual(
    calculateNextBid(5_000_000, { highBandStep: 500_000 }),
    5_500_000,
    "Optional +₹5L toggle above ₹50L"
  );

  console.log("Testing Opening Bid & Full Slab Metadata...");
  const basePrice = 500_000;
  const openBase = calculateNextBidDetails(0, basePrice, 0);
  assert.strictEqual(openBase.nextBid, 500_000, "Opening bid defaults to basePrice");
  assert.strictEqual(openBase.increment, 0);
  assert.strictEqual(openBase.isOpeningBid, true);

  const openRaise = calculateNextBidDetails(0, basePrice, 0, { openingRaise: true });
  assert.strictEqual(openRaise.nextBid, 550_000, "Opening raise adds +₹50,000");
  assert.strictEqual(openRaise.increment, 50_000);

  const raise1 = calculateNextBidDetails(500_000, basePrice, 1);
  assert.strictEqual(raise1.nextBid, 550_000);
  assert.strictEqual(raise1.slabIndex, 1);

  const raiseAt10L = calculateNextBidDetails(1_000_000, basePrice, 5);
  assert.strictEqual(raiseAt10L.nextBid, 1_100_000);
  assert.strictEqual(raiseAt10L.slabIndex, 2);

  const raiseAt20L = calculateNextBidDetails(2_000_000, basePrice, 12);
  assert.strictEqual(raiseAt20L.nextBid, 2_200_000);
  assert.strictEqual(raiseAt20L.slabIndex, 3);

  const raiseAt50L = calculateNextBidDetails(5_000_000, basePrice, 22);
  assert.strictEqual(raiseAt50L.nextBid, 5_250_000);
  assert.strictEqual(raiseAt50L.slabIndex, 4);

  console.log("Testing Controller Custom Increment Override...");
  const custom = calculateNextBidDetails(1_500_000, basePrice, 4, {
    customIncrement: 300_000,
  });
  assert.strictEqual(custom.isCustomOverride, true);
  assert.strictEqual(custom.nextBid, 1_800_000);

  console.log("Testing Purse & Mandatory Slot Reserve Validation...");
  const okPurse = validateTeamPurseForBid({
    purseRemaining: 4_250_000,
    currentSquadCount: 4,
    proposedBid: 2_500_000,
    maxSquadSize: 15,
    minSquadTarget: 11,
    minSlotReserve: 200_000,
  });
  assert.strictEqual(okPurse.canBid, true);
  assert.strictEqual(okPurse.reservedAmount, 1_200_000);
  assert.strictEqual(okPurse.maxAllowedBid, 3_050_000);

  const blockedReserve = validateTeamPurseForBid({
    purseRemaining: 4_250_000,
    currentSquadCount: 4,
    proposedBid: 3_500_000,
    maxSquadSize: 15,
    minSquadTarget: 11,
    minSlotReserve: 200_000,
  });
  assert.strictEqual(blockedReserve.canBid, false);

  const fullSquad = validateTeamPurseForBid({
    purseRemaining: 9_000_000,
    currentSquadCount: 15,
    proposedBid: 500_000,
    maxSquadSize: 15,
  });
  assert.strictEqual(fullSquad.canBid, false);

  console.log("\nALL INR PRICE-BAND BID INCREMENT & PURSE RESERVE UNIT TESTS PASSED!");
}

runAuctionUnitTests();
