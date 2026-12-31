const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const theme = require("../utils/theme");
const { DEFAULT_HOME_PINNED, resolveHomePinnedCards, searchTools } = require("../utils/discover-entries");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const style = read("templates/joker.wxss");
const themes = Object.keys(theme.THEME_LABELS);
const wcc = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

test("小丑牌的离线占位不依赖图片，牌面倾斜后仍在正方形图标内左右对称", () => {
  assert.doesNotMatch(read("templates/joker.wxml") + style, /<image|<fb-asset|url\(|data:image/);
  // 首页、发现均为自定义组件，不能用 view、text 等标签选择器定位图标部件。
  assert.doesNotMatch(style, /\.jk-[\w-]+\s+(?:view|text)\b/);
  assert.match(style, /\.jk-emblem[^}]*width:1em;height:1em;[^}]*pointer-events:none/);
  const rule = name => Object.fromEntries([...style.split(name + " {")[1].split("}")[0]
    .matchAll(/(left|top|right|width|height|rotate)[:(](-?[.\d]+)(%|deg)/g)]
    .map(([, key, value, unit]) => [key, unit === "%" ? value / 100 : +value]));
  const { top, width, height } = rule(".jk-wing");
  const a = rule(".jk-wing-a"), b = rule(".jk-wing-b");
  assert.equal(a.left, b.right);
  assert.equal(a.rotate, -b.rotate);
  const angle = Math.abs(a.rotate) * Math.PI / 180;
  const x = a.left + width / 2, y = top + height / 2;
  assert.ok(Math.min(x, 1 - x) > (width * Math.cos(angle) + height * Math.sin(angle)) / 2);
  assert.ok(Math.min(y, 1 - y) > (width * Math.sin(angle) + height * Math.cos(angle)) / 2);
  assert.match(read("templates/discover-entry.wxss"), /@import "[^"]+joker\.wxss"/);
  assert.match(read("packages/admin/features/index.wxss"), /@import "[^"]+joker\.wxss"/);
  assert.match(read("pages/discover/panel.wxss"), /\.recent-icon \.jk-emblem[^}]*font-size: 56rpx/);
  assert.match(read("pages/index/panel.wxss"), /\.home-half\.home-joker \.home-art[^}]*font-size: 72rpx/);
});

function luminance(color) {
  const rgb = color.startsWith("#") ? color.slice(1).match(/../g).map(pair => parseInt(pair, 16)) : color.match(/\d+/g).map(Number);
  return rgb.map(v => v / 255).reduce((sum, v, i) =>
    sum + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), 0);
}

