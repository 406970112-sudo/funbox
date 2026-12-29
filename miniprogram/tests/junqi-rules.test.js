const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  create, swap, play, targets, isCamp, isHQ, edges,
} = require("../utils/junqi-rules");
const { choose } = require("../packages/junqi/ai");

function position(red, blue, mode = "open") {
  const board = Array(60).fill(null);
  for (const side of ["red", "blue"]) {
    for (const [i, name] of Object.entries(side === "red" ? red : blue)) {
      board[i] = {
        id: Number(i), name, side, revealed: mode === "open",
        hidden: mode === "flip" || (mode === "dark" && side === "blue"),
      };
    }
  }
  return { board, mode, turn: "red", winner: "", ply: 0, quiet: 0 };
}

test("双方各 25 子，初始阵地、棋种、可见性符合所选模式", () => {
  for (const mode of ["dark", "open", "flip"]) {
    for (let trial = 0; trial < 20; trial++) {
      const s = create(mode);
      assert.equal(s.board.length, 60);
      for (const side of ["red", "blue"]) {
        const counts = {};
        s.board.forEach((p, i) => {
          assert.equal(!p, isCamp(i));
          if (!p || p.side !== side) return;
          counts[p.name] = (counts[p.name] || 0) + 1;
          assert.equal(p.hidden, mode === "flip" || (mode === "dark" && side === "blue"));
          assert.equal(p.revealed, mode === "open");
          if (mode === "flip") return;
          const row = Math.floor((side === "red" ? 59 - i : i) / 5);
          assert.ok(row < 6);
          if (p.name === "军旗") assert.ok(isHQ(i));
          if (p.name === "地雷") assert.ok(row < 2);
          if (p.name === "炸弹") assert.ok(row < 5);
        });
        assert.deepEqual(counts, {
          军旗: 1, 地雷: 3, 炸弹: 2, 司令: 1, 军长: 1, 师长: 2, 旅长: 2, 团长: 2,
          营长: 2, 连长: 3, 排长: 3, 工兵: 3,
        });
      }
    }
  }
});

test("布阵时只可交换我方合法位置，走棋后锁定布阵", () => {
  const s = position({ 56: "军旗", 58: "旅长", 50: "地雷", 43: "炸弹", 30: "工兵" }, { 25: "军长" });
  assert.equal(swap(s, 56, 58).board[58].name, "军旗");
  assert.equal(s.board[56].name, "军旗");
  assert.equal(swap(s, 56, 50), null);
  assert.equal(swap(s, 43, 50), null);
  assert.equal(swap(s, 43, 30), null);
  assert.equal(swap(s, 30, 25), null);
  assert.equal(swap(s, 30, 36), null);
  assert.equal(swap({ ...s, ply: 1 }, 56, 58), null);
  assert.equal(swap({ ...s, mode: "flip" }, 56, 58), null);
});

test("棋盘连线不重复，山界三线铁路及行营八向公路", () => {
  const keys = edges.map(e => [e.a, e.b].sort((a, b) => a - b).join("-"));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 133);
  const bridges = edges.filter(e => e.a < 30 && e.b >= 30);
  assert.deepEqual(bridges.map(e => e.a), [25, 27, 29]);
  assert.ok(bridges.every(e => e.rail));
  assert.deepEqual(targets(position({ 17: "营长" }, {}), 17).sort(), [11, 12, 13, 16, 18, 21, 22, 23]);
  assert.ok(!targets(position({ 26: "团长" }, {}), 26).includes(31));
  assert.ok(!targets(position({ 16: "排长" }, { 17: "工兵" }), 16).includes(17));
});

test("铁路直行、工兵绕行、友方及敌方阻挡、大本营锁定", () => {
  const s = position({ 5: "军长", 56: "工兵", 15: "工兵" }, { 7: "团长" });
  const t = targets(s, 5);
  assert.ok(t.includes(7) && t.includes(10));
  assert.ok(!t.includes(8) && !t.includes(15) && !t.includes(20));
  assert.deepEqual(targets(s, 56), []);
  assert.ok(!targets(position({ 5: "营长" }, {}), 5).includes(54));
  assert.ok(targets(position({ 5: "工兵" }, {}), 5).includes(54));
  assert.ok(!targets(position({ 5: "工兵", 6: "排长" }, { 10: "团长" }), 5).includes(54));
  assert.ok(targets(position({ 5: "连长" }, {}), 5).includes(50));
  assert.ok(!targets(position({ 5: "连长" }, {}), 5).includes(55));
});

