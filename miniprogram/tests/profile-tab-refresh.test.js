const test = require("node:test");
const assert = require("node:assert/strict");

const tick = () => new Promise(resolve => setImmediate(resolve));
const me = "/auth/me";
const points = "/miniprogram/points";
const admin = "/mini-admin/session";

function setup(t) {
  const storage = { accessToken: "first", funboxUser: { id: "1", displayName: "小林" } };
  const requests = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync(key, value) { storage[key] = value; },
    removeStorageSync(key) { delete storage[key]; },
    request(options) { requests.push(options); },
  };
  let definition;
  global.Component = value => { definition = value; };
  const path = require.resolve("../pages/profile/panel");
  delete require.cache[path];
  require(path);
  t.after(() => { delete global.wx; delete global.Component; });
  const panel = {
    ...definition.methods,
    data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch); },
    retryEntries() {},
  };
  const calls = route => requests.filter(r => r.url.endsWith(route));
  const reply = (route, data, statusCode = 200, index = -1) => calls(route).at(index).success({ statusCode, data });
  const back = () => { panel.onHide({ tabSwitch: true }); panel.onShow(); };
  const counts = () => [me, points, admin].map(route => calls(route).length);
  panel.onLoad();
  panel.onShow();
  return { panel, storage, reply, back, counts };
}

test("rapid profile switches reuse personal reads but always require a new workbench grant", async t => {
  const { panel, storage, reply, back, counts } = setup(t);
  back();
  assert.deepEqual(counts(), [1, 1, 2]);
  reply(admin, { owner: true }, 200, 0);
  reply(me, { user: storage.funboxUser });
  reply(points, { wallet: { balance: 20 } });
  await tick();
  assert.equal(panel.data.showWorkbench, false);
  reply(admin, { owner: true });
  await tick();
  assert.equal(panel.data.showWorkbench, true);
  back();
  assert.deepEqual(counts(), [1, 1, 3]);
  assert.equal(panel.data.showWorkbench, false);
  assert.equal(panel.data.pointsInfo.balance, 20);
  reply(admin, {}, 403);
  await tick();
  assert.equal(panel.data.showWorkbench, false);
  panel.onPullDownRefresh();
  assert.deepEqual(counts(), [2, 2, 4]);
});

test("returning from a subpage, backgrounding and expiring the reuse window force fresh reads", t => {
  const clock = t.mock.method(Date, "now", () => 100000);
  const { panel, back, counts } = setup(t);
  clock.mock.mockImplementation(() => 116000);
  back();
  assert.deepEqual(counts(), [2, 2, 2]);
  panel.onHide({ tabSwitch: true });
  panel.onPageHidden();
  panel.onShow();
  assert.deepEqual(counts(), [3, 3, 3]);
  panel.onHide();
  panel.onShow();
  assert.deepEqual(counts(), [4, 4, 4]);
});

test("failed reads are retried immediately and a late points response cannot undo a manual refresh", async t => {
  const { panel, back, counts, reply } = setup(t);
  reply(me, {}, 503);
  await tick();
  back();
  assert.deepEqual(counts(), [2, 2, 2]);
  reply(points, {}, 503);
  await tick();
  back();
  assert.deepEqual(counts(), [3, 3, 3]);
  panel.onPullDownRefresh();
  reply(points, { wallet: { balance: 20 } });
  reply(points, { wallet: { balance: 10 } }, 200, 2);
  await tick();
  assert.equal(panel.data.pointsInfo.balance, 20);
});

test("new accounts never reuse personal reads or late permissions, and expiry clears cached data", async t => {
  const { panel, storage, reply, back, counts } = setup(t);
  storage.accessToken = "second";
  delete storage.funboxUser;
  back();
  assert.deepEqual(counts(), [2, 2, 2]);
  assert.notEqual(panel.data.displayName, "小林");
  reply(points, { wallet: { balance: 99 } }, 200, 0);
  reply(admin, { owner: true }, 200, 0);
  reply(me, {}, 401, 0);
  await tick();
  assert.equal(storage.accessToken, "second");
  assert.equal(panel.data.pointsInfo, null);
  assert.equal(panel.data.showWorkbench, false);
  reply(me, { user: { id: "2", displayName: "小陈" } });
  reply(points, { wallet: { balance: 123 } });
  await tick();
  assert.equal(panel.data.displayName, "小陈");
  assert.equal(panel.data.pointsInfo.balance, 123);
  back();
  reply(admin, {}, 401);
  await tick();
  assert.equal(storage.accessToken, undefined);
  assert.equal(panel.data.isLoggedIn, false);
  assert.equal(panel.data.pointsInfo, null);
});
