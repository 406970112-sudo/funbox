const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tabBar, subPackages } = require("../app.json");

function launch(t, initialTab = 0, override = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const storage = new Map();
  const dialogs = [];
  const listeners = {};
  let app, applied = 0, registrations = 0;
  const manager = {
    onUpdateReady(fn) { registrations++; listeners.ready = fn; },
    onUpdateFailed(fn) { listeners.failed = fn; },
    applyUpdate() { applied++; },
  };
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    getUpdateManager: () => manager,
    showModal: options => dialogs.push(options),
    setNavigationBarTitle() {},
    ...override,
  };
  global.App = definition => { app = definition; };
  const pages = [];
  global.getCurrentPages = () => pages;
  t.after(() => {
    delete global.wx;
    delete global.App;
    delete global.getCurrentPages;
    delete global.Component;
  });
  for (const file of ["../app", "../utils/tab-page", "../utils/app-update", "../pages/index/panel"]) {
    delete require.cache[require.resolve(file)];
  }
  require("../app");
  app.onLaunch();
  app.onShow();
  const home = { data: {} };
  const root = {
    ...require("../utils/tab-page").createTabPage(initialTab),
    route: tabBar.list[initialTab].pagePath,
    getTabBar() {},
    selectComponent: id => id === "#home-panel" ? home : null,
    setData(patch) { Object.assign(this.data, patch); },
  };
  function showRoot() {
    pages.splice(0, pages.length, root);
    if (!root._themeBinding) root.onLoad();
    root.onShow();
    root.onReady?.();
  }
  return {
    app, pages, root, showRoot, home, listeners, dialogs, storage,
    settle: () => t.mock.timers.tick(1000),
    applied: () => applied, registrations: () => registrations,
  };
}

test("下载完成后才提示，冷启动页面尚未就绪时先等待，确认后只重启一次", t => {
  const s = launch(t);
  s.listeners.ready();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.showRoot();
  s.listeners.ready();
  s.settle();
  assert.equal(s.dialogs.length, 1);
  assert.equal(s.applied(), 0);
  const dialog = s.dialogs[0];
  assert.equal(dialog.confirmText, "立即更新");
  assert.equal(dialog.cancelText, "稍后更新");
  dialog.success({ confirm: true });
  s.listeners.ready();
  s.root.selectTab(1);
  s.settle();
  assert.equal(s.applied(), 1);
  assert.equal(s.dialogs.length, 1);
});

test("稍后更新在本次运行内生效，回前台和切换面板都不重复弹窗或注册监听", t => {
  const s = launch(t, 2);
  s.showRoot();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.listeners.ready();
  s.settle();
  s.dialogs[0].success({ cancel: true });
  s.root.onHide();
  s.app.onHide();
  s.listeners.ready();
  s.app.onShow();
  s.root.onShow();
  s.root.selectTab(0);
  s.settle();
  assert.equal(s.registrations(), 1);
  assert.equal(s.dialogs.length, 1);
  assert.equal(s.applied(), 0);
});

test("分享直达对局、记分及其他分包都不提示，回到主标签才提示", t => {
  const s = launch(t, 1);
  for (const pkg of subPackages) {
    for (const page of pkg.pages) {
      s.pages[0] = { route: pkg.root + "/" + page };
      s.listeners.ready();
      s.settle();
      assert.equal(s.dialogs.length, 0, s.pages[0].route);
    }
  }
  s.showRoot();
  s.settle();
  assert.equal(s.dialogs.length, 1);
});

test("准备提示时切后台、进入记分或弹窗确认前进入牌桌，都不能打断操作", t => {
  const s = launch(t);
  s.showRoot();
  s.listeners.ready();
  s.app.onHide();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.app.onShow();
  s.root.onShow();
  s.pages.push({ route: "pages/score/room/index" });
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.root.onHide();
  s.app.onHide();
  s.app.onShow();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.showRoot();
  s.settle();
  assert.equal(s.dialogs.length, 1);
  s.root.onHide();
  s.pages.push({ route: "packages/three-card/holdem/index" });
  s.dialogs[0].success({ confirm: true });
  assert.equal(s.applied(), 0);
  s.showRoot();
  s.settle();
  assert.equal(s.dialogs.length, 2);
});

