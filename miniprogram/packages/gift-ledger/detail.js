const { withTemplate } = require("../../utils/template-host");
const { withPlacement } = require("../../utils/template-share");
const { ledgerPage, open, confirm } = require("./session");
const { recordView, decorate } = require("./model");

Page(withTemplate("ledger.detail", ledgerPage({
  paint() {
    const r = this.ledger.state.records.find(item => item.id === Number(this.params.id));
    if (!r) { this.setData({ missing: true }); return; }
    const c = this.ledger.state.contacts.find(item => item.id === r.contactId);
    if (!c) { this.setData({ missing: true }); return; }
    this.setData({ missing: false, row: recordView(r, this.ledger.hidden), note: r.note, contact: decorate(c) });
  },
  edit() { open("editor?id=" + this.data.row.id); },
  async remove() {
    const current = this.ledgerAction();
    const { row, contact } = this.data;
    const warning = contact.markSource === row.id ? "这笔记录设置的回礼标记也会撤销。" : "";
    if (!await confirm("删除这笔记录？", "收送合计将同步更新，联系人会保留。" + warning, "确认删除")) return;
    if (!current()) return;
    return this.commit({ action: "delete", deleteId: row.id }, () => wx.navigateBack());
  },
  person() {
    if (this.data.busy) return;
    const stack = getCurrentPages();
    const parent = stack[stack.length - 2];
    if (parent && parent.route === "packages/gift-ledger/person" && parent.data.contact?.id === this.data.contact.id) {
      wx.navigateBack();
    } else {
      wx.redirectTo({ url: withPlacement("/packages/gift-ledger/person?id=" + this.data.contact.id, this._tplPlacement) });
    }
  },
})));
