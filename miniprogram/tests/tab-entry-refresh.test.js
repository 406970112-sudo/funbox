const test = require("node:test");
const assert = require("node:assert/strict");
const events = require("../utils/entry-events");
const entries = require("../utils/feature-entries");
const { saveSession, clearSession } = require("../utils/auth");
const { createTabPage } = require("../utils/tab-page");
const tick = () => new Promise(resolve => setImmediate(resolve));

const notebook = {
  id: "notebook", enabled: true, maintenance: false, audience: "all",
  visiblePlacements: ["home", "discover", "recent", "profile"],
};
const mahjong = { ...notebook, id: "mahjong", visiblePlacements: ["home"] };
const defs = [];
global.Component = definition => defs.push(definition);
for (const name of ["index", "discover", "profile"]) require("../pages/" + name + "/panel");
delete global.Component;

function mount(t) {
  const requests = [], panels = [], sockets = [], patches = [];
  const storage = { "funbox.discover.recent.v1": ["notebook"], "funbox.feature-entries.v1": [notebook] };
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync(key, value) { storage[key] = value; },
    removeStorageSync(key) { delete storage[key]; },
    setNavigationBarTitle() {},
    request(options) { requests.push(options); },
    connectSocket() {
      const socket = {
        onMessage(fn) { this.send = data => fn({ data: JSON.stringify(data) }); },
        onClose(fn) { this.end = fn; }, onError(fn) { this.error = fn; },
      };
      sockets.push(socket);
      return socket;
    },
  };
  events.show();
  sockets[0].send({ type: "ready" });
  const root = createTabPage(0);
  root.getTabBar = () => null;
  function activate(i, active) {
    const def = defs[i];
    if (!panels[i]) {
      panels[i] = {
        ...def.methods, data: { ...structuredClone(def.data), active },
        setData(patch) { patches.push({ i, patch }); Object.assign(this.data, patch); },
      };
      def.lifetimes.attached.call(panels[i]);
    } else {
      panels[i].data.active = active;
      def.properties.active.observer.call(panels[i]);
    }
  }
  root.setData = patch => {
    const old = root.data.activeTab;
    Object.assign(root.data, patch);
    activate(old, false);
    activate(root.data.activeTab, true);
  };
  const pageEvent = name => panels.forEach((panel, i) => defs[i].pageLifetimes[name].call(panel));
  t.after(() => {
    panels.forEach((panel, i) => defs[i].lifetimes.detached.call(panel));
    events.hide();
    delete global.wx;
  });
  activate(0, true);
  const checks = () => requests.filter(r => r.url.endsWith("/miniprogram/features"));
  async function reply(features = [notebook, mahjong], request = checks().at(-1), ids = ["notebook"]) {
    request.success({ statusCode: 200, data: {
      viewerRole: request.header.Authorization ? "normal" : "", features, homeLayout: { ids },
    } });
    await tick();
  }
  const change = featureId => sockets.at(-1).send({ type: "features-changed", featureId });
  return { panels, requests, checks, reply, change, sockets, patches, pageEvent, select: i => root.selectTab(i) };
}

test("同一前台页面的三个 Tab 共用一次实时确认，来回切换不清空卡片、搜索或最近使用", async t => {
  const a = mount(t);
  const home = a.panels[0].data;
  assert.equal(home.entryState, "loading");
  assert.equal(home.featureEntries.notebook, "hidden");
  await a.reply();
  assert.equal(home.homePinnedCards[0].id, "notebook");
  a.select(1);
  const discover = a.panels[1];
  assert.equal(discover.data.entryState, "ready");
  discover.onSearchInput({ detail: { value: "笔记" } });
  a.select(2);
  assert.equal(a.panels[2].data.hasRecordEntries, true);
  a.patches.length = 0;
  for (const i of [0, 1, 2, 1, 0]) a.select(i);
  assert.equal(a.checks().length, 1);
  assert.equal(a.patches.some(({ patch }) => "entryState" in patch || "featureEntries" in patch), false);
  assert.equal(discover.data.searchResults[0].id, "notebook");
  assert.equal(discover.data.recentTools[0].id, "notebook");
  assert.equal(home.homePinnedCards[0].id, "notebook");
});

