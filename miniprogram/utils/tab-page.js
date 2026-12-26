const { getAccessToken } = require("./auth");
const { rewardSharePath } = require("./share-invite");
const { bindPageTheme, getInitialPageThemeData, watchTrialSeconds, endThemeTrial } = require("./theme");
const { shareCover, assetUrl } = require("./online-assets");
const { TAB_LIST } = require("./tab-navigation");
const { openThemeDetail } = require("./theme-store");
const updates = require("./app-update");
const entryEvents = require("./entry-events");

// All three public tab routes mount the same view. Bottom taps never replace
// the current WebView, and each visited panel keeps its own scroll position.
function createTabPage(initialTab) {
  return {
    data: {
      ...getInitialPageThemeData(),
      activeTab: initialTab,
      discoverAnchor: "",
      visited: TAB_LIST.map((_, index) => index === initialTab),
      snowPaused: false,
      trialId: "",
      trialSeconds: 0,
    },

    onLoad() {
      this._themeBinding = bindPageTheme(this, {
        persistent: true,
        onChange: state => {
          if (this._shown) this.syncTrialClock(state);
        },
      });
      this.syncShareMenu();
    },

    onShow() {
      this._shown = true;
      this._themeBinding.show();
      if (this.pendingTab !== undefined) {
        this.selectTab(this.pendingTab);
        delete this.pendingTab;
      }
      if (this.data.snowPaused) this.setData({ snowPaused: false });
      this.syncTabBar();
      updates.showTab(this);
    },

    onReady() {
      updates.offerUpdate();
    },

    onHide() {
      this._shown = false;
      this._stopTrialClock?.();
      updates.hideTab(this);
      this._themeBinding.hide();
      if (this.data.isWinter) this.setData({ snowPaused: true });
    },

    onUnload() {
      this._stopTrialClock?.();
      updates.hideTab(this);
      this._themeBinding.stop();
    },

    syncTabBar() {
      const bar = this.getTabBar();
      if (bar) bar.syncState({ selected: this.data.activeTab });
    },

    selectTab(index) {
      if (!Number.isInteger(index) || !TAB_LIST[index] || index === this.data.activeTab) return;
      const patch = { activeTab: index };
      if (!this.data.visited[index]) patch.visited = this.data.visited.map((seen, i) => seen || i === index);
      this.setData(patch);
      this.syncTabBar();
      entryEvents.onTabSwitch();
      const tab = TAB_LIST[index];
      wx.setNavigationBarTitle({ title: tab.title || tab.text });
      this.syncShareMenu();
      updates.offerUpdate();
    },

    onPanelTab(event) {
      this.selectTab(event.detail.index);
    },

    onDiscoverTop() {
      this.setData({ discoverAnchor: "discover-panel" }, () => this.setData({ discoverAnchor: "" }));
    },

    syncTrialClock({ trialId, trialUntil }) {
      this._stopTrialClock?.();
      this._stopTrialClock = watchTrialSeconds(trialUntil, trialSeconds => {
        if (this.data.trialId !== trialId) this.setData({ trialId, trialSeconds });
        else if (this.data.trialSeconds !== trialSeconds) this.setData({ trialSeconds });
      });
    },

    restoreTheme() {
      if (this.data.trialId) endThemeTrial();
    },

    openTrialDetail() {
      if (this.data.trialId) openThemeDetail(this.data.trialId);
    },

    syncShareMenu() {
      const menus = ["shareAppMessage", "shareTimeline"];
      if (this.data.activeTab === 0) wx.showShareMenu?.({ menus });
      else wx.hideShareMenu?.({ menus });
    },

    onShareAppMessage(event) {
      const path = event?.from === "button" && rewardSharePath(event, getAccessToken());
      if (path) {
        return { title: "好用的工具，分你一盒", path, imageUrl: assetUrl("share-rewards/cover.png") };
      }
      return {
        title: "你的功能盒 · 相聚记分，日常顺手的小工具箱",
        path: "/pages/index/index",
        imageUrl: shareCover("home"),
      };
    },

    onShareTimeline() {
      return {
        title: "你的功能盒 · 相聚记分，日常顺手的小工具箱",
        query: "",
        imageUrl: shareCover("home"),
      };
    },
  };
}

module.exports = { createTabPage };
