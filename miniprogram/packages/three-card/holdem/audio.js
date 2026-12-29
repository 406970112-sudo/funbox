const { TableAudio } = require("../table/audio");
const { spokenActions } = require("../table/broadcast");

const lines = ["check", "bet", "flop", "turn", "river", "auto", "showdown", "split"];
const speechMs = { check: 700, bet: 580, auto: 1090, flop: 780, turn: 750, river: 800 };
const cues = { check: "holdem/check", refund: "holdem/refund", call: "call", raise: "raise", bet: "raise", fold: "fold" };

class HoldemAudio extends TableAudio {
  constructor() {
    super({
      storageKey: "funbox.holdem.audio.v1",
      musicTrack: "teahouse",
      effects: [...Object.values(cues), "pot", "holdem/reveal"],
      lines: [...lines, "call", "raise", "fold", "timeout"],
      chatLines: [22, 11, 9, 8, 10, 12, 19, 16, 1, 18],
    });
  }
  speechName(name) {
    return (lines.includes(name) || name.startsWith("chat-") ? "holdem/" : "") + super.speechName(name);
  }
  endMusic() {
    clearTimeout(this.musicEnd);
    this.musicEnd = null;
    super.endMusic();
  }
  observe(room, previous, silent) {
    this.disabled = !!room.audioDisabled;
    if (this.disabled || room.final) return this.stop();
    const h = room.hand, before = previous?.hand;
    if (!h) {
      if (this.hand) this.stop();
      if (!previous?.members || before || silent) this.preload();
      return;
    }
    const next = h.number !== before?.number;
    if (next || silent) {
      this.clearActions();
      this.preload();
    }
    if (h.turn >= 0) this.startMusic(room.roomId + "/" + h.number);
    else if (before?.turn >= 0 && this.hand) {
      // 结算后结束配乐与手牌生命周期同步，开麦取消音效不能撤销它。
      this.musicEnd = setTimeout(() => this.endMusic(), 1550);
    }
    if (this.micActive || silent || !before && !previous?.members) return;
    if (next) {
      this.play("board", "deal");
      this.timers.push(setTimeout(() => this.play("board", "deal"), 320));
      return;
    }
    if (before.turn < 0 || before.turnId === h.turnId && h.turn >= 0) return;
    this.cancelCues();
    const last = h.events[h.events.length - 1];
    const reveal = before.street !== h.street;
    const sound = cues[last.kind];
    if (sound) this.play("board", sound);
    const line = last.auto ? last.kind === "check" ? "auto" : "timeout" : last.kind;
    const say = word => this.play("speech", this.speechName(word));
    if (line !== "refund") say(line);
    // 音效跟随画面，公共牌和结算播报等上一句说完再使用同一声道。
    let speechEnd = speechMs[line] || spokenActions[line]?.ms || 0;
    if (reveal) {
      this.timers.push(setTimeout(() => this.play("board", "holdem/reveal"), 490));
      const streetAt = Math.max(490, speechEnd);
      this.timers.push(setTimeout(() => say(h.street), streetAt));
      speechEnd = streetAt + (speechMs[h.street] || 0);
    }
    if (h.turn < 0) {
      this.timers.push(setTimeout(() => this.play("board", h.winners.includes(room.me) ? "win" : "pot"), 570));
      if (h.reason !== "fold") {
        const result = h.winners.length > 1 ? "split" : "showdown";
        this.timers.push(setTimeout(() => say(result), Math.max(570, speechEnd)));
      }
    }
  }
}
module.exports = { HoldemAudio };
