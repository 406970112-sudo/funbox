require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const catalog = require("../packages/admin/features/catalog");
const theme = require("../utils/theme");
const controllers = [];
global.Page = page => controllers.push(page);
require("../packages/friends/index/index");
require("../packages/friends/person/index");
delete global.Page;

const flush = () => new Promise(resolve => setImmediate(resolve));
const event = dataset => ({ currentTarget: { dataset } });
const me = { id: "a", name: "小安", code: "123456" };
const friend = { id: "b", name: "阿布", alias: "布丁", category: "同学", favorite: true };
const book = { me, friends: [friend, { id: "c", name: "小可" }], incoming: [], outgoing: [], blocked: [], settings: { searchable: true } };
const messages = { threads: [{ peerId: "b", unread: 3, last: { id: 1, kind: "text", text: "晚上见" } }], invitations: [], unread: 3 };

function mount(t, index = 0, opts = {}) {
  const queue = [], storage = new Map([["accessToken", "current"]]);
  const app = {};
  global.getApp = () => app;
  global.wx = {
    getStorageSync: key => storage.get(key), request: req => queue.push(req),
    showToast() {}, setNavigationBarTitle() {},
  };
  const definition = controllers[index];
  const p = { ...definition, data: structuredClone(definition.data), _tplRunning: true,
    _tplKey: index ? "friends.person" : "friends.index",
    setData(patch, cb) { Object.assign(this.data, patch); cb?.(); } };
  t.after(() => { p.onHide(); delete global.wx; delete global.getApp; });
  p.onLoad(opts);
  p.onShow();
  const reply = (path, data) => {
    const req = queue.shift();
    assert.ok(req?.url.endsWith("/friends/" + path), req?.url || "missing " + path);
    req.success({ data, statusCode: 200 });
    return req.data;
  };
  return { p, storage, reply, queue };
}

test("contact list keeps drafts per account and applies private aliases, unread counts and filters", async t => {
  const { p, storage, reply } = mount(t);
  storage.set("friend-chat-a-draft-peerId=b", "几点出发");
  reply("contacts", book);
  reply("threads", messages);
  await flush();
  assert.equal(p.data.unread, 3);
  assert.equal(p.data.rows[0].title, "布丁");
  assert.equal(p.data.rows[0].peer.initial, "阿");
  assert.equal(p.data.rows[0].summary, "几点出发");
  p.tab(event({ tab: "friends" }));
  reply("contacts", book);
  reply("threads", messages);
  await flush();
  p.filter(event({ name: "同学" }));
  assert.equal(p.data.regular.length, 1);
  assert.equal(p.data.others.length, 0);
  p.search({ detail: { value: "布丁" } });
  assert.equal(p.data.matches[0].id, "b");
  p.onAccessRevoked();
  assert.deepEqual(p.data.rows, []);
  assert.deepEqual(p.data.friends, []);
  assert.deepEqual(p.data.matches, []);
});

test("accepting a request refreshes both lists and offers a direct reply to the new friend", async t => {
  const { p, reply } = mount(t, 0, { tab: "requests" });
  reply("contacts", { ...book, friends: [], incoming: [{ id: "b", name: "阿布", requestId: "r" }] });
  reply("threads", { threads: [] });
  await flush();
  assert.equal(p.data.panel, "requests");
  await p.respond(event({ rid: "r", action: "accept", id: "b" }));
  assert.deepEqual(reply("contacts", { ok: true }), { action: "accept", requestId: "r" });
  await flush();
  reply("contacts", book);
  reply("threads", messages);
  await flush();
  assert.equal(p.data.connected, "b");
  assert.equal(p.data.incoming.length, 0);
  assert.equal(p.data.busy, false);
  assert.equal(p.data.rows[0].summary, "晚上见");
});

test("late replies after account switch cannot repopulate contacts or conversations", async t => {
  const { p, storage, reply } = mount(t);
  storage.set("accessToken", "second");
  p.onShow();
  reply("contacts", book);
  reply("threads", messages);
  await flush();
  assert.equal(p.data.loaded, false);
  reply("contacts", { ...book, me: { id: "other", name: "其他用户" }, friends: [] });
  reply("threads", { threads: [] });
  await flush();
  assert.equal(p.data.me.id, "other");
  assert.deepEqual(p.data.rows, []);
});

test("code lookup sends a trimmed greeting then refreshes by stable id", async t => {
  const { p, reply } = mount(t, 1, { code: "654321" });
  const stranger = { id: "b", name: "阿布", relation: "stranger" };
  reply("person?code=654321", stranger);
  await flush();
  p.show(event({ panel: "request" }));
  p.input({ ...event({ field: "greeting" }), detail: { value: "  一起打球的  " } });
  p.request();
  assert.deepEqual(reply("contacts", { ok: true }), { action: "request", peerId: "b", greeting: "一起打球的" });
  await flush();
  reply("person?id=b", { ...stranger, relation: "outgoing" });
  await flush();
  assert.equal(p.data.info.relation, "outgoing");
  assert.equal(p.data.greeting, "");
  assert.equal(p.data.panel, "");
});

