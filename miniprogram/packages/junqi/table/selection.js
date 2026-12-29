const engine = require("../../../utils/junqi-rules");
const { at, diagram } = require("../../../utils/junqi-board");
const { mineFirst, encode, decode } = require("../../../utils/junqi-replay");
const haptics = require("../../../utils/haptics");
const { current, validFormation, expire, clocks } = require("../match");

const neutral = {
  marks: {}, selected: -1, hintTo: -1, selectionHelp: "", suggestion: "",
  pending: null, pendingLabel: "", invalidReason: "", invalidPoint: -1,
};

function formation(g) {
  return current(g).board.slice(30).map(p => p?.name || "");
}

function deployment(g) {
  const cells = diagram(current(g), mineFirst(g));
  // 明棋在双方确认布阵之后才亮明。
  return cells.map((p,i) => p && i < 30 ? { ...p, hidden: true, glyph: "" } : p);
}

const selection = {
  cue(kind) {
    if (kind !== "hint") this.playSound(kind);
    if (this.data.vibration) haptics.tapLight();
  },
  current() { return current(this.game); },
  resetSelection() { this.setData(neutral); },
  invalid(i, reason) {
    clearTimeout(this.invalidTimer);
    this.setData({ invalidPoint: i, invalidReason: reason });
    if (this.data.phase === "deploy") this.toast(reason);
    this.invalidTimer = setTimeout(() => {
      if (this.live()) this.setData({ invalidPoint: -1, invalidReason: "" });
    }, 1500);
  },
  canArrange() {
    const { busy, deployed, disconnected } = this.data;
    return this.live() && this.game?.phase === "deploy" && !busy && !deployed && !disconnected;
  },
  changeSetup(state) {
    this.deployStack.push(this.current());
    this.game.frames[0] = state;
    this.setData({ ...neutral, changed: true, cells: deployment(this.game) });
    this.cue("move");
  },
  shuffle() {
    if (!this.canArrange()) return;
    const state = this.current();
    const fresh = engine.create(state.mode);
    this.changeSetup({ ...state, board: state.board.slice(0, 30).concat(fresh.board.slice(30)) });
  },
  undoDeploy() {
    if (!this.canArrange() || !this.deployStack.length) return;
    this.game.frames[0] = this.deployStack.pop();
    this.setData({ ...neutral, cells: deployment(this.game), changed: this.deployStack.length > 0 });
    this.cue("undo");
  },
  readFormation() {
    try {
      const saved = wx.getStorageSync(this.api.storage + ".formation");
      if (validFormation(saved)) return saved;
    } catch { /* 缓存不可读时仍允许手动布阵。 */ }
    return null;
  },
  saveFormation() {
    if (!this.canArrange()) return;
    try { wx.setStorageSync(this.api.storage + ".formation", formation(this.game)); }
    catch { return this.toast("保存失败，请检查本机存储空间"); }
    this.setData({ sheet: "", hasFormation: true });
    this.toast("已保存当前布阵");
  },
  useFormation() {
    if (!this.canArrange()) return;
    const saved = this.readFormation();
    if (!saved) return this.toast("未找到可用的阵型");
    const state = this.current();
    const board = state.board.map((p,i) => i < 30 || !p ? p : { ...p, name: saved[i-30] });
    this.changeSetup({ ...state, board });
    this.setData({ sheet: "" });
  },
  deploy() {
    if (!this.canArrange()) return;
    const g = this.game;
    if (g.code) return this.command("deploy", { formation: formation(g) });
    g.phase = "playing";
    g.startedAt = this.now();
    this.showGame(g);
  },
  editFormation(i) {
    const state = this.current(), p = state.board[i], from = this.data.selected;
    if (!p || p.side !== "red") return this.invalid(i, "只能交换己方棋子");
    if (from === i) return this.setData(neutral);
    if (from < 0) {
      const marks = {};
      state.board.forEach((_, j) => { if (engine.swap(state, i, j)) marks[j] = "switchable"; });
      this.cue("pick");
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
    this.cue(hintTo < 0 ? "pick" : "hint");
  },
  displayHint(point) {
    const step = decode(point, mineFirst(this.game));
    if (step.from >= 0) return this.selectPiece(step.from, step.to);
    this.setData({ ...neutral, hintTo: step.to, suggestion: "建议翻开 " + at(step.to) });
  },
  applyMove(move) {
    const point = encode(move, mineFirst(this.game));
    if (this.game.code) return this.command("move", { point });
    this.local("move", point);
  },
  tapCell(e) {
    const i = Number(e.currentTarget.dataset.point);
    const { phase, canPlay, selected, liveReview, offer, pending, confirm, propTray,
      busy, sheet, disconnected, pendingPoint } = this.data;
    if (!this.live() || busy || sheet || disconnected || pendingPoint >= 0 || propTray || this.propInterrupted) return;
    if (phase === "deploy") return this.canArrange() && this.editFormation(i);
    if (phase !== "playing" || liveReview || (offer && !offer.mine) || !canPlay) return;
    const g = this.game;
    if (expire(g, this.now())) return this.showGame(g);
    if (g.code && g.seconds && !clocks(g, this.now()).remaining) return this.sync();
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
      this.cue("pick");
      return this.setData({ pending: move, pendingLabel: at(i), hintTo: i, invalidReason: "" });
    }
    this.applyMove(move);
  },
};
module.exports = { neutral, deployment, selection };
