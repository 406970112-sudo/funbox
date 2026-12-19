const rules = require("../match");
const board = require("../../../utils/xiangqi-board");
const { canOpenFeatureEntry } = require("../../../utils/feature-entries");
const haptics = require("../../../utils/haptics");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { getStoredUser } = require("../../../utils/auth");
const { savePractice } = require("../../../utils/gomoku-practice");

const localArt = "/packages/xiangqi/art/";
const levels = { easy: "轻松", medium: "进阶", hard: "高手" };
const format = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(x => String(x).padStart(2, "0")).join(":");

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

function timing(g, now) {
  const { elapsed, remaining } = rules.clocks(g, now);
  return {
    duration: format(elapsed[0] + elapsed[1]), remaining,
    offerSeconds: g.offer ? Math.max(0, Math.ceil((g.offer.until - now) / 1000)) : 0,
  };
}

function result(g) {
  if (g.winner === -1) return "和棋";
  if (g.mode === "local") return g.winner === g.black ? "黑方胜" : "红方胜";
  return g.winner === g.me ? "你赢了！" : "对方获胜";
}

function windowInfo() {
  return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

function area() {
  const { windowWidth, windowHeight, screenHeight, safeArea } = windowInfo();
  const bottom = safeArea ? Math.max(10, screenHeight - safeArea.bottom) : 10;
  const width = Math.floor(Math.min(560, windowWidth - 16, Math.max(244, (windowHeight - bottom - 196) / 1.065)));
  return { width, height: Math.round(width * 1.065) };
}

const play = {
  now() { return Date.now() + (this.game?.code ? this.clockOffset || 0 : 0); },

  previewQr() {
    if (!this.live() || !this.game?.invite) return;
    if (this.data.localQr) this.drawLocalQr();
    else return this.fetchQr();
  },

  qrError(e) {
    if (e.currentTarget.dataset.src !== this.data.qrPath || !this.game?.invite) return;
    this.releaseQr();
    this.setData({ localQr: true }, () => this.drawLocalQr());
  },

  copyCode() {
    if (this.game?.code) wx.setClipboardData({ data: this.game.code });
  },

  sameScreen() {
    const g = this.game, epoch = this.epoch;
    if (!g?.invite || g.members.length !== 1 || this.data.busy) return;
    wx.showModal({
      title: "两人同屏下棋", content: "将解散当前房间，邀请链接会失效。两人轮流在这台设备上走棋。", confirmText: "开始",
      success: async res => {
        if (!res.confirm || !this.live(epoch) || this.game !== g || this.data.busy) return;
        const form = { ...this.data.draft, mode: "local", name: g.members[0].name, first: g.first, seconds: g.seconds };
        await this.command("leave");
        if (!this.live(epoch) || this.game) return;
        this.setData({ "draft.first": form.first, "draft.seconds": form.seconds, "draft.name": form.name });
        this.showGame(rules.localGame(form, Date.now()));
      },
    });
  },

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
      sound = this.game.winner < 0 ? "draw" : this.game.winner === this.game.me || patch.local ? "win" : "loss";
      flash = ["将死", "困毙"].includes(patch.reason) ? patch.reason : patch.outcome;
    } else if (advanced) {
      sound = patch.check ? "check" : patch.captured ? "capture" : "move";
      flash = patch.check ? "将军" : patch.captured ? "吃子" : "";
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
    const previous = this.game;
    if (!g.code && g.phase === "result" && this.data.phase === "playing" &&
        this.api?.token && this.api.current()) {
      try {
        savePractice(getStoredUser()?.id, g, Date.now());
      } catch {
        this.toast("本局练习记录未能保存");
      }
    }
    const same = previous?.round === g.round && this.data.phase === g.phase && previous?.code === g.code;
    const step = same && g.phase === "result" ? this.data.step : g.moves.length;
    const wasPlaying = this.data.phase === "playing";
    this.game = g;
    if (!same) this.stopReplay();
    clearTimeout(this.thinking);
    const offer = g.offer ? {
      ...g.offer, title: { undo: "悔棋", draw: "和棋", rematch: "再来一局" }[g.offer.action],
      mine: g.offer.by === g.me,
    } : null;
    const patch = {
      phase: g.phase, players: players(g), seats: g.members.length,
      offer, version: g.version || 0, selected: -1, hint: -1, ended: false,
      online: !!g.code, local: g.mode === "local",
    };
    if (g.phase === "result") patch.sheet = "";
    if (g.phase !== "waiting") {
      Object.assign(patch, board.diagram(g, step), timing(g, this.now()), {
        step, count: g.moves.length, limit: g.seconds, next: rules.color(g.moves.length),
        active: rules.turn(g) === g.me ? 0 : 1, canUndo: rules.canUndo(g),
        canPlay: rules.canPlay(g),
        outcome: result(g), reason: g.reason || "", score: g.score[g.me] + " : " + g.score[1 - g.me],
      });
      patch.area = area();
      this.feedback(patch, g.phase === "playing" && !same, g.phase === "result" && wasPlaying,
        same && g.phase === "playing" && step > this.data.step,
        same && g.phase === "playing" && step < this.data.step);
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
    if (!this.live() || !g) return;
    if (g.phase === "playing") {
      if (!g.code && rules.expire(g, this.now())) return this.showGame(g);
      const data = timing(g, this.now());
      if (g.seconds && data.remaining && data.remaining <= 5 && data.remaining !== this.data.remaining && rules.canPlay(g)) {
        this.playSound("tick");
      }
      if (data.duration !== this.data.duration || data.remaining !== this.data.remaining ||
          data.offerSeconds !== this.data.offerSeconds) this.setData(data);
    } else if (g.offer) {
      const { offerSeconds } = timing(g, this.now());
      if (offerSeconds !== this.data.offerSeconds) this.setData({ offerSeconds });
    }
  },

  local(action, point) {
    rules.localAction(this.game, action, this.now(), point);
    this.showGame(this.game);
  },

  layoutBoard() {
    if (this.game && this.game.phase !== "waiting") this.setData({ area: area() });
  },
  onResize() { this.layoutBoard(); },

  tapCell(e) {
    const g = this.game;
    if (!this.live() || !g || !rules.canPlay(g) || this.data.busy || this.data.sheet ||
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
    const g = this.game;
    if (g?.code) return this.command("draw");
    if (g?.mode === "local") wx.showModal({
      title: "双方同意和棋？", content: "确认后本局以和棋结束。",
      success: res => { if (res.confirm && this.live() && g === this.game) this.local("draw"); },
    });
  },
  respond(e) {
    if (!this.game?.offer || Number(e.currentTarget.dataset.version) !== this.game.version) return;
    return this.command("respond", { yes: e.currentTarget.dataset.yes === "yes" });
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