test("大小子、同级、炸弹、地雷和工兵的战斗结算保留历史快照", () => {
  for (const [a, b, kind] of [
    ["司令", "军长", "win"], ["团长", "旅长", "lose"], ["排长", "排长", "both"],
    ["炸弹", "地雷", "both"], ["地雷", "工兵", null], ["军旗", "工兵", null],
    ["工兵", "地雷", "win"], ["军长", "地雷", "lose"], ["旅长", "炸弹", "both"],
  ]) {
    const s = position({ 30: a }, { 25: b, 5: "军长" }, "dark");
    const before = JSON.stringify(s);
    const after = play(s, { from: 30, to: 25 });
    assert.equal(JSON.stringify(s), before);
    if (!kind) {
      assert.equal(after, null);
      continue;
    }
    assert.equal(after.last.kind, kind);
    assert.equal(after.turn, "blue");
    assert.equal(after.board[30], null);
    if (kind === "both") assert.equal(after.board[25], null);
    else {
      assert.equal(after.board[25].name, kind === "win" ? a : b);
      assert.ok(after.board[25].revealed && !after.board[25].hidden);
    }
  }
});

test("暗棋普通移动继续隐蔽，司令阵亡只翻开对应军旗", () => {
  const s = position({ 56: "军旗", 30: "司令" }, { 1: "军旗", 25: "司令", 5: "工兵" }, "dark");
  const moved = play(s, { from: 30, to: 31 });
  assert.equal(moved.board[31].revealed, false);
  assert.equal(play(moved, { from: 25, to: 30 }).board[30].hidden, true);
  const after = play(s, { from: 30, to: 25 });
  assert.deepEqual(after.last.flags.sort(), ["blue", "red"]);
  assert.equal(after.board[1].hidden, false);
  assert.equal(after.board[56].revealed, true);
  assert.equal(after.board[5].hidden, true);
  assert.equal(s.board[1].hidden, true);
});

test("翻棋翻任一暗子消耗一手，不能攻击暗子，大本营可走，夺旗无须排尽地雷", () => {
  const s = position({ 56: "军长" }, { 51: "军旗", 49: "地雷" }, "flip");
  assert.deepEqual(targets(s, 56), []);
  const a = play(s, { from: -1, to: 56 });
  assert.equal(a.turn, "blue");
  assert.equal(play(a, { from: -1, to: 56 }), null);
  assert.equal(play({ ...a, turn: "red" }, { from: 56, to: 51 }), null);
  const b = play(a, { from: -1, to: 51 });
  assert.deepEqual(choose(b, 3), { from: 56, to: 51 });
  const won = play(b, { from: 56, to: 51 });
  assert.equal(won.reason, "夺取军旗");
  assert.equal(won.winner, "red");
  assert.equal(choose(won), null);
  assert.equal(play(won, { from: -1, to: 49 }), null);
});

test("无棋可走判负，连续 60 手未接战判和，吃子重置计数", () => {
  const s = position({ 30: "团长" }, { 1: "军旗", 25: "地雷" });
  assert.equal(play(s, { from: 30, to: 31 }).reason, "无棋可走");
  const almost = { ...position({ 30: "团长" }, { 5: "工兵", 25: "排长" }), quiet: 59 };
  assert.equal(play(almost, { from: 30, to: 31 }).winner, "draw");
  assert.equal(play(almost, { from: 30, to: 25 }).quiet, 0);
  assert.equal(play(almost, { from: 5, to: 30 }), null);
  assert.equal(play(almost, { from: -1, to: 25 }), null);
  assert.equal(play(almost, { from: 30, to: 60 }), null);
});

test("AI 及走棋提示不窥探暗子，翻棋不读取牌背对应阵营", () => {
  for (const mode of ["dark", "flip"]) {
    for (const turn of ["red", "blue"]) {
      const s = create(mode);
      s.turn = turn;
      const hiddenField = { get: () => { throw Error("读取未公开信息"); } };
      s.board.forEach(p => {
        if (!p || (mode === "dark" && p.side === turn)) return;
        Object.defineProperty(p, "name", hiddenField);
        if (mode === "flip") Object.defineProperty(p, "side", hiddenField);
      });
      for (const level of [1, 2, 3]) assert.ok(choose(s, level));
    }
  }
});

test("三档人机在每种模式连续走棋均合法", () => {
  for (const mode of ["open", "dark", "flip"]) {
    for (const level of [1, 2, 3]) {
      let s = create(mode);
      while (!s.winner && s.ply < 120) {
        const move = choose(s, level);
        assert.ok(move);
        const next = play(s, move);
        assert.equal(next.ply, s.ply + 1);
        s = next;
      }
    }
  }
});
