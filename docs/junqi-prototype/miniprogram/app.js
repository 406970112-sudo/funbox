const { refreshAssets } = require("./utils/online-assets");

App({
  onLaunch() {
    wx.onNetworkStatusChange(({ isConnected }) => {
      if (isConnected) refreshAssets(true);
    });
  },
  onShow() { refreshAssets(); },
});
