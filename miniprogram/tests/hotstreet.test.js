const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { defaults, validate } = require("../utils/template-contract");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const { assetUrl } = require("../utils/online-assets");
const { assetKey } = require("../packages/hotstreet/core/media");
const engine = require("../packages/hotstreet/core/combat");
const story = require("../packages/hotstreet/core/chronicle");
const { layout } = require("../packages/hotstreet/ui/pad");
const sizes = require("../packages/hotstreet/core/cost");
const game = "game.hotstreet";

test("热斗街区仅打包代码，所有角色、招式和舞台可从首次启动清单解析", t => {
  const root = __dirname + "/../packages/hotstreet";
  let bytes = 0;
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const stat = fs.statSync(root + "/" + file);
    if (!stat.isFile()) continue;
    assert.match(file, /\.(js|json|wxml|wxss)$/);
    bytes += stat.size;
  }
  t.diagnostic("热斗街区分包源文件合计 " + (bytes / 1024).toFixed(1) + " KB");
  assert.ok(bytes < 2048 * 1024);
  assert.equal(require("../packages/hotstreet/index.json").pageOrientation, "landscape");
  assert.equal(engine.people.length, 16);
  assert.equal(engine.arenas.length, 6);
  const keys = new Set(["entry", "roster", "flint", "glaze", "surgeIce", "surgeJet", "recover16"]);
  engine.arenas.forEach((name, i) => { keys.add(name); keys.add("post" + i); });
  engine.people.forEach((_, i) => {
    for (const prefix of ["poster", "ink", "finale", "fitCel", "tailor", "vortex", "impactSpiral"]) keys.add(prefix + i);
    keys.add("splice" + (i >> 1));
  });
  assert.deepEqual(new Set(Object.keys(seed).filter(k => k.startsWith("hotstreet/"))), new Set([...keys].map(assetKey)));
  for (const id of keys) {
    const key = assetKey(id);
    const file = fs.readFileSync(source(key));
    assert.equal(createHash("sha1").update(file).digest("hex"), seed[key], key);
    assert.match(assetUrl(key), /^https:\/\/xwhub\.cn\/miniprogram\/hotstreet\/[a-z0-9-]+\.[a-f0-9]{40}\.(png|jpg)$/);
    if (key.endsWith(".png")) {
      assert.equal(file.toString("ascii", 1, 4), "PNG");
      if (sizes[id]) assert.equal(sizes[id], file.readUInt32BE(16) * file.readUInt32BE(20) * 4, key);
    } else assert.equal(file.readUInt16BE(), 0xffd8);
  }
});

test("热斗街区列传按游客和账号分开，切号后不能覆盖另一人的记录", t => {
  const storage = new Map();
  global.wx = { getStorageSync: k => storage.get(k), setStorageSync: (k, v) => storage.set(k, v) };
  t.after(() => { delete global.wx; });
  const guest = story.shelfKey();
  const first = story.fresh(0, 1, {});
  const result = { winner: 0, card: { round: 1, line: [0, 7], hits: [4, 2], lost: [30, 100], mark: true } };
  assert.ok(story.settle(first, result, {}, guest));
  assert.equal(story.fresh(0, 1, story.load(guest)).next, 1);
  storage.set("accessToken", "signed-in");
  storage.set("funboxUser", { id: "one" });
  const user = story.shelfKey();
  assert.notEqual(user, guest);
  assert.deepEqual(story.load(user), {});
  storage.set("funboxUser", { id: "two" });
  const late = story.fresh(0, 1, {});
  story.settle(late, result, {}, user);
  assert.equal(late.notSaved, true);
  assert.deepEqual(story.load(story.shelfKey()), {});
});

