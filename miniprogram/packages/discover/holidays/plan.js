const { getHolidayView } = require("../../../utils/holiday-calendar");

const DAY = 86400000;
const BEIJING_OFFSET = 8 * 3600000;
const GRID_MARGIN = 14;
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const midnight = date => Date.parse(`${date}T00:00:00Z`);
const offset = (date, days) => isoDate(midnight(date) + days * DAY);
const weekday = date => new Date(midnight(date)).getUTCDay();
const weekLabel = date => `周${"日一二三四五六"[weekday(date)]}`;
const compactDate = date => `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
const withWeek = date => `${compactDate(date)}（${weekLabel(date)}）`;
const shortDate = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const shortWeek = date => `${shortDate(date)} ${weekLabel(date)}`;

function dayNotice(today, dates) {
  // A makeup weekend can belong to a holiday that has already ended.
  for (let ahead = 0; ahead <= 2; ahead++) {
    const date = offset(today, ahead);
    const owner = dates.get(date);
    if (!owner || owner.mark !== "班") continue;
    const text = ahead === 0 ? `今天为${owner.name}补班`
      : `${ahead === 1 ? "明天" : "后天"} ${compactDate(date)}补班`;
    return { kind: "work", text, key: owner.key };
  }

  const sun = text => ({ kind: "sun", text, key: "" });
  if (dates.has(today)) return sun("假期愉快");
  const day = weekday(today);
  if (day === 0 || day === 6) return sun("周末愉快");
  const untilSaturday = 6 - day;
  const saturday = dates.get(offset(today, untilSaturday));
  if (saturday && saturday.mark === "班") return sun(`距周日还有 ${untilSaturday + 1} 天`);
  return sun(untilSaturday === 1 ? "明天就是周末" : `距周末还有 ${untilSaturday} 天`);
}

function firstWorkDate(endDate, dates) {
  let date = offset(endDate, 1);
  for (;;) {
    const owner = dates.get(date);
    if (owner ? owner.mark === "班" : ![0, 6].includes(weekday(date))) return date;
    date = offset(date, 1);
  }
}

function describe(row, today, dates) {
  const { name, year, duration, startDate, endDate, inProgress, daysUntil, dayNumber, makeupDates } = row;
  const single = duration === 1;
  const tomorrow = daysUntil === 1;
  const words = tomorrow || (inProgress && single);
  const durationLabel = single ? "放假 1 天" : `连休 ${duration} 天`;
  const end = startDate.slice(0, 7) === endDate.slice(0, 7) ? `${Number(endDate.slice(8))}日` : compactDate(endDate);
  const compactSpan = single ? `${compactDate(startDate)} ${weekLabel(startDate)}` : `${compactDate(startDate)} – ${end}`;
  const fullSpan = `${year}年${withWeek(startDate)}${single ? "" : " – " + withWeek(endDate)}`;
  const makeup = makeupDates.map(withWeek).join("、");
  const after = firstWorkDate(endDate, dates);
  const copyText = [
    `${year}年${name}放假安排`,
    `${fullSpan}，${durationLabel}。`,
    `${row.hasMakeup ? "补班日期为" + makeup : "无需调休"}，${withWeek(after)}上班。`,
  ].join("\n");
  const shareTitle = inProgress ? `${name}假期进行中` : row.past ? `${name}放假安排`
    : tomorrow ? `明天就是${name}假期` : `距${name}放假还有 ${daysUntil} 天`;
  const shareNote = !row.hasMakeup ? `无需调休 · ${withWeek(after)}上班`
    : makeupDates.includes(after)
      ? "补班：" + makeupDates.map(date => shortWeek(date) + (date === after ? "（返工）" : "")).join("、")
      : `补班：${makeup}\n返工：${withWeek(after)}`;

  return {
    ...row,
    key: `${year}-${row.id}`,
    compactSpan,
    fullSpan,
    durationLabel,
    copyText,
    shareTitle,
    shareNote,
    words,
    heading: inProgress ? `${name}假期` : tomorrow ? `${name}假期 · ${durationLabel}` : `距${name}放假还有`,
    countText: words ? (tomorrow ? "明天开始" : "今天放假") : String(inProgress ? dayNumber : daysUntil),
    gapText: words ? "" : inProgress ? `含今天剩 ${duration - dayNumber + 1} 天` : durationLabel,
    returnLabel: `${compactDate(after)} ${weekLabel(after)}上班`,
    makeupDays: makeupDates.map(date => ({ date, text: shortWeek(date), past: date < today, today: date === today })),
    makeupText: row.hasMakeup ? makeup : `${name}无需调休`,
    firstWorkText: withWeek(after) + (dates.has(after) ? "补班" : ""),
  };
}

function monthGrid(item, today, dates) {
  const month = item.startDate.slice(0, 7);
  const monthStart = month + "-01";
  const monthEnd = isoDate(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
  // Keep anomalous, distant makeup dates in the text without creating a huge calendar.
  const earliest = offset(monthStart, -GRID_MARGIN);
  const latest = offset(monthEnd, GRID_MARGIN);
  let start = monthStart;
  let end = monthEnd;
  for (const { date } of item.days) {
    if (date >= earliest && date < start) start = date;
    if (date <= latest && date > end) end = date;
  }
  const begin = midnight(start) - ((weekday(start) + 6) % 7) * DAY;
  const finish = midnight(end) + ((7 - weekday(end)) % 7) * DAY;
  const cells = [];
  const groups = new Map();
  for (let ms = begin; ms <= finish; ms += DAY) {
    const date = isoDate(ms);
    const owner = dates.get(date);
    const other = Boolean(owner && owner.key !== item.key);
    const adjacent = !date.startsWith(month);
    const mark = owner ? owner.mark : "";
    const action = mark === "休" ? "放假" : mark === "班" ? "补班" : "";
    const caption = (other ? owner.name : "") + action;
    cells.push({
      date, mark, other, adjacent,
      today: date === today,
      label: adjacent && mark ? shortDate(date) : String(Number(date.slice(8))),
      ariaLabel: withWeek(date) + caption + (date === today ? "，今天" : ""),
    });
    if (other) {
      const group = owner.key + mark;
      if (!groups.has(group)) groups.set(group, { key: owner.key, title: caption, first: date });
      groups.get(group).last = date;
    }
  }
  const related = Array.from(groups.values(), group => ({
    key: group.key,
    title: group.title,
    label: compactDate(group.first) + (group.first === group.last ? "" : "至" + compactDate(group.last)),
  }));
  return { item, cells, related, makeupText: item.makeupText, firstWorkText: item.firstWorkText };
}

function createPlan(calendar, now = Date.now()) {
  const today = isoDate(now + BEIJING_OFFSET);
  const initial = getHolidayView(calendar, now);
  const views = new Map();
  const dates = new Map();
  for (const year of initial.years) {
    const view = year === initial.selectedYear ? initial : getHolidayView(calendar, now, year);
    views.set(year, view);
    for (const holiday of view.holidays) {
      const key = `${year}-${holiday.id}`;
      for (const day of holiday.days) {
        if (day.kind === "makeup" || !dates.has(day.date)) {
          dates.set(day.date, { key, name: holiday.name, mark: day.badge });
        }
      }
    }
  }

  const items = new Map();
  views.forEach(view => {
    for (const row of view.holidays) {
      const item = describe(row, today, dates);
      items.set(item.key, item);
    }
  });
  return {
    todayLabel: `${today.slice(0, 4)}年${compactDate(today)}　${weekLabel(today)}`,
    notice: dayNotice(today, dates),
    getYear: (year = initial.selectedYear) => views.get(year) || null,
    getItem: key => items.get(key) || null,
    detail(key) {
      const item = items.get(key);
      return item ? monthGrid(item, today, dates) : null;
    },
  };
}

module.exports = { createPlan };
