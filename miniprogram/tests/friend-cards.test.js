require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { acceptPageFeatures } = require("../utils/feature-entries");
const schedule = require("../utils/meetup-calendar");
const cards = require("../utils/friend-cards");
const { byPage } = require("../utils/battle-links");
const { display } = require("../packages/meetups/shared");
const { buildInviteContent } = require("../utils/invite");
const { available } = require("../utils/friends");
const tick = () => new Promise(resolve => setImmediate(resolve));

const id = "84a2098b-06aa-44fe-a912-75c502094727";
const mid = "ff19a7b5-127a-40f0-920a-f2e260c6efb9";
const now = Date.now();
const m = {
  id: mid, title: "周六棋局", place: "七里茶舍", capacity: 2, status: "open", kind: "board",
  startsAt: new Date(now + 3600000).toISOString(), selfId: "owner",
  members: [{ id: "owner", name: "小禾" }, { id: "other", name: "江江" }],
  queue: [{ id: "waiting", name: "可乐" }], waitlist: true,
};
const feature = (id, where = "discover", enabled = true) =>
  ({ id, enabled, audience: "signed_in", maintenance: false, visiblePlacements: [where] });

function platform(t) {
  const ctx = { token: "signed", user: "me", storage: new Map(), stack: [], nav: [], requests: [], toasts: [],
    access(enabled = true, days = true) {
      acceptPageFeatures(this.token, { viewerRole: "normal", features: [
        feature("friends", "profile", enabled), feature("meetups"), feature("memes"), feature("gomoku"),
        feature("xiangqi", "discover", false), feature("three-card", "home"), feature("days-left", "discover", days),
      ] });
    } };
  global.getCurrentPages = () => ctx.stack;
  global.wx = {
    getStorageSync: key => key === "accessToken" ? ctx.token : key === "funboxUser" ? { id: ctx.user } : structuredClone(ctx.storage.get(key)),
    setStorageSync: (key, value) => ctx.storage.set(key, structuredClone(value)),
    showActionSheet: o => { ctx.sheet = o; },
    request: opts => {
      if (opts.url.includes("/page-entry/")) return {};
      ctx.requests.push(opts);
    },
    navigateTo: o => ctx.nav.push(o.url), navigateBack: o => { ctx.nav.push("back"); o.success?.(); },
    redirectTo: o => ctx.nav.push(o.url), showToast: o => ctx.toasts.push(o.title),
    showModal: o => { ctx.modal = o; },
  };
  ctx.access();
  t.after(() => { delete global.Page; delete global.wx; delete global.getCurrentPages; });
  return ctx;
}
function pageAt(name) {
  let page;
  global.Page = def => { page = { ...def, data: structuredClone(def.data), _tplRuntime: { live: () => true },
    setData(data) { Object.assign(this.data, data); } }; };
  const src = require.resolve("../packages/" + name);
  delete require.cache[src];
  require(src);
  return page;
}
function answer(req, data, statusCode = 200) { req.success({ statusCode, data }); }

