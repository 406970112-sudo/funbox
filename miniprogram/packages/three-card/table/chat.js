const Props = require("../../../utils/table-props");
const { requestId, errorText } = require("./api");
const { chatLines } = require("./audio");
const haptics = require("../../../utils/haptics");
const { isMyTurn } = require("../shared/turn-reminder");
const { dictationMethods, idleMic } = require("./chat-dictation");

const {
  quick, phraseAt, roomPhraseIds, stickers, stickerOrder, quickByTextAndSticker, faceDetails, choicesFor, picker, recordUsage,
  pinChatChoice, validPhrase, sceneFor, stickerMotion, reactionNames, reactionText,
} = require("./chat-choices");
const quickReplyChips = ["等我一下", "这把稳了", "哈哈哈哈"];
const bubbleLife = 4600;
const danmakuLife = 6000;
const danmakuLimit = 3;
const danmakuFade = 260;
const recentWindow = 30000;
const historyLimit = 60;
const readMarksKey = "funbox.tableChat.read.v1";
const prefsKey = "funbox.tableChat.prefs.v1";
const toast = title => wx.showToast({ title, icon: "none" });
const closed = {
  ...idleMic,
  chatOpen: false, chatQuickOpen: false, chatKeyboard: 0, chatDivider: 0, chatAnchor: "",
  chatPeek: null, chatRecipient: null, chatDetail: 0, chatGlance: false, chatAway: false, chatFocus: false,
};
const emptyPulse = {
  myTurn: false, nextIsMe: false, ended: false, vote: false,
  pot: 0, handNumber: 0, unit: "局", statusText: "",
};
const empty = {
  ...closed, chatReady: false, chatBubbles: {}, chatDanmaku: [], chatHandOverlap: {}, chatLobbyLines: 0, chatRows: [], chatMeta: {},
  chatRecentTwo: [], chatPreview: null, chatPending: null, chatLast: 0, chatDraft: "", chatCanSend: false, chatLength: 0,
  chatSending: false, chatUnread: 0, chatTab: "quick", chatCategory: "",
  chatLastTab: "quick", chatPulse: emptyPulse, chatMentions: [],
  chatPage: 0, chatPages: [], chatCategories: [], chatOneRow: false, chatPin: "", chatDockPhrases: [], chatDockStickers: [],
};

function autoCloseEnabled(lobby) {
  try {
    const saved = wx.getStorageSync(prefsKey)?.autoClose;
    return typeof saved === "boolean" ? saved : lobby;
  } catch {
    return lobby;
  }
}

