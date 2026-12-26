require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const theme = require("../utils/theme");
const { ROLE_THEMES, SEA_THEMES, NARUTO_THEMES } = require("../utils/role-themes");
const { FESTIVALS } = require("../utils/festivals");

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
  assert.deepEqual(theme.getThemeChoices(), ["auto", "default", "winter", ...theme.NARUTO_CHOICES, ...SEA_THEMES.map(item => item.id), ...theme.LULU_CHOICES, ...theme.JUJUTSU_CHOICES]);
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
  assert.ok(["auto", ...theme.THEMES].every(id => theme.getThemeChoices().includes(id)));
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
  assert.deepEqual(theme.getThemeChoices(), ["auto", "default", "winter", ...theme.NARUTO_CHOICES, ...SEA_THEMES.map(item => item.id), ...theme.LULU_CHOICES, ...theme.JUJUTSU_CHOICES]);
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

test("all series are visible but permanent choices follow the verified grant", async t => {
  const { requests, storage } = setup(t, { accessToken: "A" });
  let def;
  global.Page = value => { def = value; };
  require("../pages/theme-settings/index");
  const page = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } };
  const tap = id => ({ currentTarget: { dataset: { id } } });
  page.onShow();
  assert.deepEqual(page.data.series.map(s => s.id), ["classic", "naruto", "lulu", "sea", "jujutsu", "roles", "traditional", "festive"]);
  page.selectSeries(tap("roles"));
  assert.ok(page.data.cards.every(c => c.locked));
  respond(requests[0], "admin-a");
  await theme.refreshServerTheme();
  assert.ok(page.data.cards.every(c => !c.locked));
  const groupSize = id => page.data.series.find(s => s.id === id).ids.length;
  assert.deepEqual(["classic", "naruto", "lulu", "sea", "jujutsu", "roles", "traditional", "festive"].map(groupSize), [3, 12, 5, 6, 6, 17, 7, 11]);
  const ids = page.data.series.flatMap(s => s.ids);
  assert.deepEqual(ids.sort(), [...theme.getThemeChoices()].sort());
  for (const group of page.data.series) {
    page.selectSeries(tap(group.id));
    assert.deepEqual(page.data.cards.map(item => item.id), group.ids);
    for (const id of group.ids) {
      page.previewTheme(tap(id));
      assert.equal(page.data.preview.id, id);
      assert.equal(page.data.applied, "auto");
    }
  }
  page.selectSeries(tap("traditional"));
  page.previewTheme(tap("dragon-boat"));
  page.applyTheme(tap("mid-autumn"));
  assert.equal(page.data.applied, "auto");
  page.applyTheme(tap("dragon-boat"));
  assert.equal(page.data.applied, "dragon-boat");
  assert.equal(theme.getThemeState().festivalId, "dragon-boat");
  assert.equal(theme.getServerTheme().defaultTheme, "qixi");
  assert.equal(storage[theme.USER_THEME_KEY + ":admin-a"], "dragon-boat");
  page.selectSeries(tap("classic"));
  page.selectSeries(tap("traditional"));
  assert.equal(page.data.preview.id, "dragon-boat");
  page.previewTheme(tap("new-year"));
  const revoke = theme.refreshServerTheme();
  respond(requests.at(-1), "");
  await revoke;
  assert.equal(page.data.series.length, 8);
  assert.equal(page.data.activeSeries, "classic");
  assert.equal(page.data.preview.id, "auto");
  assert.equal(page.data.serverLabel, "七夕节 · 星河鹊梦");
  assert.equal(theme.getThemeState().festivalId, "qixi");
  let url;
  const act = action => page.applyTheme({ currentTarget: { dataset: { id: page.data.preview.id, action } } });
  wx.navigateTo = options => { url = options.url; };
  page.selectSeries(tap("traditional"));
  page.previewTheme(tap("new-year"));
  assert.equal(page.data.preview.locked, true);
  assert.deepEqual(page.data.actions.map(a => a.label), ["10 积分解锁", "免费试用 1 分钟"]);
  act("unlock");
  assert.equal(url, "/packages/points/index?view=detail&id=new-year");
  assert.equal(theme.getThemeState().userChoice, "auto");
  page.selectSeries(tap("roles"));
  assert.deepEqual(page.data.actions.map(a => a.label), ["50 积分解锁", "免费试用 1 分钟"]);
  wx.switchTab = options => { url = options.url; };
  act("trial");
  assert.equal(url, "/pages/index/index");
  assert.equal(theme.getThemeState().roleTheme.key, "tanjiro");
  assert.equal(theme.getUserThemeChoice(), "auto");
  assert.deepEqual(page.data.actions.map(a => a.label), ["结束试用", "50 积分解锁"]);
  assert.equal(page.data.trialSeconds, 60);
  act("end");
  assert.equal(page.data.applied, "auto");
  assert.equal(page.data.trialId, "");
  page.onHide();
});

