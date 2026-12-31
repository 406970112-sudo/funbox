const rules = require("../match");
const { boardPlay } = require("../../../utils/board-play");
const { layout, describe, travel, variantName, colorName } = require("../../../utils/junqi-board");
const { mineFirst, playback, frame, rows } = require("../../../utils/junqi-replay");
const { selection, neutral, deployment } = require("./selection");
const variants = require("./variants");

const closedReview = { liveReview: false, reviewFrame: null, reviewRows: [] };
const noEffect = { animTo: -1, flash: "", impact: -1, effect: "", slideStyle: "" };
const initial = {
  ...neutral, ...closedReview, ...noEffect, emptyMarks: {}, variants,
  variantTips: variants.reduce((all, v) => ({ ...all, [v.id]: v.tip }), {}),
  sparks: Array.from({ length: 12 }, (_, i) =>
    "--angle:" + (i * 30 + 9) + "deg;--reach:" + (i % 2 ? 36 : 50) + "px;animation-delay:" + (i % 3 * 28) + "ms;"),
};

function prepare(page, g) {
  if (!g.moves) g.moves = [];
  if (g.phase === "waiting") {
    page.setData({ variantLabel: variantName[g.variant] });
    return;
  }
  if (!g.code) return;
  const old = page.game;
  // 对方确认时保留我尚未提交的阵型，确认后以服务端返回的阵型为准。
  const editing = g.phase === "deploy" && !g.junqi.ready[Number(!mineFirst(g))] &&
    old?.phase === "deploy" && old.code === g.code && old.round === g.round;
  g.frames = editing ? old.frames : playback(g);
}

function area(g, data, notationOpen = false, liveReview = false) {
  const size = layout(wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync(), {
    phase: g.phase, online: !!g.code, talkEnabled: g.voiceEpoch != null, showCoords: data.showCoords,
    incoming: g.offer && g.offer.by !== g.me, notationOpen, liveReview,
  });
  // The 2x2 terrain sheet is square. Cover the long edge even on a short
  // phone in landscape without changing a single interactive coordinate.
  size.style += "--terrain-edge:" + (Math.max(size.width, size.height) * 2.01).toFixed(2) + "px;";
  return size;
}

// 翻棋尚未翻开的棋子没有阵营信息，按公开战果统计双方损失。
function losses(frames) {
  const lost = [0, 0];
  for (let i = 1; i < frames.length; i++) {
    const side = frames[i-1].turn === "red" ? 0 : 1;
    const { kind } = frames[i].last;
    if (["lose", "both"].includes(kind)) lost[side]++;
    if (["win", "both", "flag"].includes(kind)) lost[1-side]++;
  }
  return lost;
}

function canInspect(page) {
  const { data, game } = page;
  return page.live() && game?.phase === "playing" && !page.propInterrupted && !data.propTray &&
    !data.liveReview && !data.busy && !data.disconnected && !data.sheet && !data.offer && data.pendingPoint < 0;
}