function buildChatPulse(room, holdem = false) {
  if (room?.pulse) return { ...emptyPulse, ...room.pulse };
  const unit = holdem ? "手" : "局";
  const h = room?.hand;
  if (!room?.members?.length) return { ...emptyPulse, unit };
  const count = room.members.length;
  if (!h) {
    const waiting = room.members.filter(p => !p.ready);
    const missing = (holdem ? 2 : 3) - count;
    const hint = !room.members[room.me]?.ready ? "等你准备" : missing > 0 ? "还差 " + missing + " 人" :
      waiting.length > 1 ? "等 " + waiting.length + " 人准备" : waiting.length ? "等" + waiting[0].name + "准备" :
      room.me === 0 ? "可以开局了" : "等房主开局";
    return { ...emptyPulse, lobby: true, statusText: (count - waiting.length) + "/" + count + " 已准备 · " + hint };
  }
  const ended = h.turn < 0;
  const vote = !!h.vote || !!room.rematch;
  const mine = h.players?.[room.me];
  const folded = !!(mine?.out || mine?.folded);
  const myTurn = isMyTurn(room, holdem);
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
  let statusText = actorName ? actorName + " 行动中" : "";
  if (vote) statusText = "表决确认中";
  else if (ended) statusText = "本" + unit + "已结束";
  else if (folded) statusText = "已弃牌 · 观战中";
  else if (myTurn) statusText = "轮到你了";
  else if (nextIsMe) statusText = actorName + "行动中 · 下一位是你";
  return {
    folded,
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

function directedText(m, members) {
  if (m.chatTarget == null) return "";
  if (m.propId) {
    const pair = Props.replyRecipe(m,false);
    return Props.caption(m.propId, members?.[m.chatTarget]?.name) + (pair ? " · "+pair.name : "");
  }
  return reactionText(m.sticker, members?.[m.chatTarget]?.name || "牌友") || "";
}

// 等待页常驻预览与牌桌弹幕共用五秒合并规则，定向互动不能跟发。
function summarize(m, room, quickOnly, chains) {
  const phraseId = m.quickSticker ? ((room.talkGame ? roomPhraseIds : quickByTextAndSticker).get(m.text + "#" + m.quickSticker) || 0) : 0;
  const reaction = directedText(m, room.members);
  const group = reaction ? "" : m.sticker ? "s" + m.sticker : phraseId ? "q" + phraseId : "";
  const prev = group && chains.get(group);
  const chain = prev && m.at - prev.firstAt < 5000 ? prev : { firstAt: m.at, people: new Set() };
  chain.people.add(m.seat);
  if (group) chains.set(group, chain);
  return {
    id: m.id, group, seats: Array.from(chain.people), seat: m.seat,
    name: room.members[m.seat]?.name || "", text: reaction || m.text || "",
    sticker: m.sticker || 0, quickSticker: m.quickSticker || 0, phraseId,
    canEcho: !reaction && !chain.people.has(room.me) && !!(group || !quickOnly),
  };
}

// 进场和上移动画期间，按气泡最终落点判断，行距与 chat.wxss 的 --step 一致。
function overlapsHand(stack, row, fromBottom, cards, peeking) {
  const radius = stack.height / 2;
  const centerY = stack.bottom - fromBottom * (stack.height + 4) - radius;
  // 扇形的两张边牌各转 15°，真实宽高取自中牌。搓牌时三张牌各自移动和缩放。
  const fan = !peeking && cards.length === 3;
  return cards.some((card, i) => {
    if (row.right <= card.left || row.left >= card.right || centerY + radius <= card.top || centerY - radius >= card.bottom) return false;
    const face = fan ? cards[1] : card;
    const w = (face.right - face.left) / 2, h = (face.bottom - face.top) / 2;
    const corner = w * .24; // 牌面圆角为牌宽的 12%。
    const angle = fan ? (i - 1) * Math.PI / 12 : 0;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const cx = (card.left + card.right) / 2, dy = centerY - (card.top + card.bottom) / 2;
    // 沿胶囊中线每 3px 取一点，转回牌面坐标，排除旋转后外接框中的空角。
    const length = row.right - row.left - 2 * radius;
    const steps = Math.max(1, Math.ceil(length / 3));
    for (let j = 0; j <= steps; j++) {
      const dx = row.left + radius + length * j / steps - cx;
      const x = Math.max(0, Math.abs(dx * cos + dy * sin) - w + corner);
      const y = Math.max(0, Math.abs(dy * cos - dx * sin) - h + corner);
      if (x * x + y * y < (radius + corner - .5) ** 2) return true;
    }
    return false;
  });
}

function flight(hand, me, from, to) {
  if (!hand) {
    // 等待页是两列等宽座位，位移以 rpx 为单位。
    return { dx: (from % 2 - to % 2) * 354, dy: (Math.floor(from / 2) - Math.floor(to / 2)) * 126 };
  }
  const players = hand.others || hand.players || [];
  const point = i => i === me ? { x: 10, y: 104 } : players.find(p => p.i === i);
  const a = point(from), b = point(to);
  if (!a || !b) return {};
  return { dx: a.x - b.x, dy: (a.y - b.y) * 0.6 };
}

function buildRecentTwo(rows, members) {
  return (rows || []).slice(-2).map(m => ({
    id: m.id,
    seat: m.seat,
    name: members?.[m.seat]?.name || "",
    text: directedText(m, members) || m.text || (m.sticker ? "[" + (stickers[m.sticker - 1] || "表情") + "]" : ""),
    sticker: m.sticker || 0,
    quickSticker: m.quickSticker || 0,
  }));
}

function buildMeta(rows, prevMeta, me, handNumber, quickOnly, room) {
  const { members } = room;
  const meta = {};
  let prevRound = 0;
  for (const m of rows) {
    const existing = prevMeta?.[m.id];
    const round = existing?.round ?? handNumber ?? 0;
    const showRound = round > 0 && round !== prevRound;
    if (round > 0) prevRound = round;
    const phraseId = existing?.phraseId ?? (m.quickSticker && m.text ? ((room.talkGame ? roomPhraseIds : quickByTextAndSticker).get(m.text + "#" + m.quickSticker) || 0) : 0);
    const canEcho = m.chatTarget == null && m.seat !== me && !!(m.sticker || phraseId || (!quickOnly && m.text));
    meta[m.id] = { round, showRound, phraseId, canEcho, reaction: directedText(m, members) };
  }
  return meta;
}

const chatData = {
  ...empty,
  chatAutoClose: false,
  chatQuick: quick,
  chatStickers: stickers,
  chatStickerOrder: stickerOrder,
  chatStickerDetails: faceDetails,
  chatReactions: Object.entries(reactionNames).map(([id, text]) => ({ sticker: Number(id), text })),
  chatReplyChips: quickReplyChips,
};

const anchor = id => id ? "msg-" + id : "";
const textAllowed = s => !!s.trim() && Array.from(s.trim()).length <= 80 &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(s.trim());

function chatKey(room, account) {
  const member = room.members?.[room.me];
  if (!room.chatEnabled || room.final || room.viewer || !member) return "";
  // 六位房号可复用。新版从等待页起使用同一个聊天标识，老牌桌仍以首次发牌时间区分。
  const first = room.records?.[0] || room.hand;
  const deal = first?.events?.[0];
  const table = room.roomId || room.chatId || [room.code, deal?.kind === "deal" ? deal.at : 0].join("/");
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
const dockItems = choices => ({
  chatDockPhrases: choices.dock, chatDockStickers: choices.stickers.slice(0, 4), chatPin: choices.pin?.text || "",
});
const chatMethods = {
  ...Props.methods,
  ...dictationMethods,
  resetTableChat() {
    this.cancelChatDictation();
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.messageKey = "";
    this.chatReadThrough = 0;
    this.chatHistoryPending = false;
    this.retryChat = null;
    this.chatChoices = null;
    this.chatChains = new Map();
    this.chatLobbyLayout = null;
    this.chatHandMeasure = null;
    return { ...empty };
  },
  pauseTableChat() {
    this.cancelChatDictation();
    this.chatHandMeasure = null;
    this.chatChains?.clear();
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.setData({ ...closed, chatSending: false, chatPending: null, chatBubbles: {}, chatDanmaku: [] });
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
      Object.assign(patch, this.resetTableChat(), { chatReady: !!key });
      this.messageKey = key;
    }
    if (!room.talkGame) this.updateProps(room);
    if (!key) return;
    if (patch.mode === "lobby") this.measureLobbyChat();
    if (patch.mode === "table" && this.data.chatDanmaku.length) this.measureHandChat();
    const pulse = buildChatPulse(room, !!this.data.holdem);
    if (changed || !!this.data.chatPulse.lobby !== !!pulse.lobby) patch.chatAutoClose = autoCloseEnabled(!!pulse.lobby);
    patch.chatPulse = pulse;
    // 开局只收起等待页的浮层，保留同一桌的已读位置、消息和输入草稿。
    if (!changed && this.data.chatPulse.lobby && room.hand) {
      clearTimeout(this.bubbleTimer);
      this.chatOpenedAfter = null;
      this.chatChoices = null;
      this.chatChains.clear();
      Object.assign(patch, closed, { chatPreview: null, chatBubbles: {}, chatDanmaku: [] });
    } else if (!changed) this.refreshChatScene(patch, pulse);
    const target = this.data.chatRecipient;
    if (target && (room.members[target.seat]?.id !== target.id || patch.sheet || patch.duel)) patch.chatRecipient = null;
    patch.chatMentions = buildMentions(room);
    if (changed || resuming) {
      // 另一张同桌页面可能已经读过这些消息，回到前台时同步更新角标。
      this.chatReadThrough = Math.max(this.chatReadThrough, savedPosition(key));
      if (!changed) patch.chatUnread = unreadCount(this.data.chatRows, room.me, this.chatReadThrough);
    }
    const closing = this.data.chatOpen && patch.chatOpen === false;
    if (closing || patch.quickOnly || patch.sheet) this.cancelChatDictation();
    if (!messages?.length && !closing) return;
    const d = { ...this.data, ...patch };
    const silent = changed || resuming || this.chatHistoryPending;
    if (closing && !silent) this.flushChatBubbles(room, d, patch);
    const rows = (messages || [])
      .filter(m => Number.isSafeInteger(m?.id) && m.id > d.chatLast && Number.isInteger(m.seat) && room.members[m.seat])
      .sort((a, b) => a.id - b.id)
      .filter((m, i, all) => !i || m.id !== all[i - 1].id);
    if (!rows.length) return;
    const stage = Props.stage(this);
    const directed = rows.filter(m => m.chatTarget != null);
    if (stage) stage.events(directed, Date.now() + (this.offset || 0));
    else if (this.peekSession && !silent && directed.length) {
      // 道具分包尚未就绪时仍更新聊天记录，不在手牌上播放备用动画。
      const pending = this.peekSession.pending || [];
      this.peekSession.pending = pending.concat(directed).slice(-historyLimit);
    }
    patch.chatRows = d.chatRows.concat(rows).slice(-historyLimit);
    patch.chatMeta = buildMeta(patch.chatRows, d.chatMeta, room.me, room.hand?.number || 0, !!d.quickOnly, room);
    patch.chatRecentTwo = buildRecentTwo(patch.chatRows, room.members);
    patch.chatLast = rows[rows.length - 1].id;
    if (!room.hand || room.talkGame) {
      // 历史恢复、打开聊天时也更新常驻预览，不回放旧消息的座位动画。
      const chains = new Map();
      for (const m of patch.chatRows) patch.chatPreview = summarize(m, room, d.quickOnly, chains);
    }
    if (!silent) {
      const now = Date.now() + (this.offset || 0);
      const fresh = rows.filter(m => !((stage || this.peekSession) && m.chatTarget != null) && m.id > this.chatReadThrough && now - m.at < bubbleLife);
      if (fresh.length) this.audio?.chatMessage?.(patch.chatMeta[patch.chatLast].phraseId, fresh.some(m => m.seat !== room.me));
    }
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
    if (d.sheet || d.voicePanel || d.moreOpen || (room.talkGame && room.talkGame !== "zombie")) return;
    const now = Date.now() + (this.offset || 0);
    const bubbles = { ...(patch.chatBubbles || d.chatBubbles) };
    let danmaku = (patch.chatDanmaku || d.chatDanmaku || []).filter(item => item.until > now);
    const count = room.members.length;
    // 记录每个同款的首发时间，穿插其他消息或本人重复发送不会重置五秒窗口。
    const chains = this.chatChains || (this.chatChains = new Map());
    for (const m of rows) {
      if (m.chatTarget != null && (this.peekSession || Props.stage(this))) continue;
      if (!Number.isFinite(m.at) || now - m.at >= (closing ? recentWindow : danmakuLife)) continue;
      // 延迟到达的消息可以留在左侧，但不重播已经过期的头像表情。
      const start = closing ? now : m.at;
      const seat = m.chatTarget ?? m.seat;
      const slot = (seat + count - room.me) % count;
      const side = slot === 0 ? "self" : slot * 2 <= count ? "left" : "right";
      const hasVisual = !!(m.sticker || m.quickSticker);
      const crowded = slot !== 0 && count > 4;
      if (start + bubbleLife > now && (hasVisual || (room.hand && !crowded))) {
        if (crowded) {
          // 多人桌最多同时显示三个对手的表情徽章，长文本保留在弹幕里。
          const others = Object.keys(bubbles)
            .filter(i => Number(i) !== room.me && Number(i) !== seat)
            .sort((a, b) => bubbles[a].until - bubbles[b].until);
          while (others.length >= 3) delete bubbles[others.shift()];
        }
        bubbles[seat] = {
          ...(m.chatTarget != null ? flight(patch.hand || d.hand, room.me, m.seat, seat) : {}),
          motion: stickerMotion(m.sticker),
          ...m, slot, side, compact: hasVisual && (crowded || slot === 0),
          until: start + bubbleLife,
        };
      }
      if (m.text || m.sticker) {
        const summary = summarize(m, room, d.quickOnly, chains);
        danmaku = danmaku.filter(item => item.id !== m.id && (!summary.group || item.group !== summary.group));
        const until = start + danmakuLife;
        danmaku.push({ ...summary, until, leaving: until - now <= danmakuFade });
      }
    }
    danmaku = danmaku.slice(-danmakuLimit);
    patch.chatBubbles = bubbles;
    patch.chatDanmaku = danmaku;
    if (room.hand && danmaku.length) this.measureHandChat();
    if (!room.hand && danmaku.length && patch.mode !== "lobby") this.measureLobbyChat();
    this.scheduleBubbles(bubbles, danmaku);
  },
  onHandMotionEnd({ detail }) {
    if (!this.data.chatDanmaku.length) return;
    if (detail.propertyName === "transform" || ["show-card", "hand-nudge", "peek-turn"].includes(detail.animationName)) {
      this.measureHandChat();
    }
  },
  measureHandChat() {
    if (this.data.talkGame) return;
    if (this.data.holdem || this.data.sichuan) return;
    const request = {};
    this.chatHandMeasure = request;
    wx.nextTick?.(() => {
      const current = () => this.active && this.chatHandMeasure === request &&
        this.data.mode === "table" && this.data.chatDanmaku.length;
      if (!current()) return;
      const query = this.createSelectorQuery?.() || wx.createSelectorQuery?.();
      if (!query) return;
      query.select(".chat-danmaku").boundingClientRect();
      query.selectAll(".chat-danmaku-item").boundingClientRect();
      query.selectAll(".my-hand .card").boundingClientRect();
      query.exec(([stack, rows, cards]) => {
        if (!current() || !stack || !cards || rows?.length !== this.data.chatDanmaku.length) return;
        const { peek, chatHandOverlap } = this.data;
        const overlap = {};
        rows.forEach((row, index) => {
          if (overlapsHand(stack, row, rows.length - index - 1, cards, peek && peek.phase !== "return")) {
            overlap[row.dataset.id] = true;
          }
        });
        const ids = Object.keys(overlap);
        if (ids.length !== Object.keys(chatHandOverlap).length || ids.some(id => !chatHandOverlap[id])) {
          this.setData({ chatHandOverlap: overlap });
        }
      });
    });
  },
  measureLobbyChat() {
    if (this.data.talkGame) return;
    // 等待本次房间更新渲染完成，按实际座位区和固定操作栏之间的留白排布。
    const key = this.messageKey;
    wx.nextTick?.(() => {
      if (!this.active || key !== this.messageKey || this.data.mode !== "lobby" || this.data.chatOpen) return;
      const query = this.createSelectorQuery?.() || wx.createSelectorQuery?.();
      if (!query) return;
      query.select(".lobby-footnote-center").boundingClientRect();
      query.select(".lobby-dock").boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec(([foot, dock, viewport]) => {
        if (!foot || !dock || !viewport || !this.active || key !== this.messageKey || this.data.mode !== "lobby") return;
        // 缓存未滚动时的间距，滚动时只换算行数。行距对应 lobby-chat.wxss 的 --step。
        this.chatLobbyLayout = { space: dock.top - foot.bottom - viewport.scrollTop, step: dock.bottom <= 610 ? 31 : 35 };
        this.fitLobbyChat(viewport.scrollTop);
      });
    });
  },
  fitLobbyChat(scrollTop) {
    const { space, step } = this.chatLobbyLayout;
    // 给操作栏和说明文字留出 7px，放不下一行时在原预览位显示最新消息。
    const lines = Math.min(danmakuLimit, Math.max(0, Math.floor((space + scrollTop - 7) / step)));
    if (lines !== this.data.chatLobbyLines) this.setData({ chatLobbyLines: lines });
  },
  onPageScroll({ scrollTop }) {
    if (this.data.mode === "lobby" && this.chatLobbyLayout) this.fitLobbyChat(scrollTop);
  },
  onResize() {
    if (this.data.mode === "lobby" && this.data.chatReady) this.measureLobbyChat();
    if (this.data.mode === "table" && this.data.chatDanmaku.length) this.measureHandChat();
  },
  scheduleBubbles(bubbles, danmaku = this.data.chatDanmaku) {
    clearTimeout(this.bubbleTimer);
    const ends = [
      ...Object.values(bubbles || {}).map(m => m.until),
      ...(danmaku || []).map(m => m.leaving ? m.until : m.until - danmakuFade),
    ];
    if (!ends.length) return;
    this.bubbleTimer = setTimeout(() => {
      if (!this.active) return;
      const now = Date.now() + (this.offset || 0);
      const nextBubbles = { ...this.data.chatBubbles };
      for (const seat of Object.keys(nextBubbles)) {
        if (nextBubbles[seat].until <= now) delete nextBubbles[seat];
      }
      const nextDanmaku = (this.data.chatDanmaku || [])
        .filter(item => item.until > now)
        .map(item => item.until - now <= danmakuFade ? { ...item, leaving: true } : item);
      if (nextDanmaku.length && nextDanmaku.length !== this.data.chatDanmaku.length && this.data.mode === "table") {
        this.measureHandChat();
      }
      this.setData({ chatBubbles: nextBubbles, chatDanmaku: nextDanmaku });
      this.scheduleBubbles(nextBubbles, nextDanmaku);
    }, Math.max(0, Math.min(...ends) - Date.now() - (this.offset || 0)));
  },
  openChatReactions(e) {
    const d = this.data;
    const seat = Number(e.currentTarget.dataset.i);
    const stage = Props.stage(this);
    const full = e.type === "longpress";
    // 长按只进道具库，不触发比牌、登录或个人资料。
    if (full && (!stage || !d.chatReady || d.duel || d.propBlocked || seat === this.room?.me)) return;
    if (d.duel || (!stage && this.canChooseOpponent?.())) return this.selectOpponent(e);
    if (!d.chatReady) {
      if (d.holdem && d.mode !== "lobby") this.openSheet("person", seat);
      return;
    }
    if (seat === this.room?.me) return this.loginProps();
    const member = this.room?.members?.[seat];
    if (!member || d.sheet || d.chatOpen || d.chatSending) return;
    if (stage) {
      if (stage.page !== this) this.updateProps();
      this.setData({ chatQuickOpen:false, chatPeek:null, voicePanel:false, moreOpen:false });
      stage.open(seat, full);
      return;
    }
    this.setData({ chatRecipient: { seat, id: member.id, name: member.name }, chatQuickOpen: false,
      chatPeek: null, voicePanel: false, moreOpen: false });
  },
  closeChatReactions() {
    this.setData({ chatRecipient: null });
  },
  chatMemberProfile() {
    const seat = this.data.chatRecipient?.seat;
    this.closeChatReactions();
    if (seat != null && this.data.holdem) this.openSheet("person", seat);
  },
  sendChatReaction(e) {
    const target = this.data.chatRecipient;
    const sticker = Number(e.currentTarget.dataset.sticker);
    this.closeChatReactions();
    if (!target || !reactionNames[sticker] || this.room?.members?.[target.seat]?.id !== target.id) return;
    return this.sendTableMessage({ sticker, chatTarget: target.seat }, { allowClosed: true });
  },
  refreshChatScene(patch, pulse = this.data.chatPulse) {
    const d = this.data;
    if (!this.chatChoices || d.chatPeek || !(d.chatQuickOpen || d.chatOpen)) return;
    const scene = sceneFor(pulse, patch.left === undefined ? d.left : patch.left);
    if (scene === this.chatChoices.scene) return;
    this.chatChoices = choicesFor(this, scene);
    if (d.chatQuickOpen) Object.assign(patch, dockItems(this.chatChoices));
    else if (d.chatTab === "quick" && d.chatCategory === "推荐") Object.assign(patch, picker(this.chatChoices, "quick"));
  },
  openChatQuickDock(e) {
    const d = this.data;
    if (!d.chatReady || d.chatOpen || d.sheet || !this.room) return;
    if (d.chatQuickOpen) return this.dismissChatQuickDock();
    this.chatIgnoreEntryTap = e?.type === "longpress" ? Date.now() + 350 : 0;
    this.chatChoices = choicesFor(this, sceneFor(buildChatPulse(this.room, !!d.holdem), d.left));
    haptics.tapLight();
    this.setData({
      chatQuickOpen: true, voicePanel: false, moreOpen: false, chatPeek: null,
      chatRecipient: null, ...dockItems(this.chatChoices),
    });
  },
  dismissChatQuickDock() {
    if (this.data.chatQuickOpen) this.setData({ chatQuickOpen: false, chatPeek: null });
  },
  openTableChat(e) {
    const d = this.data;
    if (d.chatQuickOpen && !e?.currentTarget?.dataset?.dock && Date.now() < this.chatIgnoreEntryTap) return;
    if (d.chatOpen || !d.chatReady || d.sheet || !this.room) return;
    this.chatSession = (this.chatSession || 0) + 1;
    clearTimeout(this.bubbleTimer);
    this.markTableChatRead(d.chatLast);
    this.chatOpenedAfter = this.chatReadThrough;
    this.chatIgnoreTap = 0;
    this.chatFeedHeight = 0;
    const unread = d.chatUnread ? d.chatRows.filter(m => m.seat !== d.me).slice(-d.chatUnread)[0] : null;
    const pulse = buildChatPulse(this.room, !!d.holdem);
    this.chatChoices = choicesFor(this, sceneFor(pulse, d.left));
    const focusId = Number(e?.currentTarget?.dataset?.id);
    const typing = !!e?.currentTarget?.dataset?.compose && !d.quickOnly;
    this.setData({
      chatOpen: true, chatQuickOpen: false, chatRecipient: null, chatDetail: 0, voicePanel: false, moreOpen: false,
      chatBubbles: {}, chatDanmaku: [], chatUnread: 0, chatPulse: pulse,
      chatMentions: buildMentions(this.room),
      chatRecentTwo: buildRecentTwo(d.chatRows, this.room.members),
      chatDivider: unread?.id || 0, chatAnchor: anchor(focusId || d.chatLast), chatAway: !!focusId && focusId < d.chatLast,
      chatFocus: typing,
      ...picker(this.chatChoices, typing ? "" : d.chatQuickOpen ? "quick" : d.chatLastTab),
    }, () => this.measureChatFeed());
    this.sync();
  },
  dismissTableChat() {
    this.cancelChatDictation();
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
    else this.setData(picker(this.chatChoices, ""), () => this.measureChatFeed());
  },
  glanceTable() {
    this.setData({ chatGlance: true });
  },
  endGlanceTable() {
    if (this.data.chatGlance) this.setData({ chatGlance: false });
  },
  cancelChatTouch() {
    this.chatTouch = null;
    this.chatIgnoreTap = Date.now() + 350;
    this.setData({ chatGlance: false, chatPeek: null });
  },
  toggleChatAutoClose() {
    const next = !this.data.chatAutoClose;
    haptics.tapLight();
    this.setData({ chatAutoClose: next });
    try {
      wx.setStorageSync(prefsKey, { autoClose: next });
    } catch {}
  },
  changeChatTab(e) {
    if (Date.now() < (this.chatIgnoreTap || 0) || !this.chatChoices) return;
    const d = this.data;
    const target = e.currentTarget.dataset.tab || (d.chatTab ? "" : d.chatLastTab);
    if (d.chatKeyboard) this.hideChatKeyboard();
    const resized = target !== d.chatTab || d.chatOneRow;
    this.setData(picker(this.chatChoices, target), () => {
      if (resized) {
        this.measureChatFeed();
        if (!d.chatAway) this.chatLatest();
      }
    });
  },
  changeChatCategory(e) {
    const cat = e.currentTarget.dataset.category;
    if (!this.data.chatCategories.includes(cat) || !this.chatChoices || this.data.chatCategory === cat) return;
    haptics.tapLight();
    const patch = picker(this.chatChoices, this.data.chatTab, cat);
    const resized = this.data.chatOneRow !== patch.chatOneRow;
    this.setData(patch, () => {
      if (resized) {
        this.measureChatFeed();
        if (!this.data.chatAway) this.chatLatest();
      }
    });
  },
  toggleChatDetail(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ chatDetail: this.data.chatDetail === id ? 0 : id });
  },
  changeChatPage(e) {
    const chatPage = Number(e.detail?.current ?? e.currentTarget.dataset.page);
    if (this.data.chatPages[chatPage] && this.data.chatPage !== chatPage) {
      this.setData({ chatPage, chatPeek: null });
    }
  },
  peekChatItem(e) {
    const { type, index, sticker } = e.currentTarget.dataset;
    const word = (type || this.data.chatTab) === "quick";
    const item = word ? phraseAt(this, Number(index)) : null;
    const id = word ? item?.sticker : Number(sticker) || stickerOrder[Number(index)];
    if (!stickers[id - 1] || (word && !validPhrase(this, item))) return;
    const key = word ? "q" + item.phraseId : "s" + id;
    haptics.tapLight();
    this.setData({ chatPeek: {
      key, sticker: id, text: item?.text || stickers[id - 1], detail: word ? "" : faceDetails[id - 1],
      pinned: key === this.chatChoices?.pin?.key, phraseId: item?.phraseId || 0, spoken: (this.data.sichuan || this.data.sangong) ? !!item?.phraseId : chatLines.includes(item?.phraseId),
    } });
  },
  previewChatVoice() {
    if (this.data.chatPeek?.spoken) this.audio?.chatMessage?.(this.data.chatPeek.phraseId);
  },
  toggleChatPin() {
    const d = this.data;
    if (!d.chatPeek || !this.chatChoices) return;
    pinChatChoice(this, d.chatPeek.key);
    this.chatChoices = choicesFor(this, sceneFor(d.chatPulse, d.left));
    this.chatIgnoreTap = Date.now() + 350;
    this.setData(d.chatQuickOpen ? { ...dockItems(this.chatChoices), chatPeek: null } :
      { ...picker(this.chatChoices, d.chatTab, d.chatCategory), chatPage: d.chatPage });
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
    this.cancelChatDictation(true);
    if (this.data.chatKeyboard) this.hideChatKeyboard();
    else if (!this.data.quickOnly) this.setData({ chatTab: "", chatFocus: true }, () => this.measureChatFeed());
  },
  chatKeyboardChange(e) {
    if (e.type === "focus" && this.chatDictation) this.cancelChatDictation(true);
    if (e.type === "blur") this.chatCaret = -1;
    if (e.type === "focus" && !e.detail?.height) return;
    this.setChatKeyboardHeight(e.type === "blur" ? 0 : Math.max(0, e.detail?.height || 0));
  },
  setChatKeyboardHeight(height) {
    if (!this.data.chatOpen) return;
    if (height === this.data.chatKeyboard && !!height === this.data.chatFocus) return;
    this.setData({ chatKeyboard: height, chatFocus: !!height }, () => {
      this.measureChatFeed();
      if (!this.data.chatAway) this.chatLatest();
    });
  },
  setChatDraft(chatDraft, patch) {
    this.setData({ chatDraft, chatCanSend: textAllowed(chatDraft), chatLength: Array.from(chatDraft).length, ...patch });
  },
  editChat(e) {
    this.cancelChatDictation(true);
    this.chatCaret = e.detail.cursor ?? -1;
    this.setChatDraft(e.detail.value, { chatCursor: -1 });
  },
  clearChatDraft() {
    if (this.data.chatMic) return this.cancelChatDictation();
    this.cancelChatDictation();
    this.setChatDraft("", { chatCursor: -1 });
  },
  insertChatChip(e) {
    const snippet = e.currentTarget.dataset.text;
    if (!snippet) return;
    this.cancelChatDictation(true);
    const current = this.data.chatDraft || "";
    if (Array.from(current).length > 80) return toast("请先删减到 80 字以内");
    const joined = (current ? current + " " : "") + snippet;
    const chatDraft = Array.from(joined).slice(0, 80).join("");
    haptics.tapLight();
    this.setChatDraft(chatDraft, { chatCursor: -1 });
  },
  sendChatText(e) {
    if (this.data.quickOnly || (this.data.chatMic && !this.data.chatMicText)) return;
    const text = this.chatDictation ? this.data.chatDraft : e?.detail?.value ?? this.data.chatDraft;
    if (!textAllowed(text)) return toast("请输入 1～80 个字符");
    return this.sendTableMessage({ text: text.trim() }, { typed: true });
  },
  sendChatQuick(e, opts = {}) {
    const { fromDock = false, fromPicker = false } = typeof opts === "boolean" ? { fromDock: opts } : opts;
    const index = Number(e.currentTarget.dataset.index);
    const phrase = phraseAt(this, index);
    if (validPhrase(this, phrase)) {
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
    if (stickers[sticker - 1]) {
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
    if (!src || src.chatTarget != null) return;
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
    this.cancelChatDictation(typed);
    const key = this.messageKey, seq = this.seq, draft = d.chatDraft, chatSession = this.chatSession;
    const prev = this.retryChat;
    const request = prev && prev.phraseId === body.phraseId && prev.text === body.text && prev.sticker === body.sticker && prev.chatTarget === body.chatTarget ? prev : {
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
      recordUsage(this, body);
      const patch = { chatSending: false, chatPending: null };
      if (this.chatChoices && this.data.chatOpen && (body.phraseId || body.sticker)) {
        const field = body.phraseId ? "wordCat" : "faceCat";
        this.chatChoices[field] = "常用";
        if (this.data.chatTab === (body.phraseId ? "quick" : "stickers")) {
          patch.chatCategories = this.data.chatCategories.map(cat => cat === "热门" ? "常用" : cat);
          if (this.data.chatCategory === "热门") patch.chatCategory = "常用";
        }
      }
      if (typed && this.data.chatDraft === draft) Object.assign(patch, { chatDraft: "", chatCanSend: false, chatLength: 0, chatCursor: -1 });
      // 旧回执不能收起后来重新打开的面板，也不能打断下一条草稿。
      const samePanel = this.data.chatOpen && this.chatSession === chatSession && this.data.chatDraft === draft;
      const shouldAutoClose = samePanel && this.data.chatAutoClose && !fromDock &&
        (fromPicker || (typed && !this.data.chatPulse.lobby));
      this.observeTableChat(this.room, response.messages, patch);
      if (shouldAutoClose) {
        Object.assign(patch, closed);
        this.flushChatBubbles(this.room, { ...this.data, ...patch }, patch);
      }
      this.setData(patch);
      if (typed && samePanel && this.data.chatKeyboard && this.data.chatPulse.lobby) this.hideChatKeyboard();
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
