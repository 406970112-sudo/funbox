const {
  WHEEL_PRESETS,
  WHEEL_COLORS,
  rollDiceValues,
  spinWheelTarget,
  normalizePlayerNames,
  drawSeats,
  formatSeatsCopyText,
  loadCustomWheelItems,
  saveCustomWheelItems,
} = require("../utils/party-logic");
const { reduceMotionEnabled } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");

const SHAKE_THRESHOLD = 1.65;
const SHAKE_COOLDOWN_MS = 1000;

Page({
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
    cupMode: false,
    cupClosed: false,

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
    seatShuffling: false,
  },

  onLoad() {
    const initialRoll = rollDiceValues(3);
    const savedCustom = loadCustomWheelItems();
    const initialSeats = drawSeats(this.data.playerNames, 4);
    this.setData({
      reduceMotion: reduceMotionEnabled(),
      diceList: initialRoll.dice,
      diceTotal: initialRoll.total,
      dicePattern: initialRoll.pattern,
      wheelItems: savedCustom && savedCustom.length >= 2 ? savedCustom : [...WHEEL_PRESETS.food.items],
      presetKey: savedCustom && savedCustom.length >= 2 ? "custom" : "food",
      seats: initialSeats,
    });
  },

  onShow() {
    this.setData({ reduceMotion: reduceMotionEnabled() });
    this.startShakeWatch();
    if (this.data.activeTab === 1) {
      setTimeout(() => this.drawWheelCanvas(), 60);
    }
  },

  onHide() {
    this.stopShakeWatch();
    this.clearTimers();
  },

  onUnload() {
    this.stopShakeWatch();
    this.clearTimers();
  },

  clearTimers() {
    if (this._diceTimer) clearTimeout(this._diceTimer);
    if (this._wheelTimer) clearTimeout(this._wheelTimer);
    if (this._seatTimer) clearTimeout(this._seatTimer);
    this._diceTimer = null;
    this._wheelTimer = null;
    this._seatTimer = null;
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
    this._lastShakeAt = 0;
    this._onAccel = (res) => {
      if (this.data.activeTab !== 0) return;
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
    if (idx === this.data.activeTab) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ activeTab: idx }, () => {
      if (idx === 1) {
        setTimeout(() => this.drawWheelCanvas(), 60);
      }
    });
  },

  // ================= DICE =================
  selectDiceCount(event) {
    const count = Number(event.currentTarget.dataset.count) || 3;
    if (count === this.data.diceCount) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({ diceCount: count, cupClosed: false }, () => this.rollDice());
  },

  toggleCupMode() {
    if (haptics && haptics.tapLight) haptics.tapLight();
    const next = !this.data.cupMode;
    this.setData({
      cupMode: next,
      cupClosed: next ? this.data.cupClosed : false,
    });
  },

  rollDice() {
    if (this._diceTimer) clearTimeout(this._diceTimer);
    const result = rollDiceValues(this.data.diceCount);
    if (haptics && haptics.tapMedium) haptics.tapMedium();

    if (this.data.cupMode) {
      this.setData({
        diceList: result.dice,
        diceTotal: result.total,
        dicePattern: result.pattern,
        diceRolling: false,
        cupClosed: true,
        _pendingDiceCelebrate: result.celebrate,
      });
      this.showToast("已扣盅摇好，点击开盅揭晓", "info");
      return;
    }

    this.setData({
      diceList: result.dice,
      diceTotal: result.total,
      dicePattern: result.pattern,
      diceRolling: !this.data.reduceMotion,
      cupClosed: false,
    });

    if (result.celebrate) {
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    }

    this._diceTimer = setTimeout(() => {
      this._diceTimer = null;
      this.setData({ diceRolling: false });
    }, 460);
  },

  openCup() {
    if (!this.data.cupClosed) return;
    if (haptics && haptics.tapMedium) haptics.tapMedium();
    this.setData({
      cupClosed: false,
      diceRolling: !this.data.reduceMotion,
    });
    if (this.data.dicePattern) {
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
    }
    if (this._diceTimer) clearTimeout(this._diceTimer);
    this._diceTimer = setTimeout(() => {
      this._diceTimer = null;
      this.setData({ diceRolling: false });
    }, 420);
  },

  // ================= SPIN WHEEL =================
  drawWheelCanvas() {
    const items = this.data.wheelItems || [];
    if (!items.length || typeof wx === "undefined") return;
    const query = wx.createSelectorQuery();
    query
      .select("#partyWheelCanvas")
      .fields({ node: true, size: true })
      .exec((res) => {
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
    if (this.data.wheelSpinning) return;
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

    this.setData({
      wheelSpinning: true,
      wheelAngle: spin.nextAngle,
      wheelResult: "",
      lastHitIndex: spin.hitIndex,
    });

    if (this._wheelTimer) clearTimeout(this._wheelTimer);
    this._wheelTimer = setTimeout(() => {
      this._wheelTimer = null;
      this.setData({
        wheelSpinning: false,
        wheelResult: spin.hitLabel,
      });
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
    const count = Number(event.currentTarget.dataset.count) || 4;
    if (count === this.data.playerCount) return;
    if (haptics && haptics.tapLight) haptics.tapLight();
    const names = normalizePlayerNames(this.data.playerNames, count);
    this.setData({
      playerCount: count,
      playerNames: names,
      seats: drawSeats(names, count),
    });
  },

  onPlayerNameInput(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const names = [...this.data.playerNames];
    names[idx] = event.detail.value;
    this.setData({ playerNames: names });
  },

  shuffleSeats() {
    if (this.data.seatShuffling) return;
    if (haptics && haptics.tapMedium) haptics.tapMedium();
    const names = normalizePlayerNames(this.data.playerNames, this.data.playerCount);
    const nextSeats = drawSeats(names, this.data.playerCount);

    if (this.data.reduceMotion) {
      this.setData({ seats: nextSeats });
      this.showToast(`「${nextSeats[0].name}」抽中本局庄家`, "success");
      return;
    }

    this.setData({ seatShuffling: true });
    if (this._seatTimer) clearTimeout(this._seatTimer);
    this._seatTimer = setTimeout(() => {
      this._seatTimer = null;
      this.setData({ seats: nextSeats, seatShuffling: false });
      this.triggerConfetti();
      if (haptics && haptics.notifySuccess) haptics.notifySuccess();
      this.showToast(`「${nextSeats[0].name}」抽中本局庄家！`, "success");
    }, 260);
  },

  copySeats() {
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
      title: "FunBox 聚会决定器 · 摇骰子、大转盘、抽签定庄",
      path: "/packages/discover/party/index",
    };
  },
});
