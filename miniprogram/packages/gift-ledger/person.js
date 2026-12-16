const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open } = require("./session");
const { history, decorate, limit } = require("./model");

Page(withTemplate("ledger.person", ledgerPage({
  data: { max: limit },
  paint() {
    const id = Number(this.params.id);
    const c = this.ledger.state.contacts.find(item => item.id === id);
    if (!c) { this.setData({ missing: true }); return; }
    this.setData({ contact: decorate(c), ...history(this.ledger.state, id, this.ledger.hidden, this.data.max) });
  },
  onReachBottom() {
    if (this.data.hasMore) { this.setData({ max: this.data.max + limit }); this.paint(); }
  },
  edit() { open("contact?id=" + this.data.contact.id); },
  create(e) {
    const { direction, amount } = e.currentTarget.dataset;
    this.ledger.defaults = { contactId: this.data.contact.id, direction, amount: amount || "" };
    open("editor");
  },
})));
