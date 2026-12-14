const { getAccessToken } = require("../../utils/auth");
const { discoverPath, watchHolidayCard, recordRecentTool, getRecentTools, TOOL_CATALOG } = require("../../utils/discover-entries");
const { motionClass } = require("../../utils/ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry } = require("../../utils/feature-entries");
const { bindPageTheme } = require("../../utils/theme");
const haptics = require("../../utils/haptics");

const CATEGORY_ORDER = ["all", "life", "notes", "fun"];

Page({
  data: {
    holidayCard: null,
    motionClass: "",
    themeClass: "",
    isWinter: false,
    snowMotion: "full",
    entryState: "loading",
    activeCategory: "all",
    activeCategoryIndex: 0,
    recentTools: [],
    featureEntries: {},
    recentFeatureEntries: {},
    toolGroups: { life: false, notes: false, fun: false },
  },

  onShow() {
    this.setData({
      motionClass: motionClass(),
    });
    this.stopHolidayCard();
    this._stopHolidayCard = watchHolidayCard(this);
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = typeof bindPageTheme === "function" ? bindPageTheme(this, { tabIndex: 1 }) : null;
    this.retryEntries();
  },

  retryEntries() {
    this.stopFeatureEntries();
    this._stopFeatureEntries = [
      watchFeatureEntries("discover", (featureEntries, source, entryState = "ready") => {
        const toolGroups = {
          life: featureEntries.holidays !== "hidden",
          notes: featureEntries.notebook !== "hidden",
          fun: featureEntries.memes !== "hidden" || featureEntries.party !== "hidden",
        };
        this.setData({ featureEntries, toolGroups, entryState });
      }),
      watchFeatureEntries("recent", recentFeatureEntries => {
        const recentTools = getRecentTools().filter(tool => recentFeatureEntries[tool.id] !== "hidden");
        this.setData({ recentFeatureEntries, recentTools });
      }),
    ];
  },

  onHide() {
    this.stopHolidayCard();
    if (this._stopTheme) this._stopTheme();
    this._stopTheme = null;
    this.stopFeatureEntries();
  },

  onUnload() { this.onHide(); },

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

  openParty() { this.openTool("party"); },
});
