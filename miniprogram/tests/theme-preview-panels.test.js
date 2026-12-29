const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const feature = (id, extra = {}) => ({
  id, enabled: true, maintenance: false, audience: "all",
  visiblePlacements: ["home", "discover", "profile", "recent"], ...extra,
});
const ids = items => items.map(item => item.id);

test("theme previews use existing permissions and layouts without starting the tabs' business lifecycles", t => {
  const effects = [];
  const storage = {
    accessToken: "current",
    funboxUser: { id: 10, displayName: "阿梨" },
    "funbox.feature-entries.v1": [feature("mahjong")],
    "funbox.discover.recent.v1": ["notebook", "memes"],
  };
  global.wx = {
    getStorageSync: key => storage[key],
    // acceptPageFeatures stores policy changes before notifying preview listeners.
    setStorage: ({ key }) => { if (key !== "funbox.feature-entries.v1") effects.push(key); },
    setStorageSync: key => effects.push(key),
    request: options => effects.push(options.url),
    login: () => effects.push("login"),
    navigateTo: () => effects.push("navigate"),
  };
  t.after(() => { delete global.wx; delete global.Component; });
  const permissions = require("../utils/feature-entries");
  function mount(tab) {
    let def;
    global.Component = config => { def = config; };
    require("../pages/" + tab + "/panel");
    assert.equal(def.properties.themePreview, Boolean);
    const panel = {
      ...def.methods,
      data: { ...def.data, active: true, themePreview: true },
      setData(patch) { Object.assign(this.data, patch); },
      getTabBar: () => assert.fail("preview tried to change the real tab bar"),
      createIntersectionObserver: () => assert.fail("preview mounted a scroll observer"),
    };
    for (const hook of ["onLoad", "onShow", "onHide", "onPageHidden", "onUnload"]) {
      panel[hook] = () => assert.fail(tab + " invoked " + hook);
    }
    def.lifetimes.attached.call(panel);
    def.lifetimes.ready?.call(panel);
    for (const observer of Object.values(def.observers || {})) observer.call(panel, true);
    return {
      data: panel.data,
      hide: () => def.pageLifetimes.hide.call(panel),
      show: () => def.pageLifetimes.show.call(panel),
      detach: () => def.lifetimes.detached.call(panel),
      refresh: () => panel.onPullDownRefresh(),
    };
  }
  const tabs = ["index", "discover", "profile"].map(mount);
  const [home, discover, profile] = tabs;
  assert.equal(home.data.featureEntries.mahjong, "hidden");
  assert.deepEqual(home.data.homePinnedCards, []);
  assert.deepEqual(discover.data.recentTools, []);
  assert.deepEqual(profile.data.quickRecords, []);
  const payload = {
    viewerRole: "normal",
    homeLayout: { ids: ["meetups", "holidays"] },
    features: [feature("mahjong"), feature("holidays"), feature("meetups"),
      feature("notebook", { maintenance: true }), feature("memes", { audience: "vip" })],
  };
  permissions.acceptPageFeatures("current", payload);
  assert.equal(home.data.userName, "阿梨");
  assert.equal(home.data.featureEntries.mahjong, "visible");
  assert.deepEqual(ids(home.data.homePinnedCards), ["meetups", "holidays"]);
  assert.deepEqual(ids(discover.data.recentTools), ["notebook"]);
  assert.deepEqual(ids(discover.data.toolGroups.life.items), ["holidays", "notebook"]);
  assert.deepEqual(ids(profile.data.quickRecords), ["notebook"]);
  assert.equal(profile.data.quickRecords[0].status, "maintenance");
  assert.equal(profile.data.showWorkbench, false);
  profile.refresh();
  permissions.invalidateFeatureEntries("notebook", false);
  assert.deepEqual(profile.data.quickRecords, []);
  assert.deepEqual(discover.data.recentTools, []);
  for (const tab of tabs) tab.hide();
  storage["funbox.home.pinned.v1"] = ["holidays"];
  permissions.acceptPageFeatures("current", payload);
  assert.deepEqual(profile.data.quickRecords, []);
  for (const tab of tabs) tab.show();
  assert.deepEqual(ids(home.data.homePinnedCards), ["holidays"]);
  assert.deepEqual(ids(profile.data.quickRecords), ["notebook"]);
  storage.accessToken = "";
  permissions.invalidateFeatureEntries(null, false);
  assert.equal(home.data.userName, "游客");
  assert.deepEqual(home.data.homePinnedCards, []);
  assert.equal(profile.data.isLoggedIn, false);
  assert.deepEqual(profile.data.quickRecords, []);
  for (const tab of tabs) tab.detach();
  permissions.acceptPageFeatures("", { ...payload, viewerRole: "" });
  assert.equal(home.data.featureEntries.mahjong, "hidden");
  assert.deepEqual(discover.data.recentTools, []);
  assert.deepEqual(profile.data.quickRecords, []);
  assert.equal(permissions.hasActiveEntryWatchers(), false);
  assert.deepEqual(effects, []);
});

test("previews omit reward components, disable search and leave scrolling to the preview page", () => {
  const view = tab => fs.readFileSync(path.join(__dirname, "../pages", tab, "panel.wxml"), "utf8");
  for (const tag of ["fb-add-guide", "fb-share-rewards"]) {
    assert.match(view("index"), new RegExp("<" + tag + ' [^>]*wx:if="{{!themePreview}}"'));
  }
  assert.match(view("discover"), /<input\s[^>]*disabled="{{themePreview}}"/);
  const profile = view("profile");
  assert.match(profile, /scroll-y="{{!themePreview && !profileSheet}}"/);
  assert.match(profile, /refresher-enabled="{{!themePreview && !profileSheet}}"/);
});
