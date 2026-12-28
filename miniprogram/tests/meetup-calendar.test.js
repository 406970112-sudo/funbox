require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { acceptPageFeatures } = require("../utils/feature-entries");
const schedule = require("../utils/meetup-calendar");
const { display } = require("../packages/meetups/shared");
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
const feature = (id, enabled = true) =>
  ({ id, enabled, audience: "signed_in", maintenance: false, visiblePlacements: ["discover"] });

function platform(t) {
  const ctx = { token: "signed", user: "me", storage: new Map(), stack: [], nav: [], requests: [], toasts: [],
    access(days = true) {
      acceptPageFeatures(this.token, { viewerRole: "normal", features: [
        feature("meetups"), feature("days-left", days),
      ] });
    } };
  global.getCurrentPages = () => ctx.stack;
  global.wx = {
    getStorageSync: key => key === "accessToken" ? ctx.token : key === "funboxUser" ? { id: ctx.user } : structuredClone(ctx.storage.get(key)),
    setStorageSync: (key, value) => ctx.storage.set(key, structuredClone(value)),
    showActionSheet: o => { ctx.sheet = o; },
    request: opts => {
      if (opts.url.includes("/page-entry/") || opts.url.endsWith("/miniprogram/theme")) return {};
      ctx.requests.push(opts);
    },
    navigateTo: o => ctx.nav.push(o.url),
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

test("组局创建后直接打开微信邀请，详情只加载报名信息并随权限更新日历", async t => {
  const c = platform(t);
  const create = pageAt("meetups/create/index");
  create.onShow();
  create.setData({ title: m.title, place: m.place });
  const task = create.submit();
  assert.ok(c.requests[0].url.endsWith("/miniprogram/meetups"));
  answer(c.requests[0], m, 201);
  await task;
  create.onHide();
  assert.deepEqual(c.nav, ["/packages/meetups/detail/index?id=" + mid + "&created=1"]);
  const detail = pageAt("meetups/detail/index");
  detail.onLoad({ id: mid, created: "1" });
  detail.onShow();
  t.after(() => detail.onHide());
  assert.ok(c.requests[1].url.endsWith("/miniprogram/meetups/" + mid));
  answer(c.requests[1], m);
  await tick();
  assert.equal(detail.data.panel, "share");
  assert.equal(detail.onShareAppMessage().path, "/packages/meetups/detail/index?id=" + mid);
  assert.equal(detail.data.appointment.id, mid);
  c.access(false);
  assert.equal(detail.data.appointment, null);
  c.access();
  assert.equal(detail.data.appointment.id, mid);
  assert.equal(c.requests.length, 2);
  detail.onHide();
  c.access(false);
  assert.equal(detail.data.appointment.id, mid);
  detail.onShow();
  assert.equal(detail.data.appointment, null);
  answer(c.requests[2], m);
  await tick();
  assert.equal(detail.data.appointment, null);
  assert.equal(detail.onShareAppMessage().path, "/packages/meetups/detail/index?id=" + mid);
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
  c.access(false);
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
