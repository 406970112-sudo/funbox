const { readCalendar, getHolidayCard, watchHolidayCalendar } = require("./holiday-calendar");

const RECENT_KEY = "funbox.discover.recent.v1";
const HOME_PINNED_KEY = "funbox.home.pinned.v1";
const HOME_PINNABLE_IDS = ["notebook", "memes", "giftLedger", "party"];
const DEFAULT_HOME_PINNED = ["notebook", "memes"];
const QUICK_SEARCH_HINTS = ["随礼", "调休", "配字", "骰子", "清单", "组局"];

const paths = {
  all: "/pages/discover/index",
  giftLedger: "/packages/gift-ledger/index",
  notebook: "/packages/notebook/index/index",
  memes: "/packages/meme/library/index",
  holidays: "/packages/discover/holidays/index",
  party: "/packages/discover/party/index",
  meetups: "/packages/meetups/list/index",
  gomoku: "/packages/gomoku/table/index",
  xiangqi: "/packages/xiangqi/table/index",
  holdem: "/packages/three-card/holdem/index",
  threeCard: "/packages/three-card/table/index",
};

const TOOL_CATALOG = [
  {
    id: "gomoku", title: "五子棋对战", category: "fun", shortLabel: "五子棋",
    desc: "好友联机与人机练习", keywords: ["下棋", "棋盘", "黑白棋子", "对弈", "连五", "gomoku"],
  },
  {
    id: "xiangqi", title: "中国象棋", category: "fun", shortLabel: "象棋",
    desc: "好友联机与人机练习", keywords: ["下棋", "对弈", "象棋对战", "楚河汉界", "xiangqi"],
  },
  {
    id: "holdem", title: "德州扑克 · 好友对战", category: "fun", shortLabel: "德州扑克",
    desc: "2～6 人联机对战", keywords: ["德州", "扑克", "好友对战", "牌局", "联机", "holdem"],
  },
  {
    id: "threeCard", title: "炸金花 · 好友对战", category: "fun", shortLabel: "好友对战",
    desc: "3～8 人联机对战", keywords: ["炸金花", "好友对战", "牌局", "联机", "扑克", "纸牌", "三张牌"],
  },
  {
    id: "holidays",
    title: "节假日倒计时",
    category: "life",
    shortLabel: "节假日",
    desc: "全年放假与调休安排",
    keywords: ["节假日", "放假", "调休", "假期", "倒计时", "春节", "国庆", "五一", "元旦", "日历"],
  },
  {
    id: "notebook",
    title: "笔记本",
    category: "notes",
    shortLabel: "笔记本",
    desc: "想法、清单与加密笔记",
    keywords: ["笔记", "备忘", "清单", "灵感", "加密", "记录", "待办"],
  },
  {
    id: "giftLedger",
    title: "人情簿",
    category: "notes",
    shortLabel: "人情簿",
    desc: "收礼送礼与待回礼提醒",
    keywords: ["人情", "人情往来", "随礼", "礼金", "份子钱", "红包", "婚礼", "账本", "回礼", "导出"],
  },
  {
    id: "memes",
    title: "表情包",
    category: "fun",
    shortLabel: "表情包",
    desc: "分类搜图与一键配字",
    keywords: ["表情包", "斗图", "动图", "搜图", "配字", "改图", "加字", "藏图"],
  },
  {
    id: "meetups",
    title: "好友组局",
    category: "fun",
    shortLabel: "好友组局",
    desc: "发起邀约、报名与候补",
    keywords: ["组局", "约局", "报名", "候补", "聚餐", "麻将", "运动", "桌游", "活动"],
  },
  {
    id: "party",
    title: "聚会决定器",
    category: "fun",
    shortLabel: "聚会决定器",
    desc: "摇骰子、大转盘与定庄",
    keywords: ["聚会", "骰子", "摇骰", "大转盘", "转盘", "抽签", "定庄", "买单", "吃什么", "决定"],
  },
];

function discoverPath(entry, loggedIn = false, from = "") {
  const path = from === "recent" ? paths[entry] + "?from=recent" : paths[entry];
  return (entry === "notebook" || entry === "giftLedger") && !loggedIn
    ? `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(path)}`
    : path;
}