test("批量通知只发起一次复核，同步隐藏本批入口，未选入口不闪烁", async t => {
  const a = mount(t);
  const general = { ...mahjong, id: "general" };
  await a.reply([notebook, mahjong, general]);
  a.select(1);
  const home = a.panels[0].data;
  assert.equal(home.featureEntries.general, "visible");
  a.sockets[0].send({ type: "features-changed", featureIds: ["mahjong", "notebook", "rewarded-ad"] });
  assert.equal(a.checks().length, 2);
  assert.equal(home.featureEntries.mahjong, "hidden");
  assert.equal(home.featureEntries.notebook, "hidden");
  assert.equal(home.featureEntries.general, "visible");
  assert.equal(a.panels[1].data.recentTools.length, 0);
  await a.reply([notebook, mahjong, general]);
  assert.equal(home.featureEntries.mahjong, "visible");
  assert.equal(home.featureEntries.notebook, "visible");
});

test("首次请求未返回就快速切换也能共享，推送立即收起所有面板入口，迟到响应不能重新开放", async t => {
  const a = mount(t);
  a.select(1);
  a.select(2);
  assert.equal(a.checks().length, 1);
  await a.reply();
  const [home, discover, profile] = a.panels.map(panel => panel.data);
  assert.equal(profile.hasRecordEntries, true);
  a.change("notebook");
  assert.equal(home.homePinnedCards.length, 0);
  assert.equal(home.featureEntries.mahjong, "visible");
  assert.equal(discover.recentTools.length, 0);
  assert.equal(profile.hasRecordEntries, false);
  a.select(0);
  assert.equal(home.featureEntries.notebook, "hidden");
  a.change("notebook");
  await a.reply(undefined, a.checks()[1]);
  assert.equal(home.featureEntries.notebook, "hidden");
  await a.reply([{ ...notebook, maintenance: true }, mahjong]);
  assert.equal(home.homePinnedCards[0].status, "maintenance");
  assert.equal(discover.featureEntries.notebook, "maintenance");
  assert.equal(profile.featureEntries.notebook, "maintenance");
  a.change("notebook");
  await a.reply([{ ...notebook, enabled: false }, mahjong]);
  a.select(2);
  assert.equal(profile.hasRecordEntries, false);
  assert.equal(a.checks().length, 4);
});

test("切走的 Tab 也响应换号和断网，重连、重新回到页面必须取得新授权", async t => {
  const a = mount(t);
  await a.reply();
  a.select(1);
  saveSession({ accessToken: "other", user: { id: "other" } });
  for (const panel of a.panels) assert.equal(panel.data.featureEntries.notebook, "hidden");
  assert.equal(a.checks().at(-1).header.Authorization, "Bearer other");
  await a.reply();
  events.network(false);
  a.select(0);
  for (const panel of a.panels) assert.equal(panel.data.featureEntries.notebook, "hidden");
  events.network(true);
  await a.reply();
  assert.equal(a.panels[0].data.featureEntries.notebook, "visible");
  clearSession();
  await a.reply();
  a.pageEvent("hide");
  assert.equal(entries.hasActiveEntryWatchers(), false);
  for (const panel of a.panels) assert.equal(panel.data.entryState, "loading");
  a.pageEvent("show");
  assert.equal(a.panels[0].data.featureEntries.notebook, "hidden");
  await a.reply([mahjong]);
  a.select(1);
  assert.equal(a.panels[1].data.entryState, "ready");
  assert.equal(a.panels[1].data.featureEntries.notebook, "hidden");
});