const play = {
  ...boardPlay(rules, { prepare, diagram: frame }),
  ...selection,

  updateBoard(g, patch, same, advanced) {
    const { data } = this;
    const unchanged = same && !patch.cells;
    if (data.liveReview && (!unchanged || g.offer)) {
      this.stopReplay();
      Object.assign(patch, closedReview);
    }
    patch.variant = g.variant;
    patch.variantLabel = variantName[g.variant];
    for (const p of patch.players) {
      p.color = p.seat === g.black ? "blue" : "red";
      p.label = colorName[p.color];
    }
    patch.area = area(g, data, same && data.notationOpen, patch.liveReview ?? data.liveReview);
    if (unchanged) return;

    if (!same) this.deployStack = [];
    if (g.phase === "deploy") {
      const side = mineFirst(g) ? 0 : 1;
      patch.deployed = !!g.junqi?.ready[side];
      patch.otherReady = !!g.junqi?.ready[1-side];
      patch.changed = this.deployStack.length > 0;
      patch.cells = deployment(g);
      patch.hasFormation = !!this.readFormation();
      if (same && !patch.deployed) {
        patch.selected = data.selected;
        return;
      }
      if (patch.deployed) patch.sheet = "";
    }
    clearTimeout(this.invalidTimer);
    clearTimeout(this.effectTimer);
    Object.assign(patch, neutral, noEffect, { lost: losses(g.frames) });
    if (!data.effects) {
      patch.celebrate = false;
      delete patch.celebrateNonce;
    }
    if (advanced && patch.step === data.step + 1) Object.assign(patch, this.effectPatch(g, patch.area));
  },

  effectPatch(g, size) {
    const state = rules.current(g);
    const { to, from, kind } = state.last;
    const move = describe(g.frames[g.frames.length-2], state, mineFirst(g));
    const travelTo = kind === "move" || kind === "win" || kind === "flag";
    const animate = this.data.effects && !this.data.motionClass;
    clearTimeout(this.effectTimer);
    this.effectTimer = setTimeout(() => {
      if (this.live()) this.setData(noEffect);
    }, 1160);
    return {
      flash: move.announcement || move.clash,
      animTo: animate ? to : -1, impact: move.combat && animate ? to : -1,
      effect: kind === "flip" ? "uncover" : travelTo ? "glide" : "settle",
      slideStyle: animate && travelTo ? travel(size, from, to) : "",
    };
  },
  retrace() {
    if (!canInspect(this) || !this.data.count) return;
    const g = this.game;
    this.setData(noEffect, () => {
      if (canInspect(this) && this.game === g) this.setData(this.effectPatch(g, this.data.area));
    });
  },

  layoutBoard() {
    const { game, data } = this;
    if (game && game.phase !== "waiting") this.setData({ area: area(game, data, data.notationOpen, data.liveReview) });
  },
  onResize() { this.layoutBoard(); },
  openLiveReview() {
    if (!canInspect(this)) return;
    const { game, data } = this;
    if (!data.count) return this.toast("走出第一步后，这里会记录每手棋");
    if (data.analyzing) this.cancelAnalysis();
    clearTimeout(this.effectTimer);
    clearTimeout(this.invalidTimer);
    this.setData({
      ...noEffect, invalidReason: "", invalidPoint: -1,
      liveReview: true, area: area(game, data, false, true), reviewFrame: frame(game, data.count), reviewRows: rows(game),
    });
    if (game.code) this.updateProps(game, data.active === 0, true);
  },
  closeLiveReview() {
    if (!this.data.liveReview) return;
    this.stopReplay();
    this.setData({ ...closedReview, area: area(this.game, this.data) });
    if (this.game.code) this.updateProps(this.game, this.data.active === 0, true);
  },
  resetBoardView() {
    clearTimeout(this.invalidTimer);
    clearTimeout(this.effectTimer);
    if (!this._tplDisposed) this.setData({ ...noEffect, ...closedReview, invalidPoint: -1, invalidReason: "" });
  },
  seek(step) {
    const { game, data } = this;
    if (!game || (!data.liveReview && game.phase !== "result") || !Number.isInteger(step)) return;
    step = Math.min(game.moves.length, Math.max(0, step));
    if (step === this.replayCursor()) return;
    const next = frame(game, step);
    this.setData(data.liveReview ? { reviewFrame: next } : next);
  },
  toggleNotation() {
    const g = this.game;
    if (g?.phase !== "result") return;
    const notationOpen = !this.data.notationOpen;
    const patch = { notationOpen, area: area(g, this.data, notationOpen) };
    if (notationOpen && !this.data.notationRows.length) patch.notationRows = rows(g);
    this.setData(patch);
  },
  jumpMove(e) {
    this.stopReplay();
    this.seek(Number(e.currentTarget.dataset.step));
  },
};

module.exports = { play, initial };
