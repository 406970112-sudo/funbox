const { getHolidayCard, watchHolidayCalendar } = require("./holiday-calendar");
const homeLayout = require("./home-layout");

const RECENT_KEY = "funbox.discover.recent.v1";
const QUICK_SEARCH_HINTS = ["随礼", "调休", "配字", "骰子", "清单", "组局"];

const paths = {
  all: "/pages/discover/index",
  giftLedger: "/packages/gift-ledger/index",
  notebook: "/packages/notebook/index/index",
  memes: "/packages/meme/library/index",
  holidays: "/packages/discover/holidays/index",
  daysLeft: "/packages/days-left/index",
  party: "/packages/discover/party/index",
  meetups: "/packages/meetups/list/index",
  zombie: "/packages/zombie/game/index",
  fishing: "/packages/fishing/index",
  paws: "/packages/paws/index",
  panda: "/packages/panda/index",
  hotstreet: "/packages/hotstreet/index",
  gomoku: "/packages/gomoku/table/index",
  xiangqi: "/packages/xiangqi/table/index",
  junqi: "/packages/junqi/table/index",
  listening: "/packages/listening/index",
  holdem: "/packages/three-card/holdem/index",
  sichuan: "/packages/three-card/sichuan/index",
  sangong: "/packages/three-card/sangong/index",
  joker: "/packages/three-card/joker/index",
  threeCard: "/packages/three-card/table/index",
};

const TOOL_CATALOG = [
  {
    id: "fishing", title: "悠闲钓鱼", category: "fun", shortLabel: "悠闲钓鱼",
    desc: "探索六个钓场，收集鱼类图鉴",
    keywords: ["垂钓与收集", "小猫", "钓鱼", "捕鱼", "湖", "河", "钓场", "鱼竿", "鱼饵", "渔具", "图鉴", "休闲游戏", "小游戏", "fishing"],
  },
  {
    id: "paws", title: "喵喵下楼", category: "fun", shortLabel: "喵喵下楼",
    desc: "陪小猫穿过十个场景，一路跳到第 100 层",
    keywords: ["猫咪", "小猫", "下楼", "下100层", "下一百层", "下楼梯", "跳跃", "平台", "连击", "道具", "装扮", "休闲游戏", "小游戏", "paws"],
  },
  {
    id: "panda", title: "熊猫咚咚", category: "fun", shortLabel: "熊猫咚咚",
    desc: "带熊猫滑下竹子，撞飞瓢虫",
    keywords: ["大熊猫", "爬竹子", "滑竹子", "竹林", "换竹", "瓢虫", "撞飞虫子", "下滑", "坐击", "连击", "休闲游戏", "小游戏", "panda", "xiongmaodongdong", "xmdd"],
  },
  {
    id: "hotstreet", title: "热斗街区", category: "fun", shortLabel: "热斗街区",
    desc: "16 位选手，横屏街机格斗",
    keywords: ["街机", "格斗", "横屏", "连招", "对战", "人机", "练习", "小游戏", "阿燃", "青岚", "3V3", "hotstreet", "rdjq", "redoujiequ"],
  },
  {
    id: "zombie", title: "僵尸大作战", category: "fun", shortLabel: "打僵尸",
    desc: "单人出击、AI 陪练或好友组队", keywords: ["丧尸", "打僵尸", "肉鸽", "生存", "双人", "联机", "组队", "探索小镇", "击退尸潮", "AI陪练", "zombie", "roguelike"],
  },
  {
    id: "gomoku", title: "五子棋对战", category: "board", shortLabel: "五子棋",
    desc: "好友联机与人机练习", keywords: ["下棋", "棋盘", "黑白棋子", "对弈", "连五", "gomoku"],
  },
  {
    id: "xiangqi", title: "中国象棋", category: "board", shortLabel: "象棋",
    desc: "好友联机与人机练习", keywords: ["下棋", "对弈", "象棋对战", "楚河汉界", "xiangqi"],
  },
  {
    id: "junqi", title: "军棋对战", category: "board", shortLabel: "军棋",
    desc: "好友联机与人机练习", keywords: ["军旗", "陆战棋", "暗棋", "明棋", "翻棋", "下棋", "对弈", "好友对战", "排兵布阵", "junqi"],
  },
  {
    id: "sichuan", title: "四川麻将 · 好友对战", category: "board", shortLabel: "四川麻将",
    desc: "4 人联机 · 血战到底", keywords: ["川麻", "血战麻将", "定缺", "碰杠胡", "牌局", "sichuan", "mahjong"],
  },
  {
    id: "threeCard", title: "炸金花 · 好友对战", category: "board", shortLabel: "好友对战",
    desc: "3～8 人联机对战", keywords: ["炸金花", "好友对战", "牌局", "联机", "扑克", "纸牌", "三张牌"],
  },
  {
    id: "holdem", title: "德州扑克 · 好友对战", category: "board", shortLabel: "德州扑克",
    desc: "2～6 人联机对战", keywords: ["德州", "扑克", "好友对战", "牌局", "联机", "holdem"],
  },
  {
    id: "sangong", title: "比三公 · 好友对战", category: "board", shortLabel: "比三公",
    desc: "3～8 人联机 · 333 最大", keywords: ["三公", "三张牌", "九点坐庄", "轮流坐庄", "扑克", "牌局", "联机", "sangong", "bisangong"],
  },
  {
    id: "joker", title: "小丑牌", category: "board", shortLabel: "小丑牌",
    desc: "单人闯关 · 好友同牌挑战", keywords: ["小丑", "扑克", "纸牌", "牌型", "构筑", "三幕巡演", "联机", "joker", "xiaochoupai", "xcp"],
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
    id: "daysLeft",
    title: "还有几天",
    category: "life",
    shortLabel: "还有几天",
    desc: "生日、纪念日与到期提醒",
    keywords: ["农历", "公历", "阳历", "阴历", "生日", "纪念日", "到期", "倒计时", "正数日", "提醒", "日历", "证件", "续费", "开封", "旅行"],
  },
  {
    id: "notebook",
    title: "笔记本",
    category: "life",
    shortLabel: "笔记本",
    desc: "想法、清单与加密笔记",
    keywords: ["笔记", "备忘", "清单", "灵感", "加密", "记录", "待办"],
  },
  {
    id: "giftLedger",
    title: "人情簿",
    category: "life",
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
    id: "listening", title: "听书", category: "fun", shortLabel: "听书",
    desc: "小说与评书", keywords: ["听小说", "有声书", "有声小说", "主播", "书架", "相声", "评书"], icon: "illustrations/listening-entry.png",
  },
  {
    id: "party",
    title: "聚会决定器",
    category: "fun",
    shortLabel: "聚会决定器",
    desc: "摇骰子、大转盘与定庄",
    keywords: ["聚会", "骰子", "摇骰", "大转盘", "转盘", "抽签", "定庄", "买单", "吃什么", "决定"],
  },
  {
    id: "meetups",
    title: "好友组局",
    category: "fun",
    shortLabel: "好友组局",
    desc: "发起邀约、报名与候补",
    keywords: ["组局", "约局", "报名", "候补", "聚餐", "麻将", "运动", "桌游", "活动"],
  },
];

