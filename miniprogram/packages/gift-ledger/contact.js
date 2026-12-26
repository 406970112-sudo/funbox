const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, toast } = require("./session");
const { relations } = require("./model");

Page(withTemplate("ledger.contact", ledgerPage({
  editTitle: "编辑联系人",
  data: { relations, name: "", relation: "朋友", memo: "", select: false, sheet: "" },
  init(params) {
    const c = this.ledger.state.contacts.find(p => p.id === Number(params.id));
    if (params.id && !c) { this.setData({ missing: true }); return; }
    if (c) {
      const { id, name, relation, memo } = c;
      this.setData({ id, name, relation, memo });
    } else if (params.select) {
      this.setData({ select: true, name: this.ledger.prefill || "" });
      this.ledger.prefill = "";
    }
  },
  input(e) { this.dirty(); this.setData({ [e.currentTarget.dataset.key]: e.detail.value }); },
  showRelations() {
    if (!this.data.busy) this.setData({ sheet: "relation" });
  },
  chooseRelation(e) {
    const relation = e.currentTarget.dataset.relation;
    if (!relations.includes(relation) || this.data.busy) return;
    if (relation !== this.data.relation) this.dirty();
    this.setData({ relation, sheet: "" });
  },
  save() {
    const { id, name, relation, memo, select } = this.data;
    if (!name.trim()) return toast("请填写姓名或称呼");
    return this.commit({ action: "contact", contact: { id: id || 0, name: name.trim(), relation, memo: memo.trim() } }, result => {
      this.saved();
      if (select || (!id && this.params.directory === "1")) {
        this.getOpenerEventChannel().emit("created", result.contact.id);
      }
      wx.navigateBack({ delta: select && this.params.select === "1" ? 2 : 1 });
    });
  },
})));
