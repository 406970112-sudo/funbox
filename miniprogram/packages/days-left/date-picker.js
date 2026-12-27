const D = require("./dates");
const { toast } = require("./page");

function monthsFor(year, lunar) {
  if (year) return D.months(year, lunar);
  // Month-only birthdays have no artificial year in the picker. February 29
  // and lunar day 30 stay selectable even if this year is shorter.
  if (!lunar) return D.months(2000, false);
  return D.monthNames.map((name, i) => ({ name, month:i + 1, days:30, leap:false }));
}

module.exports = {
  dateSheet({ currentTarget }) {
    const { lunar, base, known, type } = this.draft;
    const original = D.read(base, lunar);
    const birth = type === "birthday";
    const full = !birth || known || !!currentTarget.dataset.year;
    const max = birth ? D.read(D.today(), lunar).year : 2100;
    this.setData({
      sheet: "date", years: Array.from({ length: max-1900 }, (_, i) => 1901+i),
    });
    this.wheel({ ...original, year: full ? Math.max(1901, Math.min(original.year, max)) : 0 });
  },
  wheel({year, month, day, leap}) {
    const { lunar, type } = this.draft;
    const months = monthsFor(year, lunar);
    const m = months.find(m => m.month === month && m.leap === leap) || months.find(m => m.month === month);
    day = Math.min(day, m.days);
    if (year) leap = m.leap;
    const index = months.indexOf(m);
    const date = year ? D.shift(m.start, day - 1) : D.anchorFor(lunar, month, day, leap);
    const error = !date ? "没有这个日期，请调整月份或日期" :
      year && type === "birthday" && date > D.today() ? "出生日期不能晚于今天" : "";
    const comparison = error || (year ? lunar ? "公历 " + D.full(date) + " " + D.week(date) :
      "农历 " + D.read(date).year + "年" + D.read(date).text : "只记月日，不计算年龄");
    this.selection = { year, month, day, leap, date, error };
    this.setData({
      months: months.map(v => v.name), full: !!year, leap, comparison, invalid: !!error,
      days: Array.from({ length: m.days }, (_,i) => lunar ? D.dayNames[i] : i+1+"日"),
      values: year ? [year-1901,index,day-1] : [index,day-1],
    });
  },
  scrollDate({ detail }) {
    const { lunar } = this.draft, old = this.selection;
    const [y, m, d] = old.year ? detail.value : [-1,...detail.value];
    const year = old.year ? 1901 + y : 0;
    const months = monthsFor(old.year, lunar);
    const selected = months[m] || months[months.length - 1];
    this.wheel({ year, month: selected.month, leap: year ? selected.leap : old.leap, day: d + 1 });
  },
  changeYear({currentTarget}) {
    const { year } = this.selection;
    const max = this.data.years[this.data.years.length - 1];
    const shift = +currentTarget.dataset.shift;
    const next = shift ? Math.min(max, Math.max(1901, year+shift)) : year ? 0 : D.read(this.selection.date || D.today(),this.draft.lunar).year;
    this.wheel({ ...this.selection, year: next });
  },
  toggleLeap() { this.wheel({ ...this.selection, leap: !this.selection.leap }); },
  applyDate() {
    const { date, year, error } = this.selection;
    if (error) return toast(error);
    this.setData({ sheet: "" });
    this.change({ base: date, known: !!year && this.draft.type === "birthday" });
  },
};
