const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

let accessToken = "";
let currentUser = null;
let currentUserError = null;
let clearedSessions = 0;
let syncedAuth = 0;
const navigations = [];
const preferences = {};

const authPath = require.resolve("../utils/auth");
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: {
    clearSession() {
      clearedSessions += 1;
      accessToken = "";
    },
    getAccessToken() {
      return accessToken;
    },
    getCurrentUser: async () => {
      if (currentUserError) throw currentUserError;
      return currentUser;
    },
    getStoredUser: () => currentUser,
  },
};

global.getApp = () => ({
  syncAuthState() {
    syncedAuth += 1;
  },
});
global.wx = {
  getStorageSync: (key) => preferences[key],
  navigateTo(options) {
    navigations.push(options);
  },
  stopPullDownRefresh() {},
  switchTab() {},
};

let pageDefinition;
global.Component = ({ data, methods }) => {
  pageDefinition = { data, ...methods };
};
require("../pages/profile/panel");

function createPage() {
  return {
    ...pageDefinition,
    data: { ...pageDefinition.data },
    setData(patch, callback) {
      this.data = { ...this.data, ...patch };
      if (callback) callback();
    },
  };
}

test("profile page shows one tappable auth entry for a guest", async () => {
  accessToken = "";
  const page = createPage();
  await page.loadProfile();
  assert.equal(page.data.isLoggedIn, false);
  assert.equal(page.data.displayName, "游客");

  navigations.length = 0;
  page.openAuth();
  assert.equal(navigations[0].url, "/pages/auth/index");

  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  assert.match(template, /class="guest-card" bindtap="openAuth"/);
  assert.doesNotMatch(template, /login-button|register-button|bindtap="openLogin"|bindtap="openRegister"/);
});

test("profile respects the saved motion preference without showing a switch", (t) => {
  accessToken = "";
  preferences.funboxMahjongReducedMotionV1 = true;
  t.after(() => { delete preferences.funboxMahjongReducedMotionV1; });
  const page = createPage();
  page.onShow();
  assert.equal(page.data.reduceMotion, true);
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  assert.doesNotMatch(template, /减少动效/);
});

test("profile page loads current user details and opens the history entrance", async () => {
  accessToken = "account-token";
  currentUserError = null;
  currentUser = {
    id: "user-1",
    username: "13800138000",
    displayName: "小李",
    avatarUrl: "/avatars/user.png",
    createdAt: "2026-10-01T00:00:00Z",
  };
  navigations.length = 0;
  const page = createPage();
  await page.loadProfile();

  assert.equal(page.data.isLoggedIn, true);
  assert.equal(page.data.displayName, "小李");
  assert.equal(page.data.maskedUsername, "138****8000");
  assert.ok(syncedAuth >= 1);

  page.openHistory();
  assert.equal(navigations.length, 0);
  page.data.featureEntries = { gameHistory: "visible" };
  page.openHistory();
  assert.equal(navigations.length, 1);
  assert.equal(navigations[0].url, "/pages/game-history/index");
});

test("WeChat users do not render a missing-phone placeholder", async () => {
  accessToken = "wechat-token";
  currentUserError = null;
  currentUser = {
    id: "wechat-user",
    accountType: "wechat",
    username: "",
    displayName: "薄荷海獭307",
    wechatBound: true,
    createdAt: "2026-10-30T00:00:00Z",
  };
  const page = createPage();
  await page.loadProfile();

  assert.equal(page.data.isLoggedIn, true);
  assert.equal(page.data.displayName, "薄荷海獭307");
  assert.equal(page.data.maskedUsername, "");

  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  assert.match(template, /wx:if="\{\{maskedUsername\}\}" class="identity-meta"/);
  assert.doesNotMatch(template, /未设置手机号|registeredAt|已登录/);
  assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.js"), "utf8"), /未设置手机号/);
});

test("the workbench entrance follows mini-program grants rather than the web role", async () => {
  const page = createPage();
  accessToken = "wechat-owner-token";
  currentUserError = null;
  currentUser = { id: "u-wechat", displayName: "运营", role: "admin" };
  let permissions = [];
  wx.request = (options) => options.success({ statusCode: 200, data: { owner: false, permissions } });
  navigations.length = 0;
  try {
    await page.loadProfile();
    assert.equal(page.data.showWorkbench, false);
    page.openWorkbench();
    assert.equal(navigations.length, 0);
    currentUser.role = "normal";
    permissions = ["feedback.manage"];
    await page.loadProfile();
    assert.equal(page.data.showWorkbench, true);
    page.openWorkbench();
    assert.equal(navigations[0].url, "/packages/admin/workbench/index");
    permissions = [];
    await page.loadProfile();
    assert.equal(page.data.showWorkbench, false);
  } finally {
    delete wx.request;
  }
});

