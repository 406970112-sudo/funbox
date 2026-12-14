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
  assert.equal(observed.at(-1).summaryLabel, "跟随默认（冬日初雪）");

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

test("interaction settings switches theme cleanly and syncs nav bar + snowfall state", async (t) => {
  const env = setupWx(t, {
    routes: {
      "GET /miniprogram/theme": { theme: { defaultTheme: "default", revision: 0 } },
    },
  });

  let def;
  global.Page = (input) => { def = input; };
  const file = require.resolve("../pages/interaction-settings/index.js");
  delete require.cache[file];
  require(file);
  const page = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } };

  page.onShow();
  assert.equal(page.data.themeSelected, 0);
  assert.equal(page.data.isWinter, false);

  page.selectTheme({ currentTarget: { dataset: { id: "winter" } } });
  assert.equal(page.data.themeSelected, 2);
  assert.equal(page.data.isWinter, true);
  assert.equal(page.data.themeClass, "theme-winter");
  assert.equal(env.navCalls.at(-1).backgroundColor, "#d7e7fb");

  page.selectTheme({ currentTarget: { dataset: { id: "auto" } } });
  assert.equal(page.data.themeSelected, 0);
  assert.equal(page.data.isWinter, false);
  assert.equal(env.navCalls.at(-1).backgroundColor, "#f5f7fa");
  page.onHide();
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
});

test("home and discover stay clean without quick theme buttons while custom tabBar & snow caps are wired", () => {
  const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../app.json"), "utf8"));
  assert.equal(appJson.tabBar.custom, true);
  assert.equal(appJson.usingComponents["fb-snow"], "/components/fb-snow/index");
  const adminPkg = appJson.subPackages.find(p => p.root === "packages/admin");
  assert.ok(adminPkg.pages.includes("theme/index"));

  const homeWxml = fs.readFileSync(path.resolve(__dirname, "../pages/index/index.wxml"), "utf8");
  const discoverWxml = fs.readFileSync(path.resolve(__dirname, "../pages/discover/index.wxml"), "utf8");
  const profileWxml = fs.readFileSync(path.resolve(__dirname, "../pages/profile/index.wxml"), "utf8");
  const tabbarWxml = fs.readFileSync(path.resolve(__dirname, "../custom-tab-bar/index.wxml"), "utf8");

  assert.match(homeWxml, /<fb-snow /);
  assert.match(discoverWxml, /<fb-snow /);
  assert.match(profileWxml, /<fb-snow /);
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
  const tabFile = require.resolve("../custom-tab-bar/index.js");
  delete require.cache[tabFile];
  require(tabFile);
  const tabBar = {
    data: { ...tabDef.data },
    setData(patch) { Object.assign(this.data, patch); },
    ...tabDef.methods,
  };
  tabDef.lifetimes.attached.call(tabBar);
  assert.equal(tabBar.data.isWinter, false);
  theme.setUserThemeChoice("winter");
  assert.equal(tabBar.data.isWinter, true);
  assert.equal(tabBar.data.themeClass, "theme-winter");
  tabBar.switchTab({ currentTarget: { dataset: { index: 1, path: "/pages/discover/index" } } });
  assert.equal(tabBar.data.selected, 1);
  assert.deepEqual(env.navigation, ["tab:/pages/discover/index"]);
  tabDef.lifetimes.detached.call(tabBar);
});
