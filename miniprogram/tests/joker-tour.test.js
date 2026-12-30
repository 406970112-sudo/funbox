const test = require("node:test");
const assert = require("node:assert/strict");
const { DECK } = require("../packages/three-card/joker/cards");
const tour = require("../packages/three-card/joker/tour");
const session = require("../packages/three-card/joker/session");

const idsOf = cards => cards.map(c => c.id);
const partners = names => names.split(" ").filter(Boolean).map(id => tour.JOKERS.find(j => j.id === id));
const withHand = (ids, team) => ({
  ...tour.create(1),
  hand: ids.map(id => DECK.find(c => c.id === id)),
  jokers: partners(team),
});

test("单幕发八张，弃牌只补新牌，四次出牌未过关后封盘", () => {
  let s = tour.create(30);
  assert.deepEqual([s.rules, s.length, s.plays, s.swaps, s.coins], [2, 1, 4, 4, 4]);
  assert.deepEqual(idsOf(s.jokers), ["drum", "echo"]);
  assert.equal(new Set(idsOf(s.hand.concat(s.deck))).size, 52);
  assert.deepEqual(s.hand, tour.create(30, "standard").hand);
  const hand = idsOf(s.hand);
  for (const invalid of [null, [], hand.slice(0, 6), [hand[0], hand[0]], [s.deck[0].id]]) {
    assert.equal(tour.preview(s, invalid), null);
    assert.equal(tour.swap(s, invalid), s);
    assert.equal(tour.play(s, invalid), s);
  }
  const discarded = [];
  for (let i = 0; i < 4; i++) {
    const ids = idsOf(s.hand.slice(0, 5));
    discarded.push(...ids);
    s = tour.swap(s, ids);
    assert.equal(s.hand.length, 8);
    assert.equal(s.deck.length, 44 - discarded.length);
    assert.ok(s.hand.every(c => !discarded.includes(c.id)));
    assert.deepEqual([s.plays, s.score, s.used.length], [4, 0, 0]);
  }
  assert.equal(tour.swap(s, [s.hand[0].id]), s);
  for (let i = 0; i < 4; i++) s = tour.play(s, [s.hand[7].id]);
  assert.deepEqual([s.phase, s.plays, s.deck.length], ["lost", 0, 20]);
  assert.equal(tour.play(s, [s.hand[0].id]), s);
  assert.deepEqual(tour.hint(s), []);
  assert.equal(tour.next(s), s);
});

test("九种牌型和伙伴计分与服务端 TestJokerTourScore 的算例一致", () => {
  // 各例都已打过一对，剩最后一次出牌。计算只用本手计分牌。
  const cases = [
    ["SA H3", "drum moon", "高牌", 16, 6],
    ["SA H3", "moon drum", "高牌", 16, 4],
    ["SA", "whale drum moon", "高牌", 16, 10],
    ["SA", "drum whale", "高牌", 16, 3],
    ["SA S2 H4", "surf crown shell coral", "高牌", 32, 14],
    ["HK CK", "lantern tide ray rocket magpie", "一对", 30, 144],
    ["H3 S3 S5 D5 HA", "echo", "两对", 36, 7],
    ["S3 C3 D3 D4 HA", "anchor", "三条", 39, 3],
    ["DA S2 C3 H4 S5", "reef", "顺子", 55, 12],
    ["DK D2 D3 D4 D5", "boat", "同花", 59, 12],
    ["D3 S3 C3 H4 D4", "", "葫芦", 57, 4],
    ["S3 D3 C3 H3 HA", "crown", "四条", 92, 7],
    ["S2 S3 S4 S5 S6", "reef boat star", "同花顺", 120, 144],
    ["DA D2 D3 D4 C7", "sail", "同花顺", 120, 8],
    ["S4 D5 C6 H7 D3", "sail", "顺子", 55, 4],
    ["HA", "flower dive anchor", "高牌", 120, 13],
  ];
  for (const [cards, team, name, chips, mult] of cases) {
    const ids = cards.split(" ");
    const s = { ...withHand(ids, team), plays: 1, used: ["一对"] };
    const p = tour.preview(s, ids);
    assert.deepEqual([p.name, p.chips, p.mult, p.gain], [name, chips, mult, chips * mult], cards);
    assert.deepEqual(tour.play(s, ids).last, p);
  }
});

test("重排伙伴改变逐步倍率，散牌默认不计分，逆流和深潜只在对应守关轮生效", () => {
  const ids = ["SA", "H3"];
  const s = withHand(ids, "drum moon");
  const p = tour.preview(s, ids);
  assert.deepEqual(p.counted, ["SA"]);
  assert.deepEqual([p.base, p.pips, p.startMult], [5, 11, 1]);
  assert.deepEqual(p.steps.map(j => [j.id, j.score]), [["drum", 48], ["moon", 96]]);
  assert.equal(tour.preview(tour.move(s, 1, 0), ids).gain, 64);
  assert.deepEqual(idsOf(s.jokers), ["drum", "moon"]);
  assert.equal(tour.move(s, 0, 2), s);
  const pair = ["HK", "CK"];
  const seen = { ...withHand(pair, "crown"), used: ["一对"] };
  assert.equal(tour.preview(seen, pair).pips, 20);
  const reverse = tour.preview({ ...seen, n: 5 }, pair);
  assert.deepEqual([reverse.pips, reverse.chips, reverse.gain], [10, 30, 60]);
  const deep = tour.preview({ ...seen, n: 8 }, pair);
  assert.deepEqual([deep.blocked, deep.mult, deep.gain], [true, 0, 0]);
  assert.equal(deep.steps.at(-1).id, "deep");
});

