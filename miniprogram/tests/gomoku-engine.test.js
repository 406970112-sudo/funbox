const test = require("node:test");
const assert = require("node:assert/strict");
const match = require("../packages/gomoku/match");

const form = { first: "guest", level: "hard", seconds: 30 };

test("人机再战轮换先手并保留累计比分，重开只清空当局", () => {
  const initial = match.localGame(form, 100);
  assert.equal(initial.first, "guest");
  assert.equal(initial.black, 1);
  match.localAction(initial, "resign", 200);
  const next = match.localGame(form, 300, initial);
  assert.equal(next.round, 2);
  assert.equal(next.black, 0);
  assert.equal(match.canPlay(next), true);
  match.localAction(next, "move", 400, 112);
  const restart = match.localGame(form, 500, next, true);
  assert.equal(restart.round, 2);
  assert.equal(restart.black, 0);
  assert.deepEqual(restart.score, [0, 1]);
  assert.deepEqual(restart.elapsed, [0, 0]);
  assert.deepEqual(restart.moves, []);
  match.localAction(restart, "resign", 600);
  assert.deepEqual(next.score, [0, 1]);
  assert.equal(match.localGame(form, 700, restart).black, 1);
});

test("随机先手在再战时重新抽取，重开保持原执子", t => {
  const random = { ...form, first: "random" };
  t.mock.method(Math, "random", () => 0.75);
  const previous = match.localGame(random, 100);
  assert.equal(previous.black, 1);
  const next = match.localGame(random, 200, previous);
  assert.equal(next.black, 1);
  Math.random.mock.mockImplementation(() => 0.25);
  assert.equal(match.localGame(random, 300, next, true).black, 1);
  assert.equal(match.localGame(random, 400, next).black, 0);
});

test("异步提示保持先手中心点与补跳四的同步结果，过期或无空位时返回 -1", async () => {
  const game = match.localGame(form, 100);
  assert.equal(await match.suggestAsync(game, "hard", () => true), 112);
  game.moves = [109, 0, 110, 15, 112, 30, 113];
  assert.equal(match.suggest(game, "hard"), 111);
  assert.equal(await match.suggestAsync(game, "hard", () => true), 111);
  assert.equal(await match.suggestAsync(game, "easy", () => false), -1);
  game.moves = Array.from({ length: 225 }, (_, i) => i);
  assert.equal(await match.suggestAsync(game, "hard", () => true), -1);
});

test("高手搜索期间能响应撤销，不落过期棋子", async () => {
  const game = match.localGame(form, 100);
  game.moves = [112, 97, 113, 111, 82];
  let active = true;
  const pending = match.suggestAsync(game, "hard", () => active);
  setTimeout(() => { active = false; }, 0);
  assert.equal(await pending, -1);
  assert.deepEqual(game.moves, [112, 97, 113, 111, 82]);
});
