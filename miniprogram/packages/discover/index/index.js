const { withTemplate } = require("../../../utils/template-host");
const { getInitialPageThemeData, bindPageTheme } = require("../../../utils/theme");
const { getAccessToken } = require("../../../utils/auth");
const { discoverPath, recordRecentTool, watchHolidayCard } = require("../../../utils/discover-entries");
const { reduceMotionEnabled, motionClass } = require("../../../utils/ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry } = require("../../../utils/feature-entries");

Page(withTemplate("tools.directory", {
  data: { ...getInitialPageThemeData(), holidayCard: null, reduceMotion: false, featureEntries: {}, entryState: "loading", activeCategory: "all" },

  onShow() {
    if (this.themeBinding) this.themeBinding.show();
    else this.themeBinding = bindPageTheme(this, { persistent: true });
    this.setData({ motionClass: motionClass(), reduceMotion: reduceMotionEnabled() });
    this.stopWatching();
    this._stopHolidayCard = watchHolidayCard(this);
    this.retryEntries();
  },

  retryEntries() {
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopFeatureEntries = watchFeatureEntries("discover", (featureEntries, source, entryState) => {
      this.setData({ featureEntries, entryState });
    });
  },

  onHide() { if (this.themeBinding) this.themeBinding.hide(); this.stopWatching(); },

  onUnload() { if (this.themeBinding) this.themeBinding.stop(); this.stopWatching(); },

  stopWatching() {
    if (this._stopHolidayCard) this._stopHolidayCard();
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopHolidayCard = null;
    this._stopFeatureEntries = null;
  },

  openTool(id) {
    const status = this.data.featureEntries[id];
    if ((id === "zombie" && !status) || !canOpenFeatureEntry(status)) return;
    if (id === "zombie") recordRecentTool(id);
    wx.navigateTo({ url: discoverPath(id, Boolean(getAccessToken())) });
  },

  openGiftLedger() { this.openTool("giftLedger"); },

  openNotebook() { this.openTool("notebook"); },

  openMemes() { this.openTool("memes"); },

  openZombie() { this.openTool("zombie"); },
  openGomoku() { this.openTool("gomoku"); },
  openXiangqi() { this.openTool("xiangqi"); },
  openBattle() { this.openTool("threeCard"); },
  openHoldem() { this.openTool("holdem"); },
  openMeetups() { this.openTool("meetups"); },

  openHolidays() { this.openTool("holidays"); },
}));