test("七款游戏邀请使用原生房间凭据与入口来源，拒绝失效、非房间及跨游戏参数", () => {
  const seed = require("../config/asset-seed");
  for (const item of cards.gameList) {
    assert.ok(seed[item.image]);
    for (const from of ["home", "discover", "recent"]) {
      const key = "game." + item.game;
      const invite = "i".repeat(item.game === "zombie" ? 32 : 22);
      const path = item.game === "zombie" ? "/packages/zombie/game/index?from=" + from + "&invite=" + invite :
        byPage.get(key).invitePath(invite, from);
      const source = { _tplKey: key, _tplPlacement: from, data: { tplReady: true }, onShareAppMessage: () => ({ path }) };
      const card = cards.invitation(source);
      assert.equal(card.game, item.game);
      assert.equal(card.invite, invite);
      assert.equal(card.from, from);
      assert.equal(cards.cardUrl(card), path);
      assert.equal(cards.cardUrl({ ...card, from: "profile" }), "");
      assert.equal(cards.cardUrl({ ...card, invite: invite + "&from=home" }), "");
      assert.equal(cards.invitation({ ...source, onShareAppMessage: () => ({ path: path.split("?")[0] }) }), null);
      assert.equal(cards.invitation({ ...source, data: { tplReady: true, offline: true } }), null);
    }
  }
  assert.equal(cards.cardUrl({ kind: "game", game: "elsewhere", invite: "x".repeat(22), from: "home" }), "");
});
test("记分卡只取房主当前邀请，表情卡只接受图库编号及编码配字", () => {
  const src = { _tplKey: "score.room", data: { tplReady: true, isHost: true, room: { name: "周日局", id } },
    onShareAppMessage: () => ({ path: buildInviteContent("a.b.c") }) };
  for (const key of ["score.pokerRoom", "score.room"]) {
    const card = cards.invitation({ ...src, _tplKey: key });
    assert.equal(card.roomId, id);
    assert.equal(cards.cardUrl(card), src.onShareAppMessage().path);
  }
  src.data.isHost = false;
  assert.equal(cards.invitation(src), null);
  assert.equal(cards.cardUrl({ kind: "room", invite: "invalid" }), "");
  assert.equal(cards.cardUrl({ kind: "meme", memeId: id + "?other" }), "");
  const meme = { kind: "meme", memeId: "online-" + "1".repeat(64), caption: "好耶\n走起！" };
  assert.ok(cards.cardView(meme).memeUrl.endsWith(meme.memeId + "/thumbnail"));
  assert.ok(cards.cardUrl(meme).includes("caption=" + encodeURIComponent(meme.caption)));
  assert.ok(cards.cardUrl({ kind: "recap", meetupId: mid }).includes("/meetups/detail/index?id=" + mid));
});

test("好友入口禁用、账号变更或已消费时均不可重用邀请，导航不泄露房间凭据", t => {
  const c = platform(t);
  const page = {};
  c.stack = [page];
  const card = { kind: "room", roomId: id, invite: "abc.def.xyz" };
  c.access(false);
  assert.equal(available(), false);
  cards.share(page, card);
  cards.choose("battle", { peerId: id });
  assert.deepEqual(c.nav, []);
  c.access();
  cards.share(page, card);
  assert.equal(c.nav.length, 1);
  assert.ok(!c.nav[0].includes(card.invite));
  const key = c.nav[0].split("draft=")[1];
  c.stack.push({});
  c.token = "another";
  assert.equal(cards.takeDraft(key), null);
  c.token = "signed";
  assert.equal(cards.takeDraft(key), null);
});
test("分享页仅列当前可见游戏，聊天来源预选好友，重复点按和失败重试使用同一幂等键", async t => {
  const c = platform(t);
  function fill() {
    const [contacts, groups] = c.requests.splice(0, 2);
    answer(contacts, { friends: [{ id, name: "小鹿", alias: "鹿鹿" }] });
    answer(groups, { groups: [{ id: "g", name: "老友群", memberCount: 4, role: "member" },
      { id: "x", name: "已解散", role: "owner", closed: true }] });
  }
  const source = pageAt("friends/share/index");
  source._tplKey = "friends.share";
  c.stack = [source];
  source.onLoad({ kind: "game", peerId: id });
  source.onShow();
  fill();
  await tick();
  assert.deepEqual(source.data.rows.map(r => r.key), ["gomoku"]);
  source.pick({ currentTarget: { dataset: { key: "gomoku" } } });
  assert.equal(c.nav[0], "/packages/gomoku/table/index?from=discover");
  source.onHide();
  const room = {};
  c.stack.push(room);
  const card = { kind: "game", game: "gomoku", from: "discover", invite: "X".repeat(22) };
  cards.share(room, card);
  const send = pageAt("friends/share/index");
  c.stack.push(send);
  send.onLoad({ draft: c.nav[1].split("draft=")[1] });
  send.onShow();
  fill();
  await tick();
  assert.equal(send.data.selected, "p" + id);
  assert.equal(send.data.recipient, "鹿鹿");
  assert.equal(send.data.rows.length, 2);
  const first = send.send();
  await send.send();
  assert.equal(c.requests.length, 1);
  c.requests[0].fail({ errMsg: "timeout" });
  await first;
  const retry = send.send();
  assert.equal(c.requests[0].data.clientId, c.requests[1].data.clientId);
  assert.deepEqual(c.requests[1].data, { ...card, peerId: id, clientId: c.requests[0].data.clientId });
  answer(c.requests[1], {});
  await retry;
  assert.equal(c.nav.at(-1), "back");
});

