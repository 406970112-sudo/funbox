const { withTemplate } = require("../../../utils/template-host");
const { withPlacement } = require("../../../utils/template-share");
const { shareCover } = require("../../../utils/online-assets");
const { analyzeDiceRoll, rollDiceValues, attachDiceCoords } = require("../utils/party-logic");
const { getInteractionPreferences, motionClass, shouldCelebrate } = require("../../../utils/ui-motion");
const haptics = require("../../../utils/haptics");
const { mountStage, paintStage, releaseStage, cancelFrame } = require("./stage");
const wheel = require("./wheel");
const dealer = require("./dealer");

const DICE_PREVIEW = [5, 3, 4, 6, 1, 2];
const SHAKE_THRESHOLD = 1.65;
const SHAKE_COOLDOWN_MS = 1000;

function diceState(roll) {
  return {
    diceCount: roll.values.length,
    diceList: attachDiceCoords(roll.dice),
    diceLabel: "点数 " + roll.values.join("、") + "，共 " + roll.total + " 点，",
    diceTotal: roll.total,
    dicePattern: roll.pattern,
    diceReady: false,
    diceRolling: false,
    cupShaking: false,
  };
}

Page(withTemplate("tools.party", {
  data: {
    activeTab: 0,
    reduceMotion: false,
    stageReady: false,
    confettiTrigger: 0,
    particles: [],
    toastText: "",
    toastNonce: 0,
    sheet: "",
    sheetError: "",
    keyboardHeight: 0,
    focusField: "",
    scrollTarget: "",
    ...diceState(analyzeDiceRoll(DICE_PREVIEW.slice(0, 3))),
    cupMode: false,
    cupClosed: false,
    ...wheel.data,
    ...dealer.data,
  },

  ...wheel.methods,
  ...dealer.methods,

  onLoad() {
    this.initWheels();
    this.initPlayers();
  },

  onShow() {
    this._hidden = false;
    const prefs = getInteractionPreferences();
    this.setData({
      motionClass: motionClass(prefs), reduceMotion: prefs.motion !== "full",
      stageReady: false, diceOpened: false, popResult: false,
    }, () => this.activateTab());
  },

  onReady() {
    if (!this._canvas) mountStage(this);
  },

  onResize() {
    mountStage(this);
  },

  onHide() {
    this._hidden = true;
    this.stopShakeWatch();
    this.finishPending();
    releaseStage(this);
  },

  onUnload() {
    this._hidden = true;
    this.stopShakeWatch();
    this.clearTimers();
    releaseStage(this);
    this._finalState = null;
  },

  activateTab() {
    if (this._hidden) return;
    if (this.data.activeTab === 0) this.startShakeWatch();
    mountStage(this);
  },

  switchTab(event) {
    const idx = Number(event.currentTarget.dataset.index);
    if (this._hidden || this.data.sheet || ![0, 1, 2].includes(idx) || idx === this.data.activeTab) return;
    this.stopShakeWatch();
    this.finishPending();
    releaseStage(this);
    haptics.tapLight();
    this.setData({ activeTab: idx, stageReady: false, diceOpened: false, popResult: false },
      () => this.activateTab());
  },

  clearTimers() {
    cancelFrame(this);
    this._motion = null;
    clearTimeout(this._diceTimer);
    clearTimeout(this._wheelTimer);
    clearTimeout(this._toastTimer);
    clearTimeout(this._burstTimer);
    (this._seatTimers || []).forEach(id => clearTimeout(id));
    this._seatTimers = [];
    this._diceTimer = this._wheelTimer = null;
  },

  // Draw exactly once. A switch or background event commits the same result,
  // leaving a closed cup closed and a shuffled hand waiting for its owner.
  finishPending() {
    this.clearTimers();
    this.setData({
      ...this._finalState, particles: [], toastText: "", keyboardHeight: 0, focusField: "", scrollTarget: "",
    });
    this._finalState = null;
  },

  animateStage(start, result, duration, from, celebrate) {
    const tab = this.data.activeTab;
    const timer = tab === 1 ? "_wheelTimer" : "_diceTimer";
    const finish = () => {
      if (this._hidden || this._finalState !== result) return;
      this[timer] = null;
      this._finalState = this._motion = null;
      this.setData({ ...result, popResult: true });
      paintStage(this);
      if (celebrate) {
        this.triggerConfetti();
        haptics.notifySuccess();
      } else haptics.tapMedium();
    };
    this._finalState = result;
    this.setData({ ...start, popResult: false, diceOpened: false });
    if (this.data.reduceMotion) return finish();
    this._motion = { start: Date.now(), duration, from };
    this[timer] = setTimeout(finish, duration);
    paintStage(this);
  },

  showToast(text) {
    clearTimeout(this._toastTimer);
    this.setData({ toastText: text, toastNonce: this.data.toastNonce + 1 });
    this._toastTimer = setTimeout(() => this.setData({ toastText: "" }), 1760);
  },

  triggerConfetti() {
    if (!shouldCelebrate()) return;
    clearTimeout(this._burstTimer);
    const colors = ["#74a5ff", "#ffd567", "#406fff", "#ff9088", "#69dfbe"];
    const seed = this.data.confettiTrigger + 1;
    const particles = Array.from({ length: 29 }, (_, i) => {
      const angle = i / 29 * Math.PI * 2;
      const radius = 210 + Math.random() * 285;
      return {
        key: seed + "-" + i, color: colors[i % colors.length],
        x: Math.round(Math.cos(angle) * radius), y: Math.round(Math.sin(angle) * radius + 68),
        rot: Math.floor(200 + Math.random() * 520), delay: Math.floor(Math.random() * 125),
      };
    });
    this.setData({ particles, confettiTrigger: seed });
    this._burstTimer = setTimeout(() => this.setData({ particles: [] }), 1060);
  },

  startShakeWatch() {
    if (this._shakeBound || !wx.onAccelerometerChange) return;
    this._lastShakeAt = Date.now();
    this._onAccel = res => {
      if (this._hidden || this.data.activeTab !== 0 || this.data.cupClosed) return;
      const magnitude = Math.hypot(res.x || 0, res.y || 0, res.z || 0);
      if (magnitude > SHAKE_THRESHOLD && Date.now() - this._lastShakeAt > SHAKE_COOLDOWN_MS) this.rollDice();
    };
    try {
      wx.onAccelerometerChange(this._onAccel);
      this._shakeBound = true;
      wx.startAccelerometer?.({ interval: "normal" });
    } catch {
      this.stopShakeWatch();
    }
  },

  stopShakeWatch() {
    if (!this._shakeBound) return;
    this._shakeBound = false;
    try {
      wx.offAccelerometerChange?.(this._onAccel);
      wx.stopAccelerometer?.({});
    } catch { /* Device does not support motion input. */ }
    this._onAccel = null;
  },

  selectDiceCount(event) {
    const count = Number(event.currentTarget.dataset.count);
    const { diceCount, diceList, diceRolling, cupClosed } = this.data;
    if (diceRolling || cupClosed || count === diceCount || !Number.isInteger(count) || count < 1 || count > 6) return;
    haptics.tapLight();
    const values = DICE_PREVIEW.slice(0, count).map((v, i) => diceList[i]?.value || v);
    this.setData({
      ...diceState(analyzeDiceRoll(values)), diceReady: true, dicePattern: "",
      diceOpened: false, popResult: false,
    });
    paintStage(this);
  },

  toggleCupMode() {
    if (this.data.diceRolling || this.data.cupClosed) return;
    haptics.tapLight();
    this.setData({ cupMode: !this.data.cupMode });
  },

  diceAction() {
    if (this.data.cupClosed) this.openCup();
    else this.rollDice();
  },

  rollDice() {
    const { activeTab, diceRolling, cupClosed, cupMode, diceCount } = this.data;
    if (this._hidden || activeTab !== 0 || diceRolling || cupClosed) return;
    this._lastShakeAt = Date.now();
    const roll = rollDiceValues(diceCount);
    const result = { ...diceState(roll), cupClosed: cupMode };
    if (!this.data.reduceMotion) haptics.tapLight();
    this.animateStage({ ...result, diceRolling: true, cupShaking: cupMode },
      result, cupMode ? 885 : 940, 0, !cupMode && roll.celebrate);
  },

  openCup() {
    if (this._hidden || this.data.activeTab !== 0 || !this.data.cupClosed || this.data.diceRolling) return;
    this._lastShakeAt = Date.now();
    this.setData({ cupClosed: false, diceOpened: true, popResult: false });
    paintStage(this);
    haptics.tapMedium();
    this.triggerConfetti();
  },

  showSheet(sheet, title, fields = {}) {
    this.setData({
      sheet, sheetTitle: title, sheetError: "", focusField: "", scrollTarget: "", keyboardHeight: 0,
      toastText: "", ...fields,
    });
  },

  closeSheet() {
    if (this.data.sheet === "deleteWheel") {
      this.showSheet("wheel", "编辑选项");
      return;
    }
    this.setData({ sheet: "", sheetError: "", focusField: "", scrollTarget: "", keyboardHeight: 0 });
  },

  onFieldFocus(event) {
    const idx = Number(event.currentTarget.dataset.index);
    const field = idx < 0 ? "field-title" : "field-" + idx;
    this.setData({ focusField: field, scrollTarget: field });
  },

  onKeyboardChange(event) {
    const sheet = this.data.sheet;
    if (sheet !== "names" && sheet !== "wheel") return;
    const height = Math.max(0, Number(event.detail.height) || 0);
    if (height === this.data.keyboardHeight) return;
    // Let the reduced scroll viewport settle before bringing a low row back
    // into view. A focus event can arrive before the keyboard takes up space.
    this.setData({ keyboardHeight: height, scrollTarget: "" }, () => {
      if (height && this.data.keyboardHeight === height && this.data.sheet === sheet && this.data.focusField) {
        this.setData({ scrollTarget: this.data.focusField });
      }
    });
  },

  onFieldConfirm(event) {
    const { sheet, draftItems, nameDraft } = this.data;
    const idx = Number(event.currentTarget.dataset.index);
    const next = idx + 1;
    if (sheet === "names" && next === nameDraft.length) return this.saveNames();
    if (sheet === "wheel" && next === draftItems.length) {
      if (next < 12 && event.detail.value.trim()) this.addField();
      return;
    }
    this.setData({ focusField: "field-" + next });
  },

  stopScroll() {},

  onShareAppMessage() {
    const { dice, wheel, draw } = this.data.tpl.sections.modes;
    return {
      title: `聚会决定器 · ${dice}、${wheel}、${draw}`,
      path: withPlacement("/packages/discover/party/index", this._tplPlacement),
      imageUrl: shareCover("tools"),
    };
  },
}));
