const { withTemplate } = require("../../utils/template-host");
const { ledgerPage, open, toast, confirm } = require("./session");
const { reasons, today, dateLabel, parseFen, fenToInput, decorate, recordView, limit, matches, totals, restrained } = require("./model");

const markFor = direction => direction === "in" ? "pending" : "done";

Page(withTemplate("ledger.entry", ledgerPage({
  editTitle: "编辑记录",
  data: {
    presets: [200, 500, 600, 1000], reasons, commonReasons: reasons.slice(0, 4),
    sheet: "", custom: "", continuous: false,
  },
  init(params) {
    const existing = this.ledger.state.records.find(item => item.id === Number(params.id));
    if (params.id && !existing) { this.setData({ missing: true }); return; }
    this.reset(existing || this.ledger.defaults || {});
    this.ledger.defaults = null;
  },
  reset(r) {
    const date = r.date || today();
    const locked = !!(r.id && this.ledger.hidden);
    const contact = this.ledger.state.contacts.find(c => c.id === r.contactId);
    const linked = !!(r.id && contact && contact.markSource === r.id);
    this.setData({
      id: r.id || 0, direction: r.direction || "out", contactId: r.contactId || 0,
      reason: r.reason || "", date, dateLabel: dateLabel(date), note: r.note || "",
      locked, amount: locked ? "" : fenToInput(r.fen), presetUsed: false,
      linked, marked: !restrained(r.reason) && (linked || !!r.returning),
      sheet: "", query: "", recent: [], people: [],
    });
  },
  paint() {
    const { contacts, records, reasons: customReasons } = this.ledger.state;
    const { contactId, id, date, direction, reason, marked } = this.data;
    const contact = contacts.find(c => c.id === contactId);
    const related = contact ? records.filter(r => r.contactId === contactId && r.id !== id) : [];
    const plain = restrained(reason);
    const prior = !plain && reason ? related.filter(r => r.date <= date) : [];
    const eligible = prior.filter(r => !restrained(r.reason));
    const hint = eligible.find(r => r.direction !== direction) || eligible[0];
    const quick = hint && !id && !this.ledger.hidden && direction === "out";
    const net = quick && prior.length === eligible.length ? totals(prior, false).netFen : 0;
    this.setData({
      contact: contact ? decorate(contact) : null, customReasons,
      plain, hasHistory: !!related.length,
      canMark: !!(contact && !plain && (reason || marked) &&
        (contact.mark !== markFor(direction) || id && contact.markSource === id || marked)),
      hint: hint ? recordView(hint, this.ledger.hidden) : null,
      lastAmount: quick ? fenToInput(hint.fen) : "",
      netAmount: net > 0 && net <= 999999999 && net !== hint.fen ? fenToInput(net) : "",
    });
  },
  choose(e) {
    if (this.data.busy) return;
    const { key, value } = e.currentTarget.dataset;
    if (key === "reason") return this.setReason(value);
    if (key === "amount") {
      if (this.data.plain || this.data.locked) return;
      this.dirty();
      this.setData({ amount: String(value), presetUsed: true });
    } else if (key === "direction" && this.data.direction !== value) {
      this.dirty();
      this.setData({ direction: value, marked: false });
      this.paint();
    }
  },
  input(e) {
    const key = e.currentTarget.dataset.key;
    if (this.data.busy || key === "amount" && this.data.locked) return;
    if (key !== "custom") this.dirty();
    const patch = { [key]: e.detail.value };
    if (key === "amount") patch.presetUsed = false;
    this.setData(patch);
  },
  async revealAmount() {
    if (!this.data.locked || this.data.busy) return;
    const current = this.ledgerAction();
    if (!await confirm("显示金额并编辑？", "确认后，人情簿中其他金额也会显示。", "显示金额") || !current()) return;
    const record = this.ledger.state.records.find(r => r.id === this.data.id);
    if (!record) return this.setData({ missing: true });
    this.ledger.hidden = false;
    this.setData({ locked: false, amount: fenToInput(record.fen) });
    this.paint();
  },
  setDate(e) {
    const date = e.detail.value;
    this.dirty();
    this.setData({ date, dateLabel: dateLabel(date) });
    this.paint();
  },
  selectContact() {
    if (this.data.busy) return;
    this.setData({ sheet: "contacts" });
    this.search({ detail: { value: "" } });
  },
  search(e) {
    const query = e.detail.value;
    this.setData({ query });
    this.listContacts(query, limit);
  },
  listContacts(query, max) {
    const text = query.trim().toLowerCase();
    const found = this.ledger.state.contacts.filter(c => matches(text, c.name, c.relation, c.memo));
    this.setData({ people: found.slice(0, max).map(decorate), moreContacts: found.length > max });
  },
  loadContacts() {
    if (this.data.moreContacts) this.listContacts(this.data.query, this.data.people.length + limit);
  },
  addContact() {
    this.ledger.prefill = Array.from(this.data.query.trim()).slice(0, 20).join("");
    open("contact?select=inline", { created: id => this.setContact(id) });
  },
  choosePerson(e) { this.setContact(Number(e.currentTarget.dataset.id)); },
  setContact(id) {
    if (!this.ledger.state || !this.ledger.state.contacts.some(c => c.id === id)) return;
    if (this.data.contactId !== id) {
      this.dirty();
      this.setData({ contactId: id, marked: false });
    }
    this.setData({ sheet: "", query: "", people: [] });
    this.paint();
  },
  showReference() { this.history(); },
  history() {
    if (!this.data.hasHistory || this.data.busy) return;
    const related = this.ledger.state.records.filter(r => r.contactId === this.data.contactId);
    this.setData({ sheet: "history", recent: related.slice(0, limit).map(r => recordView(r, this.ledger.hidden)),
      historyCount: related.length });
  },
  loadHistory() {
    const n = this.data.recent.length;
    if (n >= this.data.historyCount) return;
    const more = this.ledger.state.records.filter(r => r.contactId === this.data.contactId)
      .slice(n, n + limit).map(r => recordView(r, this.ledger.hidden));
    this.setData({ recent: this.data.recent.concat(more) });
  },
  showReasons() { if (!this.data.busy) this.setData({ sheet: "reasons", custom: "" }); },
  setReason(reason) {
    this.dirty();
    const patch = { reason, sheet: "", custom: "" };
    if (restrained(reason)) {
      patch.marked = false;
      if (this.data.presetUsed) Object.assign(patch, { amount: "", presetUsed: false });
    }
    this.setData(patch);
    this.paint();
  },
  addReason() {
    const reason = this.data.custom.trim();
    if (!reason) return toast("请填写事由");
    if (reasons.includes(reason) || this.data.customReasons.includes(reason)) return this.setReason(reason);
    return this.commit({ action: "reason", reason }, result => this.setReason(result.reason));
  },
  toggleMark() {
    if (!this.data.canMark || this.data.busy) return;
    this.dirty();
    this.setData({ marked: !this.data.marked });
  },
  toggleContinuous() {
    if (!this.data.id && !this.data.busy) this.setData({ continuous: !this.data.continuous });
  },
  save() {
    const { id, direction, amount, contactId, reason, date, note, locked, linked, marked, continuous } = this.data;
    // A note-only edit must not send the original unmasked amount to the view.
    const original = locked && this.ledger.state.records.find(r => r.id === id);
    const fen = locked ? original && original.fen : parseFen(amount);
    if (!fen) return toast("请输入有效金额，最多两位小数");
    if (!contactId) return toast("请选择或新建联系人");
    if (!reason) return toast("请选择或添加事由");
    const change = { action: "record", record: { id, direction, fen, contactId, reason, date, note: note.trim() } };
    if (marked && !restrained(reason)) change.mark = markFor(direction);
    else if (linked) change.mark = "none";
    return this.commit(change, result => {
      this.saved();
      const stack = getCurrentPages();
      const parent = stack[stack.length - 2];
      const fromIndex = !id && parent && parent.route === "packages/gift-ledger/index";
      const message = id ? "修改已保存" : change.mark === "done" ? "已保存，并标记为已回礼" :
        change.mark === "pending" ? "已保存，并加入待回礼" : "已保存";
      if (fromIndex) {
        this.ledger.savedRecordId = result.record.id;
        this.ledger.saveMessage = continuous ? "" : message;
      }
      if (!id && continuous) {
        this.reset({ direction, date, reason });
        this.paint();
        wx.pageScrollTo({ scrollTop: 0, duration: 0 });
        toast("已保存，请继续下一笔");
      } else {
        wx.navigateBack({ success: () => { if (!fromIndex) toast(message); } });
      }
    });
  },
})));
