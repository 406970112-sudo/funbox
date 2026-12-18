const { dealDelay, chipLanding } = require("./effects");
const { spokenActions } = require("./broadcast");

const storageKey = "funbox.three-card.audio.v1";
const folder = "/packages/three-card/audio/";
const cues = {
  look: "look", fold: "fold", timeout: "fold",
  call: "call", raise: "raise", startDuel: "call",
  challenge: "challenge", duel: "duel", proposal: "challenge",
  bonus: "bonus", pot: "pot", deal: "deal",
};
const volumes = {
  teahouse: 0.31, tap: 0.36, turn: 0.49, clock: 0.52, deal: 0.32, look: 0.27,
  fold: 0.26, call: 0.5, raise: 0.5, challenge: 0.31, win: 0.48,
};

function preferences() {
  try {
    const saved = wx.getStorageSync(storageKey);
    const effects = saved?.effects !== false;
    return { music: saved?.music !== false, effects, speech: saved?.speech ?? effects };
  } catch {
    return { music: true, effects: true, speech: true };
  }
}

// Speech, board effects, reminders and taps never replace the music player.
class TableAudio {
  constructor() {
    this.settings = preferences();
    this.channels = {};
    this.timers = [];
    this.localFiles = new Map();
    this.hand = "";
    this.pauseMusic = () => { this.interrupted = true; };
    this.resumeMusic = () => {
      this.interrupted = false;
      this.keepMusicPlaying();
    };
  }

  setOption(key, value) {
    if (!["music", "effects", "speech"].includes(key)) return;
    this.settings = { ...this.settings, [key]: value };
    if (key === "music") {
      this.musicFailed = false;
      if (value) this.keepMusicPlaying();
      else this.release("music");
    } else if (key === "speech") {
      if (!value) this.release("speech");
    } else if (value) this.tap();
    else this.stopEffects();
    try {
      wx.setStorageSync(storageKey, this.settings);
    } catch {
      wx.showToast({ title: "声音设置仅本次有效", icon: "none" });
    }
  }

  release(channel) {
    const player = this.channels[channel];
    if (!player) return;
    delete this.channels[channel];
    try {
      player.destroy();
    } catch {
      // The native context may already be gone when the page is hidden.
    }
  }

  retryLocal(channel, player) {
    if (this.channels[channel] !== player) return;
    try {
      // Some native players need a wxfile path. Retry a packaged track only
      // once, and keep the copy only for the lifetime of this table.
      const src = player.src;
      if (!src.startsWith(folder) || this.localFiles.has(src)) {
        if (channel === "music") this.musicFailed = true;
        return this.release(channel);
      }
      const file = wx.env.USER_DATA_PATH + "/funbox-three-card-" + src.slice(folder.length);
      const fs = wx.getFileSystemManager();
      fs.writeFileSync(file, fs.readFileSync(src));
      this.localFiles.set(src, file);
      player.src = file;
      player.play();
    } catch {
      if (channel === "music") this.musicFailed = true;
      this.release(channel);
    }
  }

  play(channel, name, rate = 1) {
    const music = channel === "music";
    const spoken = channel === "speech";
    if (!this.settings[music || spoken ? channel : "effects"] || !wx.createInnerAudioContext) return;
    const path = folder + name + ".mp3";
    const src = this.localFiles.get(path) || path;
    let player = this.channels[channel];
    try {
      if (!player) {
        player = wx.createInnerAudioContext({ useWebAudioImplement: !music });
        this.channels[channel] = player;
        player.loop = music;
        player.onError(() => this.retryLocal(channel, player));
      } else {
        player.stop();
      }
      player.volume = spoken ? 0.94 : music && this.ducked ? 0.07 : volumes[name] || 0.6;
      if (player.src !== src) player.src = src;
      if (music && this.position) {
        player.startTime = this.position;
        this.position = 0;
      }
      if (spoken && "playbackRate" in player) player.playbackRate = rate;
      player.play();
    } catch {
      this.release(channel);
    }
  }

  startMusic(hand) {
    if (this.hand && this.hand !== hand) this.endMusic();
    if (!this.hand) {
      wx.onAudioInterruptionBegin?.(this.pauseMusic);
      wx.onAudioInterruptionEnd?.(this.resumeMusic);
    }
    if (hand !== this.savedHand) this.position = 0;
    this.hand = hand;
    this.keepMusicPlaying();
  }

  keepMusicPlaying() {
    if (!this.hand || !this.settings.music || this.interrupted || this.musicFailed) return;
    const music = this.channels.music;
    if (!music) return this.play("music", "teahouse");
    try {
      if (music.paused) music.play();
    } catch {
      this.release("music");
    }
  }

  endMusic() {
    if (this.hand) {
      wx.offAudioInterruptionBegin?.(this.pauseMusic);
      wx.offAudioInterruptionEnd?.(this.resumeMusic);
    }
    this.hand = "";
    this.musicFailed = false;
    this.interrupted = false;
    this.release("music");
  }

  duck(active) {
    if (this.ducked === active) return;
    this.ducked = active;
    try {
      if (this.channels.music) this.channels.music.volume = active ? 0.07 : volumes.teahouse;
    } catch {
      this.release("music");
    }
  }

  tap() {
    this.keepMusicPlaying();
    this.play("ui", "tap");
  }

  alert(name) {
    this.play("alert", name);
  }

  cancelCues() {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers = [];
  }

  notice(item, hand, fx) {
    this.cancelCues();
    if (!item || !wx.createInnerAudioContext) return;
    const line = spokenActions[item.kind];
    if (line) this.play("speech", "say-" + line.name, item.speechRate);
    if (!this.settings.effects) return;
    const win = item.kind === "pot" && hand.winners.includes(hand.mine.i);
    const sound = win ? "win" : cues[item.kind];
    if (!sound) return;
    const play = () => this.play("board", sound);
    // Follow the same server-clock offset and catch-up speed as the flights.
    // Text-only announcements get one immediate cue.
    if (!fx.kind) return play();
    const delay = (ms) => ms * fx.pace - fx.lag;
    if (item.kind === "deal") {
      const count = hand.players.length;
      for (let round = 0; round < 3; round++) {
        const wait = delay(dealDelay(count, round * count));
        if (wait > 0) this.timers.push(setTimeout(play, wait));
        else if (wait > -150) play();
      }
      return;
    }
    const wait = delay(item.paid ? chipLanding : item.kind === "pot" ? 490 : 0);
    if (wait > 0) this.timers.push(setTimeout(play, wait));
    else play();
  }

  stopEffects() {
    this.cancelCues();
    for (const channel of ["board", "ui", "alert"]) this.release(channel);
  }

  clearActions() {
    this.stopEffects();
    this.release("speech");
  }

  stop(rememberPosition = false) {
    this.savedHand = rememberPosition ? this.hand : "";
    try {
      this.position = rememberPosition ? this.channels.music?.currentTime || 0 : 0;
    } catch {
      this.position = 0;
    }
    this.clearActions();
    this.endMusic();
    for (const file of this.localFiles.values()) {
      try {
        wx.getFileSystemManager().unlinkSync(file);
      } catch {
        // The next retry overwrites the same bounded set of file names.
      }
    }
    this.localFiles.clear();
  }
}

module.exports = { TableAudio };
