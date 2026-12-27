const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const { imageSize } = require("image-size");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const online = require("../utils/online-assets");
const { getThemePreview, resolveTheme, THEME_LABELS, THEMES } = require("../utils/theme");
const { lakesArt, names, rods, baitN } = require("../packages/fishing/catalog");
const { equipment, icons, frameData } = require("../packages/fishing/sprites");
const read = key => fs.readFileSync(source(key));
const code = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const entry = "fishing/entry.png";

test("钓鱼的声音、设置、抛竿和试听按钮不用字体符号，扬声器在断网时保留可读状态", () => {
  const view = code("packages/fishing/index.wxml");
  assert.doesNotMatch(view, /[♫♩⚙Ⅱ▶≈≋]/);
  assert.match(view, /data-go="radio"[^>]*aria-label=[^>]+>\s*<fb-asset[^>]*paws\/speaker.png[^>]*paws\/muted.png[^>]*>[^<]*静/);
  assert.match(view, /data-go="power"[^>]*aria-label=/);
  assert.match(view, /art:icons\.float/);
  const { sounds } = require("../packages/fishing/screens");
  assert.deepEqual(sounds.map(s => s.key), ["cast", "bite", "reel", "land"]);
  assert.ok(sounds.every(s => seed[s.art.key]));
  assert.deepEqual(sounds.map(s => s.art.alt), ["1", "2", "3", "4"]);
});

test("抛竿与播放键共用立体主按钮，咬钩提示、次按钮和渔具选中态仍可区分", () => {
  const css = code("packages/fishing/index.wxss") + code("packages/fishing/panels.wxss");
  const rules = css.split("}").map(rule => rule.split("{"));
  const primary = rules.find(([selector]) => selector.includes("button.action") && selector.includes(".power"));
  assert.ok(primary);
  assert.match(primary[1], /linear-gradient\(/);
  assert.match(primary[1], /box-shadow:[^;]*inset[^;]*inset/);
  assert.match(css, /\.cast\.bite\s*\{[^}]*linear-gradient\([^)]*#ff/i);
  assert.match(css, /button\.secondary[^{}]*\{[^}]*text-shadow:\s*none/);
  assert.match(css, /\.fishing \.selected\s*\{[^}]*inset 0 0 0 3rpx #2d5bff/i);
});

test("悠闲钓鱼首启清单与网站素材逐个匹配，六处钓场和水下场景是完整 JPEG", () => {
  const keys = fs.readdirSync(source("fishing")).filter(f => /\.(png|jpg)$/.test(f)).map(f => "fishing/" + f);
  assert.deepEqual(keys.sort(), Object.keys(seed).filter(k => /^fishing\/.*\.(png|jpg)$/.test(k)).sort());
  for (const key of keys) {
    const digest = createHash("sha1").update(read(key)).digest("hex");
    assert.equal(seed[key], digest, key);
    assert.equal(online.assetUrl(key), "https://xwhub.cn/miniprogram/" + key.replace(".", "." + digest + "."));
  }
  assert.equal(new Set(lakesArt).size, 6);
  for (const key of [...lakesArt, "fishing/clay5.jpg"]) {
    const bytes = read(key);
    const { width, height, type } = imageSize(bytes);
    assert.equal(type, "jpg");
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, key);
    assert.ok(width === height && width >= 720, key);
  }
});

test("72 种鱼获、16 件渔具与工具图标按实际切片读取，图案可见且保留透明区域", () => {
  const sheets = new Map();
  const frames = new Set();
  function check({ key, x, y, w, h, sheet, sheetH }) {
    if (!sheets.has(key)) sheets.set(key, PNG.sync.read(read(key)));
    const { width, height, data } = sheets.get(key);
    assert.deepEqual([width, height], [sheet, sheetH], key);
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height, key);
    let clear = 0, solid = 0;
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        const alpha = data[(row * width + col) * 4 + 3];
        if (alpha < 10) clear++;
        if (alpha > 170) solid++;
      }
    }
    const id = [key, x, y].join(",");
    assert.ok(solid > w * h * .18 && clear > w * h * .08, id);
    assert.ok(!frames.has(id), id);
    frames.add(id);
  }
  assert.equal(names.length, 72);
  names.forEach((name, i) => check(frameData(i)));
  assert.equal(equipment.length, rods.length + baitN.length);
  assert.equal(equipment.length, 16);
  for (const item of [...equipment, ...Object.values(icons)]) {
    const sheet = item.key.endsWith("clay17.png") ? 512 : 896;
    const [w, h, x, y] = item.fallback.match(/[\d.]+(?=%)/g).map(v => Math.round(v * sheet / 100));
    check({ key: item.key, x, y, w, h, sheet, sheetH: sheet });
  }
  check({ key: "fishing/clay4.png", x: 0, y: 0, w: 120, h: 120, sheet: 120, sheetH: 120 });
});

