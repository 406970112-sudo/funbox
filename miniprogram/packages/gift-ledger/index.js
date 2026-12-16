const { ledgerPage, open } = require("./session");
const { overview, emptyFilters, dateLabel, relations, reasons, limit } = require("./model");

Page(ledgerPage({
  home: true,
  data: {
    tab: "records", year: "", query: "", filters: emptyFilters(), sheet: "", hidden: false,
    directions: [{ id: "", label: "全部" }, { id: "in", label: "收礼" }, { id: "out", label: "送礼" }],
    relations, max: limit,
  },
  onPullDownRefresh() { return this.refresh(); },
  paint() {
    const hidden = this.ledger.hidden;
    const view = overview(this.ledger.state, { ...this.data, hidden });
    const yearIndex = Math.max(0, view.years.indexOf(this.data.year + "年"));
    this.setData({ hidden, yearIndex, ...view });
  },
  resetList(patch) {
    this.setData({ ...patch, max: limit });
    this.paint();
  },
  onReachBottom() {
    if (this.data.ready && this.data.hasMore) {
      this.setData({ max: this.data.max + limit });
      this.paint();
    }
  },
  search(e) { this.resetList({ query: e.detail.value }); },
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (this.data.tab !== tab) this.resetList({ tab, filters: emptyFilters(), query: "" });
  },
  chooseYear(e) {
    const year = Number(e.detail.value) ? this.data.years[e.detail.value].slice(0, 4) : "";
    const filters = { ...this.data.filters };
    if (year && !filters.date.startsWith(year)) filters.date = "";
    this.resetList({ year, filters });
  },
  toggleHidden() { this.ledger.hidden = !this.ledger.hidden; this.paint(); },
  filter() {
    this.setData({ draft: { ...this.data.filters }, sheet: "filter",
      draftDate: dateLabel(this.data.filters.date), reasons: [...new Set([...this.ledger.state.reasons, ...reasons])] });
  },
  select(e) {
    const { key, value } = e.currentTarget.dataset;
    this.setData({ draft: { ...this.data.draft, [key]: value } });
  },
  date(e) {
    const date = e.detail.value || "";
    this.setData({ draft: { ...this.data.draft, date }, draftDate: dateLabel(date) });
  },
  apply() {
    const filters = this.data.draft;
    const year = this.data.year && filters.date ? filters.date.slice(0, 4) : this.data.year;
    this.resetList({ filters, year, sheet: "" });
  },
  clear() { this.resetList({ filters: emptyFilters(), sheet: "" }); },
  clearAll() { this.resetList({ year: "", filters: emptyFilters(), query: "" }); },
  choosePerson(e) { this.showPerson(e); },
  create() {
    if (this.data.tab === "contacts") return open("contact");
    this.ledger.defaults = { ...this.data.filters };
    open("editor");
  },
}));