test("过关奖励含余手和封顶利息，刷新涨价且不换卡包，商店操作不改变下一轮发牌", () => {
  const s = { ...tour.create(36), score: 299, coins: 34 };
  const shop = tour.play(s, [s.hand[0].id]);
  assert.deepEqual([shop.bounty, shop.plays, shop.interest, shop.reward, shop.coins], [3, 3, 5, 11, 45]);
  const empty = { ...shop, coins: 0 };
  assert.equal(tour.openPack(empty), empty);
  assert.equal(tour.buy(empty, empty.offers[0].id), empty);
  assert.equal(tour.refresh(empty), empty);
  assert.equal(tour.pickPack(shop, shop.pack.cards[0].id), shop);
  const refresh = tour.refresh(shop);
  assert.deepEqual([refresh.coins, refresh.fee, tour.refresh(refresh).coins], [43, 3, 40]);
  assert.deepEqual(refresh.pack, shop.pack);
  const pool = shop.offers.concat(shop.jokers, shop.pack.cards, refresh.offers);
  assert.equal(new Set(idsOf(pool)).size, pool.length);
  const bought = tour.buy(refresh, refresh.offers[0].id);
  assert.equal(bought.coins, refresh.coins - refresh.offers[0].cost);
  assert.equal(tour.buy(bought, refresh.offers[0].id), bought);
  const next = tour.next(JSON.parse(JSON.stringify(bought)));
  assert.deepEqual(next.hand, tour.next(shop).hand);
  assert.deepEqual(next.deck, tour.next(shop).deck);
  assert.deepEqual([next.fee, next.coins, next.jokers], [2, bought.coins, bought.jokers]);
});

test("豪华包只扣一次，六位满员必须先出售，领完两位才能继续", () => {
  let s = tour.create(3, "standard");
  s = tour.play(s, ["SQ", "HQ"]);
  s = tour.play(s, ["C6", "D4", "C7", "D5", "S8"]);
  s = tour.next(tour.buy(tour.buy(s, "crown"), "lantern"));
  s = tour.play(s, ["CA", "SA", "D6", "H6"]);
  s = tour.next(tour.buy(s, "shell"));
  const shop = tour.play(s, ["DQ", "HQ", "D7", "H7"]);
  assert.deepEqual([shop.pack.cards.length, shop.pack.pick, shop.pack.cost], [4, 2, 8]);
  const [a, b] = shop.pack.cards;
  const opened = tour.openPack(shop);
  assert.equal(opened.coins, shop.coins - 8);
  assert.equal(tour.openPack(opened), opened);
  assert.equal(tour.pickPack(opened, shop.offers[0].id), opened);
  assert.equal(tour.next(opened), opened);
  const full = tour.pickPack(opened, a.id);
  assert.deepEqual([full.jokers.length, full.pack.pick, full.pack.cards.length], [6, 1, 3]);
  const rich = { ...full, coins: 30 };
  assert.equal(tour.buy(rich, rich.offers[0].id), rich);
  assert.equal(tour.pickPack(full, b.id), full);
  assert.equal(tour.sell(full, -1), full);
  assert.equal(tour.next(full), full);
  const sold = tour.sell(full, 3);
  assert.equal(sold.coins, opened.coins + 2);
  assert.equal(tour.pickPack(sold, a.id), sold);
  const picked = tour.pickPack(sold, b.id);
  assert.deepEqual([picked.pack, picked.coins], [null, sold.coins]);
  assert.deepEqual(idsOf(picked.jokers), ["drum", "echo", "crown", "shell", a.id, b.id]);
  assert.equal(tour.pickPack(picked, b.id), picked);
  assert.equal(tour.next(picked).phase, "play");
});

