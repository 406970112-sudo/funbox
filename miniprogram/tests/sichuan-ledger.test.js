const test = require("node:test");
const assert = require("node:assert/strict");
const { roomView } = require("../packages/three-card/sichuan/view");
const { ledgerInfo } = require("../packages/three-card/sichuan/ledger");

function settled(won, log, net) {
  const members = ["阿川", "小满", "橙子", "熊猫哥"].map((name, id) => ({ id, name }));
  const players = members.map((_, i) => ({ count: 13, lack: 2, won: i === 1 ? won : null }));
  return roomView({ me: 1, members, table: { players, done: true, net, log } });
}

test("个人明细用本人视角展示真实自摸收付，其他人的杠分不会串入", () => {
  const won = { n: 18, self: true, pat: { text: "七对", fan: 2, cost: 4, unit: 5, self: true } };
  const data = settled(won, [
    { kind: "kong", n: 28, from: 3, to: 2, amount: 2 },
    ...[0, 2, 3].map((from) => ({ kind: "self", n: 18, from, to: 1, amount: 5 })),
  ], [-5, 15, -3, -7]);
  const snapshot = JSON.stringify(data);
  assert.deepEqual(ledgerInfo(data), {
    title: "小满的本局明细",
    subtitle: "自摸八筒 · 七对 · 2 番",
    formula: "底分 1 × 4 + 自摸加底 1 = 每家 5 分",
    rows: ["阿川", "橙子", "熊猫哥"].map((name) => ({ label: name + "付给你 · 自摸八筒", amount: 5 })),
    total: 15,
  });
  const other = ledgerInfo(data, "2");
  assert.equal(other.formula, "共收 2 分 · 共付 5 分");
  assert.deepEqual(other.rows, [
    { label: "熊猫哥付给橙子 · 明杠八条", amount: 2 },
    { label: "橙子付给你 · 自摸八筒", amount: -5 },
  ]);
  assert.equal(other.total, -3);
  assert.equal(JSON.stringify(data), snapshot);
});

test("点杠花展示封顶结果，余额不足时区分应付与实付，包括零分流水", () => {
  const won = {
    special: "bloom", n: 3, self: true,
    pat: { text: "点杠花 · 清一色 · 带根", rawFan: 4, fan: 3, point: true, cost: 8, unit: 8 },
  };
  const data = settled(won, [
    { kind: "kong", from: 2, to: 1, n: 8, expected: 2, amount: 1 },
    { kind: "bloom", from: 2, to: 1, n: 3, expected: 8, amount: 0 },
  ], [0, 1, -1, 0]);
  const info = ledgerInfo(data);
  assert.equal(info.subtitle, "点杠花三万 · 清一色 · 带根 · 4 番，按 3 番封顶");
  assert.equal(info.formula, "底分 1 × 8 = 点杠方 8 分");
  assert.equal(info.total, 1);
  assert.deepEqual(ledgerInfo(data, 2).rows, [
    { label: "橙子付给你 · 明杠八万（应付 2 分）", amount: -1 },
    { label: "橙子付给你 · 点杠花三万（应付 8 分）", amount: 0 },
  ]);
});

test("未结算和无效座位不展示个人流水，净分始终取自服务端", () => {
  const data = settled(null, [], [-2, 2, 0, 0]);
  assert.equal(ledgerInfo(data).total, 2);
  assert.deepEqual(ledgerInfo(data, 3).rows, []);
  assert.equal(ledgerInfo(data, 4), null);
  assert.equal(ledgerInfo(data, ""), null);
  assert.equal(ledgerInfo(data, null), null);
  data.table.done = false;
  assert.equal(ledgerInfo(data), null);
});
