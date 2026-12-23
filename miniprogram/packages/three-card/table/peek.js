const { lookFrame } = require("./broadcast");
const preferenceKey = "funbox.three-card.peek.v1";

// 只跟踪本机发起的一次看牌。手牌、价格和回合始终来自房间快照。
const clamp = n => Math.max(0, Math.min(1, n));
function frame(phase, step = 0) {
  const a = clamp(step), b = clamp(step - 1);
  const hint = step < .97 ? "向右搓开" : step < 1.55 ? "再搓一张" : "松手亮牌";
  return { phase, hint, style: "--a:" + a.toFixed(3) + ";--b:" + b.toFixed(3) + ";--shine:" + (step % 1).toFixed(3) + ";" };
}
function schedule(page, ms, fn) {
  const session = page.peekSession;
  clearTimeout(session.timer);
  session.timer = setTimeout(() => {
    if (page.peekSession === session && page.active) fn();
  }, ms);
}
function show(page, phase, step) {
  page.peekSession.step = step;
  page.setData({ peek: frame(phase, step) });
}
function ready(page) {
  return page.peekSession && page.data.peek?.phase === "hold";
}

module.exports = {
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
    const reduced = this.data.motionClass;
    patch.peek = frame(reduced ? "hold" : "gather");
    if (!reduced) schedule(this, 880, () => show(this, "hold", 0));
  },
  resetPeek() {
    clearTimeout(this.peekSession?.timer);
    this.peekSession = null;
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
  peekStart(e) {
    if (!ready(this) || this.peekSession.drag || e.touches.length !== 1) return;
    const { identifier, clientX:x, clientY:y } = e.touches[0];
    const width = wx.getWindowInfo?.().windowWidth || 375;
    const { step } = this.peekSession;
    const reach = Math.max(width * .11, Math.min(width * .22, (width - x) * .77));
    this.peekSession.drag = { identifier, x, y, step, reach, limit:step < .97 ? 1 : 2 };
  },
  peekMove(e) {
    const drag = this.peekSession?.drag;
    if (!drag) return;
    const touch = e.touches.find(t => t.identifier === drag.identifier);
    if (!touch) return;
    const dx = touch.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) {
      if (Math.abs(touch.clientY - drag.y) > 6) drag.noTap = true;
      return;
    }
    drag.moved = true;
    const t = clamp(Math.abs(dx) / drag.reach);
    const next = drag.step + Math.sign(dx) * t * (.43 + .57 * t);
    const step = Math.max(0, Math.min(drag.limit, next));
    if (Math.abs(step - this.peekSession.step) >= .002) show(this, "hold", step);
  },
  peekEnd(e) {
    const s = this.peekSession, drag = s?.drag;
    if (!drag || e.touches?.some(t => t.identifier === drag.identifier)) return;
    if (e.type === "touchend" && e.changedTouches?.length) this.peekMove({ touches:e.changedTouches });
    s.drag = null;
    if (e.type === "touchcancel") return;
    if (!drag.moved) {
      if (drag.noTap) return;
      if (s.step >= .97) return this.openPeek();
      if (this.data.motionClass) return show(this, "hold", 1);
      show(this, "slide", 1);
      schedule(this, 340, () => show(this, "hold", 1));
    } else if (s.step >= 1.55) this.openPeek();
    else if (s.step > .90 && s.step < 1.055) show(this, "hold", 1);
  },
  openPeek() {
    const s = this.peekSession;
    if (!s || !this.data.peek || ["spread","return"].includes(this.data.peek.phase)) return;
    if (this.data.motionClass) return this.clearPeek();
    s.drag = null;
    show(this, "spread", 2);
    schedule(this, 240, () => {
      show(this, "return", 2);
      schedule(this, 300, () => this.clearPeek());
    });
  },
};