function searchTools(query, featureEntries = null) {
  const text = String(query || "").trim().toLowerCase();
  if (!text) return [];
  return TOOL_CATALOG.filter(item => {
    if (featureEntries && featureEntries[item.id] === "hidden") return false;
    if (item.id === "giftLedger" && featureEntries && !["visible", "maintenance"].includes(featureEntries.giftLedger)) return false;
    if (item.id === "gomoku" && featureEntries && !["visible", "maintenance"].includes(featureEntries.gomoku)) return false;
    if (item.id === "xiangqi" && featureEntries && !["visible", "maintenance"].includes(featureEntries.xiangqi)) return false;
    if (item.id === "holdem" && featureEntries && !["visible", "maintenance"].includes(featureEntries.holdem)) return false;
    if (item.id === "threeCard" && featureEntries && !["visible", "maintenance"].includes(featureEntries.threeCard)) return false;
    if (item.id === "meetups" && featureEntries && !["visible", "maintenance"].includes(featureEntries.meetups)) return false;
    const fields = [item.title, item.shortLabel, item.desc, ...(item.keywords || [])];
    return fields.some(field => String(field || "").toLowerCase().includes(text));
  });
}

function normalizePinnedIds(ids) {
  if (!Array.isArray(ids)) return [];
  const seen = new Set();
  const valid = [];
  for (const id of ids) {
    if (HOME_PINNABLE_IDS.includes(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
    }
    if (valid.length >= 4) break;
  }
  return valid;
}

function getHomePinnedTools() {
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return [...DEFAULT_HOME_PINNED];
    const saved = wx.getStorageSync(HOME_PINNED_KEY);
    const list = normalizePinnedIds(saved);
    return list.length ? list : [...DEFAULT_HOME_PINNED];
  } catch (error) {
    return [...DEFAULT_HOME_PINNED];
  }
}

function saveHomePinnedTools(ids) {
  const list = normalizePinnedIds(ids);
  const next = list.length ? list : [...DEFAULT_HOME_PINNED];
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(HOME_PINNED_KEY, next);
    }
  } catch (error) {
    // Ignore storage errors on restricted runtimes.
  }
  return next;
}

function resetHomePinnedTools() {
  try {
    if (typeof wx !== "undefined" && typeof wx.removeStorageSync === "function") {
      wx.removeStorageSync(HOME_PINNED_KEY);
    } else if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(HOME_PINNED_KEY, [...DEFAULT_HOME_PINNED]);
    }
  } catch (error) {
    // Ignore storage errors on restricted runtimes.
  }
  return [...DEFAULT_HOME_PINNED];
}

function resolveHomeToolStatus(id, homeEntries = {}, discoverEntries = {}) {
  if (id === "notebook" || id === "memes") {
    return homeEntries[id] || "hidden";
  }
  if (id === "giftLedger") {
    const status = discoverEntries.giftLedger;
    return status === "visible" || status === "maintenance" ? status : "hidden";
  }
  if (id === "party") {
    return discoverEntries.party === "hidden" ? "hidden" : "visible";
  }
  return "hidden";
}

function resolveHomePinnedCards(pinnedIds, homeEntries = {}, discoverEntries = {}) {
  const list = normalizePinnedIds(pinnedIds);
  const effective = list.length ? list : DEFAULT_HOME_PINNED;
  return effective
    .map(id => {
      const status = resolveHomeToolStatus(id, homeEntries, discoverEntries);
      if (status === "hidden") return null;
      const meta = TOOL_CATALOG.find(item => item.id === id);
      return meta ? { id, title: meta.title, desc: meta.desc, status } : null;
    })
    .filter(Boolean);
}

function getHomeCustomizeState(pinnedIds, homeEntries = {}, discoverEntries = {}) {
  const allowedIds = HOME_PINNABLE_IDS.filter(id => resolveHomeToolStatus(id, homeEntries, discoverEntries) !== "hidden");
  const normalized = normalizePinnedIds(pinnedIds).filter(id => allowedIds.includes(id));
  const pinned = normalized.map(id => TOOL_CATALOG.find(item => item.id === id)).filter(Boolean);
  const available = allowedIds
    .filter(id => !normalized.includes(id))
    .map(id => TOOL_CATALOG.find(item => item.id === id))
    .filter(Boolean);
  return { pinned, available, allowedCount: allowedIds.length };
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

module.exports = {
  discoverPath,
  getCachedHolidayCard,
  watchHolidayCard,
  recordRecentTool,
  getRecentTools,
  searchTools,
  getHomePinnedTools,
  saveHomePinnedTools,
  resetHomePinnedTools,
  resolveHomeToolStatus,
  resolveHomePinnedCards,
  getHomeCustomizeState,
  HOME_PINNABLE_IDS,
  DEFAULT_HOME_PINNED,
  QUICK_SEARCH_HINTS,
  TOOL_CATALOG,
};