test("小丑牌离线占位在各主题的首页、发现奇偶卡位和最近使用的底色上保留可辨的帽子或牌面", t => {
  const colors = new Set(["#ffffff"]);
  const cards = read("templates/discover-entry.wxss") + read("pages/discover/panel.wxss") + read("pages/index/panel.wxss");
  for (const [rule] of cards.matchAll(/(?:\.battle-entry\s*\{|--tile-battle:|\.theme-winter \.discover-card\s*\{)[^}]*?linear-gradient[^;}]+/g)) {
    for (const stop of rule.match(/#[a-f\d]{6}/ig) || []) colors.add(stop);
  }
  const lulu = read("templates/lulu-colors.wxss");
  for (const id of themes) {
    const { roleTheme, luluTheme, festivalStyle } = theme.getThemePreview(id);
    const css = luluTheme ? lulu.split(".theme-" + id + " {")[1].split("}")[0] : roleTheme?.style || festivalStyle;
    if (!css) continue;
    const stops = [...css.matchAll(/--(?:role-(?:card|tint|shade)|fest-(?:mist|rose|tint)|fb-(?:surface|primary-soft)|ll-tint):\s*(#[a-f\d]{6}|rgb\([^)]+\))/gi)];
    assert.ok(stops.length >= 3, id);
    for (const [, stop] of stops) colors.add(stop);
  }
  const palette = style.match(/\.jk-art \{--a:(#[a-f\d]+);--b:(#[a-f\d]+)/i).slice(1);
  assert.match(style, /\.jk-wing \{[^}]*#fff6ea/);
  const ink = [...palette, "#fff6ea"].map(luminance);
  for (const bg of colors) {
    const base = luminance(bg);
    assert.ok(ink.some(y => (Math.max(y, base) + .05) / (Math.min(y, base) + .05) >= 3), bg);
  }
  t.diagnostic(themes.length + " 种主题，" + colors.size + " 种底色");
});

test("切换全部主题后首页四个卡位、发现、搜索、最近使用及管理预览均渲染小丑牌图标", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, async t => {
  const storage = { accessToken: "theme-test" };
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    request({ success }) {
      success({ statusCode: 200, data: { defaultTheme: "default", revision: 1,
        themeUserId: "theme-test", ownedThemeIds: themes } });
    },
  };
  t.after(() => { theme.resetThemeMemoryForTest(); delete global.wx; });
  await theme.refreshServerTheme();
  const pages = ["./pages/index/panel.wxml", "./pages/discover/panel.wxml",
    "./packages/discover/index/index.wxml", "./packages/admin/features/index.wxml"];
  const files = ["./templates", "./packages/admin", "./packages/admin/features"].flatMap(dir =>
    fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".wxml")).map(f => dir + "/" + f));
  const compiled = require("node:child_process").execFileSync(wcc, [...new Set([...pages, ...files])],
    { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const runtime = { window: {}, console };
  require("node:vm").runInNewContext(compiled, runtime);
  const [home, discover, directory, admin] = pages.map(file => runtime.$gwx(file));
  const flatten = node => node?.tag ? [node, ...node.children.flatMap(flatten)] : [];
  const check = (tree, action) => {
    const button = flatten(tree).find(n => n.attr?.bindtap === action &&
      (action === "openJoker" || n.attr["data-id"] === "joker"));
    assert.ok(button, action);
    const images = flatten(button).filter(n => n.tag === "wx-fb-asset" && n.attr.src === "three-card/joker-entry.png");
    assert.equal(images.length, 1, action);
    assert.equal(images[0].attr.mode, "aspectFit");
    assert.equal(images[0].attr.fallback, "");
    const nodes = flatten(images[0]);
    for (const part of ["jk-emblem", "jk-face", "jk-wing-a", "jk-wing-b"]) {
      assert.equal(nodes.filter(n => n.attr?.class?.includes(part)).length, 1, action + " " + part);
    }
  };
  const featureEntries = Object.fromEntries([...DEFAULT_HOME_PINNED, "joker"].map(id => [id, "visible"]));
  const items = searchTools("小丑牌", featureEntries);
  assert.deepEqual(items.map(i => i.id), ["joker"]);
  const data = { entryState: "ready", featureEntries };
  const stop = theme.bindPageTheme({ data, setData: patch => Object.assign(data, patch) }, { refresh: false, syncNav: false });
  t.after(stop);
  for (const id of themes) {
    assert.equal(theme.setUserThemeChoice(id), id);
    assert.equal(data.themeClass, id === "default" ? "" : "theme-" + id);
    for (const slot of [0, 1, 2, 3]) {
      const ids = [...DEFAULT_HOME_PINNED];
      ids[slot] = "joker";
      const homePinnedCards = resolveHomePinnedCards(ids, featureEntries, {});
      check(home({ ...data, homePinnedCards }), "openHomeCard");
    }
    const category = discover({ ...data, activeCategory: "board", toolGroups: { board: { items } }, recentTools: items });
    check(category, "openJoker");
    check(category, "openRecentTool");
    check(discover({ ...data, searchQuery: "小丑牌", searchResults: items }), "openJoker");
  }
  check(directory({ entryState: "ready", featureEntries, tplReady: true, tpl: { layout: [{ type: "tools" }] } }), "openJoker");
  const entry = require("../packages/admin/features/catalog").entryView({
    id: "joker", name: "小丑牌", enabled: true, placements: ["discover"], visiblePlacements: ["discover"],
  });
  check(admin({ tplReady: true, ready: true, tpl: { layout: [{ type: "results" }] }, items: [entry] }), "openSettings");
});