test("组局创建成功后建群失败只提示补建，候补用户不能绕过入群确认", async t => {
  const c = platform(t);
  const create = pageAt("meetups/create/index");
  create.visible = true;
  create.setData({ title: m.title, place: m.place, social: true });
  const task = create.submit();
  answer(c.requests[0], m);
  await tick();
  assert.equal(c.requests[1].data.action, "create");
  assert.equal(c.requests[1].data.meetupId, mid);
  answer(c.requests[1], {}, 503);
  await task;
  assert.match(c.nav[0], /created=1&groupFailed=1/);
  const detail = pageAt("meetups/detail/index");
  detail.onLoad({ id: mid });
  detail.visible = true;
  detail.owner = c.token;
  detail.setData({ m: display({ ...m, selfId: "waiting" }) });
  await detail.refreshGroup();
  detail.openGroup();
  assert.equal(c.modal, undefined);
  assert.equal(c.requests.length, 2);
  detail.setData({ m: display({ ...m, selfId: "other" }) });
  const update = detail.refreshGroup();
  answer(c.requests[2], { id: "g", role: "none", memberCount: 1 });
  await update;
  detail.openGroup();
  assert.equal(c.requests.length, 3);
  c.modal.success({ confirm: true });
  assert.deepEqual(c.requests[3].data, { action: "join", groupId: "g", meetupId: mid });
  answer(c.requests[3], { id: "g", role: "member", memberCount: 2 });
  await tick();
  assert.equal(c.nav.at(-1), "/packages/friends/chat/index?groupId=g");
  assert.equal(detail.data.group.active, true);
});

test("受控站内分享组件逐个登记到原生游戏、记分房和表情页面", () => {
  const root = path.resolve(__dirname, "..");
  const catalog = require("../utils/template-catalog");
  for (const key of [...cards.gameList.map(g => "game." + g.game), "score.room", "score.pokerRoom", "meme.detail", "meme.caption"]) {
    const { route } = catalog.find(x => x.key === key);
    const cfg = JSON.parse(fs.readFileSync(path.join(root, route + ".json"), "utf8"));
    assert.equal(cfg.usingComponents["fb-friend-send"], "/components/fb-friend-send/index");
  }
});

function peers(t, data) {
  let component;
  global.Component = def => {
    component = { ...def.methods, data: { ...structuredClone(def.data), ...data }, setData(patch) { Object.assign(this.data, patch); } };
  };
  const file = require.resolve("../components/fb-coplayers/index");
  delete require.cache[file];
  require(file);
  component.listen();
  t.after(() => { component.stop(); delete global.Component; });
  return component;
}

test("组局仅到场双方可点资料，服务端拒绝或异步撤权不跳转", async t => {
  const c = platform(t);
  const page = peers(t, { type: "meetup", scopeId: mid, phase: "started", selfId: "self",
    roster: [{ id: "self", present: true }, { id: "peer", present: true, name: "小满" }, { id: "waiting", present: false }] });
  assert.deepEqual(page.data.players, [{ id: "peer", name: "小满" }]);
  const tap = id => page.open({ currentTarget: { dataset: { id } } });
  await tap("waiting");
  assert.equal(c.requests.length, 0);
  const denied = tap("peer");
  assert.ok(c.requests[0].url.endsWith("/coplayer?meetupId=" + mid + "&memberId=peer"));
  answer(c.requests[0], {}, 403);
  await denied;
  assert.equal(c.nav.length, 0);
  const stale = tap("peer");
  page.data.roster[0].present = false;
  page.refresh();
  answer(c.requests[1], { id });
  await stale;
  assert.deepEqual(page.data.players, []);
  assert.equal(c.nav.length, 0);
  page.data.roster[0].present = true;
  page.refresh();
  c.access(false);
  assert.deepEqual(page.data.players, []);
});

