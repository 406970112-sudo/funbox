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
  assert.equal(masked.months[0].rows[0].signed, "−¥••••");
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
    const page = { ...def, data: structuredClone(def.data), setData(patch) { Object.assign(this.data, patch); },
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
  editor.choose(tap({ key: "amount", value: "208.08" }));
  editor.choose(tap({ key: "direction", value: "in" }));
  editor.setDate({ detail: { value: "2026-08-08" } });
  editor.setData({ custom: "慰问", note: "临时备注" });
  await editor.addReason();
  editor.selectContact();
  const picker = await app.push("contacts");
  picker.search({ detail: { value: "老周" } });
  picker.add();
  const add = await app.push("contact", { select: "1" });
  assert.equal(add.data.name, "老周");
  await add.save();
  assert.equal(editor.data.contact.name, "老周");
  assert.equal(editor.data.amount, "208.08");
  await editor.save(tap({ again: true }));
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

test("all native pages follow local and system themes while preserving inputs", async t => {
  const app = mount(t);
  const index = await app.push("index");
  for (const name of pages) {
    const page = name === "index" ? index : await app.push(name, { id: "1" });
    assert.equal(page.data.ready, true);
    for (const [choice, cls, color] of [["winter", "theme-winter", "#d7e7fb"], ["new-year", "theme-new-year", "#c62219"], ["mid-autumn", "theme-mid-autumn", "#161e54"], ["default", "", "#f5f7fa"]]) {
      if (theme.USER_CHOICES.includes(choice)) theme.setUserThemeChoice(choice);
      else {
        theme.setServerThemeCache({ defaultTheme: choice, revision: 2 });
        theme.setUserThemeChoice("auto");
      }
      assert.equal(page.data.themeClass, cls);
      assert.equal(app.nav.at(-1), color);
      if (name === "editor") assert.equal(page.data.amount, "1.01");
    }
    theme.setUserThemeChoice("auto");
    theme.setServerThemeCache({ defaultTheme: "winter", revision: 3 });
    assert.equal(page.data.isWinter, true);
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
  editor.choose(tap({ key: "amount", value: "120" }));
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
  assert.equal(contactView.oweCount, 1);
  assert.deepEqual(contactView.balanceCounts, { all: 3, owe: 1, over: 1, even: 1 });
  assert.equal(contactView.people[0].balanceStatus, "owe");
  assert.equal(contactView.people[0].balanceBadge, "待回礼 ¥500");
  assert.equal(contactView.people[1].balanceBadge, "多送 ¥600");
  assert.equal(contactView.people[2].balanceBadge, "已平账");

  const oweOnly = model.overview(richState, { ...options, tab: "contacts", contactFilter: "owe" });
  assert.deepEqual(oweOnly.people.map(p => p.name), ["林晓"]);

  const personHist = model.history(richState, 1, false, 40);
  assert.equal(personHist.balance.status, "owe");
  assert.equal(personHist.balance.suggestedReturn, "500");

  const exported = model.exportLedger(richState, { year: "2026" });
  assert.equal(exported.count, 3);
  assert.ok(exported.csv.startsWith("\uFEFF"));
  assert.match(exported.csv, /"现场,红包"/);
  assert.match(exported.summaryText, /人情簿账单汇总（2026年）/);
});

test("overview keeps year totals when filtering and masks monthly subtotals", async t => {
  const app = mount(t);
  const index = await app.push("index");
  index.chooseYear({ detail: { value: index.data.years.indexOf("2025年") } });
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
  const app = mount(t, { ...state, records: [gift] });
  const index = await app.push("index");
  index.toggleHidden();
  index.search({ detail: { value: "财务部" } });
  index.showOweContacts();
  assert.equal(index.data.tab, "contacts");
  assert.equal(index.data.query, "");
  assert.equal(index.data.contactFilter, "owe");
  assert.deepEqual(index.data.people.map(p => p.balanceBadge), ["待回礼"]);
  index.toggleHidden();
  assert.equal(index.data.people[0].balanceBadge, "待回礼 ¥1.01");
  index.switchTab(tap({ tab: "records" }));
  index.openExport();
  assert.equal(index.data.exportData.count, 1);
  assert.equal(index.data.sheet, "export");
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
