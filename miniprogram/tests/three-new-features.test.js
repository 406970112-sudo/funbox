const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const {
  POSTER_THEMES,
  buildPosterModel,
  drawPosterOnCanvas,
} = require("../utils/score-poster");

const {
  analyzeDiceRoll,
  rollDiceValues,
  attachDiceCoords,
  spinWheelTarget,
  drawSeats,
  formatSeatsCopyText,
} = require("../packages/discover/utils/party-logic");

function createMockCtx() {
  const ops = [];
  const noop = (name) => (...args) => ops.push([name, args]);
  return {
    ops,
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillRect: noop("fillRect"),
    beginPath: noop("beginPath"),
    moveTo: noop("moveTo"),
    lineTo: noop("lineTo"),
    arc: noop("arc"),
    arcTo: noop("arcTo"),
    closePath: noop("closePath"),
    fill: noop("fill"),
    stroke: noop("stroke"),
    fillText: noop("fillText"),
    measureText: (s) => ({ width: String(s || "").length * 14 }),
  };
}

test("score-poster builds accurate model, respects privacy toggles, and draws all 3 themes", () => {
  const room = {
    name: "周末老友麻将局",
    gameType: "mahjong",
    giftBatches: [{ id: "1", kind: "gift" }, { id: "2", kind: "gift" }],
    settledAt: "2026-11-30T14:30:00.000Z",
  };
  const settlementRows = [
    { participantId: "p1", name: "阿凯", totalPoints: 84, amountCents: 16800, scoreText: "+84", amountText: "+¥168.00" },
    { participantId: "p2", name: "林森", totalPoints: -28, amountCents: -5600, scoreText: "-28", amountText: "-¥56.00" },
    { participantId: "p3", name: "小周", totalPoints: -56, amountCents: -11200, scoreText: "-56", amountText: "-¥112.00" },
  ];
  const settlementTransfers = [
    { fromName: "小周", toName: "阿凯", amountText: "¥112.00" },
    { fromName: "林森", toName: "阿凯", amountText: "¥56.00" },
  ];

  const full = buildPosterModel({
    room,
    settlementRows,
    settlementTransfers,
    settlementRateText: "¥2.00",
    options: { showTransfers: true, showMoney: true },
  });
  assert.equal(full.mvp.name, "阿凯");
  assert.equal(full.mvp.primaryValue, "+¥168.00");
  assert.equal(full.transfers.length, 2);
  assert.equal(full.rows.length, 3);
  assert.equal(full.rows[0].barPct, 100);

  const scoreOnly = buildPosterModel({
    room,
    settlementRows,
    settlementTransfers,
    options: { showTransfers: true, showMoney: false },
  });
  assert.equal(scoreOnly.mvp.primaryValue, "+84 分");
  assert.equal(scoreOnly.showTransfersBox, false);
  assert.equal(scoreOnly.transfers.length, 0);

  for (const themeKey of Object.keys(POSTER_THEMES)) {
    const ctx = createMockCtx();
    drawPosterOnCanvas(ctx, full, themeKey);
    assert.ok(ctx.ops.length > 20, `theme ${themeKey} should issue canvas draw ops`);
  }
});

test("party-logic detects special dice patterns, spins wheel fairly, and draws seats with winds", () => {
  const triples = analyzeDiceRoll([6, 6, 6]);
  assert.equal(triples.total, 18);
  assert.equal(triples.celebrate, true);
  assert.match(triples.pattern, /豹子/);

  const fullStraight = analyzeDiceRoll([6, 2, 4, 1, 5, 3]);
  assert.equal(fullStraight.total, 21);
  assert.equal(fullStraight.celebrate, true);
  assert.match(fullStraight.pattern, /顺子/);

  const roll = rollDiceValues(4, () => 0.5);
  assert.equal(roll.values.length, 4);
  assert.ok(roll.values.every((v) => v >= 1 && v <= 6));
  const flying = attachDiceCoords(roll.dice, "roll", [], () => 0.4);
  assert.ok(flying.every((d) => d.x >= 15 && d.x <= 85 && d.y >= 19 && d.y <= 81 && d.rot !== 0));
  const landed = attachDiceCoords(roll.dice, "rest", flying, () => 0.5);
  assert.ok(landed.every((d) => d.x >= 16 && d.x <= 84 && d.y >= 22 && d.y <= 78 && d.scale === 1));

  const spin = spinWheelTarget(["火锅", "烧烤", "拉面", "烤肉"], 0, () => 0.3);
  assert.equal(spin.hitIndex, 1);
  assert.equal(spin.hitLabel, "烧烤");
  assert.ok(spin.nextAngle >= 1800);

  const seats4 = drawSeats(["阿凯", "小美", "林森", "小周"], 4, () => 0.25);
  assert.equal(seats4.length, 4);
  assert.equal(seats4[0].isDealer, true);
  assert.deepEqual(seats4.map((s) => s.seatMark), ["东", "南", "西", "北"]);
  assert.match(formatSeatsCopyText(seats4), /本局庄家/);

  const seats5 = drawSeats(["A", "B", "C", "D", "E"], 5, () => 0.1);
  assert.deepEqual(seats5.map((s) => s.seatMark), ["1", "2", "3", "4", "5"]);

  const appJson = require("../app.json");
  const discoverSub = appJson.subPackages.find((s) => s.root === "packages/discover");
  assert.ok(discoverSub.pages.includes("party/index"));
});

test("lottery-picks generates valid selections across all 7 games and auto-evaluates saved vault", () => {
  const storage = new Map();
  const formatMod = require("../packages/lottery/utils/lottery-format");
  const moduleObj = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.resolve(__dirname, "../packages/lottery/utils/lottery-picks.js"), "utf8"),
    {
      module: moduleObj,
      exports: moduleObj.exports,
      require: (req) => {
        if (req === "./lottery-format") return formatMod;
        return require(req);
      },
      wx: {
        getStorageSync: (k) => storage.get(k),
        setStorageSync: (k, v) => storage.set(k, v),
      },
      Date,
      Math,
    },
  );
  const picksApi = moduleObj.exports;

  // Verify random selection validity across all 7 supported games
  for (const meta of formatMod.LOTTERY_GAMES) {
    const sel = picksApi.generateRandomSelection(meta.game);
    assert.equal(picksApi.isSelectionComplete(meta.game, sel), true, `${meta.game} quick pick should be complete`);
  }

  // Save, deduplicate, evaluate, summarize, remove
  const ssqPick = { front: ["03", "08", "15", "22", "27", "31"], back: ["09"] };
  const first = picksApi.savePick("ssq", ssqPick, "幸运守号");
  assert.equal(first.ok, true);
  const dup = picksApi.savePick("ssq", ssqPick, "重复");
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, "duplicate");

  const draw = {
    game: "ssq",
    issue: "2026138",
    front: ["03", "08", "15", "22", "27", "31"],
    back: ["09"],
  };
  const evaluated = picksApi.evaluateSavedPicks("ssq", draw);
  assert.equal(evaluated.total, 1);
  assert.equal(evaluated.wonCount, 1);
  assert.equal(evaluated.items[0].won, true);
  assert.equal(evaluated.items[0].balls.filter((b) => b.hit).length, 7);

  const summary = picksApi.summarizeVaultForDraw("ssq", draw);
  assert.equal(summary.won, true);
  assert.equal(summary.badgeText, "守号命中 1 注");

  const afterRemove = picksApi.removePick("ssq", first.entry.id);
  assert.equal(afterRemove.length, 0);
});
