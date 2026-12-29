const { withTemplate } = require("../../../utils/template-host");
const { createBoardAudio } = require("../../../utils/board-audio");
const { motionClass } = require("../../../utils/ui-motion");
const { dismissSheet, finishSheetClose } = require("../../../utils/sheet-motion");
const haptics = require("../../../utils/haptics");
const access = require("../../../pages/discover/access");
const engine = require("../../../game/engine");
const board = require("../../../game/board");
const { selection, neutral, noEffect } = require("../../../game/selection");
const { review, saveHistory, gameData, restore, log, clock } = require("../../../game/record");
const lobby = require("../../../lobby/index");
const social = require("../../../social/index");

const preferences = { showCoords: false, confirm: false, sound: true, vibration: true, effects: true };
const sparks = Array.from({ length: 12 }, (_, i) =>
  "--angle:" + (i * 30 + 9) + "deg;--reach:" + (i % 2 ? 36 : 50) + "px;animation-delay:" + (i % 3 * 28) + "ms;");
function player(seat, name, face, first, level = "") {
  const color = board.sideOf(seat ? "blue" : "red", first);
  const key = "avatars/" + face + ".jpg";
  return { seat, color, label: board.colorName[color], name, initial: name.slice(0, 1), level,
    presetKey: key, fallback: key, backupKey: "avatars/" + (seat ? "fox" : "panda") + ".jpg" };
}

