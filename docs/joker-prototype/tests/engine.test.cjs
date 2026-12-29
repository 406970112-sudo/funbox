const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../miniprogram/packages/joker/engine");

const initial = E.create("巡演");
const cards = [...initial.hand, ...initial.deck];
const withHand = (ids, patch = {}) => ({
  ...initial,
  hand: ids.map(id => cards.find(card => card.id === id)),
  deck: cards.filter(card => !ids.includes(card.id)),
  ...patch,
});
const idsOf = list => list.map(card => card.id);
const clone = obj => JSON.parse(JSON.stringify(obj));

test("同码同牌，含 52 张不同的牌，开幕可组合至少两对", () => {
  assert.deepEqual(E.create("巡演"), initial);
  assert.notDeepEqual(E.create("巡回"), initial);
  for (let seed = 0; seed < 20; seed++) {
    const s = E.create(seed);
    assert.equal(new Set(idsOf([...s.hand, ...s.deck])).size, 52);
    assert.equal(s.hand.length, 7);
    assert.equal(new Set(s.hand.map(c => c.suit)).size, 4);
    const pairs = [...new Set(s.hand.map(c => c.rank))]
      .map(rank => s.hand.filter(c => c.rank === rank).slice(0, 2))
      .filter(group => group.length === 2);
    assert.ok(pairs.length >= 2);
    const twoPair = E.preview(s, idsOf([...pairs[0], ...pairs[1]]));
    assert.equal(twoPair.name, "两对");
    // 点亮全场的一对有时比两对得分高，按最终得分给提示。
    assert.ok(E.preview(s, E.hint(s)).gain >= twoPair.gain);
    assert.deepEqual(E.create(String(seed), "practice").hand, s.hand);
  }
  assert.equal(initial.jokers.length, 2);
  assert.equal(initial.plays, 4);
  assert.equal(initial.swaps, 2);
  assert.equal(E.create(0, "practice").plays, 5);
  assert.equal(E.create(0, "practice").swaps, 3);
});

test("伙伴按实际出牌生效，四灯前后和最后一手的条件互相独立", () => {
  const cases = [
    ["lantern", ["S2", "H3", "S5"], {}, "+30"],
    ["lantern", ["S2", "H3"], { lit: ["♠", "♥"] }, null],
    ["magpie", ["S2", "H3"], {}, "+30"],
    ["magpie", ["S2", "H3", "D4"], {}, null],
    ["rocket", ["SA"], { plays: 1 }, "×2"],
    ["rocket", ["SA"], { plays: 2 }, null],
    ["flower", ["D2"], { lit: ["♠", "♥", "♣"] }, "+28"],
    ["flower", ["D2"], { lit: E.SUITS }, "+28"],
    ["flower", ["D2"], {}, null],
    ["moon", ["SA", "C4"], {}, "×2"],
    ["moon", ["SA", "H4"], {}, null],
    ["crown", ["SA", "S4", "D4"], {}, "+25"],
    ["crown", ["S9", "S10"], {}, null],
  ];
  for (const [id, ids, options, effect] of cases) {
    const s = withHand(ids, { ...options, jokers: E.JOKERS.filter(j => j.id === id) });
    const actual = E.preview(s, ids);
    assert.deepEqual(actual.steps.map(j => j.text), effect ? [effect] : [], id);
  }
});

test("仅成型牌贡献点数，高低 A 均可成顺，不能穿过 A", () => {
  const cases = [
    ["SA H5 S7 C9 D4", "高牌", 11],
    ["SJ HJ S7 C9 DA", "一对", 20],
    ["S2 H2 SK CK DA", "两对", 24],
    ["S9 H9 C9 D2", "三条", 27],
    ["SA H2 C3 D4 C5", "顺子", 25],
    ["SA H10 CK DQ CJ", "顺子", 51],
    ["SA HK C2 D3 C4", "高牌", 11],
    ["S9 S7 S5 SQ S2", "同花", 33],
    ["SA HA CA D4 S4", "葫芦", 41],
    ["S3 C3 D3 H3 DA", "四条", 12],
    ["S3 S4 S5 S6 S7", "同花顺", 25],
  ];
  for (const [text, name, pips] of cases) {
    const ids = text.split(" ");
    const v = E.preview(withHand(ids, { jokers: [] }), ids);
    assert.equal(v.name, name, text);
    assert.equal(v.pips, pips);
    assert.equal(v.gain, v.base + pips + v.bonus);
    assert.equal(v.pips, v.cards.filter(c => v.counted.includes(c.id)).reduce((sum,c) => sum + c.pips, 0));
  }
});

