const { requestId, errorText } = require("./api");

// 编号用于消息记录和桌上气泡。新表情排在首位，旧消息仍按原编号显示。
const stickers = ["笑死我了", "比心", "偷偷看牌", "稳了", "惊呆", "漂亮", "太难了", "真的假的", "震惊"];
const stickerOrder = [9, 1, 2, 3, 4, 5, 6, 7, 8];
// 德州扑克按此顺序发送 phraseId (1–7)，炸金花直接发送文字。
const quick = [
  { text: "这也能赢！", sticker: 9 },
  { text: "快点吧，我等到花儿都谢了！", sticker: 7 },
  { text: "你的牌打得也太好了吧！", sticker: 6 },
  { text: "别催，让我掐指一算！", sticker: 3 },
  { text: "你是不是在吓唬我？", sticker: 8 },
  { text: "这你也敢跟？", sticker: 5 },
  { text: "别走，决战到天亮！", sticker: 1 },
];
const bubbleLife = 3600;
const historyLimit = 60;
const toast = title => wx.showToast({ title, icon: "none" });
const closed = { chatOpen: false, chatKeyboard: 0, chatDivider: 0, chatAnchor: "" };
const empty = {
  ...closed, chatReady: false, chatBubbles: {}, chatRows: [], chatLast: 0,
  chatDraft: "", chatCanSend: false, chatSending: false, chatUnread: 0, chatTab: "quick",
};
const chatData = { ...empty, chatShowBubbles: true, chatQuick: quick, chatStickers: stickers, chatStickerOrder: stickerOrder };
const anchor = id => id ? "msg-" + id : "";
const textAllowed = s => !!s.trim() && Array.from(s.trim()).length <= 80 &&
  !/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(s.trim());

// Keep message cursors separate from hand versions. Both a heartbeat and the
// send response can carry the same ordered batch, including earlier messages.
const chatMethods = {
  resetTableChat() {
    clearTimeout(this.bubbleTimer);
    this.messageKey = "";
    this.retryChat = null;
    return { ...empty };
  },
  pauseTableChat() {
    clearTimeout(this.bubbleTimer);
    this.setData({ ...closed, chatSending: false, chatBubbles: {} });
  },
  observeTableChat(room, messages, patch, resuming = false) {
    const key = room.hand && room.chatEnabled && !room.final
      ? [room.roomId || room.code, room.voiceEpoch || 0, room.members[room.me].id].join("/") : "";
    if (key !== (this.messageKey || "")) {
      Object.assign(patch, this.resetTableChat(), { chatReady: !!key });
      this.messageKey = key;
    }
    if (!key || !messages?.length) return;
    const d = { ...this.data, ...patch };
    const rows = messages.filter(m => m.id > d.chatLast && room.members[m.seat]);
    if (!rows.length) return;
    patch.chatRows = d.chatRows.concat(rows).slice(-historyLimit);
    patch.chatLast = rows[rows.length - 1].id;
    if (d.chatOpen) {
      patch.chatAnchor = anchor(patch.chatLast);
      return;
    }
    const incoming = rows.filter(m => m.seat !== room.me);
    if (!incoming.length) return;
    patch.chatUnread = Math.min(historyLimit, d.chatUnread + incoming.length);
    if (!d.chatShowBubbles || d.sheet || d.voicePanel || d.moreOpen || resuming) return;
    const now = Date.now() + (this.offset || 0);
    // Only a small table has room for two simultaneous bubbles.
    const bubbles = room.members.length <= 3 ? { ...d.chatBubbles } : {};
    for (const m of incoming.slice(room.members.length <= 3 ? -2 : -1)) {
      if (now - m.at >= bubbleLife) continue;
      const slot = (m.seat + room.members.length - room.me) % room.members.length;
      bubbles[m.seat] = { ...m, slot, side: slot * 2 <= room.members.length ? "left" : "right", until: m.at + bubbleLife };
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
        if (next[seat].until <= Date.now() + this.offset) delete next[seat];
      }
      this.setData({ chatBubbles: next });
      this.scheduleBubbles(next);
    }, Math.max(0, Math.min(...ends) - Date.now() - this.offset));
  },
  openTableChat() {
    const d = this.data;
    if (!d.chatReady || d.sheet || !this.room?.hand) return;
    clearTimeout(this.bubbleTimer);
    const unread = d.chatUnread ? d.chatRows.filter(m => m.seat !== d.me).slice(-d.chatUnread)[0] : null;
    this.setData({
      chatOpen: true, voicePanel: false, moreOpen: false, chatBubbles: {}, chatUnread: 0,
      chatDivider: unread?.id || 0, chatAnchor: anchor(d.chatUnread > 3 ? unread?.id : d.chatLast),
      chatTab: d.chatUnread > 3 ? "" : "quick",
    });
    this.sync();
  },
  dismissTableChat() { this.setData(closed); },
  chatDrag(e) { this.chatStart = e.touches[0].clientY; },
  chatDrop(e) {
    if (e.changedTouches[0].clientY - this.chatStart > 36) this.dismissTableChat();
  },
  toggleChatBubbles() {
    this.setData({ chatShowBubbles: !this.data.chatShowBubbles, chatBubbles: {} });
  },
  changeChatTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (this.data.chatKeyboard) wx.hideKeyboard?.();
    this.setData({ chatTab: tab || (this.data.chatTab ? "" : "quick"), chatKeyboard: 0 });
  },
  chatKeyboardChange(e) {
    if (!this.data.chatOpen) return;
    const height = Math.max(0, e.detail.height || 0);
    this.setData({ chatKeyboard: height, ...(height ? { chatTab: "" } : {}) });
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
    if (phrase) return this.sendTableMessage(this.data.holdem ? { phraseId: index + 1 } : { text: phrase.text });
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
    const { src, local } = e.currentTarget.dataset;
    if (local === "shock") this.setData({ "art.shockFailed": true });
    else if (local === "preview") this.setData({ "art.previewFailed": true });
    else if (src && src === this.data.art.chat) this.setData({ "art.chat": "" });
  },
};
module.exports = { chatData, chatMethods, closed };
