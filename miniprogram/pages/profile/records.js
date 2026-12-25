// Profile shortcuts are independent of the home layout. Only stable IDs are
// stored; visibility and maintenance always come from the live feature lists.
const RECORDS = [
  { id: "gameHistory", title: "最近战绩", fallback: "战", icon: "illustrations/history-entry.png", desc: "牌局与游戏" },
  { id: "memes", title: "我的藏图", fallback: "图", icon: "illustrations/meme-entry.png", desc: "收藏的表情包合集" },
  { id: "meetups", title: "我的组局", fallback: "聚", icon: "illustrations/meetup-entry.png", desc: "发起与报名的聚会", guest: "登录后同步组局" },
  { id: "giftLedger", title: "人情簿", fallback: "礼", icon: "illustrations/gift-ledger-entry.png", desc: "往来礼金与待回礼", guest: "登录后同步往来" },
  { id: "notebook", title: "我的笔记本", fallback: "记", icon: "illustrations/notebook-entry.png", desc: "想法、清单与私密加密笔记", guest: "登录后多端同步你的笔记" },
];
const LIMIT = 3;
const STORAGE_PREFIX = "funbox.profile.records.v1.";

function recordOwner(user) {
  return user?.id ? "user:" + user.id : "";
}

function readPinned(owner) {
  const defaults = owner === "guest" ? ["memes", "meetups", "notebook"] : ["gameHistory", "memes", "notebook"];
  if (!owner) return defaults;
  try {
    const saved = wx.getStorageSync(STORAGE_PREFIX + owner);
    if (Array.isArray(saved)) {
      const ids = [...new Set(saved)].filter(id =>
        (owner !== "guest" || id !== "gameHistory") && RECORDS.some(item => item.id === id)
      );
      if (ids.length) return ids.slice(0, LIMIT);
    }
  } catch {
    // The panel still works if device storage is unavailable.
  }
  return defaults;
}

function savePinned(owner, ids) {
  if (!owner || !ids.length || ids.length > LIMIT) return false;
  try {
    wx.setStorageSync(STORAGE_PREFIX + owner, ids);
    return true;
  } catch {
    return false;
  }
}

function recordLayout({ isLoggedIn, featureEntries, discoverEntries, pinnedIds, draftIds }) {
  const available = [];
  for (const item of RECORDS) {
    if (item.id === "gameHistory" && !isLoggedIn) continue;
    const source = item.id === "meetups" || item.id === "giftLedger" ? discoverEntries : featureEntries;
    const status = source[item.id];
    if (status !== "visible" && status !== "maintenance") continue;
    const desc = status === "maintenance" ? "维护中，稍后再试" : (!isLoggedIn && item.guest) || item.desc;
    available.push({ id: item.id, title: item.title, icon: item.icon, fallback: item.fallback, status, desc });
  }
  const resolve = ids => ids.map(id => available.find(item => item.id === id)).filter(Boolean);
  const selected = resolve(draftIds).map(item => item.id);
  return {
    hasRecordEntries: available.length > 0,
    recordEntries: available.map(item => ({ ...item, order: selected.indexOf(item.id) + 1 })),
    quickRecords: resolve(pinnedIds),
    draftIds: selected,
  };
}

module.exports = { LIMIT, recordOwner, readPinned, savePinned, recordLayout };