function mount(t) {
  const urls = [], redirects = [];
  const images = new Map(Object.keys(sizes).map(k => [assetUrl(assetKey(k)), k]));
  const frame = { width: 860, height: 400, left: 0, top: 0 };
  const ctx = new Proxy({
    globalAlpha: 1, measureText: () => ({ width: 20 }),
    createLinearGradient: () => ctx, createRadialGradient: () => ctx,
    drawImage(image, ...args) {
      assert.ok(image?.width);
      assert.ok(args.every(Number.isFinite));
      state.onDraw?.(image.asset, args);
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const canvas = {
    getContext: () => ctx,
    createImage() {
      return { set src(path) {
        const id = images.get(path);
        assert.ok(id, path);
        this.asset = id;
        this.width = 1024;
        this.height = sizes[id] / (this.width * 4);
        queueMicrotask(() => this.onload());
      } };
    },
    requestAnimationFrame(run) { this.frame = run; return 1; },
    cancelAnimationFrame() { this.frame = null; },
  };
  const state = { offline: false, denied: false, urls, redirects, canvas };
  global.wx = {
    env: { USER_DATA_PATH: "/test" },
    getWindowInfo: () => ({ windowWidth: frame.width, windowHeight: frame.height, pixelRatio: 2 }),
    getMenuButtonBoundingClientRect: () => ({ top: 5 }),
    getStorageSync() {}, setStorageSync() {}, showToast() {},
    switchTab({ url }) { redirects.push(url); },
    request({ url, success }) {
      if (url.endsWith("/miniprogram/features")) {
        const entry = { id: "hotstreet", enabled: !state.denied, maintenance: false, audience: "all", visiblePlacements: ["recent"] };
        return queueMicrotask(() => success({ statusCode: 200, data: { viewerRole: "", features: [entry] } }));
      }
      assert.match(url, /page-entry\/game\.hotstreet\?placement=recent&contract=3/);
      const data = { viewerRole: "", access: "visible", pageKey: game, revision: 2, ...validate(game, defaults[game]),
        features: [{ id: "hotstreet", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["recent"] }] };
      queueMicrotask(() => success(state.denied ? { statusCode: 403, data: { error: "mini_feature_restricted" } }
        : { statusCode: 200, data }));
    },
    downloadFile({ url, success }) {
      urls.push(url);
      success({ statusCode: state.offline ? 503 : 200, tempFilePath: url });
    },
    getFileSystemManager: () => ({
      getFileInfo: ({ filePath, success }) => success({ digest: seed[assetKey(images.get(filePath))] }),
      copyFileSync() { throw Error("cache full"); },
    }),
  };
  let page;
  global.Page = def => { page = { ...def, data: structuredClone(def.data) }; };
  global.getCurrentPages = () => [{}, page];
  const file = require.resolve("../packages/hotstreet/index");
  delete require.cache[file];
  require(file);
  page.setData = (patch, done) => { Object.assign(page.data, patch); done?.(); };
  page.createSelectorQuery = () => ({
    select() { return this; }, fields() { return this; },
    boundingClientRect(callback) { callback(frame); return this; },
    exec(callback) { if (callback) state.loading = callback([{ ...frame, node: canvas }]); },
  });
  page.onLoad({ from: "recent" });
  t.after(() => {
    page.onUnload();
    delete global.Page; delete global.getCurrentPages; delete global.wx;
    delete require.cache[file];
  });
  return { page, state };
}

const tap = dataset => ({ currentTarget: { dataset } });
test("离屏画布静默空白时，16 人待机、移动、防御、出招和收招都能画到主画布", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  // A successful offscreen drawImage call can still leave a transparent bitmap.
  wx.createOffscreenCanvas = ({ width, height }) => ({ width, height, getContext: () => ({ drawImage() {} }) });
  const drawn = new Set();
  state.onDraw = (key, args) => {
    if (key) drawn.add([key, ...args.slice(0, 4)].join());
  };
  function check() {
    for (const pose of engine.forms()) {
      assert.ok(drawn.has([pose.key, ...pose.r].join()), pose.key + "/" + pose.p);
    }
    assert.equal([...drawn].filter(key => key.startsWith("roster,")).length, 2);
  }
  function frames(n) {
    for (let i = 0; i < n; i++) {
      drawn.clear();
      engine.render(1 / 60);
      check();
    }
  }
  const { stick, guard, skill } = layout(0);
  for (let i = 0; i < 16; i++) {
    page.pick(tap({ i }));
    drawn.clear();
    page.fight(tap({ mode: "practice" }));
    await state.loading;
    assert.equal(page.data.phase, "play");
    check();
    engine.touch("start", [{ id: 1, x: stick.x + 60, y: stick.y }]);
    frames(6);
    engine.touch("end", [{ id: 1 }]);
    engine.touch("start", [{ id: 2, ...guard }]);
    frames(15);
    engine.touch("end", [{ id: 2 }]);
    engine.touch("start", [{ id: 3, ...skill }]);
    engine.touch("end", [{ id: 3 }]);
    frames(130);
    assert.equal(engine.current().fighters[0].state, "idle");
    page.lobby();
  }
});

test("系统取消没有触点列表时，同时松开摇杆与长按拳", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  const { stick, punch } = layout(0);
  page.pad({ type: "touchstart", changedTouches: [punch, { x: stick.x + 65, y: stick.y }].map((p, identifier) =>
    ({ identifier, x: p.x * 860 / 1280, y: p.y * 400 / 600 })) });
  const held = engine.current().fighters[0].pad;
  assert.ok(held.punch && held.right);
  page.pad({ type: "touchcancel", changedTouches: [] });
  assert.ok(!held.punch && !held.right);
});

test("偶发慢帧补足实战时间，长时间中断不会快进，移动时不重复绘制整套骨骼", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  const sim = engine.current(), start = sim._elapsed;
  const { stick } = layout(0);
  engine.touch("start", [{ id: 0, x: stick.x + 60, y: stick.y }]);
  for (let n = 0; n < 4; n++) engine.render(1 / 60);
  let poses = 0;
  state.onDraw = key => { if (key?.startsWith("fitCel")) poses++; };
  engine.render(1 / 60);
  assert.ok(poses > 0 && poses <= 14, "移动帧人物贴图次数 " + poses);
  engine.render(1 / 15);
  assert.ok(Math.abs(sim._elapsed - start - .15) < 1e-6);
  const prior = sim._elapsed;
  engine.render(2);
  assert.ok(sim._elapsed - prior <= .1);
});

