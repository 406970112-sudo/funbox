const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const assets = require("../utils/online-assets");
const theme = require("../utils/theme");
const { ROLE_THEMES } = require("../utils/role-themes");
const { FESTIVALS } = require("../utils/festivals");
const { TOOL_CATALOG, DEFAULT_HOME_PINNED, CARDS, getRecentTools } = require("../utils/discover-entries");
const features = require("../utils/feature-entries");

const cases = [
  ["listening", "听书", "有声小说"],
  ["cinema", "影视", "电影"],
  ["shorts", "短剧", "竖屏"],
];
const icon = id => "illustrations/" + id + "-entry.png";
const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const tap = dataset => ({ currentTarget: { dataset } });
const ids = rows => rows.map(row => row.id);

test("书架、影视收藏、剧场和空态复用在线立体图，加载失败时保留图形和按钮文案", () => {
  for (const [id, action, caption] of [
    ["listening", "openShelf", "我的书架"],
    ["cinema", "openFavorites", "{{region.title}}"],
    ["shorts", "openSheet", "{{tpl.sections.library.title}}"],
  ]) {
    const view = read("packages/" + id + "/index.wxml");
    const button = view.split('bindtap="' + action + '"')[1].split("</button>")[0];
    assert.ok(button.includes('src="' + icon(id) + '" mode="aspectFit"'));
    assert.match(button, /<fb-asset[^>]*>\s*<(view|text) class="(book-icon|media-heart|tiles)"/);
    assert.ok(button.split("</fb-asset>")[1].includes(caption));
    assert.ok(view.includes('class="empty-art" src="' + icon(id) + '" mode="aspectFit"'));
  }
});

test("听书、影视、短剧的收藏和分享使用统一图形，播放控件不依赖系统符号字体", () => {
  for (const [key] of cases) {
    const view = read("packages/" + key + "/index.wxml");
    assert.doesNotMatch(view, /[♡♥☆★⇥↻⇆]/);
    assert.match(view, /media-heart .*is-liked/);
    assert.match(view, /open-type="share"[^>]*>\s*<view class="media-share"/);
    assert.match(read("packages/" + key + "/index.wxss"), /@import "\/templates\/media-controls.wxss"/);
  }
  const view = read("packages/listening/index.wxml");
  for (const key of ["paws/book.png", "paws/loot-clock.png"]) {
    assert.ok(seed[key]);
    assert.ok(view.includes('src="' + key + '" mode="aspectFit"'));
  }
  assert.equal((view.match(/取消收藏/g) || []).length, 2);
  for (const step of [-15, 15]) assert.ok(view.includes('data-step="' + step + '" bindtap="rewind"'));
});

function component(t, path) {
  let spec;
  global.Component = value => { spec = value; };
  const file = require.resolve("../" + path);
  delete require.cache[file];
  require(file);
  t.after(() => { delete global.Component; delete require.cache[file]; });
  return {
    ...spec.methods, lifetimes: spec.lifetimes, data: structuredClone(spec.data),
    setData(patch) { Object.assign(this.data, patch); },
  };
}

