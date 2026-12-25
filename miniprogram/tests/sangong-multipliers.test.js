const test = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/native-controller.cjs");
const { detailFor, historyView } = require("../packages/three-card/sangong/view");
const { rateDraft, rateConfig } = require("../packages/three-card/sangong/multipliers");

const defaults = [2, 3, 4, 5, 5, 6];
const custom = [12, 7, 4, 5, 5, 6];
const event = (dataset) => ({ currentTarget: { dataset } });
const members = ["甲", "乙", "丙"].map((name, i) => ({ name, id: 10 + i, ready: true }));
const rules = (xs) => ({
  bank: "nine",
  timed: false,
  xMode: xs ? "custom" : "eight",
  xs: (xs || defaults).slice(),
});
const lobby = (xs, me = 0, version = 1) => ({
  code: "684235",
  me,
  members,
  title: "好友局",
  cap: 20,
  limit: 6,
  records: [],
  version,
  now: Date.now(),
  sangong: rules(xs),
});

let definition;
global.Page = (def) => {
  definition = def;
};
global.wx = { getStorageSync: () => "", setStorageSync() {}, removeStorageSync() {}, showToast() {} };
require("../packages/three-card/sangong/index");
delete global.Page;

// 真正的建房、配置和房间更新方法，仅拦截网络命令和缓存。
function controller(t) {
  const page = {
    ...definition,
    active: true,
    data: structuredClone(definition.data),
    api: { current: () => true, storage: "test" },
    _tplRuntime: { live: () => true },
    subscribe() {},
    remember() {},
    send: (action, fields) => ({ action, fields }),
    setData(fields, done) {
      for (const [path, value] of Object.entries(fields)) {
        const names = path.split("."),
          last = names.pop();
        names.reduce((obj, name) => obj[name], this.data)[last] = value;
      }
      done?.();
    },
  };
  page.onLoad();
  page.setCreateField("name", "甲");
  t.after(() => page.onUnload());
  return page;
}

test("默认八点起、大小三公同为五倍、333 六倍，建房传副本且不能选择旧档位", (t) => {
  const p = controller(t);
  assert.deepEqual(
    p.data.xModes.map((x) => x.id),
    ["eight", "custom"],
  );
  assert.deepEqual(
    p.data.xList.map((x) => x.label),
    ["8 点", "9 点", "混三公", "小三公", "大三公", "333"],
  );
  assert.deepEqual(
    p.data.xList.map((x) => x.n),
    defaults,
  );
  assert.equal(p.data.xMax, 6);
  for (const mode of ["off", "nine"]) p.xChoose(event({ mode }));
  p.xStep(event({ i: 5, n: 1 }));
  const { action, fields } = p.create();
  assert.equal(action, "create");
  assert.deepEqual(fields.sangong, rules());
  fields.sangong.xs[5] = 99;
  assert.deepEqual(p.create().fields.sangong, rules());
});

test("自定义逐档限制在 2～99 倍，按实际最大值估算，切回默认再选自定义保留编辑", (t) => {
  const p = controller(t);
  p.xChoose(event({ mode: "custom" }));
  p.xStep(event({ i: 0, n: -1 }));
  p.xStep(event({ i: 2, n: -10 }));
  p.xStep(event({ i: 6, n: 1 }));
  for (let j = 0; j < 98; j++) p.xStep(event({ i: "1", n: "1" }));
  p.chooseCap(event({ n: 10 }));
  assert.equal(p.data.xMax, 99);
  assert.equal(p.data.xExample, "10 分 × 99 倍 = 990 分");
  const rates = rules([2, 99, 4, 5, 5, 6]);
  assert.deepEqual(p.create().fields.sangong, rates);
  p.xChoose(event({ mode: "eight" }));
  assert.deepEqual(p.create().fields.sangong, rules());
  p.xChoose(event({ mode: "custom" }));
  assert.deepEqual(p.create().fields.sangong, rates);
  p.setData({ busy: true });
  p.xChoose(event({ mode: "eight" }));
  p.xStep(event({ i: 5, n: 1 }));
  assert.deepEqual(rateConfig(p.data.draft), { xMode: "custom", xs: rates.xs });
});

