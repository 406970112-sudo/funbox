const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const theme = require("../utils/theme");
const tools = require("../utils/discover-entries");
const admin = require("../packages/admin/features/catalog");

const entry = "panda/entry.png";
const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");

test("熊猫弹窗的继续游戏沿用开局按键的高光和下缘，退出维持警示配色", () => {
  const css = read("packages/panda/index.wxss");
  assert.match(css, /\.panda \.primary\s*\{[^}]*box-shadow:inset/);
  assert.match(css, /\.actions button\.danger\s*\{[^}]*color:#c74d38/);
});

test("熊猫咚咚共用在线入口图，首页四个位置、搜索、最近和入口管理均保留熊字占位", () => {
  const page = require("../utils/template-catalog").find(p => p.key === "game.panda");
  assert.equal(page.title, "熊猫咚咚");
  assert.equal(require("../utils/template-titles")[page.key], page.title);
  const feature = admin.entryView({ id: page.feature, name: page.title, enabled: true,
    placements: page.positions, visiblePlacements: page.positions });
  assert.equal(feature.icon, entry);
  assert.equal(feature.label[0], "熊");
  for (const search of ["xmdd", "熊猫", "瓢虫", "panda"]) {
    const view = admin.filteredView({ features: [feature], search, group: "" }, admin.emptyFilter);
    assert.deepEqual(view.items.map(item => item.id), ["panda"]);
  }
  for (let slot = 0; slot < 4; slot++) {
    const ids = ["fishing", "paws", "gomoku"];
    ids.splice(slot, 0, "panda");
    const status = Object.fromEntries(ids.map(id => [id, "visible"]));
    const card = tools.resolveHomePinnedCards(tools.serverIds({ ids }), status)[slot];
    assert.equal(card.icon, entry);
    assert.equal(card.mark, "熊");
    assert.equal(card.wide, slot === 0 || slot === 3);
    assert.equal(tools.makeEditor(ids).items[slot].icon, entry);
  }
  assert.match(read("templates/home-layout.wxml"), /src="{{card.icon}}" mode="aspectFit" fallback=""[\s\S]*?{{card.mark}}/);
  assert.match(read("packages/admin/features/entry-icon.wxml"), /src="{{item.icon}}" mode="aspectFit" fallback=""[\s\S]*?item.label\[0\]/);
  for (const path of ["pages/discover/panel", "packages/discover/index/index"]) {
    assert.match(read(path + ".wxml"), /is="discover-panda"[^>]*status: featureEntries.panda/);
  }
  assert.match(read("templates/discover-entry.wxml"), /class="discover-card gomoku-entry panda-entry" bindtap="openPanda"/);
  for (const path of ["templates/discover-entry", "pages/discover/panel"]) {
    assert.match(read(path + ".wxml"), /<fb-asset[^>]*src="panda\/entry\.png"[^>]*fallback=""[^>]*mode="aspectFit"[^>]*>\s*<view class="panda-mark">熊<\/view>/);
  }
  assert.match(read("pages/index/panel.wxss"), /\.home-half\.home-panda \.home-art[^{]*\{\s*font-size:\s*100rpx/);
});

for (const [game, title, entry = game + "/entry.png"] of [
  ["panda", "熊猫咚咚"], ["hotstreet", "热斗街区"], ["zombie", "僵尸大作战"], ["joker", "小丑牌", "three-card/joker-entry.png"],
]) test(title + "在切换主题、跟随系统和重新显示时保持入口图居中且可辨", async t => {
  const storage = new Map([[require("../config").ACCESS_TOKEN_STORAGE_KEY, "member"]]);
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    request: ({ success }) => success({ statusCode: 200, data: { defaultTheme: "default", festivalAdminId: "member" } }),
  };
  t.after(() => { theme.resetThemeMemoryForTest(); delete global.wx; });
  await theme.refreshServerTheme();
  const panel = {
    data: { card: tools.resolveHomePinnedCards([game], { [game]: "visible" })[0] },
    setData(patch) { Object.assign(this.data, patch); },
  };
  const binding = theme.bindPageTheme(panel, { persistent: true, refresh: false, syncNav: false });
  t.after(() => binding.stop());
  const colors = new Set(["#ffffff", "#f4f6fa", "#f9fbfd", "#eff4ff", "#f3f6fb"]);
  for (const file of ["pages/index/panel", "pages/discover/panel", "templates/discover-entry"]) {
    const css = read(file + ".wxss");
    for (const [, value] of css.matchAll(/(?:--tile-(?:paper|battle):|\.(?:panda-entry|hotstreet-entry|zombie-entry|battle-entry|gomoku-entry|theme-winter \.discover-card|theme-role-sponge \.home-half)\s*\{[^}]*?background:)([^;}]+)/g)) {
      for (const color of value.match(/#[a-f\d]{6}/gi) || []) colors.add(color);
    }
  }
  const lulu = read("templates/lulu-colors.wxss");
  for (const [id, label] of Object.entries(theme.THEME_LABELS)) {
    assert.equal(theme.setUserThemeChoice(id), id);
    assert.equal(panel.data.themeLabel, label);
    assert.equal(panel.data.card.icon, entry);
    const { roleTheme, festivalStyle, luluTheme } = panel.data;
    const style = luluTheme ? lulu.split(".theme-" + id + " {")[1].split("}")[0] : roleTheme?.style || festivalStyle;
    for (const [, value] of style.matchAll(/--(?:role-card|role-tint|role-shade|fest-mist|fest-tint|fest-rose|fb-surface|ll-tint|fb-primary-soft):\s*([^;]+)/g)) colors.add(value);
  }
  theme.setUserThemeChoice("auto");
  for (const defaultTheme of theme.THEMES) {
    binding.hide();
    theme.setServerThemeCache({ defaultTheme });
    binding.show();
    assert.equal(panel.data.themeLabel, theme.THEME_LABELS[defaultTheme]);
    assert.equal(panel.data.card.icon, entry);
  }

  const bytes = fs.readFileSync(source(entry));
  assert.equal(require("../config/asset-seed")[entry], createHash("sha1").update(bytes).digest("hex"));
  const { width, height, data } = PNG.sync.read(bytes);
  assert.equal(width, height);
  const solid = [];
  let left = width, right = 0, top = height, bottom = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 160) continue;
    const x = i / 4 % width, y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    solid.push(i);
  }
  for (const [a, b] of [[left, right], [top, bottom]]) {
    assert.ok(a > width * .02 && b < width * .98 && b - a > width * .76, [a, b]);
    assert.ok(Math.abs(a + b + 1 - width) < width * .08, [a, b]);
  }
  let minimum = 1;
  for (const color of colors) {
    const [r, g, b] = color.startsWith("#") ? color.slice(1).match(/../g).map(v => parseInt(v, 16)) : color.match(/\d+/g).map(Number);
    let visible = 0;
    for (const i of solid) {
      const difference = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
      if (difference * data[i + 3] / 255 > 115) visible++;
    }
    const fraction = visible / (width * height);
    minimum = Math.min(minimum, fraction);
    assert.ok(fraction > .2, color);
  }
  t.diagnostic(`${title} · ${Object.keys(theme.THEME_LABELS).length} 个主题 · ${colors.size} 种底色采样 · 最低可辨像素占比 ${(minimum * 100).toFixed(1)}%`);
});
