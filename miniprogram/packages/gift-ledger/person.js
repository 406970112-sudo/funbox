const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open, toast } = require("./session");
const { history, decorate, limit } = require("./model");

Page(withTemplate("ledger.person", ledgerPage({
  data: {
    max: limit, sheet: "",
    marks: [
      { id: "pending", label: "待回礼", hint: "列入历年待回礼名单" },
      { id: "done", label: "已回礼", hint: "不再提醒，保留收送差额" },
      { id: "none", label: "未标记", hint: "清除当前标记" },
    ],
  },
  paint() {
    const id = Number(this.params.id);
    const c = this.ledger.state.contacts.find(item => item.id === id);
    if (!c) { this.setData({ missing: true }); return; }
    this.setData({ missing: false, contact: decorate(c), ...history(this.ledger.state, id, this.ledger.hidden, this.data.max) });
  },
  onReachBottom() {
    if (this.data.ready && this.data.hasMore && !this.data.sheet) {
      this.setData({ max: this.data.max + limit });
      this.paint();
    }
  },
  edit() { open("contact?id=" + this.data.contact.id); },
  showMarks() { this.setData({ sheet: "mark" }); },
  setMark(e) {
    const { marks, contact, busy } = this.data;
    const choice = marks.find(item => item.id === e.currentTarget.dataset.mark);
    if (busy || !choice) return;
    if (choice.id === contact.mark && !contact.markSource) return this.closeSheet();
    return this.commit({ action: "mark", contactId: contact.id, mark: choice.id }, () => {
      this.closeSheet();
      this.paint();
      toast(choice.id === "none" ? "已清除回礼标记" : "已标记为" + choice.label);
    });
  },
  create(e) {
    const { direction } = e.currentTarget.dataset;
    const { contact } = this.data;
    this.ledger.defaults = { contactId: contact.id, direction, returning: direction === "out" && contact.mark === "pending" };
    open("editor");
  },
})));