test("房主切换模式即使数值相同也保存，取消不改房间，配置版本冲突时采用服务端新值", (t) => {
  const p = controller(t);
  p.receive(lobby());
  p.openConfigEntry();
  assert.equal(p.saveConfig(), undefined);
  p.openConfigEntry();
  p.xChoose(event({ mode: "custom" }));
  const { action, fields } = p.saveConfig();
  assert.equal(action, "configure");
  assert.equal(fields.version, 1);
  assert.deepEqual(fields.sangong, rules(defaults));
  const before = lobby(custom, 0, 2);
  p.receive(before, { action: "configure" });
  p.openConfigEntry();
  p.xStep(event({ i: 0, n: 1 }));
  assert.equal(p.data.xMax, 13);
  assert.deepEqual(before.sangong.xs, custom);
  p.dismiss();
  assert.equal(p.data.xMax, 12);
  p.openConfigEntry();
  p.xStep(event({ i: 3, n: 1 }));
  p.receive(structuredClone(before));
  assert.equal(p.data.xList[3].n, 6);
  p.receive(lobby(undefined, 0, 3));
  assert.equal(p.data.sheet, "");
  assert.equal(p.editingConfig, null);
  assert.equal(p.data.xMax, 6);
  assert.equal(p.saveConfig(), undefined);
});

test("闲家仅在收到新的倍率配置后提示重新准备，重复推送和已过期版本无效", (t) => {
  const p = controller(t);
  const toast = t.mock.method(wx, "showToast");
  const r = lobby(custom, 1, 2);
  p.receive(lobby(undefined, 1));
  p.receive(r);
  p.receive(structuredClone(r));
  p.receive(lobby(undefined, 1, 1));
  assert.equal(toast.mock.calls.length, 1);
  assert.match(toast.mock.calls[0].arguments[0].title, /重新准备/);
  assert.equal(p.data.xMax, 12);
  assert.notEqual(p.data.draft.xCustom, r.sangong.xs);
});

function hand(ledger, options = rules(), number = 1) {
  return {
    number,
    starter: 1,
    turn: -1,
    sangong: { ...options, cap: 20, phase: "done", startVersion: number, nextDealer: 1 },
    players: ledger.map(([kind, fx, cards, paid, net], i) => ({
      ...members[i],
      kind,
      fx,
      cards,
      paid,
      net,
      seen: true,
    })),
  };
}

test("大小三公同倍率仍按实际胜负结算，庄家有赢有输时不标统一倍率", () => {
  const h = hand([
    ["大三公", "big", [11, 24, 37], 15, 75],
    ["小三公", "small", [6, 19, 32], 0, 25],
    ["混三公", "mixed", [9, 10, 22], 20, -100],
  ]);
  const result = detailFor(h, 11);
  assert.ok(result.personal.banker);
  assert.equal(result.personal.net, 25);
  assert.equal(result.personal.mult, undefined);
  assert.equal(result.rows[0].winKind, "大三公");
  assert.equal(result.rows[2].winKind, "小三公");
  assert.deepEqual(
    result.lines.map((line) => line.calculation),
    ["15 分 × 5 倍 = +75 分", "−20 分 × 5 倍 = -100 分"],
  );
  assert.equal(
    result.rows.reduce((sum, row) => sum + row.net, 0),
    0,
  );
});

test("庄家全赢时显示胜方倍率，单双公八、九与普通点数归为同档", () => {
  for (const [kind, fx, cards, mult, label] of [
    ["单公八", "", [9, 0, 4], 2, "8 点"],
    ["双公九", "nine", [9, 10, 7], 3, "9 点"],
    ["333", "boom", [1, 14, 27], 6, "333"],
  ]) {
    const h = hand([
      ["6点", "", [12, 25, 2], 15, -15 * mult],
      [kind, fx, cards, 0, 35 * mult],
      ["4点", "", [38, 51, 13], 20, -20 * mult],
    ]);
    const detail = detailFor(h, 10);
    assert.equal(detail.personal.winKind, label);
    assert.equal(detail.personal.mult, mult);
    assert.equal(detail.rows[1].mult, mult);
    assert.equal(detail.rows[1].net, 35 * mult);
  }
});

