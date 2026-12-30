const test = require("node:test");
const assert = require("node:assert/strict");
const { catalog, defaults, validate } = require("../utils/template-contract");
const { placementFor } = require("../utils/page-entry");

const key = "tools.party";
const entry = catalog[key];

test("聚会决定器旧链接校验发现权限，分享只接受已登记的位置", () => {
  assert.equal(entry.feature, "party");
  assert.deepEqual(entry.positions, ["discover", "home", "recent"]);
  assert.equal(placementFor(entry, {}), "discover");
  for (const from of entry.positions) assert.equal(placementFor(entry, { from }), from);
  for (const from of ["direct", "profile", ""]) assert.equal(placementFor(entry, { from }), "");
});

test("聚会决定器验权后才启动摇骰并使用发布的文案，入口收回时停止监听和动画", async t => {
  const requests = [], titles = [], redirects = [], listeners = new Set();
  let page;
  global.wx = {
    getStorageSync() {},
    setStorageSync() {},
    request(options) { requests.push(options); },
    setNavigationBarTitle({ title }) { titles.push(title); },
    switchTab({ url }) { redirects.push(url); },
    onAccelerometerChange(fn) { listeners.add(fn); },
    offAccelerometerChange(fn) { listeners.delete(fn); },
  };
  global.Page = definition => {
    page = { ...definition, setData(patch, done) { Object.assign(this.data, patch); done?.(); } };
  };
  t.after(() => { page?.onUnload(); delete global.wx; delete global.Page; });
  require("../" + entry.route);
  page.onLoad({ from: "recent" });
  const opening = page.onShow();
  page.onReady();
  assert.equal(page.data.tplReady, false);
  assert.equal(listeners.size, 0);
  assert.equal(page.onShareAppMessage(), undefined);
  assert.match(requests[0].url, /\/miniprogram\/page-entry\/tools\.party\?placement=recent&contract=3/);
  requests.shift().success({ statusCode: 503, data: { error: "mini_feature_maintenance" } });
  await opening;
  assert.match(page.data.tplMessage, /维护中/);
  assert.equal(page.data.tpl, null);
  assert.equal(page._wheels, undefined);
  assert.equal(listeners.size, 0);
  assert.deepEqual(titles, []);

  const spec = structuredClone(defaults[key]);
  spec.blocks[0].dice = "掷骰子";
  spec.blocks[1].meal = "晚饭吃什么";
  spec.blocks.splice(1, 0, { type: "notice", text: "轮流摇骰" });
  const feature = { id: "party", enabled: true, visiblePlacements: ["recent"], audience: "all", maintenance: false };
  const retry = page.retryTemplate();
  requests.shift().success({ statusCode: 200, data: {
    access: "visible", pageKey: key, viewerRole: "", features: [feature], revision: 2, ...validate(key, spec),
  } });
  await retry;
  assert.equal(page.data.tplReady, true);
  assert.equal(titles.at(-1), entry.title);
  assert.equal(listeners.size, 1);
  assert.equal(page.data.tpl.layout[1].text, "轮流摇骰");
  const share = page.onShareAppMessage();
  assert.equal(share.path, "/" + entry.route + "?from=recent");
  assert.equal(share.title, "聚会决定器 · 掷骰子、大转盘、抽签定庄");
  const switchMode = index => page.handleTemplateTap({
    currentTarget: { dataset: { index, ftType: "modes", ftAction: "switchTab" } },
  });
  switchMode(1);
  assert.equal(listeners.size, 0);
  assert.equal(page.data.wheelTitle, "晚饭吃什么");
  switchMode(0);
  page.onHide();
  const returning = page.onShow();
  assert.equal(listeners.size, 0);
  const recheck = requests.shift();
  assert.match(recheck.url, /placement=recent&contract=3&knownRevision=2/);
  recheck.fail({ errMsg: "request:fail timeout" });
  await returning;
  assert.equal(page.data.tpl, null);
  assert.equal(listeners.size, 0);
  assert.match(page.data.tplMessage, /无法确认入口/);

  const reconnect = page.retryTemplate();
  requests.shift().success({ statusCode: 200, data: {
    access: "visible", pageKey: key, viewerRole: "", features: [feature], revision: 2, contract: 3, unchanged: true,
  } });
  await reconnect;
  assert.equal(page.data.tpl.sections.modes.dice, "掷骰子");
  assert.equal(listeners.size, 1);
  page.rollDice();
  assert.equal(page.data.diceRolling, true);
  const check = page._tplRuntime.refresh();
  requests.shift().success({ statusCode: 200, data: { viewerRole: "", features: [{ ...feature, enabled: false }] } });
  await check;
  assert.equal(page.data.tpl, null);
  assert.equal(page.onShareAppMessage(), undefined);
  assert.equal(listeners.size, 0);
  assert.equal(page._diceTimer, null);
  assert.equal(titles.at(-1), "你的功能盒");
  assert.deepEqual(redirects, ["/pages/index/index"]);
  assert.deepEqual(requests, []);
});
