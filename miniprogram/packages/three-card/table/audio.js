const { dealDelay, chipLanding } = require("./effects");
const { spokenActions } = require("./broadcast");
const { quick } = require("./chat-choices");
const { assetUrl, currentCachedAsset, loadAsset, subscribeAssets } = require("../../../utils/online-assets");

const storageKey = "funbox.three-card.audio.v1";
const chatLines = quick.filter(p => !p.game || p.game === "three").map(p => p.phraseId);
const audioKey = name => (name.includes("/") ? name : "three-card/" + name) + ".mp3";
const cues = {
  look: "look", fold: "fold", timeout: "fold",
  call: "call", raise: "raise", startDuel: "call",
  challenge: "challenge", duel: "duel", proposal: "challenge",
  bonus: "bonus", pot: "pot", deal: "deal",
};
const volumes = {
  "chat-pop": 0.16,
  music: 0.31, tap: 0.36, turn: 0.49, clock: 0.52, deal: 0.32, look: 0.27,
  fold: 0.26, call: 0.5, raise: 0.5, challenge: 0.31, win: 0.48,
};

function preferences(key) {
  let saved;
  try {
    saved = wx.getStorageSync(key) || (key !== storageKey && wx.getStorageSync(storageKey));
  } catch {
    // Use the same defaults as a first visit when storage is unavailable.
  }
  const effects = saved?.effects !== false;
  return {
    music: saved?.music !== false, effects, speech: saved?.speech ?? effects,
    speaker: saved?.speaker === "male" ? "male" : "female",
  };
}

// Speech, board effects, reminders and taps never replace the music player.
class TableAudio {
  constructor(options = {}) {
    this.options = options;
    this.settings = preferences(options.storageKey || storageKey);
    this.chatLines = options.chatLines || chatLines;
    this.musicTrack = options.musicTrack || "lucky-streak";
    this.musicVolume = volumes.music;
    this.cueGain = 1;
    this.cueVolumes = {};
    this.micActive = false;
    this.channels = {};
    this.timers = [];
    this.pending = {};
    this.hand = "";
    this.pauseMusic = () => { this.interrupted = true; };
    this.resumeMusic = () => {
      this.interrupted = false;
      this.keepMusicPlaying();
    };
  }

  setOption(key, value) {
    if (key === "speaker") {
      if (!["female", "male"].includes(value) || value === this.settings.speaker) return;
    } else if (!["music", "effects", "speech"].includes(key)) return;
    this.settings = { ...this.settings, [key]: value };
    if (key === "music") {
      this.musicFailed = false;
      if (value) this.keepMusicPlaying();
      else this.release("music");
    } else if (key === "speech" || key === "speaker") {
      this.release("speech");
      this.release("chatWord");
    } else if (value) this.tap();
    else this.stopEffects();
    this.preload();
    try {
      wx.setStorageSync(this.options.storageKey || storageKey, this.settings);
    } catch {
      wx.showToast({ title: "声音设置仅本次有效", icon: "none" });
    }
  }

  speechName(name) {
    return (this.settings.speaker === "male" ? "say-male-" : "say-") + name;
  }

  // 在等待页先备好配乐和发牌声。留出下载位置给新入座的头像。
  async preload() {
    if (this.disabled || !wx.createInnerAudioContext || !wx.downloadFile) return;
    if (!this.unsubscribe) {
      this.unsubscribe = subscribeAssets(() => {
        this.preload();
        this.musicFailed = false;
        this.keepMusicPlaying();
      });
    }
    const names = new Set();
    if (this.settings.music) names.add(this.musicTrack);
    if (this.settings.effects) {
      for (const name of ["deal", "turn", "tap", "clock", "win", ...(this.options.effects || Object.values(cues))]) names.add(name);
    }
    if (this.settings.speech) {
      for (const name of this.options.lines || Object.values(spokenActions).map(line => line.name)) names.add(this.speechName(name));
    }
    if (this.settings.effects) names.add("chat-pop");
    if (this.settings.speech) {
      for (const id of this.chatLines) names.add(this.speechName("chat-" + id));
    }
    const queue = [...names];
    this.batch = queue;
    const next = async () => {
      while (this.batch === queue && queue.length) await loadAsset(audioKey(queue.shift()));
    };
    await Promise.all([next(), next()]);
  }

  release(channel) {
    delete this.pending[channel];
    const player = this.channels[channel];
    if (!player) return;
    delete this.channels[channel];
    delete this.cueVolumes[channel];
    if (this.micActive) {
      try { player.volume = 0; player.stop(); } catch { /* still destroy the native player */ }
    }
    try {
      player.destroy();
    } catch {
      // The native context may already be gone when the page is hidden.
    }
  }

