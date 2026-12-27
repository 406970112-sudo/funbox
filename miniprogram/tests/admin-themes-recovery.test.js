const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { defaults, validate } = require("../utils/template-contract");
const events = require("../utils/entry-events");
const { THEME_STORE_IDS } = require("../utils/theme-catalog");

// Exercise the template gate as well as the controller. A failed session check
// resets the view before an ordinary admin API request can run.
async function openDraft(t) {
  const key = "admin.themes";
  const session = { userId: "admin", permissions: ["themes.manage"] };
  const cfg = { revision: 1, items: THEME_STORE_IDS.map(id => ({ id, price: 10, enabled: true })) };
  const server = { token: "test-token", session, cfg, warn: false, fail: false };
  let page;
  global.Page = definition => {
    page = { ...definition, setData(patch, done) { Object.assign(this.data, patch); done?.(); } };
  };
  global.wx = {
    getStorageSync: name => name === "accessToken" ? server.token : "",
    enableAlertBeforeUnload() { server.warn = true; },
    disableAlertBeforeUnload() { server.warn = false; },
    stopPullDownRefresh() {},
    request({ url, method, success, fail }) {
      assert.equal(method, "GET");
      if (server.fail) return fail({ errMsg: "timeout" });
      const path = new URL(url).pathname;
      const data = path.endsWith("/page-entry/" + key)
        ? { access: "visible", session, pageKey: key, revision: 1, ...validate(key, defaults[key]) }
        : path.endsWith("/session") ? session : cfg;
      success({ statusCode: 200, data: structuredClone(data) });
    },
  };
  events.show();
  const file = require.resolve("../packages/admin/themes/index");
  delete require.cache[file];
  require(file);
  t.after(() => {
    page.onUnload();
    events.hide();
    delete global.Page;
    delete global.wx;
  });
  page.onLoad();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  await page.onShow();
  await settle();
  const tap = (action, value) => page.tap({ currentTarget: { dataset: { action, value } } });
  tap("price", THEME_STORE_IDS[0]);
  page.inputPrice({ detail: { value: "777" } });
  tap("apply");
  assert.equal(page.data.changeCount, 1);
  assert.equal(server.warn, true);
  return { page, tap, server, settle };
}

test("主题改价后断网立即隐藏数据，同账号恢复时保留草稿，放弃后解除退出提示", async t => {
  const { page, tap, server, settle } = await openDraft(t);
  events.network(false);
  assert.equal(page.data.tplReady, false);
  assert.equal(page.data.rows.length, 0);
  assert.equal(page.data.ready, false);
  events.network(true);
  await settle();
  assert.equal(page.data.rows[0].price, 777);
  assert.equal(page.data.changeCount, 1);
  assert.equal(page.data.stale, false);
  tap("review");
  tap("discard");
  tap("discard-now");
  assert.equal(page.data.rows[0].price, 10);
  assert.equal(server.warn, false);
});

test("主题管理验权连续超时后，恢复草稿仍按原版本检查冲突", async t => {
  const { page, server, settle } = await openDraft(t);
  server.fail = true;
  await page.onPullDownRefresh();
  await page.retryTemplate();
  assert.equal(page.data.rows.length, 0);
  server.fail = false;
  server.cfg.revision = 2;
  await page.retryTemplate();
  await settle();
  assert.equal(page.data.rows[0].price, 777);
  assert.equal(page.data.revision, 1);
  assert.equal(page.data.stale, true);
  assert.equal(server.warn, true);
});

test("单项编辑尚未完成时断网，重新验权后恢复表单，保留原值直到确认", async t => {
  const { page, tap, settle } = await openDraft(t);
  const id = THEME_STORE_IDS[0];
  tap("undo");
  tap("price", id);
  page.inputPrice({ detail: { value: "888" } });
  page.keyboardChange({ detail: { height: 298 } });
  events.network(false);
  assert.equal(page.data.editor, null);
  events.network(true);
  await settle();
  assert.equal(page.data.sheet, "edit");
  assert.equal(page.data.editor.value, "888");
  assert.equal(page.data.editor.focus, false);
  assert.equal(page.data.keyboard, 0);
  assert.equal(page.data.rows[0].price, 10);
  assert.equal(page.data.changeCount, 0);
  tap("apply");
  assert.equal(page.data.rows[0].price, 888);
});

