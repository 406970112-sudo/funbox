require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const seed = require("../config/asset-seed");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { chinaTime, meetupCard, watchNextMeetup } = require("../utils/meetup-entry");
const { display, themedPage } = require("../packages/meetups/shared");
const theme = require("../utils/theme");
const { discoverPath } = require("../utils/discover-entries");

test("shared artwork, meetup icons and covers use the asset cache", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file));
  const entry = "illustrations/meetup-entry.png";
  for (const file of ["utils/home-layout.js", "templates/discover-entry.wxml"]) {
    assert.ok(read(file).toString().includes(entry), file);
  }
  const template = read("packages/meetups/shared.wxml").toString();
  const assets = Array.from(template.matchAll(/<fb-asset[^>]* src="(meetups\/[^"]+)"/g), match => match[1]);
  assert.equal(new Set(assets.filter(file => file.endsWith(".png"))).size, 3);
  assert.ok(template.includes('src="' + entry + '"'));
  assert.match(template, /<fb-asset[^>]*src="illustrations\/party-entry.png"/);
  assert.equal(fs.readFileSync(source(entry)).subarray(0, 4).toString("hex"), "89504e47");
  for (const season of ["sunny", "winter"]) assert.ok(assets.includes("meetups/" + season + ".jpg"));
  for (const file of assets) {
    const signature = file.endsWith(".png") ? "89504e47" : "ffd8";
    assert.ok(seed[file], file);
    assert.equal(fs.readFileSync(source(file)).subarray(0, signature.length / 2).toString("hex"), signature, file);
  }
});

const id = "154fa415-f3c8-4c48-bd92-c8d32b451234";
const members = ["小满", "可可", "阿哲", "小梨"].map((name, i) => ({ name, id: "p" + i }));
const meetup = {
  id, title: "周末麻将局", place: "茶室", startsAt: "2026-12-19T11:00:00Z",
  kind: "mahjong", status: "open", capacity: 4, waitlist: true, members, queue: [], selfId: "p0",
};

