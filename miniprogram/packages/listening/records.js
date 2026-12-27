const { getAccessToken, getStoredUser } = require("../../utils/auth");

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const MODES = ["顺序播放", "单集循环", "随机播放"];

function storageKey() {
  // A session without a loaded user must not see or overwrite guest records.
  try {
    if (!getAccessToken()) return "funbox.listening.v1.guest";
    const id = getStoredUser()?.id;
    return id ? "funbox.listening.v1.user:" + id : "";
  } catch { return ""; }
}

function clock(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const two = n => String(n).padStart(2, "0");
  return (value >= 3600 ? Math.floor(value / 3600) + ":" : "") +
    two(Math.floor(value / 60) % 60) + ":" + two(value % 60);
}

function chapter(ep) {
  let title = (ep.title || "").trim();
  // Extras can offset the publisher's numbering from the player's jump index.
  const prefix = title.match(/^(?:第\s*(\d+)\s*([集回章])|(\d+)\b)/);
  if (prefix && Number(prefix[1] || prefix[3]) === ep.index) return title;
  if (prefix?.[2] === "集") title = title.slice(prefix[0].length).replace(/^[\s·：:、-]+/, "");
  return "第 " + ep.index + " 集" + (title ? " · " + title : "");
}

// Only metadata goes into storage. Do not retain signed URLs or entire catalogs.
function summary(book) {
  const { id, title, author, narrator, count, category, status, cover } = book;
  const byline = [author && author !== narrator && author + " 著", narrator && narrator + " 演播"].filter(Boolean);
  return {
    id, key: id, title, author, narrator, count, category, status, cover, byline: byline.join(" · "),
    extent: [status, count && count + " 集"].filter(Boolean).join(" · "),
  };
}

function progress(record) {
  if (!record) return null;
  const { book, episode, time, duration } = record;
  return {
    ...book, episodeId: episode.id, label: chapter(episode), elapsed: clock(time),
    remaining: duration ? clock(duration - time) : "",
    percent: duration ? Math.min(100, Math.round(time * 100 / duration)) : 0,
  };
}

function recent(list, value, matches, limit) {
  return [value, ...list.filter(item => !matches(item))].slice(0, limit);
}

function read(key) {
  let raw;
  try { raw = key && wx.getStorageSync(key); } catch { /* device storage unavailable */ }
  const list = field => Array.isArray(raw?.[field]) ? raw[field] : [];
  const valid = item => item?.book?.id && item.episode?.id;
  return {
    shelf: list("shelf").filter(b => b?.id),
    favorites: list("favorites").filter(valid),
    history: list("history").filter(valid),
    skips: list("skips").filter(item => item?.id),
    rate: RATES.includes(raw?.rate) ? raw.rate : 1,
    mode: MODES.includes(raw?.mode) ? raw.mode : MODES[0],
  };
}

function write(key, records) {
  if (!key) return false;
  try { wx.setStorageSync(key, records); return true; } catch { return false; }
}

module.exports = { RATES, MODES, storageKey, clock, chapter, summary, progress, recent, read, write };
