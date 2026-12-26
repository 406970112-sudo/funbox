require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../packages/gift-ledger/model");
const theme = require("../utils/theme");
const { discoverPath } = require("../utils/discover-entries");

const contact = { id: 1, name: "陈明", relation: "同事", memo: "设计部" };
const gift = { id: 1, direction: "in", contactId: 1, date: "2025-01-03", fen: 101, reason: "探望", note: "问候" };
const state = {
  revision: 3, contacts: [contact, { ...contact, id: 2, memo: "财务部" }], reasons: [],
  records: [{ ...gift, id: 2, direction: "out", date: "2026-12-01", fen: 50000, reason: "白事" }, gift],
};
const pages = require("../app.json").subPackages.find(p => p.root === "packages/gift-ledger").pages;
const options = { year: "", query: "", tab: "records", hidden: false, max: 40, filters: model.emptyFilters() };

test("gift ledger entry requires login, belongs to its own registered subpackage", () => {
  const path = discoverPath("giftLedger", true);
  assert.equal(path, "/packages/gift-ledger/index");
  assert.equal(decodeURIComponent(discoverPath("giftLedger")), "/pages/auth/index?mode=login&returnTo=" + path);
  assert.deepEqual(pages, ["index", "editor", "person", "detail", "contacts", "contact"]);
});

test("amounts are integer fen and invalid precision is never rounded silently", () => {
  assert.equal(model.parseFen("100.01"), 10001);
  assert.equal(model.parseFen("0.29"), 29);
  assert.equal(model.money(123456789), "1,234,567.89");
  for (const v of ["-2", "0", "1.002", "1e5", "10000000"]) assert.equal(model.parseFen(v), 0);
});

test("default all years, exact filters, namesakes, totals independent of rendered batch size", () => {
  const view = model.overview(state, options);
  assert.equal(view.totals.count, 2);
  assert.equal(view.totals.income, "1.01");
  assert.equal(view.months[0].rows[0].name, "陈明 · 设计部");
  assert.equal(model.overview(state, { ...options, year: "2025" }).totals.outgoing, "0");
  const filtered = model.overview(state, { ...options, filters: { direction: "out", date: "2026-12-01", relation: "同事", reason: "白事" } });
  assert.equal(filtered.subtotal.count, 1);
  assert.equal(filtered.subtotal.hasIncome, false);
  assert.equal(filtered.subtotal.outgoing, "500");
  assert.equal(model.history(state, 2, false, 40).totals.count, 0);
  const paged = model.overview({ ...state, records: Array(81).fill(gift) }, { ...options, query: "问候" });
  assert.equal(paged.months[0].rows.length, 40);
  assert.equal(paged.months[0].totals.income, "81.81");
  assert.equal(paged.hasMore, true);
  const masked = model.overview(state, { ...options, hidden: true });
  assert.equal(masked.totals.income, "••••");
  assert.equal(masked.months[0].rows[0].amount, "••••");
  assert.equal(masked.months[0].rows[0].directionLabel, "送出");
  assert.equal(masked.totals.netFen, undefined);
});