test("房间修改规则后保留历史快照和旧版原押注账单，累计分不再乘倍", (t) => {
  const ledger = (n) => [
    ["333", "boom", [1, 14, 27], 15, 15 * n],
    ["6点", "", [12, 25, 2], 0, -15 * n + 5],
    ["4点", "", [38, 51, 13], 5, -5],
  ];
  const old = hand(ledger(1), { bank: "nine" });
  const second = hand(ledger(9), rules([2, 3, 4, 5, 5, 9]), 2);
  const records = [old, second];
  const p = controller(t);
  p.receive({ ...lobby(), records });
  p.detail(event({ n: 2 }));
  assert.equal(p.data.detail.xTitle, "自定义倍率");
  assert.equal(p.data.detail.personal.calculation, "15 分 × 9 倍 = +135 分");
  p.detail(event({ n: 1 }));
  assert.equal(p.data.detail.xTitle, "");
  assert.equal(p.data.detail.personal.calculation, "押 15 分 · +15 分");
  assert.equal(historyView(records, members, 10).ranking[0].total, 150);
  assert.deepEqual(rateDraft(old.sangong), { xMode: "eight", xCustom: null });
  p.receive({ ...lobby(), hand: old, records: [old] }, { action: "sync" });
  assert.equal(p.data.legacyHand, true);
});

function points(balances, me = 0) {
  const players = members.map((p, i) => ({ ...p, initial: balances[i], balance: balances[i] }));
  return {
    ...lobby(custom, me),
    matchId: members[me].id,
    match: { completed: 0, players: Object.fromEntries(players.map((p) => [p.id, p])) },
  };
}

test("积分赛开局按所有牌型的最高倍率校验庄闲下限，满足后可以开局", (t) => {
  const p = controller(t);
  p.receive(points([23, 12, 12]));
  assert.match(p.data.matchShortfall, /庄家.*24 分/);
  assert.equal(p.startRoom(), undefined);
  p.receive(points([24, 12, 11]));
  assert.match(p.data.matchShortfall, /闲家.*12 分/);
  assert.equal(p.startRoom(), undefined);
  p.receive(points([24, 12, 12]));
  assert.equal(p.data.matchShortfall, "");
  assert.equal(p.startRoom().action, "start");
});

test("积分赛押注只发本金，采用本局快照、本人可押上限和实际预留积分，筹码不重复扣倍", (t) => {
  const p = controller(t);
  const r = points([240, 84, 120], 1);
  r.sangong = rules();
  r.hand = {
    number: 1,
    starter: 0,
    turn: 0,
    sangong: { ...rules(custom), phase: "bet", cap: 20, startVersion: 1 },
    players: members.map((m, i) => ({ ...m, paid: 0, maxBet: [0, 7, 10][i], reserved: [204, 84, 120][i] })),
  };
  p.receive(r);
  assert.equal(p.data.xMax, 12);
  assert.deepEqual(p.data.betOptions, [1, 3, 4, 6, 7]);
  assert.equal(p.data.maxBet, 7);
  assert.equal(p.data.mine.totalText, "0");
  assert.equal(p.data.matchLeft[10], 36);
  p.betInput({ detail: { value: "8" } });
  assert.equal(p.placeBet(), undefined);
  p.betInput({ detail: { value: "7" } });
  assert.deepEqual(p.placeBet(), { action: "bet", fields: { wager: 7 } });
  const next = structuredClone(r);
  next.hand.players[1].paid = 7;
  p.receive(next, { action: "bet" });
  assert.equal(p.data.mine.wager, 7);
  assert.equal(p.data.mine.totalText, "0");
});

test("积分赛登录确认和再开房沿用自定义规则，不共享上一桌的倍率数组", (t) => {
  const p = controller(t);
  p.setData({ matchMode: true });
  p.xChoose(event({ mode: "custom" }));
  p.xStep(event({ i: 5, n: 1 }));
  p.create();
  assert.ok(p.data.matchIntent.create);
  p.api.token = "test";
  const { fields } = p.confirmMatch();
  assert.equal(fields.pointsMatch, true);
  assert.deepEqual(fields.sangong, rules([2, 3, 4, 5, 5, 7]));
  p.api.token = "";
  const r = points([180, 100, 100]);
  r.match.done = true;
  p.receive(r);
  p.againMatch();
  assert.equal(p.data.draft.xMode, "custom");
  assert.deepEqual(p.data.draft.xCustom, custom);
  p.xStep(event({ i: 0, n: -1 }));
  assert.equal(r.sangong.xs[0], 12);
});
