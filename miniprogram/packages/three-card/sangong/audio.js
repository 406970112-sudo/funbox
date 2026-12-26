const { TableAudio } = require("../table/audio");
const { dealDelay, dealOrder } = require("./dealing");
const assets = require("../../../utils/online-assets");

const storageKey = "funbox.sangong.audio.v1";
const track = "sangong/lounge";
const lines = [
  "bet",
  "bank",
  "deal",
  "show",
  "boom",
  "nine",
  "mixed",
  "small",
  "big",
  "hurry",
  "next",
  "finish",
];
const effects = [
  "ready",
  "tap",
  "bet",
  "deal",
  "flip",
  "boom",
  "collect",
  "win",
  "nine",
  "mixed",
  "small",
  "big",
];
const speechChannel = (channel) => channel === "speech" || channel === "chatWord";
const toast = (title) => wx.showToast({ title, icon: "none" });

// 只从已公开的亮牌舞台选取语音。单公九、双公九与普通九点共用特效，但分开播报。
function announcement(plan) {
  if (plan.fx && plan.fx !== "nine") return plan.fx;
  const kind = plan.detail || plan.label;
  if (kind === "9点" || kind === "九点") return "nine";
  if (/^[0-8]点$/.test(kind)) return "p" + kind[0];
  if (/^[单双]公[零一二三四五六七八九]$/.test(kind))
    return (kind[0] === "单" ? "a" : "b") + "零一二三四五六七八九".indexOf(kind[2]);
}

// 复用炸金花的原生播放器、录音让路、设置与断点续播。房间共用同一首配乐。
class SangongAudio extends TableAudio {
  constructor(page) {
    super({ storageKey });
    // TableAudio 默认继承炸金花的偏好。比三公首次使用固定为普通话女声。
    let saved;
    try {
      saved = wx.getStorageSync(storageKey);
    } catch {
      /* 无存储时用默认值。 */
    }
    if (!saved) this.settings = { music: true, effects: true, speech: true, speaker: "female" };
    this.page = page;
    this.jobs = new Set();
    this.musicVolume = 0.18;
    this.pauseMusic = () => {
      this.interrupted = true;
      this.rememberMusic();
      this.release("music");
      this.cancelCues();
    };
    this.refresh = ({ isConnected = true } = {}) => {
      if (!isConnected || !this.hand) return;
      if (this.musicUrl !== assets.assetUrl(track + ".mp3")) this.release("music");
      this.musicFailed = false;
      this.keepMusicPlaying();
      this.preload();
    };
  }

  speechName(key) {
    return "sangong/" + (this.settings.speaker === "male" ? "m-" : "f-") + key + ".mp3";
  }

  // 只预热常用提示和当前声线，具体点数及快捷语按需下载。
  async preload() {
    if (!this.hand || !wx.createInnerAudioContext || !wx.downloadFile) return;
    const batch = (this.batch = {});
    const keys = [];
    for (let i = 0; i < Math.max(lines.length, effects.length); i++) {
      if (this.settings.speech && lines[i]) keys.push(this.speechName(lines[i]));
      if (this.settings.effects && effects[i]) keys.push("sangong/s-" + effects[i] + ".mp3");
    }
    for (const key of keys) {
      if (this.batch !== batch || !(await assets.loadAsset(key))) return;
    }
  }

  play(channel) {
    if (channel === "music") {
      this.musicUrl = assets.assetUrl(track + ".mp3");
      return super.play(channel, track);
    }
    // 打开音效开关时试听筹码声，其余按钮只播放点击音。
    if (channel === "ui") {
      if (this.page.data.audioSettings?.effects === false && this.settings.effects) {
        this.preview = true;
        return this.effect("bet");
      }
      this.effect("tap", 0, 0.36);
    }
  }

  setOption(key, value) {
    this.closePreview();
    if (key === "speaker" || key === "speech") this.clearChannels(speechChannel);
    super.setOption(key, value);
  }

  duck(joined, speaking) {
    this.joined = joined;
    this.speaking = speaking;
    this.cueGain = !joined ? 1 : speaking ? 0.15 : 0.4;
    this.musicVolume = joined
      ? speaking
        ? 0.015
        : 0.05
      : this.channels.speech || this.channels.chatWord
        ? 0.086
        : 0.18;
    for (const [channel, player] of Object.entries(this.channels)) {
      try {
        player.volume = channel === "music" ? this.musicVolume : this.cueVolumes[channel] * this.cueGain;
      } catch {
        super.release(channel);
      }
    }
  }

