const D = require("./dates");
const types = { birthday: "生日", love: "纪念日", trip: "倒数日", up: "正数日", bill: "周期续费", id: "固定到期", life: "开封有效期" };
const labels = { birthday: "生日日期", love: "纪念日期", trip: "目标日期", up: "开始日期", bill: "续费日期", id: "到期日期", life: "开封日期" };
const repeats = { once: "不重复", month: "每月", quarter: "每三个月", half: "每半年", year: "每年" };
const cycles = { month: 1, quarter: 3, half: 6 };
const relations = ["家人", "朋友", "恋人", "同事", "其他"];
const personal = e => ["birthday", "love"].includes(e.type);
const annual = e => e.repeat === "year" && !e.done;
const uid = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
function create(type = "birthday", date) {
  const d = date || (["life", "up"].includes(type) ? D.today() : D.shift(D.today(), 7));
  return {
    id: uid(), type, title: "", base: d, date: d, lunar: type === "birthday", known: false,
    lunarBase: "", solarBase: "", lunarKnown: false, solarKnown: false,
    repeat: ["birthday", "love"].includes(type) ? "year" : type === "bill" ? "month" : "once",
    time: "09:00", offsets: { birthday: [0], love: [3, 0], life: [1], id: [30], up: [] }[type] || [3],
    relation: "", milestones: [], period: 30, unit: "day", note: "", pinned: false, done: false, history: [],
  };
}
function remember(e) {
  if (!personal(e)) return;
  const key = e.lunar ? "lunar" : "solar";
  e[key + "Base"] = e.base;
  e[key + "Known"] = e.known;
}
function switchCalendar(e, lunar) {
  if (lunar === e.lunar) return;
  remember(e);
  const key = lunar ? "lunar" : "solar";
  if (e[key + "Base"]) {
    e.base = e[key + "Base"];
    e.known = e[key + "Known"];
  }
  e.lunar = lunar;
}
function sameRule(e, old) {
  return !!old && ["type","base","lunar","repeat","period","unit"].every(key => e[key] === old[key]);
}
function due(e, old) {
  if (sameRule(e, old)) return old.date;
  if (e.type === "life") return e.unit === "month" ? D.advance(e.base, +e.period) : D.shift(e.base, +e.period);
  if (e.repeat === "year" || e.type === "birthday") return D.nextAnnual(e);
  return e.base;
}
function following(e) {
  if (annual(e)) return D.nextAnnual(e, D.shift(e.date, 1) > D.today() ? D.shift(e.date, 1) : D.today());
  if (!cycles[e.repeat]) return "";
  let date = e.date;
  do { date = D.advance(date, cycles[e.repeat], D.parts(e.base)[2]); } while (date <= D.today());
  return date;
}
function finish(e, undo) {
  const history = [...(e.history || [])];
  if (undo) {
    const h = history.shift();
    return { ...e, date: h.from, done: false, pinned: h.pin, history };
  }
  const next = following(e);
  history.unshift({ from: e.date, to: next, at: D.today(), pin: e.pinned, label: e.type === "bill" ? "已续费" : "已完成" });
  return { ...e, date: next || e.date, done: !next, pinned: !!next && e.pinned, history: history.slice(0, 50) };
}
const elapsed = e => D.diff(D.today(), e.base);
const milestone = e => (e.milestones || []).find(n => n >= elapsed(e));
function age(e, date = e.date) {
  if (!personal(e) || (e.type === "birthday" && !e.known)) return 0;
  return Math.max(0, D.read(date, e.lunar).year - D.read(e.base, e.lunar).year);
}
function ageText(e) {
  const n = age(e);
  return n ? e.type === "birthday" ? "满 " + n + " 岁" : n + " 周年" : "";
}
function ruleTitle(e) {
  if (!annual(e)) return repeats[e.repeat];
  return "每年" + (e.lunar ? "农历" : personal(e) ? "公历" : "") + D.read(e.base, e.lunar).text;
}
function reminder(e, short = false) {
  if (e.type === "up") {
    const n = milestone(e);
    return n ? "第 " + n + " 天提醒" : "未设置提醒";
  }
  const offsets = e.offsets || [];
  if (!offsets.length) return "已关闭";
  const early = offsets.filter(n => n > 0);
  const days = early.length ? "提前 " + early.join(" 天、") + " 天" + (offsets.includes(0) ? "和当天" : "") : "当天";
  if (short) return (annual(e) ? "每年 · " : "") + (offsets.length > 1 ? offsets.length + " 次提醒" : days + "提醒");
  return offsets.length > 3 ? "共 " + offsets.length + " 次提醒" : days;
}
function plans(e, now = D.stamp()) {
  const result = [];
  if (e.done) return result;
  if (e.type === "up") {
    for (const n of e.milestones || []) {
      const date = D.shift(e.base, n);
      if (date + " " + e.time >= now) result.push({ date, label: "第 " + n + " 天", times: [date] });
    }
    return result;
  }
  if (!e.offsets?.length) return [];
  let date = e.date;
  for (let i = 0; i < 4 && result.length < 2; i++) {
    const times = e.offsets.map(n => D.shift(date, -n)).filter(at => at + " " + e.time >= now);
    if (times.length) result.push({ date, label: e.lunar ? "农历" + D.read(date).text : "", times });
    if (!annual(e)) break;
    date = D.nextAnnual(e, D.shift(date, 1));
  }
  return result;
}
function hero(e) {
  const n = D.diff(e.date), up = e.type === "up", party = !e.done && !n && e.type === "birthday";
  const word = e.done ? "已完成" : !up && !n ? party ? "生日快乐" : "今天" : "";
  const number = up ? elapsed(e) : Math.abs(n);
  return { id: e.id, type: e.type, title: word || up ? e.title : n < 0 ? e.title + "已逾期" : "距" + e.title + "还有",
    word, party, number, age: !word && number <= 366 ? ageText(e) : "", done: e.done,
    caption: up ? "从 " + D.full(e.base) + " 算起" : D.full(e.date) + " " + D.week(e.date) + (e.lunar ? " · 农历" + D.read(e.date).text : ""),
    action: reminder(e, true) };
}
function row(e) {
  const n = D.diff(e.date), up = e.type === "up";
  const label = e.origin ? "开始日" : e.mile ? "第 " + e.mile + " 天" : e.lunar ? "农历" + D.read(e.date).text :
    personal(e) ? ageText(e) || "公历" + types[e.type] : e.type === "life" ? "开封后 " + e.period + (e.unit === "month" ? " 个月" : " 天") :
    e.repeat !== "once" ? repeats[e.repeat] : types[e.type];
  const date = e.date.slice(0, 4) === D.today().slice(0, 4) ? D.md(e.date) : D.full(e.date);
  return { id: e.id, key: e.id + "/" + e.date, title: e.title, type: e.type, date: e.date, subtitle: date + " · " + label,
    tone: e.done ? "done" : up ? "up" : n < 0 ? "late" : !n ? "today" : n <= 7 ? "soon" : "",
    count: e.done ? "已完成" : e.origin ? "开始日" : up && !e.mile ? "已过 " + elapsed(e) + " 天" :
      !n ? "今天" : n === 1 ? "明天" : n < 0 ? "逾期 " + -n + " 天" : n + " 天后" };
}
function listView(records, filters = {}) {
  const pinned = records.filter(e => e.pinned && !e.done);
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  if (!pinned.length) {
    const first = sorted.find(e => !e.done && e.type !== "up" && e.date >= D.today()) || records.find(e => !e.done);
    if (first) pinned.push(first);
  }
  const groups = ["今天", "未来 7 天", "30 天内", "更远的日子", "正数日", "已逾期", "已完成"].map(title => ({ title, rows: [] }));
  const { status, type, query, sort } = filters;
  for (const e of sort === "desc" ? sorted.reverse() : sorted) {
    const n = D.diff(e.date);
    const g = e.done ? 6 : e.type === "up" ? 4 : n < 0 ? 5 : n === 0 ? 0 : n <= 7 ? 1 : n <= 30 ? 2 : 3;
    if (status === "soon" && g > 1 || status === "late" && g !== 5 || status === "done" && g !== 6) continue;
    if (type && type !== "all" && type !== e.type) continue;
    if (query && !(e.title + " " + e.note + " " + e.relation).toLowerCase().includes(query.toLowerCase())) continue;
    groups[g].rows.push(row(e));
  }
  if (sort === "desc") groups.splice(0, 4, ...groups.slice(0, 4).reverse());
  return { cards: pinned.map(hero), groups: groups.filter(g => g.rows.length) };
}
module.exports = { types, labels, repeats, relations, annual, personal, create, uid, remember, switchCalendar, sameRule, due,
  following, finish, elapsed, milestone, age, ageText, ruleTitle, reminder, plans, hero, row, listView };
