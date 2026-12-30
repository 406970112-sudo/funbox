const { navigateTo } = require("../../../utils/page-entry");
const { withTemplate } = require("../../../utils/template-host");
const { getInitialPageThemeData, bindPageTheme } = require("../../../utils/theme");
const { syncDaysPreview } = require("../../../utils/days-left-preview");
const { getAccessToken } = require("../../../utils/auth");
const { discoverPath, recordRecentTool, watchHolidayCard, isToolListed, TOOL_CATALOG } = require("../../../utils/discover-entries");
const { getInteractionPreferences, motionClass } = require("../../../utils/ui-motion");
const { watchFeatureEntries, canOpenFeatureEntry } = require("../../../utils/feature-entries");

Page(withTemplate("tools.directory", {
  data: {
    mediaTools: TOOL_CATALOG.filter(item => item.icon),
    ...getInitialPageThemeData(), holidayCard: null, daysCard: null, reduceMotion: false, featureEntries: {}, entryState: "loading", activeCategory: "all" },

  onShow() {
    if (this.themeBinding) this.themeBinding.show();
    else this.themeBinding = bindPageTheme(this, { persistent: true });
    const prefs = getInteractionPreferences();
    this.setData({ motionClass: motionClass(prefs), reduceMotion: prefs.motion !== "full" });
    this.stopWatching();
    this.retryEntries();
  },

  retryEntries() {
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopFeatureEntries = watchFeatureEntries("discover", (featureEntries, source, entryState) => {
      syncDaysPreview(this, entryState === "ready" && featureEntries.daysLeft === "visible" && getAccessToken());
      if (featureEntries.holidays === "visible") {
        if (!this._stopHolidayCard) this._stopHolidayCard = watchHolidayCard(this);
      } else if (this._stopHolidayCard) {
        this._stopHolidayCard();
        this._stopHolidayCard = null;
      }
      const toolsEmpty = !TOOL_CATALOG.some(tool => isToolListed(tool.id, featureEntries));
      this.setData({ featureEntries, entryState, toolsEmpty });
    });
  },

  onHide() {
    this.themeBinding?.hide();
    this.stopWatching();
    this.setData({ featureEntries: {}, entryState: "loading" });
  },

  onUnload() { if (this.themeBinding) this.themeBinding.stop(); this.stopWatching(); },

  stopWatching() {
    syncDaysPreview(this, null);
    if (this._stopHolidayCard) this._stopHolidayCard();
    if (this._stopFeatureEntries) this._stopFeatureEntries();
    this._stopHolidayCard = null;
    this._stopFeatureEntries = null;
  },

  openTool(id) {
    const status = this.data.featureEntries[id];
    if (!canOpenFeatureEntry(status)) return;
    if (["daysLeft", "party", "fishing", "paws", "panda", "hotstreet", "zombie", "junqi", "sichuan", "sangong", "joker"].includes(id)) recordRecentTool(id);
    navigateTo(wx, { url: discoverPath(id, Boolean(getAccessToken())) });
  },

  openGiftLedger() { this.openTool("giftLedger"); },

  openNotebook() { this.openTool("notebook"); },

  openMedia(event) {
    const { id } = event.currentTarget.dataset;
    if (this.data.featureEntries[id] === "visible") recordRecentTool(id);
    this.openTool(id);
  },

  openMemes() { this.openTool("memes"); },

  openFishing() { this.openTool("fishing"); },
  openPaws() { this.openTool("paws"); },
  openPanda() { this.openTool("panda"); },
  openHotstreet() { this.openTool("hotstreet"); },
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

  openHolidays() { this.openTool("holidays"); },
  openDaysLeft() { this.openTool("daysLeft"); },
}));
