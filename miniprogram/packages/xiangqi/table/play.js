const rules = require("../match");
const board = require("../../../utils/xiangqi-board");
const { boardPlay } = require("../../../utils/board-play");
const { boardHeight } = require("../../../utils/board-view");
const { selection, emptySelection } = require("./selection");
const { trace, tracePatch } = require("./trace");

const closedReview = { liveReview: false, reviewFrame: null, reviewRows: [] };
const initial = { ...emptySelection(), ...closedReview, slideTo: -1, lastTrace: "", retrace: false };

function area(game, notationOpen, propTray, liveReview) {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const brief = !!game.code || info.windowHeight <= 640;
  let available = boardHeight(info, game, true, notationOpen, propTray, false, liveReview);
  // The separate move-info strip and its gap only appear in tall AI games.
  if (!brief && !liveReview && game.phase === "playing") available -= info.windowHeight <= 700 ? 34 + 6 : 39 + 8;
  const width = Math.floor(Math.min(560, info.windowWidth - 16, available / 1.065));
  return { width, height: Math.round(width * 1.065), brief };
}

// Leave 3 px of clearance on both sides of the 86 px check badge.
function riverClear(cells, width) {
  const file = width * 0.86 / 8;
  return !cells.slice(36, 54).some((cell, i) =>
    cell.glyph && (Math.abs(i % 9 - 4) - 0.5) * file < 46);
}

function slide(g, step) {
  const point = g.moves[step - 1];
  const from = Math.floor(point / 100), to = point % 100;
  const sign = g.me === g.black ? -100 : 100;
  const dx = (from % 9 - to % 9) * sign;
  const dy = (Math.floor(from / 9) - Math.floor(to / 9)) * sign;
  return { slideTo: to, slideStyle: "--dx:" + dx + "%;--dy:" + dy + "%" };
}

function rows(g) {
  const moves = board.notations(g.moves);
  const list = [];
  for (let i = 0; i < moves.length; i += 2) {
    list.push({ move: i + 1, number: i / 2 + 1, red: moves[i], black: moves[i + 1] || "" });
  }
  return list;
}

function frame(g, step, width) {
  return { ...board.diagram(g, step), ...tracePatch(g, step, width) };
}

function canInspect(page) {
  const { data, game } = page;
  return page.live() && game?.phase === "playing" && !page.propInterrupted && !data.propTray &&
    !data.liveReview && !data.busy && !data.disconnected && !data.sheet && !data.offer && data.pendingPoint < 0;
}

const play = {
  ...boardPlay(rules, board),
  ...selection,

  updateBoard(g, patch, same, advanced) {
    const { data } = this;
    // A new snapshot can replace a move without changing the ply count.
    const unchanged = same && !patch.cells;
    if (data.liveReview && (!unchanged || g.offer)) {
      this.stopReplay();
      Object.assign(patch, closedReview);
    }
    patch.area = area(g, same && data.notationOpen, data.propTray, patch.liveReview ?? data.liveReview);
    if (unchanged) return;
    clearTimeout(this.invalidTimer);
    clearTimeout(this.effectTimer);
    Object.assign(patch, emptySelection(), tracePatch(g, patch.step, patch.area.width), {
      flash: "", slideTo: -1, retrace: false,
    });
    if (!advanced) return;
    if (patch.check && !data.motionClass.includes("motion-off")) {
      patch.flash = "将军";
      patch.flashEdge = !riverClear(patch.cells, patch.area.width);
    }
    if (!data.motionClass && patch.step === data.step + 1) Object.assign(patch, slide(g, patch.step));
    if (patch.flash || patch.slideTo >= 0) this.expireEffects();
  },

  expireEffects() {
    clearTimeout(this.effectTimer);
    this.effectTimer = setTimeout(() => {
      if (this.live()) this.setData({ flash: "", slideTo: -1, retrace: false });
    }, 760);
  },

  replayLast() {
    const { game, data } = this;
    if (!canInspect(this) || !data.step) return;
    const step = data.step;
    // Drop the animation class for a render before replaying the same move.
    this.setData({ slideTo: -1, retrace: false }, () => {
      if (!canInspect(this) || this.game !== game || data.step !== step) return;
      const patch = { retrace: true };
      if (!data.motionClass) Object.assign(patch, slide(game, step));
      this.setData(patch);
      this.expireEffects();
    });
  },

  layoutBoard() {
    const { game, data } = this;
    if (!game || game.phase === "waiting") return;
    const size = area(game, data.notationOpen, data.propTray, data.liveReview);
    const patch = { area: size, ...tracePatch(game, data.step, size.width) };
    if (data.hint >= 0) patch.hintTrace = trace(data.selected, data.hint, game.me === game.black, size.width);
    if (data.liveReview) patch["reviewFrame.lastTrace"] = tracePatch(game, data.reviewFrame.step, size.width).lastTrace;
    if (data.flash) patch.flashEdge = !riverClear(data.cells, size.width);
    this.setData(patch);
  },
  onResize() { this.layoutBoard(); },

  // Keep step, cells and the selection live. The clock, AI and room continue
  // to use them while the board displays a separate read-only position.
  openLiveReview() {
    if (!canInspect(this)) return;
    const { game, data } = this;
    if (!data.count) return this.toast("走出第一步后，这里会记录每手棋");
    if (data.analyzing) this.cancelAnalysis();
    clearTimeout(this.effectTimer);
    clearTimeout(this.invalidTimer);
    const size = area(game, false, false, true);
    this.setData({
      liveReview: true, area: size, reviewFrame: frame(game, data.count, size.width), reviewRows: rows(game),
      invalidReason: "", invalidPoint: -1, flash: "", slideTo: -1, retrace: false,
    });
    if (game.code) this.updateProps(game, data.active === 0, true);
  },
  closeLiveReview() {
    if (!this.data.liveReview) return;
    this.stopReplay();
    this.setData({ ...closedReview, area: area(this.game) });
    if (this.game.code) this.updateProps(this.game, this.data.active === 0, true);
  },
  resetBoardView() {
    clearTimeout(this.invalidTimer);
    if (this._tplDisposed) return;
    if (this.data.liveReview) this.setData(closedReview);
    if (this.data.invalidReason || this.data.retrace) this.setData({ invalidReason: "", invalidPoint: -1, retrace: false });
  },

  seek(step) {
    const { game, data } = this;
    if (!game || (!data.liveReview && game.phase !== "result") || !Number.isInteger(step)) return;
    step = Math.min(game.moves.length, Math.max(0, step));
    if (step === this.replayCursor()) return;
    const next = frame(game, step, data.area.width);
    this.setData(data.liveReview ? { reviewFrame: next } : next);
  },
  toggleNotation() {
    const g = this.game;
    if (g?.phase !== "result") return;
    const notationOpen = !this.data.notationOpen;
    const size = area(g, notationOpen);
    const patch = { notationOpen, area: size, ...tracePatch(g, this.data.step, size.width) };
    if (notationOpen && !this.data.notationRows.length) patch.notationRows = rows(g);
    this.setData(patch);
  },
  jumpMove(e) {
    this.stopReplay();
    this.seek(Number(e.currentTarget.dataset.step));
  },
};

module.exports = { play, initial };
