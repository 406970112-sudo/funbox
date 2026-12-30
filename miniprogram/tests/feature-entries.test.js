const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");

function setup(t) {
  const storage = {};
  const requests = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    request: options => requests.push(options),
  };
  t.after(() => { delete global.wx; });
  const modulePath = require.resolve("../utils/feature-entries");
  const freshUtility = () => {
    delete require.cache[modulePath];
    return require(modulePath);
  };
  return { ...freshUtility(), freshUtility, requests, storage };
}

const nextTick = () => new Promise(resolve => setImmediate(resolve));
const respond = (request, features, viewerRole = "") => {
  request.success({ statusCode: 200, data: { features, viewerRole } });
};
const notebook = (changes = {}) => ({
  id: "notebook", enabled: true, visiblePlacements: ["home", "discover", "profile", "recent"],
  audience: "all", maintenance: false, ...changes,
});
const holidays = (changes = {}) => notebook({ id: "holidays", visiblePlacements: ["home", "discover", "recent"], ...changes });

test("三个版本各自缓存入口，拒绝其他版本的首页布局，旧服务端仅兼容正式版", async t => {
  const { freshUtility, requests, storage } = setup(t);
  const key = "funbox.feature-entries.v1";
  storage[key] = [notebook({ maintenance: true })];
  function load(envVersion) {
    wx.getAccountInfoSync = () => ({ miniProgram: { envVersion } });
    const api = freshUtility();
    const cached = [];
    api.watchFeatureAccess("notebook", (state, source) => cached.push([state, source]));
    return { ...api, initial: cached[0] };
  }
  const data = { features: [notebook()], viewerRole: "", homeLayout: { ids: ["notebook"] } };
  for (const configVersion of ["trial", "develop"]) {
    const api = load(configVersion);
    assert.deepEqual(api.initial, ["available", "defaults"]);
    const states = [];
    api.watchFeatureEntries("home", (_, source, state) => states.push(state));
    assert.equal(requests.at(-1).header["X-Mini-Env-Version"], configVersion);
    const features = configVersion === "trial" ? [notebook()] : [notebook({ audience: "vip" })];
    requests.at(-1).success({ statusCode: 200, data: { ...data, features, configVersion } });
    await nextTick();
    assert.equal(api.getFeatureEntriesSnapshot("home").entries.notebook, configVersion === "trial" ? "visible" : "hidden");
    assert.deepEqual(api.getFeatureEntriesSnapshot("home").layout, data.homeLayout);
    for (const other of ["release", undefined, configVersion === "trial" ? "develop" : "trial"]) {
      assert.equal(api.acceptPageFeatures("", { ...data, configVersion: other }), false);
      assert.equal(api.getFeatureEntriesSnapshot("home").entries.notebook, "hidden");
      assert.equal(api.getFeatureEntriesSnapshot("home").layout, undefined);
    }
    assert.deepEqual(states, ["loading", "ready", "failed"]);
  }
  assert.deepEqual(storage[key], [notebook({ maintenance: true })]);
  const release = load("release");
  assert.deepEqual(release.initial, ["maintenance", "cached"]);
  assert.equal(requests.at(-1).header["X-Mini-Env-Version"], undefined);
  assert.equal(release.acceptPageFeatures("", { ...data, configVersion: "develop" }), false);
  assert.equal(release.acceptPageFeatures("", { ...data, configVersion: "trial" }), false);
  assert.equal(release.acceptPageFeatures("", data), true);
  assert.deepEqual(load("trial").initial, ["available", "cached"]);
  assert.deepEqual(load("develop").initial, ["restricted", "cached"]);
});

test("还有几天按发现和最近使用分别生效，不开放首页和我的", t => {
  const { acceptPageFeatures, getFeatureEntriesSnapshot } = setup(t);
  const publish = changes => acceptPageFeatures("", { viewerRole: "", features: [notebook({ id: "days-left", ...changes })] });
  const status = () => ["home", "discover", "recent", "profile"].map(key => getFeatureEntriesSnapshot(key).entries.daysLeft);
  publish({});
  assert.deepEqual(status(), [undefined, "visible", "visible", undefined]);
  publish({ visiblePlacements: ["recent"], maintenance: true });
  assert.deepEqual(status(), [undefined, "hidden", "maintenance", undefined]);
  publish({ audience: "signed_in" });
  assert.deepEqual(status(), [undefined, "hidden", "hidden", undefined]);
});