test("三幕标准局按真实发牌、提示和招募通关九轮，守关限制逐幕切换", () => {
  const targets = [300, 600, 1000, 1300, 2000, 3000, 4200, 5600, 8000];
  const buys = [["lantern", "crown"], ["ray"], ["star"]];
  let s = tour.create(9, "standard");
  for (const [n, target] of targets.entries()) {
    const act = Math.floor(n / 3) + 1;
    const round = n % 3 + 1;
    assert.deepEqual([s.act, s.round, s.target, s.score, s.used, s.plays], [act, round, target, 0, [], 4]);
    assert.deepEqual([s.hand.length, s.deck.length, s.swaps], [8, 44, n === 2 ? 2 : 4]);
    assert.equal(s.boss.slice(0, 2), round === 3 ? ["暗流", "逆流", "深潜"][act - 1] : "");
    assert.equal(tour.nextTarget(s), targets[n + 1] || 0);
    const boss = tour.nextBoss(s);
    for (let i = 0; i < 4 && s.phase === "play"; i++) {
      const ids = tour.hint(s);
      assert.ok(ids.length > 0 && ids.length <= 5);
      const total = s.total + tour.preview(s, ids).gain;
      s = tour.play(s, ids);
      assert.equal(s.total, total);
    }
    if (n === 8) break;
    assert.equal(s.phase, "shop");
    for (const id of buys[n] || []) s = tour.buy(s, id);
    s = tour.next(s);
    assert.equal(s.boss, boss);
  }
  assert.deepEqual([s.phase, s.length, s.total, s.best, s.jokers.length], ["won", 3, 32080, 4176, 6]);
  assert.equal(tour.next(s), s);
});

test("好友场按服务端 TestJokerTourClientReplay 的 19 步逐次同步，断线后全量重放一致", () => {
  // backend/internal/score/joker_tour_test.go 固定样例，预期值独立于客户端引擎。
  const seed = 1234567890123401;
  const play = cards => ({ kind: "play", ids: cards.split(" ") });
  const steps = [
    [{ kind: "swap", ids: ["C9"] }, 0, 4, 1, "play"],
    [play("H6 D6"), 88, 4, 1, "play"],
    [play("H4 D4"), 160, 4, 1, "play"],
    [play("H2 C2"), 216, 4, 1, "play"],
    [play("D5 HA S5 CA"), 684, 7, 1, "shop"],
    [{ kind: "openPack" }, 684, 3, 1, "shop"],
    [{ kind: "pickPack", id: "coral" }, 684, 3, 1, "shop"],
    [{ kind: "refresh" }, 684, 1, 1, "shop"],
    [{ kind: "sell", from: 1 }, 684, 2, 1, "shop"],
    [{ kind: "move", from: 1, to: 0 }, 684, 2, 1, "shop"],
    [{ kind: "next" }, 684, 2, 2, "play"],
    [play("HQ DQ CJ DJ"), 1044, 2, 2, "play"],
    [play("H4 S7 D7 D4"), 1296, 8, 2, "shop"],
    [{ kind: "buy", id: "rocket" }, 1296, 3, 2, "shop"],
    [{ kind: "next" }, 1296, 3, 3, "play"],
    [play("H4 C4"), 1404, 3, 3, "play"],
    [play("S2 S3 SQ S10 S5"), 1794, 3, 3, "play"],
    [play("H9 C9"), 1962, 3, 3, "play"],
    [play("D9 S9"), 2466, 8, 3, "won"],
  ];
  const members = [{ id: 7, name: "秋" }, { id: 4, name: "夏" }];
  const moves = [];
  let previous, battle, best = 0, lastTotal = 0;
  for (const [move, total, coins, round, phase] of steps) {
    moves.push({ ...move, seq: moves.length + 1, seed });
    best = Math.max(best, total - lastTotal);
    lastTotal = total;
    const done = phase === "won";
    const players = [
      { id: 4, total, best, round, phase, act: 1, delta: done ? 10 : 0 },
      { id: 7, total: 500, round: 2, act: 1, phase: "lost", delta: done ? -10 : 0 },
    ];
    battle = {
      members, me: 1, pointsMatch: true,
      joker: { rules: 2, seed, phase: done ? "finished" : "playing", players, moves: moves.slice() },
    };
    previous = session.matchRun(battle, members, previous);
    const s = previous.state;
    assert.deepEqual([previous.seq, s.total, s.coins, s.round, s.phase], [moves.length, total, coins, round, phase]);
    if (moves.length === 5) {
      assert.deepEqual(idsOf(s.offers), ["crown", "lantern"]);
      assert.deepEqual(idsOf(s.pack.cards), ["coral", "anchor"]);
    }
    if (moves.length === 8) assert.deepEqual(idsOf(s.offers), ["magpie", "dive"]);
    if (moves.length === 13) {
      assert.deepEqual(idsOf(s.offers), ["rocket", "sail"]);
      assert.deepEqual(idsOf(s.pack.cards), ["whale", "dive", "surf"]);
    }
  }
  assert.deepEqual(session.matchRun(battle, members), previous);
  const report = session.summary(previous);
  assert.deepEqual([report.rules, report.length, report.round, report.best, report.won], [2, 1, 3, 504, true]);
  assert.deepEqual(report.standings.map(p => [p.mine, p.rank, p.delta]), [[true, 1, "+10"], [false, 2, "-10"]]);
  assert.deepEqual([report.log.length, report.log[0].round, report.log.at(-1).name], [11, 3, "弃牌"]);
  assert.equal(report.log[0].detail.gain, 504);
  const corrupt = structuredClone(battle);
  corrupt.joker.players[0].best++;
  assert.throws(() => session.matchRun(corrupt, members), /进度不一致/);
  corrupt.joker.moves[0].seq = 2;
  assert.throws(() => session.matchRun(corrupt, members), /记录无法还原/);
});
