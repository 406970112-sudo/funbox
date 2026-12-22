const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const board = require("../utils/xiangqi-board");
const loadedAIForReplay = !!require.cache[require.resolve("../packages/xiangqi/ai")];
const match = require("../packages/xiangqi/match");

const start = (first = "host") => match.localGame({ first, seconds: 0, level: "hard" }, 0);
function play(game, point) {
  const n = game.moves.length;
  match.localAction(game, "move", n + 1, point);
  assert.equal(game.moves.length, n + 1, "合法着法 " + point);
}

test("主包只载入轻量规则和记谱，搜索留在象棋分包", () => {
  const utils = path.resolve(__dirname, "../utils");
  assert.equal(fs.existsSync(path.join(utils, "xiangqi-engine.js")), false);
  assert.ok(fs.statSync(path.join(utils, "xiangqi-rules.js")).size < 6 * 1024);
  assert.equal(loadedAIForReplay, false);
  assert.equal(require("../utils/xiangqi-rules").chooseXiangqiAiMove, undefined);
  assert.equal(typeof require("../packages/xiangqi/ai").chooseXiangqiAiMove, "function");
});

test("单子走法校验和标记增量在黑方视角保持原始坐标", () => {
  const game = start("guest");
  const pos = board.position(game.moves);
  assert.strictEqual(board.position(game.moves), pos);
  assert.deepEqual(board.legalFrom(pos, 54, 0), [5445]);
  assert.deepEqual(board.legalFrom(pos, 19, 0), []);
  const cells = board.diagram(game, 0).cells;
  assert.deepEqual(board.selection(game, cells, 54), {
    selected: 54, hint: -1, "cells[35].mark": "picked", "cells[44].mark": "target",
  });
  const picked = board.diagram(game, 0, 54).cells;
  assert.deepEqual(board.selection(game, picked), {
    selected: -1, hint: -1, "cells[35].mark": "", "cells[44].mark": "",
  });
});

test("悔棋后等长变着刷新缓存，复盘按视角显示各方吃子、子力差与着法", () => {
  const game = start();
  play(game, 7069);
  play(game, 1982);
  const taken = board.diagram(game, 2);
  assert.deepEqual(taken.eaten, ["", "馬"]);
  assert.deepEqual(taken.material, [-4, 4]);
  assert.deepEqual(board.diagram({ ...game, me: 1 }, 2).eaten, ["馬", ""]);
  assert.deepEqual(board.diagram(game, 1).eaten, ["", ""]);
  assert.deepEqual(board.notations(game.moves), ["炮二平三", "砲二进七"]);
  match.localAction(game, "undo", 3);
  play(game, 5445);
  play(game, 2736);
  assert.deepEqual(board.diagram(game, 2).eaten, ["", ""]);
  assert.equal(board.position(game.moves)[82].color, "red");
  game.moves.splice(0, 2, 7069, 1982);
  assert.equal(board.position(game.moves)[82].color, "black");
});

test("初始局面第三次出现才判和，悔棋回退重复次数且和棋不加分", () => {
  const game = start();
  const cycle = [8263, 118, 6382, 1801];
  for (const point of cycle) play(game, point);
  match.localAction(game, "undo", 5);
  for (const point of [6382, 1801, ...cycle]) {
    assert.equal(game.phase, "playing");
    play(game, point);
  }
  assert.equal(game.reason, "三次重复局面");
  assert.equal(game.winner, -1);
  assert.deepEqual(game.score, [0, 0]);
});

test("连续 120 手无吃子判和，第 120 手吃子则继续", () => {
  // The cannons circle on their starting ranks with periods 6 and 7.
  // The joint position first repeats after 42 full turns, not three times in 60.
  const game = start();
  for (let i = 0; i < 119; i++) {
    const line = i % 2 ? [19, 20, 21, 22, 23, 24, 18] : [64, 65, 66, 67, 68, 63];
    const n = Math.floor(i / 2);
    play(game, line[n % line.length] * 100 + line[(n + 1) % line.length]);
  }
  assert.equal(game.phase, "playing");
  const alternative = structuredClone(game);
  play(game, 2223);
  assert.equal(game.reason, "自然限着和棋");
  assert.equal(game.winner, -1);
  play(alternative, 2588);
  assert.equal(alternative.phase, "playing");
});

test("人机再战按上局实际执子轮换，原局重开保留局号、执子、比分", t => {
  const game = start("guest");
  assert.equal(game.black, 0);
  assert.equal(game.first, "guest");
  match.localAction(game, "resign", 20);
  const next = match.localGame(game, 30, game);
  assert.equal(next.black, 1);
  assert.equal(next.round, 2);
  play(next, 5445);
  const redo = match.localGame(game, 40, next, true);
  assert.equal(redo.black, 1);
  assert.equal(redo.round, 2);
  assert.deepEqual(redo.moves, []);
  assert.deepEqual(redo.score, [0, 1]);
  t.mock.method(Math, "random", () => 0.25);
  const random = start("random");
  assert.equal(match.localGame(random, 50, random).black, random.black);
  Math.random.mock.mockImplementation(() => 0.75);
  assert.equal(match.localGame(random, 60, random, true).black, random.black);
  assert.notEqual(match.localGame(random, 70, random).black, random.black);
});

test("异步走子返回合法编码，分片期间取消不会改动棋盘", async () => {
  const game = start();
  const pos = board.position(game.moves);
  const before = structuredClone(pos);
  let active = true;
  const pending = match.suggestAsync(game, "hard", () => active);
  setTimeout(() => { active = false; }, 0);
  assert.equal(await pending, -1);
  assert.equal(await match.suggestAsync(game, "medium", () => false), -1);
  assert.ok(board.legal(pos, 0).includes(await match.suggestAsync(game, "medium", () => true)));
  assert.deepEqual(pos, before);
  assert.deepEqual(game.moves, []);
});
