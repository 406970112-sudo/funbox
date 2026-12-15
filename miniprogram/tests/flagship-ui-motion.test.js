const test = require("node:test");
const assert = require("node:assert/strict");
const {
  computeLeaderId,
  buildMahjongTableSeats,
  attachTugBars,
  buildPokerChipStacks,
  buildHistorySparkline,
} = require("../utils/score-visuals");

test("buildMahjongTableSeats rotates 4 players so self sits bottom with clockwise compass positions", () => {
  const players = [
    { id: "p1", seatOrder: 1, seatMark: "东", displayName: "阿凯", totalPoints: 24, scoreText: "+24" },
    { id: "p2", seatOrder: 2, seatMark: "南", displayName: "小美", totalPoints: 8, scoreText: "+8" },
    { id: "p3", seatOrder: 3, seatMark: "西", displayName: "林森", totalPoints: -12, scoreText: "-12", isSelf: true },
    { id: "p4", seatOrder: 4, seatMark: "北", displayName: "小周", totalPoints: -20, scoreText: "-20" },
  ];
  const seats = buildMahjongTableSeats(players, "p3");
  assert.equal(seats.length, 4);
  assert.equal(seats[0].id, "p3");
  assert.equal(seats[0].pos, "bottom");
  assert.equal(seats[1].pos, "right");
  assert.equal(seats[2].pos, "top");
  assert.equal(seats[3].pos, "left");
  assert.equal(seats.find((s) => s.id === "p1").isLeader, true);
  assert.equal(computeLeaderId(players).id, "p1");
});

test("attachTugBars computes center-axis percentages and general top-3 podium tiers accurately", () => {
  const rows = attachTugBars([
    { id: "a", displayName: "A", rank: 1, totalPoints: 40 },
    { id: "b", displayName: "B", rank: 2, totalPoints: 12 },
    { id: "c", displayName: "C", rank: 3, totalPoints: -20 },
    { id: "d", displayName: "D", rank: 4, totalPoints: -32 },
  ]);
  assert.equal(rows[0].tugPositive, true);
  assert.equal(rows[0].tugLeftPct, 50);
  assert.equal(rows[0].tugWidthPct, 50);
  assert.equal(rows[0].isLeader, true);
  assert.equal(rows[0].podiumTier, 1);

  assert.equal(rows[1].podiumTier, 2);
  assert.equal(rows[2].tugPositive, false);
  assert.equal(rows[2].tugWidthPct, 25);
  assert.equal(rows[2].tugLeftPct, 25);
  assert.equal(rows[2].podiumTier, 3);
  assert.equal(rows[3].podiumTier, 0);

  const zeroRows = attachTugBars([
    { id: "a", displayName: "A", rank: 1, totalPoints: 0 },
    { id: "b", displayName: "B", rank: 2, totalPoints: 0 },
    { id: "c", displayName: "C", rank: 3, totalPoints: 0 },
  ]);
  assert.deepEqual(zeroRows.map((r) => r.podiumTier), [0, 0, 0]);
  assert.equal(zeroRows[2].tugWidthPct, 0);
});

test("buildPokerChipStacks scales stacked chip discs cleanly across 3 columns", () => {
  const empty = buildPokerChipStacks(0, 1);
  assert.equal(empty.flat().length, 0);

  const small = buildPokerChipStacks(4, 1);
  assert.ok(small.flat().length >= 2);

  const huge = buildPokerChipStacks(500, 1);
  assert.equal(huge.length, 3);
  assert.equal(huge.flat().length, 18);
  assert.ok(huge.flat().some((d) => d.color === "gold"));
});

test("buildHistorySparkline computes win rate, net cents, and chronological values", () => {
  const spark = buildHistorySparkline([
    { selfAmountCents: 12000 }, // newest
    { selfAmountCents: -4000 },
    { selfAmountCents: 8000 },  // oldest
  ]);
  assert.equal(spark.count, 3);
  assert.equal(spark.winCount, 2);
  assert.equal(spark.winRate, 67);
  assert.equal(spark.netCents, 16000);
  assert.deepEqual(spark.values, [8000, -4000, 12000]);
});
