const test = require("node:test");
const assert = require("node:assert/strict");
const { decision, roomView } = require("../packages/three-card/sichuan/view");

function deal(patch) {
  const members = ["竹子", "右边的牌友名字非常长", "山茶", "北风"].map((name, id) => ({ id, name }));
  return {
    me: 0,
    members,
    table: {
      phase: "discard",
      hand: [1, 1, 2, 11, 12, 13, 21, 22],
      turn: 0,
      actions: ["discard"],
      players: members.map(() => ({ count: 13, lack: -1 })),
      net: [0, 0, 0, 0],
      ...patch,
    },
  };
}

test("四家牌河从靠近中心的一侧起排，换行、加密后没有重叠格或越界格", () => {
  const r = deal({ last: { i: 1, n: 2 } });
  r.me = 3;
  for (const size of [1, 6, 7, 12, 13, 18, 24, 25, 32, 40, 41, 56]) {
    for (const player of r.table.players) player.river = Array(size).fill(2);
    for (const { i, pos, river, cols, rows } of roomView(r).seats) {
      assert.equal(river.length, size);
      assert.equal(new Set(river.map((x) => x.row + "," + x.col)).size, size);
      assert.ok(river.every((x) => x.row >= 1 && x.row <= rows && x.col >= 1 && x.col <= cols));
      assert.equal(river[0].row, [1, rows, rows, 1][pos]);
      assert.equal(river[0].col, [1, 1, cols, cols][pos]);
      assert.equal(river.filter((x) => x.latest).length, i === 1 ? 1 : 0);
      assert.equal(river.at(-1).latest, i === 1);
    }
  }
});

test("换三张首选后压暗异色牌，取消后恢复，定缺出牌沿用缺门限制", () => {
  const r = deal({ phase: "swap", actions: ["exchange"], turn: -1 });
  const enabled = (pick) => decision(r, pick).rack.filter((x) => !x.unavailable).map((x) => x.n);
  assert.deepEqual(enabled([1]), [1, 1, 2]);
  assert.deepEqual(enabled([]), r.table.hand);
  assert.deepEqual(enabled([3, 4]), [11, 12, 13]);
  r.table.actions = [];
  assert.equal(decision(r, []).head, "已选好三张");
  r.table.players[0].lack = 2;
  Object.assign(r.table, { phase: "discard", actions: ["discard"], turn: 0 });
  assert.deepEqual(enabled([]), [21, 22]);
});

test("碰杠提示把牌名放在长昵称前面，积分赛退赛后不提示取消托管", () => {
  const r = deal({ phase: "claim", actions: ["pass", "pung", "kong"], last: { i: 1, n: 18 } });
  assert.match(decision(r, []).head, /^八筒/);
  r.auto = true;
  assert.match(decision(r, []).hint, /恢复操作/);
  r.matchId = 5;
  r.match = { players: { 5: { leaving: true } } };
  assert.match(decision(r, []).hint, /自动退赛/);
});

test("点杠花算点炮时提示、播报、得分行与明细一致，多家胡牌时明确为合计", () => {
  const win = { point: true, fan: 2, text: "点杠花", gain: 4 };
  const r = deal({ phase: "hu", actions: ["win", "pass"], drawn: 12, win });
  assert.equal(decision(r, []).head, "点杠花 二筒");
  r.table.players[0].won = { self: true, special: "bloom", pat: win, n: 12 };
  r.table.event = { kind: "bloom", i: 0, n: 12, gain: 4 };
  r.table.log = [{ kind: "bloom", from: 2, to: 0, n: 12, amount: 4 }];
  const view = roomView(r);
  assert.match(view.mine.result, /^点杠花/);
  assert.equal(view.log[0].label, "点杠花 二筒");
  assert.match(decision(r, []).announcement, /点杠花 二筒/);
  r.table.event = { kind: "two", i: 1, n: 9, winners: [1, 2], gain: 6 };
  assert.equal(decision(r, []).announcement, "一炮双响 九万 共+6");
  r.table.event.winners.push(3);
  assert.equal(decision(r, []).announcement, "一炮三响 九万 共+6");
});

test("房间玩法数字与文字选项双向居中，牌桌弹窗跟随旋转，长分数可以换行", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const read = (file) => fs.readFileSync(path.join(__dirname, "../packages/three-card/sichuan", file), "utf8");
  const css = read("index.wxss").replace(/\s+/g, "");
  const sheets = read("sheets.wxml");
  const choices = css.match(/\.sc-gridbutton,\.sc-choicebutton\{([^}]+)\}/)?.[1] || "";
  for (const style of ["display:flex", "align-items:center", "justify-content:center", "padding:0"]) {
    assert.ok(choices.includes(style), style);
  }
  assert.match(sheets, /<\/scroll-view>\s*<view[^>]*class="tray"/);
  assert.match(sheets, /mode === 'table' && rotated \? 'sc-sideways'/);
  assert.match(css, /\.sc-sideways\.sc-sheet\{[^}]*rotate\(90deg\)/);
  assert.match(css, /\.sc-payout\{[^}]*flex-wrap:wrap/);
  assert.match(read("index.wxml"), /sc-long-gain[^>]*>\+{{table.win.gain}} 分/);
});
