const appointments = require("./appointments");
const { withTemplate } = require("../../utils/template-host");
const D = require("./dates");
const M = require("./model");
const reminderActions = require("./reminders");
const { daysPage, open, toast } = require("./page");

function inMonth(records, first, end) {
  const result = [];
  function add(e, date, data) {
    if (date >= first && date < end) result.push({ ...e, ...data, date });
  }
  for (const e of records) {
    if (e.done) { add(e, e.date); continue; }
    if (e.type === "up") {
      add(e, e.base, { origin: true });
      for (const mile of e.milestones) add(e, D.shift(e.base, mile), { mile });
    } else if (M.annual(e)) {
      add(e, D.nextAnnual(e, e.date < first ? first : e.date));
    } else add(e, e.date);
  }
  return result.sort((a,b) => a.date.localeCompare(b.date));
}

Page(withTemplate("days.calendar", daysPage("calendar", {
  ...reminderActions,
  ...appointments,
  data: { week: Array.from("一二三四五六日"), appointments: [], meetingError: false },
  init(params) {
    const date = params?.date || "";
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "1901-01-01" && date <= "2100-12-31" &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
    this.selected = valid ? date : D.today();
    this.single = valid;
  },
  paint() {
    const [y,m] = D.parts(this.selected);
    const first = D.iso(y,m,1);
    const end = D.advance(first, 1);
    const events = inMonth(this.days.state.records, first, end);
    const month = (this.meetings || []).filter(m => m.saved && m.date >= first && m.date < end);
    const appointments = month.filter(m => !this.single || this.selected === m.date);
    const days = new Set([...events, ...month].map(e => e.date));
    const offset = D.weekday(first);
    const grid = Array.from({ length: Math.ceil((offset + D.diff(end, first)) / 7) * 7 }, (_,i) => {
      const date = D.shift(first, i - offset);
      const lunar = D.read(date);
      return { date, day: D.parts(date)[2], outside: date < first || date >= end,
        lunar: lunar.day === 1 ? lunar.text.slice(0,-2) : lunar.text.slice(-2), marked: days.has(date) };
    });
    const rows = events.filter(e => !this.single || this.selected === e.date).map(M.row);
    this.setData({
      heading: y + "年" + m + "月", selected: this.selected, today: D.today(), grid, rows, appointments,
      single: !!this.single, label: this.single ? D.md(this.selected) + " " + D.week(this.selected) : "本月日子",
    });
  },
  select(date, single = false) {
    if (date < "1901-01-01" || date > "2100-12-31") return toast("超出日历范围");
    this.selected = date;
    this.single = single;
    this.paint();
  },
  pick({currentTarget}) {
    const date = currentTarget.dataset.date;
    this.select(date, date !== this.selected || !this.single);
  },
  month({detail}) { this.select(detail.value + "-01"); },
  move({currentTarget}) { this.select(D.advance(this.selected, +currentTarget.dataset.by)); },
  now() { this.select(D.today(), true); },
  all() { this.select(this.selected); },
  start(e) { this.startPoint = e.touches[0]; },
  end(e) {
    if (!this.startPoint) return;
    const dx = e.changedTouches[0].clientX - this.startPoint.clientX;
    const dy = e.changedTouches[0].clientY - this.startPoint.clientY;
    if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) this.select(D.advance(this.selected, dx < 0 ? 1 : -1));
  },
  showRecord(e) {
    const { id, date } = e.currentTarget.dataset;
    const record = this.record(id);
    if (M.annual(record) && date !== record.date) return this.openReminder(e);
    open("detail?id=" + id);
  },
  add() { open("editor?date=" + this.selected); },
})));
