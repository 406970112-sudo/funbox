const { navigateTo } = require("./page-entry");
const { startThemeTrial } = require("./theme");
const { returnToTab } = require("./tab-navigation");

function supportsPay() {
  if (typeof wx.requestVirtualPayment !== "function") return false;
  const info = wx.getDeviceInfo ? wx.getDeviceInfo() : wx.getSystemInfoSync();
  // Apple IAP requires at least 100 fen. There is no alternate price.
  return Boolean(info.platform && !/ios|ipad|mac/i.test(info.platform));
}

function tryOnHome(id) {
  if (!startThemeTrial(id)) return;
  returnToTab("/pages/index/index", () => {
    wx.showToast({ title: "试用 1 分钟后自动恢复", icon: "none" });
  });
}

function openThemeDetail(id) {
  navigateTo(wx, { url: "/packages/points/index?view=detail&id=" + encodeURIComponent(id) });
}

module.exports = { supportsPay, tryOnHome, openThemeDetail };
