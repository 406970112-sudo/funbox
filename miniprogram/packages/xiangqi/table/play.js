const rules = require("../match");
const { timing, matchView, boardHeight } = require("../../../utils/board-view");
const board = require("../../../utils/xiangqi-board");
const { canOpenFeatureEntry } = require("../../../utils/feature-entries");
const haptics = require("../../../utils/haptics");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { getStoredUser } = require("../../../utils/auth");
const { savePractice } = require("../../../utils/gomoku-practice");

const localArt = "/packages/xiangqi/art/";
const levels = { easy: "轻松", medium: "进阶", hard: "高手" };
function players(g) {
  return [g.me, 1 - g.me].map(i => {
    const p = g.members[i];
    const fallback = i === 0 ? "/assets/icons/room-avatar.jpg" : localArt + (g.mode === "ai" ? "cat.jpg" : "girl-braids.jpg");
    const name = p ? p.name : "等待好友";
    return {
      seat: i, name, image: resolveAvatarUrl(p?.avatarUrl) || fallback, fallback,
      level: i === 1 && g.mode === "ai" ? levels[g.level] : "",
      color: i === g.black ? "black" : "red",
    };
  });
}

function windowInfo() {
  return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

function area(game) {
  const info = windowInfo();
  const width = Math.floor(Math.min(560, info.windowWidth - 16, boardHeight(info, game, true) / 1.065));
  return { width, height: Math.round(width * 1.065) };
}

// The 86 px capsule stays fixed while the board shrinks. Check both ranks
// along the river against the actual cell width, including a 3 px gap.
function riverClear(cells, width) {
  const file = width * 0.86 / 8;
  return !cells.slice(36, 54).some((cell, i) =>
    cell.glyph && (Math.abs(i % 9 - 4) - 0.5) * file < 46);
}

const play = {
  now() { return Date.now() + (this.game?.code ? this.clockOffset || 0 : 0); },

  openHistory() {
    if (!canOpenFeatureEntry(this.data.historyEntry)) return;
    wx.navigateTo({ url: "/pages/game-history/index?game=games" });
  },

  toggleSound() {
    this.setPreference({ currentTarget: { dataset: { key: "sound" } }, detail: { value: !this.data.sound } });
    if (this.data.sound) this.playSound("on");
  },

  playSound(kind) {
    if (!this.data.sound || !wx.createInnerAudioContext) return;
    if (!this.audio) {
      this.audio = wx.createInnerAudioContext();
      this.audio.volume = 0.65;
    }
    this.audio.stop();
    if (this.cue !== kind) {
      this.audio.src = localArt + kind + ".wav";
      this.cue = kind;
    }
    this.audio.play();
  },

  feedback(patch, started, ended, advanced, undone) {
    let sound, flash = "";
    if (ended) {
      sound = this.game.winner < 0 ? "draw" : this.game.winner === this.game.me ? "win" : "loss";
    } else if (advanced) {
      sound = patch.check ? "check" : patch.captured ? "capture" : "move";
      if (patch.check && riverClear(patch.cells, patch.area.width) && !this.data.motionClass.includes("motion-off")) flash = "将军";
      if (patch.online && patch.canPlay) haptics.remindTurn();
    } else if (undone) sound = "undo";
    else if (started) sound = "start";
    if (sound) this.playSound(sound);
    clearTimeout(this.effectTimer);
    patch.flash = flash;
    if (flash) this.effectTimer = setTimeout(() => {
      if (this.live()) this.setData({ flash: "" });
    }, 760);
  },

  showGame(g) {
    if (!g.code && g.phase === "result" && this.data.phase === "playing" &&
        this.api?.token && this.api.current()) {
      try {
        savePractice(getStoredUser()?.id, g, Date.now());
      } catch {
        this.toast("本局练习记录未能保存");
      }
    }
    const wasPlaying = this.data.phase === "playing";
    const { step, same, patch } = matchView(this, g, players(g), rules, board);
    const advanced = same && g.phase === "playing" && step > this.data.step;
    this.game = g;
    if (!same) this.stopReplay();
    clearTimeout(this.thinking);
    if (g.phase !== "waiting") {
      patch.area = area(g);
      if (!same || (g.phase === "playing" && step !== this.data.step)) {
        this.feedback(patch, g.phase === "playing" && !same, g.phase === "result" && wasPlaying,
          advanced, same && g.phase === "playing" && step < this.data.step);
      }
    }
    this.setData(patch, () => { if (g.phase === "waiting" && g === this.game) this.previewQr(); });
    this.scheduleAI();
  },

  scheduleAI() {
    const g = this.game;
    if (g?.mode !== "ai" || g.phase !== "playing" || rules.canPlay(g)) return;
    clearTimeout(this.thinking);
    this.thinking = setTimeout(() => {
      if (!this.live() || this.game !== g || rules.canPlay(g)) return;
      this.local("move", rules.suggest(g, g.level));
    }, 420);
  },

  tick() {
    const g = this.game;
    if (!this.live() || !g || this.data.disconnected) return;
    if (g.phase === "playing") {
      if (!g.code && rules.expire(g, this.now())) return this.showGame(g);
      const data = timing(g, this.now(), rules);
      if (g.seconds && data.remaining && data.remaining <= 5 && data.remaining !== this.data.remaining && rules.canPlay(g)) {
        this.playSound("tick");
      }
      if (data.duration !== this.data.duration || data.remaining !== this.data.remaining ||
          data.offerSeconds !== this.data.offerSeconds) this.setData(data);
    } else if (g.offer) {
      const { offerSeconds } = timing(g, this.now(), rules);
      if (offerSeconds !== this.data.offerSeconds) this.setData({ offerSeconds });
    }
  },

  local(action, point) {
    rules.localAction(this.game, action, this.now(), point);
    this.showGame(this.game);
  },

  layoutBoard() {
    if (!this.game || this.game.phase === "waiting") return;
    const patch = { area: area(this.game) };
    if (this.data.flash && !riverClear(this.data.cells, patch.area.width)) patch.flash = "";
    this.setData(patch);
  },
  onResize() { this.layoutBoard(); },

  tapCell(e) {
    const g = this.game;
    if (!this.live() || !g || !rules.canPlay(g) || this.data.busy || this.data.disconnected || this.data.sheet ||
        (g.seconds && !rules.clocks(g, this.now()).remaining)) return;
    const id = Number(e.currentTarget.dataset.point);
    if (!Number.isInteger(id) || id < 0 || id >= 90) return;
    const selected = this.data.selected;
    const position = board.position(g.moves);
    const point = selected * 100 + id;
    if (selected >= 0 && board.legal(position, g.moves.length).includes(point)) {
      haptics.tapMedium();
      if (g.code) return this.command("move", { point });
      return this.local("move", point);
    }
    if (id !== selected && position[id]?.color === rules.color(g.moves.length)) {
      this.setData(board.diagram(g, g.moves.length, id));
      this.playSound("pick");
      haptics.tapLight();
    } else if (selected >= 0) {
      this.setData(board.diagram(g, g.moves.length));
    }
  },

  hint() {
    const g = this.game;
    if (g?.mode !== "ai" || !rules.canPlay(g)) return;
    const hint = rules.suggest(g, "hard");
    if (hint < 0) return;
    this.setData(board.diagram(g, g.moves.length, Math.floor(hint / 100), hint % 100));
    this.playSound("hint");
  },

  undo() {
    if (!this.game || !rules.canUndo(this.game)) return;
    if (this.game.code) return this.command("undo");
    this.local("undo");
  },
  draw() {
    if (this.game?.code) return this.command("draw");
  },
  seek(step) {
    const g = this.game;
    if (g?.phase !== "result") return;
    this.setData(board.diagram(g, Math.min(g.moves.length, Math.max(0, step))));
  },
  seekStep(e) {
    this.stopReplay();
    this.seek(e.detail.value);
  },
  shift(e) {
    this.stopReplay();
    this.seek(this.data.step + Number(e.currentTarget.dataset.delta));
  },
  stopReplay() {
    clearInterval(this.replay);
    if (this.data.replaying && !this._tplDisposed) this.setData({ replaying: false });
  },
  toggleReplay() {
    if (this.data.replaying) return this.stopReplay();
    if (this.data.step >= this.data.count) this.seek(0);
    this.setData({ replaying: true });
    this.replay = setInterval(() => {
      this.seek(this.data.step + 1);
      if (this.data.step >= this.data.count) this.stopReplay();
    }, 650);
  },
};

module.exports = { play };
