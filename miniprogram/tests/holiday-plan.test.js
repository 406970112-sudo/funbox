const test = require("node:test");
const assert = require("node:assert/strict");
const { years } = require("../../backend/internal/httpapi/holiday_calendar.json");
const { createPlan } = require("../packages/discover/holidays/plan");

const calendar = { years: years.filter(({ year }) => year === 2026 || year === 2027) };
const planOn = day => createPlan(calendar, Date.parse(`${day}T12:00:00+08:00`));

test("跨年倒计时与历史年度独立，复制文案包含完整日期和实际返工日期", () => {
  const plan = planOn("2026-12-26");
  assert.equal(plan.todayLabel, "2026年12月26日　周六");
  assert.equal(plan.notice.text, "周末愉快");
  assert.equal(plan.getYear().selectedYear, 2027);
  assert.equal(plan.getYear(2026).highlight, null);
  const item = plan.getItem("2027-new-year");
  assert.equal(item.heading, "距元旦放假还有");
  assert.equal(item.countText, "6");
  assert.equal(item.gapText, "连休 3 天");
  assert.equal(item.words, false);
  assert.equal(item.compactSpan, "1月1日 – 3日");
  assert.equal(item.returnLabel, "1月4日 周一上班");
  assert.equal(item.copyText, "2027年元旦放假安排\n2027年1月1日（周五） – 1月3日（周日），连休 3 天。\n无需调休，1月4日（周一）上班。");
  assert.equal(item.shareTitle, "距元旦放假还有 6 天");
  assert.equal(plan.getItem("2026-new-year").shareTitle, "元旦放假安排");
  assert.equal(plan.getYear(1970), null);
  assert.equal(plan.getItem("new-year"), null);
  assert.equal(plan.detail("2099-new-year"), null);
});

test("北京时间零点从明天开始切换至多日假期进度，单日假期使用独立文案", () => {
  const tomorrow = createPlan(calendar, Date.parse("2027-02-04T15:59:59Z")).getItem("2027-spring-festival");
  assert.equal(tomorrow.heading, "春节假期 · 连休 9 天");
  assert.equal(tomorrow.words, true);
  assert.equal(tomorrow.countText, "明天开始");
  assert.equal(tomorrow.shareTitle, "明天就是春节假期");
  const first = createPlan(calendar, Date.parse("2027-02-04T16:00:00Z")).getItem("2027-spring-festival");
  assert.equal(first.heading, "春节假期");
  assert.equal(first.countText, "1");
  assert.equal(first.gapText, "含今天剩 9 天");
  assert.equal(first.shareTitle, "春节假期进行中");
  assert.equal(planOn("2027-02-13").getItem(first.key).gapText, "含今天剩 1 天");
  const single = planOn("2027-06-09").detail("2027-dragon-boat");
  assert.equal(single.item.countText, "今天放假");
  assert.equal(single.item.words, true);
  assert.equal(single.item.gapText, "");
  assert.equal(single.item.compactSpan, "6月9日 周三");
  assert.equal(single.item.fullSpan, "2027年6月9日（周三）");
  assert.equal(single.makeupText, "端午节无需调休");
});

test("补班提醒按实际日期关联节日，包含假期已结束、下一次假期待公布的情况", () => {
  assert.equal(planOn("2027-01-29").notice.text, "后天 1月31日补班");
  assert.equal(planOn("2027-01-31").notice.text, "今天为春节补班");
  assert.equal(planOn("2027-02-08").notice.text, "假期愉快");
  assert.equal(planOn("2027-02-13").notice.text, "明天 2月14日补班");
  assert.equal(planOn("2027-05-05").notice.text, "假期愉快");
  assert.deepEqual(planOn("2027-05-07").notice, { kind: "work", key: "2027-labour-day", text: "明天 5月8日补班" });
  assert.equal(planOn("2027-10-05").getItem("2027-national-day").shareNote, "补班：9月26日（周日）、10月9日（周六）\n返工：10月8日（周五）");
  const end = planOn("2027-10-08");
  assert.equal(end.getYear().upcoming, null);
  assert.equal(end.notice.key, "2027-national-day");
  assert.equal(end.notice.text, "明天 10月9日补班");
  assert.equal(planOn("2027-10-11").notice.text, "距周末还有 5 天");
  assert.equal(planOn("2027-10-15").notice.text, "明天就是周末");
  assert.equal(planOn("2026-05-06").notice.text, "距周日还有 4 天");
});

test("春节月历从周一开始，保留上月补班与返工补班，并标记今天", () => {
  const detail = planOn("2027-01-31").detail("2027-spring-festival");
  assert.equal(detail.cells.length, 35);
  assert.equal(detail.cells[0].date, "2027-01-25");
  assert.equal(detail.cells[34].date, "2027-02-28");
  assert.deepEqual(detail.cells[6], {
    date: "2027-01-31", mark: "班", today: true, other: false, adjacent: true, label: "1/31",
    ariaLabel: "1月31日（周日）补班，今天",
  });
  assert.equal(detail.cells.filter(day => day.mark === "休").length, 9);
  assert.equal(detail.firstWorkText, "2月14日（周日）补班");
  assert.equal(detail.item.makeupDays[0].today, true);
  assert.equal(planOn("2027-02-08").getItem(detail.item.key).makeupDays[0].past, true);
  assert.equal(detail.item.shareNote, "补班：1/31 周日、2/14 周日（返工）");
});

test("同一屏中的其他节日分别列出休假和补班，点击可按所属年份打开", () => {
  const plan = planOn("2026-09-24");
  const midAutumn = plan.detail("2026-mid-autumn");
  assert.deepEqual(midAutumn.related, [
    { key: "2026-national-day", title: "国庆节补班", label: "9月20日" },
    { key: "2026-national-day", title: "国庆节放假", label: "10月1日至10月4日" },
  ]);
  assert.equal(midAutumn.cells.find(d => d.other && d.mark === "休").ariaLabel, "10月1日（周四）国庆节放假");
  const national = plan.detail(midAutumn.related[0].key);
  assert.equal(national.cells.length, 49);
  assert.equal(national.related[0].key, midAutumn.item.key);
});

test("跨月展示完整区间，返工跳过周末及相邻假期，异常补班日期不会撑大月历", () => {
  const sample = { years: [{ year: 2027, holidays: [
    { id: "first", name: "假期甲", startDate: "2027-04-30", endDate: "2027-05-01", makeupDates: ["1900-01-01", "9999-12-31"] },
    { id: "second", name: "假期乙", startDate: "2027-05-03", endDate: "2027-05-04", makeupDates: [] },
  ] }] };
  const plan = createPlan(sample, Date.parse("2027-04-30T00:00:00Z"));
  const detail = plan.detail("2027-first");
  assert.equal(detail.item.compactSpan, "4月30日 – 5月1日");
  assert.equal(detail.firstWorkText, "5月5日（周三）");
  assert.equal(detail.cells.length, 35);
  assert.equal(detail.item.makeupDays.length, 2);
});
