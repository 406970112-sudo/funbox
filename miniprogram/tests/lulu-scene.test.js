const test = require("node:test");
const assert = require("node:assert/strict");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");
const { LULU_THEMES } = require("../utils/lulu-themes");
const { motion, newActor, perform } = require("../components/fb-lulu-scene/motion");
const { createActors } = require("../components/fb-lulu-scene/actors");
const { render } = require("../components/fb-lulu-scene/stage");
const image = { width: 1774, height: 887 };

function scene(theme = LULU_THEMES[0], panel = 0) {
  return { skin: theme.scene, solo: theme.solo, panel, lulu: newActor(), lumei: newActor() };
}

test("不点按也分别眨眼、晃头、挥手、换表情，双人轮流，单人连续", () => {
  const pair = scene();
  assert.ok(motion(pair, false, 500).blink > .99);
  assert.ok(motion(pair, true, 1230).blink > .99);
  assert.notEqual(motion(pair, false, 0).tilt, motion(pair, false, 800).tilt);
  assert.ok(motion(pair, false, 1700).wave > .99);
  for (const theme of LULU_THEMES) {
    for (const panel of [0, 1, 2]) {
      const state = scene(theme, panel);
      const keys = new Set();
      for (let ms = 0; ms <= 30000; ms += 100) {
        const boy = motion(state, false, ms);
        const girl = motion(state, true, ms);
        if (state.skin !== "sweet") keys.add(boy.key);
        if (state.skin !== "surf") keys.add(girl.key);
        if (!state.solo) assert.ok(boy.key === 0 || girl.key === 5);
      }
      assert.deepEqual([...keys].sort(), state.skin === "surf" ? [0, 1, 2, 3] :
        state.skin === "sweet" ? [4, 5, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7]);
    }
  }
});

test("轻量模式保留眨眼与点按动作，两人可同时响应且不互相重置", () => {
  const state = { ...scene(), light: true };
  assert.ok(motion(state, false, 725).blink > .99);
  for (let t = 0; t < 30000; t += 300) {
    assert.equal(motion(state, false, t).key, 0);
    assert.equal(motion(state, true, t).key, 5);
  }
  for (let i = 0; i < 5; i++) {
    const t = 1800 * i;
    perform(state.lulu, "lulu", t);
    assert.equal(motion(state, true, t + 250).key, 5);
    perform(state.lumei, "lumei", t + 280);
    assert.equal(motion(state, false, t + 800).key, [1, 0, 2, 3][i % 4]);
    assert.equal(motion(state, true, t + 800).key, [4, 6, 5, 7][i % 4]);
  }
});

test("五场景绘制等比无越界，缺少离屏画布或无法跨画布绘制时可直接渲染", t => {
  const { createCanvas, surfaces } = canvasFactory();
  t.after(() => { delete global.wx; });
  for (const route of ["atlas", "unsupported", "no-cross-canvas", "silent-copy-failure"]) {
    const canvas = createCanvas(422, 197);
    const ctx = canvas.getContext("2d");
    const scales = [];
    const drawImage = ctx.drawImage;
    ctx.scale = (...args) => scales.push(args);
    ctx.drawImage = function(img, ...args) {
      if (img !== image && route === "no-cross-canvas") throw Error("unsupported");
      drawImage.call(this, img, ...args);
    };
    global.wx = route === "unsupported" ? {} : {
      createOffscreenCanvas: ({ width, height }) => createCanvas(width, height),
    };
    if (route === "silent-copy-failure") {
      ctx.getImageData = () => ({ data: [0, 0, 0, 0] });
    }
    const actors = createActors(image, ctx);
    if (route === "silent-copy-failure") {
      ctx.drawImage = function(img, ...args) {
        assert.equal(img, image);
        drawImage.call(this, img, ...args);
      };
    }
    for (const theme of LULU_THEMES) {
      for (const panel of [0, 1, 2]) {
        const state = { ...scene(theme, panel), actors };
        for (let ms = 0; ms <= 30000; ms += 350) {
          scales.length = 0;
          render(canvas, ctx, state, ms);
          assert.equal(scales[0][0], scales[0][1]);
        }
      }
    }
    assert.ok(ctx.frames > 0);
  }
  assert.equal(surfaces.length, 7);
  assert.ok(surfaces.every(c => c.depth === 0));
});

test("只解码已校验图集，断网恢复、切换主题、隐藏、关闭与卸载时不残留帧或过期回调", async t => {
  const { createCanvas } = canvasFactory();
  const canvas = createCanvas();
  const frames = new Set();
  const decodes = [];
  canvas.requestAnimationFrame = fn => { frames.add(fn); return fn; };
  canvas.cancelAnimationFrame = fn => frames.delete(fn);
  canvas.createImage = () => {
    const img = { ...image };
    decodes.push(img);
    return img;
  };
  const assets = require.resolve("../utils/online-assets");
  const path = require.resolve("../components/fb-lulu-scene");
  const previous = require.cache[assets];
  let definition, refresh, online = false;
  t.after(() => {
    delete global.wx;
    delete global.Component;
    delete require.cache[path];
    if (previous) require.cache[assets] = previous;
    else delete require.cache[assets];
  });
  global.Component = c => { definition = c; };
  global.wx = { nextTick: cb => cb() };
  require.cache[assets] = { exports: {
    assetUrl: key => key,
    loadAsset: async key => online && key === "lulu/expressions.png" ? "wxfile://verified" : "",
    subscribeAssets: cb => { refresh = cb; return () => { refresh = null; }; },
  } };
  require(path);
  const c = {
    ...definition.methods,
    data: { painted: false, active: true, motion: "full", panel: "home", theme: LULU_THEMES[0] },
    setData(next) { Object.assign(this.data, next); },
    createSelectorQuery() { return this; },
    select() { return this; },
    fields() { return this; },
    exec(cb) { cb([{ node: canvas, width: 156, height: 114 }]); },
  };
  definition.lifetimes.ready.call(c);
  await Promise.resolve();
  assert.equal(c.data.painted, false);
  assert.equal(decodes.length, 0);
  online = true;
  refresh();
  await Promise.resolve();
  assert.equal(decodes[0].src, "wxfile://verified");
  c.data.theme = LULU_THEMES[1];
  c.sync();
  await Promise.resolve();
  decodes[0].onload();
  assert.equal(frames.size, 0);
  decodes[1].onload();
  assert.equal(frames.size, 1);
  assert.equal(c.data.painted, true);
  c.perform({ currentTarget: { dataset: { actor: "lulu" } } });
  assert.equal(c.run.lulu.next, 1);
  assert.equal(c.run.lumei.next, 0);
  const stale = [...frames][0];
  definition.pageLifetimes.hide.call(c);
  stale();
  refresh();
  assert.equal(frames.size, 0);
  definition.pageLifetimes.show.call(c);
  await Promise.resolve();
  decodes[2].onload();
  assert.equal(frames.size, 1);
  c.data.motion = "off";
  c.sync();
  assert.equal(c.data.painted, false);
  assert.equal(frames.size, 0);
  c.data.motion = "light";
  c.data.active = false;
  c.sync();
  await Promise.resolve();
  assert.equal(decodes.length, 3);
  c.data.active = true;
  c.sync();
  await Promise.resolve();
  decodes[3].width--;
  decodes[3].onload();
  assert.equal(c.data.painted, false);
  refresh();
  await Promise.resolve();
  definition.lifetimes.detached.call(c);
  decodes[4].onload();
  assert.equal(refresh, null);
  assert.equal(frames.size, 0);
});
