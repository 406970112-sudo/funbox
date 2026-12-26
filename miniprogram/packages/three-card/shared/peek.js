// 两种玩法只共享本机牌扇的手势与过渡。是否能看牌、何时公开由各自的牌桌决定。
const clamp = (n) => Math.max(0, Math.min(1, n));
const firstStep = 0.97;
const releaseAt = 1.55;

function frame(phase, step = 0, releaseHint = "松手亮牌") {
  const a = clamp(step), b = clamp(step - 1);
  const hint = step < firstStep ? "向右搓开" : step < releaseAt ? "再搓一张" : releaseHint;
  const style = `--a:${a.toFixed(3)};--b:${b.toFixed(3)};--shine:${(step % 1).toFixed(3)};`;
  return { phase, hint, style };
}

function schedule(page, ms, fn) {
  const session = page.peekSession;
  clearTimeout(session.timer);
  session.timer = setTimeout(() => {
    if (page.peekSession === session && page.active) fn();
  }, ms);
}

function show(page, phase, step) {
  const session = page.peekSession;
  session.step = step;
  page.setData({ peek: frame(phase, step, session.releaseHint) });
  session.onFrame?.(phase, step, step >= releaseAt, session.drag);
}

function gatherPeek(page) {
  if (page.data.motionClass) return frame("hold");
  schedule(page, 880, () => show(page, "hold", 0));
  return frame("gather");
}

const peekGestures = {
  resetPeek() {
    clearTimeout(this.peekSession?.timer);
    this.peekSession = null;
  },
  peekStart(e) {
    const s = this.peekSession;
    if (!s || s.drag || e.touches.length !== 1) return;
    const phase = this.data.peek?.phase;
    if (phase !== "hold") {
      // 三公亮牌有时限。手指先落下时，接管收牌或轻点的过渡，旧回调不再复位。
      if (!s.interruptible || (phase !== "gather" && phase !== "slide")) return;
      clearTimeout(s.timer);
      show(this, "hold", s.step);
    }
    const { identifier, clientX: x, clientY: y } = e.touches[0];
    const width = wx.getWindowInfo?.().windowWidth || 375;
    const { step } = s;
    const reach = Math.max(width * 0.11, Math.min(width * 0.22, (width - x) * 0.77));
    s.drag = { identifier, x, y, step, reach, limit: step < firstStep ? 1 : 2 };
  },
  peekMove(e) {
    const drag = this.peekSession?.drag;
    if (!drag) return;
    const touch = e.touches.find((t) => t.identifier === drag.identifier);
    if (!touch) return;
    const dx = touch.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 3) {
      if (Math.abs(touch.clientY - drag.y) > 6) drag.noTap = true;
      return;
    }
    drag.moved = true;
    const t = clamp(Math.abs(dx) / drag.reach);
    const next = drag.step + Math.sign(dx) * t * (0.43 + 0.57 * t);
    const step = Math.max(0, Math.min(drag.limit, next));
    if (Math.abs(step - this.peekSession.step) >= 0.002) show(this, "hold", step);
  },
  peekEnd(e) {
    const s = this.peekSession, drag = s?.drag;
    if (!drag || e.touches?.some((t) => t.identifier === drag.identifier)) return;
    if (e.type === "touchend" && e.changedTouches?.length) this.peekMove({ touches: e.changedTouches });
    s.drag = null;
    if (e.type === "touchcancel") return;
    if (!drag.moved) {
      if (!drag.noTap) this.nextPeek();
    } else if (s.step >= releaseAt) this.openPeek();
    else if (s.step > 0.9 && s.step < 1.055) show(this, "hold", 1);
  },
  nextPeek() {
    const s = this.peekSession;
    if (!s || s.drag || this.data.peek?.phase !== "hold") return;
    if (s.step >= firstStep) return this.openPeek();
    if (this.data.motionClass) return show(this, "hold", 1);
    show(this, "slide", 1);
    schedule(this, 340, () => show(this, "hold", 1));
  },
  openPeek() {
    const s = this.peekSession;
    if (!s || !this.data.peek || ["spread", "return"].includes(this.data.peek.phase)) return;
    if (this.data.motionClass) return this.clearPeek();
    s.drag = null;
    show(this, "spread", 2);
    schedule(this, 240, () => {
      show(this, "return", 2);
      schedule(this, 300, () => this.clearPeek());
    });
  },
};

module.exports = { gatherPeek, peekGestures };
