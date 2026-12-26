const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { years } = require("../../backend/internal/httpapi/holiday_calendar.json");

const calendar = { years: years.filter(({ year }) => year === 2026 || year === 2027) };
const file = require.resolve("../packages/discover/holidays/index");
const pageRequire = createRequire(file);
const tap = dataset => ({ currentTarget: { dataset } });

function mount(t, options = {}) {
  const clipboard = [];
  const watchers = new Set();
  const source = {
    watchHolidayCalendar(update) {
      watchers.add(update);
      update({ status: "loading" });
      return () => watchers.delete(update);
    },
  };
  let page;
  vm.runInNewContext(fs.readFileSync(file, "utf8"), {
    Page(definition) { page = definition; },
    require(name) {
      if (name.endsWith("/template-host")) return require("./helpers/native-controller.cjs");
      if (name.endsWith("/holiday-calendar")) return source;
      return pageRequire(name);
    },
    wx: { setClipboardData: request => clipboard.push(request) },
    setTimeout, clearTimeout,
  }, { filename: file });
  page.setData = (patch, done) => { Object.assign(page.data, patch); if (done) done(); };
  page._tplPlacement = "recent";
  page.onLoad(options);
  page.onShow();
  t.after(() => page.onUnload());
  function publish(day, value = calendar) {
    for (const update of watchers) {
      update({ calendar: value, status: value ? "ready" : "error", now: Date.parse(day + "T12:00:00+08:00") });
    }
  }
  return { page, publish, clipboard, watchers };
}

test("选择历史年度只切换列表与官方公告，顶部倒计时仍跟随当天更新", t => {
  const { page, publish, clipboard } = mount(t);
  publish("2026-12-26");
  for (const row of page.data.rows) assert.equal(row.art, `holiday-clay/${row.id}.png`);
  page.changeFilter(tap({ filter: "makeup" }));
  page.openYears();
  assert.equal(page.data.sheet, "years");
  page.selectYear(tap({ year: "2026" }));
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.activeFilter, "all");
  assert.ok(page.data.rows.length === 7 && page.data.rows.every(row => row.past));
  assert.equal(page.data.focus.key, "2027-new-year");
  page.openSource();
  assert.equal(page.data.sheet, "source");
  page.copySource();
  assert.equal(clipboard[0].data, years.find(item => item.year === 2026).source.url);
  page.closeSheet();
  publish("2027-01-01");
  assert.equal(page.data.selectedYear, 2026);
  assert.equal(page.data.focus.inProgress, true);
});

test("过去假期默认收起，切换筛选会收起历史组并清除已展开的日历", t => {
  const { page, publish } = mount(t);
  publish("2027-05-07");
  assert.equal(page.data.rows.length, 3);
  assert.equal(page.data.pastRows.length, 4);
  assert.equal(page.data.pastOpen, false);
  page.togglePast();
  page.toggleHoliday(tap({ key: "2027-labour-day" }));
  assert.equal(page.data.inlinePlan.item.key, "2027-labour-day");
  page.changeFilter(tap({ filter: "makeup" }));
  assert.equal(page.data.pastOpen, false);
  assert.equal(page.data.inlinePlan, null);
  assert.equal(page.data.rows[0].key, "2027-national-day");
  assert.equal(page.data.pastRows.length, 2);
  page.changeFilter(tap({ filter: "upcoming" }));
  assert.equal(page.data.pastRows.length, 0);
  assert.equal(page.data.rows.length, 3);
});

test("分享链接打开指定假期，复制和转发按选中日历操作，菜单转发保留最近假期与来源", t => {
  const key = "2026-national-day";
  const { page, publish, clipboard } = mount(t, { holiday: key });
  publish("2026-12-26", { years: calendar.years.filter(y => y.year === 2027) });
  assert.equal(page.data.sheet, "");
  publish("2026-12-26");
  assert.equal(page.data.sheet, "plan");
  assert.equal(page.data.sheetPlan.item.key, key);
  page.copyPlan(tap({ key, area: "sheet" }));
  assert.match(clipboard[0].data, /^2026年国庆节放假安排/);
  clipboard[0].success();
  assert.ok(page.data.copied);
  page.previewShare(tap({ key }));
  assert.equal(page.data.sheet, "share");
  assert.equal(page.data.shareItem.key, key);
  const share = page.onShareAppMessage({ target: { dataset: { key } } });
  assert.match(share.title, /国庆节/);
  assert.equal(share.path, "/packages/discover/holidays/index?holiday=2026-national-day&from=recent");
  assert.match(page.onShareAppMessage().path, /holiday=2027-new-year&from=recent$/);
  publish("2026-12-27", { years: calendar.years.filter(y => y.year === 2027) });
  assert.equal(page.data.sheet, "");
});

test("加载失败重试只保留一份订阅，隐藏后忽略迟到的复制结果并在卸载时停止订阅", t => {
  const { page, publish, clipboard, watchers } = mount(t);
  publish("2027-01-20", null);
  assert.equal(page.data.status, "error");
  page.refreshCalendar();
  assert.equal(watchers.size, 1);
  assert.equal(page.data.status, "loading");
  publish("2027-01-20");
  assert.equal(page.data.status, "ready");
  page.copySource();
  page.onHide();
  assert.equal(watchers.size, 0);
  clipboard[0].success();
  assert.equal(page.data.copied, "");
  page.onShow();
  assert.equal(watchers.size, 1);
  page.onUnload();
  assert.equal(watchers.size, 0);
});
