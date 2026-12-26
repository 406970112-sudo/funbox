require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const tap = dataset => ({ currentTarget: { dataset } });
const contact = { id: 9, name: "李明", relation: "亲戚", memo: "表哥", mark: "pending" };
const received = { id: 7, direction: "in", contactId: 9, date: "2026-05-02", fen: 100000, reason: "婚礼", note: "" };
const sent = { ...received, id: 8, direction: "out", date: "2026-12-02", fen: 80000, reason: "乔迁" };

function mount(t, route, params, person = contact) {
  let definition;
  global.Page = page => { definition = page; };
  global.wx = { getStorageSync: key => key === "accessToken" ? "A" : undefined, showToast() {} };
  global.getCurrentPages = () => [];
  t.after(() => {
    delete global.Page;
    delete global.wx;
    delete global.getCurrentPages;
  });
  const file = require.resolve("../packages/gift-ledger/" + route);
  delete require.cache[file];
  require(file);
  const page = { ...definition, data: structuredClone(definition.data),
    setData(patch) { Object.assign(this.data, patch); } };
  page.onLoad(params);
  page.ledger.state = structuredClone({ contacts: [person], records: [sent, received], revision: 2, reasons: [] });
  return page;
}

test("manual return status changes independently of amounts and never pre-fills an outgoing entry", async t => {
  const page = mount(t, "person", { id: "9" });
  page.onShow();
  assert.equal(page.data.balance.detailText, "收多 ¥200");
  assert.equal(page.data.groups[0].totals.count, 2);
  wx.navigateTo = ({ url }) => assert.equal(url, "/packages/gift-ledger/editor");
  page.create(tap({ direction: "out" }));
  assert.deepEqual(page.ledger.defaults, { contactId: 9, direction: "out", returning: true });
  const changes = [];
  wx.request = ({ data, success }) => {
    changes.push(data);
    success({ statusCode: 200, data: { action: data.action, revision: data.revision + 1,
      marks: [{ contactId: data.contactId, mark: data.mark, markSource: 0 }] } });
  };
  for (const mark of ["done", "none", "pending"]) {
    page.showMarks();
    await page.setMark(tap({ mark }));
    assert.equal(changes.at(-1).action, "mark");
    assert.equal(changes.at(-1).contactId, 9);
    assert.equal(page.data.contact.mark, mark);
    assert.equal(page.data.sheet, "");
    assert.equal(page.data.balance.detailText, "收多 ¥200");
    assert.deepEqual(page.ledger.state.records, [sent, received]);
    page.create(tap({ direction: "out" }));
    assert.equal(page.ledger.defaults.returning, mark === "pending");
  }
  assert.deepEqual(changes.map(c => c.revision), [2, 3, 4]);
  page.ledger.hidden = true;
  page.paint();
  assert.equal(page.data.totals.income, "••••");
  assert.equal(page.data.groups[0].totals.outgoing, "••••");
  assert.equal(page.data.groups[0].rows[0].amount, "••••");
  assert.doesNotMatch(JSON.stringify(page.data), /1,000|80000|100000/);
  wx.request = ({ success }) => success({ statusCode: 409, data: { error: "ledger_changed" } });
  page.showMarks();
  await page.setMark(tap({ mark: "done" }));
  assert.equal(page.data.contact.mark, "pending");
  assert.equal(page.data.sheet, "mark");
  assert.equal(page.ledger.stale, true);
});

test("record deletion warns only for the linked mark, and sensitive details stay masked", async t => {
  const page = mount(t, "detail", { id: "8" }, { ...contact, mark: "done", markSource: 8 });
  page.ledger.hidden = true;
  page.onShow();
  assert.equal(page.data.row.amount, "••••");
  assert.equal(page.data.row.directionLabel, "送出");
  const warnings = [];
  wx.showModal = ({ content, success }) => { warnings.push(content); success({ confirm: false }); };
  await page.remove();
  assert.match(warnings[0], /回礼标记/);
  page.ledger.state.contacts[0].markSource = 0;
  page.ledger.state.records[0].reason = "白事";
  page.paint();
  assert.equal(page.data.row.restrained, true);
  await page.remove();
  assert.doesNotMatch(warnings[1], /回礼/);
  assert.equal(page.ledger.state.records.length, 2);
});

test("the legacy contact selector returns two levels and sends only the created id", async t => {
  const page = mount(t, "contact", { select: "1" });
  page.ledger.prefill = "新同事";
  page.onShow();
  page.showRelations();
  assert.equal(page.data.sheet, "relation");
  page.chooseRelation(tap({ relation: "同事" }));
  assert.equal(page.data.sheet, "");
  const events = [];
  page.getOpenerEventChannel = () => ({ emit: (...args) => events.push(args) });
  wx.request = ({ data, success }) => success({ statusCode: 200, data: {
    revision: 3, action: "contact", contact: { ...data.contact, id: 10 },
  } });
  wx.navigateBack = ({ delta }) => events.push(delta);
  await page.save();
  assert.deepEqual(events, [["created", 10], 2]);
  assert.equal(page.ledger.state.contacts[0].name, "新同事");
  assert.equal(page.ledger.state.contacts[0].relation, "同事");
});
