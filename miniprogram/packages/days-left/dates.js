// Server time and notifications are China Standard Time, regardless of the
// phone's time zone. Calendar days are integers, not local midnight instants.
const DAY = 86400000;
const pad = n => String(n).padStart(2, "0");
const parts = date => date.split("-").map(Number);
const iso = (y, m, d) => [y, pad(m), pad(d)].join("-");
const format = ms => new Date(ms).toISOString().slice(0, 10);
const stamp = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ");
const today = () => stamp().slice(0, 10);
function ms(date) {
  const [y, m, d] = parts(date);
  return Date.UTC(y, m - 1, d);
}
const shift = (date, n) => format(ms(date) + n * DAY);
const diff = (date, base = today()) => (ms(date) - ms(base)) / DAY;
const weekday = date => (new Date(ms(date)).getUTCDay() + 6) % 7;
const week = date => "周" + "一二三四五六日"[weekday(date)];
const md = date => parts(date)[1] + "月" + parts(date)[2] + "日";
const full = date => date.slice(0, 4) + "年" + md(date);
const lengthOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function advance(date, n, anchor = parts(date)[2]) {
  const [y, m] = parts(date);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const year = first.getUTCFullYear(), month = first.getUTCMonth() + 1;
  return iso(year, month, Math.min(anchor, lengthOf(year, month)));
}

const monthNames = Array.from("正二三四五六七八九十冬腊", m => m + "月");
const dayNames = Array.from({ length: 30 }, (_, i) => i === 19 ? "二十" : i === 29 ? "三十" :
  "初十廿"[Math.floor(i / 10)] + "一二三四五六七八九十"[i % 10]);
let years = {}, calendarVersion;
// See internal/minidays/lunar_table.go. No Intl/ICU availability assumptions.
function loadCalendar(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error("缺少农历数据");
  const version = rows.join(";");
  if (calendarVersion === version) return;
  const tables = {};
  for (const row of rows) {
    const [start, leap, flags] = row.split("|");
    const year = parts(start)[0];
    let offset = 0;
    tables[year] = Array.from(flags, (flag, i) => {
      const intercalary = Number(leap) > 0 && i === Number(leap);
      const month = i + 1 - Number(Number(leap) > 0 && i >= Number(leap));
      const name = (intercalary ? "闰" : "") + monthNames[month - 1];
      const item = { year, month, leap: intercalary, name, start: shift(start, offset), days: 29 + Number(flag) };
      offset += item.days;
      return item;
    });
  }
  years = tables;
  calendarVersion = version;
}
function months(y, lunar) {
  if (lunar) return years[y] || [];
  return Array.from({ length: 12 }, (_, i) => ({
    year: y, month: i + 1, name: i + 1 + "月", leap: false, start: iso(y, i + 1, 1), days: lengthOf(y, i + 1),
  }));
}
function read(date, lunar = true) {
  const [year, month, day] = parts(date);
  if (!lunar) return { year, month, day, leap: false, text: md(date) };
  const list = years[year]?.[0].start <= date ? years[year] : years[year - 1];
  if (!list) throw new Error("超出农历范围");
  let i = list.length - 1;
  while (i && list[i].start > date) i--;
  const m = list[i], d = diff(date, m.start) + 1;
  return { year: m.year, month: m.month, day: d, leap: m.leap, text: m.name + dayNames[d - 1] };
}
function occurrence(base, lunar, year) {
  const a = read(base, lunar);
  if (!lunar) return iso(year, a.month, Math.min(a.day, lengthOf(year, a.month)));
  const list = months(year, true);
  const m = list.find(v => v.month === a.month && v.leap === a.leap) || list.find(v => v.month === a.month);
  return shift(m.start, Math.min(m.days, a.day) - 1);
}
// An unrecorded birth year still needs a valid historical month/day anchor.
// Never replace it with a clamped date from a short month or a non-leap year.
function anchorFor(lunar, month, day, leap, start = today()) {
  for (let y = read(start, lunar).year; y >= 1901; y--) {
    const m = months(y, lunar).find(x => x.month === month && x.leap === leap && x.days >= day);
    if (!m) continue;
    const d = shift(m.start, day - 1);
    if (d <= start) return d;
  }
  return "";
}
function nextAnnual(e, from = today()) {
  const ref = e.base > from ? e.base : from;
  const y = read(ref, e.lunar).year;
  const d = occurrence(e.base, e.lunar, y);
  return d >= ref ? d : occurrence(e.base, e.lunar, y + 1);
}
function rule(e) {
  const a = read(e.base, e.lunar);
  if (!e.lunar) return e.base.endsWith("-02-29") ? "平年按 2 月 28 日计算，闰年恢复为 2 月 29 日。" : "";
  return (a.leap ? "没有对应闰月时，按同名月份计算。" : "") + (a.day === 30 ? "当月没有三十时，按廿九计算。" : "");
}
module.exports = { pad, parts, iso, stamp, today, shift, diff, weekday, week, md, full, lengthOf, advance,
  monthNames, dayNames, loadCalendar, months, read, occurrence, anchorFor, nextAnnual, rule };