test("returning to the same profile hides Workbench while access is unconfirmed", async t => {
  accessToken = "returning-admin";
  currentUserError = null;
  currentUser = { id: "returning-user", displayName: "运营" };
  const requests = [];
  wx.request = options => requests.push(options);
  t.after(() => { delete wx.request; });
  const page = createPage();
  const initial = page.loadProfile();
  await Promise.resolve();
  requests[0].success({ statusCode: 200, data: { owner: true, permissions: [] } });
  await initial;
  assert.equal(page.data.showWorkbench, true);

  const returning = page.loadProfile();
  assert.equal(page.data.showWorkbench, false);
  await Promise.resolve();
  requests[1].fail({ errMsg: "network down" });
  await returning;
  assert.equal(page.data.showWorkbench, false);

  const denied = page.loadProfile();
  await Promise.resolve();
  requests[2].success({ statusCode: 403, data: { error: "mini_admin_forbidden" } });
  await denied;
  assert.equal(page.data.showWorkbench, false);
});

test("a previous account's late Workbench grant cannot show the entrance after an account switch", async t => {
  accessToken = "first-admin-token";
  currentUserError = null;
  currentUser = { id: "first-user" };
  const requests = [];
  wx.request = options => requests.push(options);
  t.after(() => { delete wx.request; });
  const page = createPage();
  const first = page.loadProfile();
  await Promise.resolve();
  requests[0].success({ statusCode: 200, data: { owner: true, permissions: [] } });
  await first;
  const oldRefresh = page.loadProfile();
  await Promise.resolve();

  accessToken = "second-account-token";
  currentUser = { id: "second-user" };
  const second = page.loadProfile();
  assert.equal(page.data.showWorkbench, false);
  await Promise.resolve();
  requests[2].success({ statusCode: 200, data: { owner: false, permissions: [] } });
  requests[1].success({ statusCode: 200, data: { owner: true, permissions: [] } });
  await Promise.all([second, oldRefresh]);
  assert.equal(page.data.showWorkbench, false);
});

test("expired profile sessions clear local state", async () => {
  accessToken = "expired-token";
  currentUserError = Object.assign(new Error("unauthorized"), { statusCode: 401 });
  clearedSessions = 0;
  const page = createPage();
  await page.loadProfile();

  assert.equal(clearedSessions, 1);
  assert.equal(page.data.isLoggedIn, false);
  assert.equal(page.data.displayName, "游客");
});

test("identity card opens account settings only for signed-in users", () => {
  const page = createPage();
  navigations.length = 0;
  accessToken = "account-token";
  page.openSettings();
  assert.equal(navigations[0].url, "/pages/profile-settings/index");

  accessToken = "";
  page.openSettings();
  assert.equal(navigations[1].url, "/pages/auth/index");
});

test("profile has one row of editable shortcuts, with feedback and legal links in the service list", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const styles = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxss"), "utf8");

  assert.match(template, /wx:for="{{quickRecords}}"[^>]+bindtap="tapRecord"/);
  assert.match(template, /wx:for="{{recordEntries}}"[^>]+bindtap="tapRecord"/);
  assert.equal((template.match(/<fb-asset [^>]+src="{{item.icon}}" fallback="" mode="aspectFit"/g) || []).length, 2);
  assert.equal((template.match(/bindtap="openSettings"/g) || []).length, 1);
  assert.match(template, /class="service-row" bindtap="openFeedback"/);
  assert.match(template, /bindtap="openAbout"[\s\S]+当前版本[\s\S]+用户协议[\s\S]+隐私政策/);
  assert.doesNotMatch(template, /content-bento|feedback-card|个人资料与账号|个人中心/);
  assert.match(styles, /\.quick-records\s*\{[^}]*display: flex/);
  assert.equal(require("../pages/game-history/index.json").navigationBarTitleText, "你的功能盒");
  assert.equal(require("../utils/template-titles")["score.history"], "最近战绩");
  const art = "illustrations/history-entry.png";
  const page = fs.readFileSync(path.resolve(__dirname, "../pages/game-history/index.wxml"), "utf8");
  assert.ok(page.includes('src="' + art + '"'));
  const records = require("../pages/profile/records").recordLayout({
    isLoggedIn: true, featureEntries: { gameHistory: "visible" }, discoverEntries: {},
    pinnedIds: ["gameHistory"], draftIds: [],
  });
  assert.equal(records.quickRecords[0].icon, art);
  assert.equal(records.quickRecords[0].title, "最近战绩");
  const image = fs.readFileSync(require("../../frontend/scripts/mini-asset-source.cjs")(art));
  assert.equal(require("node:crypto").createHash("sha1").update(image).digest("hex"), require("../config/asset-seed")[art]);
  const { data } = require("pngjs").PNG.sync.read(image);
  assert.ok(data.some((r, i) => i % 4 === 0 && r < 100 && data[i + 2] > 180 && data[i + 3] > 200));
});

