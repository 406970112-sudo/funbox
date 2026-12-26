const { gatherPeek, peekGestures } = require("../shared/peek");
const { tapLight } = require("../../../utils/haptics");

const peekMethods = {
  ...peekGestures,
  // 只改变本机已拿到的私牌的摆放。全开不提交亮牌，也不延长全桌截止时间。
  beginPeek() {
    this.resetPeek();
    const { canReveal, motion, motionClass } = this.data;
    const deadline = this.room?.hand?.deadline;
    if (!canReveal || !motion || motionClass || (deadline && deadline - this.now() <= 1200))
      return { peek: null };
    this.peekSession = {
      step: 0,
      interruptible: true,
      releaseHint: "松手展开",
      onFrame: (phase, step, ready, drag) => {
        if (phase === "slide") this.audio?.effect?.("deal", 0, 0.24);
        if (phase === "spread") this.audio?.effect?.("flip", 0, 0.36);
        if (!drag) return;
        if (!drag.swept && Math.abs(step - drag.step) > 0.08) {
          drag.swept = true;
          this.audio?.effect?.("deal", 0, 0.09);
        }
        if (ready && !drag.ticked) {
          drag.ticked = true;
          tapLight();
        }
      },
    };
    return { peek: gatherPeek(this) };
  },
  clearPeek() {
    if (!this.peekSession) return;
    this.resetPeek();
    this.setData({ peek: null });
    this.updateProps();
  },
};

module.exports = { peekMethods };
