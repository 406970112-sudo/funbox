require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const theme = require("../utils/theme");

function setupWx(t, { storage = {}, routes = {} } = {}) {
  const navCalls = [];
  const bgCalls = [];
  const toasts = [];
  const requests = [];
  const navigation = [];
  let modal;

  global.wx = {
    getStorageSync: (key) => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    showToast: (opts) => toasts.push(opts),
    showModal: (opts) => { modal = opts; },
    navigateTo: (opts) => navigation.push(opts.url),
    switchTab: (opts) => navigation.push(`tab:${opts.url}`),
    vibrateShort: () => {},
    setNavigationBarColor: (opts) => navCalls.push(opts),
    setBackgroundColor: (opts) => bgCalls.push(opts),
    request(options) {
      const url = new URL(options.url);
      const routePath = url.pathname.replace(/^\/api\/v1/, "");
      const route = `${options.method} ${routePath}`;
      requests.push({ ...options, route });
      const handler = routes[route];
      if (!handler) {
        options.fail({ errMsg: `unmocked ${route}` });
        return;
      }
      const result = typeof handler === "function" ? handler(options) : handler;
      options.success({ statusCode: 200, data: result });
    },
  };

  theme.resetThemeMemoryForTest();
  t.after(() => {
    theme.resetThemeMemoryForTest();
    delete global.wx;
    delete global.Page;
    delete global.Component;
  });

  return {
    storage,
    navCalls,
    bgCalls,
    toasts,
    requests,
    navigation,
    confirm: () => modal.success({ confirm: true }),
  };
}

test("theme resolution honors admin default when user is auto and user override when explicitly set", async (t) => {
  const env = setupWx(t, {
    routes: {
      "GET /miniprogram/theme": { theme: { defaultTheme: "winter", revision: 2 } },
    },
  });

  // Initially before refresh, defaults to default theme.
  assert.equal(theme.getThemeState().effectiveTheme, "default");
  assert.equal(theme.getThemeState().userChoice, "auto");

  // Watching triggers background refresh and notifies with winter theme.
  const observed = [];
  const stop = theme.watchTheme((state) => observed.push(state));
  await theme.refreshServerTheme();
  assert.equal(observed.at(-1).effectiveTheme, "winter");
  assert.equal(observed.at(-1).isWinter, true);
  assert.equal(observed.at(-1).themeClass, "theme-winter");
  assert.equal(observed.at(-1).summaryLabel, "跟随系统（冬日初雪）");

  // User manually switches to default: stays default even though admin default is winter.
  theme.setUserThemeChoice("default");
  assert.equal(observed.at(-1).userChoice, "default");
  assert.equal(observed.at(-1).effectiveTheme, "default");
  assert.equal(observed.at(-1).isWinter, false);
  assert.equal(observed.at(-1).summaryLabel, "默认晴日");

  // Admin changes default back to default, then to winter: user override remains unaffected.
  theme.setServerThemeCache({ defaultTheme: "default", revision: 3 });
  theme.setServerThemeCache({ defaultTheme: "winter", revision: 4 });
  assert.equal(theme.getThemeState().effectiveTheme, "default");

  // User switches back to auto -> follows admin default ("winter").
  theme.setUserThemeChoice("auto");
  assert.equal(theme.getThemeState().effectiveTheme, "winter");
  assert.equal(env.storage[theme.USER_THEME_KEY], "auto");
  assert.equal(env.storage[theme.SERVER_THEME_KEY].defaultTheme, "winter");
  stop();
});