function mount(t, seed = state) {
  const storage = { accessToken: "A" };
  const stack = [], calls = [], nav = [];
  let snapshot = structuredClone(seed);
  global.getCurrentPages = () => stack;
  global.wx = {
    getStorageSync: k => storage[k],
    setStorageSync: (k, v) => { storage[k] = v; },
    setNavigationBarColor(v) { nav.push(v.backgroundColor); },
    setNavigationBarTitle() {}, showToast() {}, pageScrollTo() {}, stopPullDownRefresh() {},
    navigateTo(o) { calls.push(o); },
    navigateBack(o = {}) {
      for (let i = 0; i < (o.delta || 1); i++) stack.pop().onUnload();
      stack.at(-1).onShow();
      o.success?.();
    },
    request(o) {
      if (o.url.endsWith("/theme")) return o.success({ statusCode: 200, data: { defaultTheme: "default" } });
      assert.equal(o.header.Authorization, "Bearer A");
      if (o.method === "GET") return o.success({ statusCode: 200, data: structuredClone(snapshot) });
      assert.equal(o.data.revision, snapshot.revision);
      const result = { ...o.data, revision: snapshot.revision + 1 };
      if (result.contact) result.contact.id ||= result.revision;
      if (result.record) result.record.id ||= result.revision;
      snapshot = model.applyChange(snapshot, result);
      o.success({ statusCode: 200, data: result });
    },
  };
  t.after(() => {
    stack.forEach(p => p.onUnload());
    theme.resetThemeMemoryForTest();
    delete global.wx;
    delete global.getCurrentPages;
    delete global.Page;
  });
  return { nav, storage, stack, async push(route, params = {}) {
    let def;
    global.Page = value => { def = value; };
    const file = require.resolve("../packages/gift-ledger/" + route);
    delete require.cache[file];
    require(file);
    const events = calls.pop()?.events;
    const page = { ...def, route: "packages/gift-ledger/" + route, data: structuredClone(def.data), setData(patch) { Object.assign(this.data, patch); },
      getOpenerEventChannel() { return { emit: (key, value) => events[key](value) }; } };
    stack.at(-1)?.onHide();
    stack.push(page);
    page.onLoad(params);
    await page.onShow();
    return page;
  } };
}

const tap = dataset => ({ currentTarget: { dataset } });
test("new contact inside a gift preserves the draft, save-and-continue resets only per-person fields", async t => {
  const app = mount(t);
  const index = await app.push("index");
  assert.equal(index.data.year, "");
  index.create();
  const editor = await app.push("editor");
  editor.input({ currentTarget: { dataset: { key: "amount" } }, detail: { value: "208.08" } });
  editor.choose(tap({ key: "direction", value: "in" }));
  editor.setDate({ detail: { value: "2026-08-08" } });
  editor.setData({ custom: "慰问", note: "临时备注" });
  await editor.addReason();
  editor.selectContact();
  editor.search({ detail: { value: "老周" } });
  editor.addContact();
  const add = await app.push("contact", { select: "inline" });
  assert.equal(add.data.name, "老周");
  await add.save();
  assert.equal(editor.data.contact.name, "老周");
  assert.equal(editor.data.amount, "208.08");
  editor.toggleContinuous();
  await editor.save();
  assert.equal(editor.data.direction, "in");
  assert.equal(editor.data.date, "2026-08-08");
  assert.equal(editor.data.reason, "慰问");
  assert.equal(editor.data.contact, null);
  assert.equal(editor.data.note, "");
  assert.equal(editor.data.amount, "");
  wx.navigateBack();
  assert.equal(index.data.totals.income, "209.09");
  assert.equal(index.data.year, "");
  assert.equal(index.data.months[1].rows[0].name, "老周");
  await index.refresh();
  assert.equal(index.data.totals.income, "209.09");
});

test("ledger content stays neutral and preserves inputs when the entry theme changes", async t => {
  const app = mount(t);
  const index = await app.push("index");
  for (const name of pages) {
    const page = name === "index" ? index : await app.push(name, { id: "1" });
    assert.equal(page.data.ready, true);
    for (const choice of ["winter", "new-year", "mid-autumn", "default"]) {
      if (theme.USER_CHOICES.includes(choice)) theme.setUserThemeChoice(choice);
      else {
        theme.setServerThemeCache({ defaultTheme: choice, revision: 2 });
        theme.setUserThemeChoice("auto");
      }
      assert.ok(!page.data.themeClass && !page.data.festivalId);
      assert.equal(require("../packages/gift-ledger/" + name + ".json").navigationBarBackgroundColor, "#f5f7fa");
      assert.ok(!app.nav.length || app.nav.at(-1) === "#f5f7fa");
      if (name === "editor") assert.equal(page.data.amount, "1.01");
    }
    theme.setUserThemeChoice("auto");
    theme.setServerThemeCache({ defaultTheme: "winter", revision: 3 });
    assert.ok(!page.data.isWinter);
    if (name !== "index") wx.navigateBack();
  }
});

