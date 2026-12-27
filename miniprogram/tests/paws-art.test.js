const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const { imageSize } = require("image-size");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const online = require("../utils/online-assets");
const tools = require("../utils/discover-entries");
const { icons, frames } = require("../packages/paws/sprites");
const { entryView } = require("../packages/admin/features/catalog");
const { getThemePreview, resolveTheme, THEME_LABELS, THEMES } = require("../utils/theme");

const entry = "paws/entry.png";
const title = "喵喵下楼";
const code = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const read = key => fs.readFileSync(source(key));

test("喵喵下楼服务端和客户端共用页面名、发现分组与小程序分包路径", () => {
  const page = require("../utils/template-catalog").find(item => item.key === "game.paws");
  assert.deepEqual(page, require("../../backend/internal/miniadmin/template-pages.json").find(item => item.key === "game.paws"));
  assert.equal(page.title, title);
  assert.equal(page.feature, "paws");
  assert.equal(page.group, "趣味娱乐");
  assert.equal(page.route, "packages/paws/index");
  assert.deepEqual(page.positions.slice().sort(), ["discover", "home", "recent"]);
  assert.equal(require("../utils/template-titles")[page.key], title);
  assert.equal(require("../utils/template-defaults")[page.key].blocks.find(b => b.type === "intro").title, title);
  assert.ok(require("../app.json").subPackages.some(p => p.root === "packages/paws" && p.pages.includes("index")));
  assert.equal(tools.discoverPath("paws"), "/" + page.route);
  assert.equal(tools.discoverPath("paws", false, "recent"), "/" + page.route + "?from=recent");
  const tool = tools.TOOL_CATALOG.find(item => item.id === "paws");
  assert.equal(tool.title, title);
  assert.equal(tool.shortLabel, title);
  assert.equal(tool.category, "fun");
});

