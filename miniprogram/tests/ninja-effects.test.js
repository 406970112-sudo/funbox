const test = require("node:test");
const assert = require("node:assert/strict");
const drawing = require("../components/fb-ninja-effects/draw");

function mount(t, props = {}) {
  const file = require.resolve("../components/fb-ninja-effects");
  const pending = [], frames = new Map(), paints = [], observers = [], selectors = [];
  let definition, now = 1000, id = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(drawing, "drawEffects", ({ key, light, seed, W, H, zones }, time) => {
    paints.push({ key, light, seed, W, H, zones, time });
  });
  global.wx = { nextTick: cb => pending.push(cb), getWindowInfo: () => ({ pixelRatio: 3 }) };
  global.Component = def => { definition = def; };
  t.after(() => { delete require.cache[file]; delete global.wx; delete global.Component; });
  require(file);

  const ctx = { scale: t.mock.fn(), clearRect: t.mock.fn() };
  const canvas = {
    getContext: () => ctx,
    requestAnimationFrame(cb) { frames.set(++id, cb); return id; },
    cancelAnimationFrame: key => frames.delete(key),
  };
  const box = { node: canvas, left: 10, top: 20, width: 250, height: 400 };
  const rects = [{ left: 20, top: 40, width: 30, height: 10 }, { width: 0, height: 1 }];
  const query = value => ({
    select() { return this; }, fields() { return this; },
    selectAll(selector) { selectors.push(selector); return this; }, boundingClientRect() { return this; },
    exec(cb) { pending.push(() => cb([value])); },
  });
  const instance = {
    ...definition.methods, ...definition.lifetimes, ...definition.pageLifetimes,
    data: { kind: "minato", mode: "sky", motion: "full", panel: "discover", ...props },
    createSelectorQuery: () => query(box),
    selectOwnerComponent: () => ({ createSelectorQuery: () => query(rects) }),
    createIntersectionObserver() {
      const observer = {
        relativeToViewport() { return this; },
        observe(selector, cb) { this.change = ratio => cb({ intersectionRatio: ratio }); },
        disconnect: t.mock.fn(),
      };
      observers.push(observer);
      return observer;
    },
  };
  function update(data) {
    Object.assign(instance.data, data);
    definition.observers["kind, motion, mode, panel, layout"].call(instance);
  }
  function flush() { while (pending.length) pending.shift()(); }
  function advance(ms) {
    now += ms;
    const batch = [...frames.values()];
    frames.clear();
    batch.forEach(cb => cb(now));
  }
  instance.ready();
  return { instance, pending, frames, observers, paints, selectors, box, canvas, ctx, update, flush, advance };
}

test("画布按所在面板重新测量文字、入口和按钮，翻页后不沿用旧避让区", t => {
  const { flush, update, selectors, frames } = mount(t, { panel: "home" });
  for (const [mode, panel, expected] of [
    ["sky", "home", [".account-pill", ".mahjong-card", ".home-action", ".home-art"]],
    ["sky", "discover", [".search-line", ".category-seg", ".holiday-entry", ".discover-title"]],
    ["sky", "profile", [".account-card", ".service-row-title", ".service-value"]],
    ["sky", "", [".showcase", ".series-scroll", ".gallery", ".dock"]],
    ["hero", "discover", [".calendar-count", ".calendar-range"]],
    ["profile", "profile", [".guest-cta", ".identity-edit-chip"]],
    ["picker", "", [".theme-name", ".look"]],
  ]) {
    update({ mode, panel });
    flush();
    const reserved = selectors.at(-1).split(",");
    for (const item of expected) assert.ok(reserved.includes(item), item);
    assert.equal(frames.size, 1);
  }
});

test("页面画布按 DPR 限幅，换算避让区域，完整及轻量按各自间隔刷新", t => {
  const { flush, advance, update, paints, frames, canvas, ctx, observers } = mount(t);
  flush();
  assert.deepEqual([canvas.width, canvas.height], [500, 800]);
  assert.deepEqual(ctx.scale.mock.calls[0].arguments, [500 / 375, 800 / 600]);
  assert.deepEqual(paints, [{ key: "minato", light: false, seed: 64, W: 375, H: 600, zones: [[13, 28, 62, 47]], time: 1000 }]);
  assert.equal(observers.length, 0);
  advance(29); advance(1);
  update({ kind: "obito", motion: "light" }); flush();
  advance(48); advance(1);
  assert.deepEqual(paints.map(p => [p.key, p.light, p.time]),
    [["minato", false, 1000], ["minato", false, 1030], ["obito", true, 1030], ["obito", true, 1079]]);
  assert.equal(frames.size, 1);
  update({ motion: "off" }); flush();
  assert.equal(frames.size, 0);
  assert.deepEqual(ctx.clearRect.mock.calls.at(-1).arguments, [0, 0, 375, 600]);
});

test("卡片离屏暂停，重新可见只恢复一条动画，页面隐藏和卸载使旧回调失效", t => {
  const { flush, instance, frames, observers, paints } = mount(t, { mode: "profile", panel: "profile" });
  flush();
  assert.deepEqual([paints[0].W, paints[0].seed], [343, 117]);
  const old = observers[0], queued = [...frames.values()][0];
  old.change(0);
  assert.equal(frames.size, 0);
  old.change(1); old.change(1);
  assert.equal(frames.size, 1);
  instance.hide(); queued(); old.change(1);
  assert.equal(frames.size, 0);
  assert.equal(old.disconnect.mock.callCount(), 1);
  instance.show(); flush();
  assert.equal(frames.size, 1);
  instance.detached(); observers[1].change(1);
  assert.equal(frames.size, 0);
  assert.equal(observers[1].disconnect.mock.callCount(), 1);
});

test("换肤、卸载时忽略过期的节点和区域查询，缺少画布时保留静态主题", t => {
  const { pending, update, flush, instance, box, canvas, ctx, frames, paints } = mount(t);
  pending.shift()();
  const staleNode = pending.shift();
  update({ kind: "pain" });
  pending.shift()(); pending.shift()();
  const staleRects = pending.shift();
  update({ kind: "hinata" }); flush();
  staleRects(); staleNode(); flush();
  assert.deepEqual(paints.map(p => p.key), ["hinata"]);
  box.node = null;
  instance.resize(); flush();
  assert.equal(frames.size, 0);
  box.node = canvas;
  canvas.getContext = () => null;
  instance.resize(); flush();
  assert.equal(frames.size, 0);
  canvas.getContext = () => ctx;
  update({ kind: "minato" }); instance.detached(); flush();
  assert.equal(paints.length, 1);
  assert.equal(frames.size, 0);
});