function platform(t, token = "user") {
  const storage = { accessToken: token };
  const nav = [], colors = [], requests = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: key => delete storage[key],
    navigateTo: ({ url }) => nav.push(url),
    redirectTo: ({ url }) => nav.push(url),
    setNavigationBarColor: options => colors.push(options.backgroundColor),
    request: options => requests.push(options),
    showToast() {},
  };
  t.after(() => { delete global.wx; delete global.Page; delete global.Component; theme.resetThemeMemoryForTest(); });
  return { storage, nav, requests, colors };
}
function mount(route) {
  let definition;
  global.Page = p => { definition = p; };
  global.Component = ({ data, methods }) => { definition = { data, ...methods }; };
  const filename = require.resolve("../" + route + (route.startsWith("pages/") ? "/panel" : "/index"));
  delete require.cache[filename];
  require(filename);
  return { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
}

test("meetup entry uses Beijing time, handles waitlist and stops showing finished events", () => {
  assert.equal(chinaTime(meetup.startsAt).label, "12月19日 周六 19:00");
  const now = Date.parse("2026-12-18T15:59:00Z");
  assert.equal(meetupCard(meetup, now).label, "已成局");
  assert.equal(meetupCard({ ...meetup, members: members.slice(0, 3) }, now).label, "还差 1 人");
  assert.equal(meetupCard(meetup, Date.parse("2026-12-19T09:00:00Z")).label, "还有 2 小时");
  assert.equal(meetupCard(meetup, Date.parse(meetup.startsAt)).label, "立即开局");
  assert.equal(meetupCard({ ...meetup, queue: [{ id: "me" }], selfId: "me" }, now).label, "候补第 1 位");
  assert.equal(meetupCard({ ...meetup, status: "started", roomId: "room" }, now).label, "进入记分");
  for (const status of ["ended", "cancelled"]) assert.equal(meetupCard({ ...meetup, status }), null);
});

test("late home requests cannot display a prior account's next meetup", async t => {
  const { storage, requests } = platform(t);
  const shown = [];
  const stop = watchNextMeetup(item => shown.push(item));
  assert.ok(requests[0].url.endsWith("/meetups?next=1"));
  storage.accessToken = "other";
  requests[0].success({ statusCode: 200, data: { meetups: [meetup] } });
  await new Promise(resolve => setImmediate(resolve));
  stop();
  assert.deepEqual(shown, []);
});

test("home and discover route to list, creation with login, and next event", t => {
  const { nav, storage } = platform(t, "");
  const home = mount("pages/index");
  const open = create => home.openMeetups({ currentTarget: { dataset: { create } } });
  open(false);
  assert.equal(nav.length, 0);
  home.data.featureEntries = { meetups: "visible" };
  open(false);
  open(true);
  storage.accessToken = "user";
  open(true);
  home.data.nextMeetup = { id };
  open(false);
  const discover = mount("pages/discover");
  discover.data.featureEntries = { meetups: "visible" };
  discover.openMeetups();
  assert.deepEqual(nav.map(decodeURIComponent), [
    discoverPath("meetups") + "?from=home", "/pages/auth/index?mode=login&returnTo=/packages/meetups/create/index",
    "/packages/meetups/create/index", "/packages/meetups/detail/index?id=" + id, discoverPath("meetups"),
  ]);
});

test("meetup pages switch both ways between sunny, winter and server default and unsubscribe", t => {
  const { colors } = platform(t);
  const definition = themedPage({ data: {} });
  const page = { ...definition, setData(patch) { Object.assign(this.data, patch); } };
  page.onShow();
  assert.equal(page.data.themeClass, "");
  theme.setUserThemeChoice("winter");
  assert.equal(page.data.isWinter, true);
  theme.setUserThemeChoice("default");
  assert.equal(page.data.themeClass, "");
  theme.setServerThemeCache({ defaultTheme: "winter", revision: 1 });
  assert.equal(page.data.isWinter, false);
  theme.setUserThemeChoice("auto");
  assert.equal(page.data.themeClass, "theme-winter");
  page.onHide();
  theme.setUserThemeChoice("default");
  assert.equal(page.data.snowPaused, true);
  assert.equal(page.data.isWinter, true);
  page.onShow();
  assert.equal(page.data.isWinter, false);
  assert.deepEqual(colors, ["#f5f7fa", "#d7e7fb", "#f5f7fa", "#d7e7fb", "#f5f7fa"]);
  page.onUnload();
});

test("invitation and readiness distinguish a guest, waiting member, host and checked-in member", t => {
  const { nav } = platform(t, "");
  const detail = mount("packages/meetups/detail");
  detail.data.m = display({ ...meetup, selfId: "" });
  assert.equal(detail.data.m.action, "wait");
  detail.primary();
  assert.deepEqual(nav, ["/pages/auth/index?mode=login"]);
  assert.equal(detail.onShareAppMessage().path, "/packages/meetups/detail/index?id=" + id);
  assert.equal(display({ ...meetup, selfId: "", waitlist: false }).action, "");
  assert.equal(display({ ...meetup, selfId: "", members: members.slice(0, 3) }).action, "join");
  assert.equal(display({ ...meetup, selfId: "p1" }).action, "leave");
  assert.equal(display({ ...meetup, status: "started", kind: "meal" }).action, "finish");
  assert.equal(display({ ...meetup, status: "started", selfId: "p2" }).action, "");
  assert.equal(display({ ...meetup, status: "ended", roomId: "room" }).label, "查看结算");
});

test("create retries the same request after network loss and suppresses duplicate taps", async t => {
  const { requests, nav } = platform(t);
  const page = mount("packages/meetups/create");
  page.visible = true;
  page.setData({ title: "  周末聚会 ", place: "茶室" });
  const first = page.submit();
  await page.submit();
  assert.equal(requests.length, 1);
  requests[0].fail({ errMsg: "timeout" });
  await first;
  assert.equal(page.data.busy, false);
  const retry = page.submit();
  assert.equal(requests[1].data.requestId, requests[0].data.requestId);
  assert.equal(requests[1].data.title, "周末聚会");
  requests[1].success({ statusCode: 201, data: { id } });
  await retry;
  assert.equal(nav[0], "/packages/meetups/detail/index?id=" + id + "&created=1");
});

test("host only sends the checked-in members and opens the account score room", async t => {
  const { requests, nav } = platform(t);
  const page = mount("packages/meetups/detail");
  page.onLoad({ id });
  page.visible = true;
  page.sequence = 1;
  page.data.m = display(meetup);
  page.primary();
  page.toggle({ currentTarget: { dataset: { id: "p2" } } });
  page.start();
  assert.deepEqual(requests[0].data, { action: "start", present: ["p0", "p1", "p3"], roster: ["p0", "p1", "p2", "p3"] });
  requests[0].success({ statusCode: 200, data: { ...meetup, status: "started", roomId: "board" } });
  await new Promise(resolve => setImmediate(resolve));
  page.onUnload();
  assert.deepEqual(nav, ["/pages/score/room/index?identity=account&roomId=board"]);
});
