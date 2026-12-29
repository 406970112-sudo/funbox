const engine = require("./engine");
const { at, describe, travel } = require("./board");
const { read, write } = require("../pages/discover/access");

const neutral = {
  marks: {}, selected: -1, hintTo: -1, selectionHelp: "", suggestion: "",
  pending: null, pendingLabel: "", invalidReason: "", invalidPoint: -1,
};
const noEffect = { animTo: -1, flash: "", impact: -1, effect: "", slideStyle: "" };

const selection = {
  clearEffects() {
    clearTimeout(this.animation);
    clearTimeout(this.warning);
    this.setData({ ...neutral, ...noEffect });
  },
  animate(state, prev) {
    const { to, from, kind } = state.last;
    const move = describe(prev, state, this.mine);
    const travelTo = kind === "move" || kind === "win" || kind === "flag";
    clearTimeout(this.animation);
    this.setData({
      flash: move.announcement || move.clash,
      animTo: to, impact: move.combat && this.data.effects ? to : -1,
      effect: kind === "flip" ? "uncover" : travelTo ? "glide" : "settle",
      slideStyle: travelTo ? travel(this.data.area, from, to) : "",
    });
    this.animation = setTimeout(() => this.setData(noEffect), 1160);
  },
  retrace() {
    if (this.frames.length < 2) return;
    this.clearEffects();
    this.animate(this.current(), this.frames[this.frames.length - 2]);
  },
  invalid(i, reason) {
    clearTimeout(this.warning);
    this.setData({ invalidPoint: i, invalidReason: reason });
    if (this.data.phase === "deploy") this.toast(reason);
    this.warning = setTimeout(() => this.setData({ invalidPoint: -1, invalidReason: "" }), 1500);
  },
  changeSetup(state) {
    this.deployStack.push(this.current());
    this.frames[0] = state;
    this.setData({ ...neutral, changed: true, cells: this.visible(state) });
    this.cue("move", "tapLight");
  },
  shuffle() {
    const state = this.current();
    const fresh = engine.create(state.mode);
    this.changeSetup({ ...state, board: state.board.slice(0, 30).concat(fresh.board.slice(30)) });
  },
  undoDeploy() {
    if (!this.deployStack.length) return;
    this.frames[0] = this.deployStack.pop();
    this.setData({ ...neutral, cells: this.visible(this.current()), changed: this.deployStack.length > 0 });
    this.cue("undo");
  },
  saveFormation() {
    if (write("formation", this.current().board.slice(30))) {
      this.setData({ sheet: "", hasFormation: true });
      this.toast("已保存当前布阵");
    }
  },
  useFormation() {
    const saved = read("formation", []);
    if (saved.length !== 30) return this.toast("未找到阵型");
    const state = this.current();
    const red = saved.map(p => p ? { ...p, revealed: state.mode === "open" } : null);
    this.changeSetup({ ...state, board: state.board.slice(0, 30).concat(red) });
    this.setData({ sheet: "" });
  },
  editFormation(i) {
    const state = this.current(), p = state.board[i], from = this.data.selected;
    if (!p || p.side !== "red") return this.invalid(i, "只能交换己方棋子");
    if (from === i) return this.setData(neutral);
    if (from < 0) {
      const marks = {};
      state.board.forEach((_, j) => { if (engine.swap(state, i, j)) marks[j] = "switchable"; });
      this.cue("pick", "tapLight");
      return this.setData({ ...neutral, selected: i, marks });
    }
    const next = engine.swap(state, from, i);
    if (!next) {
      const pair = [p.name, state.board[from].name];
      return this.invalid(i, pair.includes("军旗") ? "军旗只能放在大本营" :
        pair.includes("地雷") ? "地雷只能放在后两排" : "炸弹不能放在第一排");
    }
    this.changeSetup(next);
  },
  selectPiece(i, hintTo = -1) {
    const state = this.current(), moves = engine.targets(state, i);
    const p = state.board[i];
    if (!moves.length) {
      const fixed = p.name === "地雷" || p.name === "军旗";
      return this.invalid(i, fixed ? p.name + "不能移动" :
        state.mode !== "flip" && engine.isHQ(i) ? "进入本营后不能移动" : "这枚棋子暂无出路");
    }
    const marks = {};
    moves.forEach(j => { marks[j] = state.board[j] ? "attack" : "walk"; });
    this.setData({
      ...neutral, selected: i, marks, hintTo,
      suggestion: hintTo < 0 ? "" : "建议走到 " + at(hintTo),
      selectionHelp: p.name + " · " + moves.length + " 个可选位置",
    });
    this.cue(hintTo < 0 ? "pick" : "hint", "tapLight");
  },
  hint() {
    if (!this.data.canPlay || this.data.online) return;
    const step = engine.choose(this.current(), 3);
    if (!step) return;
    if (step.from >= 0) return this.selectPiece(step.from, step.to);
    this.setData({ ...neutral, hintTo: step.to, suggestion: "建议翻开 " + at(step.to) });
    this.cue("hint");
  },
  tapCell(e) {
    const i = Number(e.currentTarget.dataset.point);
    const { phase, canPlay, selected, liveReview, offer, pending, confirm, propTray } = this.data;
    if (propTray) return this.closeSocial();
    if (phase === "deploy") return this.editFormation(i);
    if (phase !== "playing" || liveReview || offer || !canPlay || this.data.sheet) return;
    if (this.expired()) return;
    const state = this.current(), p = state.board[i];
    if (pending && pending.to === i) return this.applyMove(pending);
    if (pending) return this.setData(neutral);
    if (selected === i) return this.setData(neutral);
    const flip = state.mode === "flip" && p && p.hidden;
    if (!flip && p && p.side === "red") return this.selectPiece(i);
    if (!flip && !this.data.marks[i]) {
      if (selected < 0) return this.invalid(i, "请先点选己方棋子");
      if (p && engine.isCamp(i)) return this.invalid(i, "行营里的棋子受保护");
      if (!p) return this.setData(neutral);
      return this.invalid(i, "请选择标出的落点");
    }
    const move = { from: flip ? -1 : selected, to: i };
    if (confirm) {
      this.cue("pick", "tapLight");
      return this.setData({ pending: move, pendingLabel: at(i), hintTo: i, invalidReason: "" });
    }
    this.applyMove(move);
  },
};
module.exports = { neutral, noEffect, selection };
