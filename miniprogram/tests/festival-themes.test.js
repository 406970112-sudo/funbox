require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const theme = require("../utils/theme");
const { FESTIVALS } = require("../utils/festivals");
const { createPainter } = require("../components/fb-festival/painter");

function setup(t, seed = {}) {
  const storage = { ...seed };
  const requests = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: key => { delete storage[key]; },
    request: req => requests.push(req),
  };
  theme.resetThemeMemoryForTest();
  t.after(() => {
    theme.resetThemeMemoryForTest();
    delete global.wx;
    delete global.Page;
    delete global.Component;
  });
  return { storage, requests };
}

function respond(req, festivalAdminId, defaultTheme = "qixi", revision = 4) {
  req.success({ statusCode: 200, data: { festivalAdminId, theme: { revision, defaultTheme } } });
}

test("ordinary accounts follow published festivals but cannot force any holiday override", async t => {
  const { requests, storage } = setup(t, { [theme.USER_THEME_KEY]: "new-year" });
  const first = theme.refreshServerTheme();
  assert.equal(requests[0].header.Authorization, undefined);
  respond(requests[0], "ignored-without-token");
  await first;
  assert.deepEqual(theme.getThemeChoices(), ["auto", "default", "winter"]);
  assert.equal(theme.getThemeState().festivalId, "qixi");
  theme.setUserThemeChoice("winter");
  for (const id of ["new-year", ...FESTIVALS.map(f => f.id)]) {
    assert.equal(theme.setUserThemeChoice(id), "winter");
    assert.equal(storage[theme.USER_THEME_KEY], "winter");
    assert.equal(theme.resolveTheme(id).userChoice, "auto");
    theme.setServerThemeCache({ defaultTheme: id, revision: 5 });
    assert.equal(theme.getThemeState().effectiveTheme, "winter");
    assert.equal(theme.resolveTheme("auto").effectiveTheme, id);
  }
});

test("admin preference is personal, discarded on revoked grant and not restored by a late response", async t => {
  const { requests, storage } = setup(t, { accessToken: "A" });
  const states = [];
  const stop = theme.watchTheme(state => states.push(state), { refresh: false });
  const first = theme.refreshServerTheme();
  assert.equal(requests[0].header.Authorization, "Bearer A");
  respond(requests[0], "admin-a");
  await first;
  assert.equal(theme.getThemeChoices().length, 21);
  theme.setUserThemeChoice("mid-autumn");
  assert.equal(states.at(-1).festivalId, "mid-autumn");
  assert.equal(theme.getServerTheme().defaultTheme, "qixi");
  assert.deepEqual(storage[theme.SERVER_THEME_KEY], { defaultTheme: "qixi", revision: 4 });
  const stale = theme.refreshServerTheme();
  storage.accessToken = "B";
  assert.equal(theme.getThemeState().userChoice, "auto");
  const next = theme.refreshServerTheme({ minIntervalMs: 30000 });
  respond(requests[2], "admin-b");
  await next;
  assert.equal(theme.getThemeState().userChoice, "auto");
  theme.setUserThemeChoice("dragon-boat");
  respond(requests[1], "admin-a", "winter", 7);
  await stale;
  assert.equal(theme.getThemeState().effectiveTheme, "dragon-boat");
  const revoked = theme.refreshServerTheme();
  respond(requests[3], undefined);
  await revoked;
  assert.equal(states.at(-1).canChooseFestivals, false);
  assert.equal(states.at(-1).effectiveTheme, "qixi");
  stop();
});

test("logout immediately clears a mounted panel and cancels a pending grant", async t => {
  const { requests } = setup(t, { accessToken: "admin" });
  const auth = require("../utils/auth");
  const page = { data: {}, setData(next) { Object.assign(this.data, next); } };
  const binding = theme.bindPageTheme(page, { persistent: true });
  respond(requests[0], "owner");
  await theme.refreshServerTheme();
  theme.setUserThemeChoice("mid-autumn");
  assert.equal(page.data.festivalId, "mid-autumn");
  const pending = theme.refreshServerTheme();
  auth.clearSession();
  assert.equal(page.data.festivalId, "qixi");
  respond(requests[1], "owner");
  await pending;
  assert.equal(theme.getThemeChoices().length, 3);
  assert.equal(page.data.festivalId, "qixi");
  binding.stop();
});

