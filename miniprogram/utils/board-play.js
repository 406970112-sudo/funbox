const { timing, matchView } = require("./board-view");
const { savePractice } = require("./gomoku-practice");
const { boardAvatars } = require("./board-avatars");
const haptics = require("./haptics");

const levels = { easy: "轻松", medium: "进阶", hard: "高手" };

function players(g, chess) {
  const avatars = boardAvatars(g.members, g.code || g.avatarSeed);
  return [g.me, 1 - g.me].map(i => {
    const p = g.members[i];
    const { image, presetKey, backupKey } = avatars[i];
    return {
      seat: i, name: p ? p.name : "等待好友", image, fallback: presetKey, backupKey,
      level: i === 1 && g.mode === "ai" ? levels[g.level] : "",
      color: i === g.black ? "black" : chess ? "red" : "white",
    };
  });
}

function boardPlay(rules, board) {
  return {
    now() { return Date.now() + (this.game?.code ? this.clockOffset || 0 : 0); },
    playSound(kind) {
      if (this.active && !this.talkMic && this.data.sound) this.audio?.play(kind);
    },
    toggleSound() {
      this.setPreference({ currentTarget: { dataset: { key: "sound" } }, detail: { value: !this.data.sound } });
      if (this.data.sound) this.playSound("on");
    },

    showGame(g) {
      const { data } = this;
      board.prepare?.(this, g);
      const { step, same, patch } = matchView(this, g, players(g, data.chess), rules, board);
      const playing = g.phase === "playing";
      const advanced = same && playing && step > data.step;
      const ended = g.phase === "result" && data.phase === "playing";
      const joined = g.phase === "waiting" && g.me === 0 && g.code === this.game?.code &&
        data.phase === "waiting" && data.seats === 1 && g.members.length === 2;
      this.game = g;
      this.guardExit(g);
      this.cancelAnalysis();
      if (!same) {
        this.stopReplay();
        patch.notationOpen = false;
        patch.notationRows = [];
      }
      if (g.mode === "ai") {
        this.saveLocal();
        if (ended && this.api?.token && this.api.userId !== "guest" && this.api.current()) {
          try { savePractice(this.api.userId, g, Date.now()); }
          catch { this.toast("本局练习记录未能保存"); }
        }
      }
      if (joined) {
        if (data.vibration !== false) haptics.remindTurn();
        this.playSound("on");
      }
      if (g.phase !== "waiting") {
        this.updateBoard(g, patch, same, advanced);
        if (ended) this.playSound(g.winner < 0 ? "draw" : patch.won ? "win" : "loss");
        else if (advanced) {
          this.playSound(patch.check ? "check" : patch.captured ? "capture" : "move");
          if (patch.captured && data.vibration !== false) haptics.tapMedium();
          else if (g.code && patch.canPlay && data.vibration !== false) haptics.remindTurn();
        } else if (playing && !same) {
          if (data.sound) this.audio?.preload();
          if (!step) this.playSound("start");
        } else if (playing && step < data.step) this.playSound("undo");
      }
      patch.talkEnabled = !!g.code && g.voiceEpoch != null;
      this.setData(patch, () => {
        if (g.phase === "waiting" && g === this.game) this.previewQr();
        if (g.code && g === this.game) this.talkReady?.();
      });
      // 道具栏与棋盘共用本手的计时、将军及回看状态。
      this.updateProps?.(g, playing && patch.active === 0, true);
      this.scheduleAI();
    },

    cancelAnalysis() {
      clearTimeout(this.thinking);
      this.analysis = null;
      if (this.data.analyzing && !this._tplDisposed) this.setData({ analyzing: false });
    },
    async analyze(g, hint) {
      const token = this.analysis = {};
      const current = () => this.analysis === token && this.live() && this.game === g &&
        g.phase === "playing" && rules.canPlay(g) === hint;
      if (hint) this.setData({ analyzing: true });
      try {
        const point = await rules.suggestAsync(g, hint ? "hard" : g.level, current);
        if (!current() || point < 0) return;
        if (rules.expire(g, this.now())) return this.showGame(g);
        if (!hint) return this.local("move", point);
        this.displayHint(point);
        this.playSound("hint");
      } finally {
        if (this.analysis === token) this.cancelAnalysis();
      }
    },
    scheduleAI() {
      const g = this.game;
      if (g?.mode !== "ai" || g.phase !== "playing" || rules.canPlay(g)) return;
      clearTimeout(this.thinking);
      this.thinking = setTimeout(() => {
        if (this.live() && this.game === g && !rules.canPlay(g)) this.analyze(g, false);
      }, rules.thinkDelay?.(g) || 300);
    },
    hint() {
      const g = this.game;
      if (g?.mode !== "ai" || !rules.canPlay(g) || this.data.analyzing || this.data.liveReview || !this.live()) return;
      return this.analyze(g, true);
    },

    tick() {
      const g = this.game;
      if (!this.live() || !g || this.data.disconnected) return;
      if (g.phase === "playing") {
        if (!g.code && rules.expire(g, this.now())) return this.showGame(g);
        const data = timing(g, this.now(), rules);
        const changed = data.remaining !== this.data.remaining;
        if (g.seconds && data.remaining && data.remaining <= 5 && changed &&
            rules.canPlay(g) && this.data.pendingPoint < 0) this.playSound("tick");
        if (data.duration !== this.data.duration || changed ||
            data.offerSeconds !== this.data.offerSeconds) this.setData(data);
        if (g.code && changed) this.tickProps?.();
      } else if (g.offer) {
        const { offerSeconds } = timing(g, this.now(), rules);
        if (offerSeconds !== this.data.offerSeconds) this.setData({ offerSeconds });
      }
    },
    local(action, point) {
      rules.localAction(this.game, action, this.now(), point);
      this.showGame(this.game);
    },
    undo() {
      if (this.data.liveReview || !this.game || !rules.canUndo(this.game)) return;
      if (this.game.code) return this.command("undo");
      this.local("undo");
    },
    draw() { if (this.game?.code && !this.data.liveReview) return this.command("draw"); },

    seek(step) {
      const g = this.game;
      if (g?.phase !== "result" || !Number.isInteger(step)) return;
      step = Math.min(g.moves.length, Math.max(0, step));
      if (step === this.data.step) return;
      if (board.replayStep && Math.abs(this.data.step - step) === 1) {
        return this.setData(board.replayStep(g, this.data.step, step));
      }
      this.setData(board.diagram(g, step));
    },
    previewStep(e) {
      this.stopReplay();
      if (Date.now() - this.previewTime < 60) return;
      this.previewTime = Date.now();
      this.seek(e.detail.value);
    },
    seekStep(e) {
      this.stopReplay();
      this.previewTime = 0;
      this.seek(e.detail.value);
    },
    replayCursor() {
      return this.data.liveReview ? this.data.reviewFrame.step : this.data.step;
    },
    shift(e) {
      this.stopReplay();
      this.seek(this.replayCursor() + Number(e.currentTarget.dataset.delta));
    },
    stopReplay() {
      clearInterval(this.replay);
      if (this.data.replaying && !this._tplDisposed) this.setData({ replaying: false });
    },
    toggleReplay() {
      if (this.data.replaying) return this.stopReplay();
      if ((!this.data.liveReview && this.data.phase !== "result") || !this.data.count) return;
      if (this.replayCursor() >= this.data.count) this.seek(0);
      this.setData({ replaying: true });
      this.replay = setInterval(() => {
        this.seek(this.replayCursor() + 1);
        if (this.replayCursor() >= this.data.count) this.stopReplay();
      }, 650);
    },
  };
}

module.exports = { boardPlay };
