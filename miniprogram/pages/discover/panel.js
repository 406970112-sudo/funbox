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
const { motionClass } = require("../../utils/ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const haptics = require("../../utils/haptics");

const CATEGORY_ORDER = ["all", "life", "notes", "fun"];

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
    life: ["visible", "maintenance"].includes(featureEntries.holidays),
    notes: [featureEntries.notebook, featureEntries.giftLedger].some(status => ["visible", "maintenance"].includes(status)),
    fun: ["zombie", "xiangqi", "gomoku", "threeCard", "holdem", "meetups"]
      .some(id => ["visible", "maintenance"].includes(featureEntries[id])) ||
      featureEntries.memes !== "hidden" || featureEntries.party !== "hidden",
  };
}

function buildInitialDiscoverData() {
  return {
    holidayCard: null,
    motionClass: "",
    entryState: "loading",
    activeCategory: "all",
    activeCategoryIndex: 0,
    searchQuery: "",
    searchResults: [],
    searchHints: [],
    recentTools: [],
    featureEntries: {},
    recentFeatureEntries: {},
    toolGroups: { life: false, notes: false, fun: false },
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
      if (!this._stopFeatureEntries || this._entryToken !== getAccessToken() || this.data.entryState === "failed") {
        patchData(this, { motionClass: typeof motionClass === "function" ? motionClass() : "" });
        this.retryEntries();
      } else {
        this.syncHolidayCard(this.data.featureEntries);
      }
    },

    syncHolidayCard(entries) {
      if (this._visible === false || entries.holidays !== "visible") return this.stopHolidayCard();
      if (!this._stopHolidayCard && typeof watchHolidayCard === "function") this._stopHolidayCard = watchHolidayCard(this);
    },

    retryEntries() {
      this.stopFeatureEntries();
      if (typeof watchFeatureEntries !== "function") return;
      this._entryToken = getAccessToken();
      const recent = getRecentTools();
      this._stopFeatureEntries = [
        watchFeatureEntries("discover", (featureEntries, source, entryState = "ready") => {
          this.syncHolidayCard(featureEntries);
          const searchResults = this.data.searchQuery
            ? (typeof searchTools === "function" ? searchTools(this.data.searchQuery, featureEntries) : [])
            : [];
          const searchHints = (QUICK_SEARCH_HINTS || []).filter(hint => searchTools(hint, featureEntries).length);
          patchData(this, { featureEntries, toolGroups: buildToolGroups(featureEntries), entryState, searchResults, searchHints });
        }, { tab: true }),
        watchFeatureEntries("recent", recentFeatureEntries => {
          const recentTools = recent.filter(tool => tool.id === "party" || ["visible", "maintenance"].includes(recentFeatureEntries[tool.id]));
          patchData(this, { recentFeatureEntries, recentTools });
        }, { tab: true }),
      ];
    },

    onHide({ tabSwitch = false } = {}) {
      this.stopHolidayCard();
      if (!tabSwitch) this.onPageHidden();
    },

    onPageHidden() {
      this.stopFeatureEntries();
      patchData(this, {
        featureEntries: {}, recentFeatureEntries: {}, recentTools: [], searchResults: [], searchHints: [],
        toolGroups: { life: false, notes: false, fun: false }, entryState: "loading",
      });
    },

    stopHolidayCard() {
      if (this._stopHolidayCard) this._stopHolidayCard();
      this._stopHolidayCard = null;
    },

    stopFeatureEntries() {
      for (const stop of this._stopFeatureEntries || []) stop();
      this._stopFeatureEntries = null;
      this._entryToken = null;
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
      if (!TOOL_CATALOG.some(tool => tool.id === id) || (id !== "party" && !canOpenFeatureEntry(entries[id]))) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      recordRecentTool(id);
      const recent = entries === this.data.recentFeatureEntries && ["zombie", "gomoku", "xiangqi", "holdem", "threeCard", "meetups", "notebook", "giftLedger", "memes", "holidays"].includes(id);
      navigateTo(wx, { url: discoverPath(id, Boolean(getAccessToken()), recent ? "recent" : "") });
    },

    openHolidays() { this.openTool("holidays"); },

    openGiftLedger() { this.openTool("giftLedger"); },

    openNotebook() { this.openTool("notebook"); },

    openMemes() { this.openTool("memes"); },

    openZombie() { this.openTool("zombie"); },
    openGomoku() { this.openTool("gomoku"); },
    openXiangqi() { this.openTool("xiangqi"); },
    openBattle() { this.openTool("threeCard"); },
    openHoldem() { this.openTool("holdem"); },
    openMeetups() { this.openTool("meetups"); },

    openParty() { this.openTool("party"); },
  },
});