test("首页四个位置、发现、搜索、最近使用与入口管理使用同一个居中图标及喵字占位", () => {
  const status = { fishing: "visible", paws: "visible", gomoku: "visible", xiangqi: "visible" };
  for (let slot = 0; slot < 4; slot++) {
    const ids = ["fishing", "gomoku", "xiangqi"];
    ids.splice(slot, 0, "paws");
    const card = tools.resolveHomePinnedCards(ids, status, status)[slot];
    assert.equal(card.title, title);
    assert.equal(card.icon, entry);
    assert.equal(card.mark, "喵");
    assert.equal(card.wide, slot === 0 || slot === 3);
    assert.equal(tools.makeEditor(ids).items[slot].icon, entry);
  }
  const admin = entryView({ id: "paws", name: title });
  assert.equal(admin.icon, entry);
  assert.equal(admin.label[0], "喵");
  assert.match(code("packages/admin/features/entry-icon.wxml"), /src="{{item.icon}}" mode="aspectFit" fallback=""/);
  assert.match(code("templates/home-layout.wxml"), /src="{{card.icon}}" mode="aspectFit" fallback=""[\s\S]*?{{card.mark}}/);
  for (const file of ["templates/discover-entry", "pages/discover/panel"]) {
    assert.match(code(file + ".wxml"), /<fb-asset[^>]*src="paws\/entry\.png"[^>]*fallback=""[^>]*mode="aspectFit"[^>]*>\s*<view class="paws-mark">喵<\/view>/);
  }
  assert.match(code("templates/discover-entry.wxml"), /class="discover-card gomoku-entry paws-entry" bindtap="openPaws"[^>]+>[\s\S]*?<text class="discover-title">喵喵下楼<\/text>/);
  for (const file of ["packages/discover/index/index", "pages/discover/panel"]) {
    assert.match(code(file + ".wxml"), /is="discover-paws"/);
    assert.match(code(file + ".js"), /openPaws\(\)\s*\{\s*this\.openTool\("paws"\)/);
  }
  assert.match(code("templates/discover-entry.wxss"), /\.gomoku-entry \.discover-entry-art\s*\{[^}]*width:\s*104rpx;\s*height:\s*104rpx/);
  assert.match(code("pages/index/panel.wxss"), /\.home-half\.home-paws \.home-art[^{]*\{\s*font-size:\s*100rpx/);
  assert.match(code("pages/discover/panel.wxss"), /\.recent-icon\s*\{\s*width:\s*56rpx;\s*height:\s*56rpx/);
});

test("断网时声音开关区分开关状态，关闭键不依赖字体符号", () => {
  for (const file of ["index", "sound"]) {
    const view = code("packages/paws/" + file + ".wxml");
    assert.doesNotMatch(view, /[♫♪]|>×<\/button>/);
    assert.match(view, /profile\.mix\.on\s*\?\s*'音'\s*:\s*'静'/);
  }
});

const images = [...new Set([...Object.values(icons), ...Object.values(frames).map(([key]) => key)])].sort();

test("图片未就绪时弹层占位居中，玩法卡片只展示一次名称，结算时不遮挡爱心", () => {
  const css = code("packages/paws/sheets.wxss");
  for (const cls of ["badge", "mini", "medal", "model", "board"]) {
    const rule = css.split("}").find(value => value.includes(".paper ." + cls));
    assert.match(rule, /display:\s*flex/);
    assert.match(rule, /align-items:\s*center/);
    assert.match(rule, /justify-content:\s*center/);
  }
  const collection = code("packages/paws/collection.wxml");
  const card = collection.match(/class="tile mechanism"[\s\S]+?class="sub"/)[0];
  assert.equal(card.match(/{{item\.name}}/g).length, 1);
  assert.match(code("packages/paws/index.wxml"), /artError && !pawsActive && !endScreen/);
});

test("首启清单覆盖全部视觉素材，入口和子页面图片均有独立的在线地址", () => {
  assert.equal(icons.entry, entry);
  assert.deepEqual(images, Object.keys(seed).filter(k => /^paws\/.+\.(png|jpg)$/.test(k)).sort());
  const files = fs.readdirSync(source("paws")).filter(f => /\.(png|jpg)$/.test(f));
  assert.deepEqual(images, files.map(f => "paws/" + f).sort());
  for (const key of images) {
    const digest = createHash("sha1").update(read(key)).digest("hex");
    assert.equal(seed[key], digest, key);
    assert.equal(online.assetUrl(key), "https://xwhub.cn/miniprogram/" + key.replace(".", "." + digest + "."));
  }
  assert.equal(new Set(images.map(key => seed[key])).size, images.length);
});

test("十张天空和云端首页的 JPEG 尺寸与实际画布一致，文件完整", () => {
  for (const name of ["home", ...Array.from({ length: 10 }, (_, i) => "sky" + i)]) {
    const [key, x, y, width, height] = frames[name];
    const bytes = read(key);
    assert.deepEqual([x, y, width, height], name === "home" ? [0, 0, 867, 1152] : [0, 0, 660, 990]);
    assert.deepEqual(imageSize(bytes), { type: "jpg", width, height });
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, key);
  }
});

test("十个场景与猫咪装扮、道具图标均可解码且非空", () => {
  const sizes = {
    entry: [256, 256], title: [867, 440], fly: [380, 356], smile: [320, 300],
    mini1: [380, 356], mini2: [380, 356], mini3: [380, 356],
    coin: [120, 120], hp: [68, 69], star: [82, 84], globe: [188, 188],
    bars: [112, 100], book: [112, 100], cup: [120, 100], cloud: [229, 132],
  };
  for (const name of ["chest", "closet", "speaker", "muted", "loot-magnet", "loot-shield", "loot-star", "loot-clock", "loot-wing"]) {
    sizes[name] = [160, 160];
  }
  for (const name of ["belt", "crumble", "grass", "spike", "spring"]) sizes[name] = [192, 100];
  for (let i = 0; i < 10; i++) sizes["card" + i] = [392, 224];
  for (const [name, size] of Object.entries(sizes)) {
    const key = icons[name];
    assert.ok(key, name);
    const { width, height, data } = PNG.sync.read(read(key));
    assert.deepEqual([width, height], size, key);
    let clear = 0, solid = 0;
    const palette = new Set();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 10) clear++;
      if (data[i + 3] < 160) continue;
      solid++;
      if (palette.size < 64) palette.add(data.readUInt32BE(i) >>> 8);
    }
    assert.ok(solid > width * height * .2 && palette.size >= 64, key);
    if (name.startsWith("card")) assert.ok(solid >= width * height * .99, key);
    else assert.ok(clear > width * height * .12, key);
  }
});

test("按游戏真实坐标解码 166 个 PNG 切片，覆盖四套装扮的动作、道具和十种平台", () => {
  const sheets = new Map(), used = new Set();
  for (const [id, [key, x, y, w, h]] of Object.entries(frames)) {
    if (!key.endsWith(".png")) continue;
    if (!sheets.has(key)) sheets.set(key, PNG.sync.read(read(key)));
    const { width, height, data } = sheets.get(key);
    assert.ok(width <= 2048 && height <= 2048, key);
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height, id);
    let clear = 0, solid = 0;
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        const alpha = data[(row * width + col) * 4 + 3];
        if (alpha < 10) clear++;
        if (alpha >= 160) solid++;
      }
    }
    // 飞行轨迹是一条带光晕的细弧线，仅少量像素不透明。
    assert.ok(solid > w * h * (id === "trail" ? .01 : .2) && clear > w * h * .08, id);
    const address = [key, x, y].join(",");
    assert.ok(!used.has(address), id);
    used.add(address);
  }
  assert.equal(used.size, 166);
});

