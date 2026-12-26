const test = require("node:test");
const assert = require("node:assert/strict");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");
const { paintDice, paintCup } = require("../packages/discover/party/dice-canvas");

function withPixels(canvas) {
  const ctx = canvas.getContext("2d");
  ctx.createImageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  ctx.putImageData = image => { ctx.image = image; };
  return ctx;
}

test("without offscreen canvas the projected top face matches each roll and only 1 and 4 use red", t => {
  const canvas = canvasFactory().createCanvas(348, 303);
  const ctx = withPixels(canvas);
  const uploads = t.mock.method(ctx, "putImageData");
  // Nine sample locations on the tilted top face, away from the two visible side faces.
  const centers = [[120, 83], [150, 77], [176, 72], [120, 110], [150, 105], [179, 100],
    [125, 140], [151, 132], [182, 129]];
  const faces = ["....r....", "..b...b..", "..b.b.b..", "r.r...r.r", "b.b.b.b.b", "b.bb.bb.b"];
  faces.forEach((expected, index) => {
    assert.equal(paintDice(canvas, [index + 1]), true);
    const image = ctx.image.data;
    const face = centers.map(([x, y]) => {
      const i = (y * canvas.width + x) * 4;
      assert.equal(image[i + 3], 255);
      if (image[i + 1] >= 85) return ".";
      return image[i] > 100 ? "r" : "b";
    });
    assert.equal(face.join(""), expected);
    assert.equal(image[3], 0);
    assert.equal(canvas.depth, 0);
  });
  assert.equal(uploads.mock.callCount(), 6);
});

test("rolling and landing share one small offscreen surface, switching to finer sampling at rest", t => {
  const { createCanvas, surfaces } = canvasFactory();
  const canvas = createCanvas(696, 606);
  global.wx = { createOffscreenCanvas({ type, width, height }) {
    assert.equal(type, "2d");
    const scratch = createCanvas(width, height);
    withPixels(scratch);
    return scratch;
  } };
  t.after(() => { delete global.wx; });
  const values = Object.freeze([1, 2, 3, 4, 5, 6]);
  paintDice(canvas, values, 0.25);
  const ctx = surfaces[1].getContext("2d");
  const motionPixels = ctx.image;
  assert.ok(motionPixels.data.some(x => x));
  paintDice(canvas, values, 0.7);
  assert.equal(ctx.image, motionPixels);
  paintDice(canvas, values);
  assert.ok(ctx.image.width > motionPixels.width);
  assert.ok(ctx.image.width < canvas.width);
  assert.equal(surfaces.length, 2);
  assert.equal(canvas.getContext("2d").frames, 18);
  assert.equal(canvas.depth, 0);
});

test("unsupported offscreen drawing is not retried and the cup clears the previous frame", t => {
  const { createCanvas } = canvasFactory();
  const canvas = createCanvas(348, 303);
  const ctx = withPixels(canvas);
  const clears = t.mock.method(ctx, "clearRect");
  global.wx = { createOffscreenCanvas({ width, height }) {
    const scratch = createCanvas(width, height);
    withPixels(scratch);
    return scratch;
  } };
  t.after(() => { delete global.wx; });
  const attempts = t.mock.method(ctx, "drawImage", () => { throw Error("unsupported"); });
  paintDice(canvas, [3, 6, 1]);
  canvas.width = 232;
  canvas.height = 202;
  paintDice(canvas, [4]);
  assert.equal(ctx.image.width, 232);
  assert.equal(attempts.mock.callCount(), 1);
  const uploads = t.mock.method(ctx, "putImageData");
  assert.equal(paintCup(canvas), true);
  assert.deepEqual(clears.mock.calls.at(-1).arguments, [0, 0, 232, 202]);
  assert.equal(uploads.mock.callCount(), 0);
  assert.equal(canvas.depth, 0);
});

test("older drawing contexts can still show playable faces and a cup without ImageData or gradients", t => {
  const canvas = canvasFactory().createCanvas(348, 303);
  const ctx = canvas.getContext("2d");
  delete ctx.createLinearGradient;
  delete ctx.createRadialGradient;
  delete ctx.setTransform;
  const arcs = t.mock.method(ctx, "arc");
  assert.equal(paintDice(null, [4]), false);
  assert.equal(paintCup(null), false);
  assert.equal(paintDice(canvas, []), false);
  assert.equal(paintDice(canvas, [1, 2, 3, 4, 5, 6]), true);
  assert.equal(arcs.mock.callCount(), 21);
  assert.equal(paintCup(canvas), true);
  assert.ok(arcs.mock.callCount() > 21);
  assert.equal(canvas.depth, 0);
});