  release(channel) {
    super.release(channel);
    if (speechChannel(channel)) this.duck(this.joined, this.speaking);
  }

  // 在动画起点就请求声音，按画面真正到达的时刻播放。过期、离桌或被中断的请求不能补播。
  async cue(key, channel, delay, volume) {
    if (this.micActive || this.interrupted || !wx.createInnerAudioContext || this.page.active === false)
      return;
    const url = assets.assetUrl(key);
    if (!url || delay < -150) return;
    const job = { channel, at: Date.now() + delay };
    this.jobs.add(job);
    const src = assets.currentCachedAsset(key) || (await assets.loadAsset(key));
    if (!this.jobs.has(job)) return;
    const play = () => {
      if (!this.jobs.delete(job) || !src || url !== assets.assetUrl(key) || Date.now() - job.at > 450) return;
      if (channel === "chatWord" && this.channels.speech) return;
      // 旧请求晚于下一条同类声音完成下载时，不得打断新提示。
      for (const prior of this.jobs) {
        if (prior.channel === channel && prior.at <= job.at) {
          this.jobs.delete(prior);
          clearTimeout(prior.timer);
        }
      }
      if (channel === "speech") this.release("chatWord");
      this.release(channel);
      super.playFile(channel, key, src);
      const player = this.channels[channel];
      if (!player) return;
      this.cueVolumes[channel] = volume;
      this.duck(this.joined, this.speaking);
      player.onEnded?.(() => {
        if (this.channels[channel] === player) this.release(channel);
      });
    };
    const wait = job.at - Date.now();
    if (wait > 0) job.timer = setTimeout(play, wait);
    else play();
  }

  effect(name, delay = 0, gain = 0.5, channel = name) {
    if (this.settings.effects) this.cue("sangong/s-" + name + ".mp3", channel, delay, gain);
  }

  say(key, delay = 0, audition = false) {
    if (!key || (!this.settings.speech && !audition)) return;
    this.cue(this.speechName(key), "speech", delay, 0.82);
  }

  chatMessage(id, incoming) {
    if (this.preview) return;
    const now = Date.now();
    if (incoming && this.settings.effects && (this.lastChatPop == null || now - this.lastChatPop >= 1500)) {
      this.lastChatPop = now;
      this.cue("three-card/chat-pop.mp3", "chatPop", 0, 0.16);
    }
    if (!this.settings.speech || !Number.isInteger(id) || this.channels.speech) return;
    if ([...this.jobs].some((job) => job.channel === "speech")) return;
    this.cue(this.speechName("q" + id), "chatWord", 0, 0.72);
  }

  observe(room, prev, patch, resume) {
    if (room.final) {
      if (!prev?.final && !resume) this.finish();
      else this.stop();
      return;
    }
    if (this.preview && (patch.sheet ?? this.page.data.sheet) !== "settings") this.closePreview();
    if (this.hand !== room.code && wx.createInnerAudioContext) {
      if (this.hand) this.stop();
      this.startMusic(room.code);
      this.unsubscribe = assets.subscribeAssets(this.refresh);
      wx.onNetworkStatusChange?.(this.refresh);
      this.preload();
    } else this.keepMusicPlaying();
    if (resume) return;
    const h = room.hand,
      old = prev?.hand;
    if (!h) {
      if (!prev || old) this.effect("ready", 0, 0.37);
      return;
    }
    if (room.rematch) {
      if (!patch.host && prev?.rematch?.id !== room.rematch.id) this.say("next");
      return;
    }
    if (!old || old.sangong.startVersion !== h.sangong.startVersion || old.number !== h.number) {
      if (patch.needsBet) this.say("bet");
      else if (patch.waitingBet && patch.mine.banker) this.say("bank");
      return;
    }
    if (patch.done) return;
    const fresh = patch.stakes?.filter((s) => !old.players[s.seat].paid);
    if (fresh?.length) {
      const fly = fresh.some((s) => s.fly);
      this.effect("bet", fly ? 377 : 0, 0.52);
      if (fly) this.effect("bet", 541, 0.35, "betTail");
    }
    if (patch.canReveal && old.sangong.phase === "bet") this.alert("turn");
  }

