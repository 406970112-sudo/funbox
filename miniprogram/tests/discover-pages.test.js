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
    Component: ({ data, methods }) => { definition = { data, ...methods }; },
    Page: value => { definition = value; },
    wx: platform,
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
  page.data.featureEntries = { holidays: "visible", notebook: "visible", memes: "visible" };
  page.openHolidays();
  page.openNotebook();
  token = "account-token";
  page.openNotebook();
  page.openMemes();
  page.openParty();
  assert.deepEqual(routes.map(decodeURIComponent), [
    "/packages/discover/holidays/index",
    "/pages/auth/index?mode=login&returnTo=/packages/notebook/index/index",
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

test("僵尸大作战按入口策略开放首页、发现、搜索和最近使用", t => {
  const routes = [], toasts = [], storage = new Map();
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    navigateTo: ({ url }) => routes.push(url),
    showToast: ({ title }) => toasts.push(title),
  };
  t.after(() => { delete global.wx; });
  const { getRecentTools, searchTools } = require("../utils/discover-entries");
  const route = "/packages/zombie/game/index";
  const entry = require("../utils/template-catalog").find(p => p.key === "game.zombie");
  assert.equal("/" + entry.route, route);
  assert.equal(entry.feature, "zombie");
  assert.deepEqual(entry.positions, ["discover", "home", "recent"]);
  const home = mount("pages/index/panel", wx);
  const discover = mount("pages/discover/panel", wx);
  const directory = mount("packages/discover/index/index", wx);
  for (const page of [home, discover, directory]) {
    for (const status of [undefined, "hidden", "maintenance"]) {
      page.data.featureEntries = { zombie: status };
      if (page === home) {
        page.data.homePinnedCards = [{ id: "zombie", battle: true }];
        page.openHomeCard({ currentTarget: { dataset: { id: "zombie" } } });
      } else page.openZombie();
    }
  }
  assert.deepEqual(routes, []);
  assert.equal(toasts.length, 3);
  assert.deepEqual(getRecentTools(), []);
  for (const page of [home, discover, directory]) {
    page.data.featureEntries = { zombie: "visible" };
    if (page === home) page.openHomeCard({ currentTarget: { dataset: { id: "zombie" } } });
    else page.openZombie();
  }
  assert.deepEqual(getRecentTools().map(t => t.id), ["zombie"]);
  const recent = { currentTarget: { dataset: { id: "zombie" } } };
  discover.data.recentFeatureEntries = { zombie: "hidden" };
  discover.openRecentTool(recent);
  discover.data.recentFeatureEntries = { zombie: "visible" };
  discover.openRecentTool(recent);
  assert.deepEqual(routes, [route + "?from=home", route, route, route + "?from=recent"]);
  for (const query of ["丧尸", "肉鸽", "僵尸大作战", "单人出击", "AI 陪练"]) {
    assert.deepEqual(searchTools(query, { zombie: "hidden" }), []);
    assert.deepEqual(searchTools(query, { zombie: "visible" }).map(t => t.id), ["zombie"]);
  }
  const catalog = require("../packages/admin/features/catalog");
  const view = catalog.entryView({ id: entry.feature, name: entry.title, enabled: true,
    placements: entry.positions, visiblePlacements: entry.positions });
  assert.equal(view.group, "games");
  assert.equal(view.icon, "zombie/entry.png");
  assert.equal(view.local, false);
  assert.equal(view.visibleCount, 3);
});

test("发现权限撤回会同步移除搜索结果、搜索提示、最近使用，独立工具仍可进入", t => {
  global.wx = { getStorageSync: () => ["notebook", "party"] };
  t.after(() => { delete global.wx; });
  const updates = {};
  const routes = [];
  const page = mount("pages/discover/panel", { navigateTo: ({ url }) => routes.push(url) }, {
    "../../utils/feature-entries": {
      ...require("../utils/feature-entries"),
      watchFeatureEntries(placement, update) {
        updates[placement] = update;
        update({ notebook: "visible" }, "live", "ready");
        return () => {};
      },
    },
  });
  page.onShow();
  page.onSearchInput({ detail: { value: "清单" } });
  assert.deepEqual(page.data.searchResults.map(tool => tool.id), ["notebook"]);
  assert.ok(page.data.searchHints.includes("清单"));
  assert.deepEqual(page.data.recentTools.map(tool => tool.id), ["notebook", "party"]);
  updates.discover({ notebook: "hidden" }, "live", "ready");
  updates.recent({ notebook: "hidden" }, "live", "ready");
  assert.equal(page.data.searchResults.length, 0);
  assert.ok(!page.data.searchHints.includes("清单"));
  assert.deepEqual(page.data.recentTools.map(tool => tool.id), ["party"]);
  page.openRecentTool({ currentTarget: { dataset: { id: "notebook" } } });
  page.openNotebook();
  page.openParty();
  assert.deepEqual(routes, ["/packages/discover/party/index"]);
});
