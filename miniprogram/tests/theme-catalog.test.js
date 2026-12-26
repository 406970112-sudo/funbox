const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizedThemeItems, previewThemeStore, takeThemePreview } = require("../utils/theme-catalog");

test("新旧目录兼容，缺失、未知或异常条目不会自动变成可购买主题", () => {
  const original = normalizedThemeItems();
  assert.equal(original.length, 35);
  assert.ok(original.every(row => row.enabled && row.price === (row.id.startsWith("role-") ? 50 : 10)));
  const items = normalizedThemeItems({ revision: 3, items: [
    { id: "unknown", price: 0, enabled: true },
    { id: "qixi", price: 21, enabled: true },
    { id: "qixi", price: 80, enabled: true },
    { id: "new-year", price: -1, enabled: true },
    { id: "valentine", enabled: true },
    { id: "christmas", price: 0, enabled: true },
  ] });
  assert.equal(items.length, 35);
  assert.deepEqual(items.filter(i => i.enabled).map(i => [i.id, i.price]), [["qixi", 21], ["christmas", 0]]);
  assert.equal(items.some(i => i.id === "unknown"), false);
});

test("预览只向同一登录的一次导航传递草稿，失败、超时和换号后不可使用", t => {
  let token = "admin-token", nav;
  global.wx = {
    getStorageSync: key => key === "accessToken" ? token : "",
    navigateTo: options => { nav = options; },
  };
  t.after(() => { delete global.wx; });
  const items = normalizedThemeItems();
  function draft() {
    previewThemeStore(items, "role-doma");
    assert.doesNotMatch(nav.url, /price|admin-token/);
    const params = new URL(nav.url, "https://localhost").searchParams;
    assert.equal(params.get("category"), "roles");
    assert.equal(params.get("focusId"), "role-doma");
    return params.get("themePreview");
  }
  let key = draft();
  items[0].price = 999;
  assert.equal(takeThemePreview("other"), null);
  assert.equal(takeThemePreview(key).items[0].price, 10);
  assert.equal(takeThemePreview(key), null);
  key = draft();
  nav.fail();
  assert.equal(takeThemePreview(key), null);
  key = draft();
  token = "another";
  assert.equal(takeThemePreview(key), null);
  key = draft();
  const later = Date.now() + 61000;
  t.mock.method(Date, "now", () => later);
  assert.equal(takeThemePreview(key), null);
  previewThemeStore(null, "qixi");
  assert.equal(nav.url, "/packages/points/index?view=store&category=festival&focusId=qixi");
});
