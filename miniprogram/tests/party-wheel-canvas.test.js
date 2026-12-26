const test = require("node:test");
const assert = require("node:assert/strict");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");
const { WHEEL_COLORS, spinWheelTarget } = require("../packages/discover/utils/party-logic");
const { paintWheel } = require("../packages/discover/party/wheel-canvas");

function fixture() {
  const { createCanvas, surfaces } = canvasFactory();
  const canvas = createCanvas(700, 700);
  const ctx = canvas.getContext("2d");
  const texts = [], colors = [];
  ctx.measureText = text => ({ width: Array.from(text).length * 100 });
  ctx.fillText = (text, x, y) => texts.push({ text, x, y, color: ctx.fillStyle });
  ctx.fill = () => colors.push(ctx.fillStyle);
  ctx.rotate = () => assert.fail("wheel labels must stay upright");
  return { createCanvas, surfaces, canvas, ctx, texts, colors };
}

test("the first item starts at twelve o'clock and every selected sector lands under the pointer", () => {
  const { canvas, texts, colors } = fixture();
  for (let count = 2; count <= 12; count += 1) {
    const items = Array.from({ length: count }, (_, i) => String(i + 1));
    texts.length = 0;
    paintWheel(canvas, items);
    assert.ok(Math.abs(texts[0].x) < 1e-6 && texts[0].y < 0);
    let angle = 0;
    for (let hit = 0; hit < count; hit += 1) {
      texts.length = colors.length = 0;
      const spin = spinWheelTarget(items, angle, () => (hit + 0.5) / count);
      angle = spin.nextAngle;
      assert.equal(paintWheel(canvas, items, angle, spin.hitIndex), true);
      assert.deepEqual(texts.map(t => t.text), items);
      assert.deepEqual(colors.filter(color => WHEEL_COLORS.includes(color)), WHEEL_COLORS.slice(0, count));
      assert.ok(Math.abs(texts[hit].x) < 1e-6 && texts[hit].y < 0);
      assert.deepEqual(texts.filter(t => t.color === "#133997").map(t => t.text), [spin.hitLabel]);
      assert.equal(canvas.depth, 0);
    }
  }
});

test("labels wrap without truncation, stay cached while spinning and refresh after edits", t => {
  const { canvas, ctx, texts, surfaces, createCanvas } = fixture();
  global.wx = { createOffscreenCanvas: opts => createCanvas(opts.width, opts.height) };
  t.after(() => { delete global.wx; });
  const measure = t.mock.method(ctx, "measureText");
  const items = ["玩家 1 买单", "一二三四五六七八九十", "烧烤"];
  paintWheel(canvas, items);
  assert.deepEqual(texts.slice(0, 2).map(t => t.text), ["玩家 1", "买单"]);
  assert.equal(texts.slice(2, -1).map(t => t.text).join(""), items[1]);
  assert.ok(texts.length >= 5);
  const measured = measure.mock.callCount();
  assert.ok(measured > 0);
  paintWheel(canvas, items.slice(), 47);
  assert.equal(measure.mock.callCount(), measured);
  items[2] = "火锅";
  paintWheel(canvas, items);
  assert.equal(texts.at(-1).text, "火锅");
  assert.equal(ctx.frames, 3);
  assert.equal(surfaces.length, 2);
  canvas.width = canvas.height = 800;
  paintWheel(canvas, items);
  assert.equal(surfaces.at(-1).width, 800);
});

test("a missing canvas or a device without offscreen rendering does not break playback", t => {
  const { canvas, ctx, texts, createCanvas } = fixture();
  const items = ["拉面", "烧烤"];
  assert.equal(paintWheel(null, items), false);
  assert.equal(paintWheel(canvas, []), false);
  let attempts = 0;
  global.wx = { createOffscreenCanvas: () => createCanvas(700, 700) };
  t.after(() => { delete global.wx; });
  ctx.drawImage = () => { attempts += 1; throw Error("unsupported canvas source"); };
  delete ctx.strokeText;
  delete ctx.createRadialGradient;
  delete ctx.createLinearGradient;
  delete ctx.setTransform;
  paintWheel(canvas, items);
  paintWheel(canvas, items, 100);
  assert.equal(attempts, 1);
  assert.deepEqual(texts.map(t => t.text), [...items, ...items]);
  assert.equal(canvas.depth, 0);
});