test("我的积分入口复用积分中心的在线金币，加载时保留等大金色占位和主题文字", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const styles = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxss"), "utf8");
  assert.match(template, /class="account-card fb-card"[\s\S]+class="identity-card"[\s\S]+class="points-row"[^>]*bindtap="openPoints"/);
  const key = "points/coin.png";
  const center = fs.readFileSync(path.resolve(__dirname, "../packages/points/index.wxml"), "utf8");
  assert.ok(center.includes('class="balance-coin" src="' + key + '"'));
  assert.ok(require("../config/asset-seed")[key]);
  const row = template.split('class="points-row"')[1].split("<text>积分中心")[0];
  assert.ok(row.includes('src="' + key + '"'));
  assert.match(row, /<fb-asset class="points-coin"[^>]*mode="aspectFit"[^>]*fallback=""[^>]*>\s*<view class="points-coin-fallback">★<\/view>\s*<\/fb-asset>/);
  assert.match(styles, /\.points-coin\s*\{[^}]*flex-shrink:\s*0;[^}]*width:\s*40rpx;[^}]*height:\s*40rpx;/);
  assert.match(styles, /\.points-coin-fallback\s*\{[^}]*height:\s*100%;[^}]*background:\s*linear-gradient\(#ffda4c,\s*#ef9300\)/);
  assert.match(styles, /\.points-row\s*\{[^}]*min-height:\s*102rpx;/);
  assert.match(styles, /\.points-value\s*\{[^}]*var\(--fb-muted\)/);
  assert.match(styles, /\.points-go\s*\{[^}]*var\(--fb-primary\)/);
  assert.match(styles, /\.profile-page\.role-skin\s*\{[^}]*--fb-primary: var\(--role-accent\)/);
});

test("积分入口整行点击，登录后直达积分中心，游客先登录再返回", () => {
  navigations.length = 0;
  const page = createPage();
  const center = "/packages/points/index";
  accessToken = "account-token";
  page.openPoints();
  accessToken = "";
  page.openPoints();
  assert.deepEqual(navigations.map(item => item.url), [center, "/pages/auth/index?returnTo=" + encodeURIComponent(center)]);
});

test("profile lists appearance first, with the motion summary on its own interaction row", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const rows = template.split("服务与支持")[1].split('class="service-row"');
  assert.match(rows[1], /bindtap="openThemeSettings"[\s\S]*外观主题[\s\S]*{{themeSummaryLabel}}/);
  assert.doesNotMatch(rows[1], /motionLabel/);
  assert.match(rows[2], /bindtap="openInteractions"[\s\S]*交互偏好[\s\S]*motionLabel/);
  assert.doesNotMatch(rows[2], /themeSummaryLabel/);
});

test("guests and signed-in users can open the theme picker directly from profile", () => {
  for (const token of ["", "account-token"]) {
    accessToken = token;
    navigations.length = 0;
    const page = createPage();
    page.openThemeSettings();
    assert.deepEqual(navigations.map(item => item.url), ["/pages/theme-settings/index"]);
  }
});

test("guests can open device-wide interaction settings without signing in", () => {
  accessToken = "";
  navigations.length = 0;
  const page = createPage();
  page.openInteractions();
  const path = "pages/interaction-settings/index";
  assert.equal(navigations[0].url, "/" + path);
  const config = require("../app.json");
  assert.ok(config.subPackages.some(pkg => pkg.root === "pages/interaction-settings" && pkg.pages.includes("index") && !pkg.independent));
});