test("三个媒体入口在发现、搜索、最近使用和自定义首页共用同一张图，撤权后旧点击失效", t => {
  const storage = new Map(), routes = [], updates = {};
  global.wx = {
    getStorageSync: key => storage.get(key), setStorageSync: (key, data) => storage.set(key, data),
    navigateTo: ({ url }) => routes.push(url), showToast() {},
  };
  t.after(() => { delete global.wx; });
  const visible = Object.fromEntries([...DEFAULT_HOME_PINNED, ...cases.map(([id]) => id)].map(id => [id, "visible"]));
  t.mock.method(features, "watchFeatureEntries", (placement, update) => {
    updates[placement] = update;
    update({ ...visible, holidays: "hidden" });
    return () => {};
  });
  const discover = component(t, "pages/discover/panel");
  const home = component(t, "pages/index/panel");
  discover.onShow();
  home.setData({ entryState: "ready", featureEntries: visible, defaultIds: DEFAULT_HOME_PINNED });
  home.syncPinnedCards();
  assert.deepEqual(ids(home.data.homePinnedCards), ["threeCard", "gomoku", "xiangqi", "holidays"]);
  home.openCustomTools();
  home.changeLayout(tap({ action: "group", value: "tools" }));
  for (const [slot, [id, title, query]] of cases.entries()) {
    const path = "/packages/" + id + "/index";
    const entry = TOOL_CATALOG.find(row => row.id === id);
    assert.equal(entry.category, "fun");
    assert.equal(entry.icon, icon(id));
    assert.equal(entry.title, title);
    assert.equal(discover.data.toolGroups.fun.items.find(row => row.id === id).icon, entry.icon);
    assert.equal(CARDS.find(row => row.id === id).icon, entry.icon);
    assert.ok(home.data.layoutEditor.choices.some(row => row.id === id && row.icon === entry.icon));
    home.changeLayout(tap({ action: "slot", value: slot }));
    home.changeLayout(tap({ action: "pick", value: id }));
    home.changeLayout(tap({ action: "group", value: "tools" }));
    discover.onSearchInput({ detail: { value: query } });
    assert.deepEqual(discover.data.searchResults, [entry]);
    discover.openMedia(tap({ id }));
    assert.equal(routes.at(-1), path);
    assert.equal(getRecentTools()[0].id, id);
    discover.syncRecentTools({ ...visible });
    const recent = discover.data.recentTools[0];
    assert.equal(recent.icon, entry.icon);
    assert.equal(recent.shortLabel, title);
    discover.openRecentTool(tap({ id }));
    assert.equal(routes.at(-1), path + "?from=recent");
  }
  home.saveCustomTools();
  assert.deepEqual(storage.get("funbox.home.pinned.v1"), ["listening", "cinema", "shorts", "holidays"]);
  assert.deepEqual(home.data.homePinnedCards.slice(0, 3).map(card => card.wide), [true, false, false]);
  for (const [id] of cases) {
    home.openHomeCard(tap({ id }));
    assert.equal(routes.at(-1), "/packages/" + id + "/index?from=home");
  }
  updates.discover({});
  updates.recent({});
  home.setData({ featureEntries: {} });
  home.syncPinnedCards();
  assert.deepEqual(discover.data.searchResults, []);
  assert.deepEqual(discover.data.recentTools, []);
  const count = routes.length;
  for (const [id] of cases) {
    discover.openMedia(tap({ id }));
    discover.openRecentTool(tap({ id }));
    home.openHomeCard(tap({ id }));
  }
  assert.equal(routes.length, count);
  discover.onHide();
});

