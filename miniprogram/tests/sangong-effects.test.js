const test = require("node:test");
const assert = require("node:assert/strict");
const {
  effectMethods,
  effectData,
  dealOrder,
  revealPlan,
} = require("../packages/three-card/sangong/effects");
const { dealDuration, dealDelay, dealFlight } = require("../packages/three-card/sangong/dealing");
const { chipsFor } = require("../packages/three-card/sangong/chips");

function page() {
  return {
    ...effectMethods,
    data: {
      ...effectData,
      others: [
        { i: 0, x: 22, y: 4 },
        { i: 2, x: 78, y: 4 },
      ],
    },
    setData(patch, next) {
      for (const [path, value] of Object.entries(patch)) {
        const [first, second] = path.split(".");
        if (second) this.data[first][second] = value;
        else this.data[first] = value;
      }
      next?.();
    },
  };
}

function player(i, fx, rank = "3") {
  return {
    name: "牌友" + i,
    i,
    fx,
    banker: i === 0,
    seen: true,
    net: 5,
    netText: "+5",
    cards: ["♦", "♠", "♥"].map((suit, i) => ({ i, rank, suit, red: i !== 1, face: true })),
  };
}

test("比三公每圈从庄家开始逆时针发给每人一张，前两圈连发，末圈留出落牌时间", () => {
  for (let n = 3; n <= 8; n++) {
    assert.equal(dealDuration(n), 840 + n * 410);
    assert.equal(dealDelay(n, 0), 170);
    assert.equal(dealDelay(n, 3 * n - 1) + dealFlight(2) + 120, dealDuration(n));
    for (let dealer = 0; dealer < n; dealer++) {
      const order = dealOrder(n, dealer);
      assert.equal(order.length, n * 3);
      order.forEach(({ seat, slot, j }, index) => {
        assert.equal(index, j);
        assert.equal(slot, Math.floor(index / n));
        assert.equal(seat, (dealer + n - (index % n)) % n);
        if (j % n) assert.equal(dealDelay(n, j) - dealDelay(n, j - 1), [111, 119, 180][slot]);
      });
    }
  }
});

test("六人桌三圈按 170、940、1840 毫秒依次起手，第三圈飞牌稍慢，3.3 秒解锁", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const p = page();
  p.playDeal({ count: 6, me: 1, dealer: 2, name: "阿南" });
  const fx = p.data.dealFx;
  assert.equal(fx.duration, 3300);
  assert.match(fx.cards[0].style, /--wait:170ms;--flight:360ms/);
  assert.match(fx.cards[6].style, /--wait:940ms;--flight:360ms/);
  assert.match(fx.cards[12].style, /--wait:1840ms;--flight:440ms/);
  assert.match(fx.cards[17].style, /--wait:2740ms;--flight:440ms/);
  t.mock.timers.tick(939);
  assert.equal(fx.circle, 1);
  t.mock.timers.tick(1);
  assert.equal(fx.circle, 2);
  t.mock.timers.tick(900);
  assert.equal(fx.circle, 3);
  t.mock.timers.tick(1460);
  assert.equal(p.data.dealFx, null);
});

test("旧局重连时压缩到服务器给定的发牌区间，进度条只显示剩余时间", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const p = page();
  const timing = p.playDeal({ count: 6, me: 1, dealer: 2, name: "阿南", windowMs: 2946, lag: 900 });
  assert.equal(timing.pace, 2946 / 3300);
  assert.equal(p.data.dealFx.circle, 2);
  assert.equal(p.data.dealFx.duration, 2046);
  assert.equal(p.data.dealFx.deckDuration, 2946);
  t.mock.timers.tick(2045);
  assert.equal(p.data.dealFx.circle, 3);
  t.mock.timers.tick(1);
  assert.equal(p.data.dealFx, null);
});

