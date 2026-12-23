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
  assert.match(template, /class="profile-card guest-card fb-card" bindtap="openAuth"/);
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
  assert.match(page.data.registeredAt, /2026 年 10 月加入/);

  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  assert.match(template, /wx:if="\{\{maskedUsername\}\}" class="identity-meta"/);
  assert.doesNotMatch(template, /未设置手机号/);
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

test("profile entry cards are compact white surfaces below the identity card", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const styles = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxss"), "utf8");

  assert.match(template, /wx:if="\{\{isLoggedIn\}\}" class="profile-card history-entry-card fb-card" bindtap="openHistory"/);
  assert.match(template, /aria-label="查看最近战绩，牌局与游戏"/);
  assert.match(template, /class="history-entry-title">最近战绩</);
  assert.equal(require("../pages/game-history/index.json").navigationBarTitleText, "你的功能盒");
  assert.equal(require("../utils/template-titles")["score.history"], "最近战绩");
  const art = "illustrations/history-entry.png";
  const page = fs.readFileSync(path.resolve(__dirname, "../pages/game-history/index.wxml"), "utf8");
  for (const view of [template, page]) assert.ok(view.includes('src="' + art + '"'));
  const image = fs.readFileSync(path.resolve(__dirname, "../assets", art));
  assert.equal(require("node:crypto").createHash("sha1").update(image).digest("hex"), require("../config/asset-seed")[art]);
  const { data } = require("pngjs").PNG.sync.read(image);
  assert.ok(data.some((r, i) => i % 4 === 0 && r < 100 && data[i + 2] > 180 && data[i + 3] > 200));
  assert.match(template, /class="profile-card feedback-card fb-card" bindtap="openFeedback"/);
  assert.match(styles, /\.profile-card\s*\{[^}]*height:\s*200rpx;/s);
  assert.match(styles, /\.history-entry-card,\s*\.feedback-card\s*\{[^}]*height:\s*168rpx;/s);
  assert.doesNotMatch(styles, /\.history-entry-card\s*\{[^}]*background:\s*#2d5bff;/s);
  assert.doesNotMatch(styles, /\.history-entry-card\s+\.fb-arrow\s*\{/);
});

test("the compact points entry shares profile card skins and theme colors", () => {
  const template = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxml"), "utf8");
  const styles = fs.readFileSync(path.resolve(__dirname, "../pages/profile/panel.wxss"), "utf8");
  assert.match(template, /class="profile-card points-row fb-card"[^>]*bindtap="openPoints"[^>]*>\s*<view class="fb-snow-cap /);
  assert.match(styles, /\.points-row\s*\{[^}]*min-height:\s*0;[^}]*var\(--role-ink, var\(--fb-ink\)\)/);
  assert.match(styles, /\.points-value\s*\{[^}]*var\(--role-muted, var\(--fb-ink-secondary\)\)/);
  for (const element of ["star", "go"]) {
    assert.match(styles, new RegExp(`\\.points-${element}\\s*\\{[^}]*var\\(--role-accent, var\\(--fb-primary\\)\\)`));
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
