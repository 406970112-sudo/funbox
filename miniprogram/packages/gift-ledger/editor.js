const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open, toast } = require("./session");
const { reasons, giftReferences, today, dateLabel, parseFen, decorate, recordView, limit } = require("./model");

Page(withTemplate("ledger.entry", ledgerPage({
  data: { presets: [200, 500, 600, 1000], reasons, giftReferences, sheet: "", custom: "" },
  init(params) {
    const existing = this.ledger.state.records.find(item => item.id === Number(params.id));
    if (params.id && !existing) { this.setData({ missing: true }); return; }
    if (existing) wx.setNavigationBarTitle({ title: "编辑记录" });
    this.reset(existing || this.ledger.defaults || {});
    this.ledger.defaults = null;
  },
  reset(r) {
    const date = r.date || today();
    const amount = r.fen ? String(r.fen / 100) : (r.amount ? String(r.amount) : "");
    this.setData({ id: r.id || 0, direction: r.direction || "out", amount,
      contactId: r.contactId || 0, reason: r.reason || "", date, dateLabel: dateLabel(date), note: r.note || "" });
  },
  paint() {
    const { contacts, records, reasons: customReasons } = this.ledger.state;
    const { contactId, id, date, direction } = this.data;
    const contact = contacts.find(c => c.id === contactId);
    const related = contact ? records.filter(r => r.contactId === contactId && r.id !== id && r.date <= date) : [];
    const hint = related.find(r => r.direction !== direction) || related[0];
    this.setData({ contact: contact ? decorate(contact) : null, customReasons,
      hint: hint ? recordView(hint, this.ledger.hidden) : null });
  },
  choose(e) {
    const { key, value } = e.currentTarget.dataset;
    this.dirty();
    this.setData({ [key]: String(value), sheet: "" });
    this.paint();
  },
  input(e) {
    const key = e.currentTarget.dataset.key;
    if (key !== "custom") this.dirty();
    this.setData({ [key]: e.detail.value });
  },
  setDate(e) {
    const date = e.detail.value;
    this.dirty();
    this.setData({ date, dateLabel: dateLabel(date) });
    this.paint();
  },
  selectContact() {
    open("contacts", { select: id => {
      this.dirty();
      this.setData({ contactId: Number(id) });
    } });
  },
  history() {
    const related = this.ledger.state.records.filter(r => r.contactId === this.data.contactId);
    this.setData({ sheet: "history", recent: related.slice(0, limit).map(r => recordView(r, this.ledger.hidden)),
      truncated: related.length > limit });
  },
  showReasons() { this.setData({ sheet: "reasons", custom: "" }); },
  showReference() { this.setData({ sheet: "reference" }); },
  addReason() {
    const reason = this.data.custom.trim();
    if (!reason) return toast("请填写事由");
    const select = () => {
      this.dirty();
      this.setData({ reason, sheet: "", custom: "" });
      this.paint();
    };
    if (reasons.includes(reason) || this.data.customReasons.includes(reason)) return select();
    return this.commit({ action: "reason", reason }, select);
  },
  save(e) {
    const { id, direction, amount, contactId, reason, date, note } = this.data;
    const fen = parseFen(amount);
    if (!fen) return toast("请输入有效金额，最多两位小数");
    if (!contactId) return toast("请选择或新建联系人");
    if (!reason) return toast("请选择或添加事由");
    const again = !id && e.currentTarget.dataset.again;
    return this.commit({ action: "record", record: { id, direction, fen, contactId, reason, date, note: note.trim() } }, () => {
      this.saved();
      if (again) {
        this.reset({ direction, date, reason });
        this.paint();
        wx.pageScrollTo({ scrollTop: 0, duration: 0 });
        toast("已保存，请填写下一笔");
      } else {
        wx.navigateBack({ success: () => toast(id ? "修改已保存" : "已保存") });
      }
    });
  },
})));
