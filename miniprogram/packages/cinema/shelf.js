const { getStoredUser, getAccessToken } = require("../../utils/auth");

function shelfKey() {
  const prefix = "funboxCinema:v1:";
  if (!getAccessToken()) return prefix + "guest";
  const user = getStoredUser();
  return user && user.id ? prefix + "user:" + user.id : "";
}

function readShelf(key) {
  let value;
  try { value = key && wx.getStorageSync(key); } catch { /* Continue without saved records. */ }
  const rows = list => Array.isArray(list) ? list.filter(item => item && item.id && item.title) : [];
  return {
    favorites: rows(value?.favorites),
    history: rows(value?.history),
    queries: Array.isArray(value?.queries) ? value.queries.filter(q => typeof q === "string") : [],
    rate: value?.rate || 1,
  };
}

// Keep only the fields the two shelves need, never playback URLs or full episode lists.
function poster(item) {
  const { id, title, category, year, count, status, cover } = item;
  return {
    id, title, category, year, count, status, cover,
    subtitle: status || (count > 1 ? `共 ${count} 集` : [category, year].filter(Boolean).join(" · ")),
  };
}

function clock(seconds) {
  const parts = [Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map(part => String(part).padStart(2, "0")).join(":");
}

function record(film, session) {
  const { episode, time, duration, ended } = session;
  const label = film.count > 1 ? `第 ${episode.index} 集` : "正片";
  return {
    ...poster(film), episodeId: episode.id, time: Math.floor(time), duration, ended,
    label: label + " · " + (ended ? "已看完" : "看到 " + clock(time)),
    progress: ended ? 100 : duration > 0 ? Math.min(100, Math.round(100 * time / duration)) : 0,
  };
}

module.exports = { shelfKey, readShelf, poster, record };
