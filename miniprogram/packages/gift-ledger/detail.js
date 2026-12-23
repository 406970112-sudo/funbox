const { withTemplate } = require("../../utils/template-host");
const { withPlacement } = require("../../utils/template-share");
const { ledgerPage, open, confirm } = require("./session");
const { recordView, decorate } = require("./model");

Page(withTemplate("ledger.detail", ledgerPage({
  paint() {
    const r = this.ledger.state.records.find(item => item.id === Number(this.params.id));
    if (!r) { this.setData({ missing: true }); return; }
    const c = this.ledger.state.contacts.find(item => item.id === r.contactId);
    this.setData({ row: recordView(r, this.ledger.hidden), note: r.note, contact: decorate(c) });
  },
  edit() { open("editor?id=" + this.data.row.id); },
  async remove() {
    const current = this.ledgerAction();
    if (!await confirm("删除这笔记录？", "收送礼合计会同步更新，联系人仍会保留。", "确认删除")) return;
    if (!current()) return;
    return this.commit({ action: "delete", deleteId: this.data.row.id }, () => wx.navigateBack());
  },
  person() {
    const stack = getCurrentPages();
    const parent = stack[stack.length - 2];
    if (parent && parent.route === "packages/gift-ledger/person" && parent.data.contact.id === this.data.contact.id) {
      wx.navigateBack();
    } else {
      wx.redirectTo({ url: withPlacement("/packages/gift-ledger/person?id=" + this.data.contact.id, this._tplPlacement) });
    }
  },
})));
