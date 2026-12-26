const TAB_LIST = [
  {
    pagePath: "/pages/index/index",
    text: "首页",
    title: "你的功能盒",
    iconPath: "icons/tab-home.png",
    selectedIconPath: "icons/tab-home-active.png",
  },
  {
    pagePath: "/pages/discover/index",
    text: "发现",
    iconPath: "icons/tab-discover.png",
    selectedIconPath: "icons/tab-discover-active.png",
  },
  {
    pagePath: "/pages/profile/index",
    text: "我的",
    iconPath: "icons/tab-profile.png",
    selectedIconPath: "icons/tab-profile-active.png",
  },
];

// A subpage may have been opened from any panel, regardless of the root URL.
// Return to the mounted page and let it apply the explicit target on show.
function returnToTab(url, success, fail) {
  const pages = typeof getCurrentPages === "function" ? getCurrentPages() : [];
  const root = pages[0];
  const index = TAB_LIST.findIndex(item => item.pagePath === url);
  const switchTab = () => wx.switchTab({ url, ...(success && { success }), ...(fail && { fail }) });
  if (index < 0 || !root || typeof root.selectTab !== "function") {
    return switchTab();
  }
  if (pages.length === 1) {
    root.selectTab(index);
    if (success) success();
    return;
  }
  root.pendingTab = index;
  wx.navigateBack({
    delta: pages.length - 1,
    success,
    fail(error) {
      delete root.pendingTab;
      if (fail && /cancel/i.test(error && error.errMsg)) return fail(error);
      switchTab();
    },
  });
}

module.exports = { TAB_LIST, returnToTab };