function mountFestival(t, kind) {
  let definition;
  global.Component = value => { definition = value; };
  const entry = require.resolve("../components/fb-festival/index");
  delete require.cache[entry];
  require(entry);
  t.after(() => { delete global.Component; delete require.cache[entry]; });
  const view = {
    ...definition.methods,
    data: { ...definition.data, kind, motion: "full", tab: 1, theme: "dragon-boat" },
    setData(patch) { Object.assign(this.data, patch); },
  };
  definition.lifetimes.attached.call(view);
  return {
    view,
    change(props) {
      Object.assign(view.data, props);
      definition.observers["theme, kind, tab, motion"].call(view);
    },
    show: () => definition.pageLifetimes.show.call(view),
    hide: () => definition.pageLifetimes.hide.call(view),
    detach: () => definition.lifetimes.detached.call(view),
  };
}

test("all 17 themes identify the festival and share one touch-through viewport layer", t => {
  assert.equal(new Set(FESTIVALS.map(f => f.id)).size, 17);
  const { view, change } = mountFestival(t, "scene");
  const badge = mountFestival(t, "badge");
  for (const f of FESTIVALS) {
    change({ theme: f.id });
    assert.equal(view.data.action, f.action);
    badge.change({ theme: f.id, tab: 0, motion: "off" });
    assert.equal(badge.view.data.title, f.title);
    badge.change({ tab: 1 });
    assert.equal(badge.view.data.title, f.title + " · " + f.name);
    for (const src of [
      f.src, f.src.replace(".png", "-card.png"), view.data.accent,
      "festival-header/" + f.id + ".png", "festival-badge/" + f.id + ".png",
    ]) {
      assert.ok(seed[src] && fs.existsSync(source(src)), src);
    }
  }

  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const tabs = read("templates/tab-page.wxml");
  assert.equal(tabs.match(/<fb-festival\b/g).length, 1);
  assert.ok(tabs.indexOf("<fb-festival") > tabs.lastIndexOf("</scroll-view>"));
  assert.match(tabs, /<fb-festival [^>]*tab="{{activeTab}}"/);
  assert.doesNotMatch(tabs, /onFestivalScroll|measureFestival/);
  for (const panel of ["index", "discover", "profile"]) {
    const markup = read("pages/" + panel + "/panel.wxml");
    assert.match(markup, /kind="badge"/);
    assert.doesNotMatch(markup, /<fb-festival (?![^>]*kind=)/);
  }
  const component = "components/fb-festival/";
  assert.doesNotMatch(read(component + "index.wxml"), /<canvas|catchtouch/);
  for (const style of ["index", "scene"]) {
    assert.doesNotMatch(read(component + style + ".wxss"), /position:\s*fixed/);
  }
});

