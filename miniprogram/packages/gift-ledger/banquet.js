const { ledgerPage, toast } = require("./session");
const { banquetReasons, giftReferences, today, dateLabel, parseFen, money, decorate } = require("./model");

Page(ledgerPage({
  data: {
    reasons: banquetReasons,
    reason: banquetReasons[0],
    date: today(),
    dateLabel: dateLabel(today()),
    guestName: "",
    selectedContactId: 0,
    amount: "",
    note: "",
    presets: [200, 500, 600, 800, 1000, 2000],
    suggestions: [],
    sessionRecords: [],
    sessionCount: 0,
    sessionTotal: "0",
    giftReferences,
    sheet: "",
  },

  init() {
    const date = today();
    this.setData({ date, dateLabel: dateLabel(date) });
  },

  paint() {
    const hidden = this.ledger.hidden;
    const raw = (this.data.guestName || "").trim().toLowerCase();
    const list = (this.ledger.state && this.ledger.state.contacts) || [];
    const matched = raw
      ? list.filter(c => c.name.toLowerCase().includes(raw) || (c.memo && c.memo.toLowerCase().includes(raw)))
      : list;
    const suggestions = matched.slice(0, 8).map(c => ({
      ...decorate(c),
      selected: c.id === this.data.selectedContactId,
    }));
    const rawSession = this._sessionItems || [];
    let sumFen = 0;
    const sessionRecords = rawSession.map(item => {
      sumFen += item.fen;
      return { ...item, amountText: "+¥" + money(item.fen, hidden) };
    });
    this.setData({
      suggestions,
      sessionRecords,
      sessionCount: sessionRecords.length,
      sessionTotal: money(sumFen, hidden),
    });
  },

  syncDirty(name, amount) {
    if ((name || "").trim() || (amount || "").trim()) this.dirty();
    else this.saved();
  },

  selectReason(e) {
    const reason = e.currentTarget.dataset.reason;
    if (reason) this.setData({ reason });
  },

  setDate(e) {
    const date = e.detail.value || today();
    this.setData({ date, dateLabel: dateLabel(date) });
  },

  inputName(e) {
    const guestName = e.detail.value;
    const trimmed = guestName.trim();
    const list = (this.ledger.state && this.ledger.state.contacts) || [];
    const current = list.find(c => c.id === this.data.selectedContactId);
    const selectedContactId = current && current.name === trimmed ? current.id : 0;
    this.setData({ guestName, selectedContactId });
    this.syncDirty(guestName, this.data.amount);
    this.paint();
  },

  pickContact(e) {
    const id = Number(e.currentTarget.dataset.id);
    const list = (this.ledger.state && this.ledger.state.contacts) || [];
    const contact = list.find(c => c.id === id);
    if (!contact) return;
    this.setData({ guestName: contact.name, selectedContactId: contact.id });
    this.syncDirty(contact.name, this.data.amount);
    this.paint();
  },

  inputAmount(e) {
    const amount = e.detail.value;
    this.setData({ amount });
    this.syncDirty(this.data.guestName, amount);
  },

  choosePreset(e) {
    const amount = String(e.currentTarget.dataset.value);
    this.setData({ amount });
    this.syncDirty(this.data.guestName, amount);
  },

  inputNote(e) {
    this.setData({ note: e.detail.value });
  },

  showReference() {
    this.setData({ sheet: "reference" });
  },

  saveNext() {
    if (this.data.busy) return;
    const name = (this.data.guestName || "").trim();
    const fen = parseFen(this.data.amount);
    if (!name) return toast("请输入或点选送礼人姓名");
    if (!fen) return toast("请输入有效金额，最多两位小数");

    const contacts = (this.ledger.state && this.ledger.state.contacts) || [];
    let contact = contacts.find(c => c.id === this.data.selectedContactId && c.name === name);
    if (!contact) {
      const exact = contacts.filter(c => c.name === name);
      if (exact.length === 1) {
        contact = exact[0];
      } else if (exact.length > 1) {
        return toast("有同名联系人，请从下方点选区分");
      }
    }

    const saveRecordFor = target => {
      const note = (this.data.note || "").trim();
      const record = {
        id: 0,
        direction: "in",
        fen,
        contactId: target.id,
        reason: this.data.reason,
        date: this.data.date,
        note,
      };
      return this.commit({ action: "record", record }, result => {
        const saved = result && result.record ? result.record : { ...record, id: Date.now() };
        this._sessionItems = [
          {
            id: saved.id,
            name: target.name,
            subtitle: [target.relation, this.data.reason].filter(Boolean).join(" · "),
            fen,
            tone: (target.id - 1) % 5,
            initial: Array.from(target.name)[0],
          },
          ...(this._sessionItems || []),
        ];
        this.saved();
        this.setData({ guestName: "", selectedContactId: 0, amount: "", note: "" });
        this.paint();
        toast(`已入账：${target.name} +¥${money(fen)}`);
      });
    };

    if (contact) return saveRecordFor(contact);
    return this.commit(
      { action: "contact", contact: { id: 0, name: name.slice(0, 20), relation: "朋友", memo: "" } },
      result => {
        const created = result && result.contact;
        if (!created) return toast("创建联系人失败，请重试");
        return saveRecordFor(created);
      },
    );
  },
}));