test("全部主题及跟随系统的入口卡片底色上，飞行员猫咪留白居中、轮廓可辨", () => {
  const { width, height, data } = PNG.sync.read(read(entry));
  const pixels = [];
  let left = width, right = 0, top = height, bottom = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 160) continue;
    const x = i / 4 % width, y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    pixels.push(i);
  }
  for (const [a, b] of [[left, right], [top, bottom]]) {
    assert.ok(a > width * .02 && b < width * .98 && b - a > width * .8);
    assert.ok(Math.abs(a + b + 1 - width) < width * .06);
  }
  const backgrounds = new Set(["#ffffff", "#f4f6fa", "#f9fbfd", "#eff4ff", "#f3f6fb"]);
  for (const file of ["pages/index/panel", "pages/discover/panel", "templates/discover-entry"]) {
    const css = code(file + ".wxss");
    for (const [, value] of css.matchAll(/(?:--tile-paper:|\.(?:paws-entry|gomoku-entry|theme-winter \.discover-card|theme-role-sponge \.home-half)\s*\{[^}]*?background:)([^;}]+)/g)) {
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
    for (const i of pixels) {
      const difference = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
      if (difference * data[i + 3] / 255 > 115) visible++;
    }
    assert.ok(visible > width * height * .2, color);
  }
});

test("首次断网保留喵字，恢复后只认新路径加载事件，离屏重挂立即复用缓存", async t => {
  const file = require.resolve("../components/fb-asset/index");
  let definition, refresh, local = "";
  global.Component = value => { definition = value; };
  delete require.cache[file];
  t.after(() => { delete global.Component; delete require.cache[file]; });
  t.mock.method(online, "cachedAsset", key => key === entry ? local : "");
  t.mock.method(online, "loadAsset", async key => key === entry ? local : "");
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
  const event = path => ({ currentTarget: { dataset: { path } } });
  const view = attach();
  assert.equal(view.data.ready, false);
  await new Promise(resolve => setImmediate(resolve));
  const url = online.assetUrl(entry);
  assert.equal(view.data.path, url);
  view.onError(event(url));
  assert.equal(view.data.path, "");
  assert.equal(view.data.ready, false);
  local = "wxfile://usr/paws-entry.png";
  await refresh();
  assert.equal(view.data.path, local);
  view.onLoad(event(url));
  assert.equal(view.data.ready, false);
  view.onLoad(event(local));
  assert.equal(view.data.ready, true);
  view.onError(event(url));
  assert.equal(view.data.ready, true);
  definition.lifetimes.detached.call(view);
  assert.equal(refresh, null);
  const next = attach();
  assert.equal(next.data.path, local);
  assert.equal(next.data.ready, false);
  next.onLoad(event(local));
  assert.equal(next.data.ready, true);
  definition.lifetimes.detached.call(next);
});