Page(withTemplate("game.junqi", {
  ...lobby.methods, ...social.methods, ...selection, ...review,
  data: {
    ...lobby.initial, ...social.initial, ...preferences, ...neutral, ...noEffect,
    phase: "entry", sheet: "", gameTitle: "军棋", chess: true, sparks, accentColor: "#2d5bff",
    players: [], cells: [], lost: [0, 0], online: false, motionClass: "", offer: "",
    trophy: "xiangqi/cup.png", pieces: "", celebrateNonce: 0, toastNonce: 0, toastText: "",
    resumePractice: false, count: 0, step: 0, notationOpen: false, liveReview: false, replaying: false,
    closingSheet: "", confirmation: null, hasFormation: false, invalidReason: "",
  },
  entryError(placement) {
    const status = access.status(placement);
    return status === "visible" ? "" : status === "maintenance" ? "军棋维护中，请稍后再试" : "军棋暂未开放";
  },
  onLoad(options) {
    this.audio = createBoardAudio("xiangqi");
    this.frames = [];
    const prefs = access.read("prefs", {});
    const effects = prefs.effects !== false;
    this.setData({
      ...preferences, ...prefs, motionClass: effects ? motionClass() : "motion-off motion-reduced",
      lobbyIdentity: access.read("identity", 1), resumePractice: !!access.read("practice"),
      hasFormation: !!access.read("formation"), draft: { ...this.data.draft, ...access.read("options", {}) },
    });
    if (options.resume === "1") this.resumeLocal();
    if (options.history === "1") this.openHistory();
  },
  onShow() {
    this.activePage = true;
    if (this.data.phase === "playing") {
      if (this.pausedAt) {
        this.startTime += Date.now() - this.pausedAt;
        this.deadline += Date.now() - this.pausedAt;
        this.pausedAt = 0;
      }
      this.runClock();
      this.think();
    }
  },
  onHide() {
    this.activePage = false;
    if (this.data.phase === "playing") {
      this.persist();
      this.pausedAt = Date.now();
    }
    this.stopTimers();
    this.closeSocial();
    this.audio.stop();
  },
  onUnload() {
    if (this.activePage) this.onHide();
    finishSheetClose(this);
    this.audio.destroy();
  },
  onResize() { if (this.data.area) this.fit(); },
  fit() {
    this.setData({ area: board.layout(wx.getWindowInfo(), this.data) });
  },
  toast(text) {
    this.setData({ toastText: text, toastNonce: this.data.toastNonce + 1 });
  },
  cue(name, vibration) {
    if (this.data.sound) this.audio.play(name);
    if (vibration && this.data.vibration) haptics[vibration]();
  },
  setPreference(e) {
    const key = e.currentTarget.dataset.key, value = e.detail.value;
    if (!(key in preferences)) return;
    this.setData({ [key]: value });
    if (key === "effects") this.setData({ motionClass: value ? motionClass() : "motion-off motion-reduced" });
    if (key === "showCoords") this.fit();
    if (key === "sound") value ? this.cue("on") : this.audio.stop();
    if (key === "confirm") this.setData(neutral);
    const settings = {};
    Object.keys(preferences).forEach(k => { settings[k] = this.data[k]; });
    access.write("prefs", settings);
  },
  toggleSound() {
    this.setPreference({ currentTarget: { dataset: { key: "sound" } }, detail: { value: !this.data.sound } });
  },
  openSheet(e) {
    finishSheetClose(this);
    this.closeSocial();
    const sheet = e.currentTarget.dataset.sheet;
    this.setData({ sheet, fromSettings: this.data.sheet === "settings" && sheet === "rules" });
  },
  closeSheet(e) {
    const sheet = this.data.sheet === "rules" && this.data.fromSettings ? "settings" : "";
    dismissSheet(this, e, "sheet", { sheet, fromSettings: false });
  },
  confirmAction(e) {
    const action = e.currentTarget.dataset.action;
    const prompts = {
      resign: ["确认认输？", "", "确认认输"],
      restart: ["重新开局？", "当前进度将被替换，新局保留先手和难度。", "重新开局"],
      quit: ["返回大厅？", this.data.online ? "离开后，本局好友对战演示结束。" : "已为你保留这盘棋，回到大厅后可以继续。", "返回大厅"],
      cancelSetup: ["放弃布阵？", "未保存的阵型调整将丢失。", "放弃布阵"],
    };
    const [title, content, confirmText] = prompts[action];
    this.setData({ sheet: "confirm", confirmation: { action, title, content, confirmText } });
  },
  commitAction() {
    const action = this.data.confirmation.action;
    this.setData({ sheet: "", confirmation: null });
    if (action === "resign") return this.finish("blue", "我方认输");
    if (action === "restart") return this.beginMatch("restart");
    this.back();
  },
  stopTimers() {
    clearInterval(this.clock);
    clearTimeout(this.opponent);
    clearTimeout(this.offerTimer);
    clearTimeout(this.warning);
    clearTimeout(this.animation);
    this.stopReplay();
    this.setData({ ...noEffect, invalidPoint: -1, invalidReason: "", offer: "" });
  },
  resetMatch() {
    this.stopTimers();
    this.closeSocial();
    this.deployStack = [];
    this.frames = [];
    this.used = 0;
    this.pausedAt = 0;
    this.notes = null;
    this.setData({
      ...neutral, ...noEffect, changed: false, liveReview: false, notationOpen: false, sheet: "",
      count: 0, step: 0, duration: "00:00", lastTo: -1, lastFrom: -1, lastNote: "",
      celebrateNonce: 0, lost: [0, 0], propHits: {}, talkSpeaking: {},
    });
  },
  prepareTable() {
    const { draft, levels } = this.data;
    const online = draft.mode === "friend";
    this.setData({
      variant: draft.variant, variantLabel: board.variantName[draft.variant], online,
      limit: draft.seconds, remaining: draft.seconds, progress: 100,
      players: [
        player(0, draft.name, "panda", this.mine),
        online ? player(1, "阿远", "fox", this.mine) : player(1, "小橘", "cat", this.mine, levels[draft.level - 1].label),
      ],
    });
  },
  beginMatch(again = "") {
    const { first, level, variant, seconds } = this.data.draft;
    this.resetMatch();
    if (!again) {
      this.scores = [0, 0];
      this.setData({ propMuted: false, propHistory: [] });
      access.write("options", { first, level, variant, seconds });
    }
    // The rules always treat the lower army as local. Swap the displayed
    // colours and opening turn together so red always makes the first move.
    if (again !== "restart") {
      this.mine = first === "random" ? Math.random() < .5 : again ? !this.mine : first === "host";
    }
    this.prepareTable();
    this.frames = [{ ...engine.create(variant), turn: this.mine ? "red" : "blue" }];
    if (this.data.sound) this.audio.preload();
    if (variant === "flip") return this.deploy();
    this.setData({ phase: "deploy" });
    this.fit();
    this.setData({ cells: this.visible(this.current()) });
  },
  deploy() {
    this.setData({ phase: "playing", ...neutral });
    this.fit();
    this.startTime = Date.now();
    this.deadline = this.startTime + this.data.limit * 1000;
    this.cue("start", "tapLight");
    this.renderPosition();
    this.persist();
    this.runClock();
    this.think();
  },
  current() { return this.frames[this.frames.length - 1]; },
  visible(state) {
    const cells = board.diagram(state, this.mine);
    if (this.data.phase === "deploy") {
      for (let i = 0; i < 30; i++) if (cells[i]) cells[i] = { ...cells[i], hidden: true, glyph: "" };
    }
    return cells;
  },
  renderPosition() {
    const state = this.current(), { ply, last } = state;
    const prev = this.frames[ply - 1];
    const lost = [25, 25];
    state.board.forEach(p => { if (p) lost[p.side === "red" ? 0 : 1]--; });
    this.setData({
      ...neutral, count: ply, step: ply, cells: this.visible(state), lost,
      canPlay: state.turn === "red", active: state.turn === "red" ? 0 : 1,
      canUndo: ply >= (state.turn === "red" ? 2 : 1),
      lastTo: last?.to ?? -1, lastFrom: last?.from ?? -1,
      lastNote: prev ? board.describe(prev, state, this.mine).text : "",
    });
  },
  elapsed() {
    return this.data.phase === "playing" ? Math.max(0, (this.pausedAt || Date.now()) - this.startTime) : this.used;
  },
  expired() {
    if (this.data.phase !== "playing" || !this.data.limit || Date.now() < this.deadline) return false;
    this.finish(this.current().turn === "red" ? "blue" : "red", "走棋超时");
    return true;
  },
  runClock() {
    clearInterval(this.clock);
    const tick = () => {
      if (this.expired()) return;
      const duration = clock(this.elapsed());
      const remaining = this.data.limit ? Math.max(0, Math.ceil((this.deadline - Date.now()) / 1000)) : 0;
      if (remaining === this.data.remaining && duration === this.data.duration) return;
      if (remaining && remaining <= 5 && this.data.remaining > remaining) this.cue("tick");
      this.setData({ duration, remaining, progress: this.data.limit ? 100 * remaining / this.data.limit : 0 });
    };
    this.clock = setInterval(tick, 250);
    tick();
  },
  think() {
    clearTimeout(this.opponent);
    if (this.current().turn !== "blue" || !this.activePage || this.data.phase !== "playing") return;
    const state = this.current();
    this.opponent = setTimeout(() => {
      if (this.current() !== state || this.data.phase !== "playing" || this.data.offer || this.expired()) return;
      if (this.data.liveReview) this.closeLiveReview();
      const step = engine.choose(state, this.data.online ? 2 : this.data.draft.level);
      if (step) this.applyMove(step);
      else this.finish("red", "无棋可走");
    }, state.last && !["move", "flip"].includes(state.last.kind) ? 1470 : 950);
  },
  applyMove(move) {
    if (this.expired()) return;
    const prev = this.current(), next = engine.play(prev, move);
    if (!next) return this.toast("这一步不能走");
    this.frames.push(next);
    this.clearEffects();
    this.renderPosition();
    if (next.winner) return this.finish(next.winner, next.reason);
    this.animate(next, prev);
    const clash = next.last.kind !== "move" && next.last.kind !== "flip";
    this.cue(clash ? "capture" : "move", clash ? "tapMedium" : "tapLight");
    this.deadline = Date.now() + this.data.limit * 1000;
    this.runClock();
    this.persist();
    this.think();
  },
  askFriend(offer, accepted) {
    if (this.data.offer) return;
    clearTimeout(this.opponent);
    this.setData({ offer });
    this.offerTimer = setTimeout(() => {
      this.setData({ offer: "" });
      if (this.expired()) return;
      this.toast("阿远同意了" + offer);
      accepted();
    }, 1250);
  },
  undo() {
    if (!this.data.canUndo || this.data.offer || this.data.phase !== "playing") return;
    const accept = () => {
      clearTimeout(this.opponent);
      this.frames.splice(this.current().turn === "red" ? -2 : -1);
      this.clearEffects();
      this.renderPosition();
      this.deadline = Date.now() + this.data.limit * 1000;
      this.runClock();
      this.cue("undo", "tapLight");
      this.persist();
    };
    this.data.online ? this.askFriend("悔棋", accept) : accept();
  },
  draw() { this.askFriend("求和", () => this.finish("draw", "双方同意和棋")); },
  finish(winner, reason, archived = false) {
    this.used = this.elapsed();
    this.stopTimers();
    this.closeSocial();
    this.frames[this.frames.length - 1] = { ...this.current(), winner, reason };
    const won = winner === "red", draw = winner === "draw";
    if (!archived) {
      if (!draw) this.scores[won ? 0 : 1]++;
      saveHistory(this);
      if (!this.data.online) wx.removeStorageSync("jq.practice");
      this.cue(draw ? "draw" : won ? "win" : "loss", won ? "notifySuccess" : "tapMedium");
    }
    const celebrate = !archived && won && this.data.effects;
    this.notes = log(this.frames, this.mine);
    const count = this.frames.length - 1;
    this.setData({
      ...neutral, phase: "result", won, reason, count, liveReview: false, sheet: "", celebrate,
      celebrateNonce: celebrate ? this.data.celebrateNonce + 1 : 0, duration: clock(this.used),
      notationRows: this.notes.rows, score: this.scores.join(" : "),
      outcome: draw ? "和棋" : won ? "你赢了！" : "对方获胜",
      nextFirst: this.data.draft.first === "random" ? "下局随机先手" :
        !this.mine ? "下局我先手" : this.data.online ? "下局好友先手" : "下局小橘先手",
    });
    this.fit();
    this.showFrame(count);
    if (!archived && this.current().last?.kind === "flag") this.retrace();
  },
  rematch() {
    this.stopReplay();
    const start = () => this.beginMatch("again");
    this.data.online ? this.askFriend("再来一局", start) : start();
  },
  persist() {
    if (this.data.phase === "playing" && !this.data.online) access.write("practice", gameData(this));
  },
  resumeLocal() {
    const record = access.read("practice");
    const frames = restore(record);
    if (!frames) {
      wx.removeStorageSync("jq.practice");
      this.setData({ resumePractice: false });
      return this.toast("未找到可以继续的练习");
    }
    this.resetMatch();
    this.frames = frames;
    this.mine = record.mine;
    this.scores = record.scores;
    this.setData({ phase: "playing", draft: { ...this.data.draft, ...record.draft } });
    this.prepareTable();
    this.fit();
    this.startTime = Date.now() - record.elapsed;
    this.deadline = Date.now() + record.left;
    this.renderPosition();
    this.runClock();
    this.think();
  },
  back() {
    this.persist();
    this.resetMatch();
    this.audio.stop();
    this.setData({
      phase: "entry", online: false, lobbyRoom: null, lobbyQr: [], resumePractice: !!access.read("practice"),
      "draft.password": String(Math.floor(100000 + Math.random() * 900000)),
    });
  },
}));