for (const id of ["fishing", "paws", "panda", "hotstreet", "party"]) test(id + " 按位置、开放对象和维护状态显示，缺少新策略时隐藏", t => {
  const { acceptPageFeatures, getFeatureEntriesSnapshot } = setup(t);
  const snapshot = () => ["home", "discover", "recent"].map(p => getFeatureEntriesSnapshot(p).entries[id]);
  const publish = features => acceptPageFeatures("", { viewerRole: "", features });
  const game = changes => holidays({ id, ...changes });
  const hidden = ["hidden", "hidden", "hidden"];
  assert.deepEqual(snapshot(), hidden);
  publish([game({ visiblePlacements: ["home", "recent"] })]);
  assert.deepEqual(snapshot(), ["visible", "hidden", "visible"]);
  publish([game({ maintenance: true, visiblePlacements: ["discover"] })]);
  assert.deepEqual(snapshot(), ["hidden", "maintenance", "hidden"]);
  publish([game({ audience: "signed_in" })]);
  assert.deepEqual(snapshot(), hidden);
  publish([game({})]);
  assert.deepEqual(snapshot(), ["visible", "visible", "visible"]);
  publish([holidays()]);
  assert.deepEqual(snapshot(), hidden);
});

test("旧版缓存与实时策略都不能恢复已移除的好友入口", async t => {
  const { watchFeatureEntries, requests, storage } = setup(t);
  const legacy = notebook({ id: "friends", audience: "signed_in", visiblePlacements: ["profile"] });
  storage[ACCESS_TOKEN_STORAGE_KEY] = "account-token";
  storage["funbox.feature-entries.v1"] = [legacy];
  const updates = [];
  watchFeatureEntries("profile", entries => updates.push(entries));
  respond(requests[0], [legacy, notebook()], "normal");
  await nextTick();
  assert.deepEqual(updates.map(entries => entries.notebook), ["hidden", "visible"]);
  assert.ok(updates.every(entries => !Object.hasOwn(entries, "friends")));
  assert.deepEqual(storage["funbox.feature-entries.v1"].map(({ id }) => id), ["notebook"]);
});

test("the retired lottery entry has no page registration or discover tile", () => {
  assert.equal(require("../app.json").subPackages.some(({ root }) => root === "packages/lottery"), false);
  for (const page of ["pages/index", "pages/discover", "packages/discover/index"]) {
    const template = fs.readFileSync(path.resolve(__dirname, "..", page, "index.wxml"), "utf8");
    assert.doesNotMatch(template, /featureEntries\.lottery|discover-lottery/);
  }
});

test("the retired lottery entry is ignored in cached and refreshed settings", async t => {
  const { watchFeatureEntries, requests, storage } = setup(t);
  const legacyLottery = holidays({ id: "lottery" });
  storage["funbox.feature-entries.v1"] = [legacyLottery];
  const entries = [];
  for (const place of ["home", "discover", "recent"]) watchFeatureEntries(place, result => entries.push(result));
  respond(requests[0], [legacyLottery, holidays()]);
  await nextTick();
  assert.deepEqual(entries.map(result => result.holidays), ["hidden", "hidden", "hidden", "visible", "visible", "visible"]);
  assert.ok(entries.every(result => !Object.hasOwn(result, "lottery")));
  assert.deepEqual(storage["funbox.feature-entries.v1"].map(({ id }) => id), ["holidays"]);
});

test("guests do not see a cached holiday entry before the public settings confirm it", async t => {
  const { watchFeatureEntries, requests, storage } = setup(t);
  storage["funbox.feature-entries.v1"] = [holidays()];
  const placements = ["home", "discover", "recent"];
  const current = {};
  for (const place of placements) watchFeatureEntries(place, entries => { current[place] = entries.holidays; });
  assert.deepEqual(current, { home: "hidden", discover: "hidden", recent: "hidden" });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].header.Authorization, undefined);
  respond(requests[0], [holidays({ enabled: false })]);
  await nextTick();
  assert.deepEqual(current, { home: "hidden", discover: "hidden", recent: "hidden" });
});

test("a guest can see a public entry from a text JSON response, but a failed refresh hides it", async t => {
  const { watchFeatureEntries, requests } = setup(t);
  const updates = [];
  watchFeatureEntries("home", entries => updates.push(entries.holidays));
  requests[0].success({ statusCode: 200, data: JSON.stringify({ features: [holidays()], viewerRole: "" }) });
  await nextTick();
  assert.deepEqual(updates, ["hidden", "visible"]);

  watchFeatureEntries("home", entries => updates.push(entries.holidays));
  requests[1].fail({ errMsg: "network down" });
  await nextTick();
  assert.equal(updates.at(-1), "hidden");
});