test("冷启动使用网站原图摘要，断网仍有名称，重连后 fb-asset 恢复，离屏重挂能命中缓存", async t => {
  let online = false;
  const urls = [], files = new Set();
  const fsMock = {
    accessSync(path) { assert.ok(files.has(path)); },
    getFileInfo({ filePath, success }) { success({ digest: createHash("sha1").update(fs.readFileSync(filePath)).digest("hex") }); },
    copyFileSync(_, path) { files.add(path); },
  };
  global.wx = {
    env: { USER_DATA_PATH: "wxfile://usr" }, getFileSystemManager: () => fsMock,
    getStorageSync() {}, setStorageSync() {},
    request({ fail }) { fail({ errMsg: "offline" }); },
    downloadFile({ url, success, fail }) {
      urls.push(url);
      if (!online) return fail({ errMsg: "offline" });
      const name = url.split("/").pop().replace(/\.[0-9a-f]{40}\./, ".");
      success({ statusCode: 200, tempFilePath: source("illustrations/" + name) });
    },
  };
  t.after(() => { delete global.wx; });
  const card = read("templates/discover-entry.wxml").split('name="discover-media"')[1].split("</template>")[0];
  assert.match(card, /bindtap="openMedia"[\s\S]*discover-title">{{item.title}}<[\s\S]*src="{{item.icon}}" mode="aspectFit"/);
  assert.match(read("pages/discover/panel.wxml"), /class="recent-icon" src="{{item.icon}}" mode="aspectFit"[\s\S]*{{item.shortLabel}}/);
  assert.match(read("templates/home-layout.wxml"), /src="{{card.icon}}" mode="aspectFit"[\s\S]*home-art-mark">{{card.mark}}/);
  assert.match(read("packages/discover/index/index.wxml"), /wx:for="{{mediaTools}}"[\s\S]*is="discover-media"/);
  const views = [];
  for (const [id] of cases) {
    const key = icon(id);
    const hash = createHash("sha1").update(fs.readFileSync(source(key))).digest("hex");
    assert.equal(seed[key], hash);
    const url = "https://xwhub.cn/miniprogram/" + key.replace(".png", "." + hash + ".png");
    assert.equal(assets.assetUrl(key), url);
    const view = component(t, "components/fb-asset/index");
    view.data.src = key;
    view.lifetimes.attached.call(view);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(view.data.path, url);
    view.onError(tap({ path: url }));
    assert.equal(view.data.path, "");
    assert.equal(view.data.ready, false);
    views.push(view);
  }
  online = true;
  await assets.refreshAssets(true);
  await new Promise(resolve => setImmediate(resolve));
  for (const view of views) {
    const local = view.data.path;
    assert.ok(files.has(local));
    view.onLoad(tap({ path: local }));
    assert.equal(view.data.ready, true);
    view.lifetimes.detached.call(view);
    view.data.path = "";
    view.lifetimes.attached.call(view);
    assert.equal(view.data.path, local);
    view.lifetimes.detached.call(view);
  }
  assert.equal(urls.length, cases.length * 2);
});

// Use the declared stops (including both role-card patterns) and sample the
// gradient between them. This checks artwork contrast, not device rendering.
function backgrounds(id) {
  const card = read("templates/discover-entry.wxss");
  const panel = read("pages/discover/panel.wxss");
  const home = read("pages/index/panel.wxss");
  const roles = read("templates/role-themes.wxss");
  const layout = read("templates/home-layout.wxss");
  const colors = new Set();
  function include(css, selector, style = "", property = "background") {
    const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]+)\}/g)];
    const vars = Object.fromEntries(style.split(";").map(pair => pair.split(":")));
    const value = rules.filter(([, selectors]) => selectors.split(",").some(s => s.trim() === selector))
      .map(([, , declarations]) => declarations.match(new RegExp("(?:^|;)\\s*" + property + ":\\s*([^;]+)"))?.[1])
      .filter(Boolean).at(-1);
    assert.ok(value, selector);
    const resolved = value.replace(/var\(([^)]+)\)/g, (_, variable) => vars[variable]);
    assert.ok(!resolved.includes("undefined"), resolved);
    const stops = resolved.match(/#[0-9a-f]+|rgba?\([^)]+\)/gi);
    assert.ok(stops?.length, resolved);
    const rgb = stops.map(color => {
      if (color.startsWith("#")) {
        const hex = color.length === 4 ? color.slice(1).replace(/./g, "$&$&") : color.slice(1);
        return hex.match(/../g).map(pair => parseInt(pair, 16));
      }
      return color.slice(color.indexOf("(") + 1, -1).split(",").map(Number);
    });
    for (const stop of rgb) {
      if (stop.length === 3) colors.add(stop.join(","));
      else {
        // Winter recents are translucent over the snow gradient.
        for (const base of [[215, 231, 251], [223, 235, 250]]) {
          colors.add(base.map((v, i) => Math.round(stop[i] * stop[3] + v * (1 - stop[3]))).join(","));
        }
      }
    }
    if (rgb.length === 2) for (const t of [.25, .5, .75]) {
      colors.add(rgb[0].map((v, i) => Math.round(v * (1 - t) + rgb[1][i] * t)).join(","));
    }
  }
  include(card, "." + id + "-entry");
  include(panel, ".recent-section");
  include(panel, ".discover-page.theme-winter .discover-card");
  include(panel, ".theme-winter .recent-section");
  include(home, ".home-layout", "", "--tile-paper");
  include(home, ".theme-winter .home-layout", "", "--tile-paper");
  for (const selector of [".layout-slot", ".layout-option", ".layout-chosen"]) include(layout, selector);
  for (const { style } of ROLE_THEMES) {
    include(home, ".role-skin .home-layout", style, "--tile-paper");
    include(roles, ".role-skin .discover-card", style);
    include(roles, ".role-skin .discover-grid-slot:nth-child(even) .discover-card:not(.holiday-entry)", style);
    include(roles, ".role-skin .recent-section", style);
  }
  // New Year and the festival skins use the default media gradients and
  // white home paper. Also cover their tinted surfaces and future overrides.
  for (const { style } of FESTIVALS) {
    for (const [, hex] of style.matchAll(/--fest-(?:mist|tint|ice|rose):#([a-f0-9]{6})/gi)) {
      colors.add(hex.match(/../g).map(pair => parseInt(pair, 16)).join(","));
    }
  }
  return [...colors].map(rgb => rgb.split(",").map(Number));
}

