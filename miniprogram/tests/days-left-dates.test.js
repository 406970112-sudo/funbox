const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("../packages/days-left/dates");
const M = require("../packages/days-left/model");

// A small slice of the same minidays.LunarTable() data as the API response.
D.loadCalendar([
  "1970-02-06|0|100101101101",
  "2024-02-10|0|010010110110",
  "2025-01-29|6|1010010101110",
  "2026-02-17|0|101001001110",
  "2027-02-06|0|110100100110",
  "2028-01-26|5|1110100100110",
  "2029-02-13|0|110101010011",
  "2030-02-03|0|010110101010",
  "2031-01-23|3|0110101101010",
  "2032-02-11|0|100101101101",
  "2035-02-08|0|101001001101",
  "2036-01-28|6|1101001001011",
]);

function at(t, date) {
  t.mock.method(Date, "now", () => Date.parse(date));
}

test("北京时间跨日，农历生日当天仍显示生日快乐，次日切到下一年", t => {
  let now = Date.parse("2027-04-11T15:59:59Z");
  t.mock.method(Date, "now", () => now);
  const item = M.create("birthday", "1970-04-11");
  assert.equal(D.stamp(), "2027-04-11 23:59");
  assert.equal(item.lunar, true);
  assert.equal(item.repeat, "year");
  assert.deepEqual(item.offsets, [0]);
  assert.equal(M.ruleTitle(item), "每年农历三月初六");
  item.date = M.due(item);
  assert.equal(item.date, "2027-04-12");
  assert.equal(M.hero(item).number, 1);
  assert.equal(M.ageText(item), "");
  item.known = true;
  assert.equal(M.ageText(item), "满 57 岁");
  now += 1000;
  assert.equal(M.due(item), "2027-04-12");
  assert.equal(M.hero(item).word, "生日快乐");
  now += 86400000;
  assert.equal(M.due(item), "2028-03-31");
  assert.equal(D.nextAnnual(item, "2028-04-01"), "2029-04-19");
});

test("农历和公历分别恢复自己的月日、年份和是否填写出生年份", t => {
  at(t, "2027-01-01T00:00:00+08:00");
  const item = M.create("birthday", "1970-04-11");
  item.known = true;
  M.switchCalendar(item, false);
  item.base = D.anchorFor(false, 2, 29, false);
  item.known = false;
  assert.equal(item.base, "2024-02-29");
  assert.equal(M.ruleTitle(item), "每年公历2月29日");
  assert.equal(M.due(item), "2027-02-28");
  assert.equal(D.nextAnnual(item, "2027-03-01"), "2028-02-29");
  assert.match(D.rule(item), /平年/);
  M.switchCalendar(item, true);
  assert.equal(item.known, true);
  assert.equal(item.base, "1970-04-11");
  assert.equal(M.due(item), "2027-04-12");
  M.switchCalendar(item, false);
  assert.equal(item.known, false);
  assert.equal(item.base, "2024-02-29");
  assert.equal(item.lunarBase, "1970-04-11");
  assert.equal(M.ageText(item), "");
});

test("不记生日年份也能选择闰月和三十，缺闰月或小月仅临时回退", () => {
  const leap = D.anchorFor(true, 6, 1, true, "2026-04-01");
  assert.equal(leap, "2025-07-25");
  assert.equal(D.read(leap).text, "闰六月初一");
  assert.equal(D.occurrence(leap, true, 2026), "2026-07-14");
  assert.equal(D.occurrence(leap, true, 2036), "2036-07-23");
  const last = D.anchorFor(true, 1, 30, false, "2031-06-01");
  assert.equal(last, "2029-03-14");
  assert.equal(D.occurrence(last, true, 2030), "2030-03-03");
  assert.equal(D.read("2030-03-03").text, "正月廿九");
  assert.equal(D.occurrence(last, true, 2032), "2032-03-11");
  assert.equal(D.read("2032-03-11").text, "正月三十");
});

test("腊月同一公历年过两次，提前提醒跨年，过滤已过的提醒时间", t => {
  at(t, "2026-12-01T00:00:00+08:00");
  const item = { ...M.create("birthday", "2027-01-08"), offsets: [14, 1, 0], time: "08:15" };
  assert.equal(M.ruleTitle(item), "每年农历腊月初一");
  assert.deepEqual(M.plans(item), [
    { date: "2027-01-08", label: "农历腊月初一", times: ["2026-12-25", "2027-01-07", "2027-01-08"] },
    { date: "2027-12-28", label: "农历腊月初一", times: ["2027-12-14", "2027-12-27", "2027-12-28"] },
  ]);
  assert.deepEqual(M.plans(item, "2027-01-08 08:15")[0].times, ["2027-01-08"]);
  assert.deepEqual(M.plans(item, "2027-01-08 08:16").map(p => p.date), ["2027-12-28", "2029-01-15"]);
  assert.deepEqual(M.plans({ ...item, offsets: [] }), []);
  assert.deepEqual(M.plans({ ...item, repeat: "once" }, "2027-01-08 08:16"), []);
});

test("完成本次、修改备注和撤回均保留原始生日和置顶状态", t => {
  at(t, "2027-01-01T00:00:00+08:00");
  const item = { ...M.create("birthday", "1970-04-11"), date: "2027-04-12", pinned: true };
  const next = M.finish(item);
  assert.equal(next.date, "2028-03-31");
  assert.equal(next.base, item.base);
  assert.equal(next.done, false);
  assert.equal(next.pinned, true);
  assert.equal(M.due({ ...next, note: "备注" }, next), next.date);
  assert.deepEqual(M.finish(next, true), item);
  const once = { ...M.create("trip", "2027-03-04"), pinned: true };
  const done = M.finish(once);
  assert.equal(done.done, true);
  assert.equal(done.pinned, false);
  assert.deepEqual(M.plans(done), []);
  assert.deepEqual(M.finish(done, true), once);
});

test("按月续费始终锚定原日，开封有效期与正数里程碑取实际天数", t => {
  at(t, "2027-01-31T08:00:00+08:00");
  const bill = M.create("bill", "2027-01-31");
  const feb = M.finish(bill);
  assert.equal(feb.date, "2027-02-28");
  assert.equal(M.finish(feb).date, "2027-03-31");
  const life = M.create("life", "2027-01-31");
  assert.equal(M.due({ ...life, period: 1, unit: "month" }), "2027-02-28");
  assert.equal(M.due({ ...life, period: 30, unit: "day" }), "2027-03-02");
  const up = { ...M.create("up", "2027-01-31"), milestones: [1, 100] };
  assert.deepEqual(M.plans(up).map(p => p.date), ["2027-02-01", "2027-05-11"]);
});