test("in-flight saves cannot leak across accounts or replace another account's ledger", async t => {
  const app = mount(t);
  const index = await app.push("index");
  const editor = await app.push("editor", { id: "1" });
  let redirect, pending;
  wx.reLaunch = opts => { redirect = opts.url; };
  wx.request = opts => { pending = opts; };
  const promise = editor.save(tap({}));
  app.storage.accessToken = "B";
  pending.success({ statusCode: 200, data: { revision: 4, action: "delete", deleteId: 1 } });
  await promise;
  assert.equal(index.ledger.state, null);
  assert.equal(editor.data.ready, false);
  assert.equal(redirect, "/packages/gift-ledger/index");
});

test("stale revision keeps the draft and refreshes the ledger on return", async t => {
  const app = mount(t);
  const index = await app.push("index");
  const editor = await app.push("editor", { id: "1" });
  const request = wx.request;
  wx.request = opts => opts.success({ statusCode: 409, data: { error: "ledger_changed" } });
  editor.input({ currentTarget: { dataset: { key: "amount" } }, detail: { value: "120" } });
  await editor.save(tap({}));
  assert.equal(editor.data.amount, "120");
  assert.equal(index.ledger.state.revision, 3);
  assert.equal(index.ledger.stale, true);
  wx.request = request;
  wx.navigateBack();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(index.ledger.stale, false);
  assert.equal(index.data.totals.income, "1.01");
});

test("contacts compute net balances, pending-return filters and export CSV/text", () => {
  const richState = {
    revision: 5,
    contacts: [
      { id: 1, name: "林晓", relation: "同事", memo: "研发" },
      { id: 2, name: "周明", relation: "朋友", memo: "" },
      { id: 3, name: "王姨", relation: "亲戚", memo: "" },
    ],
    reasons: [],
    records: [
      { id: 10, direction: "in", contactId: 1, date: "2026-10-01", fen: 50000, reason: "婚礼", note: "现场,红包" },
      { id: 11, direction: "out", contactId: 2, date: "2026-09-01", fen: 60000, reason: "婚礼", note: "" },
      { id: 12, direction: "in", contactId: 3, date: "2026-08-01", fen: 100000, reason: "乔迁", note: "" },
      { id: 13, direction: "out", contactId: 3, date: "2025-05-01", fen: 100000, reason: "婚礼", note: "" },
    ],
  };

  const contactView = model.overview(richState, { ...options, tab: "contacts" });
  assert.equal(contactView.pendingCount, 0);
  assert.deepEqual(contactView.markCounts, { all: 3, pending: 0, done: 0, none: 3 });
  assert.equal(contactView.people[0].balanceBadge, "收多 ¥500");
  assert.equal(contactView.people[1].balanceBadge, "送多 ¥600");
  assert.equal(contactView.people[2].balanceBadge, "收送持平");
  const updated = model.applyChange(richState, { revision: 6, action: "mark", marks: [
    { contactId: 1, mark: "done", markSource: 0 }, { contactId: 2, mark: "pending", markSource: 0 },
  ] });
  const directory = { ...options, tab: "contacts", year: "2026", contactFilter: "pending" };
  assert.deepEqual(model.overview(updated, directory).people.map(p => p.name), ["周明"]);
  assert.equal(model.overview(updated, directory).totals.count, 4);
  assert.equal(model.overview(updated, { ...options, year: "2025" }).pendingCount, 1);
  assert.equal(model.overview(updated, { ...directory, netFilter: "income" }).count, 0);
  assert.equal(model.overview(updated, { ...directory, contactFilter: "done", netFilter: "income" }).count, 1);

  const personHist = model.history(richState, 1, false, 40);
  assert.equal(personHist.balance.status, "income");
  assert.equal(personHist.balance.detailText, "收多 ¥500");
  assert.equal(personHist.groups[0].totals.income, "500");

  const exported = model.exportLedger(richState, { year: "2026" });
  assert.equal(exported.count, 3);
  assert.ok(exported.csv.startsWith("\uFEFF"));
  assert.match(exported.csv, /"现场,红包"/);
  assert.match(exported.summaryText, /人情簿账单汇总（2026年）/);
});