test("杂牌也可点灯，四灯每幕只奖励一次，调换伙伴会改变逐步预估", () => {
  const ids = ["SA", "HA", "D4", "C9"];
  const state = withHand(ids.concat("S2", "H2", "H3"));
  const before = clone(state);
  const p = E.preview(state, ids);
  assert.deepEqual(new Set(p.fresh), new Set(E.SUITS));
  assert.equal(p.gain, Math.floor((p.base + 22 + 18) * 1.5) + 80);
  assert.equal(p.steps[0].score, p.base + 22 + 18);
  assert.equal(p.steps[1].score, p.gain - 80);
  const moved = E.move(state, 1, 0);
  assert.equal(E.preview(moved, ids).gain, p.gain - 9);
  const s = E.play(state, ids);
  assert.deepEqual(state, before);
  assert.deepEqual(s.last, p);
  assert.equal(s.score, p.gain);
  assert.equal(s.total, s.score);
  assert.equal(s.best, s.score);
  assert.equal(s.plays, 3);
  assert.equal(s.hand.length, 7);
  assert.equal(s.deck.length, 41);
  assert.equal(E.preview(s, ["S2", "H2"]).bonus, 0);
  assert.deepEqual(E.preview(s, ["S2", "H2"]).fresh, []);
});

test("换牌不消耗出牌或点灯，不合法选择、越界移动和用尽次数安全返回", () => {
  const ids = idsOf(initial.hand);
  for (const bad of [[], null, [ids[0], ids[0]], ["X"], ids]) {
    assert.equal(E.preview(initial, bad), null);
    assert.equal(E.play(initial, bad), initial);
    assert.equal(E.swap(initial, bad), initial);
  }
  assert.equal(E.move(initial, 0, 2), initial);
  const s = E.swap(initial, ids.slice(0, 3));
  assert.equal(s.swaps, 1);
  assert.equal(s.plays, 4);
  assert.equal(s.deck.length, 42);
  assert.deepEqual(s.lit, []);
  assert.ok(s.hand.every(c => !ids.slice(0, 3).includes(c.id)));
  const exhausted = E.swap(s, [ids[4]]);
  assert.equal(E.swap(exhausted, [ids[5]]), exhausted);
  assert.equal(E.refresh(s), s);
  assert.equal(E.next(s), s);
});

test("最后一手达标优先过幕，商店刷新、购买、替换，存档后牌堆不受消费影响", () => {
  const shop = E.play({ ...initial, score:initial.target - 1, plays:1 }, E.hint(initial));
  assert.equal(shop.phase, "shop");
  assert.equal(shop.coins, shop.reward);
  assert.ok(shop.coins > 0);
  assert.equal(E.play(shop, idsOf(shop.hand).slice(0, 1)), shop);
  const rich = { ...shop, coins:25 };
  const refresh = E.refresh(rich);
  assert.equal(refresh.coins, 24);
  assert.equal(refresh.offers.length, 3);
  assert.notDeepEqual(refresh.offers, rich.offers);
  const [a, b] = refresh.offers;
  const bought = E.buy(refresh, a.id);
  assert.equal(bought.coins, 24 - a.cost);
  assert.equal(bought.jokers.length, 3);
  assert.equal(E.buy(bought, a.id, 1), bought);
  assert.equal(E.buy(bought, b.id), bought);
  assert.equal(E.buy(bought, b.id, -1), bought);
  const replaced = E.buy(bought, b.id, 1);
  assert.equal(replaced.jokers[1].id, b.id);
  const empty = { ...shop, coins:0 };
  assert.equal(E.refresh(empty), empty);
  assert.equal(E.buy(empty, empty.offers[0].id), empty);
  const next = E.next(clone(replaced));
  assert.deepEqual(next.hand, E.next(shop).hand);
  assert.deepEqual(next.deck, E.next(shop).deck);
  assert.deepEqual(next.jokers, replaced.jokers);
  assert.equal(next.coins, replaced.coins);
  assert.equal(next.act, 2);
  assert.equal(next.target, E.targets("standard")[1]);
  assert.equal(next.score, 0);
  assert.equal(next.total, shop.total);
  assert.equal(next.plays, 4);
  assert.equal(next.swaps, 2);
  assert.equal(next.phase, "play");
  assert.deepEqual(next.lit, []);
});

test("通关和失败都封盘，重新读取种子可复演整局", () => {
  let s = E.create(42, "practice");
  for (let turn = 0; turn < 20 && s.phase !== "won"; turn++) {
    if (s.phase === "shop") {
      const offer = s.offers.find(o => o.cost <= s.coins);
      s = E.next(offer && s.jokers.length < 3 ? E.buy(s, offer.id) : s);
    } else {
      const hint = E.hint(s);
      assert.ok(hint.length && hint.length <= 5);
      assert.deepEqual(E.play(clone(s), hint), E.play(s, hint));
      s = E.play(s, hint);
    }
  }
  assert.equal(s.phase, "won");
  assert.equal(s.act, 3);
  const failed = E.play({ ...initial, plays:1 }, [initial.hand[0].id]);
  assert.equal(failed.phase, "lost");
  for (const end of [s, failed]) {
    assert.deepEqual(E.hint(end), []);
    assert.equal(E.play(end, [end.hand[0].id]), end);
    assert.equal(E.move(end, 0, 1), end);
    assert.equal(E.next(end), end);
  }
});
