const { readCalendar, getHolidayCard, watchHolidayCalendar } = require("./holiday-calendar");

const RECENT_KEY = "funbox.discover.recent.v1";

const paths = {
  all: "/pages/discover/index",
  giftLedger: "/packages/gift-ledger/index",
  notebook: "/packages/notebook/index/index",
  memes: "/packages/meme/library/index",
  holidays: "/packages/discover/holidays/index",
  party: "/packages/discover/party/index",
  meetups: "/packages/meetups/list/index",
};

const TOOL_CATALOG = [
  { id: "holidays", title: "节假日倒计时", category: "life", shortLabel: "节假日" },
  { id: "notebook", title: "笔记本", category: "notes", shortLabel: "笔记本" },
  { id: "giftLedger", title: "人情簿", category: "notes", shortLabel: "人情簿" },
  { id: "memes", title: "表情包", category: "fun", shortLabel: "表情包" },
  { id: "meetups", title: "好友组局", category: "fun", shortLabel: "好友组局" },
  { id: "party", title: "聚会决定器", category: "fun", shortLabel: "聚会决定器" },
];

function discoverPath(entry, loggedIn = false) {
  const path = paths[entry];
  return (entry === "notebook" || entry === "giftLedger") && !loggedIn
    ? `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(path)}`
    : path;
}

function recordRecentTool(id) {
  if (!TOOL_CATALOG.some(item => item.id === id)) return;
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return;
    const saved = wx.getStorageSync(RECENT_KEY);
    const list = Array.isArray(saved) ? saved.filter(item => item !== id && TOOL_CATALOG.some(t => t.id === item)) : [];
    const next = [id, ...list].slice(0, 4);
    wx.setStorageSync(RECENT_KEY, next);
  } catch (error) {
    // Ignore storage errors on restricted runtimes.
  }
}

function getRecentTools() {
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return [];
    const saved = wx.getStorageSync(RECENT_KEY);
    if (!Array.isArray(saved)) return [];
    return saved
      .map(id => TOOL_CATALOG.find(item => item.id === id))
      .filter(Boolean)
      .slice(0, 4);
  } catch (error) {
    return [];
  }
}

function getCachedHolidayCard(now = Date.now()) {
  if (typeof readCalendar !== "function") return null;
  return getHolidayCard(readCalendar(), now);
}

function watchHolidayCard(page) {
  let lastSerialized;
  return watchHolidayCalendar(({ calendar, now }) => {
    const card = getHolidayCard(calendar, now);
    const serialized = JSON.stringify(card);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    if (page && page.data && JSON.stringify(page.data.holidayCard) === serialized) return;
    page.setData({ holidayCard: card });
  });
}

module.exports = { discoverPath, getCachedHolidayCard, watchHolidayCard, recordRecentTool, getRecentTools, TOOL_CATALOG };
