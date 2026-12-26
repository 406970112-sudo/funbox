const { lookFrame } = require("./broadcast");
const { gatherPeek, peekGestures } = require("../shared/peek");
const preferenceKey = "funbox.three-card.peek.v1";

// 只跟踪本机发起的一次看牌。手牌、价格和回合始终来自房间快照。
module.exports = {
  ...peekGestures,
  readPeekPreference() {
    try {
      return wx.getStorageSync(preferenceKey) === true;
    } catch {
      return false;
    }
  },
  togglePeek(e) {
    const peekEnabled = e.detail.value;
    this.setData({ peekEnabled });
    if (!peekEnabled) this.clearPeek();
    this.tapTable();
    try {
      wx.setStorageSync(preferenceKey, peekEnabled);
    } catch {
      wx.showToast({ title: "搓牌设置仅本次有效", icon: "none" });
    }
  },
  beginPeek() {
    const { hand, self, peekEnabled } = this.data;
    if (!peekEnabled || !hand?.canLook || (hand.mine.acting && this.data.left <= 5)) return;
    this.peekSession = { code:this.room.code, number:hand.number, id:self.id, step:0 };
    // 请求还在路上时也不让回敬面板浮上来。
    this.updateProps();
  },
  syncPeek(patch, command) {
    const s = this.peekSession;
    if (!s) return;
    const { hand, wait, left } = patch;
    if (!hand || wait.viewer || this.room.code !== s.code || hand.number !== s.number ||
        hand.mine.id !== s.id || hand.ended || hand.vote || hand.mine.out || patch.duel ||
        (hand.mine.acting && left <= 5) || (this.data.peek && this.data.hand.mine.acting && !hand.mine.acting) ||
        ["call","raise","fold","compare"].includes(command?.action)) {
      return this.clearPeek(patch);
    }
    if (!hand.mine.seen) {
      if (this.data.peek) this.clearPeek(patch);
      return;
    }
    if (this.data.peek || hand.mine.cards.length !== 3 || !hand.mine.cards.every(c => c.face)) return;
    patch.peek = gatherPeek(this);
  },
  clearPeek(patch) {
    if (!this.peekSession) return;
    this.resetPeek();
    const update = patch || {};
    update.peek = null;
    // 快速全开不能再次触发旧翻牌动效，保留同一时刻其他人的看牌播报。
    const hand = patch ? patch.hand : this.data.hand;
    const flash = patch ? patch.lookFlash : this.data.lookFlash;
    if (flash?.mine && hand) {
      const entries = flash.entries.filter(e => e.seat !== hand.mine.i);
      update.lookFlash = lookFrame(hand, { entries }, [], Date.now() + this.offset);
    }
    if (!patch) {
      this.setData(update);
      this.updateProps();
    }
  },
};