test("preferences opens the picker, which previews without changing the saved theme until applied", async t => {
  const env = setupWx(t, {
    routes: { "GET /miniprogram/theme": { theme: { defaultTheme: "default", revision: 0 } } },
  });
  function mount(route) {
    let def;
    global.Page = input => { def = input; };
    const file = require.resolve("../pages/" + route + "/index.js");
    delete require.cache[file];
    require(file);
    return { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } };
  }
  const tap = id => ({ currentTarget: { dataset: { id } } });
  const page = mount("interaction-settings");
  page.onShow();
  await theme.refreshServerTheme();
  assert.equal(page.data.currentTheme.title, "跟随系统");
  assert.equal(env.navCalls.at(-1).backgroundColor, "#f5f7fa");
  assert.equal(env.navCalls.at(-1).animation, undefined);
  page.openThemeSettings();
  assert.deepEqual(env.navigation, ["/pages/theme-settings/index"]);
  assert.ok(require("../app.json").subPackages.some(p => p.root === "pages/theme-settings" && p.pages.includes("index")));
  page.onHide();

  const first = mount("theme-settings");
  first.onShow();
  assert.deepEqual(first.data.cards.map(c => c.id), ["auto", "default", "winter"]);
  assert.equal(first.data.series.length, 8);
  assert.ok(first.data.cards.every(card => !card.locked));
  assert.equal(first.data.preview.id, "auto");
  first.previewTheme(tap("winter"));
  assert.equal(first.data.preview.title, "冬日初雪");
  assert.equal(first.data.applied, "auto");
  assert.equal(env.storage[theme.USER_THEME_KEY], undefined);
  first.onUnload();
  page.onShow();
  assert.equal(page.data.currentTheme.title, "跟随系统");
  page.onHide();

  const picker = mount("theme-settings");
  picker.onShow();
  await theme.refreshServerTheme();
  assert.equal(picker.data.preview.id, "auto");
  picker.previewTheme(tap("new-year"));
  picker.applyTheme(tap("new-year"));
  assert.equal(picker.data.preview.id, "auto");
  assert.equal(env.storage[theme.USER_THEME_KEY], undefined);
  picker.previewTheme(tap("winter"));
  theme.setServerThemeCache({ defaultTheme: "new-year", revision: 1 });
  assert.equal(picker.data.preview.id, "winter");
  assert.equal(picker.data.serverLabel, "喜羊迎春");
  const save = wx.setStorageSync;
  wx.setStorageSync = () => { throw Error("storage full"); };
  picker.applyTheme(tap("winter"));
  assert.equal(picker.data.applied, "auto");
  assert.match(env.toasts.at(-1).title, /未保存/);
  wx.setStorageSync = save;
  picker.applyTheme(tap("winter"));
  assert.equal(picker.data.applied, "winter");
  assert.equal(env.storage[theme.USER_THEME_KEY], "winter");
  picker.onHide();
  page.onShow();
  assert.equal(page.data.currentTheme.title, "冬日初雪");
  assert.equal(page.data.isWinter, true);
  assert.equal(page.data.themeClass, "theme-winter");
  assert.equal(env.navCalls.at(-1).backgroundColor, "#d7e7fb");
  page.onHide();

  picker.onShow();
  picker.selectSeries(tap("lulu"));
  picker.previewTheme(tap("lulu-dream"));
  picker.applyTheme(tap("lulu-dream"));
  picker.onHide();
  page.onShow();
  assert.equal(page.data.currentTheme.title, "星夜好梦");
  assert.equal(page.data.currentTheme.src, "lulu/cover-dream.png");
  assert.equal(page.data.themeClass, "theme-lulu-dream");
  assert.equal(page.data.themeValue, "星夜好梦");
  assert.equal(page.data.isWinter, false);
  assert.equal(env.navCalls.at(-1).frontColor, "#ffffff");
  assert.equal(env.navCalls.at(-1).backgroundColor, "#252946");
  page.onHide();

  picker.onShow();
  picker.selectSeries(tap("classic"));
  picker.previewTheme(tap("auto"));
  picker.applyTheme(tap("auto"));
  picker.onUnload();
  page.onShow();
  assert.equal(page.data.currentTheme.title, "跟随系统");
  assert.equal(page.data.themeState.luluTheme, null);
  assert.equal(page.data.themeClass, "theme-new-year");
  assert.equal(env.navCalls.at(-1).frontColor, "#ffffff");
  assert.equal(env.navCalls.at(-1).backgroundColor, "#c62219");
  assert.equal(env.bgCalls.at(-1).backgroundColorBottom, "#fff7ec");
  theme.setServerThemeCache({ defaultTheme: "default", revision: 2 });
  assert.equal(page.data.themeClass, "");
  assert.equal(env.navCalls.at(-1).frontColor, "#000000");
  assert.equal(page.data.isWinter, false);
  assert.equal(env.navCalls.at(-1).backgroundColor, "#f5f7fa");
  assert.equal(env.navCalls.at(-1).animation.duration, 220);
  page.onHide();

  const view = fs.readFileSync(path.resolve(__dirname, "../pages/interaction-settings/index.wxml"), "utf8");
  assert.match(view, /bindtap="openThemeSettings"/);
  assert.doesNotMatch(view, /theme-grid|themeChoices/);
});

