const test = require("node:test");
const assert = require("node:assert/strict");
const { createGame } = require("../packages/fishing/game");
const {
  lakes, library, slots, names, rods, baitN, restore, mass,
  specimen, lureChoices, fittingBait, stopsFor,
} = require("../packages/fishing/catalog");
const screens = require("../packages/fishing/screens");
const { frameData } = require("../packages/fishing/sprites");
const { paint } = require("../packages/fishing/paint");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");

// Exercise the public controls and clock, without writing internal game state.
function trip(options, random = () => .25) {
  const d = restore(options);
  const phases = [], cues = [], results = [];
  const game = createGame(d, {
    random,
    sound: state => phases.push(state.phase),
    cue: key => cues.push(key),
    finish: reward => results.push(reward),
  });
  const phase = () => game.hud().phase;
  function cast() {
    game.press();
    game.release();
    assert.equal(phase(), "fly");
    game.tick(.8);
    assert.equal(phase(), "wait");
  }
  function bite() {
    cast();
    const { wait, castBait } = game.frame();
    game.tick(wait * .55);
    assert.equal(game.frame().question, castBait !== 4);
    game.tick(wait * .5);
    assert.equal(phase(), "bite");
  }
  function hook() {
    bite();
    if (game.hud().moon) game.tick(.5);
    else game.press();
    assert.ok(game.hud().deep);
  }
  function reel() {
    for (let step = 0; phase() !== "rest" && step < 180; step++) {
      game.tick(.1);
      if (d.auto) continue;
      if (phase() === "reel") game.press();
      if (phase() === "rush") game.counterPull(game.hud().dir);
    }
    assert.equal(phase(), "rest");
    return results.at(-1);
  }
  return { d, game, phase, phases, cues, results, cast, bite, hook, reel };
}

test("六个钓场各有十二种独有鱼获，图鉴提示的两种饵均可通过实际抛竿钓到目标", () => {
  const all = library.flat();
  assert.equal(lakes.length, 6);
  assert.equal(new Set(all).size, 72);
  assert.equal(all.length, names.length);
  for (const [place, local] of library.entries()) {
    assert.equal(local.length, 12);
    for (const i of local) {
      const { spot, lane } = slots[i];
      assert.equal(spot, place);
      const choices = lureChoices(i);
      assert.equal(choices.length, 2, names[i]);
      assert.ok(choices.includes(fittingBait(i, -1)));
      for (const [j, bait] of choices.entries()) {
        // First lure uses manual controls, the other uses automatic hook and reel.
        const t = trip({ place, lane, bait, rod: j ? 5 : 0, auto: !!j });
        const detail = screens.detail(t.d, i, bait);
        assert.deepEqual(detail.choices.map(c => c.i), choices);
        assert.equal(detail.chosen, bait);
        assert.equal(screens.kit(t.d).targets[lane].i, i);
        assert.equal(screens.summary(t.d).target.i, i);
        t.hook();
        const result = t.reel();
        assert.equal(result.kind, "reward", names[i]);
        assert.equal(result.i, i);
        assert.equal(result.fresh, true);
        assert.equal(t.cues.filter(c => c === "pull").length, stopsFor(i).length);
        assert.equal(t.cues.includes("tease"), bait !== 4);
        assert.ok(t.phases.includes("land"));
        assert.deepEqual(t.d.basket, [{ i, w: result.w, value: result.value }]);
        assert.equal(t.d.counts[i], 1);
        assert.equal(screens.book(t.d, place).filter(f => f.found)[0].i, i);
        assert.equal(screens.catchResult(result).item.name, names[i]);
        t.game.tick(5);
        assert.equal(t.results.length, 1);
      }
    }
  }
});

test("钓场推荐、图鉴、渔具和试听都跟随目标水域，星光饵只吸引传说鱼种", () => {
  const d = restore({ bait: 3 });
  assert.equal(screens.places(d).length, lakes.length);
  for (const { i, name, featured } of screens.places(d)) {
    assert.equal(featured.spot, i);
    assert.equal(screens.radio(d, i).song.name, name);
    const visit = screens.visit(d, i, 0);
    for (const [index, fish] of visit.options.entries()) {
      const picked = screens.visit(d, i, index);
      assert.equal(picked.current.i, fish.i);
      assert.equal(specimen(i, picked.lure.i, slots[fish.i].lane), fish.i);
    }
    d.place = i;
    assert.ok(screens.kit(d).targets.every(f => f.spot === i && f.rank === "传说"));
  }
});