test("a login-only entry appears after login and disappears again after logout", async t => {
  const { watchFeatureEntries, watchFeatureAccess, requests, storage } = setup(t);
  const settings = [holidays({ audience: "signed_in" })];
  const entries = [];
  const access = [];
  const watch = () => {
    watchFeatureEntries("discover", result => entries.push(result.holidays));
    watchFeatureAccess("holidays", result => access.push(result));
  };
  watch();
  respond(requests.at(-1), settings);
  await nextTick();
  assert.equal(entries.at(-1), "hidden");
  assert.equal(access.at(-1), "restricted");

  storage[ACCESS_TOKEN_STORAGE_KEY] = "account-token";
  watch();
  respond(requests.at(-1), settings, "normal");
  await nextTick();
  assert.equal(entries.at(-1), "visible");
  assert.equal(access.at(-1), "available");

  delete storage[ACCESS_TOKEN_STORAGE_KEY];
  watch();
  assert.equal(entries.at(-1), "hidden");
  respond(requests.at(-1), settings);
  await nextTick();
  assert.equal(entries.at(-1), "hidden");
  assert.equal(access.at(-1), "restricted");
});

test("master and placement visibility are independent of access through an existing link", async t => {
  const { watchFeatureEntries, watchFeatureAccess, requests } = setup(t);
  const home = [];
  const recent = [];
  const access = [];
  watchFeatureEntries("home", entries => home.push(entries));
  watchFeatureEntries("recent", entries => recent.push(entries));
  watchFeatureAccess("notebook", status => access.push(status));
  assert.equal(home.at(-1).notebook, "hidden");
  assert.equal(home.at(-1).website, "hidden");
  assert.equal(requests.length, 1);
  respond(requests[0], [notebook({ visiblePlacements: ["recent"] })]);
  await nextTick();
  assert.equal(home.at(-1).notebook, "hidden");
  assert.equal(recent.at(-1).notebook, "visible");
  assert.equal(access.at(-1), "available");

  watchFeatureEntries("recent", entries => recent.push(entries));
  respond(requests.at(-1), [notebook({ enabled: false, visiblePlacements: ["recent"] })]);
  await nextTick();
  assert.equal(recent.at(-1).notebook, "hidden");
});

test("failed refreshes use the last good public configuration and maintenance has its own state", async t => {
  const { watchFeatureEntries, watchFeatureAccess, freshUtility, requests } = setup(t);
  const updates = [];
  watchFeatureEntries("profile", entries => updates.push(entries));
  respond(requests[0], [notebook({ maintenance: true })]);
  await nextTick();
  assert.equal(updates.at(-1).notebook, "maintenance");

  const reloaded = freshUtility();
  const status = [];
  reloaded.watchFeatureAccess("notebook", (value, source) => status.push([value, source]));
  assert.deepEqual(status.at(-1), ["maintenance", "cached"]);
  requests.at(-1).fail({ errMsg: "network down" });
  await nextTick();
  assert.deepEqual(status.at(-1), ["maintenance", "failed"]);
  assert.equal(typeof watchFeatureAccess, "function");
});

test("an old account response cannot overwrite a new account audience", async t => {
  const { watchFeatureEntries, requests, storage } = setup(t);
  const first = [];
  const second = [];
  storage[ACCESS_TOKEN_STORAGE_KEY] = "first-token";
  storage.funboxUser = { id: "first", role: "svip" };
  watchFeatureEntries("discover", entries => first.push(entries));
  assert.equal(requests[0].header.Authorization, "Bearer first-token");

  storage[ACCESS_TOKEN_STORAGE_KEY] = "second-token";
  storage.funboxUser = { id: "second", role: "normal" };
  watchFeatureEntries("discover", entries => second.push(entries));
  respond(requests[1], [notebook({ audience: "vip" })], "normal");
  await nextTick();
  assert.equal(second.at(-1).notebook, "hidden");

  respond(requests[0], [notebook({ audience: "all" })], "svip");
  await nextTick();
  assert.equal(first.length, 1);

  watchFeatureEntries("discover", entries => second.push(entries));
  assert.equal(second.at(-1).notebook, "hidden");
  respond(requests[2], [notebook({ audience: "vip" })], "admin");
  await nextTick();
  assert.equal(second.at(-1).notebook, "hidden", "the web admin role does not grant member-only feature access");

  watchFeatureEntries("discover", entries => second.push(entries));
  respond(requests[3], [notebook({ audience: "vip" })], "svip");
  await nextTick();
  assert.equal(second.at(-1).notebook, "visible");
});

