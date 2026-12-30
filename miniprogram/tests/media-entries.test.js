const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const assets = require("../utils/online-assets");
const theme = require("../utils/theme");
const { getRoleTheme } = require("../utils/role-themes");
const { FESTIVALS } = require("../utils/festivals");
const { TOOL_CATALOG, DEFAULT_HOME_PINNED, CARDS, getHomePinnedTools, getRecentTools } = require("../utils/discover-entries");
const features = require("../utils/feature-entries");

const icon = "illustrations/listening-entry.png";
const partyIcon = "illustrations/party-entry.png";
const illustrations = [["听书", icon], ["聚会决定器", partyIcon]];
const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const tap = dataset => ({ currentTarget: { dataset } });
const ids = rows => rows.map(row => row.id);

test("听书的书架和空态复用在线立体图，加载失败时保留图形和按钮文案", () => {
  const view = read("packages/listening/index.wxml");
  const button = view.split('bindtap="openShelf"')[1].split("</button>")[0];
  assert.ok(button.includes('src="' + icon + '" mode="aspectFit"'));
  assert.match(button, /<fb-asset[^>]*>\s*<view class="book-icon"/);
  assert.ok(button.split("</fb-asset>")[1].includes("我的书架"));
  assert.ok(view.includes('class="empty-art" src="' + icon + '" mode="aspectFit"'));
});

