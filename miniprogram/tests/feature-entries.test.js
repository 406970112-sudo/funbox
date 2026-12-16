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
  const watch = () => watchFeatureEntries("home", ({ notebook }, source, state) => states.push([notebook, source, state]));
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
  respond(requests.at(-1), [notebook()]);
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