test("前台定期复核无变更时不重绘，失败时所有面板收起，重试恢复并同步隐藏的首页布局", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const a = mount(t);
  await a.reply();
  a.select(1);
  a.patches.length = 0;
  t.mock.timers.tick(30000);
  assert.equal(a.checks().length, 2);
  await a.reply();
  assert.equal(a.patches.length, 0);
  t.mock.timers.tick(30000);
  a.checks().at(-1).fail({ errMsg: "network down" });
  await tick();
  for (const panel of a.panels) assert.equal(panel.data.entryState, "failed");
  a.panels[1].retryEntries();
  await a.reply();
  assert.equal(a.panels[0].data.entryState, "ready");
  a.change("home-layout");
  assert.equal(a.panels[0].data.entryState, "ready");
  const party = { ...notebook, id: "party", visiblePlacements: ["home"] };
  await a.reply([notebook, mahjong, party], undefined, ["party"]);
  a.select(0);
  assert.equal(a.panels[0].data.homePinnedCards[0].id, "party");
  assert.equal(a.panels[1].data.featureEntries.party, "hidden");
  a.change("party");
  assert.deepEqual(a.panels[0].data.homePinnedCards, []);
  await a.reply([notebook, mahjong, { ...party, enabled: false }], undefined, ["party"]);
  assert.deepEqual(a.panels[0].data.homePinnedCards, []);
});

test("推送连接中断时切换触发静默复查，重连后重新确认，离线新面板不读旧权限", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const a = mount(t);
  await a.reply();
  a.sockets[0].error();
  a.select(1);
  assert.equal(a.panels[1].data.entryState, "ready");
  assert.equal(a.checks().length, 2);
  await a.reply([mahjong]);
  assert.equal(a.panels[1].data.featureEntries.notebook, "hidden");
  t.mock.timers.tick(1000);
  a.sockets[1].send({ type: "ready" });
  assert.equal(a.panels[0].data.featureEntries.mahjong, "visible");
  await a.reply([notebook]);
  assert.equal(a.panels[0].data.featureEntries.mahjong, "hidden");
  assert.equal(a.panels[0].data.featureEntries.notebook, "visible");
  events.network(false);
  a.select(2);
  assert.equal(a.panels[2].data.hasRecordEntries, false);
  assert.equal(a.checks().length, 3);
});

test("还有几天只在登录并获准的发现页加载摘要，单独关闭发现后清除卡片和搜索但保留最近使用", async t => {
  const a = mount(t);
  const days = { ...notebook, id: "days-left", visiblePlacements: ["discover", "recent"] };
  const previews = () => a.requests.filter(r => r.url.endsWith("/days-left?preview=1"));
  await a.reply([days]);
  a.select(1);
  const panel = a.panels[1];
  assert.equal(previews().length, 0);
  saveSession({ accessToken: "days", user: { id: "days" } });
  assert.equal(previews().length, 0);
  await a.reply([days]);
  require("../utils/discover-entries").recordRecentTool("daysLeft");
  assert.equal(previews().length, 1);
  previews()[0].success({ statusCode: 200, data: { records: [{ date: "2027-06-18", title: "妈妈生日" }] } });
  await tick();
  assert.equal(panel.data.daysCard.title, "妈妈生日");
  a.select(0);
  assert.equal(panel.data.daysCard, null);
  a.select(1);
  assert.equal(previews().length, 1);
  panel.onSearchInput({ detail: { value: "农历" } });
  assert.equal(panel.data.searchResults[0].id, "daysLeft");
  a.change("days-left");
  assert.equal(panel.data.daysCard, null);
  assert.equal(panel.data.searchResults.length, 0);
  await a.reply([{ ...days, visiblePlacements: ["recent"] }]);
  assert.equal(panel.data.recentTools[0].id, "daysLeft");
  assert.equal(panel.data.toolGroups.life, false);
  assert.equal(previews().length, 1);
  clearSession();
});