test("记分房排除候场、游客、待确认和已离场，仅按成员编号换取同场账号", async t => {
  const c = platform(t);
  const get = wx.getStorageSync;
  wx.getStorageSync = key => key === "funboxUser" ? { id: "owner" } : get(key);
  const page = peers(t, { type: "room", scopeId: mid, phase: "waiting", selfId: "me",
    roster: [
      { id: "me", status: "active", userId: "owner" },
      { id: "guest", status: "active" },
      { id: "former", status: "left", userId: "former" },
      { id: "pending", status: "active", seatStatus: "pending", userId: "pending" },
      { id: "peer", status: "active", seatStatus: "seated", userId: "account", displayName: "南风" },
    ] });
  assert.deepEqual(page.data.players, []);
  page.data.phase = "settled";
  page.refresh();
  assert.deepEqual(page.data.players, [{ id: "peer", name: "南风" }]);
  const opening = page.open({ currentTarget: { dataset: { id: "peer" } } });
  assert.ok(c.requests[0].url.endsWith("/coplayer?roomId=" + mid + "&memberId=peer"));
  answer(c.requests[0], { id });
  await opening;
  assert.equal(c.nav[0], "/packages/friends/person/index?id=" + id);
  page.data.selfId = "guest";
  page.refresh();
  assert.deepEqual(page.data.players, []);
});

