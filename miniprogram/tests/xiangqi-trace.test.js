const test = require("node:test");
const assert = require("node:assert/strict");
const { trace, tracePatch } = require("../packages/xiangqi/table/trace");

// Resolve the same percentage dimensions used by .xq-grid. These assertions
// compare the ends of the rendered line with the actual board intersections.
function checkEnds(from, to, flip, width, numbered) {
  const style = trace(from, to, flip, width);
  const parsed = Object.fromEntries(style.split(";").map(s => s.split(":")));
  const w = width * .86 * (numbered ? .96 : 1);
  const h = Math.round(width * 1.065) * .876 * (numbered ? .94 : 1);
  const left = parseFloat(parsed.left) * w / 100;
  const top = parseFloat(parsed.top) * h / 100;
  const length = parseFloat(parsed.width) * w / 100;
  const angle = parseFloat(parsed["--xq-angle"]) * Math.PI / 180;
  const check = (id, x, y) => {
    const index = flip ? 89 - id : id;
    assert.ok(Math.abs(x - index % 9 * w / 8) < .001, style);
    assert.ok(Math.abs(y - Math.floor(index / 9) * h / 9) < .001, style);
  };
  check(from, left, top);
  check(to, left + length * Math.cos(angle), top + length * Math.sin(angle) * (numbered ? 94 / 96 : 1));
}

test("xiangqi traces join intersections for both orientations, varying sizes and coordinate insets", () => {
  for (const width of [160, 287, 359, 377, 560]) {
    for (const flip of [true, false]) {
      for (const numbered of [true, false]) {
        // File, rank, horse, elephant and guard moves, including the outside edge.
        for (const [from, to] of [[0,81], [89,8], [70,67], [19,26], [1,20], [82,65], [83,63], [85,76]]) {
          checkEnds(from, to, flip, width, numbered);
        }
      }
    }
  }
});

test("replay and undo use the displayed move, including a capture on square zero", () => {
  const game = { moves:[7067, 120, 8100], me:0, black:1 };
  assert.deepEqual(tracePatch(game, 0, 360), { lastTrace:"" });
  assert.equal(tracePatch(game, 3, 360).lastTrace, trace(81, 0, false, 360));
  assert.equal(tracePatch(game, 1, 360).lastTrace, trace(70, 67, false, 360));
  game.moves.pop();
  game.me = 1;
  assert.equal(tracePatch(game, 2, 360).lastTrace, trace(1, 20, true, 360));
  assert.equal(tracePatch(game, 3, 360).lastTrace, "");
});

test("invalid and cleared points never draw a zero-length or off-board trace", () => {
  for (const id of [-1, 90, 999, null, undefined, 2.5, "3", 44]) {
    assert.equal(trace(id, 44, false, 360), "");
    assert.equal(trace(44, id, true, 360), "");
  }
});
