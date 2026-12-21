const { requestId, errorText } = require("./api");
const haptics = require("../../../utils/haptics");

// 编号用于消息记录和桌上气泡。新表情排在首位，旧消息仍按原编号显示。
const stickers = [
  "笑死我了", "比心", "偷偷看牌", "稳了", "惊呆", "漂亮", "太难了", "真的假的", "震惊",
  "心虚了", "嘘", "研究一下", "认输", "哭成河", "牌烫手", "拿下", "晕了", "求好牌", "快点呀",
  "气鼓鼓", "就这？", "等一下", "略略略", "等睡着",
  "又想偷鸡", "偷鸡成功", "偷鸡失败", "抓鸡", "反偷鸡",
];
const stickerOrder = [
  25, 26, 27, 28, 29,
  10, 15, 7, 1, 17, 4, 3, 11, 12, 18, 13, 19, 9, 16, 23, 21, 22, 6, 14, 20, 8, 5, 2, 24,
];
// phraseId 2–7 仍为旧版保留。切换页签、排序不能改变发送编号。
const quick = [
  { phraseId: 1, text: "这也能赢！", sticker: 9 },
  { phraseId: 8, text: "好牌！", sticker: 3 },
  { phraseId: 9, text: "你在演我？", sticker: 8 },
  { phraseId: 19, text: "又想偷鸡", sticker: 25 },
  { phraseId: 20, text: "偷鸡成功", sticker: 26 },
  { phraseId: 21, text: "抓鸡", sticker: 28 },
  { phraseId: 10, text: "稳住啊", sticker: 4 },
  { phraseId: 11, text: "让我想想", sticker: 12 },
  { phraseId: 12, text: "别催嘛", sticker: 22 },
  { phraseId: 13, text: "我跟了", sticker: 15 },
  { phraseId: 14, text: "有点心虚", sticker: 10 },
  { phraseId: 15, text: "我认输", sticker: 13 },
  { phraseId: 16, text: "太会了！", sticker: 6 },
  { phraseId: 17, text: "手气不错", sticker: 16 },
  { phraseId: 18, text: "再来一局", sticker: 1 },
];
const stickerCats = ["全部", "常用", "偷鸡", "牌桌", "情绪"];
const bluffStickerIds = [25, 26, 27, 28, 29];
const tableStickerIds = [25, 26, 27, 28, 29, 3, 10, 12, 13, 15, 16, 18, 19, 22];
const moodStickerIds = [1, 2, 4, 5, 6, 7, 8, 9, 11, 14, 17, 20, 21, 23, 24];
const defaultFrequentStickers = [25, 26, 28, 1, 9, 4, 3, 10, 15, 19, 13, 6];
const quickReplyChips = ["等我一下", "这把稳了", "哈哈哈哈"];
const stickerOrderIndex = new Map(stickerOrder.map((id, idx) => [id, idx]));
const quickByTextAndSticker = new Map(quick.map(p => [p.text + "#" + p.sticker, p.phraseId]));
const faces = stickerOrder.map((sticker, index) => ({ sticker, text: stickers[sticker - 1], index }));
const bubbleLife = 4600;
const danmakuLife = 5400;
const recentWindow = 30000;
const historyLimit = 60;
const readMarksKey = "funbox.tableChat.read.v1";
const prefsKey = "funbox.tableChat.prefs.v1";
const toast = title => wx.showToast({ title, icon: "none" });
const closed = {
  chatOpen: false, chatQuickOpen: false, chatKeyboard: 0, chatDivider: 0, chatAnchor: "",
  chatPeek: null, chatGlance: false, chatAway: false, chatFocus: false,
};
const emptyPulse = {
  myTurn: false, nextIsMe: false, ended: false, vote: false,
  pot: 0, handNumber: 0, unit: "局", statusText: "",
};
const empty = {
  ...closed, chatReady: false, chatBubbles: {}, chatDanmaku: [], chatRows: [], chatMeta: {},
  chatRecentTwo: [], chatPending: null, chatLast: 0, chatDraft: "", chatCanSend: false,
  chatSending: false, chatUnread: 0, chatTab: "quick", chatStickerCat: "全部",
  chatLastTab: "quick", chatPulse: emptyPulse, chatMentions: [],
  chatQuickList: [], chatStickerItems: faces, chatDockPhrases: [], chatDockStickers: [],
};