test("入口图等比居中且有透明边距，首页、发现、搜索、最近和自定义候选底色不吞图", t => {
  const css = read("pages/discover/panel.wxss");
  assert.match(css, /\.recent-icon\s*\{[^}]*width:\s*56rpx;\s*height:\s*56rpx/);
  assert.match(css, /\.discover-page \.discover-entry-art\s*\{[^}]*width:\s*96rpx;\s*height:\s*96rpx/);
  assert.match(css, /:only-child \.discover-entry-art\s*\{[^}]*width:\s*100rpx;\s*height:\s*100rpx/);
  assert.match(read("templates/home-layout.wxss"), /\.home-art\.art\s*\{[^}]*width:\s*1em;\s*height:\s*1em/);
  for (const [id, title] of cases) {
    const { width, height, data } = PNG.sync.read(fs.readFileSync(source(icon(id))));
    assert.equal(width, height);
    assert.ok(width >= 200);
    let left = width, top = height, right = 0, bottom = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 140) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
    assert.ok(Math.min(left, top, width - right - 1, height - bottom - 1) >= width * .02, title);
    assert.ok(Math.abs(left + right + 1 - width) < width * .06, title);
    assert.ok(Math.abs(top + bottom + 1 - height) < height * .06, title);
    const samples = backgrounds(id);
    let min = 1;
    for (const [r, g, b] of samples) {
      let visible = 0;
      for (let i = 0; i < data.length; i += 4) {
        const distance = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
        if (distance * data[i + 3] / 255 > 115) visible++;
      }
      min = Math.min(min, visible / (width * height));
      assert.ok(visible > width * height * .15, title + " on rgb(" + [r, g, b] + ")");
    }
    t.diagnostic(title + " · " + samples.length + " 种底色采样 · 最低可辨像素占比 " + (min * 100).toFixed(1) + "%");
  }
});

test("跟随系统以及运行中逐项切换现有主题时，发现和首页保留同一图标与卡位", async t => {
  const storage = { accessToken: "theme-test" };
  const choices = [...theme.THEMES, ...ROLE_THEMES.map(role => role.id)];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    request({ success }) {
      success({ statusCode: 200, data: { defaultTheme: "default", revision: 1,
        themeUserId: "theme-test", ownedThemeIds: choices } });
    },
  };
  t.after(() => { theme.resetThemeMemoryForTest(); delete global.wx; });
  await theme.refreshServerTheme();
  const entries = Object.fromEntries(cases.map(([id]) => [id, "visible"]));
  t.mock.method(features, "getFeatureEntriesSnapshot", () => ({ entries, entryState: "ready" }));
  const home = component(t, "pages/index/panel");
  const discover = component(t, "pages/discover/panel");
  home.setData({ featureEntries: entries, entryState: "ready", pinnedIds: Object.keys(entries) });
  home.syncPinnedCards();
  discover.renderThemePreview();
  const stop = [home, discover].map(page => theme.bindPageTheme(page, { refresh: false, syncNav: false }));
  const expected = cases.map(([id]) => icon(id));
  const check = id => {
    assert.equal(theme.getThemeState().effectiveTheme, id);
    for (const panel of [home, discover]) assert.equal(panel.data.themeClass, id === "default" ? "" : "theme-" + id);
    assert.deepEqual(home.data.homePinnedCards.map(row => row.icon), expected);
    assert.deepEqual(home.data.homePinnedCards.map(row => row.slot), [1, 2, 3]);
    assert.deepEqual(discover.data.toolGroups.fun.items.filter(row => row.icon).map(row => row.icon), expected);
  };
  for (const id of choices) {
    assert.equal(theme.setUserThemeChoice(id), id);
    check(id);
  }
  theme.setUserThemeChoice("auto");
  for (const [i, id] of theme.THEMES.entries()) {
    theme.setServerThemeCache({ defaultTheme: id, revision: i + 2 });
    check(id);
  }
  for (const unsubscribe of stop) unsubscribe();
  t.diagnostic(choices.length + " 个可选主题，跟随系统覆盖 " + theme.THEMES.length + " 个服务端默认主题");
});
