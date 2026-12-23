const test = require("node:test");
const assert = require("node:assert/strict");

test("bottom taps change panels in place, including rapid taps and returns from a subpage", t => {
  let pageDef, barDef;
  const routes = [];
  const titles = [];
  global.wx = {
    getStorageSync() { return ""; },
    switchTab({ url }) { routes.push(url); },
    setNavigationBarTitle({ title }) { titles.push(title); },
  };
  global.Page = def => { pageDef = def; };
  global.Component = def => { barDef = def; };
  t.after(() => {
    for (const name of ["wx", "getCurrentPages", "Page", "Component"]) delete global[name];
  });
  require("../pages/index/index");
  const setData = function(patch) { Object.assign(this.data, patch); };
  const page = { ...pageDef, data: { ...pageDef.data }, route: "pages/index/index", setData };
  global.getCurrentPages = () => [page];
  require("../custom-tab-bar/index");
  const bar = { ...barDef.methods, data: { ...barDef.data }, setData };
  page.getTabBar = () => bar;
  const tap = index => bar.switchTab({ currentTarget: { dataset: { index, path: bar.data.list[index].pagePath } } });
  page.onLoad();
  page.onShow();
  tap(1);
  tap(2);
  tap(2);
  assert.deepEqual(routes, []);
  assert.equal(page.data.activeTab, 2);
  assert.equal(bar.data.selected, 2);
  page.onHide();
  page.onShow();
  barDef.pageLifetimes.show.call(bar);
  assert.equal(bar.data.selected, 2);
  tap(0);
  assert.equal(page.data.activeTab, 0);
  assert.deepEqual(titles, ["发现", "我的", "你的功能盒"]);
  assert.deepEqual(routes, []);
  page.onUnload();
});

test("hidden panels suspend subscriptions and resume once when both page and tab are visible", () => {
  const { lifetimes, pageLifetimes, properties } = require("../utils/tab-panel");
  const calls = [];
  const panel = {
    data: { active: true },
    onLoad() { calls.push("load"); },
    onShow() { calls.push("show"); },
    onHide() { calls.push("hide"); },
    onUnload() { calls.push("unload"); },
  };
  const activate = active => {
    panel.data.active = active;
    properties.active.observer.call(panel);
  };
  lifetimes.attached.call(panel);
  pageLifetimes.show.call(panel);
  activate(false);
  pageLifetimes.hide.call(panel);
  activate(true);
  assert.deepEqual(calls, ["load", "show", "hide"]);
  pageLifetimes.show.call(panel);
  lifetimes.detached.call(panel);
  assert.deepEqual(calls, ["load", "show", "hide", "show", "hide", "unload"]);
});

test("explicit tab destinations reuse the root, including guest exit from profile to home", t => {
  const { returnToTab } = require("../utils/tab-navigation");
  const { createTabPage } = require("../utils/tab-page");
  const root = createTabPage(2);
  const pages = [root, {}, {}];
  const titles = [];
  global.getCurrentPages = () => pages;
  global.wx = {
    navigateBack({ delta }) { pages.splice(-delta); },
    setNavigationBarTitle({ title }) { titles.push(title); },
  };
  t.after(() => { delete global.getCurrentPages; delete global.wx; });
  root.setData = patch => Object.assign(root.data, patch);
  root.getTabBar = () => null;
  root._themeBinding = { show() {} };
  returnToTab("/pages/index/index");
  assert.equal(pages.length, 1);
  root.onShow();
  assert.equal(root.data.activeTab, 0);
  root.onPanelTab({ detail: { index: 1 } });
  root.onShow();
  assert.equal(root.data.activeTab, 1);
  assert.deepEqual(root.data.visited, [true, true, true]);
  assert.deepEqual(titles, ["你的功能盒", "发现"]);
});

test("home dialogs cover the bottom bar until the closing animation ends", t => {
  let home;
  global.Component = definition => { home = definition; };
  t.after(() => { delete global.Component; });
  require("../pages/index/panel");
  const states = [];
  const panel = { getTabBar: () => ({ syncState: patch => states.push(patch.hidden) }) };
  const update = home.observers["active, manualJoinOpen, manualClosing, featureEntries.roomJoin, showWebsiteDialog, customToolsOpen, showGuideReceipt, showShareRules"];
  update.call(panel, true, true, false, "visible", false);
  update.call(panel, true, false, true, "visible", false);
  update.call(panel, true, false, false, "visible", false);
  update.call(panel, true, false, false, "visible", true);
  update.call(panel, false, false, false, "visible", true);
  update.call(panel, true, false, false, "visible", false, false, true);
  update.call(panel, true, false, false, "visible", false, true, false);
  update.call(panel, true, false, false, "visible", false, false, false);
  update.call(panel, true, false, false, "visible", false, false, false, true);
  assert.deepEqual(states, [true, true, false, true, false, true, true, false, true]);
});
