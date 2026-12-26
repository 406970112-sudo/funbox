const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults } = require("../utils/template-contract");

const members = ["小满", "可可", "阿哲", "小梨"].map((name, index) => ({ id: "p" + index, name }));
function meetup(id, changes = {}) {
  return {
    id, kind: "mahjong", title: "周末麻将局", startsAt: "2028-12-19T11:00:00Z", place: "茶室",
    capacity: 4, status: "open", members: members.slice(0, 3), queue: [], selfId: "p0", ...changes,
  };
}

function mount(t, meetups) {
  let definition;
  const nav = [];
  global.Page = p => { definition = p; };
  global.wx = {
    getStorageSync: key => key === "accessToken" ? "account" : "",
    setStorageSync() {},
    navigateTo: ({ url }) => nav.push(url),
  };
  t.after(() => { delete global.Page; delete global.wx; });
  const file = require.resolve("../packages/meetups/list/index");
  delete require.cache[file];
  require(file);
  const page = {
    ...definition,
    data: { ...definition.data, layout: structuredClone(defaults["meetups.list"].blocks) },
    runtime: { live: () => true, items: async () => ({ meetups }) },
    setData(patch) { Object.assign(this.data, patch); },
  };
  page.onLoad({ from: "recent" });
  const tab = index => page.selectTab({ currentTarget: { dataset: { tab: index, action: "meetups.filter" } } });
  return { page, tab, nav };
}

test("list overview follows the tab, keeps waitlist position distinct from availability and separates history", async t => {
  const { page, tab, nav } = mount(t, [
    meetup("host"),
    meetup("joined", { members, selfId: "p1" }),
    meetup("waiting", { members, selfId: "me", queue: [{ id: "me", name: "小雅" }] }),
    meetup("past", { status: "ended" }),
  ]);
  await page.load();
  const data = page.data;
  assert.equal(data.upcomingCount, 3);
  assert.equal(data.overview.id, "host");
  assert.equal(data.overview.subtitle, "最近一场 · " + data.items[0].date.when);
  assert.ok(data.items[0].date.dayLabel);
  assert.deepEqual(data.items.map(m => [m.relation, m.availability]), [
    ["我发起的", "余 1 位"], ["已报名", "已满员"], ["候补第 1 位", "已满员"], ["我发起的", "已结束"],
  ]);
  const previous = data.overview;
  tab(2);
  assert.equal(data.upcomingCount, 2);
  assert.deepEqual(data.items.map(m => m.id), ["joined", "waiting"]);
  assert.equal(data.overview.id, "joined");
  assert.equal(data.overview.action, "meetups.openDetail");
  page.detail({ currentTarget: { dataset: previous } });
  page.detail({ currentTarget: { dataset: data.overview } });
  assert.deepEqual(nav, ["/packages/meetups/detail/index?id=joined&from=recent"]);
  tab(1);
  assert.equal(data.upcomingCount, 1);
  assert.deepEqual(data.items.map(m => m.id), ["host", "past"]);
});

test("in-progress, past-only and empty tabs retain their correct summary or banner", async t => {
  const { page, tab } = mount(t, [
    meetup("live", { status: "started" }), meetup("past", { selfId: "p1", status: "cancelled" }),
  ]);
  await page.load();
  assert.equal(page.data.overview.subtitle, "进行中 · 周末麻将局");
  tab(2);
  assert.equal(page.data.upcomingCount, 0);
  assert.equal(page.data.overview.subtitle, "周末麻将局 · 已取消");
  assert.equal(page.data.items[0].relation, "我参加的");
  page.runtime.items = async () => ({ meetups: [] });
  await page.load();
  assert.equal(page.data.overview, null);
  assert.deepEqual(page.data.items, []);
});

test("custom template text is preserved and guest transitions clear the previous list and overview", async t => {
  const { page, tab } = mount(t, [meetup("host")]);
  const layout = page.data.layout;
  layout.find(b => b.type === "banner").title = "本周约球";
  layout.find(b => b.type === "tabs").hosted = "我的邀约";
  await page.load();
  assert.equal(page.data.overview, null);
  assert.equal(page.data.tabs[1], "我的邀约");
  assert.equal(page.data.items.length, 1);
  global.wx.getStorageSync = () => "";
  await page.load();
  tab(1);
  assert.equal(page.data.loggedIn, false);
  assert.deepEqual(page.data.items, []);
  assert.equal(page.data.overview, null);
});
