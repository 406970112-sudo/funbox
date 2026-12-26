const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open } = require("./session");
const { contacts, limit } = require("./model");

Page(withTemplate("ledger.contacts", ledgerPage({
  data: { query: "", max: limit },
  paint() { this.setData(contacts(this.ledger.state, this.data.query, this.data.max, this.ledger.hidden)); },
  search(e) { this.setData({ query: e.detail.value, max: limit }); this.paint(); },
  onReachBottom() {
    if (this.data.ready && this.data.hasMore) { this.setData({ max: this.data.max + limit }); this.paint(); }
  },
  choosePerson(e) {
    this.getOpenerEventChannel().emit("select", e.currentTarget.dataset.id);
    wx.navigateBack();
  },
  add() {
    this.ledger.prefill = Array.from(this.data.query.trim()).slice(0, 20).join("");
    open("contact?select=1", {
      created: id => { this.getOpenerEventChannel().emit("select", id); },
    });
  },
})));
