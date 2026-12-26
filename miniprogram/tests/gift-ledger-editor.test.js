require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const contact = { id: 7, name: "许知夏", relation: "同事", memo: "设计部", mark: "pending" };
const gift = { id: 9, contactId: 7, date: "2025-10-02", direction: "in", fen: 67890, reason: "婚礼", note: "" };
const older = { ...gift, id: 8, date: "2025-08-02", direction: "out", fen: 23500, reason: "乔迁" };
const tap = (key, value) => ({ currentTarget: { dataset: { key, value } } });
const input = (key, value) => ({ ...tap(key), detail: { value } });

function mount(t, { hidden = false, records = [gift, older], contacts = [contact], id, defaults } = {}) {
  const ledger = { token: "member", state: { contacts, records, reasons: [], revision: 2 }, hidden, defaults };
  const sent = [], patches = [], messages = [];
  let controller;
  global.wx = {
    getStorageSync: key => key === "accessToken" ? ledger.token : null,
    showToast: ({ title }) => messages.push(title),
    navigateBack: ({ success }) => success(), pageScrollTo() {},
    request({ data, success }) {
      sent.push(data);
      success({ statusCode: 200, data: { ...data, revision: data.revision + 1,
        record: { ...data.record, id: data.record.id || 10 } } });
    },
  };
  global.Page = value => { controller = value; };
  const file = require.resolve("../packages/gift-ledger/editor");
  delete require.cache[file];
  require(file);
  const page = { ...controller, data: structuredClone(controller.data),
    setData(patch) { patches.push(structuredClone(patch)); Object.assign(this.data, patch); } };
  global.getCurrentPages = () => [{ route: "packages/gift-ledger/index", ledger }, page];
  t.after(() => {
    page.onUnload();
    delete global.Page;
    delete global.wx;
    delete global.getCurrentPages;
  });
  page.onLoad({ id });
  page.onShow();
  return { page, sent, patches, messages };
}

test("白事撤销预选回礼与快捷金额，仍可主动查看往来；探望保留手填金额", async t => {
  const { page, sent } = mount(t, { defaults: { contactId: 7, direction: "out", returning: true } });
  assert.equal(page.data.marked, true);
  page.choose(tap("amount", 500));
  page.choose(tap("reason", "白事"));
  assert.equal(page.data.marked, false);
  assert.equal(page.data.canMark, false);
  assert.equal(page.data.amount, "");
  assert.equal(page.data.hint, null);
  assert.equal(page.data.lastAmount, "");
  page.showReference();
  assert.deepEqual(page.data.recent.map(r => r.amount), ["678.90", "235"]);
  page.closeSheet();
  page.input(input("amount", "351.01"));
  page.choose(tap("reason", "探望"));
  page.toggleMark();
  page.choose(tap("amount", 500));
  assert.equal(page.data.amount, "351.01");
  assert.equal(page.data.plain, true);
  await page.save();
  assert.equal(sent[0].record.fen, 35101);
  assert.equal(sent[0].mark, undefined);
  assert.equal(page.ledger.savedRecordId, 10);
  assert.equal(page.ledger.saveMessage, "已保存");
});

test("普通事由仅参考当前日期及之前的普通往来，不建议包含慰问记录的差额", t => {
  const defaults = { contactId: 7, direction: "out", reason: "婚礼", date: "2026-05-01" };
  const { page } = mount(t, { defaults });
  assert.equal(page.data.hint.id, 9);
  assert.equal(page.data.lastAmount, "678.9");
  assert.equal(page.data.netAmount, "443.9");
  page.ledger.state.records.unshift({ ...gift, id: 11, date: "2026-04-01", reason: "住院慰问" });
  page.paint();
  assert.equal(page.data.hint.id, 9);
  assert.equal(page.data.netAmount, "");
  page.setDate({ detail: { value: "2025-09-01" } });
  assert.equal(page.data.hint.id, 8);
  page.choose(tap("reason", "吊唁"));
  assert.equal(page.data.hint, null);
  assert.equal(page.data.canMark, false);
});