test("屏幕上座位顺序不同仍以每张牌的实际中心定位，旋转、迟到的测量都不重新发牌", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 5000 });
  const p = page(),
    calls = [];
  p.createSelectorQuery = () => ({
    select() {
      return this;
    },
    selectAll() {
      return this;
    },
    boundingClientRect() {
      return this;
    },
    exec(cb) {
      calls.push(cb);
    },
  });
  const did = [];
  p.playDeal({ count: 3, me: 1, dealer: 2, name: "阿南", lag: 100 }, () => did.push("完成"));
  const group = (x, y, w) => [0, 1, 2].map((i) => ({ left: x + i * w, top: y, width: w, height: w * 1.36 }));
  const rects = [
    { left: 10, top: 100, width: 340, height: 520 },
    [{ dataset: { seat: 2 } }, { dataset: { seat: 0 } }],
    [...group(214, 200, 20), ...group(34, 300, 20)],
    group(100, 500, 50),
  ];
  t.mock.timers.tick(10);
  calls.shift()(rects);
  const fx = p.data.dealFx;
  assert.equal(fx.measured, true);
  assert.match(fx.style, /--lag:110ms/);
  assert.match(fx.cards[0].style, /--tx:214px;--ty:113\.6/);
  assert.match(fx.cards[1].style, /--tx:115px;--ty:434px;--end:50px/);
  assert.match(fx.cards[2].style, /--tx:34px;/);
  assert.match(fx.cards[8].style, /--tx:74px;/);
  p.resizeEffects();
  rects[0].left = 15;
  calls.shift()(rects);
  assert.match(fx.cards[2].style, /--tx:29px;/);
  p.resizeEffects();
  t.mock.timers.tick(dealDelay(3, 3) - 110);
  assert.equal(fx.circle, 2);
  t.mock.timers.tick(dealDuration(3) - dealDelay(3, 3) - 1);
  assert.equal(fx.circle, 3);
  assert.deepEqual(did, []);
  t.mock.timers.tick(1);
  assert.equal(p.data.dealFx, null);
  calls.shift()(rects);
  assert.equal(p.data.dealFx, null);
  assert.deepEqual(did, ["完成"]);
});

test("减弱动画和选择器不可用时仍按牌位落牌，跳过亮牌不能提前解锁发牌", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const p = page();
  let runs = 0;
  p.playDeal({ count: 3, dealer: 1, me: 1, name: "我", quiet: true }, () => runs++);
  assert.ok(p.data.dealFx.quiet);
  assert.equal(p.data.dealFx.cards.length, 9);
  assert.match(p.data.dealFx.cards[0].style, /var\(--hero\)/);
  assert.match(p.data.dealFx.cards[1].style, /22%/);
  assert.match(p.data.dealFx.cards[2].style, /78%/);
  p.skipReveal();
  t.mock.timers.tick(dealDuration(3) - 1);
  assert.equal(runs, 0);
  p.stopEffects();
  t.mock.timers.tick(5000);
  assert.equal(runs, 0);
  assert.equal(p.data.dealFx, null);
});

test("五档亮牌共用喜钱舞台，连续翻开真实牌面，时长和粒子数逐档增加", () => {
  const profiles = [
    ["", "run", 2010, 0],
    ["nine", "run", 2400, 14],
    ["mixed", "run", 2520, 17],
    ["small", "trips", 2680, 19],
    ["big", "trips", 2850, 24],
    ["boom", "aces", 3500, 36],
  ];
  for (const [level, [key, tier, duration, count]] of profiles.entries()) {
    const leader = player(4, key, key === "big" ? "K" : "3");
    const fx = revealPlan({ leader, me: 4 });
    assert.equal(fx.level, level);
    assert.equal(fx.duration, duration);
    assert.equal(fx.flare.tier, tier);
    assert.equal(fx.flare.sparks.length, count);
    assert.deepEqual(fx.cards, leader.cards);
    assert.equal(fx.netName, "我的净分");
    assert.equal(fx.owner, "牌友4（我）");
    assert.equal(fx.flare.scores.at(-1), "+5");
    assert.doesNotMatch(JSON.stringify(fx.flare), /NaN|Infinity/);
  }
});

test("同桌只看见已亮的牌，结算前不滚分、不收筹，回放保留自己和其他大牌", () => {
  const players = ["", "nine", "mixed", "small", "big", "boom"].map((fx, i) => player(i, fx));
  const leader = players[5],
    mine = players[2];
  const hidden = { ...mine, seen: false };
  assert.equal(revealPlan({ leader: hidden }), null);
  assert.equal(revealPlan({ leader: { ...mine, cards: [{ face: false }, ...mine.cards.slice(1)] } }), null);
  const early = revealPlan({
    leader: { ...leader, net: 0, netText: "" },
    me: 2,
    mine: hidden,
    peers: [players[0], { ...players[1], seen: false }],
  });
  assert.equal(early.mine, null);
  assert.equal(early.score, "");
  assert.deepEqual(early.peers, []);
  assert.deepEqual(early.flare.scores, []);
  assert.deepEqual(early.flare.flights, []);
  const fx = revealPlan({ leader, mine, players, peers: players, me: 2, replay: true });
  assert.equal(fx.label, "至尊三公");
  assert.equal(fx.replay, true);
  assert.deepEqual(fx.mine.cards, mine.cards);
  assert.deepEqual(
    fx.peers.map((p) => p.i),
    [1, 3, 4],
  );
  assert.equal(fx.peers[0].cards, undefined);
  assert.equal(fx.person.cards, undefined);
});

