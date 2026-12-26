require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { THEME_STORE_IDS, takeThemePreview } = require("../utils/theme-catalog");
const { snapshot } = require("../packages/admin/themes/catalog");
const seeds = require("../config/asset-seed");
const { getThemeListing } = require("../utils/theme");

const id = "new-year";
const role = "role-tanjiro";
const config = () => ({
  revision: 1,
  items: THEME_STORE_IDS.map(key => ({
    id: key, price: key === role ? 0 : key.startsWith("role-") ? 99 : 15, enabled: key !== role,
  })),
});

async function mount(t, options = {}) {
  const server = {
    cfg: config(), token: "admin", permissions: ["themes.manage"], calls: [], writes: [], navigation: [],
    confirm: false, ...options,
  };
  let definition;
  global.Page = page => { definition = page; };
  global.wx = {
    getStorageSync(key) { return key === "accessToken" ? server.token : ""; },
    setNavigationBarTitle({ title }) { server.title = title; },
    enableAlertBeforeUnload() { server.warn = true; },
    disableAlertBeforeUnload() { server.warn = false; },
    showModal({ success }) { success({ confirm: server.confirm }); },
    navigateTo({ url }) { server.navigation.push(new URL(url, "https://example.org")); },
    request({ url, method, data, header, success }) {
      const path = new URL(url).pathname.replace("/api/v1/mini-admin", "");
      server.calls.push({ path, method, header });
      if (path === "/session") {
        return success({ statusCode: 200, data: { userId: server.token, permissions: server.permissions } });
      }
      if (path !== "/themes") throw Error("Unexpected path " + path);
      if (method === "PUT") {
        server.writes.push(data);
        if (server.put) return server.put(success);
        if (server.cfg.revision !== data.revision) {
          return success({ statusCode: 409, data: { error: "theme_config_changed" } });
        }
        const { revision, items, changes = [] } = server.cfg;
        const after = { revision: revision + 1, items: data.items };
        const change = { operatorId: server.token, at: Date.now(), before: { revision, items }, after };
        server.cfg = { ...after, changes: [change, ...changes] };
      }
      success({ statusCode: 200, data: structuredClone(server.cfg) });
    },
  };
  const file = require.resolve("../packages/admin/themes/index");
  delete require.cache[file];
  require(file);
  const page = {
    ...definition, data: structuredClone(definition.data),
    setData(patch, callback) {
      assert.ok(Buffer.byteLength(JSON.stringify(patch)) < 1024 * 1024);
      Object.assign(this.data, patch);
      callback?.();
    },
  };
  t.after(() => {
    page.onHide();
    page.onUnload();
    delete global.Page;
    delete global.wx;
  });
  page.onLoad();
  await page.onShow();
  const tap = (action, value) => page.tap({ currentTarget: { dataset: { action, value } } });
  return { page, server, tap, data: page.data };
}

test("读取真实价格与上架状态，在线封面、搜索、积分和分组筛选共享列表及宫格", async t => {
  const { page, data, server, tap } = await mount(t);
  assert.equal(data.ready, true);
  assert.equal(server.title, "主题管理");
  assert.equal(server.calls[1].header.Authorization, "Bearer admin");
  assert.deepEqual(data.tabs.map(tab => tab.count), [35, 34, 1, 0]);
  assert.equal(data.rows[0].price, 15);
  assert.ok(data.rows.every(row => seeds[row.cover] && row.title && row.caption));
  tap("grid");
  assert.equal(data.grid, true);
  tap("set-fee", 1);
  assert.deepEqual(data.rows.map(row => row.id), [role]);
  tap("set-group", "节日主题");
  assert.equal(data.rows.length, 0);
  tap("clear-all");
  page.editSearch({ detail: { value: " 春节 " } });
  assert.deepEqual(data.rows.map(row => row.id), [id]);
  assert.equal(data.anchor, "catalog-top");
  tap("clear");
  tap("status", 2);
  tap("toggle", role);
  assert.equal(data.rows.length, 0);
  assert.equal(data.changeCount, 1);
  assert.equal(server.warn, true);
  tap("undo");
  assert.equal(data.rows[0].enabled, false);
  assert.equal(server.warn, false);
  assert.equal(server.writes.length, 0);
});

