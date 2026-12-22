const { returnToTab } = require("./utils/tab-navigation");
const updates = require("./utils/app-update");
const { refreshAssets } = require("./utils/online-assets");
const { getAccessToken, getStoredUser } = require("./utils/auth");
const { watchFeatureAccess } = require("./utils/feature-entries");
const { refreshServerTheme, checkThemeTrial } = require("./utils/theme");

const SHARED_FEATURE_ROUTES = [
  ["packages/gift-ledger/", "gift-ledger"],
  ["packages/notebook/", "notebook"],
  ["packages/meme/", "memes"],
  ["packages/discover/holidays/", "holidays"],
  ["packages/meetups/", "meetups"],
  ["packages/zombie/", "zombie"],
  ["packages/gomoku/", "gomoku"],
  ["packages/xiangqi/", "xiangqi"],
  ["packages/three-card/holdem/", "holdem"],
  ["packages/three-card/table/", "three-card"],
];

function currentRoute() {
  if (typeof getCurrentPages !== "function") return "";
  const pages = getCurrentPages();
  return pages.length ? pages[pages.length - 1].route : "";
}

App({
  globalData: {
    launchedAt: null,
  },

  onLaunch() {
    this.globalData.launchedAt = Date.now();
    updates.initUpdates();
    if (wx.onNetworkStatusChange) {
      wx.onNetworkStatusChange(({ isConnected }) => { if (isConnected) refreshAssets(true); });
    }
    this.globalData.accessToken = getAccessToken();
    this.globalData.user = getStoredUser();
    if (refreshServerTheme) refreshServerTheme();
  },

  onShow(options = {}) {
    this.stopFeatureWatcher();
    checkThemeTrial();
    refreshAssets();
    if (refreshServerTheme) refreshServerTheme();
    const candidates = [options.path, currentRoute()].filter(Boolean).map(path => path.replace(/^\//, ""));
    const match = SHARED_FEATURE_ROUTES.find(([prefix]) => candidates.some(path => path.startsWith(prefix)));
    if (!match) return;
    const [prefix, feature] = match;
    const path = candidates.find(route => route.startsWith(prefix));
    this.stopFeatureAccess = watchFeatureAccess(feature, (access, source) => {
      // The page handles hidden entries, including audience restrictions.
      // Only maintenance needs a separate launch notification.
      if (access !== "maintenance" || source !== "live") return;
      const shown = currentRoute();
      if (shown && shown !== path) return;
      returnToTab("/pages/index/index", () => wx.showToast({
        title: "该功能维护中",
        icon: "none",
      }));
    });
  },

  onHide() {
    updates.hideTab();
    this.stopFeatureWatcher();
  },

  stopFeatureWatcher() {
    if (this.stopFeatureAccess) this.stopFeatureAccess();
    this.stopFeatureAccess = null;
  },

  syncAuthState() {
    this.globalData.accessToken = getAccessToken();
    this.globalData.user = getStoredUser();
  },
});