function discoverPath(entry, loggedIn = false, from = "") {
  const path = from === "recent" ? paths[entry] + "?from=recent" : paths[entry];
  return (entry === "notebook" || entry === "giftLedger" || entry === "daysLeft") && !loggedIn
    ? `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(path)}`
    : path;
}

function isToolListed(id, entries) {
  return entries[id] === "visible" || entries[id] === "maintenance";
}

function searchTools(query, featureEntries = null) {
  const text = String(query || "").trim().toLowerCase();
  if (!text) return [];
  return TOOL_CATALOG.filter(item => {
    if (featureEntries && !isToolListed(item.id, featureEntries)) return false;
    const fields = [item.title, item.shortLabel, item.desc, ...(item.keywords || [])];
    return fields.some(field => String(field || "").toLowerCase().includes(text));
  });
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

function watchHolidayCard(page) {
  let lastSerialized;
  return watchHolidayCalendar(({ calendar, now }) => {
    const card = getHolidayCard(calendar, now);
    const serialized = JSON.stringify(card);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    if (page && page.data && JSON.stringify(page.data.holidayCard) === serialized) return;
    page.setData({ holidayCard: card });
  }, { maxAge: 60000 });
}

module.exports = {
  discoverPath,
  watchHolidayCard,
  recordRecentTool,
  getRecentTools,
  isToolListed,
  searchTools,
  ...homeLayout,
  QUICK_SEARCH_HINTS,
  TOOL_CATALOG,
};