test("单项编辑拒绝非法价格，免费和下架进入同一条复核，只有确认后发送一次完整目录", async t => {
  const { page, data, server, tap } = await mount(t);
  tap("price", id);
  assert.equal(data.editor.focus, true);
  for (const value of ["", "-1", "1.5", "100001", "1e2"]) {
    page.inputPrice({ detail: { value } });
    assert.equal(data.editor.invalid, true);
    tap("apply");
    assert.equal(data.sheet, "edit");
  }
  page.inputPrice({ detail: { value: "100000" } });
  assert.equal(data.editor.canApply, true);
  tap("preset", 0);
  tap("editor-switch");
  tap("apply");
  tap("status", 3);
  assert.equal(data.rows[0].cost, "免费");
  assert.equal(data.rows[0].dirty, true);
  assert.equal(getThemeListing(id).price, 15);
  await tap("publish");
  assert.equal(server.writes.length, 0);
  tap("review");
  assert.equal(data.review.length, 1);
  assert.deepEqual(data.review[0].lines, [{ from: "上架", to: "下架" }, { from: "15 积分", to: "免费" }]);
  await Promise.all([tap("publish"), tap("publish")]);
  const expected = config();
  expected.items[0] = { id, price: 0, enabled: false };
  assert.deepEqual(server.writes, [expected]);
  assert.deepEqual(getThemeListing(id), { id, price: 0, enabled: false });
  assert.equal(data.revision, 2);
  assert.equal(data.changeCount, 0);
  assert.equal(data.status, 0);
  assert.equal(server.warn, false);
  tap("history");
  assert.deepEqual(data.versions.map(version => version.revision), [2, 1]);
  assert.equal(data.versions[0].entries.length, 1);
  assert.ok(data.versions.every(version => !version.items));
  tap("restore", 1);
  assert.equal(data.rows[0].price, 15);
  assert.equal(getThemeListing(id).price, 0);
  assert.equal(data.changeCount, 1);
  assert.equal(server.writes.length, 1);
  tap("history");
  tap("restore", 1);
  assert.equal(data.sheet, "restore");
  tap("restore-now");
  tap("review");
  tap("discard");
  tap("discard-now");
  assert.equal(data.rows[0].price, 0);
  assert.equal(data.changeCount, 0);
});

test("跨组全选和移除按主题 ID 操作，批量留空保留原价，撤销不影响先前修改", async t => {
  const { data, server, tap } = await mount(t);
  tap("toggle", id);
  tap("batch");
  assert.equal(server.title, "批量编辑");
  tap("set-group", "节日主题");
  tap("all");
  assert.equal(data.selected.length, 18);
  tap("set-group", "鬼灭之刃");
  tap("item", role);
  assert.equal(data.selected.length, 19);
  tap("selected");
  tap("remove", id);
  assert.equal(data.chosen.length, 18);
  tap("batch-set");
  assert.equal(data.editor.summary, "节日主题 17 款　鬼灭之刃 1 款");
  assert.equal(data.editor.canApply, false);
  tap("editor-state", 2);
  tap("apply");
  assert.equal(data.batch, false);
  assert.equal(server.title, "主题管理");
  assert.equal(data.afterCount, 16);
  assert.equal(data.rows[0].price, 0);
  tap("undo");
  tap("clear-all");
  assert.equal(data.afterCount, 33);
  assert.equal(data.rows[0].enabled, false);
  tap("batch");
  tap("item", id);
  tap("item", role);
  tap("batch-set");
  tap("preset", 100);
  tap("apply");
  tap("status", 3);
  assert.deepEqual(data.rows.map(row => row.price), [100, 100]);
  assert.ok(data.rows.every(row => !row.enabled));
});

