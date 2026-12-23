// WeChat owns checking and downloading. Only a visible tab page can offer a restart.
let manager;
let tabPage;
let timer;
let state = "idle";

function initUpdates() {
  if (manager || typeof wx.getUpdateManager !== "function") return;
  try {
    const api = wx.getUpdateManager();
    if (typeof api?.onUpdateReady !== "function" || typeof api.applyUpdate !== "function") return;
    manager = api;
    api.onUpdateReady(() => {
      if (state === "idle") state = "ready";
      offerUpdate();
    });
    api.onUpdateFailed?.(() => {
      // Leave the current session intact. WeChat can retry on a later launch.
      if (state === "ready") state = "idle";
    });
  } catch {
    // Updates are optional on older clients.
  }
}

function showTab(page) {
  tabPage = page;
  offerUpdate();
}

function hideTab(page) {
  if (page && tabPage !== page) return;
  tabPage = null;
  clearTimeout(timer);
  timer = null;
}

function canRestart(page) {
  if (!page || page !== tabPage) return false;
  const stack = getCurrentPages();
  if (stack.length !== 1 || stack[0] !== page) return false;
  const home = page.selectComponent?.("#home-panel")?.data;
  if (page.data.activeTab === 0 && !home) return false;
  if (home && (home.scanning || home.joining || home.manualJoinOpen || home.manualClosing ||
    home.resumeBusy || home.customToolsOpen || home.showWebsiteDialog || home.showGuideReceipt || home.showShareRules)) return false;
  // Players can return to any tab without leaving their room.
  try {
    return !require("./score-session").getRecentScoreRoom();
  } catch {
    return false;
  }
}

function offerUpdate() {
  if (state !== "ready" || !tabPage || timer) return;
  // Let navigation and the active panel settle before checking the live stack.
  timer = setTimeout(() => {
    timer = null;
    const page = tabPage;
    if (state !== "ready" || !canRestart(page)) return;
    state = "prompting";
    wx.showModal({
      title: "发现新版本",
      content: "新版本已下载，现在重启吗？",
      confirmText: "立即更新",
      cancelText: "稍后更新",
      success({ confirm }) {
        if (state !== "prompting") return;
        if (confirm && !canRestart(page)) {
          state = "ready";
          return;
        }
        state = "done";
        if (confirm) manager.applyUpdate();
      },
      fail() { state = "ready"; },
    });
  }, 400);
}

module.exports = { initUpdates, showTab, hideTab, offerUpdate };
