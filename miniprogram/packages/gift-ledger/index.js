const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open, toast } = require("./session");
const { overview, emptyFilters, dateLabel, relations, reasons, exportLedger, limit } = require("./model");

Page(withTemplate("ledger.overview", ledgerPage({
  home: true,
  data: {
    tab: "records", year: "", query: "", filters: emptyFilters(), contactFilter: "", sheet: "", hidden: false,
    directions: [{ id: "", label: "全部" }, { id: "in", label: "收礼" }, { id: "out", label: "送礼" }],
    relations, max: limit, exportData: null,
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
    if (this.data.tab !== tab) this.resetList({ tab, filters: emptyFilters(), contactFilter: "", query: "" });
  },
  setContactFilter(e) {
    const contactFilter = e.currentTarget.dataset.filter || "";
    if (contactFilter !== this.data.contactFilter) this.resetList({ contactFilter });
  },
  showOweContacts() {
    this.resetList({ tab: "contacts", filters: emptyFilters(), contactFilter: "owe", query: "" });
  },
  chooseYear(e) {
    const year = Number(e.detail.value) ? this.data.years[e.detail.value].slice(0, 4) : "";
    const filters = { ...this.data.filters };
    if (year && !filters.date.startsWith(year)) filters.date = "";
    this.resetList({ year, filters });
  },
  toggleHidden() { this.ledger.hidden = !this.ledger.hidden; this.paint(); },
  openExport() {
    const exportData = exportLedger(this.ledger.state, {
      year: this.data.year,
      query: this.data.tab === "records" ? this.data.query : "",
      filters: this.data.tab === "records" ? this.data.filters : emptyFilters(),
    });
    this.setData({ exportData, sheet: "export" });
  },
  copyExportText() {
    const data = this.data.exportData;
    if (!data || !data.count) return toast("当前范围暂无可导出的记录");
    wx.setClipboardData({
      data: data.summaryText,
      success: () => {
        this.setData({ sheet: "" });
        toast("已复制账单汇总");
      },
      fail: () => toast("复制失败，请稍后重试"),
    });
  },
  shareExportCsv() {
    const data = this.data.exportData;
    if (!data || !data.count) return toast("当前范围暂无可导出的记录");
    const fs = wx.getFileSystemManager && wx.getFileSystemManager();
    const userDir = wx.env && wx.env.USER_DATA_PATH;
    if (!fs || !userDir || typeof wx.shareFileMessage !== "function") {
      wx.setClipboardData({
        data: data.csv,
        success: () => {
          this.setData({ sheet: "" });
          toast("当前版本不支持直接转发文件，已复制 CSV 内容");
        },
        fail: () => toast("导出失败，请稍后重试"),
      });
      return;
    }
    const filePath = `${userDir}/${data.fileName}`;
    try {
      fs.writeFileSync(filePath, data.csv, "utf8");
    } catch (error) {
      return toast("生成表格文件失败，请重试");
    }
    wx.shareFileMessage({
      filePath,
      fileName: data.fileName,
      success: () => {
        this.setData({ sheet: "" });
        toast("已调起微信转发");
      },
      fail: error => {
        if (/cancel/i.test((error && error.errMsg) || "")) return;
        toast("转发失败，可先复制汇总文本");
      },
    });
  },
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
  clearAll() { this.resetList({ year: "", filters: emptyFilters(), contactFilter: "", query: "" }); },
  choosePerson(e) { this.showPerson(e); },
  create() {
    if (this.data.tab === "contacts") return open("contact");
    this.ledger.defaults = { ...this.data.filters };
    open("editor");
  },
})));