test("等待中和进行中的房间跨标签保护，首页确认房间结束后再提示", t => {
  const s = launch(t);
  const sessions = require("../utils/score-session");
  require("../utils/auth").saveSession({ accessToken: "token", user: { id: "user" } });
  const credential = { kind: "account", token: "token" };
  sessions.saveRecentScoreRoom({ id: "room", status: "active", gameType: "mahjong" }, credential);
  sessions.saveRecentBattleRoom({ code: "123456", phase: "waiting" }, "gomoku");
  s.showRoot();
  s.listeners.ready();
  s.settle();
  s.root.selectTab(2);
  s.settle();
  sessions.clearRecentScoreRoom("123456");
  s.root.selectTab(0);
  s.settle();
  assert.equal(s.dialogs.length, 0);
  sessions.saveRecentScoreRoom({ id: "room", status: "settled" }, credential);
  let observers;
  global.Component = definition => { observers = definition.observers; };
  require("../pages/index/panel");
  const onRoomChange = Object.entries(observers).find(([fields]) => fields.includes("recentRoom"))[1];
  onRoomChange.call(s.home, null);
  s.settle();
  assert.equal(s.dialogs.length, 1);
});

test("扫码、输码加入、返回房间或查看到账弹窗时暂缓，操作结束后可提示", t => {
  const s = launch(t);
  s.showRoot();
  s.listeners.ready();
  for (const field of ["scanning", "manualJoinOpen", "manualClosing", "joining", "resumeBusy", "showGuideReceipt", "showShareRules"]) {
    s.home.data = { [field]: true };
    s.root.onShow();
    s.settle();
    assert.equal(s.dialogs.length, 0, field);
  }
  s.home.data = {};
  s.root.selectTab(2);
  s.settle();
  assert.equal(s.dialogs.length, 1);
});

test("弹窗期间恢复了游客记分房间，即便页面未切换也拒绝重启", t => {
  const s = launch(t, 2);
  s.showRoot();
  s.listeners.ready();
  s.settle();
  const sessions = require("../utils/score-session");
  sessions.saveScoreSession({ roomId: "guest-room", guestToken: "guest" });
  sessions.saveRecentScoreRoom({ id: "guest-room", status: "active" }, { kind: "guest", token: "guest" });
  s.dialogs[0].success({ confirm: true });
  s.settle();
  assert.equal(s.applied(), 0);
  assert.equal(s.dialogs.length, 1);
  assert.equal(sessions.getRecentScoreRoom().roomId, "guest-room");
  sessions.clearRecentScoreRoom("guest-room");
  s.root.selectTab(1);
  s.settle();
  assert.equal(s.dialogs.length, 2);
});

test("后台下载完成后等待主标签再次显示，卸载页面不再弹窗", t => {
  const s = launch(t);
  s.showRoot();
  s.root.onHide();
  s.app.onHide();
  s.listeners.ready();
  s.settle();
  s.app.onShow();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.root.onShow();
  s.root.onUnload();
  s.settle();
  assert.equal(s.dialogs.length, 0);
});

test("下载失败可继续使用，之后下载就绪及弹窗失败后可再次提示", t => {
  const s = launch(t);
  s.showRoot();
  s.listeners.failed();
  s.settle();
  assert.equal(s.dialogs.length, 0);
  s.listeners.ready();
  s.settle();
  s.dialogs[0].fail();
  s.root.selectTab(1);
  s.settle();
  assert.equal(s.dialogs.length, 2);
  assert.equal(s.applied(), 0);
});

for (const getUpdateManager of [undefined, () => { throw new Error("unavailable"); }]) {
  test("微信更新接口" + (getUpdateManager ? "异常" : "不可用") + "不影响启动", t => {
    const s = launch(t, 0, { getUpdateManager });
    s.showRoot();
    s.settle();
    assert.equal(s.dialogs.length, 0);
  });
}

test("我的对游客和登录用户展示实际运行版本，体验版、开发版和旧基础库不伪造版本号", t => {
  const s = launch(t);
  let profile;
  global.Component = definition => { profile = definition; };
  require("../pages/profile/panel");
  const panel = {
    data: { ...profile.data },
    setData(patch) { Object.assign(this.data, patch); },
  };
  for (const [envVersion, version, expected] of [
    ["release", "1.2.3", "v1.2.3"], ["release", "v2.0.0", "v2.0.0"],
    ["trial", "", "体验版"], ["develop", "", "开发版"], ["release", "", "暂不可用"],
  ]) {
    wx.getAccountInfoSync = () => ({ miniProgram: { envVersion, version } });
    profile.methods.onLoad.call(panel);
    assert.equal(panel.data.versionLabel, expected);
    s.storage.set("accessToken", "token");
    s.storage.set("funboxUser", { id: "user" });
  }
  for (const getInfo of [undefined, () => ({ miniProgram: null }), () => { throw new Error("unsupported"); }]) {
    wx.getAccountInfoSync = getInfo;
    profile.methods.onLoad.call(panel);
    assert.equal(panel.data.versionLabel, "暂不可用");
  }
  const view = fs.readFileSync(path.join(__dirname, "../pages/profile/panel.wxml"), "utf8");
  assert.match(view, /当前版本[\s\S]*?\{\{versionLabel\}\}/);
});