test("持续慢帧才降低画布分辨率，按键仍按屏幕坐标命中", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  const canvas = state.canvas;
  const original = canvas.width;
  for (let i = 1; i <= 60; i++) canvas.frame(1000 * i / 60);
  canvas.frame(1080);
  assert.equal(canvas.width, original);
  for (let i = 1; i <= 30; i++) canvas.frame(1080 + 1000 * i / 30);
  assert.ok(canvas.width < original && canvas.width >= 1280);
  assert.equal(canvas.width / canvas.height, 1280 / 600);
  const { punch } = layout(0);
  page.pad({ type: "touchstart", changedTouches: [
    { identifier: 11, clientX: punch.x * 860 / 1280, clientY: punch.y * 400 / 600 },
  ] });
  canvas.frame(2113);
  assert.equal(engine.current().fighters[0].attack.m.key, "punch");
});

test("内存告警释放额外特效后仍能移动和出招，不会在下一帧重新下载", async t => {
  const { page, state } = mount(t);
  let warn;
  wx.onMemoryWarning = fn => { warn = fn; };
  wx.offMemoryWarning = fn => { if (fn === warn) warn = null; };
  await page.onShow();
  page.pick(tap({ i: 4 }));
  page.side(tap({ side: 1 }));
  page.pick(tap({ i: 12 }));
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  const before = engine.stats().bytes, downloads = state.urls.length;
  // The two character-specific surge effects take one additional atlas each.
  assert.ok(engine.stats().peak < 122 * 1024 * 1024 + sizes.surgeIce + sizes.surgeJet);
  for (const key of ["surgeIce", "surgeJet"]) assert.ok(state.urls.includes(assetUrl(assetKey(key))));
  assert.equal(typeof warn, "function");
  warn({ level: 10 });
  const { stick, skill } = layout(0);
  engine.touch("start", [{ id: 0, x: stick.x + 60, y: stick.y }]);
  for (let i = 0; i < 7; i++) engine.render(1 / 60);
  engine.touch("end", [{ id: 0 }]);
  engine.touch("start", [{ id: 1, ...skill }]);
  const seen = new Set();
  state.onDraw = key => seen.add(key);
  for (let i = 0; i < 85; i++) engine.render(1 / 60);
  assert.ok(seen.has("fitCel1") && seen.has("fitCel3") && seen.has("tailor4"));
  assert.ok(engine.current()._elapsed > .8);
  assert.equal(state.urls.length, downloads);
  assert.ok(engine.stats().bytes < before && engine.stats().bytes < 122 * 1024 * 1024);
  page.lobby();
  assert.equal(warn, null);
});

test("滑键确认在当前帧生效，无需再等下一帧", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  let time = 1000;
  t.mock.method(Date, "now", () => time);
  const { guard, skill } = layout(0);
  engine.touch("start", [{ id: 1, ...guard }]);
  engine.touch("move", [{ id: 1, ...skill }]);
  time += 110;
  engine.render(1 / 60);
  assert.equal(engine.current().fighters[0].attack?.m.key, "skill");
});