test("断网后重新核对批量编辑，只更新原先选中的主题", async t => {
  const { page, tap, settle } = await openDraft(t);
  const id = THEME_STORE_IDS[1];
  tap("batch");
  tap("item", id);
  tap("batch-set");
  tap("editor-state", 2);
  events.network(false);
  events.network(true);
  await settle();
  assert.equal(page.data.batch, true);
  assert.deepEqual(page.data.selected, [id]);
  assert.equal(page.data.editor.state, 2);
  tap("apply");
  assert.equal(page.data.rows[0].price, 777);
  assert.equal(page.data.rows[0].enabled, true);
  assert.equal(page.data.rows[1].enabled, false);
  assert.equal(page.data.rows[1].price, 10);
});

test("还原开关时没有待上架提示，保留其他改价和撤销操作", async t => {
  const { page, tap } = await openDraft(t);
  const id = THEME_STORE_IDS[1];
  tap("toggle", id);
  assert.match(page.data.undoText, /待下架/);
  tap("toggle", id);
  assert.equal(page.data.changeCount, 1);
  assert.match(page.data.undoText, /还原/);
  tap("undo");
  assert.equal(page.data.rows[1].enabled, false);
  assert.equal(page.data.rows[0].price, 777);
});

test("只允许批量价格留空，短屏键盘弹出时在价格行内提示整数范围", () => {
  const sheet = fs.readFileSync(require.resolve("../packages/admin/themes/sheets.wxml"), "utf8");
  const field = sheet.split('id="price-field"')[1].split('class="presets"')[0];
  assert.match(field, /placeholder="{{editor.single \? '必填' : '不修改'}}"/);
  assert.match(field, /editor.invalid[^}]*0 至 100000/);
});

for (const change of ["撤销权限", "切换账号", "重新登录"]) {
  test("主题管理断网后" + change + "不会恢复旧草稿或遗留退出提示", async t => {
    const { page, server, settle, tap } = await openDraft(t);
    tap("price", THEME_STORE_IDS[0]);
    page.inputPrice({ detail: { value: "999" } });
    events.network(false);
    if (change === "撤销权限") server.session.permissions = ["props.manage"];
    if (change === "切换账号") server.session.userId = "other";
    if (change === "重新登录") server.token = "another-token";
    events.network(true);
    await settle();
    if (change === "撤销权限") {
      assert.equal(page.data.rows.length, 0);
      server.session.permissions = ["themes.manage"];
      await page.retryTemplate();
      await settle();
    }
    assert.equal(page.data.rows[0].price, 10);
    assert.equal(page.data.changeCount, 0);
    assert.equal(page.data.editor, null);
    assert.equal(server.warn, false);
  });
}

test("主题管理长公告和主题列表一起滚动，底栏留在滚动区外", () => {
  const view = fs.readFileSync(require.resolve("../packages/admin/themes/index.wxml"), "utf8");
  const list = view.match(/<scroll-view[^>]*class="directory"[^>]*scroll-y[^>]*>([\s\S]*?)<\/scroll-view>/)[1];
  assert.match(list, /region\.type === 'notice'/);
  assert.match(list, /id="catalog-top"/);
  assert.doesNotMatch(list, /class="actions"/);
});

test("节日封面放大时，加载占位字与其他主题保持相同大小", () => {
  const css = fs.readFileSync(require.resolve("../packages/admin/themes/index.wxss"), "utf8");
  assert.match(css, /\.zoom\s*\{[^}]*transform:scale\(var\(--art-scale\)\)/);
  assert.match(css, /\.zoom \.fallback\s*\{[^}]*transform:scale\(calc\(1 \/ var\(--art-scale\)\)\)/);
});
