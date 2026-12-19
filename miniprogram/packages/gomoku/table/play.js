const rules = require("../match");
const board = require("./board");
const haptics = require("../../../utils/haptics");
const { resolveAvatarUrl } = require("../../../utils/profile-avatar");
const { getStoredUser } = require("../../../utils/auth");
const { savePractice } = require("../../../utils/gomoku-practice");

const localArt = "/packages/gomoku/art/";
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
      color: i === g.black ? "black" : "white",
    };
  });
}

function timing(g, now) {
  const { elapsed, remaining } = rules.clocks(g, now);
  return {
    times: [format(elapsed[g.me]), format(elapsed[1 - g.me])],
    duration: format(elapsed[0] + elapsed[1]), remaining,
    offerSeconds: g.offer ? Math.max(0, Math.ceil((g.offer.until - now) / 1000)) : 0,
  };
}

function result(g) {
  if (g.winner === -1) return "和棋";
  return g.winner === g.me ? "你赢了！" : "对方获胜";
}

function windowInfo() {
  return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

const play = {
  now() { return Date.now() + (this.game?.code ? this.clockOffset || 0 : 0); },

  playSound() {
    if (!this.data.sound || !wx.createInnerAudioContext) return;
    if (!this.audio) {
      this.audio = wx.createInnerAudioContext();
      this.audio.src = localArt + "move.wav";
      this.audio.volume = 0.6;
    }
    this.audio.stop();
    this.audio.play();
  },

  showGame(g) {
    const previous = this.game;
    if (g.mode === "ai" && g.phase === "result" && this.data.phase === "playing" &&
        this.api?.token && this.api.current()) {
      try {
        savePractice(getStoredUser()?.id, g, Date.now());
      } catch {
        this.toast("本局练习记录未能保存");
      }
    }
    const same = previous?.round === g.round && this.data.phase === g.phase && previous?.code === g.code;
    const step = same && g.phase === "result" ? this.data.step : g.moves.length;
    const advanced = same && step > this.data.step;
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
      online: !!g.code,
    };
    if (g.phase === "result") patch.sheet = "";
    if (g.phase !== "waiting") {
      Object.assign(patch, board.diagram(g, step), timing(g, this.now()), {
        step, count: g.moves.length, limit: g.seconds, next: rules.color(g.moves.length),
        active: rules.turn(g) === g.me ? 0 : 1, canUndo: rules.canUndo(g),
        canPlay: rules.canPlay(g),
        outcome: result(g), reason: g.reason || "", score: g.score[g.me] + " : " + g.score[1 - g.me],
      });
      if (!same || !this.data.area) {
        patch.area = board.area(windowInfo(), false, g.phase === "result");
        patch.zoom = false;
        patch.x = patch.y = 0;
        this.pan = null;
      } else if (this.data.zoom && step !== this.data.step) {
        this.position(patch, patch.area || this.data.area, -1, this.pan);
      }
      if (advanced || (g.phase === "result" && g.reason === "五连" && this.data.phase === "playing")) {
        this.playSound();
        if (g.code && patch.canPlay) haptics.remindTurn();
      }
    }
    this.setData(patch);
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

  position(patch, area, selected, pan) {
    const target = board.focus(area, this.game.moves, selected, pan);
    // A movable-view can be panned independently of its initial x/y bindings.
    if (!pan || target.x !== pan.x || target.y !== pan.y) Object.assign(patch, target);
    this.pan = target;
  },

  layoutBoard(zoom) {
    if (!this.game || this.game.phase === "waiting") return;
    const area = board.area(windowInfo(), zoom, this.game.phase === "result");
    const patch = { area, zoom };
    this.position(patch, area, Math.max(this.data.selected, this.data.hint), null);
    this.setData(patch);
  },
  onResize() { this.layoutBoard(this.data.zoom); },
  zoomBoard() { this.layoutBoard(!this.data.zoom); },
  onPan(e) {
    if (this.data.zoom) this.pan = { x: e.detail.x, y: e.detail.y };
  },

  touchStart(e) {
    this.touch = e.touches[0];
    this.dragged = e.touches.length !== 1;
  },
  touchMove(e) {
    const p = e.touches[0], start = this.touch;
    if (!start || !p || e.touches.length !== 1 ||
        Math.hypot(p.clientX - start.clientX, p.clientY - start.clientY) >= 6) this.dragged = true;
  },
  cancelTouch() { this.dragged = true; },
  tapCell(e) {
    const g = this.game;
    if (!this.live() || this.dragged || this.data.busy || !g || !rules.canPlay(g) || this.data.sheet ||
        (g.seconds && !rules.clocks(g, this.now()).remaining)) return;
    const point = Number(e.currentTarget.dataset.point);
    if (!Number.isInteger(point) || point < 0 || point >= 225 || g.moves.includes(point)) return;
    if (point !== this.data.selected) {
      this.setData({ selected: point, hint: -1 });
      haptics.tapLight();
      return;
    }
    haptics.tapMedium();
    if (g.code) return this.command("move", { point });
    this.local("move", point);
  },

  hint() {
    const g = this.game;
    if (!g || g.code || !rules.canPlay(g)) return;
    const hint = rules.suggest(g, "hard");
    const patch = { hint, selected: -1 };
    if (this.data.zoom) this.position(patch, this.data.area, hint, this.pan);
    this.setData(patch);
  },

  undo() {
    if (!this.game || !rules.canUndo(this.game)) return;
    if (this.game.code) return this.command("undo");
    this.local("undo");
  },
  draw() { return this.command("draw"); },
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