test("实战在确认命中时才触发短震，连击节流，关闭震动或观看演示时不震", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  const pulses = [];
  let time = 1500;
  t.mock.method(Date, "now", () => time);
  wx.vibrateShort = ({ type }) => pulses.push(type);
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  const { punch, super: finish } = layout(0);
  const hit = (button, gap) => {
    const [p, q] = engine.current().fighters;
    p.x = 640 - gap / 2;
    q.x = 640 + gap / 2;
    engine.touch("start", [{ id: 0, ...button }]);
    engine.touch("end", [{ id: 0 }]);
    for (let n = 0; n < 90; n++) engine.render(1 / 60);
  };
  hit(punch, 700);
  assert.deepEqual(pulses, []);
  hit(punch, 150);
  assert.deepEqual(pulses, ["light"]);
  engine.action("refill");
  hit(layout(0).skill, 160);
  assert.ok(engine.current().fighters[0].damage > 12, "连续命中多段");
  assert.deepEqual(pulses, ["light", "light"]);
  time += 2000;
  page.toggle(tap({ opt: "shake" }));
  engine.action("refill");
  hit(finish, 160);
  assert.equal(pulses.length, 2);
  page.toggle(tap({ opt: "shake" }));
  page.lobby();
  wx.getStorageSync = key => key === "funboxInteractionPreferencesV1" ? { haptics: false } : undefined;
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  hit(punch, 150);
  assert.equal(pulses.length, 2, "尊重全局操作震动设置");
  page.lobby();
  wx.getStorageSync = () => undefined;
  page.moves(tap({ side: 0 }));
  page.watch(tap({ preview: 2 }));
  await state.loading;
  for (let n = 0; n < 180; n++) engine.render(1 / 60);
  assert.ok(engine.showing().hits > 1);
  assert.equal(pulses.length, 2);
});

test("横屏实战首开失败后重试，暂停恢复和收回入口都保留本轮，退出释放画布", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  assert.equal(page.data.tplReady, true);
  assert.equal(page.onShareAppMessage().path, "/packages/hotstreet/index?from=recent");
  assert.equal(state.urls.length, 0);
  page.pick(tap({ i: 12 }));
  page.stage(tap({ step: 1 }));
  state.offline = true;
  page.fight(tap({ mode: "practice" }));
  await state.loading;
  assert.ok(page.data.failure);
  assert.equal(page.data.hotstreetActive, false);
  state.offline = false;
  page.retry();
  await state.loading;
  assert.equal(page.data.failure, "");
  assert.equal(page.data.phase, "play");
  assert.equal(page.data.progress, 100);
  assert.ok(state.urls.includes(assetUrl(assetKey("surgeJet"))));
  assert.ok(!state.urls.includes(assetUrl(assetKey("tailor3"))));
  const punch = layout(0).punch;
  page.pad({ type: "touchstart", changedTouches: [{ identifier: 3, x: punch.x * 860 / 1280, y: punch.y * 400 / 600 }] });
  for (let n = 1; n <= 30; n++) state.canvas.frame(n * 1000 / 60);
  page.onHide();
  assert.equal(page.data.sheet, "pause");
  assert.equal(state.canvas.frame, null);
  await page.onShow();
  assert.equal(page.canStartGame(), true);
  page.close();
  assert.equal(typeof state.canvas.frame, "function");
  state.denied = true;
  await page._tplRuntime.refresh();
  assert.equal(page.data.tplReady, true);
  const before = state.urls.length;
  page.fight(tap({ mode: "cpu" }));
  assert.equal(state.urls.length, before);
  assert.equal(page.data.mode, "practice");
  page.lobby();
  assert.equal(page.data.tplReady, false);
  assert.equal(state.canvas.frame, null);
  assert.equal(engine.current(), null);
  assert.deepEqual(state.redirects, ["/pages/index/index"]);
});

test("取消载入后忽略迟到的帧表，重新进入可组队和查看列传", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  page.fight(tap({ mode: "cpu" }));
  assert.equal(page.data.phase, "load");
  page.lobby();
  await state.loading;
  assert.equal(page.data.phase, "lobby");
  assert.equal(page.data.hotstreetActive, false);
  assert.equal(state.canvas.frame, undefined);
  assert.equal(engine.current(), null);
  page.toggleTeam({});
  page.seat(tap({ side: 0, seat: 1 }));
  page.pick(tap({ i: page.data.teams[1][1] }));
  assert.equal(new Set(page.data.teams.flat()).size, 6);
  page.toggleTeam({});
  page.openArc(tap({ side: 0 }));
  assert.equal(page.data.sheet, "novel");
  page.arcMeet();
  page.fight(tap({ mode: "cpu" }));
  await state.loading;
  assert.equal(engine.current().fighters[1].id, page.data.tale.target);
  page.arcExit();
  assert.equal(page.data.screen, "cover");
  assert.equal(engine.current(), null);
});

