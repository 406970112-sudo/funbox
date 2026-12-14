const { getAccessToken } = require("../../utils/auth");
const { discoverPath, getCachedHolidayCard, watchHolidayCard, recordRecentTool, getRecentTools, TOOL_CATALOG } = require("../../utils/discover-entries");
const { motionClass } = require("../../utils/ui-motion");
const { getFeatureEntriesSnapshot, watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const { bindPageTheme, getInitialPageThemeData } = require("../../utils/theme");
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
    notes: featureEntries.notebook !== "hidden",
    fun: featureEntries.meetups === "visible" || featureEntries.meetups === "maintenance" || featureEntries.memes !== "hidden" || featureEntries.party !== "hidden",
  };
}

function buildInitialDiscoverData() {
  const theme = safeCall(getInitialPageThemeData, { themeClass: "", isWinter: false, snowMotion: "full" });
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
    themeClass: theme.themeClass || "",
    isWinter: Boolean(theme.isWinter),
    snowMotion: theme.snowMotion || "full",
    snowPaused: false,
    entryState: ready ? "ready" : "loading",
    activeCategory: "all",
    activeCategoryIndex: 0,
    recentTools,
    featureEntries,
    recentFeatureEntries,
    toolGroups: ready ? buildToolGroups(featureEntries) : { life: false, notes: false, fun: false },
  };
}

Page({
  data: buildInitialDiscoverData(),

  onLoad() {
    patchData(this, buildInitialDiscoverData());
    this.ensureThemeBinding();
  },

  ensureThemeBinding() {
    if (!this._themeBinding && typeof bindPageTheme === "function") {
      this._themeBinding = bindPageTheme(this, { tabIndex: 1, persistent: true });
    }
  },

  onShow() {
    patchData(this, {
      motionClass: typeof motionClass === "function" ? motionClass() : "",
      snowPaused: false,
    });
    this.stopHolidayCard();
    this._stopHolidayCard = typeof watchHolidayCard === "function" ? watchHolidayCard(this) : null;
    if (this._themeBinding) {
      this._themeBinding.show();
    } else {
      this.ensureThemeBinding();
    }
    this.retryEntries();
  },

  retryEntries() {
    this.stopFeatureEntries();
    if (typeof watchFeatureEntries !== "function") return;
    this._stopFeatureEntries = [
      watchFeatureEntries("discover", (featureEntries, source, entryState = "ready") => {
        patchData(this, { featureEntries, toolGroups: buildToolGroups(featureEntries), entryState });
      }),
      watchFeatureEntries("recent", recentFeatureEntries => {
        const recentTools = getRecentTools().filter(tool => recentFeatureEntries[tool.id] !== "hidden");
        patchData(this, { recentFeatureEntries, recentTools });
      }),
    ];
  },

  onHide() {
    this.stopHolidayCard();
    if (this._themeBinding) this._themeBinding.hide();
    if (this.data.isWinter && !this.data.snowPaused) this.setData({ snowPaused: true });
    this.stopFeatureEntries();
  },

  onUnload() {
    this.onHide();
    if (this._themeBinding) {
      this._themeBinding.stop();
      this._themeBinding = null;
    }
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

  openRecentTool(event) {
    this.openTool(event.currentTarget.dataset.id, this.data.recentFeatureEntries);
  },

  openTool(id, entries = this.data.featureEntries) {
    if (!TOOL_CATALOG.some(tool => tool.id === id) || !canOpenFeatureEntry(entries[id])) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    recordRecentTool(id);
    wx.navigateTo({ url: discoverPath(id, id === "notebook" && Boolean(getAccessToken())) });
  },

  openHolidays() { this.openTool("holidays"); },

  openNotebook() { this.openTool("notebook"); },

  openMemes() { this.openTool("memes"); },

  openMeetups() { this.openTool("meetups"); },

  openParty() { this.openTool("party"); },
});