  play(channel, name) {
    const music = channel === "music";
    const spoken = channel === "speech" || channel === "chatWord";
    if (this.micActive || this.disabled || !this.settings[music ? "music" : spoken ? "speech" : "effects"] || !wx.createInnerAudioContext) return;
    if (channel === "speech") this.release("chatWord");
    const key = audioKey(name);
    const url = assetUrl(key);
    if (!url) return;
    delete this.pending[channel];
    // 旧缓存只在下载失败时由 loadAsset 兜底，避免首局一直循环旧版配乐。
    const src = currentCachedAsset(key) || (!wx.downloadFile && url);
    if (src) return this.playFile(channel, name, src);

    // 同一声道只接受最新动作。弱网时跳过已错过时机的短音，离桌后不能再响。
    const request = { at: Date.now() };
    this.pending[channel] = request;
    loadAsset(key).then(path => {
      if (this.pending[channel] !== request) return;
      delete this.pending[channel];
      if (url !== assetUrl(key)) return;
      if (!path) {
        if (music) this.musicFailed = true;
        return;
      }
      if (music ? this.interrupted : Date.now() - request.at > 250) return;
      this.playFile(channel, name, path);
    });
  }

  playFile(channel, name, src) {
    const music = channel === "music";
    const spoken = channel === "speech";
    let player = this.channels[channel];
    try {
      if (!player) {
        player = wx.createInnerAudioContext({ useWebAudioImplement: !music });
        this.channels[channel] = player;
        player.loop = music;
        player.onError(() => {
          if (this.channels[channel] !== player) return;
          if (music) this.musicFailed = true;
          this.release(channel);
        });
      } else {
        player.stop();
      }
      if (!music) this.cueVolumes[channel] = spoken ? 0.96 : channel === "chatWord" ? 0.72 : volumes[name] || 0.6;
      player.volume = music ? this.musicVolume : this.cueVolumes[channel] * this.cueGain;
      if (player.src !== src) player.src = src;
      if (music && this.position) {
        player.startTime = this.position;
        this.position = 0;
      }
      player.play();
    } catch {
      this.release(channel);
    }
  }

  // Only a verified theme may replace the existing project track. Retain the
  // same channel, opt-outs and microphone interruptions across hand updates.
  useTableTrack(key) {
    const next = key ? key.replace(/\.mp3$/, "") : this.options.musicTrack || "lucky-streak";
    if (next === this.musicTrack) return;
    this.release("music");
    this.position = 0;
    this.savedHand = "";
    this.musicTrack = next;
    this.musicFailed = false;
    this.keepMusicPlaying();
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
    if (this.micActive || !this.hand || !this.settings.music || this.interrupted || this.musicFailed || this.pending.music) return;
    const music = this.channels.music;
    if (!music) return this.play("music", this.musicTrack);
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

  rememberMusic() {
    this.savedHand = this.hand;
    if (!this.channels.music) return;
    try {
      this.position = this.channels.music.currentTime || 0;
    } catch {
      this.position = 0;
    }
  }

  // 录音前让出所有游戏声道，防止外放回采。仅恢复配乐，不改变个人开关。
  setMicActive(active, resume = true) {
    if (this.micActive === active) return;
    this.micActive = active;
    if (active) {
      this.rememberMusic();
      this.release("music");
      this.clearActions();
    } else if (resume) this.keepMusicPlaying();
  }

  duck(joined, speaking) {
    // 只听和说话间隙也保持低音量，避免配乐盖住下一句的开头。
    const volume = !joined ? volumes.music : speaking ? 0.015 : 0.05;
    if (this.musicVolume === volume) return;
    this.musicVolume = volume;
    this.cueGain = !joined ? 1 : speaking ? 0.15 : 0.4;
    for (const channel of Object.keys(this.channels)) {
      try {
        this.channels[channel].volume = channel === "music" ? volume : this.cueVolumes[channel] * this.cueGain;
      } catch {
        this.release(channel);
      }
    }
  }

  chatMessage(phraseId, incoming = false) {
    if (this.micActive || this.disabled) return;
    const now = Date.now();
    if (incoming && this.settings.effects && (this.lastChatPop == null || now - this.lastChatPop >= 1500)) {
      this.lastChatPop = now;
      this.play("chatPop", "chat-pop");
    }
    // 不截断行动播报，也不让排队下载的配音在播报期间插入。
    if (this.chatLines.includes(phraseId) && !this.pending.speech && this.channels.speech?.paused !== false) {
      this.play("chatWord", this.speechName("chat-" + phraseId));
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
    if (this.micActive || !item || !wx.createInnerAudioContext) return;
    const line = spokenActions[item.kind];
    if (line) this.play("speech", this.speechName(line.name));
    if (!this.settings.effects) return;
    const win = item.kind === "pot" && hand.winners.includes(hand.mine.i);
    const sound = win ? "win" : cues[item.kind];
    if (!sound) return;
    const play = () => this.play("board", sound);
    // Follow the same server-clock offset and catch-up speed as the flights.
    // Text-only announcements get one immediate cue.
    if (!fx?.kind) return play();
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
    const wait = delay(item.paid ? chipLanding : item.kind === "pot" ? 490 : item.flare?.hit || 0);
    if (wait > 0) this.timers.push(setTimeout(play, wait));
    else play();
  }

  stopEffects() {
    this.cancelCues();
    for (const channel of ["board", "ui", "alert", "chatPop"]) this.release(channel);
  }

  clearActions() {
    this.stopEffects();
    this.release("speech");
    this.release("chatWord");
  }

  stop(rememberPosition = false) {
    this.batch = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (rememberPosition) this.rememberMusic();
    else {
      this.savedHand = "";
      this.position = 0;
    }
    this.clearActions();
    this.endMusic();
  }
}

module.exports = { TableAudio, chatLines };