test("winter and default page backgrounds seamlessly match navigation bar colors at the top edge", () => {
  const root = path.resolve(__dirname, "..");
  const appJson = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
  const appNavBg = appJson.window.navigationBarBackgroundColor;
  const appBg = appJson.window.backgroundColor;
  assert.equal(appNavBg, "#f5f7fa");
  assert.equal(appBg, "#f5f7fa");

  const appWxss = fs.readFileSync(path.join(root, "app.wxss"), "utf8");
  const winterRule = appWxss.match(/\.theme-winter\s*\{[\s\S]*?\}/);
  assert.ok(winterRule, "expected .theme-winter rule in app.wxss");
  assert.match(winterRule[0], /linear-gradient\(180deg,\s*#d7e7fb 0%,\s*#d7e7fb /);
  assert.doesNotMatch(winterRule[0], /radial-gradient\([^)]*at\s+\d+%\s+(?:[0-9]|1\d)%/);

  const pages = [
    ...appJson.pages,
    ...appJson.subPackages.flatMap((pkg) => pkg.pages.map((p) => `${pkg.root}/${p}`)),
  ];
  for (const route of pages) {
    const pageJsonPath = path.join(root, `${route}.json`);
    if (fs.existsSync(pageJsonPath)) {
      const cfg = JSON.parse(fs.readFileSync(pageJsonPath, "utf8"));
      if (route === "packages/three-card/joker/index") {
        const dir = path.dirname(pageJsonPath);
        const scenery = fs.readFileSync(path.join(dir, "scenery.wxss"), "utf8");
        const table = fs.readFileSync(path.join(dir, "ocean.wxss"), "utf8");
        assert.equal(cfg.navigationBarBackgroundColor, "#dfedff");
        assert.equal(cfg.backgroundColorTop, cfg.navigationBarBackgroundColor);
        assert.match(scenery, /--tour-sky:\s*linear-gradient\(180deg,\s*#dfedff 0,\s*#dfedff 6rpx/);
        for (const selector of [".tour-entry", ".tour-shop", ".tour-final", ".pack-page"]) {
          const rule = scenery.split("}").find(block => block.includes(selector));
          assert.match(rule, /background:\s*var\(--tour-sky\)/, selector);
        }
        assert.match(table, /\.joker-v2\.mode-table\s*\{\s*background:\s*var\(--tour-sky\)/);
      } else if (cfg.navigationBarBackgroundColor) {
        assert.equal(cfg.navigationBarBackgroundColor, appNavBg, `${route}.json nav bar mismatch`);
      }
      if (cfg.backgroundColor) {
        assert.equal(cfg.backgroundColor, "#f5f7fa", `${route}.json backgroundColor mismatch`);
      }
    }
    const wxssPath = path.join(root, `${route}.wxss`);
    if (fs.existsSync(wxssPath)) {
      const css = fs.readFileSync(wxssPath, "utf8");
      assert.doesNotMatch(css, /radial-gradient\([^)]*at\s+\d+%\s+[0-9]%/, `${route}.wxss has top-edge radial gradient seam`);
    }
  }

  for (const shared of ["packages/admin/shared.wxss", "templates/admin-shared.wxss", "pages/feedback/records.wxss"]) {
    const css = fs.readFileSync(path.join(root, shared), "utf8");
    assert.doesNotMatch(css, /radial-gradient\([^)]*at\s+\d+%\s+[0-9]%/, `${shared} has top-edge radial gradient seam`);
  }
});

test("admin theme page loads, publishes default theme with revision, and updates local cache", async (t) => {
  const env = setupWx(t, {
    storage: { funboxAccessTokenV1: "admin-token" },
    routes: {
      "GET /mini-admin/session": { owner: false, permissions: ["features.manage"], userId: "admin-1", displayName: "运营" },
      "GET /mini-admin/theme": { theme: { defaultTheme: "default", revision: 1 } },
      "PUT /mini-admin/theme": ({ data }) => ({
        theme: { defaultTheme: data.defaultTheme, revision: data.revision + 1, updatedAt: "2026-12-14T11:25:00Z" },
      }),
    },
  });
  // auth.getAccessToken reads access token from storage; ensure token resolves cleanly.
  const authPath = require.resolve("../utils/auth");
  const prevAuth = require.cache[authPath];
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { getAccessToken: () => "admin-token" },
  };
  t.after(() => {
    if (prevAuth) require.cache[authPath] = prevAuth;
    else delete require.cache[authPath];
  });

  let def;
  global.Page = (input) => { def = input; };
  const file = require.resolve("../packages/admin/theme/index.js");
  delete require.cache[file];
  require(file);
  const page = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad({});
  await page.onShow();
  assert.equal(page.data.ready, true);
  assert.equal(page.data.draft, "default");
  assert.equal(page.data.changed, false);

  page.selectTheme({ currentTarget: { dataset: { id: "winter" } } });
  assert.equal(page.data.draft, "winter");
  assert.equal(page.data.changed, true);

  const pending = page.publish();
  env.confirm();
  await pending;

  assert.equal(page.data.theme.defaultTheme, "winter");
  assert.equal(page.data.theme.revision, 2);
  assert.equal(page.data.changed, false);
  assert.deepEqual(env.requests.at(-1).data, { defaultTheme: "winter", revision: 1 });
  assert.equal(theme.getServerTheme().defaultTheme, "winter");
  assert.equal(theme.getThemeState().effectiveTheme, "winter");

  page.selectTheme({ currentTarget: { dataset: { id: "new-year" } } });
  const publishNewYear = page.publish();
  env.confirm();
  await publishNewYear;
  assert.deepEqual(env.requests.at(-1).data, { defaultTheme: "new-year", revision: 2 });
  assert.equal(page.data.currentLabel, "喜羊迎春");
  assert.equal(page.data.options.length, 20);
  assert.equal(theme.getThemeState().themeClass, "theme-new-year");
  theme.setUserThemeChoice("winter");
  page.selectTheme({ currentTarget: { dataset: { id: "dragon-boat" } } });
  const publishFestival = page.publish();
  env.confirm();
  await publishFestival;
  assert.deepEqual(env.requests.at(-1).data, { defaultTheme: "dragon-boat", revision: 3 });
  assert.equal(page.data.currentLabel, "端午节 · 粽香龙舟");
  assert.equal(theme.getThemeState().themeClass, "theme-winter");
});

test("home and discover stay clean without quick theme buttons while custom tabBar & snow caps are wired", () => {
  const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../app.json"), "utf8"));
  assert.equal(appJson.tabBar.custom, true);
  assert.equal(appJson.usingComponents["fb-snow"], "/components/fb-snow/index");
  const adminPkg = appJson.subPackages.find(p => p.root === "packages/admin");
  assert.ok(adminPkg.pages.includes("theme/index"));

  const homeWxml = fs.readFileSync(path.resolve(__dirname, "../pages/index/panel.wxml"), "utf8");
  const discoverWxml = fs.readFileSync(path.resolve(__dirname, "../pages/discover/panel.wxml"), "utf8");
  const profileWxml = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const tabbarWxml = fs.readFileSync(path.resolve(__dirname, "../custom-tab-bar/index.wxml"), "utf8");

  const tabs = fs.readFileSync(path.resolve(__dirname, "../templates/tab-page.wxml"), "utf8");
  assert.equal((tabs.match(/<fb-snow /g) || []).length, 1);
  for (const panel of [homeWxml, discoverWxml, profileWxml]) {
    assert.doesNotMatch(panel, /<fb-snow /);
    assert.match(panel, /themeClass/);
  }
  assert.match(tabbarWxml, /tabbar-snow-ledge/);
  // Home & discover should not have inline theme toggle buttons.
  assert.doesNotMatch(homeWxml, /selectTheme|toggleTheme|cycleTheme/);
  assert.doesNotMatch(discoverWxml, /selectTheme|toggleTheme|cycleTheme/);
  // All major cards and quick join buttons have snow cap hosts.
  assert.ok((homeWxml.match(/fb-snow-cap/g) || []).length >= 9);
});

test("fb-snow component scales flakes by motion level and custom-tab-bar syncs theme & switches tabs", (t) => {
  const env = setupWx(t);
  let snowDef;
  global.Component = (input) => { snowDef = input; };
  const snowFile = require.resolve("../components/fb-snow/index.js");
  delete require.cache[snowFile];
  require(snowFile);
  const snow = {
    data: { active: false, motion: "full", ...snowDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    ...snowDef.methods,
  };
  snow.syncSnow(false, "full");
  assert.equal(snow.data.visible, false);
  assert.equal(snow.data.flakes.length, 0);
  snow.syncSnow(true, "full");
  assert.equal(snow.data.visible, true);
  assert.equal(snow.data.flakes.length, 30);
  snow.syncSnow(true, "light");
  assert.equal(snow.data.visible, true);
  assert.equal(snow.data.flakes.length, 14);
  snow.syncSnow(true, "off");
  assert.equal(snow.data.visible, false);
  assert.equal(snow.data.flakes.length, 0);

  let tabDef;
  global.Component = (input) => { tabDef = input; };
  global.getCurrentPages = () => [{ route: "pages/discover/index" }];
  t.after(() => { delete global.getCurrentPages; });
  const tabFile = require.resolve("../custom-tab-bar/index.js");
  delete require.cache[tabFile];
  require(tabFile);
  const tabBar = {
    data: { ...tabDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    ...tabDef.methods,
  };
  assert.equal(tabBar.data.selected, 1);
  assert.equal(tabBar.data.isWinter, false);
  tabDef.lifetimes.attached.call(tabBar);
  assert.equal(tabBar.data.isWinter, false);
  theme.setUserThemeChoice("winter");
  assert.equal(tabBar.data.isWinter, true);
  assert.equal(tabBar.data.themeClass, "theme-winter");
  // Tapping the already-selected tab does not trigger redundant switchTab.
  tabBar.switchTab({ currentTarget: { dataset: { index: 1, path: "/pages/discover/index" } } });
  assert.deepEqual(env.navigation, []);
  // Tapping another tab navigates without mutating the outgoing page's tabBar selection.
  tabBar.switchTab({ currentTarget: { dataset: { index: 2, path: "/pages/profile/index" } } });
  assert.equal(tabBar.data.selected, 1);
  assert.deepEqual(env.navigation, ["tab:/pages/profile/index"]);
  // Hiding pauses winter glints; showing resumes and re-syncs route.
  tabDef.pageLifetimes.hide.call(tabBar);
  assert.equal(tabBar.data.paused, true);
  tabDef.pageLifetimes.show.call(tabBar);
  assert.equal(tabBar.data.paused, false);
  theme.setServerThemeCache({ defaultTheme: "new-year", revision: 5 });
  theme.setUserThemeChoice("auto");
  assert.equal(tabBar.data.isWinter, false);
  assert.equal(tabBar.data.themeClass, "theme-new-year");
  theme.setUserThemeChoice("default");
  assert.equal(tabBar.data.themeClass, "");
  assert.equal(tabBar.data.isWinter, false);
  tabDef.lifetimes.detached.call(tabBar);
});

test("tab switch anti-flicker: tab pages avoid blur/opacity-0 flashes, pre-hydrate theme, and skip redundant nav/setData calls", (t) => {
  const env = setupWx(t, {
    storage: {
      [theme.USER_THEME_KEY]: "winter",
      [theme.SERVER_THEME_KEY]: { defaultTheme: "winter", revision: 1 },
    },
    routes: {
      "GET /miniprogram/theme": { theme: { defaultTheme: "winter", revision: 1 } },
    },
  });

  const root = path.resolve(__dirname, "..");
  // No backdrop-filter on tab pages, custom-tab-bar, or global winter card rules.
  for (const rel of [
    "app.wxss",
    "custom-tab-bar/index.wxss",
    "templates/tab-page.wxss",
    "pages/index/panel.wxss",
    "pages/discover/panel.wxss",
    "pages/profile/panel.wxss",
  ]) {
    const css = fs.readFileSync(path.join(root, rel), "utf8");
    assert.doesNotMatch(css, /backdrop-filter\s*:/, `${rel} should not use backdrop-filter`);
  }

  // Snowfall layer avoids per-flake will-change layer explosion and supports pause state.
  const snowCss = fs.readFileSync(path.join(root, "components/fb-snow/index.wxss"), "utf8");
  assert.doesNotMatch(snowCss, /will-change\s*:/);
  assert.match(snowCss, /fb-snow-layer--paused/);

  // Tab page heroes and top-level sections do not fade in from opacity: 0 via fb-reveal.
  for (const rel of ["pages/index/panel.wxss", "pages/discover/panel.wxss", "pages/profile/panel.wxss"]) {
    const css = fs.readFileSync(path.join(root, rel), "utf8");
    assert.doesNotMatch(css, /animation:\s*fb-reveal\b/, `${rel} should not hide sections behind fb-reveal`);
  }
  const entryCss = fs.readFileSync(path.join(root, "templates/entry-state.wxss"), "utf8");
  assert.doesNotMatch(entryCss, /(?:^|\n)\.entry-fade\s*\{[^}]*animation:\s*fb-entry-in\b/);

  // Persistent bindPageTheme skips redundant setData & nav bar updates across repeated tab shows,
  // and keeps hidden tab pages synced in the background without touching foreground nav chrome.
  let setDataCount = 0;
  const tabBarPatches = [];
  const page = {
    data: { ...theme.getInitialPageThemeData() },
    setData(patch) {
      setDataCount += 1;
      Object.assign(this.data, patch);
    },
    getTabBar() {
      return {
        syncState(patch) { tabBarPatches.push(patch); },
      };
    },
  };
  assert.equal(page.data.isWinter, true);
  assert.equal(page.data.themeClass, "theme-winter");

  const binding = theme.bindPageTheme(page, { tabIndex: 1, persistent: true });
  assert.equal(setDataCount, 0);
  assert.equal(env.navCalls.length, 1);
  assert.equal(env.bgCalls.length, 1);

  // Returning to the tab when theme is unchanged performs zero setData and zero nav/bg repaints.
  binding.hide();
  binding.show();
  assert.equal(setDataCount, 0);
  assert.equal(env.navCalls.length, 1);
  assert.equal(env.bgCalls.length, 1);

  // Changing theme while tab is hidden updates page data in the background without touching foreground nav bar.
  binding.hide();
  theme.setUserThemeChoice("default");
  assert.equal(page.data.isWinter, false);
  assert.equal(page.data.themeClass, "");
  assert.equal(env.navCalls.length, 1);
  assert.equal(env.bgCalls.length, 1);

  // Showing the tab applies the updated nav bar once without animation.
  binding.show();
  assert.equal(env.navCalls.length, 2);
  assert.equal(env.navCalls.at(-1).backgroundColor, "#f5f7fa");
  assert.equal(env.navCalls.at(-1).animation, undefined);
  binding.stop();
});
