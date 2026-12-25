const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { build } = require("./build-model.cjs");
const { build: page, urls } = require("./build.cjs");
const XQ = vm.runInThisContext(build());

function play(line) {
  const moves = [];
  for (const point of line) {
    const from = Math.floor(point / 100), to = point % 100;
    assert.equal(XQ.explain(moves, from, to), "", "合法着法 " + point);
    assert.equal(XQ.move(moves, from, to), true);
  }
  return moves;
}

test("单文件使用当前小程序规则、AI 与带摘要的线上资源", () => {
  const html = page();
  assert.ok(html.includes(build()));
  assert.doesNotMatch(html, /data:(image|audio)|;base64,|<script src=/);
  assert.ok(urls["xiangqi/disks.png"] && urls["gomoku/maple.jpg"]);
  for (const url of Object.values(urls)) assert.match(url, /^https:\/\/xwhub\.cn\/miniprogram\/.+\.[0-9a-f]{40}\.(jpg|png|mp3)$/);
  new vm.Script(html.match(/<script>([\s\S]+)<\/script>/)[1]);
});

test("原版和翻转视角保持相同逻辑坐标与选子标记", () => {
  const start = XQ.frame();
  assert.equal(start.cells.filter(c => c.glyph).length, 32);
  assert.equal(start.turn, "red");
  assert.equal(start.from, -1);
  assert.equal(start.to, -1);
  assert.deepEqual(XQ.targets([], 54), [45]);
  const flipped = XQ.frame([], 0, 54, 45, true);
  assert.equal(flipped.cells[35].mark, "picked");
  assert.equal(flipped.cells[44].mark, "hint");
  assert.equal(flipped.cells[44].id, 45);
  assert.equal(XQ.frame([], 0, 54).cells[45].mark, "target");
});

test("非法走子不改变棋局，检查炮架、马腿和应将", () => {
  const moves = [];
  assert.equal(XQ.move(moves, 70, 25), false);
  assert.deepEqual(moves, []);
  assert.match(XQ.explain(moves, 70, 25), /隔一枚/);
  assert.match(XQ.explain(moves, 54, 55), /未过河/);
  assert.match(XQ.explain(moves, 82, 75), /马腿/);
  const check = play([8871, 1922, 6051, 3140, 5849, 4049]);
  const view = XQ.frame(check);
  assert.equal(view.check, true);
  assert.equal(view.capturedGlyph, "兵");
  assert.equal(view.cells[85].danger, true);
  assert.match(XQ.explain(check, 54, 45), /应将/);
  assert.equal(XQ.move(check, 70, 67), true);
  assert.equal(XQ.frame(check).check, false);
});

test("悔棋后等长变着重新计算记谱、吃子和子力差", () => {
  const moves = play([7069, 1982]);
  assert.deepEqual(XQ.frame(moves).eaten, ["", "馬"]);
  assert.deepEqual(XQ.frame(moves, 2, -1, -1, true).material, [4, -4]);
  assert.deepEqual(XQ.notations(moves), ["炮二平三", "砲二进七"]);
  assert.equal(XQ.undo(moves, "black"), true);
  assert.equal(XQ.undo(moves, "black"), false);
  assert.equal(XQ.move(moves, 27, 36), true);
  assert.deepEqual(XQ.frame(moves).material, [0, 0]);
  assert.deepEqual(XQ.notations(moves), ["炮二平三", "卒一进一"]);
  assert.equal(XQ.undo(moves), true);
  assert.deepEqual(moves, []);
});

test("复盘重炮杀，终局禁走，和棋与未结束可区分", async () => {
  const moves = play([7067, 118, 6731, 726, 6437, 2736, 3740]);
  const result = XQ.frame(moves);
  assert.equal(result.reason, "将死");
  assert.equal(result.winner, "red");
  assert.equal(result.draw, false);
  assert.equal(XQ.frame(moves, 6).reason, "");
  assert.equal(XQ.frame(moves, 3).capturedGlyph, "卒");
  assert.equal(XQ.frame(moves).reason, "将死");
  const cycle = [8263, 118, 6382, 1801];
  const draw = play([...cycle, ...cycle]);
  assert.equal(XQ.frame(draw).draw, true);
  assert.equal(XQ.frame(draw).reason, "三次重复局面");
  assert.equal(XQ.move(draw, 54, 45), false);
  assert.equal(await XQ.suggest(draw), null);
});

test("AI 走子和提示可取消，过期搜索不会落子", async () => {
  const moves = [];
  const stale = XQ.suggest(moves, "hard");
  assert.equal(XQ.move(moves, 54, 45), true);
  assert.equal(await stale, null);
  assert.equal(await XQ.suggest(moves, "easy", () => false), null);
  const { from, to } = await XQ.suggest(moves);
  assert.ok(XQ.targets(moves, from).includes(to));
  assert.deepEqual(moves, [5445]);
});
