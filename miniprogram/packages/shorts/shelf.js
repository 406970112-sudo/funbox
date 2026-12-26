const { getAccessToken, getStoredUser } = require("../../utils/auth");

function accountKey() {
  const prefix = "funbox.shorts.v1:";
  if (!getAccessToken()) return prefix + "guest";
  const id = getStoredUser()?.id;
  // A logged-in session without its user profile must never use guest storage.
  return id ? prefix + "user:" + id : "";
}

function clock(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  return [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, "0")).join(":");
}

function summary({ id, title, category, count, cover }) {
  return { id, title, category, count, cover };
}

function openShelf(key) {
  let saved;
  try { saved = key && wx.getStorageSync(key); } catch { /* Playback still works without storage. */ }
  function read(rows, limit) {
    return Array.isArray(rows) ? rows.filter(row => row?.id && row.title).slice(0, limit) : [];
  }
  const history = read(saved?.history, 60);
  const favorites = read(saved?.favorites, 100);
  const progress = id => history.find(row => row.id === id);
  const starred = id => favorites.some(row => row.id === id);

  function save() {
    if (!key) return false;
    try {
      wx.setStorageSync(key, { history, favorites });
      return true;
    } catch { return false; }
  }

  return {
    key, history, favorites, progress, starred,
    toggle(item) {
      const i = favorites.findIndex(row => row.id === item.id);
      if (i >= 0) favorites.splice(i, 1);
      else {
        if (favorites.length >= 100) return "收藏已满，请先取消部分收藏";
        favorites.unshift(summary(item));
      }
      if (save()) return i >= 0 ? "已取消收藏" : "已收藏整部短剧";
      return "本机存储暂不可用，仅本次生效";
    },
    record(item, episode, time, duration) {
      const i = history.findIndex(row => row.id === item.id);
      if (i >= 0) history.splice(i, 1);
      history.unshift({ ...summary(item), episodeId: episode.id, index: episode.index, time, duration });
      if (history.length > 60) history.pop();
      save();
    },
    present(item) {
      const row = progress(item.id);
      if (!row) return { ...summary(item), progress: "开始观看" };
      const end = row.duration ? " / " + clock(row.duration) : "";
      return {
        ...summary(item), progress: "第 " + row.index + " 集 · " + clock(row.time) + end,
        percent: row.duration ? Math.min(100, 100 * row.time / row.duration) : 0,
      };
    },
  };
}

module.exports = { accountKey, clock, openShelf, summary };