test("拖动能改落点，取消不结算，花信竿能命中更宽的范围，抛出后本竿装备锁定", () => {
  for (const rod of [0, 3]) {
    const { game, d, phase, results } = trip({ rod, bait: 0, motion: false });
    const { fishSpot } = game.frame();
    game.press(fishSpot(2));
    assert.ok(game.hud().precise);
    game.release(true);
    assert.equal(phase(), "rest");
    assert.deepEqual(results, []);
    game.press(fishSpot(2));
    const near = fishSpot(0);
    game.move({ x: near.x - 45, y: near.y });
    assert.equal(game.hud().precise, rod === 3);
    game.release();
    assert.equal(d.lane, 0);
    d.rod = 4;
    d.bait = 3;
    assert.equal(game.frame().liveRod, rod);
    assert.equal(game.frame().castBait, 0);
    assert.equal(game.frame().catchId, specimen(d.place, 0, 0));
    game.reset();
    assert.equal(game.frame().liveRod, d.rod);
  }
});

test("红蚯蚓和草莓饵缩短等待，青竹竿与甜玉米延长提竿时间，轻松模式可等玩家回来", () => {
  const wait = bait => {
    const t = trip({ bait });
    t.cast();
    return t.game.frame().wait;
  };
  assert.ok(wait(4) < wait(0) && wait(0) < wait(1));
  const deadline = (rod, bait) => {
    const t = trip({ rod, bait, lane: 0 });
    t.bite();
    let ticks = 0;
    while (t.phase() === "bite" && ticks < 120) { t.game.tick(.1); ticks++; }
    assert.equal(t.results[0].kind, "miss");
    return ticks;
  };
  assert.ok(deadline(0, 1) > deadline(0, 2));
  assert.ok(deadline(0, 1) > deadline(1, 1));
  const t = trip({ auto: true, rod: 2 });
  t.bite();
  t.game.tick(60);
  assert.equal(t.phase(), "bite");
  t.game.press();
  assert.equal(t.reel().kind, "reward");
});

function hooked(rod, bait = 0, lane = 0) {
  const t = trip({ rod, bait, lane });
  t.hook();
  return t;
}

test("碧波竿防松线回退，赤霞竿收得更快，椰香饵增加初始收线，龙吟竿第三次连击爆发", () => {
  const plain = hooked(0), blue = hooked(1), red = hooked(2);
  const bar = t => t.game.frame().bar;
  assert.ok(Math.abs(bar(hooked(0, 6)) - bar(plain) - .15) < 1e-6);
  for (const t of [plain, blue, red]) t.game.press();
  assert.ok(bar(plain) < bar(blue) && bar(blue) < bar(red));
  const held = bar(blue), loose = bar(plain);
  blue.game.tick(2);
  plain.game.tick(2);
  assert.equal(bar(blue), held);
  assert.ok(bar(plain) < loose);
  const dragon = hooked(7);
  for (let n = 0; n < 3; n++) dragon.game.press();
  assert.deepEqual(dragon.cues.slice(-3), ["reel", "reel", "burst"]);
  assert.ok(dragon.reel().effects.some(e => e.includes("龙吟")));
});

function rush(rod, bait = 3) {
  const t = hooked(rod, bait, 2);
  for (let n = 0; n < 16 && t.phase() === "reel"; n++) t.game.press();
  assert.equal(t.phase(), "rush");
  return t;
}

test("霜雪竿只拦第一次冲刺，赤霞竿和冰晶饵各自增加拉竿容错时间", () => {
  const frost = rush(4);
  const reward = frost.reel();
  assert.equal(frost.cues.filter(c => c === "ice").length, 1);
  assert.equal(frost.cues.filter(c => c === "pull").length, stopsFor(reward.i).length - 1);
  const remaining = (rod, bait) => {
    const t = rush(rod, bait);
    t.game.tick(1);
    return t.game.hud().progress;
  };
  assert.ok(remaining(2, 0) > remaining(0, 0));
  assert.ok(remaining(0, 5) > remaining(0, 0));
});

test("过早提竿、松线、冲刺超时和两次反拉均脱钩，无鱼币或图鉴奖励，可重新抛竿", () => {
  const early = trip({ bait: 7 });
  early.cast();
  early.game.tick(.4);
  early.game.press();
  const slack = hooked(0), late = rush(0), wrong = rush(0);
  slack.game.tick(7);
  late.game.tick(10);
  for (let i = 0; i < 2; i++) {
    wrong.game.tick(.5);
    wrong.game.counterPull(-wrong.game.hud().dir);
    if (!i) assert.equal(wrong.phase(), "rush");
  }
  for (const t of [early, slack, late, wrong]) {
    assert.equal(t.phase(), "rest");
    assert.equal(t.results.length, 1);
    assert.equal(t.results[0].kind, "miss");
    assert.ok(t.results[0].tip);
    assert.equal(t.d.coins, restore().coins);
    assert.equal(screens.summary(t.d).count, 0);
    assert.equal(screens.basket(t.d).total, 0);
    t.cast();
  }
});