test("loading, failure and a successfully hidden entry report distinct states across retries", async t => {
  const { watchFeatureEntries, requests, storage } = setup(t);
  const states = [];
  let stop;
  const watch = () => {
    stop?.();
    stop = watchFeatureEntries("home", ({ notebook }, source, state) => states.push([notebook, source, state]));
  };
  watch();
  requests.at(-1).fail({ errMsg: "network down" });
  await nextTick();
  watch();
  respond(requests.at(-1), [notebook({ enabled: false })]);
  await nextTick();
  assert.deepEqual(states, [
    ["hidden", "defaults", "loading"], ["hidden", "failed", "failed"],
    ["hidden", "defaults", "loading"], ["hidden", "live", "ready"],
  ]);
  watch();
  respond(requests.at(-1), [notebook({ maintenance: true })]);
  await nextTick();
  assert.deepEqual(states.at(-1), ["maintenance", "live", "ready"]);
  storage[ACCESS_TOKEN_STORAGE_KEY] = "another-user";
  watch();
  assert.deepEqual(states.at(-1), ["hidden", "cached", "loading"]);
  respond(requests.at(-1), [notebook()], "normal");
  await nextTick();
  assert.deepEqual(states.at(-1), ["visible", "live", "ready"]);
});

test("gift ledger visibility follows discover and recent placements independently", async t => {
  const { watchFeatureEntries, requests } = setup(t);
  const latest = {};
  const watch = () => {
    for (const place of ["home", "discover", "recent"]) {
      watchFeatureEntries(place, entries => { latest[place] = entries.giftLedger; });
    }
  };
  watch();
  assert.equal(latest.discover, "hidden");
  respond(requests[0], [notebook({ id: "gift-ledger", visiblePlacements: ["discover"] })]);
  await nextTick();
  assert.deepEqual(latest, { home: undefined, discover: "visible", recent: "hidden" });
  watch();
  respond(requests.at(-1), [notebook({ id: "gift-ledger", maintenance: true })]);
  await nextTick();
  assert.equal(latest.recent, "maintenance");
  assert.equal(latest.discover, "maintenance");
});

test("new panels hide earlier grants, share one check, and ignore a previous activation's response", async t => {
  const c = setup(t);
  const last = {};
  const subscribe = place => c.watchFeatureEntries(place, (entries, source, state) => {
    last[place] = [entries.notebook, state];
  });
  const first = subscribe("home");
  respond(c.requests[0], [notebook()]);
  await nextTick();
  assert.deepEqual(last.home, ["visible", "ready"]);
  first();
  const stopDiscover = subscribe("discover");
  const stopRecent = subscribe("recent");
  assert.deepEqual(last.discover, ["hidden", "loading"]);
  assert.deepEqual(last.recent, ["hidden", "loading"]);
  assert.equal(c.requests.length, 2);
  stopDiscover();
  stopRecent();
  const stopHome = subscribe("home");
  assert.equal(c.requests.length, 3);
  respond(c.requests[1], [notebook()]);
  await nextTick();
  assert.deepEqual(last.home, ["hidden", "loading"]);
  respond(c.requests[2], [notebook({ enabled: false })]);
  await nextTick();
  assert.deepEqual(last.home, ["hidden", "ready"]);
  stopHome();
  c.invalidateFeatureEntries();
  assert.equal(c.hasActiveEntryWatchers(), false);
  assert.equal(c.requests.length, 3);
});

test("combined page authorization feeds child controls once, with targeted invalidation and silent refresh", async t => {
  const c = setup(t);
  const entry = { id: "notebook", placement: "home" };
  const payload = { viewerRole: "", features: [notebook(), holidays()] };
  const observed = [];
  const stopListener = c.onFeatureSnapshot(token => observed.push(c.validateConfirmedEntry(token, entry)));
  assert.equal(c.acceptPageFeatures("", payload, c.beginPageFeatures(), entry), true);
  const updates = [];
  const stop = c.watchFeatureEntries("home", (values, source, state) => {
    updates.push([values.notebook, values.holidays, state]);
  }, { useConfirmed: true });
  assert.equal(c.requests.length, 0);
  assert.deepEqual(updates, [["visible", "visible", "ready"]]);
  const old = c.beginPageFeatures();
  c.invalidateFeatureEntries("notebook");
  assert.deepEqual(updates.at(-1), ["hidden", "visible", "ready"]);
  assert.equal(c.acceptPageFeatures("", payload, old, entry), false);
  assert.deepEqual(observed, ["visible", "hidden"], "cross-links hide before the new response");
  respond(c.requests[0], [notebook({ enabled: false }), holidays()]);
  await nextTick();
  assert.equal(updates.length, 2, "an unchanged view does not render twice");
  c.refreshActiveEntries();
  assert.equal(updates.length, 2);
  c.requests[1].fail({ errMsg: "network down" });
  await nextTick();
  assert.deepEqual(updates.at(-1), ["hidden", "hidden", "failed"]);
  assert.deepEqual(observed, ["visible", "hidden", "hidden", "failed"]);
  stop();
  stopListener();
});

