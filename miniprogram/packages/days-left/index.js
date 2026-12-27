const { withTemplate } = require("../../utils/template-host");
const D = require("./dates");
const M = require("./model");
const appointments = require("./appointments");
const reminderActions = require("./reminders");
const { daysPage, open, toast } = require("./page");

const defaults = { type: "all", status: "all", query: "", sort: "asc" };
const filters = [
  { key: "status", title: "状态", options: { all: "全部", soon: "7 天内", late: "已逾期", done: "已完成" } },
  { key: "type", title: "类型", options: { all: "全部", ...M.types } },
  { key: "sort", title: "日期排序", options: { asc: "由近到远", desc: "由远到近" } },
];

Page(withTemplate("days.index", daysPage("index", {
  ...reminderActions,
  ...appointments,
  data: { appointments: [], meetingNotices: [], meetingUnread: 0, filters, selected: defaults, current: 0 },
  paint() {
    const { records, notices } = this.days.state;
    const { selected, current } = this.data;
    const { cards, groups } = M.listView(records, selected);
    const filtered = Object.keys(defaults).some(key => defaults[key] !== selected[key]);
    this.setData({
      appointments: (this.meetings || []).filter(m => m.saved),
      cards, groups, filtered, empty: !records.length,
      notices: (notices || []).map(n => {
        const days = D.diff(n.date,n.at.slice(0,10));
        return { ...n, text: D.full(n.date) + (days > 0 ? " · 提前 " + days + " 天" : " · 当天") };
      }),
      current: current < cards.length ? current : 0,
      today: "今天 " + D.md(D.today()) + " " + D.week(D.today()),
    });
  },
  slide(e) { this.setData({ current: e.detail.current }); },
  calendar() { open("calendar"); },
  add() { open("editor"); },
  showRecord({ currentTarget }) {
    const id = currentTarget.dataset.id;
    if (!this.record(id)) return toast("日子已删除");
    this.closeSheet();
    open("detail?id=" + id);
  },
  filter() { this.setData({ sheet: "filters", pending: { ...this.data.selected } }); },
  search({ detail }) { this.setData({ "pending.query": detail.value }); },
  choose({ currentTarget }) {
    const { key, value } = currentTarget.dataset;
    this.setData({ ["pending." + key]: value });
  },
  reset() { this.setData({ pending: { ...defaults } }); },
  apply() {
    const pending = this.data.pending;
    this.setData({ selected: { ...pending, query: pending.query.trim() }, sheet: "" });
    this.paint();
  },
  async inbox() {
    const notices = this.days.state.notices || [];
    this.setData({ sheet: "inbox" });
    this.readMeetups();
    const ids = notices.filter(n => !n.read).map(n => n.id);
    if (!ids.length) return;
    const valid = this.currentAction();
    try {
      await this.call("POST", { ids }, "/read");
      if (!valid() || this.days.state?.notices !== notices) return;
      notices.forEach(n => { n.read = true; });
      this.setData({ unread: 0 });
    } catch (e) {
      if (valid()) this.handleDenial(e);
    }
  },
})));