test("听书的收藏和分享使用统一图形，播放控件不依赖系统符号字体", () => {
  const view = read("packages/listening/index.wxml");
  assert.doesNotMatch(view, /[♡♥☆★⇥↻⇆]/);
  assert.match(view, /media-heart .*is-liked/);
  assert.match(view, /open-type="share"[^>]*>\s*<view class="media-share"/);
  assert.match(read("packages/listening/index.wxss"), /@import "\/templates\/media-controls.wxss"/);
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

test("旧版缓存含已下线的入口时，首页和最近使用只展示保留的工具", t => {
  const saved = ["retired", "listening", "retired-2", "holidays"];
  global.wx = { getStorageSync: () => saved };
  t.after(() => { delete global.wx; });
  assert.deepEqual(getHomePinnedTools(), ["listening", "holidays"]);
  assert.deepEqual(ids(getRecentTools()), ["listening", "holidays"]);
});

test("听书入口在发现、搜索、最近使用和自定义首页共用同一张图，撤权后旧点击失效", t => {
  const storage = new Map(), routes = [], updates = {};
  global.wx = {
    getStorageSync: key => storage.get(key), setStorageSync: (key, data) => storage.set(key, data),
    navigateTo: ({ url }) => routes.push(url), showToast() {},
  };
  t.after(() => { delete global.wx; });
  const id = "listening";
  const visible = Object.fromEntries([...DEFAULT_HOME_PINNED, id].map(id => [id, "visible"]));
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
  const path = "/packages/listening/index";
  const entry = TOOL_CATALOG.find(row => row.id === id);
  assert.equal(entry.category, "fun");
  assert.equal(entry.icon, icon);
  assert.equal(entry.title, "听书");
  assert.equal(discover.data.toolGroups.fun.items.find(row => row.id === id).icon, entry.icon);
  assert.equal(CARDS.find(row => row.id === id).icon, entry.icon);
  assert.ok(home.data.layoutEditor.choices.some(row => row.id === id && row.icon === entry.icon));
  home.changeLayout(tap({ action: "pick", value: id }));
  discover.onSearchInput({ detail: { value: "有声小说" } });
  assert.deepEqual(discover.data.searchResults, [entry]);
  discover.openMedia(tap({ id }));
  assert.equal(routes.at(-1), path);
  assert.equal(getRecentTools()[0].id, id);
  discover.syncRecentTools({ ...visible });
  const recent = discover.data.recentTools[0];
  assert.equal(recent.icon, entry.icon);
  assert.equal(recent.shortLabel, entry.title);
  discover.openRecentTool(tap({ id }));
  assert.equal(routes.at(-1), path + "?from=recent");
  home.saveCustomTools();
  assert.deepEqual(storage.get("funbox.home.pinned.v1"), ["listening", "gomoku", "xiangqi", "holidays"]);
  assert.deepEqual(home.data.homePinnedCards.slice(0, 3).map(card => card.wide), [true, false, false]);
  home.openHomeCard(tap({ id }));
  assert.equal(routes.at(-1), path + "?from=home");
  updates.discover({});
  updates.recent({});
  home.setData({ featureEntries: {} });
  home.syncPinnedCards();
  assert.deepEqual(discover.data.searchResults, []);
  assert.deepEqual(discover.data.recentTools, []);
  const count = routes.length;
  discover.openMedia(tap({ id }));
  discover.openRecentTool(tap({ id }));
  home.openHomeCard(tap({ id }));
  assert.equal(routes.length, count);
  discover.onHide();
});

for (const [name, icon] of illustrations) test(name + "冷启动使用网站原图摘要，断网仍有名称，重连后 fb-asset 恢复，离屏重挂能命中缓存", async t => {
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
  const cards = read("templates/discover-entry.wxml");
  const panel = read("pages/discover/panel.wxml");
  const directory = read("packages/discover/index/index.wxml");
  if (icon === partyIcon) {
    const card = cards.split('name="discover-party"')[1].split("</template>")[0];
    assert.match(card, /bindtap="openParty"[\s\S]*discover-title">聚会决定器<[\s\S]*class="party-mark">骰</);
    assert.match(panel, /class="recent-icon" fallback="" src="illustrations\/party-entry.png" mode="aspectFit"[^>]*>\s*<view class="compact-mark">骰</);
    assert.match(directory, /is="discover-party"[^>]*status: featureEntries.party/);
  } else {
    const card = cards.split('name="discover-media"')[1].split("</template>")[0];
    assert.match(card, /bindtap="openMedia"[\s\S]*discover-title">{{item.title}}<[\s\S]*src="{{item.icon}}" mode="aspectFit"/);
    assert.match(panel, /class="recent-icon" src="{{item.icon}}" mode="aspectFit"[\s\S]*{{item.shortLabel}}/);
    assert.match(directory, /wx:for="{{mediaTools}}"[\s\S]*is="discover-media"/);
  }
  assert.match(read("templates/home-layout.wxml"), /src="{{card.icon}}" mode="aspectFit"[\s\S]*home-art-mark">{{card.mark}}/);
  const hash = createHash("sha1").update(fs.readFileSync(source(icon))).digest("hex");
  assert.equal(seed[icon], hash);
  const url = "https://xwhub.cn/miniprogram/" + icon.replace(".png", "." + hash + ".png");
  assert.equal(assets.assetUrl(icon), url);
  const view = component(t, "components/fb-asset/index");
  view.data.src = icon;
  view.lifetimes.attached.call(view);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.data.path, url);
  view.onError(tap({ path: url }));
  assert.equal(view.data.path, "");
  assert.equal(view.data.ready, false);
  online = true;
  await assets.refreshAssets(true);
  await new Promise(resolve => setImmediate(resolve));
  const local = view.data.path;
  assert.ok(files.has(local));
  view.onLoad(tap({ path: local }));
  assert.equal(view.data.ready, true);
  view.lifetimes.detached.call(view);
  view.data.path = "";
  view.lifetimes.attached.call(view);
  assert.equal(view.data.path, local);
  view.lifetimes.detached.call(view);
  assert.equal(urls.length, 2);
});

// Use the declared stops (including both role-card patterns) and sample the
// gradient between them. This checks artwork contrast, not device rendering.
function backgrounds() {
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
  include(card, ".listening-entry");
  include(card, ".party-entry");
  include(panel, ".theme-default .party-entry");
  include(panel, ".recent-section");
  include(panel, ".discover-page.theme-winter .discover-card");
  include(panel, ".theme-winter .recent-section");
  include(home, ".home-layout", "", "--tile-paper");
  include(home, ".theme-winter .home-layout", "", "--tile-paper");
  for (const selector of [".layout-slot", ".layout-option", ".layout-chosen"]) include(layout, selector);
  for (const { style } of Object.keys(theme.THEME_LABELS).map(getRoleTheme).filter(Boolean)) {
    include(home, ".role-skin .home-layout", style, "--tile-paper");
    include(roles, ".role-skin .discover-card", style);
    include(roles, ".role-skin .discover-grid-slot:nth-child(even) .discover-card:not(.holiday-entry)", style);
    include(roles, ".role-skin .recent-section", style);
  }
  const lulu = read("templates/lulu-themes.wxss");
  for (const [, declarations] of read("templates/lulu-colors.wxss").matchAll(/\.theme-lulu-[\w-]+\s*\{([^}]+)\}/g)) {
    const style = declarations.replace(/\s/g, "");
    include(lulu, ".lulu-skin .home-tile", style);
    for (const parity of ["odd", "even"]) {
      include(lulu, `.discover-page.lulu-skin .discover-grid-slot:nth-child(${parity}) .discover-card`, style);
    }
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

for (const [name, icon] of illustrations) test(name + "入口图等比居中且有透明边距，首页、发现、搜索、最近和自定义候选底色不吞图", t => {
  const css = read("pages/discover/panel.wxss");
  assert.match(css, /\.recent-icon\s*\{[^}]*width:\s*56rpx;\s*height:\s*56rpx/);
  assert.match(css, /\.discover-page \.discover-entry-art\s*\{[^}]*width:\s*96rpx;\s*height:\s*96rpx/);
  assert.match(css, /:only-child \.discover-entry-art\s*\{[^}]*width:\s*100rpx;\s*height:\s*100rpx/);
  assert.match(read("templates/home-layout.wxss"), /\.home-art\.art\s*\{[^}]*width:\s*1em;\s*height:\s*1em/);
  const { width, height, data } = PNG.sync.read(fs.readFileSync(source(icon)));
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
  assert.ok(Math.min(left, top, width - right - 1, height - bottom - 1) >= width * .02);
  assert.ok(Math.abs(left + right + 1 - width) < width * .06);
  assert.ok(Math.abs(top + bottom + 1 - height) < height * .06);
  const samples = backgrounds();
  let min = 1;
  for (const [r, g, b] of samples) {
    let visible = 0;
    for (let i = 0; i < data.length; i += 4) {
      const distance = Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b);
      if (distance * data[i + 3] / 255 > 115) visible++;
    }
    min = Math.min(min, visible / (width * height));
    assert.ok(visible > width * height * .15, name + " on rgb(" + [r, g, b] + ")");
  }
  t.diagnostic(name + " · " + samples.length + " 种底色采样 · 最低可辨像素占比 " + (min * 100).toFixed(1) + "%");
});

test("跟随系统以及运行中逐项切换现有主题时，发现和首页保留同一图标与卡位", async t => {
  const storage = { accessToken: "theme-test" };
  const choices = Object.keys(theme.THEME_LABELS);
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
  const entries = { listening: "visible", party: "visible" };
  t.mock.method(features, "getFeatureEntriesSnapshot", () => ({ entries, entryState: "ready" }));
  const home = component(t, "pages/index/panel");
  const discover = component(t, "pages/discover/panel");
  home.setData({ featureEntries: entries, entryState: "ready", pinnedIds: Object.keys(entries) });
  home.syncPinnedCards();
  discover.renderThemePreview();
  const stop = [home, discover].map(page => theme.bindPageTheme(page, { refresh: false, syncNav: false }));
  const check = id => {
    assert.equal(theme.getThemeState().effectiveTheme, id);
    for (const panel of [home, discover]) assert.equal(panel.data.themeClass, id === "default" ? "" : "theme-" + id);
    assert.deepEqual(home.data.homePinnedCards.map(row => row.icon), [icon, partyIcon]);
    assert.deepEqual(home.data.homePinnedCards.map(row => row.slot), [1, 2]);
    assert.deepEqual(ids(discover.data.toolGroups.fun.items), ["listening", "party"]);
    assert.deepEqual(discover.data.toolGroups.fun.items.filter(row => row.icon).map(row => row.icon), [icon]);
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