const action = (action, id = mid) => ({ currentTarget: { dataset: { action, id } } });
function detailFor(c, meetup = m) {
  const page = pageAt("meetups/detail/index");
  page.onLoad({ id: meetup.id });
  Object.assign(page, { visible: true, owner: c.token, visit: 1 });
  page.setData({ m: display(meetup) });
  page.refreshSchedule();
  page.load = () => page.refreshSchedule();
  return page;
}
async function saveCalendar(c, page, mode, meetup = m) {
  page.editSchedule(action(mode));
  const saved = mode === "remind" ? c.sheet.success({ tapIndex: 1 }) : c.modal.success({ confirm: true });
  const req = c.requests.at(-1);
  assert.ok(req.url.endsWith("/meetups/" + meetup.id));
  assert.equal(req.header.Authorization, "Bearer " + c.token);
  answer(req, meetup);
  await saved;
}
test("日历默认不导入报名，候补及旁观者不可添加，显式添加后按北京日期更新", async t => {
  const c = platform(t);
  const page = pageAt("days-left/calendar");
  c.stack = [page];
  page.onLoad({});
  await page.fetchMeetups();
  assert.equal(c.requests.length, 0);
  for (const selfId of ["waiting", "visitor"]) {
    const other = detailFor(c, { ...m, selfId });
    assert.equal(other.data.appointment, null);
    other.editSchedule(action("add"));
    assert.equal(c.modal, undefined);
  }
  const detail = detailFor(c);
  detail.editSchedule(action("add"));
  c.modal.success({ confirm: false });
  assert.equal(schedule.hasEntries(c.token), false);
  await saveCalendar(c, detail, "add");
  assert.equal(detail.data.appointment.saved, true);
  assert.doesNotMatch(JSON.stringify(Array.from(c.storage.values())), /七里茶舍|周六棋局/);
  const request = page.fetchMeetups();
  assert.ok(c.requests.at(-1).url.endsWith("/miniprogram/meetups"));
  const changed = { ...m, startsAt: "2030-01-06T23:15:00Z", place: "茶室" };
  answer(c.requests.at(-1), { meetups: [changed, { ...m, id }] });
  await request;
  assert.equal(page.meetings.length, 1);
  assert.equal(page.meetings[0].place, "茶室");
  assert.equal(page.meetings[0].date, "2030-01-07");
  page.openMeetup(action("open"));
  assert.equal(c.nav[0], "/packages/meetups/detail/index?from=discover&id=" + mid);
  const late = page.fetchMeetups();
  page.onHide();
  answer(c.requests.at(-1), { meetups: [] });
  await late;
  assert.deepEqual(page.meetings, []);
  assert.equal(schedule.hasEntries(c.token), true);
});
test("移出日历不退局且保留单独设置的站内提醒，提醒到时一次展示并可读、可关", async t => {
  const c = platform(t);
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  const detail = detailFor(c);
  await saveCalendar(c, detail, "add");
  await saveCalendar(c, detail, "remind");
  assert.equal(detail.data.appointment.minutes, 10);
  assert.deepEqual(c.sheet.itemList, ["不提醒（当前）", "提前 10 分钟", "提前 30 分钟"]);
  const days = pageAt("days-left/index");
  c.stack = [days];
  days.onLoad({});
  days.days.state = { notices: [], records: [] };
  const fetch = async () => {
    const pending = days.fetchMeetups();
    answer(c.requests.at(-1), { meetups: [m] });
    await pending;
    days.paint();
  };
  await fetch();
  assert.equal(days.data.appointments.length, 1);
  days.editMeetup(action("remove"));
  const removed = c.modal.success({ confirm: true });
  answer(c.requests.at(-1), m);
  await removed;
  answer(c.requests.at(-1), { meetups: [m] });
  await tick();
  days.paint();
  assert.equal(days.data.appointments.length, 0);
  assert.equal(days.data.meetingNotices.length, 1);
  assert.equal(days.data.meetingUnread, 0);
  clock += 50 * 60000;
  await fetch();
  assert.equal(days.data.meetingUnread, 1);
  assert.equal(days.data.meetingNotices[0].due, true);
  await days.inbox();
  assert.equal(days.data.meetingUnread, 0);
  days.closeSheet();
  await fetch();
  assert.equal(days.data.meetingUnread, 0);
  assert.equal(c.toasts.filter(x => x.includes(m.title)).length, 1);
  detail.refreshSchedule();
  detail.editSchedule(action("remind"));
  const off = c.sheet.success({ tapIndex: 0 });
  answer(c.requests.at(-1), m);
  await off;
  assert.equal(schedule.hasEntries(c.token), false);
  assert.equal(c.requests.every(req => req.method === "GET"), true);
});
test("切号、入口收回、确认期间退局与时间变更均不误存，旧报名记录不复活", async t => {
  const c = platform(t);
  const detail = detailFor(c);
  detail.editSchedule(action("add"));
  const pending = c.modal.success({ confirm: true });
  c.access(true, false);
  answer(c.requests.at(-1), m);
  await pending;
  assert.equal(schedule.hasEntries(c.token), false);
  c.access();
  for (const changed of [{ ...m, selfId: "" }, { ...m, startsAt: new Date(now + 120000).toISOString() }]) {
    await saveCalendar(c, detail, "add", changed);
    assert.equal(schedule.hasEntries(c.token), false);
  }
  await saveCalendar(c, detail, "add");
  c.user = "other";
  c.token = "other-token";
  c.access();
  assert.equal(schedule.hasEntries(c.token), false);
  assert.equal(schedule.sync(c.token, [m], true).length, 0);
  c.user = "me";
  c.token = "signed";
  c.access();
  for (const roster of [[], [{ ...m, status: "cancelled" }], [{ ...m, selfId: "waiting" }],
    [{ ...m, selfId: "new", members: [{ id: "new" }] }]]) {
    if (!schedule.hasEntries(c.token)) {
      detail.refreshSchedule();
      await saveCalendar(c, detail, "add");
    }
    assert.deepEqual(schedule.sync(c.token, roster, true), []);
    assert.equal(schedule.hasEntries(c.token), false);
    assert.deepEqual(schedule.sync(c.token, [m], true), []);
  }
});

test("站内配字卡还原两行原文、字体样式和字号，异常样式使用默认值", t => {
  platform(t);
  const page = pageAt("meme/caption/index");
  page.loadSourceImage = () => {};
  const payload = { kind: "meme", memeId: "a".repeat(64), caption: "好耶！\n周末见", captionStyle: "yellow", captionSize: 46 };
  const url = cards.cardUrl(payload);
  const options = Object.fromEntries(url.split("?")[1].split("&").map(s => s.split("=")));
  page.onLoad(options);
  assert.equal(page.data.position, "both");
  assert.equal(page.data.topText, "好耶！");
  assert.equal(page.data.bottomText, "周末见");
  assert.equal(page.data.style, "yellow");
  assert.equal(page.data.fontSize, 46);
  page.onLoad({ ...options, style: "unknown", size: "999" });
  assert.equal(page.data.style, "banner");
  assert.equal(page.data.fontSize, 38);
});