test("鲜虾仁增加重量，金潮竿增加售价，珍珠饵到账和出售金额分开统计", () => {
  const shrimp = hooked(1, 2, 1).reel(), standard = hooked(1, 5, 1).reel();
  assert.equal(shrimp.i, standard.i);
  assert.ok(Math.abs(shrimp.w - standard.w * 1.2) < .012);
  const gold = hooked(6, 5, 1).reel();
  assert.equal(gold.value, Math.round(standard.value * 1.3));
  let roll = .25;
  const t = trip({ bait: 7, coins: 0 }, () => roll);
  const catchOne = () => { t.hook(); return t.reel(); };
  const first = catchOne();
  roll = .95;
  const next = catchOne();
  roll = .1;
  const last = catchOne();
  assert.ok(first.fresh && !first.best && next.best && !next.fresh && !last.best);
  assert.equal(t.d.coins, 75);
  const d = restore(t.d);
  const summary = screens.summary(d);
  assert.deepEqual([summary.size, summary.count, summary.regions[d.place].seen], [3, 1, 1]);
  const basket = screens.basket(d);
  assert.equal(basket.total, first.value + next.value + last.value);
  assert.equal(basket.rows.length, 1);
  assert.equal(basket.rows[0].n, 3);
  assert.equal(basket.rows[0].biggest, mass(next.w));
  assert.equal(screens.detail(d, first.i).biggest, mass(next.w));
  assert.equal(basket.weight, mass(first.w + next.w + last.w));
});

test("损坏存档保留有效设置，非法鱼获和记录不会流入余额、图鉴或渔具选择", () => {
  const fresh = restore();
  for (const saved of [null, "", true, { counts: "oops" }]) assert.deepEqual(restore(saved), fresh);
  const valid = { i: 0, w: .85, value: 22 };
  const saved = {
    place: -1, lane: 99, rod: rods.length, bait: baitN.length, coins: -7,
    auto: true, motion: "yes", playing: false, mix: [101, 0, NaN],
    counts: [2, 1.2, 1, 1, -2], max: [.85, .9, Infinity, -1, 2],
    basket: [null, { ...valid, i: 999 }, { ...valid, value: NaN }, { ...valid, w: -1 }, valid],
  };
  const d = restore(saved);
  assert.deepEqual(d.mix, [fresh.mix[0], 0, fresh.mix[2]]);
  assert.deepEqual(d.basket, [valid]);
  assert.deepEqual(d.counts.filter(Boolean), [2]);
  assert.deepEqual(d.max.filter(Boolean), [.85]);
  for (const key of ["place", "lane", "rod", "bait", "coins", "motion"]) assert.equal(d[key], fresh[key]);
  assert.ok(d.auto && !d.playing);
  assert.equal(restore({ basket: Array(70).fill(valid) }).basket.length, 60);
});

test("六处钓场与八种鱼竿从抛竿画到出水，缺图或不支持虚线时仍有鱼影和咬钩提示", () => {
  const { createCanvas } = canvasFactory();
  for (const rod of rods.keys()) {
    const t = trip({ rod, place: rod % lakes.length, lane: 2, bait: 3, motion: rod !== 6 });
    const { game } = t;
    const canvas = createCanvas(390, 390);
    const ctx = canvas.getContext("2d");
    const labels = new Set();
    ctx.fillText = text => labels.add(text);
    ctx.clip = rule => assert.ok(rule === undefined || rule === "evenodd");
    if (rod % 2) ctx.setLineDash = segments => assert.ok(segments.every(Number.isFinite));
    let strokes = 0;
    ctx.stroke = () => strokes++;
    function draw() {
      const frame = game.frame();
      const { key, sheet, sheetH } = frameData(frame.catchId);
      const images = { [key]: { width: sheet, height: sheetH } };
      for (const loaded of [false, true]) {
        const before = ctx.frames;
        strokes = 0;
        paint(ctx, frame, loaded ? images : {});
        assert.equal(canvas.depth, 0, frame.phase);
        assert.ok(strokes > 0, frame.phase);
        const hasFish = ["reel", "rush", "land"].includes(frame.phase);
        assert.equal(ctx.frames > before, loaded && hasFish, frame.phase);
      }
    }
    draw();
    game.press(game.frame().fishSpot(2));
    draw();
    game.release();
    game.tick(.3);
    draw();
    game.tick(.5);
    const { wait } = game.frame();
    game.tick(wait * .55);
    draw();
    assert.ok(labels.has("?"));
    assert.ok(!labels.has("!"));
    game.tick(wait * .5);
    draw();
    assert.ok(labels.has("!"));
    game.press();
    for (let n = 0; n < 24 && game.active(); n++) {
      game.tick(.2);
      draw();
      if (t.phase() === "rush") game.counterPull(game.hud().dir);
      else if (t.phase() === "reel") game.press();
    }
    assert.equal(t.results[0]?.kind, "reward");
  }
});
