const { requestId, errorText } = require("./api");

// 编号用于消息记录和桌上气泡。新表情排在首位，旧消息仍按原编号显示。
const stickers = [
  "笑死我了", "比心", "偷偷看牌", "稳了", "惊呆", "漂亮", "太难了", "真的假的", "震惊",
  "心虚了", "嘘", "研究一下", "认输", "哭成河", "牌烫手", "拿下", "晕了", "求好牌", "快点呀",
  "气鼓鼓", "就这？", "等一下", "略略略", "等睡着",
];
const stickerOrder = [10, 15, 7, 1, 17, 4, 3, 11, 12, 18, 13, 19, 9, 16, 23, 21, 22, 6, 14, 20, 8, 5, 2, 24];
// phraseId 2–7 仍为旧版保留。切换页签、排序不能改变发送编号。
const quick = [
  { phraseId: 1, text: "这也能赢！", sticker: 9 },
  { phraseId: 8, text: "好牌！", sticker: 3 },
  { phraseId: 9, text: "你在演我？", sticker: 8 },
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
const faces = stickerOrder.map(sticker => ({ sticker, text: stickers[sticker - 1] }));
const bubbleLife = 4600;
const recentWindow = 30000;
const historyLimit = 60;
const toast = title => wx.showToast({ title, icon: "none" });
const closed = {
  chatOpen: false, chatKeyboard: 0, chatDivider: 0, chatAnchor: "",
  chatPeek: null, chatGlance: false, chatAway: false, chatFocus: false,
};
const empty = {
  ...closed, chatReady: false, chatBubbles: {}, chatRows: [], chatLast: 0,
  chatDraft: "", chatCanSend: false, chatSending: false, chatUnread: 0, chatTab: "quick",
  chatQuickPage: 0, chatFacePage: 0, chatLastTab: "quick",
};
const chatData = { ...empty, chatShowBubbles: true, chatQuick: quick, chatStickers: stickers, chatStickerOrder: stickerOrder };
function picker(d, tab, step = 0) {
  if (!tab) return { chatTab: "", chatPeek: null };
  const isQuick = tab === "quick";
  const key = isQuick ? "chatQuickPage" : "chatFacePage";
  const items = isQuick ? quick : faces;
  const size = isQuick ? 3 : d.chatShort ? 6 : 12;
  const pages = Math.ceil(items.length / size);
  const page = (d[key] + step + pages) % pages;
  return {
    chatTab: tab, chatLastTab: tab, chatPeek: null, [key]: page,
    chatPage: page + 1, chatPages: pages, chatStartIndex: page * size,
    chatItems: items.slice(page * size, (page + 1) * size),
  };
}
const anchor = id => id ? "msg-" + id : "";
const textAllowed = s => !!s.trim() && Array.from(s.trim()).length <= 80 &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(s.trim());

// Keep message cursors separate from hand versions. Both a heartbeat and the
// send response can carry the same ordered batch, including earlier messages.
const chatMethods = {
  resetTableChat() {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.messageKey = "";
    this.retryChat = null;
    return { ...empty };
  },
  pauseTableChat() {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = null;
    this.setData({ ...closed, chatSending: false, chatBubbles: {} });
  },
  observeTableChat(room, messages, patch, resuming = false) {
    const key = room.hand && room.chatEnabled && !room.final
      ? [room.roomId || room.code, room.voiceEpoch || 0, room.members[room.me].id].join("/") : "";
    if (key !== (this.messageKey || "")) {
      Object.assign(patch, this.resetTableChat(), { chatReady: !!key });
      this.messageKey = key;
    }
    const closing = this.data.chatOpen && patch.chatOpen === false;
    if (!key || (!messages?.length && !closing)) return;
    const d = { ...this.data, ...patch };
    if (closing && !resuming) this.flushChatBubbles(room, d, patch);
    const rows = (messages || []).filter(m => m.id > d.chatLast && room.members[m.seat]);
    if (!rows.length) return;
    patch.chatRows = d.chatRows.concat(rows).slice(-historyLimit);
    patch.chatLast = rows[rows.length - 1].id;
    if (d.chatOpen) {
      if (!d.chatAway || rows.some(m => m.seat === room.me)) {
        patch.chatAnchor = anchor(patch.chatLast);
        patch.chatAway = false;
      }
      return;
    }
    const incoming = rows.filter(m => m.seat !== room.me);
    patch.chatUnread = Math.min(historyLimit, d.chatUnread + incoming.length);
    if (!resuming) this.addChatBubbles(room, d, rows, patch);
  },
  flushChatBubbles(room, d, patch) {
    if (this.chatOpenedAfter == null || !room) return;
    const rows = d.chatRows.filter(m => m.id > this.chatOpenedAfter);
    this.chatOpenedAfter = null;
    if (rows.length) this.addChatBubbles(room, d, rows, patch, true);
  },
  addChatBubbles(room, d, rows, patch, closing = false) {
    if (!d.chatShowBubbles || d.sheet || d.voicePanel || d.moreOpen) return;
    const now = Date.now() + (this.offset || 0);
    const bubbles = { ...(patch.chatBubbles || d.chatBubbles) };
    const count = room.members.length;
    for (const m of rows) {
      if (!Number.isFinite(m.at) || now - m.at >= (closing ? recentWindow : bubbleLife)) continue;
      const slot = (m.seat + count - room.me) % count;
      // 本人头像在底栏，有独立空间。多人桌仍限制对手气泡，避开手牌和倒计时。
      if (slot && count > 4) {
        for (const seat of Object.keys(bubbles)) if (Number(seat) !== room.me) delete bubbles[seat];
      }
      const side = slot === 0 ? "self" : slot * 2 <= count ? "left" : "right";
      bubbles[m.seat] = { ...m, slot, side, until: (closing ? now : m.at) + bubbleLife };
    }
    patch.chatBubbles = bubbles;
    this.scheduleBubbles(bubbles);
  },
  scheduleBubbles(bubbles) {
    clearTimeout(this.bubbleTimer);
    const ends = Object.values(bubbles).map(m => m.until);
    if (!ends.length) return;
    this.bubbleTimer = setTimeout(() => {
      if (!this.active) return;
      const next = { ...this.data.chatBubbles };
      for (const seat of Object.keys(next)) {
        if (next[seat].until <= Date.now() + (this.offset || 0)) delete next[seat];
      }
      this.setData({ chatBubbles: next });
      this.scheduleBubbles(next);
    }, Math.max(0, Math.min(...ends) - Date.now() - (this.offset || 0)));
  },
  openTableChat() {
    const d = this.data;
    if (d.chatOpen || !d.chatReady || d.sheet || !this.room?.hand) return;
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = d.chatLast;
    this.chatIgnoreTap = 0;
    const windowHeight = (wx.getWindowInfo?.() || wx.getSystemInfoSync?.())?.windowHeight || 800;
    const chatShort = windowHeight < 760;
    this.chatHeight = Math.round(windowHeight * .46);
    this.chatFeedHeight = 0;
    const unread = d.chatUnread ? d.chatRows.filter(m => m.seat !== d.me).slice(-d.chatUnread)[0] : null;
    this.setData({
      chatOpen: true, voicePanel: false, moreOpen: false, chatBubbles: {}, chatUnread: 0,
      chatDivider: unread?.id || 0, chatAnchor: anchor(d.chatUnread > 3 ? unread?.id : d.chatLast),
      chatShort, chatAway: d.chatUnread > 3,
      ...picker({ ...d, chatShort }, d.chatUnread > 3 ? "" : d.chatLastTab),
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
    else this.setData(picker(this.data, ""), () => this.measureChatFeed());
  },
  glanceTable() {
    if (!this.data.chatKeyboard) this.setData({ chatGlance: true });
  },
  cancelChatTouch() {
    this.chatTouch = null;
    this.chatIgnoreTap = Date.now() + 350;
    this.setData({ chatGlance: false, chatPeek: null });
  },
  toggleChatBubbles() {
    clearTimeout(this.bubbleTimer);
    this.chatOpenedAfter = this.data.chatLast;
    this.setData({ chatShowBubbles: !this.data.chatShowBubbles, chatBubbles: {} });
    toast(this.data.chatShowBubbles ? "收起聊天后可见桌上气泡" : "气泡已关闭，消息照常接收");
  },
  changeChatTab(e) {
    if (Date.now() < this.chatIgnoreTap) return;
    const tab = e.currentTarget.dataset.tab;
    const d = this.data;
    if (d.chatKeyboard) this.hideChatKeyboard();
    const next = tab || d.chatLastTab;
    this.setData(picker(d, d.chatTab === next ? "" : next), () => {
      this.measureChatFeed();
      if (!d.chatAway) this.chatLatest();
    });
  },
  nextChatPage() { this.setData(picker(this.data, this.data.chatTab, 1)); },
  peekChatItem(e) {
    const index = Number(e.currentTarget.dataset.index) - this.data.chatStartIndex;
    this.setData({ chatPeek: this.data.chatItems[index], chatPeekColumn: index % (this.data.chatTab === "quick" ? 3 : 6) });
  },
  chatSwipe(e) {
    if (this.data.chatPeek) return this.cancelChatTouch();
    if (!this.chatTouch) return;
    const dx = e.changedTouches[0].clientX - this.chatTouch.clientX;
    const dy = e.changedTouches[0].clientY - this.chatTouch.clientY;
    this.chatTouch = null;
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
      this.chatIgnoreTap = Date.now() + 350;
      this.setData(picker(this.data, this.data.chatTab, dx < 0 ? 1 : -1));
    }
  },
  pickChatItem(e) {
    if (Date.now() < this.chatIgnoreTap || this.data.chatPeek) return;
    return this.data.chatTab === "quick" ? this.sendChatQuick(e) : this.sendChatSticker(e);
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
      chatHideHead: height > 0 && space < 148, chatInputOnly: height > 0 && space < 94,
    }, () => {
      this.measureChatFeed();
      if (!this.data.chatAway) this.chatLatest();
    });
  },
  editChat(e) {
    const chatDraft = e.detail.value;
    this.setData({ chatDraft, chatCanSend: textAllowed(chatDraft) });
  },
  sendChatText(e) {
    const text = e?.detail?.value ?? this.data.chatDraft;
    if (!textAllowed(text)) return toast("请输入 1～80 个字符");
    return this.sendTableMessage({ text: text.trim() }, true);
  },
  sendChatQuick(e) {
    const index = Number(e.currentTarget.dataset.index);
    const phrase = quick[index];
    if (phrase) return this.sendTableMessage({ phraseId: phrase.phraseId });
  },
  sendChatSticker(e) {
    const sticker = stickerOrder[Number(e.currentTarget.dataset.index)];
    if (sticker) return this.sendTableMessage({ sticker });
  },
  async sendTableMessage(body, typed = false) {
    const d = this.data;
    if (!this.live() || !this.messageKey || !d.chatOpen || d.chatSending) return;
    const key = this.messageKey, seq = this.seq, draft = d.chatDraft;
    const prev = this.retryChat;
    const request = prev && prev.phraseId === body.phraseId && prev.text === body.text && prev.sticker === body.sticker ? prev : {
      ...body, requestId: requestId(), code: this.room.code, action: "chat",
      voiceEpoch: this.room.voiceEpoch || 0, chatAfter: d.chatLast,
    };
    this.retryChat = request;
    this.setData({ chatSending: true });
    try {
      const response = await this.api.send(request);
      if (!this.live(seq) || this.messageKey !== key) return;
      this.retryChat = null;
      const patch = { chatSending: false };
      if (typed && this.data.chatDraft === draft) Object.assign(patch, { chatDraft: "", chatCanSend: false });
      this.observeTableChat(this.room, response.messages, patch);
      this.setData(patch);
      if (typed && this.data.chatKeyboard) this.hideChatKeyboard();
    } catch (err) {
      if (!this.live(seq) || this.messageKey !== key) return;
      if (!err.isNetworkError) this.retryChat = null;
      this.setData({ chatSending: false });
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
