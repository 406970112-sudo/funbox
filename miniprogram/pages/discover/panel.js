const { navigateTo } = require("../../utils/page-entry");
const tabPanel = require("../../utils/tab-panel");
const { getAccessToken } = require("../../utils/auth");
const {
  discoverPath,
  watchHolidayCard,
  recordRecentTool,
  getRecentTools,
  searchTools,
  QUICK_SEARCH_HINTS,
  TOOL_CATALOG,
} = require("../../utils/discover-entries");
const { syncDaysPreview } = require("../../utils/days-left-preview");
const { motionClass } = require("../../utils/ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry, getFeatureEntriesSnapshot } = require("../../utils/feature-entries");
const haptics = require("../../utils/haptics");

const GROUPS = [
  { id: "life", title: "生活记录" },
  { id: "fun", title: "休闲娱乐" },
  { id: "board", title: "棋牌对战" },
];
const CATEGORY_ORDER = ["all", ...GROUPS.map(group => group.id)];
const OVERVIEW_LABELS = { zombie: "僵尸大作战", xiangqi: "中国象棋", threeCard: "炸金花" };

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function patchData(page, next) {
  const current = page.data || {};
  const diff = {};
  let changed = false;
  for (const key of Object.keys(next)) {
    if (!sameValue(current[key], next[key])) {
      diff[key] = next[key];
      changed = true;
    }
  }
  if (changed) page.setData(diff);
}

function listed(id, entries) {
  // 聚会决定器是独立工具，不依赖服务端下发入口。
  return id === "party" ? entries[id] !== "hidden" : ["visible", "maintenance"].includes(entries[id]);
}

// 概览和分类共用目录顺序。按实际可见入口计行，权限变化后不保留空位。
function directoryData(entries) {
  const toolGroups = {};
  let overviewRows = 0;
  let overviewGroups = 0;
  for (const { id } of GROUPS) {
    const items = TOOL_CATALOG.filter(tool => tool.category === id && listed(tool.id, entries))
      .map(({ id, shortLabel, title, icon, desc }) => ({
        id, shortLabel: OVERVIEW_LABELS[id] || shortLabel, ...(icon ? { icon, title, desc } : {}),
      }));
    toolGroups[id] = items.length ? { items } : false;
    if (items.length) {
      overviewGroups++;
      overviewRows += Math.ceil(items.length / 4);
    }
  }
  return { toolGroups, overviewRows, overviewGroups, pairedDates: listed("daysLeft", entries) };
}

function buildInitialDiscoverData() {
  return {
    holidayCard: null,
    daysCard: null,
    pairedDates: false,
    motionClass: "",
    entryState: "loading",
    activeCategory: "all",
    activeCategoryIndex: 0,
    categoriesPinned: false,
    searchQuery: "",
    searchFocused: false,
    searchResults: [],
    searchHints: [],
    recentTools: [],
    featureEntries: {},
    recentFeatureEntries: {},
    groups: GROUPS,
    toolGroups: {},
    overviewRows: 0,
    overviewGroups: 0,
  };
}

Component({
  ...tabPanel,
  data: buildInitialDiscoverData(),

  lifetimes: {
    ...tabPanel.lifetimes,
    ready() {
      if (this.data.themePreview) return;
      // 只在分类栏越过顶部时切换底色，避免逐帧监听滚动。
      if (!this.createIntersectionObserver) return this.setData({ categoriesPinned: true });
      this._categoryObserver = this.createIntersectionObserver({ initialRatio: 1 });
      this._categoryObserver.relativeToViewport().observe(".category-marker", ({ intersectionRatio }) => {
        if (this._attached) patchData(this, { categoriesPinned: intersectionRatio === 0 });
      });
    },
  },

  methods: {
    openThemeSettings() {
      if (!this.data.themePreview) navigateTo(wx, { url: "/pages/theme-settings/index" });
    },

    renderThemePreview() {
      const { entries, entryState } = getFeatureEntriesSnapshot("discover");
      patchData(this, { featureEntries: entries, ...directoryData(entries), entryState, motionClass: motionClass() });
      this.syncRecentTools(getFeatureEntriesSnapshot("recent").entries);
    },

    onLoad() {
      patchData(this, buildInitialDiscoverData());
    },

    onShow() {
      if (!this._stopFeatureEntries || this._entryToken !== getAccessToken() || this.data.entryState === "failed") {
        patchData(this, { motionClass: typeof motionClass === "function" ? motionClass() : "" });
        this.retryEntries();
      } else {
        this.syncHolidayCard(this.data.featureEntries);
        syncDaysPreview(this, this.data.featureEntries.daysLeft === "visible" && this._entryToken);
        this.syncRecentTools(this.data.recentFeatureEntries);
      }
    },

    syncRecentTools(recentFeatureEntries) {
      const recentTools = getRecentTools()
        .filter(tool => listed(tool.id, recentFeatureEntries))
        .map(({ id, shortLabel, icon }) => ({ id, shortLabel: id === "threeCard" ? "炸金花" : shortLabel, ...(icon ? { icon } : {}) }));
      patchData(this, { recentFeatureEntries, recentTools });
    },

    syncHolidayCard(entries) {
      if (this._visible === false || entries.holidays !== "visible") return this.stopHolidayCard();
      if (!this._stopHolidayCard && typeof watchHolidayCard === "function") this._stopHolidayCard = watchHolidayCard(this);
    },

    retryEntries() {
      this.stopFeatureEntries();
      if (typeof watchFeatureEntries !== "function") return;
      this._entryToken = getAccessToken();
      this._stopFeatureEntries = [
        watchFeatureEntries("discover", (featureEntries, source, entryState = "ready") => {
          this.syncHolidayCard(featureEntries);
          syncDaysPreview(this, entryState === "ready" && featureEntries.daysLeft === "visible" && getAccessToken());
          const searchResults = this.data.searchQuery
            ? (typeof searchTools === "function" ? searchTools(this.data.searchQuery, featureEntries) : [])
            : [];
          const searchHints = (QUICK_SEARCH_HINTS || []).filter(hint => searchTools(hint, featureEntries).length);
          patchData(this, { featureEntries, ...directoryData(featureEntries), entryState, searchResults, searchHints });
        }, { tab: true }),
        watchFeatureEntries("recent", entries => this.syncRecentTools(entries), { tab: true }),
      ];
    },

    onHide({ tabSwitch = false } = {}) {
      this.dismissSearchFocus();
      this.stopHolidayCard();
      syncDaysPreview(this, null);
      if (!tabSwitch) this.onPageHidden();
    },

    onUnload() {
      this._categoryObserver?.disconnect();
    },

    onPageHidden() {
      this.stopFeatureEntries();
      patchData(this, {
        featureEntries: {}, recentFeatureEntries: {}, recentTools: [], searchResults: [], searchHints: [],
        toolGroups: {}, overviewRows: 0, overviewGroups: 0, pairedDates: false, entryState: "loading",
      });
    },

    stopHolidayCard() {
      if (this._stopHolidayCard) this._stopHolidayCard();
      this._stopHolidayCard = null;
    },

    stopFeatureEntries() {
      syncDaysPreview(this, null);
      for (const stop of this._stopFeatureEntries || []) stop();
      this._stopFeatureEntries = null;
      this._entryToken = null;
    },

    selectCategory(event) {
      const category = event.currentTarget.dataset.category || "all";
      const idx = CATEGORY_ORDER.indexOf(category);
      if (idx >= 0 && category !== this.data.activeCategory) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.setData({ activeCategory: category, activeCategoryIndex: idx });
        this.triggerEvent?.("discovertop");
      }
    },

    onSearchFocus() {
      if (this._blurTimer) clearTimeout(this._blurTimer);
      this._blurTimer = null;
      patchData(this, { searchFocused: true });
    },

    onSearchBlur() {
      // 点击提示时，原生 input 的 blur 可能早于提示按钮的 tap。
      if (this.data.searchQuery) return this.dismissSearchFocus();
      if (this._blurTimer) clearTimeout(this._blurTimer);
      this._blurTimer = setTimeout(() => this.dismissSearchFocus(), 160);
    },

    dismissSearchFocus() {
      if (this._blurTimer) clearTimeout(this._blurTimer);
      this._blurTimer = null;
      patchData(this, { searchFocused: false });
    },

    onSearchInput(event) {
      const searchQuery = (event && event.detail && event.detail.value) || "";
      const searchResults = typeof searchTools === "function"
        ? searchTools(searchQuery, this.data.featureEntries)
        : [];
      this.setData({ searchQuery, searchResults });
    },

    applySearchHint(event) {
      const hint = (event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.hint) || "";
      if (!this.data.searchHints.includes(hint)) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.dismissSearchFocus();
      this.setData({ searchQuery: hint, searchResults: searchTools(hint, this.data.featureEntries) });
    },

    clearSearch() {
      this.onSearchFocus();
      this.setData({ searchQuery: "", searchResults: [] });
    },

    cancelSearch() {
      this.dismissSearchFocus();
      this.setData({ searchQuery: "", searchResults: [] });
    },

    showAllTools() {
      this.dismissSearchFocus();
      this.setData({ searchQuery: "", searchResults: [], activeCategory: "all", activeCategoryIndex: 0 });
      this.triggerEvent?.("discovertop");
    },

    openRecentTool(event) {
      this.openTool(event.currentTarget.dataset.id, this.data.recentFeatureEntries);
    },

    openTool(id, entries = this.data.featureEntries) {
      if (!TOOL_CATALOG.some(tool => tool.id === id) || !listed(id, entries)) return;
      if (entries[id] && !canOpenFeatureEntry(entries[id])) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      recordRecentTool(id);
      const recent = entries === this.data.recentFeatureEntries && id !== "party";
      navigateTo(wx, { url: discoverPath(id, Boolean(getAccessToken()), recent ? "recent" : "") });
    },

    openMedia(event) { this.openTool(event.currentTarget.dataset.id); },

    openHolidays() { this.openTool("holidays"); },
    openDaysLeft() { this.openTool("daysLeft"); },

    openGiftLedger() { this.openTool("giftLedger"); },

    openNotebook() { this.openTool("notebook"); },

    openMemes() { this.openTool("memes"); },

    openFishing() { this.openTool("fishing"); },
    openPaws() { this.openTool("paws"); },
    openPanda() { this.openTool("panda"); },
    openZombie() { this.openTool("zombie"); },
    openGomoku() { this.openTool("gomoku"); },
    openXiangqi() { this.openTool("xiangqi"); },
    openJunqi() { this.openTool("junqi"); },
    openBattle() { this.openTool("threeCard"); },
    openHoldem() { this.openTool("holdem"); },
    openSichuan() { this.openTool("sichuan"); },
    openSangong() { this.openTool("sangong"); },
    openJoker() { this.openTool("joker"); },
    openMeetups() { this.openTool("meetups"); },

    openParty() { this.openTool("party"); },
  },
});