test("连续记录只延续方向、日期、事由，回礼选择仅提交一次", async t => {
  const defaults = { contactId: 7, direction: "out", reason: "乔迁", date: "2026-09-01" };
  const { page, sent } = mount(t, { defaults });
  page.toggleMark();
  page.toggleContinuous();
  page.choose(tap("amount", 500));
  page.input(input("note", "代家人转达"));
  await page.save();
  assert.equal(sent[0].mark, "done");
  assert.equal(page.data.direction, "out");
  assert.equal(page.data.date, defaults.date);
  assert.equal(page.data.reason, defaults.reason);
  assert.equal(page.data.continuous, true);
  assert.equal(page.data.contact, null);
  assert.equal(page.data.note, "");
  assert.equal(page.data.amount, "");
  assert.equal(page.data.marked, false);
  assert.equal(page.ledger.saveMessage, "");
});

test("重复记录取消时保留草稿，确认后用同一版本重试并提交回礼标记", async t => {
  const { page, sent } = mount(t, {
    defaults: { contactId: 7, direction: "out", returning: true, reason: "乔迁", date: older.date },
  });
  page.input(input("amount", "235"));
  let confirm = false;
  const request = wx.request;
  wx.request = options => options.data.confirmDuplicate ? request(options) :
    options.success({ statusCode: 409, data: { error: "duplicate_record" } });
  wx.showModal = options => options.success({ confirm });
  await page.save();
  assert.equal(sent.length, 0);
  assert.equal(page.data.marked, true);
  assert.equal(page.data.amount, "235");
  assert.equal(page.data.busy, false);
  confirm = true;
  await page.save();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].revision, 2);
  assert.equal(sent[0].mark, "done");
});

test("编辑已关联记录可撤销标记，切换方向后显式选择新标记", async t => {
  const { page, sent } = mount(t, { id: 9, contacts: [{ ...contact, markSource: 9 }] });
  assert.equal(page.data.marked, true);
  page.toggleMark();
  await page.save();
  assert.equal(sent[0].mark, "none");
  page.choose(tap("direction", "out"));
  assert.equal(page.data.marked, false);
  page.toggleMark();
  await page.save();
  assert.equal(sent[1].mark, "done");
});

test("金额遮罩下编辑备注不向视图发送明文，取消显示或页面切走保持遮罩", async t => {
  const { page, patches, sent } = mount(t, { hidden: true, id: gift.id });
  let reply;
  wx.showModal = ({ success }) => { reply = success; };
  assert.equal(page.data.locked, true);
  page.history();
  assert.equal(page.data.recent[0].amount, "••••");
  page.closeSheet();
  const cancel = page.revealAmount();
  reply({ confirm: false });
  await cancel;
  const stale = page.revealAmount();
  page.onHide();
  page.onShow();
  reply({ confirm: true });
  await stale;
  assert.equal(page.ledger.hidden, true);
  page.input(input("note", "更新备注"));
  await page.save();
  assert.equal(sent[0].record.fen, 67890);
  assert.doesNotMatch(JSON.stringify(patches), /67890|678\.9|23500|235/);
});

test("确认显示后允许手动修改金额", async t => {
  const { page, sent } = mount(t, { hidden: true, id: gift.id });
  wx.showModal = ({ success }) => success({ confirm: true });
  await page.revealAmount();
  assert.equal(page.ledger.hidden, false);
  assert.equal(page.data.amount, "678.9");
  page.input(input("amount", "352.01"));
  await page.save();
  assert.equal(sent[0].record.fen, 35201);
});

test("选择联系人和查看历史支持分页，搜索不改动已有草稿", t => {
  const contacts = Array.from({ length: 45 }, (_, i) => ({ ...contact, id: i + 1, memo: "组别" + (i + 1) }));
  const records = Array.from({ length: 48 }, (_, i) => ({ ...gift, id: i + 1, contactId: 45 }));
  const { page } = mount(t, { contacts, records });
  page.input(input("amount", "205.20"));
  page.selectContact();
  assert.equal(page.data.people.length, 40);
  page.loadContacts();
  assert.equal(page.data.people.length, 45);
  page.search({ detail: { value: "组别45" } });
  assert.equal(page.data.people.length, 1);
  page.choosePerson({ currentTarget: { dataset: { id: 45 } } });
  assert.equal(page.data.amount, "205.20");
  page.history();
  assert.equal(page.data.recent.length, 40);
  page.loadHistory();
  assert.equal(page.data.recent.length, 48);
});