test("overview keeps year totals when filtering and masks monthly subtotals", async t => {
  const app = mount(t);
  const index = await app.push("index");
  index.chooseYear(tap({ index: index.data.years.indexOf("2025年") }));
  index.filter();
  index.select(tap({ key: "direction", value: "out" }));
  index.apply();
  assert.equal(index.data.subtotal.count, 0);
  assert.equal(index.data.totals.income, "1.01");
  index.clearAll();
  index.search({ detail: { value: "设计部" } });
  index.toggleHidden();
  assert.equal(index.data.totals.netText, "••••");
  assert.equal(index.data.months[0].totals.outgoing, "••••");
});

test("pending gifts opens a filtered directory and keeps amounts masked across tabs", async t => {
  const app = mount(t, { ...state, contacts: [{ ...contact, mark: "pending" }, state.contacts[1]], records: [gift] });
  const index = await app.push("index");
  index.toggleHidden();
  index.search({ detail: { value: "财务部" } });
  index.showPending();
  assert.equal(index.data.tab, "contacts");
  assert.equal(index.data.query, "");
  assert.equal(index.data.contactFilter, "pending");
  assert.deepEqual(index.data.people.map(p => p.markLabel), ["待回礼"]);
  assert.equal(index.data.people[0].balanceBadge, "收多 ¥••••");
  index.toggleHidden();
  assert.equal(index.data.people[0].balanceBadge, "收多 ¥1.01");
  index.switchTab(tap({ tab: "records" }));
  assert.equal(index.data.query, "财务部");
  index.resetSearch();
  index.openExport();
  assert.equal(index.data.exportData.count, 1);
  assert.equal(index.data.sheet, "export");
});

test("a new contact remains visible after leaving the pending directory, preserving the record query", async t => {
  const app = mount(t);
  const home = await app.push("index");
  home.search({ detail: { value: "设计部" } });
  home.showPending();
  home.search({ detail: { value: "财务部" } });
  home.create();
  const form = await app.push("contact", { directory: "1" });
  form.input({ ...tap({ key: "name" }), detail: { value: "阿琴" } });
  await form.save();
  assert.equal(home.data.people[0].name, "阿琴");
  assert.equal(home.data.people[0].mark, "none");
  assert.equal(home.data.contactFilter, "");
  home.switchTab(tap({ tab: "records" }));
  assert.equal(home.data.query, "设计部");
});

test("draft counts, individual tags, annual scope and export use the same selection", async t => {
  const app = mount(t);
  const home = await app.push("index");
  home.chooseYear(tap({ index: home.data.years.indexOf("2025年") }));
  home.search({ detail: { value: "设计部" } });
  home.filter();
  home.select(tap({ key: "direction", value: "out" }));
  assert.equal(home.data.draftCount, 0);
  home.date({ detail: { value: "2026-12-01" } });
  home.select(tap({ key: "reason", value: "白事" }));
  assert.equal(home.data.draftCount, 1);
  home.apply();
  assert.equal(home.data.year, "2026");
  assert.equal(home.data.tags.length, 3);
  home.clearTag(tap({ key: "date" }));
  home.filter();
  home.resetDraft();
  home.closeSheet();
  assert.deepEqual(home.data.tags.map(tag => tag.label), ["送出", "白事"]);
  home.switchTab(tap({ tab: "contacts" }));
  assert.equal(home.data.totals.count, 2);
  home.search({ detail: { value: "财务部" } });
  home.switchTab(tap({ tab: "records" }));
  assert.equal(home.data.query, "设计部");
  assert.equal(home.data.subtotal.count, 1);
  home.openExport();
  assert.equal(home.data.exportData.scopeLabel, "2026年 · 送出 · 白事 · 搜索「设计部」");
  assert.deepEqual(home.data.exportData.rows.map(r => r.id), [2]);
  home.closeSheet();
  assert.equal(home.data.exportData, null);
});