  notice(item, hand, timing) {
    if (item.kind !== "deal") return;
    this.closePreview();
    const { lag, pace } = timing;
    const n = hand.players.length;
    const quiet = this.page.data.dealFx?.quiet;
    if (!quiet) this.say("deal", 45 * pace - lag);
    // 每三张及发给自己时响一次。减弱动画按圈落牌，只在换圈时响。
    let channel = 0;
    for (const { j, seat } of dealOrder(n, hand.starter)) {
      if (quiet ? j % n !== 0 : j % 3 !== 0 && seat !== this.page.data.me) continue;
      const at = quiet && j === 0 ? 0 : dealDelay(n, j);
      this.effect("deal", at * pace - lag, 0.45, "deal" + (channel++ % 3));
    }
  }

  alert(kind) {
    if (kind === "turn") this.say("show");
    if (kind === "clock") this.say("hurry");
  }

  ordinary(row, peeked) {
    if (!peeked) this.effect("flip", 0, 0.4);
    this.say(announcement({ label: row.kind }), peeked ? 0 : 320);
  }

  reveal(plan, elapsed = 0) {
    // 补到净分的同一张舞台只加一次收筹声。原来的翻牌及播报沿用首帧时钟。
    const hit = plan.quiet ? 0 : Math.max(0, plan.hit - elapsed);
    if (!elapsed) {
      this.cancelCues();
      this.effect("flip", plan.quiet ? 0 : plan.fx === "boom" ? 285 : 130, 0.45);
      if (plan.fx) this.effect(plan.fx, hit, 0.55);
      this.say(announcement(plan), hit + 40);
    }
    if (!plan.fx && Number(plan.score) > 0) this.effect("win", hit, 0.38);
    if (plan.flare.flights.length) this.effect("collect", plan.arrival - 50, 0.49);
  }

  finish() {
    this.stop();
    this.say("finish");
  }

  listen() {
    const stop = this.page.data.audioTesting;
    this.cancelCues();
    if (stop) return;
    if (this.micActive) return toast("请先关闭麦克风");
    const { music, effects, speech } = this.settings;
    if (!music && !effects && !speech) return toast("请先开启一种声音");
    this.preview = true;
    this.page.setData({ audioTesting: true });
    this.keepMusicPlaying();
    this.say("bet");
    this.effect("bet", 830);
    this.say("deal", 1230);
    for (let i = 0; i < 3; i++) this.effect("deal", 1450 + i * 334, 0.42, "deal" + i);
    this.say("show", 2790);
    this.effect("flip", 3770);
    this.effect("boom", 4480);
    this.say("boom", 4600);
    this.effect("collect", 5360);
    this.timers.push(setTimeout(() => this.closePreview(), 6250));
  }

  closePreview() {
    if (this.preview) this.cancelCues();
  }

  clearChannels(accept) {
    for (const job of this.jobs) {
      if (accept(job.channel)) {
        this.jobs.delete(job);
        clearTimeout(job.timer);
      }
    }
    for (const channel of Object.keys(this.channels)) {
      if (channel !== "music" && accept(channel)) this.release(channel);
    }
  }

  stopEffects() {
    this.clearChannels((channel) => !speechChannel(channel));
  }

  clearActions() {
    this.cancelCues();
  }

  cancelCues() {
    super.cancelCues();
    this.clearChannels(() => true);
    this.preview = false;
    if (this.page.data.audioTesting) this.page.setData({ audioTesting: false });
  }

  stop(remember = false) {
    if (this.hand) wx.offNetworkStatusChange?.(this.refresh);
    super.stop(remember);
  }
}

const audioMethods = {
  listen() {
    this.audio.listen();
  },
  voicePick(e) {
    const speaker = e.currentTarget.dataset.voice;
    this.audio.cancelCues();
    this.audio.setOption("speaker", speaker);
    this.setData({ audioSettings: this.audio.settings });
    this.audio.preview = true;
    this.audio.say("show", 0, true);
  },
  soundSwitch(e) {
    const key = e.currentTarget.dataset.key;
    this.audio.setOption(key, e.detail.value);
    this.setData({ audioSettings: this.audio.settings });
    if (key === "speech" && e.detail.value) {
      this.audio.preview = true;
      this.audio.say("bet");
    }
  },
};

module.exports = { SangongAudio, audioMethods };