test("expired session retries anonymously, preserving a newer locally published revision", async t => {
  const { requests } = setup(t, { accessToken: "A" });
  const first = theme.refreshServerTheme();
  respond(requests[0], "admin-a");
  await first;
  theme.setUserThemeChoice("christmas");
  const refresh = theme.refreshServerTheme();
  requests[1].success({ statusCode: 401, data: {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests[2].header.Authorization, undefined);
  theme.setServerThemeCache({ defaultTheme: "labour", revision: 6 });
  respond(requests[2], undefined);
  await refresh;
  assert.equal(theme.getThemeState().effectiveTheme, "labour");
  assert.equal(theme.getThemeState().canChooseFestivals, false);
});

test("preferences expand only on a verified grant, and collapse on the same theme revision", async t => {
  const { requests } = setup(t, { accessToken: "A" });
  let def;
  global.Page = value => { def = value; };
  require("../pages/interaction-settings/index");
  const page = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onShow();
  assert.equal(page.data.themeChoices.length, 3);
  respond(requests[0], "admin-a");
  await theme.refreshServerTheme();
  assert.equal(page.data.themeChoices.length, 21);
  page.selectTheme({ currentTarget: { dataset: { id: "dragon-boat" } } });
  assert.equal(page.data.themeState.festivalId, "dragon-boat");
  const revoke = theme.refreshServerTheme();
  respond(requests[1], "");
  await revoke;
  assert.equal(page.data.themeChoices.length, 3);
  assert.equal(page.data.themeState.festivalId, "qixi");
  page.onHide();
});

function canvasContext() {
  const ops = [];
  const gradient = { addColorStop() {} };
  const ctx = {
    ops,
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    globalAlpha: 1,
    save() {}, restore() {},
  };
  return new Proxy(ctx, {
    get(obj, name) {
      if (name in obj) return obj[name];
      return (...args) => {
        for (const arg of args) if (typeof arg === "number") assert.ok(Number.isFinite(arg), name);
        ops.push(name);
      };
    },
  });
}

test("all 17 local art pairs render header, interaction and weather in the three panels", () => {
  assert.equal(new Set(FESTIVALS.map(f => f.id)).size, 17);
  for (const f of FESTIVALS) {
    for (const src of [f.src, f.src.replace(".png", "-card.png")]) {
      assert.ok(fs.existsSync(path.join(__dirname, "..", src)), src);
    }
    const ctx = canvasContext();
    const paint = createPainter(ctx, f, { [f.index]: { width: 160, height: 90 } });
    for (const tab of [0, 1, 2]) {
      for (const kind of ["header", "scene", "weather"]) {
        for (const level of [0, 1, 2]) {
          ctx.ops.length = 0;
          paint(kind, tab, 390, 705, 2.2, level, 0.44, { boxes: [], bounds: [], scroll: 0 });
          if (kind === "scene") assert.ok(ctx.ops.includes("drawImage"), f.title);
          if (kind === "weather") assert.equal(ctx.ops.length > 1, level !== 2, f.title);
        }
      }
    }
  }
});

test("weather stops on page hide and detach, including queued layout work", t => {
  setup(t);
  let component;
  global.Component = value => { component = value; };
  require("../components/fb-festival/index");
  const ctx = canvasContext();
  const pending = new Map();
  let seq = 0;
  t.mock.method(global, "setTimeout", fn => { pending.set(++seq, fn); return seq; });
  t.mock.method(global, "clearTimeout", id => pending.delete(id));
  const query = {
    select() { return this; },
    fields() { return this; },
    exec(fn) { fn([{ width: 390, height: 706, node: { getContext: () => ctx } }]); },
  };
  const view = {
    ...component.methods,
    data: { kind: "weather", motion: "full", tab: 1, theme: "dragon-boat" },
    createSelectorQuery: () => query,
    triggerEvent() {},
  };
  component.lifetimes.ready.call(view);
  assert.equal(pending.size, 2);
  const stale = Array.from(pending.values());
  component.pageLifetimes.hide.call(view);
  assert.equal(pending.size, 0);
  component.pageLifetimes.show.call(view);
  assert.equal(pending.size, 2);
  const draws = ctx.ops.length;
  stale.forEach(fn => fn());
  assert.equal(ctx.ops.length, draws);
  view.data.motion = "off";
  view.restart();
  assert.equal(pending.size, 0);
  view.data.motion = "light";
  view.restart();
  assert.equal(pending.size, 2);
  component.lifetimes.detached.call(view);
  assert.equal(pending.size, 0);
});
