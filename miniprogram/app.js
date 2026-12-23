const updates = require("./utils/app-update");
const { refreshAssets } = require("./utils/online-assets");
const { getAccessToken, getStoredUser, syncAccessToken } = require("./utils/auth");
const entryEvents = require("./utils/entry-events");
const { refreshServerTheme, checkThemeTrial } = require("./utils/theme");

App({
  globalData: {
    launchedAt: null,
  },

  onLaunch() {
    this.globalData.launchedAt = Date.now();
    updates.initUpdates();
    if (wx.onNetworkStatusChange) {
      wx.onNetworkStatusChange(({ isConnected }) => {
        entryEvents.network(isConnected);
        if (isConnected) refreshAssets(true);
      });
    }
    syncAccessToken();
    this.syncAuthState();
  },

  onShow() {
    if (this.backgrounded) {
      this.backgrounded = false;
      syncAccessToken();
      if (this.globalData.accessToken !== getAccessToken()) this.syncAuthState();
    }
    entryEvents.show();
    checkThemeTrial();
    refreshAssets();
    if (refreshServerTheme) refreshServerTheme();
  },

  onHide() {
    this.backgrounded = true;
    updates.hideTab();
    entryEvents.hide();
  },

  syncAuthState() {
    this.globalData.accessToken = getAccessToken();
    this.globalData.user = getStoredUser();
  },
});
