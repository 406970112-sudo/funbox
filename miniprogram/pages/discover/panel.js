const tabPanel = require("../../utils/tab-panel");
const { getAccessToken } = require("../../utils/auth");
const {
  discoverPath,
  getCachedHolidayCard,
  watchHolidayCard,
  recordRecentTool,
  getRecentTools,
  searchTools,
  QUICK_SEARCH_HINTS,
  TOOL_CATALOG,
} = require("../../utils/discover-entries");
const { motionClass } = require("../../utils/ui-motion");
const { getFeatureEntriesSnapshot, watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const haptics = require("../../utils/haptics");

const CATEGORY_ORDER = ["all", "life", "notes", "fun"];

function safeCall(fn, fallback) {
  if (typeof fn !== "function") return fallback;
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch (error) {
    return fallback;
  }
}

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

function buildToolGroups(featureEntries) {
  return {
    life: featureEntries.holidays !== "hidden",
    notes: featureEntries.notebook !== "hidden" || ["visible", "maintenance"].includes(featureEntries.giftLedger),
    fun: ["visible", "maintenance"].includes(featureEntries.xiangqi) || ["visible", "maintenance"].includes(featureEntries.gomoku) || ["visible", "maintenance"].includes(featureEntries.threeCard) || ["visible", "maintenance"].includes(featureEntries.holdem) || featureEntries.meetups === "visible" || featureEntries.meetups === "maintenance" || featureEntries.memes !== "hidden" || featureEntries.party !== "hidden",
  };
}

function buildInitialDiscoverData() {
  const discoverSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("discover"), null)
    : null;
  const recentSnapshot = typeof getFeatureEntriesSnapshot === "function"
    ? safeCall(() => getFeatureEntriesSnapshot("recent"), null)
    : null;
  const ready = discoverSnapshot && discoverSnapshot.entryState === "ready";
  const featureEntries = ready ? discoverSnapshot.entries : {};
  const recentFeatureEntries = recentSnapshot && recentSnapshot.entryState === "ready" ? recentSnapshot.entries : {};
  const recentTools = recentSnapshot && recentSnapshot.entryState === "ready"
    ? safeCall(getRecentTools, []).filter(tool => recentFeatureEntries[tool.id] !== "hidden")
    : [];
  return {
    holidayCard: safeCall(getCachedHolidayCard, null),
    motionClass: safeCall(motionClass, ""),
    entryState: ready ? "ready" : "loading",
    activeCategory: "all",
    activeCategoryIndex: 0,
    searchQuery: "",
    searchResults: [],
    searchHints: QUICK_SEARCH_HINTS || [],
    recentTools,
    featureEntries,
    recentFeatureEntries,
    toolGroups: ready ? buildToolGroups(featureEntries) : { life: false, notes: false, fun: false },
  };
}

Component({
  ...tabPanel,
  data: buildInitialDiscoverData(),

  methods: {
    onLoad() {
      patchData(this, buildInitialDiscoverData());
    },

    onShow() {
      patchData(this, {
        motionClass: typeof motionClass === "function" ? motionClass() : "",
      });
      this.stopHolidayCard();
      this._stopHolidayCard = typeof watchHolidayCard === "function" ? watchHolidayCard(this) : null;
      this.retryEntries();
    },

    retryEntries() {
      this.stopFeatureEntries();
      if (typeof watchFeatureEntries !== "function") return;
      this._stopFeatureEntries = [
        watchFeatureEntries("discover", (featureEntries, source, entryState = "ready") => {
          const searchResults = this.data.searchQuery
            ? (typeof searchTools === "function" ? searchTools(this.data.searchQuery, featureEntries) : [])
            : [];
          patchData(this, { featureEntries, toolGroups: buildToolGroups(featureEntries), entryState, searchResults });
        }),
        watchFeatureEntries("recent", recentFeatureEntries => {
          const recentTools = getRecentTools().filter(tool => recentFeatureEntries[tool.id] !== "hidden");
          patchData(this, { recentFeatureEntries, recentTools });
        }),
      ];
    },

    onHide() {
      this.stopHolidayCard();
      this.stopFeatureEntries();
    },

    stopHolidayCard() {
      if (this._stopHolidayCard) this._stopHolidayCard();
      this._stopHolidayCard = null;
    },

    stopFeatureEntries() {
      for (const stop of this._stopFeatureEntries || []) stop();
      this._stopFeatureEntries = [];
    },

    selectCategory(event) {
      const category = event.currentTarget.dataset.category || "all";
      if (category !== this.data.activeCategory) {
        if (haptics && haptics.tapLight) haptics.tapLight();
        const idx = Math.max(0, CATEGORY_ORDER.indexOf(category));
        this.setData({ activeCategory: category, activeCategoryIndex: idx });
      }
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
      if (!hint) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      const searchResults = typeof searchTools === "function"
        ? searchTools(hint, this.data.featureEntries)
        : [];
      this.setData({ searchQuery: hint, searchResults });
    },

    clearSearch() {
      if (!this.data.searchQuery) return;
      this.setData({ searchQuery: "", searchResults: [] });
    },

    openRecentTool(event) {
      this.openTool(event.currentTarget.dataset.id, this.data.recentFeatureEntries);
    },

    openTool(id, entries = this.data.featureEntries) {
      if (!TOOL_CATALOG.some(tool => tool.id === id) || !canOpenFeatureEntry(entries[id])) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      recordRecentTool(id);
      const recent = entries === this.data.recentFeatureEntries && ["gomoku", "xiangqi", "holdem", "threeCard", "meetups", "notebook", "giftLedger", "memes", "holidays"].includes(id);
      wx.navigateTo({ url: discoverPath(id, Boolean(getAccessToken()), recent ? "recent" : "") });
    },

    openHolidays() { this.openTool("holidays"); },

    openGiftLedger() { this.openTool("giftLedger"); },

    openNotebook() { this.openTool("notebook"); },

    openMemes() { this.openTool("memes"); },

    openGomoku() { this.openTool("gomoku"); },
    openXiangqi() { this.openTool("xiangqi"); },
    openBattle() { this.openTool("threeCard"); },
    openHoldem() { this.openTool("holdem"); },
    openMeetups() { this.openTool("meetups"); },

    openParty() { this.openTool("party"); },
  },
});
