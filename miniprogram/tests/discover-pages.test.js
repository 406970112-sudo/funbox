const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const calendar = require("../../backend/internal/httpapi/holiday_calendar.json");

function mount(relativePath, platform, stubs = {}, now = Date.now()) {
  const filename = path.resolve(__dirname, "..", `${relativePath}.js`);
  let definition;
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), {
    require(name) {
      if (name.endsWith("/template-host")) return require("./helpers/native-controller.cjs");
      return Object.hasOwn(stubs, name) ? stubs[name] : require(path.resolve(path.dirname(filename), name));
    },
    Component: ({ data, methods, lifetimes }) => { definition = { data, lifetimes, ...methods }; },
    Page: value => { definition = value; },
    wx: platform,
    setTimeout,
    clearTimeout,
    Date: class extends Date { static now() { return now; } },
  });
  return { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
}

test("首页和发现共用紧凑卡片与加载占位高度，调休提示可换行", () => {
  const styles = file => fs.readFileSync(path.resolve(__dirname, "..", file + ".wxss"), "utf8");
  const cards = styles("templates/discover-entry");
  const loading = styles("templates/entry-state");
  assert.match(cards, /--entry-card-height:\s*160rpx/);
  assert.match(cards, /\.discover-card\s*\{[^}]*min-height:\s*var\(--entry-card-height\)/);
  assert.match(loading, /\.holiday-ghost\s*\{[^}]*min-height:\s*var\(--entry-card-height\b/);
  assert.match(cards, /\.holiday-entry-footer\s*\{[^}]*flex-wrap:\s*wrap/);
  for (const page of ["pages/index/panel", "pages/discover/panel", "packages/discover/index/index"]) {
    const css = styles(page);
    assert.match(css, /@import\s+["'][^"']*templates\/discover-entry\.wxss/);
    assert.doesNotMatch(css, /\.discover-card\s*\{[^}]*\bheight:\s*\d+rpx/, page);
  }
});

test("home switches to the discover tab and opens guest utilities directly", () => {
  const routes = [];
  const tabs = [];
  const page = mount("pages/index/panel", {
    navigateTo: ({ url }) => routes.push(url),
  });
  page.triggerEvent = (name, detail) => tabs.push([name, detail.index]);
  page.openDiscover();
  page.openProfile();
  page.openHolidays();
  assert.deepEqual(routes, []);
  page.data.featureEntries = { holidays: "visible" };
  page.openHolidays();
  assert.deepEqual(tabs, [["selecttab", 1], ["selecttab", 2]]);
  assert.deepEqual(routes, ["/packages/discover/holidays/index"]);
  const app = require("../app.json");
  const registeredSubs = app.subPackages.flatMap(({ root, pages }) => pages.map(pagePath => `/${root}/${pagePath}`));
  assert.ok(routes.every(route => registeredSubs.includes(route)));
});

test("discover tab filters categories and routes to the remaining tools", () => {
  let token = "";
  const routes = [];
  const page = mount("pages/discover/panel", { navigateTo: ({ url }) => routes.push(url) }, {
    "../../utils/auth": { getAccessToken: () => token },
  });
  page.selectCategory({ currentTarget: { dataset: { category: "life" } } });
  assert.equal(page.data.activeCategory, "life");
  page.data.featureEntries = { holidays: "visible", daysLeft: "visible", notebook: "visible", memes: "visible", party: "visible" };
  page.openHolidays();
  page.openDaysLeft();
  page.openNotebook();
  token = "account-token";
  page.openDaysLeft();
  page.data.recentFeatureEntries = { daysLeft: "visible" };
  page.openRecentTool({ currentTarget: { dataset: { id: "daysLeft" } } });
  page.openNotebook();
  page.openMemes();
  page.openParty();
  assert.deepEqual(routes.map(decodeURIComponent), [
    "/packages/discover/holidays/index",
    "/pages/auth/index?mode=login&returnTo=/packages/days-left/index",
    "/pages/auth/index?mode=login&returnTo=/packages/notebook/index/index",
    "/packages/days-left/index",
    "/packages/days-left/index?from=recent",
    "/packages/notebook/index/index",
    "/packages/meme/library/index",
    "/packages/discover/party/index",
  ]);
});

test("discover ignores a retired lottery shortcut saved by an older version", t => {
  global.wx = { getStorageSync: () => ["lottery", "holidays"] };
  t.after(() => { delete global.wx; });
  const routes = [];
  const page = mount("pages/discover/panel", { navigateTo: ({ url }) => routes.push(url) }, {
    "../../utils/discover-entries": { ...require("../utils/discover-entries"), watchHolidayCard: () => () => {} },
    "../../utils/feature-entries": {
      ...require("../utils/feature-entries"),
      watchFeatureEntries(placement, update) {
        update({ lottery: "visible", holidays: placement === "recent" ? "visible" : "hidden" });
        return () => {};
      },
    },
  });
  page.onShow();
  assert.equal(page.data.toolGroups.life, false);
  assert.deepEqual(page.data.recentTools.map(({ id }) => id), ["holidays"]);
  page.openRecentTool({ currentTarget: { dataset: { id: "lottery" } } });
  assert.deepEqual(routes, []);
});

test("home pagination stays on the two visible carousel positions", () => {
  const page = mount("pages/index/panel", {});
  assert.equal(page.data.discoverSlide, 0);
  page.selectDiscoverSlide({ currentTarget: { dataset: { index: "1" } } });
  assert.equal(page.data.discoverSlide, 1);
  page.onDiscoverSlideChange({ detail: { current: 0 } });
  assert.equal(page.data.discoverSlide, 0);
  page.selectDiscoverSlide({ currentTarget: { dataset: { index: "2" } } });
  assert.equal(page.data.discoverSlide, 0);
});

test("all discover entries preserve notebook login and public destinations including meetups", () => {
  let token = "";
  const routes = [];
  const page = mount("packages/discover/index/index", { navigateTo: ({ url }) => routes.push(url) }, {
    "../../../utils/auth": { getAccessToken: () => token },
  });
  page.data.featureEntries = { holidays: "visible", notebook: "visible", memes: "visible", meetups: "visible" };
  page.openNotebook();
  token = "account-token";
  page.openNotebook();
  page.openMemes();
  page.openHolidays();
  page.openMeetups();
  assert.deepEqual(routes.map(decodeURIComponent), [
    "/pages/auth/index?mode=login&returnTo=/packages/notebook/index/index",
    "/packages/notebook/index/index",
    "/packages/meme/library/index",
    "/packages/discover/holidays/index",
    "/packages/meetups/list/index",
  ]);
});

test("calendar starts on the upcoming year, lets guests browse history and copies the selected notice", () => {
  const copy = [];
  let stopped = false;
  const now = Date.parse("2026-11-25T12:00:00+08:00");
  const page = mount("packages/discover/holidays/index", { setClipboardData: ({ data }) => copy.push(data) }, {
    "../../../utils/holiday-calendar": {
      ...require("../utils/holiday-calendar"),
      watchHolidayCalendar(update) {
        update({ calendar, status: "ready", now });
        return () => { stopped = true; };
      },
    },
  }, now);
  page.onShow();
  assert.equal(page.data.selectedYear, 2027);
  assert.equal(page.data.highlight.daysUntil, 37);
  assert.equal(page.data.holidays.length, 7);
  page.onYearChange({ detail: { value: "1" } });
  assert.equal(page.data.selectedYear, 2026);
  assert.equal(page.data.highlight, null);
  assert.equal(page.data.holidays[0].past, true);
  page.copySource();
  assert.deepEqual(copy, ["https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html"]);
  page.onHide();
  assert.equal(stopped, true);
});

for (const [id, method, route, icon, queries, group = "games"] of [
  ["party", "openParty", "/packages/discover/party/index", "illustrations/party-entry.png", ["聚会决定器", "摇骰", "大转盘", "抽签", "定庄"], "tools"],
  ["fishing", "openFishing", "/packages/fishing/index", "fishing/entry.png", ["悠闲钓鱼", "垂钓", "休闲游戏", "渔具", "图鉴", "fishing"], "tools"],
  ["paws", "openPaws", "/packages/paws/index", "paws/entry.png", ["喵喵下楼", "猫咪", "下100层", "下一百层", "装扮", "paws"], "tools"],
  ["panda", "openPanda", "/packages/panda/index", "panda/entry.png", ["熊猫咚咚", "竹子", "瓢虫", "虫子", "坐击", "小游戏", "Panda"], "tools"],
  ["hotstreet", "openHotstreet", "/packages/hotstreet/index", "hotstreet/entry.png", ["热斗街区", "街机", "格斗", "阿燃", "连招", "hotstreet"], "tools"],
  ["zombie", "openZombie", "/packages/zombie/game/index", "zombie/entry.png", ["丧尸", "肉鸽", "僵尸大作战", "单人出击", "AI 陪练"]],
  ["junqi", "openJunqi", "/packages/junqi/table/index", "", ["军旗", "军棋对战", "陆战棋", "暗棋", "明棋", "翻棋", "junqi"]],
  ["joker", "openJoker", "/packages/three-card/joker/index", "three-card/joker-entry.png", ["小丑牌", "同牌挑战", "巡演", "构筑", "joker", "xcp"]],
  ["sangong", "openSangong", "/packages/three-card/sangong/index", "three-card/pot.png", ["比三公", "三公", "333", "九点坐庄", "sangong"]],
  ["sichuan", "openSichuan", "/packages/three-card/sichuan/index", "sichuan/entry.png", ["四川麻将", "川麻", "血战", "定缺", "sichuan"]],
]) test(id + " 按入口策略开放首页、发现、搜索和最近使用", t => {
  const routes = [], toasts = [], storage = new Map();
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    navigateTo: ({ url }) => routes.push(url),
    showToast: ({ title }) => toasts.push(title),
  };
  t.after(() => { delete global.wx; });
  const { CARDS, getRecentTools, searchTools } = require("../utils/discover-entries");
  const entry = require("../utils/template-catalog").find(p => p.feature === id);
  assert.equal("/" + entry.route, route);
  assert.equal(entry.feature, id);
  assert.deepEqual(entry.positions, ["discover", "home", "recent"]);
  const home = mount("pages/index/panel", wx);
  const card = CARDS.find(item => item.id === id);
  assert.equal(card.icon, icon);
  home.data.homePinnedCards = [card];
  const discover = mount("pages/discover/panel", wx);
  const directory = mount("packages/discover/index/index", wx);
  for (const page of [home, discover, directory]) {
    for (const status of [undefined, "hidden", "maintenance"]) {
      page.data.featureEntries = { [id]: status };
      if (page === home) {
        page.openHomeCard({ currentTarget: { dataset: { id } } });
      } else page[method]();
    }
  }
  assert.deepEqual(routes, []);
  assert.equal(toasts.length, 3);
  assert.deepEqual(getRecentTools(), []);
  for (const page of [home, discover, directory]) {
    page.data.featureEntries = { [id]: "visible" };
    if (page === home) page.openHomeCard({ currentTarget: { dataset: { id } } });
    else page[method]();
  }
  assert.deepEqual(getRecentTools().map(t => t.id), [id]);
  const recent = { currentTarget: { dataset: { id } } };
  discover.data.recentFeatureEntries = { [id]: "hidden" };
  discover.openRecentTool(recent);
  discover.data.recentFeatureEntries = { [id]: "visible" };
  discover.openRecentTool(recent);
  assert.deepEqual(routes, [route + "?from=home", route, route, route + "?from=recent"]);
  for (const query of queries) {
    assert.deepEqual(searchTools(query, {}), []);
    assert.deepEqual(searchTools(query, { [id]: "hidden" }), []);
    assert.deepEqual(searchTools(query, { [id]: "visible" }).map(t => t.id), [id]);
  }
  const catalog = require("../packages/admin/features/catalog");
  const view = catalog.entryView({ id: entry.feature, name: entry.title, enabled: true,
    placements: entry.positions, visiblePlacements: entry.positions });
  assert.equal(view.group, group);
  assert.equal(view.icon, icon);
  if (icon) assert.ok(require("../config/asset-seed")[view.icon]);
  assert.equal(view.visibleCount, 3);
});

function mountDiscover(permissions) {
  const tools = require("../utils/discover-entries");
  const entries = permissions || Object.fromEntries(tools.TOOL_CATALOG.map(t => [t.id, "visible"]));
  const updates = {};
  const routes = [];
  const page = mount("pages/discover/panel", { navigateTo: ({ url }) => routes.push(url) }, {
    "../../utils/auth": { getAccessToken: () => "" },
    "../../utils/discover-entries": { ...tools, watchHolidayCard: () => () => {} },
    "../../utils/feature-entries": {
      ...require("../utils/feature-entries"),
      watchFeatureEntries(placement, update) {
        updates[placement] = update;
        update(entries, "live", "ready");
        return () => {};
      },
    },
  });
  page.onShow();
  return { page, updates, routes };
}

test("发现入口维护或撤回时，概览、搜索与最近使用遵循各自权限", t => {
  const toasts = [];
  global.wx = { getStorageSync: () => ["notebook", "party"], showToast: ({ title }) => toasts.push(title) };
  t.after(() => { delete global.wx; });
  const { page, updates, routes } = mountDiscover({ notebook: "visible", party: "visible" });
  page.onSearchInput({ detail: { value: "清单" } });
  assert.deepEqual(page.data.searchResults.map(tool => tool.id), ["notebook"]);
  assert.ok(page.data.searchHints.includes("清单"));
  assert.deepEqual(page.data.recentTools.map(tool => tool.id), ["notebook", "party"]);
  const notebook = { currentTarget: { dataset: { id: "notebook" } } };
  updates.discover({ notebook: "maintenance" }, "live", "ready");
  assert.equal(page.data.toolGroups.life.items[0].id, "notebook");
  assert.equal(page.data.toolGroups.fun, false);
  assert.ok(!page.data.searchHints.includes("骰子"));
  page.openMedia(notebook);
  assert.equal(toasts.length, 1);
  updates.discover({ notebook: "hidden" }, "live", "ready");
  assert.equal(page.data.toolGroups.life, false);
  assert.equal(page.data.searchResults.length, 0);
  assert.ok(!page.data.searchHints.includes("清单"));
  assert.deepEqual(page.data.recentTools.map(tool => tool.id), ["notebook", "party"]);
  updates.recent({ notebook: "hidden", party: "maintenance" }, "live", "ready");
  assert.deepEqual(page.data.recentTools.map(tool => tool.id), ["party"]);
  page.openRecentTool(notebook);
  page.openMedia(notebook);
  const party = { currentTarget: { dataset: { id: "party" } } };
  page.openMedia(party);
  page.openRecentTool(party);
  assert.equal(toasts.length, 2);
  assert.deepEqual(routes, []);
  updates.recent({ party: "visible" });
  page.openRecentTool(party);
  updates.recent({});
  assert.deepEqual(page.data.recentTools, []);
  page.openRecentTool(party);
  assert.deepEqual(routes, ["/packages/discover/party/index?from=recent"]);
  page.onHide();
});

test("发现分组与筛选共用顺序，搜索建议按权限显示，取消与查看全部分别恢复分类和全部", () => {
  const { page, updates } = mountDiscover();
  const ids = group => Array.from(page.data.toolGroups[group].items, item => item.id);
  assert.deepEqual(ids("life"), ["holidays", "daysLeft", "notebook", "giftLedger"]);
  assert.deepEqual(ids("fun"), ["fishing", "paws", "panda", "hotstreet", "zombie", "memes", "listening", "party", "meetups"]);
  assert.deepEqual(ids("board"), ["gomoku", "xiangqi", "junqi", "sichuan", "threeCard", "holdem", "sangong", "joker"]);
  assert.deepEqual([page.data.overviewGroups, page.data.overviewRows], [3, 6]);
  for (const [index, category] of ["all", "life", "fun", "board"].entries()) {
    page.selectCategory({ currentTarget: { dataset: { category } } });
    assert.equal(page.data.activeCategory, category);
    assert.equal(page.data.activeCategoryIndex, index);
  }
  page.onSearchFocus();
  assert.equal(page.data.searchFocused, true);
  page.applySearchHint({ currentTarget: { dataset: { hint: "随礼" } } });
  assert.equal(page.data.searchResults[0].id, "giftLedger");
  page.cancelSearch();
  assert.equal(page.data.searchFocused, false);
  assert.equal(page.data.activeCategory, "board");
  assert.equal(page.data.activeCategoryIndex, 3);
  page.onSearchInput({ detail: { value: "不存在的工具" } });
  assert.equal(page.data.searchResults.length, 0);
  page.showAllTools();
  assert.equal(page.data.searchQuery, "");
  assert.equal(page.data.activeCategory, "all");
  assert.equal(page.data.activeCategoryIndex, 0);
  updates.discover({ memes: "hidden", notebook: "maintenance", party: "hidden" });
  assert.equal(page.data.toolGroups.fun, false);
  assert.equal(page.data.toolGroups.board, false);
  assert.deepEqual(ids("life"), ["notebook"]);
  assert.deepEqual([page.data.overviewGroups, page.data.overviewRows], [1, 1]);
  assert.deepEqual(page.data.searchHints, ["清单"]);
  page.onHide();
});

const wcc = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

const requiresWcc = { skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc" };
const flat = n => n?.tag ? [n, ...n.children.flatMap(flat)] : [];
function compileDiscover(file) {
  const cwd = path.resolve(__dirname, "..");
  const templates = fs.readdirSync(path.join(cwd, "templates")).filter(f => f.endsWith(".wxml")).map(f => "./templates/" + f);
  const ctx = { window: {}, console };
  vm.runInNewContext(require("node:child_process").execFileSync(wcc, [file, ...templates], {
    cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
  }), ctx);
  const render = ctx.$gwx(file);
  const clone = vm.runInContext("JSON.parse", ctx);
  return data => flat(render(clone(JSON.stringify(data)), {}, {}));
}

test("独立工具目录只在放行后显示聚会决定器，维护时保留说明和图片占位，撤回后显示空态", requiresWcc, () => {
  const render = compileDiscover("./packages/discover/index/index.wxml");
  let update;
  const page = mount("packages/discover/index/index", {}, {
    "../../../utils/feature-entries": {
      watchFeatureEntries(placement, callback) {
        assert.equal(placement, "discover");
        update = callback;
        return () => {};
      },
    },
  });
  page.retryEntries();
  const draw = () => render({ ...page.data, tplReady: true, tpl: { layout: [{ type: "tools", emptyText: "暂无工具" }] } });
  const partyCard = n => n.attr?.bindtap === "openParty";
  assert.ok(!draw().some(partyCard));
  for (const status of ["visible", "maintenance", "hidden"]) {
    update({ party: status }, "live", "ready");
    const nodes = draw();
    assert.equal(nodes.some(n => n.children.includes("暂无工具")), status === "hidden");
    const card = nodes.find(partyCard);
    assert.equal(Boolean(card), status !== "hidden");
    if (!card) continue;
    assert.equal(card.attr.ariaLabel.includes("维护中"), status === "maintenance");
    const icon = flat(card).find(n => n.tag === "wx-fb-asset");
    assert.equal(icon.attr.src, "illustrations/party-entry.png");
    assert.equal(icon.attr.mode, "aspectFit");
    assert.equal(icon.attr.fallback, "");
    assert.ok(flat(icon).some(n => n.children.includes("骰")));
  }
});

test("发现概览在各主题下按分类展示图标和入口，点击后可从最近使用再次打开", requiresWcc, t => {
  const render = compileDiscover("./pages/discover/panel.wxml");
  const { THEME_LABELS, getThemePreview } = require("../utils/theme");
  const assetSeed = require("../config/asset-seed");
  const storage = new Map();
  global.wx = { getStorageSync: k => storage.get(k), setStorageSync: (k, v) => storage.set(k, v) };
  t.after(() => { delete global.wx; });
  const { page, routes, updates } = mountDiscover();
  const draw = theme => render({ ...page.data, ...getThemePreview(theme) });
  const groups = ["life", "fun", "board"];
  const expected = groups.flatMap(group => Array.from(page.data.toolGroups[group].items, item => item.id));
  const native = { daysLeft: "days-art", junqi: "jq-mark", sangong: "sg-mark" };
  for (const theme of Object.keys(THEME_LABELS)) {
    const nodes = draw(theme);
    const tabs = nodes.filter(n => n.attr?.role === "tab");
    assert.deepEqual(tabs.map(n => n.children[0]), ["全部工具", "生活记录", "休闲娱乐", "棋牌对战"], theme);
    const heads = nodes.filter(n => n.attr?.bindtap === "selectCategory" && n.attr.role !== "tab");
    assert.deepEqual(heads.map(n => n.attr["data-category"]), groups, theme);
    const cells = nodes.filter(n => n.attr?.bindtap === "openMedia");
    assert.deepEqual(cells.map(n => n.attr["data-id"]), expected, theme);
    for (const cell of cells) {
      const id = cell.attr["data-id"];
      assert.ok(cell.attr.ariaLabel, id);
      const icon = flat(cell).find(n => native[id] ? n.attr?.class?.split(" ").includes(native[id]) : n.tag === "wx-fb-asset");
      assert.ok(icon, theme + " " + id);
      if (!native[id]) {
        assert.ok(assetSeed[icon.attr.src], id);
        assert.equal(icon.attr.mode, "aspectFit", id);
      }
    }
  }
  page.setData({ holidayCard: { name: "元旦", state: "near", count: 3 } });
  assert.ok(draw("default").some(n => n.children.includes("距元旦还有 3 天")));
  updates.discover({ gomoku: "visible", party: "hidden" });
  const filtered = draw("default");
  assert.ok(!filtered.some(n => n.children.includes("距元旦还有 3 天")));
  const cells = filtered.filter(n => n.attr?.bindtap === "openMedia");
  assert.deepEqual(cells.map(n => n.attr["data-id"]), ["gomoku"]);
  const tap = n => page[n.attr.bindtap]({ currentTarget: { dataset: { id: n.attr["data-id"] } } });
  tap(cells[0]);
  page.onShow();
  tap(draw("winter").find(n => n.attr?.bindtap === "openRecentTool"));
  assert.deepEqual(routes, ["/packages/gomoku/table/index", "/packages/gomoku/table/index?from=recent"]);
  page.onHide();
});

test("节假日卡片保留首页短日期，并为发现页提供完整跨月日期", () => {
  const { getHolidayCard } = require("../utils/holiday-calendar");
  const sample = { years: [{ year: 2027, holidays: [{
    id: "break", name: "假日", startDate: "2027-04-30", endDate: "2027-05-02", makeupDates: ["2027-04-25"],
  }] }] };
  const card = day => getHolidayCard(sample, Date.parse(day + "T12:00:00+08:00"));
  assert.equal(card("2027-04-25").isMakeupDay, true);
  assert.equal(card("2027-04-25").periodLabel, "4 月 30 日–5 月 2 日");
  assert.equal(card("2027-04-25").dateLabel, "4.30–5.2 · 3 天");
  assert.equal(card("2027-04-29").state, "tomorrow");
  assert.equal(card("2027-05-01").count, 2);
  assert.equal(card("2027-05-03").label, "放假安排待公布");
});

test("搜索框先失焦也能点中建议，清空后能继续输入，切走收起建议", () => {
  const page = mount("pages/discover/panel", {});
  page.data.featureEntries = { party: "visible" };
  page.data.searchHints = ["骰子"];
  page.onSearchFocus();
  page.onSearchBlur();
  assert.equal(page.data.searchFocused, true);
  page.applySearchHint({ currentTarget: { dataset: { hint: "骰子" } } });
  assert.equal(page.data.searchResults[0].id, "party");
  assert.equal(page.data.searchFocused, false);
  page.clearSearch();
  assert.equal(page.data.searchFocused, true);
  assert.equal(page.data.searchQuery, "");
  assert.equal(page.data.searchResults.length, 0);
  page.onSearchBlur();
  page.onHide({ tabSwitch: true });
  assert.equal(page.data.searchFocused, false);
  assert.equal(page._blurTimer, null);
});

test("发现分类吸顶只在越界时更新，换分类与查看全部可以连续回到顶部", () => {
  const page = mount("pages/discover/panel", {});
  let observe, disconnected = false;
  page._attached = true;
  page.createIntersectionObserver = () => ({
    relativeToViewport() { return this; },
    observe(selector, callback) { observe = callback; },
    disconnect() { disconnected = true; },
  });
  const changes = [];
  page.setData = patch => {
    if ("categoriesPinned" in patch) changes.push(patch.categoriesPinned);
    Object.assign(page.data, patch);
  };
  page.lifetimes.ready.call(page);
  for (const intersectionRatio of [1, 0, 0, 1]) observe({ intersectionRatio });
  assert.deepEqual(changes, [true, false]);

  const root = require("../utils/tab-page").createTabPage(1);
  const anchors = [];
  root.setData = (patch, done) => { anchors.push(patch.discoverAnchor); done?.(); };
  page.triggerEvent = name => {
    assert.equal(name, "discovertop");
    root.onDiscoverTop();
  };
  page.selectCategory({ currentTarget: { dataset: { category: "board" } } });
  page.showAllTools();
  assert.deepEqual(anchors, ["discover-panel", "", "discover-panel", ""]);
  page.lifetimes.detached.call(page);
  assert.equal(disconnected, true);
});
