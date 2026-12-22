const emptyWaitNotice = { waitUnread: 0, waitNew: {}, waitFlash: null };
const storageKey = "funbox.waitlist.read.v1";

// 房号可复用。只记录本机在该牌桌看过且仍在候补的成员 ID。
function marks() {
  try {
    const saved = wx.getStorageSync(storageKey);
    if (Array.isArray(saved)) return saved.filter(m => m?.key && Array.isArray(m.ids));
  } catch {}
  return [];
}

function remember(page, ids) {
  const { key, seen } = page.waitNotice;
  if (ids.length === seen.length && ids.every(id => seen.includes(id))) return;
  page.waitNotice.seen = ids;
  if (!key) return;
  try {
    const saved = marks().filter(m => m.key !== key);
    if (ids.length) saved.unshift({ key, ids });
    wx.setStorageSync(storageKey, saved.slice(0, 20));
  } catch {} // 缓存不可写时仍在本次牌局内去重。
}

function isList(data, sheet) {
  return data.holdem ? sheet === "wait" : sheet === "roomMembers" || sheet === "waitPick";
}

// 本次查看期间保留「新加入」，从成员管理转到邀请页也不丢失标记。
function readWaitNotice(page) {
  if (!page.waitNotice || !page.room?.hand || page.room.me !== 0) return {};
  const { data, waitNotice, room } = page;
  const ids = (room.waiting || []).map(p => p.id);
  const keep = isList(data, data.sheet);
  const waitNew = {};
  for (const id of ids) {
    if (!waitNotice.seen.includes(id) || (keep && data.waitNew[id])) waitNew[id] = true;
  }
  remember(page, ids);
  return { waitUnread: 0, waitNew, waitFlash: null };
}

function syncWaitNotice(page, patch, old, silent) {
  const { data, room } = page;
  if (!patch.host || patch.mode !== "table" || room.viewer) {
    if (page.waitNotice) Object.assign(patch, emptyWaitNotice);
    page.waitNotice = null;
    return;
  }
  const table = room.roomId || room.chatId;
  const key = table ? page.api.storage + "/" + table : "";
  const first = !old || old.code !== room.code || page.waitNotice?.key !== key;
  if (first) {
    const saved = key && marks().find(m => m.key === key);
    page.waitNotice = { key, seen: saved?.ids || [] };
  }

  const sheet = patch.sheet ?? data.sheet;
  if (isList(data, sheet) && !data.memberChoice && page.active) {
    Object.assign(patch, readWaitNotice(page));
    return;
  }
  const people = room.waiting || [];
  const ids = people.map(p => p.id);
  const seen = ids.filter(id => page.waitNotice.seen.includes(id));
  remember(page, seen);
  patch.waitUnread = ids.length - seen.length;

  // 所有座位布局共用提醒规则，轮到自己或正在操作时只亮红点。
  const h = room.hand;
  patch.waitFlash = null;
  if (first || silent || !page.active || h.turn < 0 || h.turn === room.me || h.legal ||
      h.vote || room.rematch || sheet || data.moreOpen || data.voicePanel || data.chatOpen ||
      data.chatQuickOpen || data.chatRecipient || data.duel || !patch.waitUnread) return;
  const now = Date.now();
  const last = data.waitFlash;
  const recent = last?.until > now ? last.ids : [];
  const arrived = ids.filter(id => !old.waiting?.some(p => p.id === id));
  const batch = people.filter(p => recent.includes(p.id) || arrived.includes(p.id));
  if (batch.length) {
    patch.waitFlash = {
      ids: batch.map(p => p.id), name: batch[0].name,
      until: arrived.length ? now + 3300 : last.until,
    };
  }
}

function tickWaitNotice(page) {
  const { waitFlash } = page.data;
  if (waitFlash && waitFlash.until <= Date.now()) page.setData({ waitFlash: null });
}

module.exports = { emptyWaitNotice, readWaitNotice, syncWaitNotice, tickWaitNotice };