test("all five friend pages share the profile entry, searchable in admin with a seeded, theme-independent icon", () => {
  const pages = require("../utils/template-catalog").filter(p => p.feature === "friends");
  assert.equal(pages.length, 5);
  const features = catalog.prepare([{ id: "friends", name: "好友与消息", audience: "signed_in", enabled: true,
    placements: ["profile"], visiblePlacements: ["profile"] }]);
  const [entry] = catalog.filteredView({ features, search: "群聊", group: "" }, catalog.emptyFilter).items;
  assert.equal(entry.group, "other");
  assert.ok(seed[entry.icon]);
  const markup = fs.readFileSync(__dirname + "/../pages/profile/panel.wxml", "utf8");
  const css = fs.readFileSync(__dirname + "/../pages/profile/panel.wxss", "utf8");
  assert.ok(markup.includes('class="points-coin friend-icon" src="' + entry.icon + '" mode="aspectFit"'));
  assert.match(css, /\.points-coin\s*\{[^}]*width:\s*40rpx;[^}]*height:\s*40rpx;/);
  const rgb = Buffer.from(css.match(/\.friends-row \.friend-icon\s*\{[^}]*background:\s*#(\w{6});/)[1], "hex");
  const { data, width, height } = PNG.sync.read(fs.readFileSync(source(entry.icon)));
  let visible = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] >= 128 && rgb.some((channel, j) => Math.abs(channel - data[i + j]) > 64)) visible++;
  }
  assert.ok(visible > width * height * 0.1);
  for (const id of ["auto", ...Object.keys(theme.THEME_LABELS)]) {
    const snapshot = theme.getThemePreview(id);
    assert.equal(snapshot.effectiveTheme, id === "auto" ? snapshot.serverDefault : id);
    if (snapshot.themeClass) assert.ok(!css.includes("." + snapshot.themeClass + " .friend-icon"));
  }
});

test("a new status has an explicit audience and a mute change never republishes it", async t => {
  const { p, reply } = mount(t);
  const settings = { ...book.settings, showStatus: true, allowCard: true, allowCoplayer: true };
  reply("contacts", { ...book, settings });
  reply("threads", { ...messages, groupCount: 2 });
  await flush();
  assert.equal(p.data.groupCount, 2);
  p.panel(event({ name: "status" }));
  p.setAudience(event({ i: 1 }));
  p.chooseStatus(event({ value: "今晚有空" }));
  p.saveStatus();
  const post = reply("contacts", { ok: true });
  assert.equal(post.settings.statusFavorites, true);
  assert.equal(post.settings.publishStatus, true);
  await flush();
  reply("contacts", { ...book, settings: { ...settings, status: "今晚有空", statusFavorites: true } });
  reply("threads", messages);
  await flush();
  p.panel(event({ name: "preview" }));
  assert.equal(p.data.audience, 1);
  p.toggle({ ...event({ key: "muted" }), detail: { value: true } });
  const prefs = reply("contacts", { ok: true });
  assert.equal(prefs.settings.muted, true);
  assert.equal(prefs.settings.publishStatus, undefined);
});

test("reporting uses existing feedback only after confirmation, with no implicit transcript", async t => {
  const { p, reply, queue } = mount(t, 1, { id: "b" });
  const { acceptPageFeatures } = require("../utils/feature-entries");
  const access = enabled => acceptPageFeatures("current", { viewerRole: "normal",
    features: ["friends", "feedback"].map(id => ({ id, enabled: id === "friends" || enabled,
      audience: "signed_in", maintenance: false, visiblePlacements: ["profile"] })) });
  access(true);
  reply("person?id=b", { ...friend, relation: "friend" });
  await flush();
  assert.equal(p.data.canReport, true);
  let modal;
  wx.showActionSheet = o => o.success({ tapIndex: 1 });
  wx.showModal = o => { modal = o; };
  p.report();
  assert.equal(queue.length, 0);
  modal.success({ confirm: false });
  assert.equal(queue.length, 0);
  p.report();
  access(false);
  modal.success({ confirm: true });
  assert.equal(queue.length, 0);
  access(true);
  p.report();
  const done = modal.success({ confirm: true, content: "收到广告" });
  const req = queue.shift();
  assert.ok(req.url.endsWith("/feedback"));
  assert.deepEqual(req.data, { kind: "problem", description: "举报用户 · 垃圾广告\n用户 ID b\n收到广告" });
  req.success({ statusCode: 200, data: {} });
  await done;
  assert.equal(modal.title, "举报已提交");
});
