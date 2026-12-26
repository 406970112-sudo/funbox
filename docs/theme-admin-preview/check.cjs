// node --test docs/theme-admin-preview/check.cjs
const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { PNG } = require("pngjs");
const { themeCard } = require("../../miniprogram/utils/theme-card");
const { THEMES } = require("../../miniprogram/utils/theme");
const { ROLE_THEMES } = require("../../miniprogram/utils/role-themes");
const { assetUrl } = require("../../miniprogram/utils/online-assets");
const source = require("../../frontend/scripts/mini-asset-source.cjs");

const window = {};
const keys = new Set();
function media(key, cls, fallback) {
  keys.add(key);
  return `<span class="${cls}">${fallback}</span>`;
}
for (const file of ["catalog.js", "workbench.js"]) {
  vm.runInNewContext(readFileSync(path.join(__dirname, file), "utf8"), {window, media});
}

test("商城目录与小程序节日、角色、积分价格和首启资源清单同步", () => {
  const ids = [...THEMES.filter(id => !["default", "winter"].includes(id)), ...ROLE_THEMES.map(role => role.id)];
  assert.deepEqual(Array.from(window.themeCatalog, item => item.id), ids);
  for (const item of window.themeCatalog) {
    const card = themeCard(item.id);
    for (const field of ["title", "caption", "price"]) assert.equal(item[field], card[field]);
    assert.ok(window.mediaUrls["theme-covers/" + item.id + ".jpg"]);
    if (card.isRole) assert.ok(window.mediaUrls["role-covers/" + item.id + ".jpg"]);
  }
  for (const [key,url] of Object.entries(window.mediaUrls)) {
    assert.equal(url, assetUrl(key));
    assert.ok(url.startsWith("https://xwhub.cn/miniprogram/"));
  }
});

test("运营入口与默认外观分开，图标缺失时保留标题、按钮和发布数量", () => {
  const root = {};
  window.renderBench(root, 30, 35);
  assert.match(root.innerHTML, /互动道具[\s\S]*data-action="open-admin"[\s\S]*workbench-bags[\s\S]*主题管理[\s\S]*30\/35 已上架[\s\S]*界面配置[\s\S]*主题外观/);
  window.renderBench(root, 29, 35);
  assert.match(root.innerHTML, /29\/35 已上架/);
  for (const key of keys) assert.ok(window.mediaUrls[key]);
});

test("主题管理图案在工作台白色卡片上可辨", () => {
  const css = readFileSync(path.join(__dirname, "workbench.css"), "utf8");
  assert.match(css, /\.workbench-rows\s*\{[^}]+background:\s*white/);
  const {data, width, height} = PNG.sync.read(readFileSync(source("points/bags.png")));
  let visible = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i+3] >= 128 && Math.min(data[i], data[i+1], data[i+2]) < 191) visible++;
  }
  assert.ok(visible > width * height * 0.1);
});