test("newer decisions win out of order, and malformed roles, duplicate settings and identity changes fail closed", async t => {
  const c = setup(t);
  const entry = { id: "notebook", placement: "home" };
  const visible = { features: [notebook()], viewerRole: "" };
  const old = c.beginPageFeatures();
  assert.equal(c.acceptPageFeatures("", visible, c.beginPageFeatures(), entry), true);
  assert.equal(c.acceptPageFeatures("", visible, old, entry), true);
  assert.equal(c.acceptPageFeatures("", { features: [notebook({ maintenance: true })], viewerRole: "" }, c.beginPageFeatures(), entry), false);
  assert.equal(c.acceptPageFeatures("", visible, old, entry), false);
  assert.equal(c.validateConfirmedEntry("", entry), "maintenance");
  const duplicate = { features: [notebook({ enabled: false }), notebook(), holidays()], viewerRole: "" };
  assert.equal(c.acceptPageFeatures("", duplicate, c.beginPageFeatures(), entry), false);
  assert.equal(c.validateConfirmedEntry("", entry), "hidden");
  assert.equal(c.acceptPageFeatures("", visible, c.beginPageFeatures(), entry), true);
  const oldUser = c.beginPageFeatures();
  c.storage[ACCESS_TOKEN_STORAGE_KEY] = "next";
  assert.equal(c.acceptPageFeatures("", visible, oldUser, entry), false);
  assert.equal(c.getFeatureEntriesSnapshot("home").entries.notebook, "hidden");
  assert.equal(c.acceptPageFeatures("next", visible, c.beginPageFeatures(), entry), false);
  assert.equal(c.validateConfirmedEntry("next", entry), "failed");
  assert.equal(c.acceptPageFeatures("next", { ...visible, viewerRole: "normal" }, c.beginPageFeatures(), entry), true);
  assert.equal(c.validateConfirmedEntry("next", entry), "visible");
});

test("a targeted update cannot reveal cached cards on a panel still waiting for a new check", async t => {
  const c = setup(t);
  c.acceptPageFeatures("", { features: [notebook(), holidays()], viewerRole: "" });
  const states = [];
  const stop = c.watchFeatureEntries("home", ({ notebook, holidays }) => states.push([notebook, holidays]));
  c.invalidateFeatureEntries("holidays");
  respond(c.requests[0], [notebook(), holidays()]);
  await nextTick();
  assert.deepEqual(states, [["hidden", "hidden"]]);
  respond(c.requests[1], [notebook()]);
  await nextTick();
  assert.deepEqual(states.at(-1), ["visible", "hidden"]);
  stop();
});

test("布局推送比正在请求的旧配置更早到达时，补取新布局且不清空入口", async t => {
  const c = setup(t);
  const seen = [];
  const stop = c.watchFeatureEntries("home", (_, source, state, layout) => seen.push(layout?.revision ?? state));
  const pending = c.refreshActiveEntries({ layoutChanged: true });
  function reply(revision, id) {
    c.requests[revision].success({ statusCode: 200, data: {
      viewerRole: "", features: [notebook(), holidays()], homeLayout: { ids: [id], revision },
    } });
  }
  reply(0, "notebook");
  await nextTick();
  reply(1, "holidays");
  await pending;
  assert.deepEqual(seen, ["loading", 0, 1]);
  stop();
});

test("仅改变首页布局也会更新卡片，迟到的旧快照不能覆盖已生效的布局", t => {
  const c = setup(t);
  const seen = [];
  const stop = c.watchFeatureEntries("home", (entries, source, state, layout) => {
    if (state === "ready") seen.push(layout.ids);
  });
  const payload = (ids, revision) => ({ viewerRole: "", features: [notebook(), holidays()], homeLayout: { ids, revision } });
  c.acceptPageFeatures("", payload(["notebook"], 0));
  const old = c.beginPageFeatures();
  c.acceptPageFeatures("", payload(["holidays", "notebook"], 1));
  c.acceptPageFeatures("", payload(["notebook"], 0), old);
  assert.deepEqual(seen, [["notebook"], ["holidays", "notebook"]]);
  stop();
});