test("首页和发现连续切换共用刚更新的公共日历，不延迟后台关闭节假日入口", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: Date.parse("2026-11-25T12:00:00+08:00") });
  const a = mount(t);
  await a.reply([{ ...notebook, id: "holidays" }, mahjong], undefined, ["holidays"]);
  const calendars = () => a.requests.filter(r => r.url.endsWith("/holiday-calendar"));
  calendars()[0].success({ statusCode: 200, data: require("../../backend/internal/httpapi/holiday_calendar.json") });
  await tick();
  a.select(1);
  a.select(0);
  assert.equal(calendars().length, 1);
  assert.equal(a.panels[1].data.holidayCard.count, a.panels[0].data.holidayCard.count);
  a.change("holidays");
  assert.equal(a.panels[0].data.featureEntries.holidays, "hidden");
  assert.equal(a.panels[1].data.toolGroups.life, false);
});

test("真实页面隐藏后不接收上一次首页与内嵌组件共用的在途授权", async t => {
  const a = mount(t);
  let definition;
  global.Component = value => { definition = value; };
  require("../components/share-rewards/index");
  delete global.Component;
  const share = {
    ...definition.methods, data: { ...definition.data, active: true },
    setData(patch) { Object.assign(this.data, patch); },
  };
  definition.lifetimes.attached.call(share);
  t.after(() => definition.lifetimes.detached.call(share));
  const first = a.checks()[0];
  assert.equal(a.checks().length, 1);
  a.pageEvent("hide");
  definition.pageLifetimes.hide.call(share);
  events.hide();
  events.show();
  a.pageEvent("show");
  definition.pageLifetimes.show.call(share);
  assert.equal(a.checks().length, 2);
  await a.reply(undefined, first);
  assert.equal(a.panels[0].data.entryState, "loading");
  await a.reply([mahjong]);
  assert.equal(a.panels[0].data.featureEntries.notebook, "hidden");
});

test("离开我的后资料请求返回 401，当前首页立即清理用户名和已授权卡片", async t => {
  const a = mount(t);
  a.select(1);
  saveSession({ accessToken: "alice", user: { id: "a", displayName: "小林" } });
  await a.reply();
  a.select(2);
  a.select(0);
  const home = a.panels[0].data;
  assert.equal(home.userName, "小林");
  a.requests.find(r => r.url.endsWith("/auth/me")).success({ statusCode: 401, data: {} });
  await tick();
  assert.equal(home.isLoggedIn, false);
  assert.equal(home.userName, "游客");
  assert.equal(home.homePinnedCards.length, 0);
  await a.reply([mahjong]);
  assert.equal(home.featureEntries.notebook, "hidden");
});

test("我的可见期间更换身份会立即收起旧头像、积分和工作台，迟到的授权无效", async t => {
  const a = mount(t);
  saveSession({ accessToken: "alice", user: { id: "a", displayName: "小林" } });
  await a.reply();
  a.select(2);
  const profile = a.panels[2].data;
  const answer = (path, data) => a.requests.find(r => r.url.endsWith(path)).success({ statusCode: 200, data });
  answer("/mini-admin/session", { owner: true });
  answer("/miniprogram/points", { wallet: { balance: 19 } });
  await tick();
  assert.equal(profile.showWorkbench, true);
  assert.equal(profile.pointsInfo.balance, 19);
  clearSession();
  assert.equal(profile.showWorkbench, false);
  assert.equal(profile.pointsInfo, null);
  assert.equal(profile.isLoggedIn, false);
  answer("/auth/me", { user: { id: "a", displayName: "小林" } });
  await tick();
  assert.equal(profile.displayName, "游客");
});

test("回切不反复同步读本地布局和交互设置，从设置页返回则应用新偏好", async t => {
  const a = mount(t);
  await a.reply();
  a.select(1);
  a.select(2);
  const read = t.mock.method(wx, "getStorageSync");
  for (const i of [0, 1, 2, 0]) a.select(i);
  const settings = ["funboxInteractionPreferencesV1", "funbox.home.pinned.v1"];
  assert.deepEqual(read.mock.calls.map(c => c.arguments[0]).filter(k => settings.includes(k)), []);
  a.pageEvent("hide");
  wx.setStorageSync("funboxInteractionPreferencesV1", { motion: "off" });
  a.pageEvent("show");
  await a.reply();
  a.select(1);
  a.select(2);
  for (const panel of a.panels) assert.match(panel.data.motionClass, /motion-off/);
});