test("排序不可跨组，复核中按组还原顺序并保留单项价格和开关", async t => {
  const { data, page, tap, server } = await mount(t);
  tap("toggle", id);
  tap("sort");
  tap("move-up", id);
  assert.equal(data.sortChanged, false);
  tap("move-top", "christmas");
  tap("sort-group", "鬼灭之刃");
  tap("move-up", role);
  assert.equal(data.sortRows[0].id, role);
  tap("move-down", role);
  tap("finish-sort");
  assert.equal(data.changeCount, 3);
  assert.equal(data.rows[0].id, "christmas");
  tap("review");
  tap("revert", "节日主题");
  assert.equal(data.rows[0].id, id);
  assert.equal(data.rows[0].enabled, false);
  assert.equal(data.changeCount, 2);
  tap("revert", id);
  assert.equal(data.tabs[3].count, 2);
  await tap("publish");
  assert.deepEqual(server.writes[0].items.slice(0, 18), config().items.slice(0, 18));
  assert.equal(server.writes[0].items[19].id, role);
  assert.equal(page.data.afterCount, 34);
});

test("商城预览只交接当前草稿并定位刚修改的主题，返回保留草稿，账号变化后重置", async t => {
  const { data, page, server, tap } = await mount(t);
  await tap("preview");
  assert.equal(server.navigation[0].searchParams.has("themePreview"), false);
  tap("toggle", role);
  await tap("preview");
  page.onHide();
  const location = server.navigation[1];
  assert.equal(location.pathname, "/packages/points/index");
  const draft = takeThemePreview(location.searchParams.get("themePreview"));
  assert.equal(draft.focusId, role);
  assert.equal(draft.items.find(row => row.id === role).enabled, true);
  assert.equal(takeThemePreview(location.searchParams.get("themePreview")), null);
  assert.equal(server.writes.length, 0);
  await page.onShow();
  assert.equal(data.afterCount, 35);
  assert.equal(data.changeCount, 1);
  server.token = "other-admin";
  await page.onShow();
  assert.equal(data.afterCount, 34);
  assert.equal(data.changeCount, 0);
  assert.equal(page.base.userId, "other-admin");
});

test("发布冲突及返回时发现新版本都保留草稿，确认刷新后才替换", async t => {
  const { page, data, server, tap } = await mount(t);
  tap("toggle", id);
  server.cfg.revision = 2;
  tap("review");
  await tap("publish");
  assert.equal(data.stale, true);
  assert.equal(data.changeCount, 1);
  assert.equal(data.revision, 1);
  tap("review");
  await tap("publish");
  assert.equal(server.writes.length, 1);
  server.confirm = true;
  await tap("reload");
  assert.equal(data.revision, 2);
  assert.equal(data.stale, false);
  assert.equal(data.changeCount, 0);
  tap("item", role);
  server.cfg.revision = 3;
  await page.onShow();
  assert.equal(data.editor.single.id, role);
  assert.equal(data.stale, true);
  assert.equal(data.revision, 2);
});

test("管理权限被撤销后清理草稿和记录，忽略离开页面后的写入响应", async t => {
  let finish;
  const { page, server, data, tap } = await mount(t, { put: resolve => { finish = resolve; } });
  tap("toggle", id);
  tap("review");
  const publishing = tap("publish");
  page.onHide();
  server.permissions = ["props.manage"];
  await page.onShow();
  finish({ statusCode: 200, data: { ...config(), revision: 2 } });
  await publishing;
  assert.equal(data.denied, true);
  assert.equal(data.rows.length, 0);
  assert.deepEqual(page.draft, {});
  assert.equal(page.audit, null);
  assert.equal(data.revision, 0);
  assert.equal(server.calls.at(-1).path, "/session");
});

test("遇到未知主题、缺项、重复、组间错序或不合法价格不允许发布", async t => {
  for (const invalid of [{ id: "future" }, { id: "role-tanjiro" }, { price: -1 }, { price: 100001 }, { enabled: 1 }]) {
    const cfg = config();
    Object.assign(cfg.items[0], invalid);
    assert.equal(snapshot(cfg), null);
  }
  const cfg = config();
  cfg.items.reverse();
  assert.equal(snapshot(cfg), null);
  cfg.items.pop();
  const { data, server, tap } = await mount(t, { cfg });
  assert.equal(data.ready, false);
  assert.match(data.error, /主题目录/);
  tap("review");
  await tap("publish");
  assert.equal(server.writes.length, 0);
});