function loadPrefs() {
  try {
    const saved = wx.getStorageSync(prefsKey);
    if (saved && typeof saved === "object") {
      const mode = ["both", "bubble", "mute"].includes(saved.mode) ? saved.mode : "both";
      const autoClose = saved.autoClose !== false;
      const recentStickers = Array.isArray(saved.recentStickers)
        ? saved.recentStickers.filter(n => Number.isInteger(n) && n >= 1 && n <= stickers.length).slice(0, 8)
        : [];
      return { mode, autoClose, recentStickers };
    }
  } catch {}
  return { mode: "both", autoClose: true, recentStickers: [] };
}

function savePrefs(prefs) {
  try {
    wx.setStorageSync(prefsKey, prefs);
  } catch {}
}

function modeFlags(mode) {
  return {
    chatDisplayMode: mode,
    chatShowBubbles: mode !== "mute",
    chatShowDanmaku: mode === "both",
  };
}

function buildRecentStickers(recent = []) {
  const seen = new Set();
  const out = [];
  for (const id of [...recent, ...defaultFrequentStickers]) {
    if (id >= 1 && id <= stickers.length && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function stickerItemsFor(cat, recent = []) {
  let ids;
  if (cat === "常用") ids = buildRecentStickers(recent);
  else if (cat === "偷鸡") ids = bluffStickerIds;
  else if (cat === "牌桌") ids = tableStickerIds;
  else if (cat === "情绪") ids = moodStickerIds;
  else ids = stickerOrder;
  return ids.map(sticker => ({
    sticker,
    text: stickers[sticker - 1],
    index: stickerOrderIndex.get(sticker),
  }));
}

function recommendedPhraseIds(pulse) {
  if (pulse?.ended) return [18, 1, 17];
  if (pulse?.myTurn) return [11, 12, 13];
  return [1, 19, 8];
}

function buildQuickList(pulse) {
  const rec = new Set(recommendedPhraseIds(pulse));
  return quick.map((p, index) => ({ ...p, index, recommended: rec.has(p.phraseId) }));
}

function buildQuickDock(pulse, recent = []) {
  const recIds = recommendedPhraseIds(pulse);
  const chatDockPhrases = recIds
    .map(id => {
      const index = quick.findIndex(p => p.phraseId === id);
      return index >= 0 ? { ...quick[index], index } : null;
    })
    .filter(Boolean);
  const topIds = buildRecentStickers(recent).slice(0, 4);
  const chatDockStickers = topIds.map(sticker => ({
    sticker,
    text: stickers[sticker - 1],
    index: stickerOrderIndex.get(sticker),
  }));
  return { chatDockPhrases, chatDockStickers };
}

function buildChatPulse(room, holdem = false) {
  const unit = holdem ? "手" : "局";
  const h = room?.hand;
  if (!h || !room.members?.length) return { ...emptyPulse, unit };
  const count = room.members.length;
  const ended = h.turn < 0;
  const vote = !!h.vote || !!room.rematch;
  const myTurn = !ended && !vote && !room.viewer && h.turn === room.me;
  let nextIsMe = false;
  if (!ended && !vote && !room.viewer && !myTurn && h.turn >= 0 && room.me >= 0 && count > 1) {
    // 炸金花逆时针递减，德州顺时针递增，跳过已出局/弃牌玩家。
    const step = holdem ? 1 : count - 1;
    let cur = h.turn;
    for (let i = 0; i < count; i++) {
      cur = (cur + step) % count;
      const p = h.players?.[cur];
      if (!p || p.out || p.folded) continue;
      nextIsMe = cur === room.me;
      break;
    }
  }
  const actorName = h.turn >= 0 ? (h.players?.[h.turn]?.name || room.members[h.turn]?.name || "") : "";
  const statusText = myTurn
    ? "轮到你行动！"
    : ended
      ? "本" + unit + "已结束"
      : vote
        ? "表决确认中"
        : nextIsMe
          ? actorName + " 行动中 · 下位是你"
          : actorName
            ? actorName + " 行动中"
            : "";
  return {
    myTurn,
    nextIsMe,
    ended,
    vote,
    pot: h.pot || 0,
    handNumber: h.number || 0,
    unit,
    statusText,
  };
}

function buildMentions(room) {
  if (!room?.members?.length) return [];
  const out = [];
  for (let i = 0; i < room.members.length; i++) {
    if (i === room.me) continue;
    const name = room.members[i]?.name;
    if (name) out.push({ seat: i, name });
    if (out.length >= 4) break;
  }
  return out;
}

function buildRecentTwo(rows, members) {
  return (rows || []).slice(-2).map(m => ({
    id: m.id,
    seat: m.seat,
    name: members?.[m.seat]?.name || "",
    text: m.text || (m.sticker ? "[" + (stickers[m.sticker - 1] || "表情") + "]" : ""),
    sticker: m.sticker || 0,
    quickSticker: m.quickSticker || 0,
  }));
}

function buildMeta(rows, prevMeta, me, handNumber, quickOnly) {
  const meta = {};
  let prevRound = 0;
  for (const m of rows) {
    const existing = prevMeta?.[m.id];
    const round = existing?.round ?? handNumber ?? 0;
    const showRound = round > 0 && round !== prevRound;
    if (round > 0) prevRound = round;
    const phraseId = existing?.phraseId ?? (m.quickSticker && m.text ? (quickByTextAndSticker.get(m.text + "#" + m.quickSticker) || 0) : 0);
    const canEcho = m.seat !== me && !!(m.sticker || phraseId || (!quickOnly && m.text));
    meta[m.id] = { round, showRound, phraseId, canEcho };
  }
  return meta;
}

const chatData = {
  ...empty,
  ...modeFlags("both"),
  chatAutoClose: true,
  chatQuick: quick,
  chatStickers: stickers,
  chatStickerOrder: stickerOrder,
  chatStickerCats: stickerCats,
  chatReplyChips: quickReplyChips,
  chatQuickList: buildQuickList(emptyPulse),
  ...buildQuickDock(emptyPulse),
};

function picker(d, tab, cat) {
  if (!tab) return { chatTab: "", chatPeek: null };
  const nextCat = cat || d.chatStickerCat || "全部";
  return {
    chatTab: tab,
    chatLastTab: tab,
    chatPeek: null,
    chatStickerCat: nextCat,
    chatQuickList: buildQuickList(d.chatPulse),
    chatStickerItems: stickerItemsFor(nextCat, d._recentStickers),
  };
}

const anchor = id => id ? "msg-" + id : "";
const textAllowed = s => !!s.trim() && Array.from(s.trim()).length <= 80 &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(s.trim());

function chatKey(room, account) {
  const member = room.members?.[room.me];
  if (!room.hand || !room.chatEnabled || room.final || room.viewer || !member) return "";
  // 炸金花的六位房号可复用。第一局结束后，发牌时间随战绩保留到整桌结束。
  const first = room.records?.[0] || room.hand;
  const deal = first.events?.[0];
  const table = room.roomId || [room.code, deal?.kind === "deal" ? deal.at : 0].join("/");
  return [account, table, room.voiceEpoch || 0, member.id].join("/");
}

// 仅记已读位置。每次重进仍要从服务端取回包含已读消息的整段历史。
function readMarks() {
  try {
    const marks = wx.getStorageSync(readMarksKey);
    if (Array.isArray(marks)) return marks.filter(m => m?.key && Number.isSafeInteger(m.id) && m.id > 0);
  } catch {}
  return [];
}
const savedPosition = (key, marks = readMarks()) => marks.find(m => m.key === key)?.id || 0;
const unreadCount = (rows, me, through) => rows.filter(m => m.seat !== me && m.id > through).length;

// Keep message cursors separate from hand versions. Both a heartbeat and the
// send response can carry the same ordered batch, including earlier messages.
const chatMethods = {
  resetTableChat() {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.messageKey = "";
    this.chatReadThrough = 0;
    this.chatHistoryPending = false;
    this.retryChat = null;
    this.chatLastActiveMode = this.chatLastActiveMode || "both";
    return { ...empty };
  },
  pauseTableChat() {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.setData({ ...closed, chatSending: false, chatPending: null, chatBubbles: {}, chatDanmaku: [] });
  },
  loadChatPrefs() {
    if (this._chatPrefsLoaded) return;
    this._chatPrefsLoaded = true;
    const prefs = loadPrefs();
    this._recentStickers = prefs.recentStickers;
    if (prefs.mode !== "mute") this.chatLastActiveMode = prefs.mode;
    return prefs;
  },
  rememberChatSticker(sticker) {
    if (!sticker) return;
    const list = [sticker, ...(this._recentStickers || []).filter(id => id !== sticker)].slice(0, 8);
    this._recentStickers = list;
    savePrefs({
      mode: this.data.chatDisplayMode || "both",
      autoClose: this.data.chatAutoClose !== false,
      recentStickers: list,
    });
  },
  markTableChatRead(id) {
    const key = this.messageKey;
    if (!key || id <= this.chatReadThrough) return;
    const marks = readMarks();
    this.chatReadThrough = Math.max(id, savedPosition(key, marks));
    try {
      wx.setStorageSync(readMarksKey, [{ key, id: this.chatReadThrough }, ...marks.filter(m => m.key !== key)].slice(0, 20));
    } catch {
      // 存储空间不足时仍保留本页已读位置，不影响收发。
    }
  },
  observeTableChat(room, messages, patch, resuming = false) {
    const key = chatKey(room, this.api?.storage);
    const changed = key !== (this.messageKey || "");
    if (changed) {
      const prefs = this.loadChatPrefs();
      Object.assign(patch, this.resetTableChat(), { chatReady: !!key });
      if (prefs) {
        Object.assign(patch, modeFlags(prefs.mode), { chatAutoClose: prefs.autoClose });
      }
      this.messageKey = key;
    }
    if (!key) return;
    const pulse = buildChatPulse(room, !!this.data.holdem);
    patch.chatPulse = pulse;
    patch.chatMentions = buildMentions(room);
    patch.chatQuickList = buildQuickList(pulse);
    Object.assign(patch, buildQuickDock(pulse, this._recentStickers));
    if (changed || resuming) {
      // 另一张同桌页面可能已经读过这些消息，回到前台时同步更新角标。
      this.chatReadThrough = Math.max(this.chatReadThrough, savedPosition(key));
      if (!changed) patch.chatUnread = unreadCount(this.data.chatRows, room.me, this.chatReadThrough);
    }
    const closing = this.data.chatOpen && patch.chatOpen === false;
    if (!messages?.length && !closing) return;
    const d = { ...this.data, ...patch };
    const silent = changed || resuming || this.chatHistoryPending;
    if (closing && !silent) this.flushChatBubbles(room, d, patch);
    const rows = (messages || [])
      .filter(m => Number.isSafeInteger(m?.id) && m.id > d.chatLast && Number.isInteger(m.seat) && room.members[m.seat])
      .sort((a, b) => a.id - b.id)
      .filter((m, i, all) => !i || m.id !== all[i - 1].id);
    if (!rows.length) return;
    patch.chatRows = d.chatRows.concat(rows).slice(-historyLimit);
    patch.chatMeta = buildMeta(patch.chatRows, d.chatMeta, room.me, room.hand?.number || 0, !!d.quickOnly);
    patch.chatRecentTwo = buildRecentTwo(patch.chatRows, room.members);
    patch.chatLast = rows[rows.length - 1].id;
    if (d.chatOpen) {
      this.markTableChatRead(patch.chatLast);
      if (silent) this.chatOpenedAfter = patch.chatLast;
      if (!d.chatAway || rows.some(m => m.seat === room.me)) {
        patch.chatAnchor = anchor(patch.chatLast);
        patch.chatAway = false;
      }
      return;
    }
    patch.chatUnread = unreadCount(patch.chatRows, room.me, this.chatReadThrough);
    if (!silent) this.addChatBubbles(room, d, rows.filter(m => m.id > this.chatReadThrough), patch);
  },
  flushChatBubbles(room, d, patch) {
    if (this.chatOpenedAfter == null || !room) return;
    const rows = d.chatRows.filter(m => m.id > this.chatOpenedAfter);
    this.chatOpenedAfter = null;
    if (rows.length) this.addChatBubbles(room, d, rows, patch, true);
  },
  addChatBubbles(room, d, rows, patch, closing = false) {
    if ((!d.chatShowBubbles && !d.chatShowDanmaku) || d.sheet || d.voicePanel || d.moreOpen) return;
    const now = Date.now() + (this.offset || 0);
    const bubbles = { ...(patch.chatBubbles || d.chatBubbles) };
    let danmaku = (patch.chatDanmaku || d.chatDanmaku || []).filter(item => item.until > now);
    const count = room.members.length;
    for (const m of rows) {
      if (!Number.isFinite(m.at) || now - m.at >= (closing ? recentWindow : bubbleLife)) continue;
      const slot = (m.seat + count - room.me) % count;
      const side = slot === 0 ? "self" : slot * 2 <= count ? "left" : "right";
      const hasVisual = !!(m.sticker || m.quickSticker);
      const compactSeat = !!(slot && count > 4 && hasVisual && d.chatShowDanmaku);

      if (d.chatShowBubbles) {
        if (slot && count > 4) {
          if (compactSeat) {
            // 多人桌启用轻弹幕时，头像旁显示紧凑表情徽章，允许多位牌友同屏回应（最多 3 个）。
            const oppSeats = Object.keys(bubbles)
              .filter(seat => Number(seat) !== room.me && Number(seat) !== m.seat)
              .sort((a, b) => bubbles[a].until - bubbles[b].until);
            while (oppSeats.length >= 3) delete bubbles[oppSeats.shift()];
          } else {
            // 纯文字或仅气泡模式下，限制单一对手文本气泡避免互相遮挡。
            for (const seat of Object.keys(bubbles)) {
              if (Number(seat) !== room.me && !bubbles[seat].compact) delete bubbles[seat];
            }
          }
        }
        // 多人桌开着轻弹幕时，纯文本由轻弹幕完整呈现，不再在 43px 窄位截断显示。
        if (!(slot && count > 4 && !hasVisual && d.chatShowDanmaku)) {
          bubbles[m.seat] = {
            ...m,
            slot,
            side,
            compact: compactSeat,
            until: (closing ? now : m.at) + bubbleLife,
          };
        }
      }

      if (d.chatShowDanmaku && m.text) {
        const phraseId = m.quickSticker ? (quickByTextAndSticker.get(m.text + "#" + m.quickSticker) || 0) : 0;
        const canEcho = m.seat !== room.me && !!(phraseId || !d.quickOnly);
        danmaku = danmaku.filter(item => item.id !== m.id);
        danmaku.push({
          id: m.id,
          seat: m.seat,
          name: room.members[m.seat]?.name || "",
          text: m.text,
          quickSticker: m.quickSticker || 0,
          phraseId,
          canEcho,
          until: (closing ? now : m.at) + danmakuLife,
        });
      }
    }
    danmaku = danmaku.slice(-2);
    patch.chatBubbles = bubbles;
    patch.chatDanmaku = danmaku;
    this.scheduleBubbles(bubbles, danmaku);
  },
  scheduleBubbles(bubbles, danmaku = this.data.chatDanmaku) {
    clearTimeout(this.bubbleTimer);
    const ends = [
      ...Object.values(bubbles || {}).map(m => m.until),
      ...(danmaku || []).map(m => m.until),
    ];
    if (!ends.length) return;
    this.bubbleTimer = setTimeout(() => {
      if (!this.active) return;
      const now = Date.now() + (this.offset || 0);
      const nextBubbles = { ...this.data.chatBubbles };
      for (const seat of Object.keys(nextBubbles)) {
        if (nextBubbles[seat].until <= now) delete nextBubbles[seat];
      }
      const nextDanmaku = (this.data.chatDanmaku || []).filter(item => item.until > now);
      this.setData({ chatBubbles: nextBubbles, chatDanmaku: nextDanmaku });
      this.scheduleBubbles(nextBubbles, nextDanmaku);
    }, Math.max(0, Math.min(...ends) - Date.now() - (this.offset || 0)));
  },
  openChatQuickDock() {
    const d = this.data;
    if (!d.chatReady || d.chatOpen || d.sheet || !this.room?.hand) return;
    this.chatIgnoreTap = Date.now() + 350;
    const pulse = buildChatPulse(this.room, !!d.holdem);
    haptics.tapLight();
    this.setData({
      chatQuickOpen: !d.chatQuickOpen,
      voicePanel: false,
      moreOpen: false,
      chatPulse: pulse,
      ...buildQuickDock(pulse, this._recentStickers),
    });
  },
  dismissChatQuickDock() {
    if (this.data.chatQuickOpen) this.setData({ chatQuickOpen: false });
  },
  openTableChat() {
    if (Date.now() < (this.chatIgnoreTap || 0)) return;
    const d = this.data;
    if (d.chatOpen || !d.chatReady || d.sheet || !this.room?.hand) return;
    clearTimeout(this.bubbleTimer);
    this.markTableChatRead(d.chatLast);
    this.chatOpenedAfter = this.chatReadThrough;
    this.chatIgnoreTap = 0;
    const windowHeight = (wx.getWindowInfo?.() || wx.getSystemInfoSync?.())?.windowHeight || 800;
    const chatShort = windowHeight < 760;
    this.chatHeight = Math.round(windowHeight * .54);
    this.chatFeedHeight = 0;
    const unread = d.chatUnread ? d.chatRows.filter(m => m.seat !== d.me).slice(-d.chatUnread)[0] : null;
    const pulse = buildChatPulse(this.room, !!d.holdem);
    const nextData = { ...d, chatShort, chatPulse: pulse, _recentStickers: this._recentStickers };
    this.setData({
      chatOpen: true, chatQuickOpen: false, voicePanel: false, moreOpen: false,
      chatBubbles: {}, chatDanmaku: [], chatUnread: 0, chatPulse: pulse,
      chatMentions: buildMentions(this.room),
      chatRecentTwo: buildRecentTwo(d.chatRows, this.room.members),
      chatDivider: unread?.id || 0, chatAnchor: anchor(d.chatUnread > 3 ? unread?.id : d.chatLast),
      chatShort, chatAway: d.chatUnread > 3,
      ...picker(nextData, d.chatUnread > 3 ? "" : d.chatLastTab),
    }, () => this.measureChatFeed());
    this.sync();
  },
  dismissTableChat() {
    const patch = { ...closed };
    this.flushChatBubbles(this.room, this.data, patch);
    this.setData(patch);
  },
  chatBackdrop() {
    if (this.data.chatKeyboard) this.hideChatKeyboard();
    else this.dismissTableChat();
  },
  chatHistoryTap() {
    if (this.data.chatKeyboard) this.hideChatKeyboard();
  },
  chatDrag(e) { this.chatTouch = e.touches[0]; },
  chatDrop(e) {
    if (this.data.chatGlance) return this.cancelChatTouch();
    if (!this.chatTouch) return;
    const dy = e.changedTouches[0].clientY - this.chatTouch.clientY;
    this.chatTouch = null;
    if (Math.abs(dy) < 30) return;
    this.chatIgnoreTap = Date.now() + 350;
    if (dy > 0) this.chatBackdrop();
    else this.setData(picker({ ...this.data, _recentStickers: this._recentStickers }, ""), () => this.measureChatFeed());
  },
  glanceTable() {
    if (!this.data.chatKeyboard) this.setData({ chatGlance: true });
  },
  endGlanceTable() {
    if (this.data.chatGlance) this.setData({ chatGlance: false });
  },
  cancelChatTouch() {
    this.chatTouch = null;
    this.chatIgnoreTap = Date.now() + 350;
    this.setData({ chatGlance: false, chatPeek: null });
  },
  applyChatDisplayMode(mode, notify = true) {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = this.data.chatLast;
    if (mode !== "mute") this.chatLastActiveMode = mode;
    const flags = modeFlags(mode);
    const patch = { ...flags };
    if (mode === "mute") Object.assign(patch, { chatBubbles: {}, chatDanmaku: [] });
    else if (mode === "bubble") patch.chatDanmaku = [];
    this.setData(patch);
    savePrefs({ mode, autoClose: this.data.chatAutoClose !== false, recentStickers: this._recentStickers || [] });
    if (notify) {
      toast(mode === "both" ? "桌上显示气泡和轻弹幕" : mode === "bubble" ? "桌上仅显示头像气泡" : "桌上已静默，消息照常接收");
    }
  },
  cycleChatDisplayMode() {
    const order = ["both", "bubble", "mute"];
    const next = order[(order.indexOf(this.data.chatDisplayMode || "both") + 1) % order.length];
    haptics.tapLight();
    this.applyChatDisplayMode(next, true);
  },
  toggleChatBubbles() {
    const next = this.data.chatShowBubbles ? "mute" : (this.chatLastActiveMode || "both");
    this.applyChatDisplayMode(next, true);
  },
  toggleChatAutoClose() {
    const next = !this.data.chatAutoClose;
    haptics.tapLight();
    this.setData({ chatAutoClose: next });
    savePrefs({
      mode: this.data.chatDisplayMode || "both",
      autoClose: next,
      recentStickers: this._recentStickers || [],
    });
  },
  changeChatTab(e) {
    if (Date.now() < (this.chatIgnoreTap || 0)) return;
    const tab = e.currentTarget.dataset.tab;
    const d = this.data;
    if (d.chatKeyboard) this.hideChatKeyboard();
    const next = tab || d.chatLastTab;
    const target = tab ? tab : (d.chatTab ? "" : next);
    this.setData(picker({ ...d, _recentStickers: this._recentStickers }, target), () => {
      this.measureChatFeed();
      if (!d.chatAway) this.chatLatest();
    });
  },
  changeChatStickerCat(e) {
    const cat = e.currentTarget.dataset.cat;
    if (!cat || !stickerCats.includes(cat)) return;
    haptics.tapLight();
    this.setData(picker({ ...this.data, _recentStickers: this._recentStickers }, "stickers", cat));
  },
  peekChatItem(e) {
    const { type, index, sticker } = e.currentTarget.dataset;
    if (type === "quick" || this.data.chatTab === "quick") {
      const item = quick[Number(index)];
      if (item) this.setData({ chatPeek: item });
    } else {
      const id = Number(sticker) || stickerOrder[Number(index)];
      if (id) this.setData({ chatPeek: { sticker: id, text: stickers[id - 1] } });
    }
  },
  clearChatPeek() {
    if (this.data.chatPeek) {
      this.chatIgnoreTap = Date.now() + 350;
      this.setData({ chatPeek: null });
    }
  },
  pickChatItem(e) {
    if (Date.now() < (this.chatIgnoreTap || 0) || this.data.chatPeek) return;
    const { type, fromDock } = e.currentTarget.dataset;
    const isQuick = type ? type === "quick" : this.data.chatTab === "quick";
    const opts = { fromDock: !!fromDock, fromPicker: true };
    return isQuick ? this.sendChatQuick(e, opts) : this.sendChatSticker(e, opts);
  },
  chatLatest() {
    const { chatLast, chatAnchor } = this.data;
    // 切换面板时内容高度会变。交替使用末条和底部锚点，重复操作也能触发滚动。
    const last = anchor(chatLast);
    this.setData({ chatAway: false, chatAnchor: last && last === chatAnchor ? "tail-" + chatLast : last });
  },
  chatScroll(e) {
    const { scrollHeight, scrollTop } = e.detail;
    const height = this.chatFeedHeight;
    if (!height) return;
    const chatAway = scrollHeight - scrollTop - height > 38;
    if (chatAway !== this.data.chatAway) this.setData({ chatAway });
  },
  measureChatFeed() {
    const query = this.createSelectorQuery?.() || wx.createSelectorQuery?.();
    query?.select(".chat-feed").boundingClientRect(rect => {
      if (rect) this.chatFeedHeight = rect.height;
    }).exec();
  },
  hideChatKeyboard() {
    wx.hideKeyboard?.();
    this.setChatKeyboardHeight(0);
  },
  toggleChatKeyboard() {
    if (this.data.chatKeyboard) this.hideChatKeyboard();
    else this.setData({ chatFocus: true });
  },
  chatKeyboardChange(e) {
    if (e.type === "focus" && !e.detail?.height) return;
    this.setChatKeyboardHeight(e.type === "blur" ? 0 : Math.max(0, e.detail?.height || 0));
  },
  setChatKeyboardHeight(height) {
    if (!this.data.chatOpen) return;
    if (height === this.data.chatKeyboard && !!height === this.data.chatFocus) return;
    const space = this.chatHeight - height;
    this.setData({
      chatKeyboard: height, chatFocus: !!height,
      chatHideHead: height > 0 && space < 180, chatInputOnly: height > 0 && space < 110,
    }, () => {
      this.measureChatFeed();
      if (!this.data.chatAway) this.chatLatest();
    });
  },
  editChat(e) {
    const chatDraft = e.detail.value;
    this.setData({ chatDraft, chatCanSend: textAllowed(chatDraft) });
  },
  clearChatDraft() {
    this.setData({ chatDraft: "", chatCanSend: false });
  },
  insertChatChip(e) {
    const snippet = e.currentTarget.dataset.text;
    if (!snippet) return;
    const current = this.data.chatDraft || "";
    const joined = (current ? current + " " : "") + snippet;
    const chatDraft = Array.from(joined).slice(0, 80).join("");
    haptics.tapLight();
    this.setData({ chatDraft, chatCanSend: textAllowed(chatDraft) });
  },
  sendChatText(e) {
    const text = e?.detail?.value ?? this.data.chatDraft;
    if (!textAllowed(text)) return toast("请输入 1～80 个字符");
    return this.sendTableMessage({ text: text.trim() }, { typed: true });
  },
  sendChatQuick(e, opts = {}) {
    const { fromDock = false, fromPicker = false } = typeof opts === "boolean" ? { fromDock: opts } : opts;
    const index = Number(e.currentTarget.dataset.index);
    const phrase = quick[index];
    if (phrase) {
      return this.sendTableMessage({ phraseId: phrase.phraseId }, {
        fromDock: fromDock || !!e.currentTarget.dataset.fromDock,
        fromPicker,
        preview: { text: phrase.text, quickSticker: phrase.sticker },
      });
    }
  },
  sendChatSticker(e, opts = {}) {
    const { fromDock = false, fromPicker = false } = typeof opts === "boolean" ? { fromDock: opts } : opts;
    const explicit = Number(e.currentTarget.dataset.sticker);
    const sticker = explicit || stickerOrder[Number(e.currentTarget.dataset.index)];
    if (sticker) {
      return this.sendTableMessage({ sticker }, {
        fromDock: fromDock || !!e.currentTarget.dataset.fromDock,
        fromPicker,
        preview: { sticker },
      });
    }
  },
  echoChatMessage(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const src = this.data.chatRows.find(m => m.id === id) || (this.data.chatDanmaku || []).find(m => m.id === id);
    if (!src) return;
    const meta = this.data.chatMeta?.[id];
    const phraseId = src.phraseId || meta?.phraseId || 0;
    if (src.sticker) {
      return this.sendTableMessage({ sticker: src.sticker }, {
        allowClosed: true,
        preview: { sticker: src.sticker },
      });
    }
    if (phraseId) {
      return this.sendTableMessage({ phraseId }, {
        allowClosed: true,
        preview: { text: src.text, quickSticker: src.quickSticker },
      });
    }
    if (!this.data.quickOnly && src.text && textAllowed(src.text)) {
      return this.sendTableMessage({ text: src.text }, {
        allowClosed: true,
        preview: { text: src.text },
      });
    }
  },
  retryPendingChat() {
    const pending = this.data.chatPending;
    if (!pending || pending.status !== "failed" || !pending.body) return;
    return this.sendTableMessage(pending.body, {
      typed: !!pending.typed,
      fromPicker: !!pending.fromPicker,
      allowClosed: true,
      preview: pending.preview,
    });
  },
  async sendTableMessage(body, options = false) {
    const opts = typeof options === "boolean" ? { typed: options } : (options || {});
    const { typed = false, fromDock = false, fromPicker = false, allowClosed = false, preview = null } = opts;
    const d = this.data;
    if (!this.live() || !this.messageKey || (!d.chatOpen && !d.chatQuickOpen && !allowClosed) || d.chatSending) return;
    const key = this.messageKey, seq = this.seq, draft = d.chatDraft;
    const prev = this.retryChat;
    const request = prev && prev.phraseId === body.phraseId && prev.text === body.text && prev.sticker === body.sticker ? prev : {
      ...body, requestId: requestId(), code: this.room.code, action: "chat",
      voiceEpoch: this.room.voiceEpoch || 0, chatAfter: d.chatLast,
    };
    this.retryChat = request;
    haptics.tapLight();
    const pendingPreview = preview || (body.text ? { text: body.text } : body.sticker ? { sticker: body.sticker } : {});
    const startPatch = { chatSending: true };
    if (fromDock) startPatch.chatQuickOpen = false;
    if (d.chatOpen) {
      startPatch.chatPending = {
        tempId: request.requestId,
        seat: this.room.me,
        text: pendingPreview.text || "",
        sticker: pendingPreview.sticker || 0,
        quickSticker: pendingPreview.quickSticker || 0,
        status: "sending",
        body,
        typed,
        fromPicker,
        preview: pendingPreview,
      };
      startPatch.chatAnchor = "pending-" + request.requestId;
    }
    this.setData(startPatch);
    try {
      const response = await this.api.send(request);
      if (!this.live(seq) || this.messageKey !== key) return;
      this.retryChat = null;
      if (body.sticker) this.rememberChatSticker(body.sticker);
      const patch = { chatSending: false, chatPending: null };
      if (typed && this.data.chatDraft === draft) Object.assign(patch, { chatDraft: "", chatCanSend: false });
      const shouldAutoClose = fromPicker && !fromDock && this.data.chatOpen && this.data.chatAutoClose;
      this.observeTableChat(this.room, response.messages, patch);
      if (shouldAutoClose) {
        Object.assign(patch, closed);
        this.flushChatBubbles(this.room, { ...this.data, ...patch }, patch);
      }
      this.setData(patch);
      if (typed && this.data.chatKeyboard) this.hideChatKeyboard();
    } catch (err) {
      if (!this.live(seq) || this.messageKey !== key) return;
      const retryable = !!(err.isNetworkError || err.statusCode >= 500);
      if (!retryable) this.retryChat = null;
      const failPatch = { chatSending: false };
      if (this.data.chatOpen && retryable && this.data.chatPending) {
        failPatch.chatPending = { ...this.data.chatPending, status: "failed" };
      } else {
        failPatch.chatPending = null;
      }
      this.setData(failPatch);
      toast(err.code === "score_invalid_input" ? "请检查消息长度或特殊字符" :
        err.code === "rate_limited" ? "发得太快了，稍等一下" : errorText(err));
      if (err.code === "score_action_forbidden" || err.code === "score_not_found") this.sync();
    }
  },
  chatArtError(e) {
    const { src, slot } = e.currentTarget.dataset;
    if (src && src === this.data.art[slot]) this.setData({ ["art." + slot]: "" });
  },
};
module.exports = { chatData, chatMethods, closed };