test("every festival hero loops on mount in full and light modes without a tap", () => {
  const css = fs.readFileSync(path.join(__dirname, "../components/fb-festival/scene.wxss"), "utf8");
  for (const { id } of FESTIVALS) {
    const rule = css.match(new RegExp("\\.theme-" + id + " \\.hero\\s*\\{[^}]*animation:\\s*(sc-[\\w-]+)[^;]*infinite;"));
    assert.ok(rule, id + " has no automatic animation");
    const frames = css.match(new RegExp("@keyframes " + rule[1] + "\\s*\\{([\\s\\S]*?)\\n\\}"));
    assert.ok(frames, id + " has no keyframes");
    const poses = new Set(Array.from(frames[1].matchAll(/transform:\s*([^;]+)/g), m => m[1]));
    assert.ok(poses.size > 1, id + " is stationary");
  }
  assert.match(css, /\.light \.hero\s*\{\s*animation-duration:\s*[1-9]/);
  assert.doesNotMatch(css, /\.light \.hero[^{]*\{[^}]*animation:\s*none/);
  assert.match(css, /\.off \.hero[^{]*\{\s*animation:\s*none/);
  assert.match(css, /\.paused \.hero[^{]*\{\s*animation-play-state:\s*paused/);
});

test("idle art needs no timer, canvas or scroll measurements and resumes without rebuilding", t => {
  t.mock.method(global, "setTimeout", () => assert.fail("idle animation scheduled a timer"));
  for (const kind of ["weather", "header", "scene"]) {
    const { view, change, hide, show, detach } = mountFestival(t, kind);
    const items = view.data.items;
    if (kind === "weather") assert.ok(items.length);
    hide();
    assert.equal(view.data.paused, true);
    show();
    assert.equal(view.data.paused, false);
    assert.equal(view.data.items, items);
    change({ motion: "off" });
    assert.deepEqual(view.data.items, []);
    view.play();
    assert.equal(view.data.playing, false);
    detach();
  }
});

test("tap animation resets on completion, theme change, hide and detach", t => {
  const pending = new Set();
  t.mock.method(global, "setTimeout", fn => { pending.add(fn); return fn; });
  t.mock.method(global, "clearTimeout", fn => pending.delete(fn));
  const { view, change, hide, show, detach } = mountFestival(t, "scene");
  view.play();
  view.play();
  assert.equal(pending.size, 1);
  assert.equal(view.data.playing, true);
  const [finish] = pending;
  pending.delete(finish);
  finish();
  assert.equal(view.data.playing, false);
  view.play();
  change({ theme: "mid-autumn" });
  assert.equal(pending.size, 0);
  view.play();
  hide();
  assert.equal(pending.size, 0);
  assert.equal(view.data.playing, false);
  show();
  view.play();
  detach();
  assert.equal(pending.size, 0);
});

test("role themes stay local to a verified account and clear on logout", async t => {
  const { requests, storage } = setup(t, { accessToken: "A" });
  const { themeCard } = require("../utils/theme-card");
  const page = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
  assert.equal(ROLE_THEMES.length, 17);
  assert.equal(new Set(ROLE_THEMES.map(role => role.id)).size, 17);
  assert.equal(theme.setUserThemeChoice(ROLE_THEMES[0].id), "auto");
  const binding = theme.bindPageTheme(page, { persistent: true });
  respond(requests[0], "owner");
  await theme.refreshServerTheme();
  for (const item of ROLE_THEMES) {
    assert.ok(!theme.THEMES.includes(item.id));
    assert.equal(theme.normalizeTheme(item.id), "default");
    assert.equal(themeCard(item.id).title, item.name);
    assert.equal(theme.setUserThemeChoice(item.id), item.id);
    assert.equal(page.data.roleTheme.id, item.id);
    assert.equal(page.data.festivalId, "");
    assert.equal(page.data.isWinter, false);
    assert.equal(storage[theme.USER_THEME_KEY + ":owner"], item.id);
    for (const src of [item.src, item.icon]) {
      assert.ok(seed[src] && fs.statSync(source(src)).size > 0, src);
    }
  }
  assert.equal(theme.getServerTheme().defaultTheme, "qixi");
  theme.setUserThemeChoice("winter");
  assert.equal(page.data.roleTheme, null);
  theme.setUserThemeChoice(ROLE_THEMES[0].id);
  delete storage.accessToken;
  theme.resetThemeAccess();
  assert.equal(page.data.roleTheme, null);
  assert.equal(page.data.festivalId, "qixi");
  binding.stop();
});

test("dynamic festival templates resolve all first-launch keys across the gallery, tabs and cards", t => {
  const { view, change } = mountFestival(t, "scene");
  const read = file => fs.readFileSync(path.join(__dirname, "..", file + ".wxml"), "utf8");
  const used = new Set();
  const templates = ["components/fb-festival/index", "pages/theme-settings/index", "pages/index/panel", "templates/discover-entry"]
    .map(read).join("\n");
  for (const { id } of FESTIVALS) {
    change({ theme: id });
    used.add(view.data.accent);
    for (const [, src] of templates.matchAll(/<fb-asset\b[^>]*src="(festival[^"]+)"/g)) {
      used.add(src.replace(/{{(?:theme|preview\.id|festivalId)}}/g, id));
    }
    for (const item of require("../components/fb-festival/weather").buildWeather(id)) used.add(item.src);
  }
  assert.deepEqual(used, new Set(Object.keys(seed).filter(key => /^festival(?:s|-badge|-header|-weather)\//.test(key))));
  assert.match(templates, /src="festivals\/\{\{theme\}\}\.png"[^>]*>\s*<view [^>]*class="boat-hull"/);
});

test("role logos remain distinct on each header gradient and festival badges on their white backing", () => {
  const { PNG } = require("pngjs");
  function assertContrast(key, backgrounds) {
    const { width, height, data } = PNG.sync.read(fs.readFileSync(source(key)));
    assert.equal(width, height, key);
    for (const color of backgrounds) {
      let visible = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] >= 128 && color.some((c, j) => Math.abs(c - data[i + j]) > 70)) visible++;
      }
      assert.ok(visible > width * height * .08, key);
    }
  }
  for (const role of [...ROLE_THEMES, ...SEA_THEMES, ...NARUTO_THEMES]) {
    const top = role.style.match(/--role-top:rgb\((\d+),(\d+),(\d+)\)/).slice(1).map(Number);
    assertContrast(role.icon, [Buffer.from(role.base.slice(1), "hex"), top]);
  }
  for (const { id } of FESTIVALS) assertContrast("festival-badge/" + id + ".png", [[255, 255, 255]]);
});
