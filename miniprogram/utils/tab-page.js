const { bindPageTheme, getInitialPageThemeData } = require("./theme");
const { shareCover } = require("./online-assets");
const { TAB_LIST } = require("./tab-navigation");

// All three public tab routes mount the same view. Bottom taps never replace
// the current WebView, and each visited panel keeps its own scroll position.
function createTabPage(initialTab) {
  return {
    data: {
      ...getInitialPageThemeData(),
      activeTab: initialTab,
      visited: TAB_LIST.map((_, index) => index === initialTab),
      snowPaused: false,
    },

    onLoad() {
      this._themeBinding = bindPageTheme(this, { persistent: true });
      this.syncShareMenu();
    },

    onShow() {
      this._themeBinding.show();
      if (this.pendingTab !== undefined) {
        this.selectTab(this.pendingTab);
        delete this.pendingTab;
      }
      if (this.data.snowPaused) this.setData({ snowPaused: false });
      this.syncTabBar();
    },

    onHide() {
      this._themeBinding.hide();
      if (this.data.isWinter) this.setData({ snowPaused: true });
    },

    onUnload() {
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
      const tab = TAB_LIST[index];
      wx.setNavigationBarTitle({ title: tab.title || tab.text });
      this.syncShareMenu();
    },

    onFestivalScroll(event) {
      if (!this.data.festivalId || this.data.snowMotion === "off") return;
      this.selectComponent("#festival-weather")?.scrollTo(event.detail.scrollTop);
    },

    measureFestival() {
      const tab = this.data.activeTab;
      const panel = this.selectComponent(["#home-panel", "#discover-panel", "#profile-panel"][tab]);
      const weather = this.selectComponent("#festival-weather");
      if (!panel || !weather) return;
      const query = wx.createSelectorQuery().in(panel);
      query.select([".home-page", ".discover-page", ".profile-page"][tab]).boundingClientRect();
      query.selectAll([
        ".festival-scene", ".brand-group", ".account-pill", ".settings-pill", ".quick-btn-wrap",
        ".scene-title", ".scene-tag", ".scene-desc", ".section-title", ".section-note", ".group-title",
        ".group-note", ".avatar", ".identity-copy", ".guest-copy", ".bento-copy", ".feedback-copy",
        ".service-row-copy", ".discover-title", ".discover-desc", ".meetup-copy", ".meetup-add",
        ".discover-headline", ".discover-sub", ".discover-search", ".category-seg", ".recent-pill",
        ".holiday-mini-cal", ".holiday-copy", ".resume-copy", ".resume-button",
      ].join(",")).boundingClientRect();
      query.selectAll([
        ".scene-card", ".holiday-banner", ".profile-card", ".meetup-strip", ".quick-join-bar",
        ".service-row", ".discover-card", ".category-seg", ".recent-section", ".discover-search",
      ].join(",")).boundingClientRect();
      query.exec(([root, masks, cards]) => {
        if (tab === this.data.activeTab && this.selectComponent("#festival-weather") === weather) {
          weather.setLayout(root, masks || [], cards || []);
        }
      });
    },

    onPanelTab(event) {
      this.selectTab(event.detail.index);
    },

    syncShareMenu() {
      const menus = ["shareAppMessage", "shareTimeline"];
      if (this.data.activeTab === 0) wx.showShareMenu?.({ menus });
      else wx.hideShareMenu?.({ menus });
    },

    onShareAppMessage() {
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