test("首页、发现、搜索、最近使用与入口管理共用居中的透明浮漂，所有主题下都可辨认", () => {
  const card = require("../utils/home-layout").CARDS.find(c => c.id === "fishing");
  assert.equal(card.icon, entry);
  assert.equal(card.mark, "钓");
  assert.match(code("templates/home-layout.wxml"), /src="{{card.icon}}" mode="aspectFit" fallback=""/);
  for (const view of ["templates/discover-entry", "pages/discover/panel"]) {
    assert.match(code(view + ".wxml"), /<fb-asset[^>]*src="fishing\/entry\.png"[^>]*fallback=""[^>]*mode="aspectFit"[^>]*>\s*<view class="fishing-mark">钓<\/view>/);
  }
  assert.match(code("packages/admin/features/catalog.js"), /fishing:.*icon: "fishing\/entry\.png"/);
  assert.match(code("packages/admin/features/entry-icon.wxml"), /src="{{item.icon}}" mode="aspectFit" fallback=""/);
  assert.match(code("templates/discover-entry.wxml"), /class="discover-card gomoku-entry fishing-entry"/);
  assert.match(code("templates/discover-entry.wxss"), /\.gomoku-entry \.discover-entry-art\s*\{[^}]*width:\s*104rpx;\s*height:\s*104rpx/);
  assert.match(code("pages/index/panel.wxss"), /\.home-half\.home-fishing \.home-art[^{]*\{\s*font-size:\s*100rpx/);
  assert.match(code("pages/discover/panel.wxss"), /\.recent-icon\s*\{\s*width:\s*56rpx;\s*height:\s*56rpx/);
  const { width, height, data } = PNG.sync.read(read(entry));
  assert.equal(width, height);
  const solid = [];
  let left = width, right = 0, top = height, bottom = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 160) continue;
    const x = i / 4 % width, y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
    solid.push(i);
  }
  for (const [a, b] of [[left, right], [top, bottom]]) {
    assert.ok(a > width * .02 && b < width * .98 && b - a > width * .8);
    assert.ok(Math.abs(a + b + 1 - width) < width * .06);
  }

  // 首页白底和半宽卡、发现与搜索渐变、最近使用、布局编辑及管理员置顶列表。
  const backgrounds = new Set(["#ffffff", "#f4f6fa", "#f9fbfd", "#eff4ff", "#f3f6fb"]);
  for (const file of ["pages/index/panel", "pages/discover/panel", "templates/discover-entry"]) {
    const css = code(file + ".wxss");
    for (const [, value] of css.matchAll(/(?:--tile-paper:|\.(?:fishing-entry|gomoku-entry|theme-winter \.discover-card|theme-role-sponge \.home-half)\s*\{[^}]*?background:)([^;}]+)/g)) {
      for (const color of value.match(/#[a-f\d]{6}/gi) || []) backgrounds.add(color);
    }
  }
  const lulu = code("templates/lulu-colors.wxss");
  for (const id of Object.keys(THEME_LABELS)) {
    const theme = getThemePreview(id);
    assert.equal(theme.effectiveTheme, id);
    if (THEMES.includes(id)) assert.equal(resolveTheme("auto", { defaultTheme: id }).effectiveTheme, id);
    const style = theme.luluTheme ? lulu.split(".theme-" + id + " {")[1].split("}")[0]
      : theme.roleTheme?.style || theme.festivalStyle;
    const vars = Object.fromEntries([...style.matchAll(/(--[\w-]+):\s*([^;]+)/g)].map(([, k, v]) => [k, v]));
    if (theme.luluTheme) backgrounds.add(vars["--fb-surface"]).add(vars["--ll-tint"]).add(vars["--fb-primary-soft"]);
    if (theme.roleTheme) backgrounds.add(vars["--role-card"]).add(vars["--role-tint"]);
    if (theme.festivalId) backgrounds.add(vars["--fest-mist"]).add(vars["--fest-tint"]);
  }
  for (const color of backgrounds) {
    const [r, g, b] = color.startsWith("#") ? color.slice(1).match(/../g).map(n => parseInt(n, 16)) : color.match(/\d+/g).map(Number);
    let visible = 0;
    for (const i of solid) {
      const difference = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
      if (difference * data[i + 3] / 255 > 115) visible++;
    }
    assert.ok(visible > width * height * .2, color);
  }
});

test("冷启动无网保留钓字，联网后等待图片真正加载，离屏重挂复用本地缓存", async t => {
  const file = require.resolve("../components/fb-asset/index");
  let definition, refresh, local = "";
  global.Component = value => { definition = value; };
  delete require.cache[file];
  t.after(() => { delete global.Component; delete require.cache[file]; });
  t.mock.method(online, "cachedAsset", () => local);
  t.mock.method(online, "loadAsset", async () => local);
  t.mock.method(online, "subscribeAssets", fn => {
    refresh = fn;
    return () => { refresh = null; };
  });
  require(file);
  const attach = () => {
    const view = {
      ...definition.methods,
      data: { ...definition.data, src: entry, fallback: "" },
      setData(patch) { Object.assign(this.data, patch); },
    };
    definition.lifetimes.attached.call(view);
    return view;
  };
  const view = attach();
  assert.equal(view.data.ready, false);
  await new Promise(resolve => setImmediate(resolve));
  const url = online.assetUrl(entry);
  assert.equal(view.data.path, url);
  view.onError();
  assert.equal(view.data.path, "");
  local = "wxfile://usr/fishing-entry.png";
  await refresh();
  assert.equal(view.data.path, local);
  view.onLoad({ currentTarget: { dataset: { path: url } } });
  assert.equal(view.data.ready, false);
  view.onLoad({ currentTarget: { dataset: { path: local } } });
  assert.equal(view.data.ready, true);
  definition.lifetimes.detached.call(view);
  assert.equal(refresh, null);
  const next = attach();
  assert.equal(next.data.path, local);
  definition.lifetimes.detached.call(next);
});
