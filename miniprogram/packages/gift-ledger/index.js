const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open, toast, confirm } = require("./session");
const { overview, selectRecords, emptyFilters, dateLabel, relations, reasons, exportPreview, exportLedger, limit } = require("./model");

const netChoices = [
  { id: "", label: "全部差额" }, { id: "income", label: "收到较多" },
  { id: "outgoing", label: "送出较多" }, { id: "even", label: "收送持平" },
];

Page(withTemplate("ledger.overview", ledgerPage({
  home: true,
  data: {
    tab: "records", year: "", query: "", otherQuery: "", filters: emptyFilters(), contactFilter: "", netFilter: "",
    sheet: "", hidden: false, relations, max: limit, exportData: null,
    directions: [{ id: "", label: "全部" }, { id: "in", label: "收到" }, { id: "out", label: "送出" }],
    markChoices: [{ id: "", label: "全部" }, { id: "pending", label: "待回礼" },
      { id: "done", label: "已回礼" }, { id: "none", label: "未标记" }],
    netChoices,
  },
  onPullDownRefresh() {
    if (this.data.sheet) { wx.stopPullDownRefresh(); return; }
    return this.refresh();
  },
  paint() {
    const { state, hidden, savedRecordId, saveMessage } = this.ledger;
    const view = overview(state, { ...this.data, hidden });
    const netLabel = netChoices.find(choice => choice.id === this.data.netFilter).label;
    this.setData({ hidden, ...view, netLabel, sheet: "", exportData: null });
    if (savedRecordId) {
      const included = selectRecords(state, this.data).list.some(r => r.id === savedRecordId);
      if (!included) toast("已保存，当前筛选范围未包含这笔记录");
      else if (saveMessage) toast(saveMessage);
      if (included) wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      this.ledger.savedRecordId = 0;
      this.ledger.saveMessage = "";
    }
  },
  resetList(patch) {
    this.setData({ ...patch, max: limit });
    this.paint();
  },
  onReachBottom() {
    if (this.data.ready && this.data.hasMore && !this.data.sheet) {
      this.setData({ max: this.data.max + limit });
      this.paint();
    }
  },
  search(e) { this.resetList({ query: e.detail.value }); },
  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    const { query, otherQuery } = this.data;
    if (this.data.tab !== tab) this.resetList({ tab, query: otherQuery, otherQuery: query });
  },
  setContactFilter(e) {
    this.resetList({ contactFilter: e.currentTarget.dataset.filter });
  },
  showPending() {
    const otherQuery = this.data.tab === "records" ? this.data.query : this.data.otherQuery;
    this.resetList({ tab: "contacts", contactFilter: "pending", netFilter: "", query: "", otherQuery });
  },
  showNet() { this.setData({ sheet: "net" }); },
  setNet(e) { this.resetList({ netFilter: e.currentTarget.dataset.value }); },
  showYears() { this.setData({ sheet: "years" }); },
  chooseYear(e) {
    const index = Number(e.currentTarget.dataset.index);
    const year = index ? this.data.years[index].slice(0, 4) : "";
    const filters = { ...this.data.filters };
    if (year && !filters.date.startsWith(year)) filters.date = "";
    this.resetList({ year, filters });
  },
  toggleHidden() { this.ledger.hidden = !this.ledger.hidden; this.paint(); },
  openExport() {
    this.setData({ sheet: "export", exportData: exportPreview(this.ledger.state, this.data, limit) });
  },
  moreExport() {
    const data = this.data.exportData;
    if (!data || !data.hasMore) return;
    this.setData({ exportData: exportPreview(this.ledger.state, this.data, data.rows.length + limit) });
  },
  async confirmExport(e) {
    const data = this.data.exportData;
    if (!data || !data.count) return toast("当前范围暂无可导出的记录");
    const csv = e.currentTarget.dataset.action === "csv";
    const fs = csv && wx.getFileSystemManager && wx.getFileSystemManager();
    const userDir = wx.env && wx.env.USER_DATA_PATH;
    const file = fs && userDir && typeof fs.unlink === "function" && typeof wx.shareFileMessage === "function";
    const action = csv ? "导出" : "复制";
    const current = this.ledgerAction();
    const extra = csv && !file ? "当前版本不支持转发文件，将复制 CSV 到剪贴板。" : "";
    const message = `本次${action} ${data.count} 笔，含姓名、完整金额和备注。` + extra;
    if (!await confirm("确认" + action + "完整金额？", message, "确认" + action)) return;
    if (!current() || this.data.sheet !== "export" || data !== this.data.exportData) return;
    // Keep complete amounts and notes out of the view bridge, even when masked.
    const report = exportLedger(this.ledger.state, this.data);
    if (file) return this.shareExportCsv(report, fs, userDir);
    wx.setClipboardData({
      data: csv ? report.csv : report.summaryText,
      success: () => {
        if (!current()) return;
        this.closeSheet();
        toast(csv ? "已复制 CSV 内容" : "已复制账单汇总");
      },
      fail: () => { if (current()) toast("复制失败，请稍后重试"); },
    });
  },
  shareExportCsv(report, fs, userDir) {
    const filePath = `${userDir}/gift-ledger-${Date.now()}.csv`;
    const cleanup = () => fs.unlink({ filePath, fail() {} });
    try {
      fs.writeFileSync(filePath, report.csv, "utf8");
      this.closeSheet();
      wx.shareFileMessage({
        filePath, fileName: report.fileName,
        fail: error => {
          if (!/cancel/i.test(error && error.errMsg)) toast("转发失败，可先复制汇总");
        },
        complete: cleanup,
      });
    } catch (error) {
      cleanup();
      toast("导出失败，请重试");
    }
  },
  closeSheet() { this.setData({ sheet: "", exportData: null }); },
  filter() {
    this.setData({ sheet: "filter", reasons: [...new Set([...this.ledger.state.reasons, ...reasons])] });
    this.updateDraft({ ...this.data.filters });
  },
  updateDraft(draft) {
    const year = this.data.year && draft.date ? draft.date.slice(0, 4) : this.data.year;
    const draftCount = selectRecords(this.ledger.state, { year, query: this.data.query, filters: draft }).list.length;
    this.setData({ draft, draftCount, draftYear: year, draftDate: dateLabel(draft.date) });
  },
  select(e) {
    const { key, value } = e.currentTarget.dataset;
    this.updateDraft({ ...this.data.draft, [key]: value });
  },
  date(e) { this.updateDraft({ ...this.data.draft, date: e.detail.value || "" }); },
  resetDraft() { this.updateDraft(emptyFilters()); },
  apply() { this.resetList({ filters: this.data.draft, year: this.data.draftYear }); },
  clearTag(e) {
    this.resetList({ filters: { ...this.data.filters, [e.currentTarget.dataset.key]: "" } });
  },
  clearAll() {
    this.resetList(this.data.tab === "contacts" ? { contactFilter: "", netFilter: "", query: "" } :
      { year: "", filters: emptyFilters(), query: "" });
  },
  choosePerson(e) { this.showPerson(e); },
  create() {
    if (this.data.tab === "contacts") {
      return open("contact?directory=1", {
        created: () => this.setData({ query: "", contactFilter: "", netFilter: "", max: limit }),
      });
    }
    this.ledger.defaults = { ...this.data.filters };
    open("editor");
  },
})));
