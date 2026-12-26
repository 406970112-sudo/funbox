require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { display } = require("../packages/meetups/shared");

const members = ["小满", "可可", "小梨", "阿哲"].map((name, i) => ({ id: "m" + i, name }));
const base = {
  id: "weekend", title: "周末麻将局", kind: "mahjong", startsAt: "2027-01-01T10:00:00Z", place: "茶舍",
  capacity: 4, members: members.slice(0, 3), queue: [], selfId: "m0", waitlist: true, status: "open",
};
const view = patch => display({ ...base, ...patch });

test("按北京时间换日，跨年时仍能辨认活动日期", t => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-31T15:59:59Z"));
  const tomorrow = view().date;
  assert.equal(tomorrow.when, "明天 18:00");
  assert.equal(tomorrow.dayLabel, "1月1日 周五");
  assert.equal(tomorrow.label, "1月1日 周五 18:00");
  assert.equal(view({ startsAt: "2026-12-31T16:00:00Z" }).date.when, "明天 00:00");
  assert.equal(view({ startsAt: "2027-01-02T16:00:00Z" }).date.when, "2027年1月3日 00:00");
});

test("满员或距开始半小时优先确认到场，展示顺序不改变发起人的操作", t => {
  const start = Date.parse(base.startsAt);
  let now = start - 1800001;
  t.mock.method(Date, "now", () => now);
  assert.equal(view().checkFirst, false);
  assert.equal(view().progress, 75);
  assert.equal(view().availability, "余 1 位");
  assert.equal(view().action, "start");
  const full = view({ members });
  assert.equal(full.checkFirst, true);
  assert.equal(full.progress, 100);
  assert.equal(full.availability, "已满员");
  assert.equal(full.action, "start");
  now++;
  assert.equal(view().checkFirst, true);
  assert.equal(view().action, "start");
});

test("候补顺位、递补成功和已结束的展示分别保留对应操作", () => {
  const queue = [{ id: "m4", name: "小雅" }, { id: "m5", name: "小帅" }];
  const waiting = view({ members, queue, selfId: "m5" });
  assert.equal(waiting.relation, "候补第 2 位");
  assert.equal(waiting.availability, "已满员");
  assert.equal(waiting.label, "取消候补");
  const joined = view({ members: members.slice(0, 2).concat(queue), selfId: "m5" });
  assert.equal(joined.position, 0);
  assert.equal(joined.relation, "已报名");
  assert.equal(joined.label, "退出报名");
  assert.equal(joined.action, waiting.action);
  const ended = view({ status: "ended", roomId: "session" });
  assert.equal(ended.availability, "已结束");
  assert.equal(ended.action, "room");
  assert.equal(ended.label, "查看结算");
  assert.equal(view({ status: "cancelled" }).action, "");
});

test("时间和地点可以分别复制，分享和复制活动信息保留绝对日期、原有文案与入口来源", t => {
  let page;
  const copies = [];
  global.wx = { getStorageSync: () => "", setClipboardData: ({ data }) => copies.push(data) };
  global.Page = p => { page = p; };
  t.after(() => { delete global.wx; delete global.Page; });
  require("../packages/meetups/detail/index");
  page.data.m = view({ note: "准时到" });
  page._tplPlacement = "recent";
  for (const field of ["time", "place", undefined]) page.copy({ currentTarget: { dataset: { field } } });
  assert.deepEqual(copies, ["1月1日 周五 18:00", "茶舍", "周末麻将局\n1月1日 周五 18:00\n茶舍\n还差 1 人\n准时到"]);
  const share = page.onShareAppMessage();
  assert.equal(share.title, "周末麻将局 · 1月1日 周五 18:00 · 还差 1 人");
  assert.equal(share.path, "/packages/meetups/detail/index?id=weekend&from=recent");
  page.data.m = view({ status: "ended" });
  assert.equal(page.onShareAppMessage().path, "/packages/meetups/list/index?from=recent");
});