function settled(...bets) {
  const dealer = -bets.reduce((sum, n) => sum + n, 0);
  return [dealer, ...bets].map((net, i) => ({
    ...player(i, "nine"),
    wager: i ? Math.abs(net) : 0,
    net,
    netText: net > 0 ? "+" + net : String(net),
  }));
}

function total(flights) {
  return flights.reduce((sum, { group, value }) => {
    const amount = group.pieces.reduce((n, chip) => n + chip.count * chip.value, 0);
    assert.equal(amount, value);
    return sum + amount;
  }, 0);
}

test("庄家全赢逐座收筹，15 分为 10 + 5，回放按同样面值从牌友座位收筹", () => {
  const players = settled(-15, -8);
  const stakes = [{ seat: 1, amount: 15, group: chipsFor(15), x: 137, y: 302 }];
  const options = { players, leader: players[0], me: 2, stakes, others: [{ i: 1, x: 72, y: 5 }] };
  const { flights } = revealPlan(options).flare;
  assert.equal(total(flights), 23);
  assert.deepEqual(
    flights.map((f) => f.seat),
    [1, 2],
  );
  assert.equal(flights[0].group, stakes[0].group);
  assert.deepEqual(
    flights[0].group.pieces.map((c) => c.value),
    [10, 5],
  );
  assert.match(flights[0].style, /137px/);
  const replay = revealPlan({ ...options, replay: true }).flare.flights;
  assert.match(replay[0].style, /--sx:22vw/);
  assert.deepEqual(
    replay.map((f) => f.group),
    flights.map((f) => f.group),
  );
  const many = settled(...Array(7).fill(-9999));
  assert.equal(total(revealPlan({ players: many, leader: many[0] }).flare.flights), 69993);
});

test("闲家只收庄家一份，庄家有输有赢只展示净得，负分、平局与关闭特效不收筹", () => {
  const players = settled(-15, 8);
  const plan = (i, options) => revealPlan({ players, leader: players[i], me: 2, replay: true, ...options });
  assert.equal(total(plan(0).flare.flights), 7);
  assert.equal(total(plan(2).flare.flights), 8);
  assert.deepEqual(
    plan(2).flare.flights.map((f) => f.seat),
    [0],
  );
  assert.equal(plan(1).flare.scores.at(-1), "-15");
  assert.equal(plan(1).loss, true);
  assert.deepEqual(plan(1).flare.flights, []);
  const drawn = settled(5, -5);
  const tie = plan(0, { players: drawn, leader: drawn[0] });
  assert.equal(tie.score, "0");
  assert.deepEqual(tie.flare.flights, []);
  for (const options of [{ quiet: true }, { celebrate: false }]) {
    const fx = plan(0, options);
    assert.deepEqual(fx.flare.flights, []);
    assert.deepEqual(fx.flare.sparks, []);
    assert.equal(fx.score, "+7");
  }
});

test("图集加载失败回退到文字面值，迟到的失败事件不清空新图集", () => {
  const p = page();
  p.data.art = { chips: "new" };
  const fail = (src) => p.sgChipError({ currentTarget: { dataset: { src } } });
  fail("old");
  assert.equal(p.data.art.chips, "new");
  fail("new");
  assert.equal(p.data.art.chips, "");
});

test("跳过、重播、切后台只结束本场动画，不触发上一场回调", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const p = page(),
    done = [];
  const options = { leader: player(0, "boom"), me: 2 };
  p.playReveal(options, () => done.push("跳过"));
  p.skipReveal();
  p.skipReveal();
  p.playReveal(options, () => done.push("被替换"));
  t.mock.timers.tick(2000);
  p.playReveal({ ...options, replay: true, quiet: true }, () => done.push("播放"));
  assert.equal(p.data.showcase.quiet, true);
  t.mock.timers.tick(p.data.showcase.duration - 1);
  assert.equal(p.data.showcase.replay, true);
  t.mock.timers.tick(1);
  assert.equal(p.data.showcase, null);
  p.playReveal(options, () => done.push("隐藏"));
  p.stopEffects();
  t.mock.timers.tick(4000);
  assert.deepEqual(done, ["跳过", "播放"]);
});