test("16 位选手的六组招式在战斗中逐帧取图，动作坐标有效且命中停顿不漂移", async t => {
  const { page, state } = mount(t);
  await page.onShow();
  let frames = 0, stops = 0;
  for (let i = 0; i < engine.people.length; i++) {
    page.pick(tap({ i }));
    page.moves(tap({ side: 0 }));
    page.watch(tap({ preview: 0 }));
    await state.loading;
    assert.equal(page.data.failure, "", engine.people[i]);
    assert.equal(engine.current().fighters[0].id, i);
    for (let slot = 0; slot < 6; slot++) {
      engine.action("show" + slot);
      let prior;
      for (let n = 0; n < 580 && !engine.showing().ended; n++) {
        state.canvas.frame(++frames * 1000 / 60);
        const sim = engine.current();
        const poses = engine.forms().map(p => {
          assert.ok([p.x, p.y, p.w, p.h].every(Number.isFinite));
          assert.ok(sizes[p.key], p.key);
          return [p.key, p.p, p.x, p.y, p.dir, p.act?.angle, p.act?.motion.hair, p.act?.motion.silk];
        });
        if (prior && sim.stop > 0 && prior.time === sim._elapsed && prior.t === sim.fighters[0].t) {
          assert.deepEqual(poses, prior.poses, engine.people[i] + "/" + slot);
          stops++;
        }
        prior = { time: sim._elapsed, t: sim.fighters[0].t, poses };
      }
      assert.ok(engine.showing().ended, engine.people[i] + "/" + slot);
    }
    page.lobby();
  }
  assert.ok(stops > 0);
  t.diagnostic(frames + " 帧，含 " + stops + " 帧命中停顿");
});

test("好友对战的 16 位角色在不同渲染帧率、按键预测和断线补帧下保持同步", () => {
  const netplay = require("../packages/hotstreet/core/netplay");
  const { Duel } = engine;
  const snapshot = duel => duel.fighters.map(f => [f.id, f.x, f.y, f.face, f.hp, f.power, f.state, f.move, f.combo]);
  for (let hero = 0; hero < 16; hero++) {
    const serial = hero + 1;
    const views = [0, 1].map(() => new Duel({ mode: "local", hero, rival: (hero + 5) % 16 }));
    let ops = [null, null];
    const ack = [0, 0];
    const peers = views.map((view, side) => netplay.create(Duel, view, {
      side, serial, emit() {},
      send(packet) {
        assert.equal(packet.type, "input");
        assert.ok(packet.seq > ack[side]);
        ack[side] = packet.seq;
        ops[side] = packet.ops;
      },
    }));
    for (const p of peers) {
      assert.equal(p.press("punch"), false);
      p.tick({ serial, frame: 0 });
    }
    const missed = [];
    for (let frame = 1; frame <= 100; frame++) {
      if (frame === 46) {
        for (const p of peers) p.pause();
        for (const packet of missed) peers[1].tick(packet, true);
        assert.deepEqual(snapshot(peers[1].confirmed), snapshot(peers[0].confirmed));
        for (const p of peers) p.resume();
      }
      for (const p of peers) {
        if (p.side === 1 && frame >= 40 && frame < 46) continue;
        if (frame === 1) p.hold(p.side ? { left: true } : { right: true });
        if (frame === 16) p.hold({});
        if (frame === 17 + p.side * 2 || frame === 66) p.press("skill");
        if (frame % 13 === p.side) p.press(frame % 2 ? "kick" : "punch");
        for (let i = 0; i < (p.side ? 3 : 1); i++) p.advance(p.side ? 1 / 90 : 1 / 30);
      }
      if (frame === 46) ops = [[0], [0]];
      const packet = { serial, frame, ack: ack.slice(), ops };
      ops = [null, null];
      peers[0].tick(packet);
      if (frame >= 40 && frame < 46) missed.push(packet);
      else {
        peers[1].tick(packet);
        peers[1].tick(packet);
        assert.deepEqual(snapshot(peers[0].confirmed), snapshot(peers[1].confirmed), hero + "/" + frame);
      }
    }
    assert.ok(peers[0].confirmed.fighters.some(f => f.hp < 100), "实际命中 " + hero);
  }
});

test("重连可以跳过倒数，不能漏掉实战帧，未确认的画面最多预演十步", () => {
  const netplay = require("../packages/hotstreet/core/netplay");
  const view = new engine.Duel({ mode: "local" });
  const p = netplay.create(engine.Duel, view, { side: 0, serial: 1, emit() {}, send() {} });
  p.tick({ serial: 1, frame: -4 });
  p.pause();
  p.tick({ serial: 1, frame: 1, ops: [null, null], ack: [0, 0] }, true);
  p.resume();
  p.advance(2);
  assert.ok(Math.abs(view._elapsed - p.confirmed._elapsed - 10 / 120) < 1e-8);
  assert.throws(() => p.tick({ serial: 1, frame: 3 }), /对战帧中断/);
});
