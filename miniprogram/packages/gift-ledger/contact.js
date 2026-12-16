const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, toast } = require("./session");
const { relations } = require("./model");

Page(withTemplate("ledger.contact", ledgerPage({
  data: { relations, relationIndex: 0, name: "", relation: "朋友", memo: "", select: false },
  init(params) {
    const c = this.ledger.state.contacts.find(p => p.id === Number(params.id));
    if (params.id && !c) { this.setData({ missing: true }); return; }
    if (c) {
      wx.setNavigationBarTitle({ title: "编辑联系人" });
      this.setData({ ...c, relationIndex: relations.indexOf(c.relation) });
    } else if (params.select) {
      this.setData({ select: true, name: this.ledger.prefill || "" });
      this.ledger.prefill = "";
    }
  },
  input(e) { this.dirty(); this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },
  relation(e) { this.dirty(); this.setData({ relationIndex: Number(e.detail.value), relation: relations[e.detail.value] }); },
  save() {
    const { id, name, relation, memo, select } = this.data;
    if (!name.trim()) return toast("请填写姓名或称呼");
    return this.commit({ action: "contact", contact: { id: id || 0, name: name.trim(), relation, memo: memo.trim() } }, result => {
      this.saved();
      if (select) this.getOpenerEventChannel().emit("created", result.contact.id);
      wx.navigateBack({ delta: select ? 2 : 1 });
    });
  },
})));
