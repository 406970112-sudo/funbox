const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const {
  WHEEL_PRESETS,
  WHEEL_COLORS,
  rollDiceValues,
  attachDiceCoords,
  spinWheelTarget,
  normalizePlayerNames,
  drawSeats,
  formatSeatsCopyText,
  loadCustomWheelItems,
  saveCustomWheelItems,
} = require("../utils/party-logic");
const { reduceMotionEnabled, motionClass } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");

const SHAKE_THRESHOLD = 1.65;
const SHAKE_COOLDOWN_MS = 1000;
const DICE_ROLL_DELAYS = [85, 95, 105, 120, 135, 155, 180];

function decorateSeats(seats, revealed = true) {
  return (seats || []).map((seat) => ({ ...seat, revealed }));
}

Page(withTemplate("tools.party", {
  data: {
    activeTab: 0,
    reduceMotion: false,
    confettiTrigger: 0,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,

    // Dice state
    diceCount: 3,
    diceList: [],
    diceTotal: 0,
    dicePattern: "",
    diceRolling: false,
    trayShaking: false,
    cupMode: false,
    cupClosed: false,
    cupShaking: false,

    // Wheel state
    presetKey: "food",
    wheelItems: WHEEL_PRESETS.food.items,
    wheelAngle: 0,
    wheelSpinning: false,
    wheelResult: "",
    lastHitIndex: -1,
    customInput: "",

    // Dealer draw state
    playerCount: 4,
    playerNames: ["玩家 1", "玩家 2", "玩家 3", "玩家 4"],
    seats: [],
    seatPhase: "idle", // idle | shuffling | revealing
    seatStatusText: "4 人自动配东南西北",
    dealerSuspense: false,
  },

  onLoad() {
    const initialRoll = rollDiceValues(3);
    const savedCustom = loadCustomWheelItems();
    const initialSeats = decorateSeats(drawSeats(this.data.playerNames, 4), true);
    this.setData({
      motionClass: motionClass(), reduceMotion: reduceMotionEnabled(),
      diceList: attachDiceCoords(initialRoll.dice, "rest"),
      diceTotal: initialRoll.total,
      dicePattern: initialRoll.pattern,
      wheelItems: savedCustom && savedCustom.length >= 2 ? savedCustom : [...WHEEL_PRESETS.food.items],
      presetKey: savedCustom && savedCustom.length >= 2 ? "custom" : "food",
      seats: initialSeats,
    });
  },

  onShow() {
    this._hidden = false;
    this.setData({ motionClass: motionClass(), reduceMotion: reduceMotionEnabled() });
    this.activateTab();
  },

  onHide() {
    this._hidden = true;
    this.stopShakeWatch();
    this.finishPending();
  },

  onUnload() {
    this._hidden = true;
    this.stopShakeWatch();
    this.clearTimers();
    this._finalState = null;
  },

  activateTab() {
    if (this._hidden) return;
    if (this.data.activeTab === 0) this.startShakeWatch();
    if (this.data.activeTab === 1) {
      if (this._drawTimer) clearTimeout(this._drawTimer);
      this._drawTimer = setTimeout(() => this.drawWheelCanvas(), 60);
    }
  },

  // The draw happens once, before the first animation frame. Hiding the page
  // skips the remaining frames without re-rolling, celebrating or opening a cup.
  finishPending() {
    this.clearTimers();
    if (this._finalState) {
      this.setData(this._finalState);
      this._finalState = null;
    }
  },

  clearTimers() {
    if (this._drawTimer) clearTimeout(this._drawTimer);
    this._drawTimer = null;
    (this._cupTimers || []).forEach(id => clearTimeout(id));
    this._cupTimers = [];
    if (this._diceTimer) clearTimeout(this._diceTimer);
    if (this._wheelTimer) clearTimeout(this._wheelTimer);
    if (this._seatTimers && this._seatTimers.length) {
      this._seatTimers.forEach((id) => clearTimeout(id));
    }
    this._diceTimer = null;
    this._wheelTimer = null;
    this._seatTimers = [];
    this._diceRunToken = (this._diceRunToken || 0) + 1;
    this._seatRunToken = (this._seatRunToken || 0) + 1;
  },

  showToast(text, tone = "success") {
    this.setData({
      toastText: text,
      toastTone: tone,
      toastNonce: (this.data.toastNonce || 0) + 1,
    });
  },

  triggerConfetti() {
    this.setData({ confettiTrigger: Date.now() });
  },

  startShakeWatch() {
    if (this._shakeBound || typeof wx === "undefined" || typeof wx.onAccelerometerChange !== "function") return;
    this._shakeBound = true;
    this._lastShakeAt = Date.now();
    this._onAccel = (res) => {
      if (this._hidden || this.data.activeTab !== 0 || this.data.cupClosed) return;
      const magnitude = Math.sqrt((res.x || 0) ** 2 + (res.y || 0) ** 2 + (res.z || 0) ** 2);
      const now = Date.now();
      if (magnitude > SHAKE_THRESHOLD && now - this._lastShakeAt > SHAKE_COOLDOWN_MS) {
        this._lastShakeAt = now;
        this.rollDice();
      }
    };
    try {
      wx.onAccelerometerChange(this._onAccel);
      if (typeof wx.startAccelerometer === "function") {
        wx.startAccelerometer({ interval: "normal" });
      }
    } catch (error) {
      // Ignore accelerometer errors on unsupported runtimes.
    }
  },

  stopShakeWatch() {
    if (!this._shakeBound) return;
    this._shakeBound = false;
    try {
      if (typeof wx.offAccelerometerChange === "function" && this._onAccel) {
        wx.offAccelerometerChange(this._onAccel);
      }
      if (typeof wx.stopAccelerometer === "function") {
        wx.stopAccelerometer({});
      }
    } catch (error) {
      // Ignore cleanup errors.
    }
    this._onAccel = null;
  },

  switchTab(event) {
    const idx = Number(event.currentTarget.dataset.index);
    if (![0, 1, 2].includes(idx) || idx === this.data.activeTab) return;
    this.stopShakeWatch();
    this.finishPending();
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ activeTab: idx }, () => this.activateTab());
  },

  // ================= DICE =================
  selectDiceCount(event) {
    if (this.data.diceRolling || this.data.cupShaking) return;
    const count = Number(event.currentTarget.dataset.count) || 3;
    if (count === this.data.diceCount) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ diceCount: count, cupClosed: false }, () => this.rollDice());
  },

  toggleCupMode() {
    if (this.data.diceRolling || this.data.cupShaking) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    const next = !this.data.cupMode;
    this.setData({
      cupMode: next,
      cupClosed: next ? this.data.cupClosed : false,
      cupShaking: false,
    });
  },

  rollDice() {
    if (this._hidden || this.data.activeTab !== 0 || this.data.diceRolling || this.data.cupShaking) return;
    if (this._diceTimer) clearTimeout(this._diceTimer);
    const token = (this._diceRunToken || 0) + 1;
    this._diceRunToken = token;

    const finalResult = rollDiceValues(this.data.diceCount);
    const reduced = this.data.reduceMotion;
    if (!reduced) {
      this._finalState = {
        diceList: attachDiceCoords(finalResult.dice, "rest", this.data.diceList),
        diceTotal: finalResult.total,
        dicePattern: finalResult.pattern,
        cupClosed: this.data.cupMode,
        diceRolling: false, cupShaking: false, trayShaking: false,
      };
    }

    if (this.data.cupMode) {
      this._pendingCupResult = finalResult;
      if (reduced) {
        if (haptics && haptics.tapMedium) haptics.tapMedium();
        this.setData({
          diceList: attachDiceCoords(finalResult.dice, "rest", this.data.diceList),
          diceTotal: finalResult.total,
          dicePattern: finalResult.pattern,
          cupClosed: true,
          cupShaking: false,
          trayShaking: false,
        });
        this.showToast("已扣盅摇好，点击开盅揭晓", "info");
        return;
      }

      // Shake the closed cup vigorously with 3 rhythmic haptic knocks
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.setData({
        cupClosed: true,
        cupShaking: true,
        trayShaking: true,
        diceList: attachDiceCoords(finalResult.dice, "roll", this.data.diceList),
        diceTotal: finalResult.total,
        dicePattern: finalResult.pattern,
      });
      this._cupTimers = [220, 440].map(delay => setTimeout(() => {
        if (this._diceRunToken === token && haptics && haptics.tapLight) haptics.tapLight();
      }, delay));
      this._diceTimer = setTimeout(() => {
        if (this._diceRunToken !== token) return;
        this._diceTimer = null;
        this._finalState = null;
        if (haptics && haptics.tapMedium) haptics.tapMedium();
        this.setData({
          cupShaking: false,
          trayShaking: false,
          diceList: attachDiceCoords(finalResult.dice, "rest", this.data.diceList),
        });
        this.showToast("已扣盅摇好，点击开盅揭晓", "info");
      }, 760);
      return;
    }

    if (reduced) {
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      this.setData({
        diceList: attachDiceCoords(finalResult.dice, "rest", this.data.diceList),
        diceTotal: finalResult.total,
        dicePattern: finalResult.pattern,
        diceRolling: false,
        trayShaking: false,
        cupClosed: false,
      });
      if (finalResult.celebrate) {
        this.triggerConfetti();
        if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      }
      return;
    }

    // Multi-frame physical bounce & tumble inside the dice arena
    let step = 0;
    const runBounceStep = () => {
      if (this._diceRunToken !== token) return;
      if (step < DICE_ROLL_DELAYS.length) {
        const frameRoll = rollDiceValues(this.data.diceCount);
        const scattered = attachDiceCoords(frameRoll.dice, "roll", this.data.diceList);
        if (step % 2 === 0 && haptics && haptics.tapLight) haptics.tapLight();
        this.setData({
          diceList: scattered,
          diceRolling: true,
          trayShaking: step < 4,
          cupClosed: false,
        });
        const wait = DICE_ROLL_DELAYS[step];
        step += 1;
        this._diceTimer = setTimeout(runBounceStep, wait);
        return;
      }

      // Final landing frame: glide cleanly into resting layout with spring settle
      this._diceTimer = null;
      this._finalState = null;
      const landed = attachDiceCoords(finalResult.dice, "rest", this.data.diceList);
      this.setData({
        diceList: landed,
        diceTotal: finalResult.total,
        dicePattern: finalResult.pattern,
        diceRolling: false,
        trayShaking: false,
      });
      if (finalResult.celebrate) {
        this.triggerConfetti();
        if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      } else if (haptics && haptics.tapMedium) {
        haptics.tapMedium();
      }
    };

    runBounceStep();
  },

  openCup() {
    if (!this.data.cupClosed || this.data.cupShaking) return;
    if (haptics && haptics.tapMedium) haptics.tapMedium();
    const res = this._pendingCupResult;
    const settledDice = res
      ? attachDiceCoords(res.dice, "rest", this.data.diceList)
      : this.data.diceList;
    this.setData({
      cupClosed: false,
      diceList: settledDice,
    });
    if (res && res.celebrate) {
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    }
  },

  // ================= SPIN WHEEL =================
  drawWheelCanvas() {
    const items = this.data.wheelItems || [];
    if (this._hidden || this.data.activeTab !== 1 || !items.length || !wx.createSelectorQuery) return;
    const query = wx.createSelectorQuery();
    query
      .select("#partyWheelCanvas")
      .fields({ node: true, size: true })
      .exec((res) => {
        if (this._hidden || this.data.activeTab !== 1 || items !== this.data.wheelItems) return;
        const target = res && res[0];
        if (!target || !target.node) return;
        const canvas = target.node;
        const size = Math.max(220, Math.round(target.width || 250));
        const dpr = 2;
        canvas.width = size * dpr;
        canvas.height = size * dpr;
        const ctx = canvas.getContext("2d");
        ctx.scale(dpr, dpr);

        const cx = size / 2;
        const cy = size / 2;
        const r = size / 2 - 4;
        const n = items.length;
        const arc = (Math.PI * 2) / n;

        ctx.clearRect(0, 0, size, size);
        for (let i = 0; i < n; i += 1) {
          const start = i * arc - Math.PI / 2;
          const end = start + arc;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, r, start, end);
          ctx.closePath();
          ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = "#ffffff";
          ctx.stroke();

          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(start + arc / 2);
          ctx.textAlign = "right";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ffffff";
          ctx.font = n > 8 ? "bold 11px -apple-system, PingFang SC, sans-serif" : "bold 13px -apple-system, PingFang SC, sans-serif";
          const label = String(items[i] || "").slice(0, 6);
          ctx.fillText(label, r - 14, 0);
          ctx.restore();
        }
      });
  },

  selectPreset(event) {
    if (this.data.wheelSpinning) return;
    const key = event.currentTarget.dataset.key;
    const preset = WHEEL_PRESETS[key];
    if (!preset) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      presetKey: key,
      wheelItems: [...preset.items],
      wheelResult: "",
      lastHitIndex: -1,
    }, () => this.drawWheelCanvas());
  },

  spinWheel() {
    if (this._hidden || this.data.activeTab !== 1 || this.data.wheelSpinning) return;
    const items = this.data.wheelItems || [];
    if (items.length < 2) {
      this.showToast("至少需要 2 个选项", "info");
      return;
    }
    const spin = spinWheelTarget(items, this.data.wheelAngle);
    if (!spin) return;
    if (haptics && haptics.tapMedium) haptics.tapMedium();

    if (this.data.reduceMotion) {
      this.setData({
        wheelAngle: spin.nextAngle,
        wheelResult: spin.hitLabel,
        lastHitIndex: spin.hitIndex,
      });
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      return;
    }

    const result = { wheelSpinning: false, wheelResult: spin.hitLabel };
    this._finalState = result;
    this.setData({
      wheelSpinning: true,
      wheelAngle: spin.nextAngle,
      wheelResult: "",
      lastHitIndex: spin.hitIndex,
    });

    if (this._wheelTimer) clearTimeout(this._wheelTimer);
    this._wheelTimer = setTimeout(() => {
      if (this._hidden || this._finalState !== result) return;
      this._wheelTimer = null;
      this._finalState = null;
      this.setData(result);
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    }, 3450);
  },

  removeLastHit() {
    if (this.data.wheelSpinning) return;
    const idx = this.data.lastHitIndex;
    const items = [...(this.data.wheelItems || [])];
    if (idx < 0 || idx >= items.length) {
      this.showToast("请先转出一次结果", "info");
      return;
    }
    if (items.length <= 2) {
      this.showToast("至少保留 2 个选项", "info");
      return;
    }
    const removed = items.splice(idx, 1)[0];
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      wheelItems: items,
      lastHitIndex: -1,
      wheelResult: "",
    }, () => this.drawWheelCanvas());
    this.showToast(`已移出「${removed}」`, "success");
  },

  resetWheel() {
    if (this.data.wheelSpinning) return;
    const key = WHEEL_PRESETS[this.data.presetKey] ? this.data.presetKey : "food";
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      presetKey: key,
      wheelItems: [...WHEEL_PRESETS[key].items],
      lastHitIndex: -1,
      wheelResult: "",
    }, () => this.drawWheelCanvas());
    this.showToast("已恢复预设选项", "success");
  },

  onCustomInput(event) {
    this.setData({ customInput: event.detail.value });
  },

  addCustomOption() {
    if (this.data.wheelSpinning) return;
    const text = String(this.data.customInput || "").trim().slice(0, 10);
    if (!text) return;
    const items = [...(this.data.wheelItems || [])];
    if (items.length >= 12) {
      this.showToast("最多支持 12 个选项", "info");
      return;
    }
    items.push(text);
    saveCustomWheelItems(items);
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      presetKey: "custom",
      wheelItems: items,
      customInput: "",
      lastHitIndex: -1,
    }, () => this.drawWheelCanvas());
    this.showToast(`已添加「${text}」`, "success");
  },

  deleteWheelItem(event) {
    if (this.data.wheelSpinning) return;
    const idx = Number(event.currentTarget.dataset.index);
    const items = [...(this.data.wheelItems || [])];
    if (items.length <= 2) {
      this.showToast("至少保留 2 个选项", "info");
      return;
    }
    items.splice(idx, 1);
    saveCustomWheelItems(items);
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      presetKey: "custom",
      wheelItems: items,
      lastHitIndex: -1,
      wheelResult: "",
    }, () => this.drawWheelCanvas());
  },

  // ================= DEALER / SEAT DRAW =================
  selectPlayerCount(event) {
    if (this.data.seatPhase !== "idle") return;
    const count = Number(event.currentTarget.dataset.count) || 4;
    if (count === this.data.playerCount) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    const names = normalizePlayerNames(this.data.playerNames, count);
    this.setData({
      playerCount: count,
      playerNames: names,
      seats: decorateSeats(drawSeats(names, count), true),
      seatStatusText: count === 4 ? "4 人自动配东南西北" : "随机生成先手顺位",
      dealerSuspense: false,
    });
  },

  onPlayerNameInput(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const names = [...this.data.playerNames];
    names[idx] = event.detail.value;
    this.setData({ playerNames: names });
  },

  scheduleSeatTimer(fn, delay) {
    if (!this._seatTimers) this._seatTimers = [];
    const id = setTimeout(fn, delay);
    this._seatTimers.push(id);
    return id;
  },

  finishSeatReveal(token) {
    if (this._seatRunToken !== token || this.data.seatPhase === "idle") return;
    this._finalState = null;
    const dealer = this.data.seats && this.data.seats[0];
    this.setData({
      seatPhase: "idle",
      dealerSuspense: false,
      seatStatusText: this.data.playerCount === 4 ? "4 人自动配东南西北" : "随机生成先手顺位",
    });
    if (dealer) {
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      this.showToast(`「${dealer.name}」抽中${dealer.seatLabel}本局庄家！`, "success");
    }
  },

  tapSeatCard(event) {
    if (this.data.seatPhase !== "revealing") return;
    const idx = Number(event.currentTarget.dataset.index);
    const seats = [...(this.data.seats || [])];
    if (!seats[idx] || seats[idx].revealed) return;
    seats[idx] = { ...seats[idx], revealed: true };
    if (haptics && haptics.tapLight) haptics.tapLight();
    const allRevealed = seats.every((s) => s.revealed);
    this.setData({ seats });
    if (allRevealed) {
      this.finishSeatReveal(this._seatRunToken);
    }
  },

  shuffleSeats() {
    if (this._hidden || this.data.activeTab !== 2 || this.data.seatPhase !== "idle") return;
    if (this._seatTimers && this._seatTimers.length) {
      this._seatTimers.forEach((id) => clearTimeout(id));
      this._seatTimers = [];
    }
    const token = (this._seatRunToken || 0) + 1;
    this._seatRunToken = token;

    const names = normalizePlayerNames(this.data.playerNames, this.data.playerCount);
    const nextSeats = decorateSeats(drawSeats(names, this.data.playerCount), false);

    if (this.data.reduceMotion) {
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      const revealedSeats = decorateSeats(nextSeats, true);
      this.setData({
        seats: revealedSeats,
        seatPhase: "idle",
        dealerSuspense: false,
      });
      this.showToast(`「${revealedSeats[0].name}」抽中本局庄家`, "success");
      return;
    }

    // Stage 1: Flip current cards face-down first (no spoiler!), then swap shuffled data while hidden
    this._finalState = {
      seats: decorateSeats(nextSeats), seatPhase: "idle", dealerSuspense: false,
      seatStatusText: this.data.playerCount === 4 ? "4 人自动配东南西北" : "随机生成先手顺位",
    };
    if (haptics && haptics.tapMedium) haptics.tapMedium();
    const hiddenCurrent = decorateSeats(this.data.seats, false);
    this.setData({
      seats: hiddenCurrent,
      seatPhase: "shuffling",
      seatStatusText: "正在合牌洗签…",
      dealerSuspense: false,
    });

    this.scheduleSeatTimer(() => {
      if (this._seatRunToken !== token) return;
      if (haptics && haptics.tapLight) haptics.tapLight();
      this.setData({ seats: nextSeats });
    }, 240);

    // Stage 2: Deal back to slots & reveal non-dealer seats one by one (reverse order)
    this.scheduleSeatTimer(() => {
      if (this._seatRunToken !== token) return;
      this.setData({
        seatPhase: "revealing",
        seatStatusText: "依次翻签揭晓中…",
      });

      const total = nextSeats.length;
      const revealOrder = [];
      for (let i = total - 1; i >= 1; i -= 1) revealOrder.push(i);

      revealOrder.forEach((seatIdx, step) => {
        this.scheduleSeatTimer(() => {
          if (this._seatRunToken !== token || this.data.seatPhase !== "revealing") return;
          const cur = [...this.data.seats];
          if (!cur[seatIdx] || cur[seatIdx].revealed) return;
          cur[seatIdx] = { ...cur[seatIdx], revealed: true };
          if (haptics && haptics.tapLight) haptics.tapLight();
          const remainingOnlyDealer = cur.slice(1).every((s) => s.revealed) && !cur[0].revealed;
          this.setData({
            seats: cur,
            dealerSuspense: remainingOnlyDealer,
            seatStatusText: remainingOnlyDealer ? "悬念揭晓：谁是本局庄家？" : "依次翻签揭晓中…",
          });
        }, 180 + step * 260);
      });

      // Stage 3: Dramatic pause, then reveal #1 Dealer seat with confetti + haptic celebration!
      const dealerRevealAt = 180 + revealOrder.length * 260 + 360;
      this.scheduleSeatTimer(() => {
        if (this._seatRunToken !== token || this.data.seatPhase !== "revealing") return;
        const cur = [...this.data.seats];
        if (cur[0] && !cur[0].revealed) {
          cur[0] = { ...cur[0], revealed: true };
          this.setData({ seats: cur });
        }
        this.finishSeatReveal(token);
      }, dealerRevealAt);
    }, 620);
  },

  copySeats() {
    if (this.data.seatPhase !== "idle") return;
    const text = formatSeatsCopyText(this.data.seats);
    if (!text) return;
    wx.setClipboardData({
      data: text,
      success: () => {
        if (haptics && haptics.tapLight) haptics.tapLight();
        this.showToast("已复制分座结果", "success");
      },
    });
  },

  onShareAppMessage() {
    return {
      title: "聚会决定器 · 摇骰子、大转盘、抽签定庄",
      path: "/packages/discover/party/index",
      imageUrl: shareCover("tools"),
    };
  },
}));
