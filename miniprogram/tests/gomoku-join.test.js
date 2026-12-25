const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function mount(t) {
  let page;
  global.Page = controller => { page = controller; };
  t.after(() => { delete global.Page; });
  delete require.cache[require.resolve("../packages/gomoku/table/index")];
  require("../packages/gomoku/table/index");
  page.setData = patch => Object.assign(page.data, patch);
  page.data.draft.name = " 小禾 ";
  page.openSheet({ currentTarget: { dataset: { sheet: "join" } } });
  const sent = [];
  page.command = (action, data) => sent.push({ action, data });
  const input = value => page.editRoomToken({ detail: { value } });
  return { page, input, sent };
}

test("五子棋房间码可粘贴文字口令，密码仍用数字密文框，象棋保留数字输入", () => {
  const wxml = fs.readFileSync(path.join(__dirname, "../templates/board-sheets.wxml"), "utf8");
  assert.match(wxml, /<input wx:if="{{chess}}" type="number" maxlength="6"[^>]+bindinput="edit"/);
  assert.match(wxml, /<input wx:else type="text"[^>]+可粘贴房间码和密码[^>]+bindinput="editRoomToken"/);
  assert.match(wxml, /<input type="number" password="{{true}}" maxlength="6" value="{{joinPassword}}"/);
});

test("整段口令自动填入两栏，保留前导零，确认后才发起真实入房命令", t => {
  const { page, input, sent } = mount(t);
  for (const [text, password] of [
    ["房间码 012345 密码 006678", "006678"],
    ["房间码：012345，房间密码：00667", "00667"],
    [" 012345\n  0066 ", "0066"],
  ]) {
    assert.equal(input(text), "012345");
    assert.equal(page.data.joinCode, "012345");
    assert.equal(page.data.joinPassword, password);
  }
  assert.equal(sent.length, 0);
  page.join();
  assert.deepEqual(sent, [{ action: "join", data: { code: "012345", password: "0066", name: "小禾" } }]);
});

test("手填仍逐栏校验，残缺和多段口令不误填，加入中及面板关闭后忽略输入", t => {
  const { page, input, sent } = mount(t);
  for (const text of ["123456 密码 123", "1234567 1234", "123456 4567 7890", "123456 1234567"]) {
    input(text);
    assert.equal(page.data.errorField, "joinCode");
    assert.equal(page.data.joinPassword, "");
    page.join();
  }
  input("123");
  assert.equal(page.data.error, "");
  page.join();
  assert.equal(page.data.errorField, "joinCode");
  input("123456");
  page.join();
  assert.equal(page.data.errorField, "joinPassword");
  page.edit({ currentTarget: { dataset: { field: "joinPassword" } }, detail: { value: "4321" } });
  page.setData({ busy: true });
  input("234567 9876");
  page.setData({ busy: false, sheet: "invite" });
  input("234567 9876");
  assert.equal(page.data.joinCode, "123456");
  assert.equal(page.data.joinPassword, "4321");
  assert.equal(sent.length, 0);
});
