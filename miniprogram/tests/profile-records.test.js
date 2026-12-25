const test = require("node:test");
const assert = require("node:assert/strict");
const { recordLayout, readPinned } = require("../pages/profile/records");
const { acceptPageFeatures, invalidateFeatureEntries } = require("../utils/feature-entries");
const seed = require("../config/asset-seed");

const ids = entries => entries.map(item => item.id);
const event = id => ({ currentTarget: { dataset: { id } } });
const defaults = ["gameHistory", "memes", "notebook"];

function setup(t) {
  const storage = { accessToken: "token-a", funboxUser: { id: "a" } };
  const messages = [], routes = [], bars = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync(key, value) { storage[key] = structuredClone(value); },
    request() {},
    showToast({ title }) { messages.push(title); },
    navigateTo({ url }) { routes.push(url); },
  };
  let definition;
  global.Component = value => { definition = value; };
  const path = require.resolve("../pages/profile/panel");
  delete require.cache[path];
  require(path);
  const page = {
    ...definition.methods,
    data: { ...structuredClone(definition.data), active: true },
    setData(patch) {
      Object.assign(this.data, patch);
      if ("profileSheet" in patch) definition.observers["active, profileSheet"].call(this, true, patch.profileSheet);
    },
    getTabBar: () => ({ syncState: ({ hidden }) => bars.push(hidden) }),
  };
  function publish(overrides = {}) {
    const features = ["game-history", "memes", "meetups", "gift-ledger", "notebook"].map(id => ({
      id, enabled: true, maintenance: false, audience: "all", visiblePlacements: ["profile", "discover"], ...overrides[id],
    }));
    acceptPageFeatures(storage.accessToken, { viewerRole: storage.accessToken ? "normal" : "", features });
  }
  function mount(id) {
    page.onHide();
    storage.accessToken = id ? "token-" + id : "";
    storage.funboxUser = id ? { id } : null;
    page.onLoad();
    page.retryEntries();
    publish();
  }
  mount("a");
  t.after(() => {
    page.onHide();
    invalidateFeatureEntries(null, false);
    delete global.Component;
    delete global.wx;
  });
  const edit = () => { page.openRecords(); page.editRecords(); };
  return { page, storage, messages, routes, bars, publish, mount, edit, tap: id => page.tapRecord(event(id)) };
}

test("常用记录按选择顺序保存 1 到 3 项，取消和关闭不落盘，离开恢复底栏", t => {
  const { page, edit, tap, messages, mount, bars } = setup(t);
  assert.deepEqual(ids(page.data.quickRecords), defaults);
  edit();
  assert.equal(bars.at(-1), true);
  tap("giftLedger");
  assert.match(messages.at(-1), /已选 3 项/);
  assert.deepEqual(page.data.draftIds, defaults);
  tap("memes"); tap("gameHistory"); tap("notebook");
  page.saveRecords();
  assert.equal(page.data.profileSheet, "edit");
  tap("giftLedger"); tap("meetups");
  assert.deepEqual(page.data.recordEntries.map(r => r.order), [0, 0, 2, 1, 0]);
  assert.deepEqual(ids(page.data.quickRecords), defaults);
  page.saveRecords();
  assert.equal(bars.at(-1), false);
  assert.deepEqual(ids(page.data.quickRecords), ["giftLedger", "meetups"]);
  edit(); tap("gameHistory"); page.openRecords();
  assert.equal(page.data.profileSheet, "all");
  assert.deepEqual(page.data.draftIds, []);
  page.closeSheet();
  edit(); tap("meetups"); page.onHide({ tabSwitch: true });
  assert.equal(bars.at(-1), false);
  mount("a");
  assert.deepEqual(ids(page.data.quickRecords), ["giftLedger", "meetups"]);
  page.openAbout();
  assert.equal(bars.at(-1), true);
  page.onHide();
  assert.equal(bars.at(-1), false);
});

test("游客与不同账号隔离，切换身份或写入失败不能覆盖他人的选择", t => {
  const { page, storage, edit, tap, mount, messages } = setup(t);
  edit(); tap("gameHistory"); tap("memes"); page.saveRecords();
  mount("");
  assert.deepEqual(ids(page.data.quickRecords), ["memes", "meetups", "notebook"]);
  assert.ok(!ids(page.data.recordEntries).includes("gameHistory"));
  edit(); tap("memes"); tap("notebook"); page.saveRecords();
  mount("b");
  assert.deepEqual(ids(page.data.quickRecords), defaults);
  edit(); tap("notebook");
  storage.funboxUser = { id: "a" };
  page.saveRecords();
  assert.match(messages.at(-1), /账号/);
  mount("");
  assert.deepEqual(ids(page.data.quickRecords), ["meetups"]);
  mount("a");
  assert.deepEqual(ids(page.data.quickRecords), ["notebook"]);
  edit(); tap("meetups");
  wx.setStorageSync = () => { throw Error("full"); };
  page.saveRecords();
  assert.match(messages.at(-1), /保存失败/);
  assert.equal(page.data.profileSheet, "edit");
  assert.deepEqual(ids(page.data.quickRecords), ["notebook"]);
  assert.deepEqual(page.data.draftIds, ["notebook", "meetups"]);
});

test("动态下线同步收起常用与编辑项，维护时提示，恢复开放后顺序不变", t => {
  const { page, edit, tap, publish, routes, messages, bars } = setup(t);
  edit();
  publish({ memes: { enabled: false }, notebook: { maintenance: true } });
  assert.deepEqual(ids(page.data.quickRecords), ["gameHistory", "notebook"]);
  assert.deepEqual(page.data.draftIds, ["gameHistory", "notebook"]);
  tap("memes");
  assert.deepEqual(page.data.draftIds, ["gameHistory", "notebook"]);
  page.openRecords(); tap("memes"); tap("notebook");
  assert.deepEqual(routes, []);
  assert.match(messages.at(-1), /维护/);
  assert.equal(page.data.profileSheet, "all");
  publish();
  assert.deepEqual(ids(page.data.quickRecords), defaults);
  for (const entry of page.data.recordEntries) {
    assert.ok(seed[entry.icon], entry.icon);
    assert.equal(entry.fallback.length, 1);
    tap(entry.id);
  }
  assert.deepEqual(routes, [
    "/pages/game-history/index", "/packages/meme/library/index?tab=favorites",
    "/packages/meetups/list/index", "/packages/gift-ledger/index", "/packages/notebook/index/index",
  ]);
  invalidateFeatureEntries(null, false);
  assert.equal(page.data.profileSheet, "");
  assert.equal(bars.at(-1), false);
  assert.deepEqual(page.data.quickRecords, []);
});

test("损坏的偏好和未授权入口不能填充常用记录", t => {
  const { storage } = setup(t);
  storage["funbox.profile.records.v1.guest"] = ["gameHistory", "meetups", "meetups", "unknown"];
  assert.deepEqual(readPinned("guest"), ["meetups"]);
  storage["funbox.profile.records.v1.user:a"] = { bad: true };
  assert.deepEqual(readPinned("user:a"), defaults);
  const layout = recordLayout({
    isLoggedIn: false, pinnedIds: defaults, draftIds: [],
    featureEntries: { gameHistory: "visible", memes: "hidden", notebook: "unknown" },
    discoverEntries: { giftLedger: "visible" },
  });
  assert.deepEqual(ids(layout.recordEntries), ["giftLedger"]);
  assert.deepEqual(layout.quickRecords, []);
});
