const assets = require("../../../utils/online-assets");

const track = "sichuan/teahouse.mp3";

// 一间房共用一个播放器。换局或挂载、卸载牌桌特效组件都不重播。
class RoomMusic {
  constructor(settings) {
    this.settings = settings;
    this.interrupt = () => {
      this.interrupted = true;
      this.release();
    };
    this.resume = () => {
      this.interrupted = false;
      this.play();
    };
    this.network = ({ isConnected }) => {
      if (isConnected) this.play();
    };
  }

  start(code) {
    if (!code || !wx.createInnerAudioContext) return;
    if (this.room !== code) {
      if (this.room) this.stop();
      if (this.savedRoom !== code) this.position = 0;
      this.room = code;
      wx.onAudioInterruptionBegin?.(this.interrupt);
      wx.onAudioInterruptionEnd?.(this.resume);
      wx.onNetworkStatusChange?.(this.network);
      this.unsubscribe = assets.subscribeAssets(() => {
        if (this.url !== assets.assetUrl(track)) this.release(false);
        this.play();
      });
    }
    this.play();
  }

  configure(settings) {
    this.settings = settings;
    if (!this.enabled()) return this.release();
    if (this.player) this.updateVolume();
    else this.play();
  }

  enabled() {
    const { music, musicVol, audioOn } = this.settings;
    return this.room && audioOn && music && musicVol > 0 && !this.mic && !this.interrupted;
  }

  setMicActive(mic, resume = true) {
    this.mic = mic;
    if (mic) this.release();
    else if (resume) this.play();
  }

  duck(joined, speaking) {
    const gain = !joined ? 1 : speaking ? 0.05 : 0.18;
    if (this.gain === gain) return;
    this.gain = gain;
    if (this.player) this.updateVolume();
  }

  get volume() {
    return (this.settings.musicVol / 100) * (this.gain ?? 1);
  }

  updateVolume() {
    try {
      this.player.volume = this.volume;
    } catch {
      this.release(false);
    }
  }

  // 同一次失败只自动重试一次。重新联网、清单更新和手动开启均可立即再试。
  async play(retry = true) {
    if (!this.enabled() || this.player || this.pending) return;
    clearTimeout(this.retry);
    const request = (this.pending = {});
    const url = (this.url = assets.assetUrl(track));
    let player;
    const fail = () => {
      this.release(false);
      if (retry && this.enabled()) this.retry = setTimeout(() => this.play(false), 3000);
    };
    try {
      const src = await assets.loadAsset(track);
      if (this.pending !== request) return;
      if (!src || url !== assets.assetUrl(track)) return fail();
      player = this.player = wx.createInnerAudioContext({ useWebAudioImplement: false });
      this.pending = null;
      player.onError(() => {
        if (this.player === player) fail();
      });
      player.loop = true;
      player.volume = this.volume;
      if (this.position) player.startTime = this.position;
      player.src = src;
      if (this.player === player) player.play();
    } catch {
      if (this.pending === request || (player && this.player === player)) fail();
    }
  }

  release(remember = true) {
    clearTimeout(this.retry);
    this.pending = null;
    const player = this.player;
    this.player = null;
    if (!remember) this.position = 0;
    if (!player) return;
    try {
      if (remember) this.position = player.currentTime || 0;
      player.volume = 0;
      player.stop();
    } catch { /* 微信中断时原生播放器可能已失效。 */ }
    try { player.destroy(); } catch { /* 已释放。 */ }
  }

  stop(remember = false) {
    this.release(remember);
    this.savedRoom = remember ? this.room : "";
    if (!this.room) return;
    this.room = "";
    this.gain = 1;
    this.mic = this.interrupted = false;
    this.unsubscribe();
    wx.offAudioInterruptionBegin?.(this.interrupt);
    wx.offAudioInterruptionEnd?.(this.resume);
    wx.offNetworkStatusChange?.(this.network);
  }
}

module.exports = { RoomMusic };