test("masked previews never hold raw CSV, amounts or notes, export requires a live confirmation", async t => {
  const rows = Array.from({ length: 61 }, (_, i) => ({ ...gift, id: i + 1, fen: 123456, note: "私密备注" }));
  const app = mount(t, { ...state, records: rows });
  const home = await app.push("index");
  const writes = [];
  let modal;
  wx.showModal = opts => { modal = opts; };
  wx.setClipboardData = opts => { writes.push(opts.data); opts.success(); };
  home.toggleHidden();
  home.openExport();
  assert.equal(home.data.exportData.rows.length, 40);
  home.moreExport();
  assert.equal(home.data.exportData.rows.length, 61);
  assert.doesNotMatch(JSON.stringify(home.data), /1,234|123456|私密备注|summaryText|csv/);
  const pending = home.confirmExport(tap({ action: "copy" }));
  assert.match(modal.title, /确认复制完整金额/);
  modal.success({ confirm: false });
  await pending;
  assert.deepEqual(writes, []);
  const stale = home.confirmExport(tap({ action: "csv" }));
  home.onHide();
  modal.success({ confirm: true });
  await stale;
  assert.deepEqual(writes, []);
  await home.onShow();
  home.openExport();
  const copy = home.confirmExport(tap({ action: "copy" }));
  modal.success({ confirm: true });
  await copy;
  assert.match(writes[0], /收到 陈明.*探望.*1,234.56.*私密备注/);
  assert.equal(home.data.hidden, true);
  assert.equal(home.data.exportData, null);
  home.openExport();
  const fallback = home.confirmExport(tap({ action: "csv" }));
  assert.match(modal.content, /剪贴板/);
  modal.success({ confirm: true });
  await fallback;
  assert.equal(writes[1].split("\r\n").length, 62);
  assert.match(writes[1], /收到,陈明,同事,设计部,探望,1234.56/);
});

test("confirmed CSV is removed from the user directory after the share dialogue closes", async t => {
  const home = await mount(t).push("index");
  home.openExport();
  const files = new Map();
  let shared;
  wx.env = { USER_DATA_PATH: "/mock" };
  wx.getFileSystemManager = () => ({
    writeFileSync(path, csv) { files.set(path, csv); },
    unlink({ filePath }) { files.delete(filePath); },
  });
  wx.shareFileMessage = opts => { shared = opts; };
  wx.showModal = opts => opts.success({ confirm: true });
  await home.confirmExport(tap({ action: "csv" }));
  assert.match(files.get(shared.filePath), /送出,陈明,同事,设计部,白事,500.00/);
  shared.complete();
  assert.equal(files.size, 0);
  assert.equal(home.data.exportData, null);
});

test("a closed ledger cancels a pending save and clears sensitive fields throughout the stack", async t => {
  const app = mount(t);
  const home = await app.push("index");
  home.openExport();
  const editor = await app.push("editor", { id: "1" });
  editor.input({currentTarget:{dataset:{key:"note"}}, detail:{value:"私人往来"}});
  let pending, aborted = 0;
  wx.request = options => { pending = options; return { abort() { aborted++; } }; };
  const saving = editor.save(tap({}));
  editor.onAccessRevoked("hidden");
  editor.onHide();
  assert.equal(aborted, 1);
  assert.equal(home.ledger.state, null);
  assert.equal(home.data.exportData, null);
  assert.equal(home.data.months, null);
  assert.equal(editor.data.note, null);
  assert.equal(editor.data.contact, null);
  pending.success({ statusCode: 200, data: { revision: 4, action: "delete", deleteId: 1 } });
  await saving;
  assert.equal(app.stack.at(-1), editor);
  assert.equal(editor.data.ready, false);
  assert.equal(editor.ledger.state, null);
});

test("a temporary ledger recheck retains unsaved fields but drops a stale delete confirmation", async t => {
  const app = mount(t);
  const editor = await app.push("editor", { id: "1" });
  editor.input({currentTarget:{dataset:{key:"note"}}, detail:{value:"未保存"}});
  editor.onAccessRevoked("rechecking");
  editor.onHide();
  assert.equal(editor.ledger.state, null);
  await editor.onShow();
  assert.equal(editor.data.note, "未保存");
  const detail = await app.push("detail", { id: "1" });
  let modal;
  wx.showModal = options => { modal = options; };
  const deleting = detail.remove();
  detail.onAccessRevoked("rechecking");
  detail.onHide();
  await detail.onShow();
  modal.success({confirm:true});
  await deleting;
  assert.equal(app.stack.at(-1), detail);
  assert.equal(detail.ledger.state.records.length, state.records.length);
});
