const assets = require("../../utils/online-assets");

const effects = [
  "hit", "rub", "palm", "sole", "drag", "ridge", "brake", "gold", "scuff",
  "push", "sail", "catch", "set", "wrap", "grip", "pickup", "hurt", "end", "on",
];
const keyOf = name => "panda/" + name + ".mp3";
const pan = x => Math.max(-.68, Math.min(.68, (x - 108) / 147));
const musicVolume = .22;

function decode(api, context, path) {
  return new Promise((resolve, reject) => {
    api.getFileSystemManager().readFile({
      filePath: path,
      fail: reject,
      success({ data }) {
        try { context.decodeAudioData(data, resolve, reject)?.then?.(resolve, reject); }
        catch (error) { reject(error); }
      },
    });
  });
}

function smooth(param, value, time) {
  if (param.setTargetAtTime) param.setTargetAtTime(value, time, .011);
  else param.value = value;
}

class PandaAudio {
  constructor(api) {
    this.api = api;
    this.options = { music: true, effects: true };
    this.samples = new Map();
    this.voices = new Set();
    this.generation = 0;
    this.warming = 0;
    this.interrupt = () => { this.interrupted = true; this.refresh(); };
    this.restore = () => { this.interrupted = false; this.refresh(); };
    this.network = e => { if (e.isConnected) this.refresh(); };
    this.unsubscribe = assets.subscribeAssets(() => this.refresh());
    api.onAudioInterruptionBegin?.(this.interrupt);
    api.onAudioInterruptionEnd?.(this.restore);
    api.onNetworkStatusChange?.(this.network);
  }

  active() { return this.running && !this.paused && !this.interrupted && !this.dead; }

  release(voice) {
    if (!voice || voice.done) return;
    voice.done = true;
    this.voices.delete(voice);
    try { voice.stop?.(); } catch { /* 系统已释放音频。 */ }
  }

  // 长曲交给原生播放器，暂停和系统中断后从同一位置续播。
  async music() {
    const key = keyOf("grove"), url = assets.assetUrl(key);
    const prior = this.track;
    const enabled = this.active() && this.options.music;
    if (prior) {
      if (enabled && prior.url === url) return;
      if (prior.player?.currentTime) this.position = { url: prior.url, at: prior.player.currentTime };
      this.track = null;
      this.release(prior);
    }
    if (!enabled) return;
    const track = this.track = { url };
    const fail = () => {
      if (track !== this.track) return;
      this.track = null;
      this.release(track);
    };
    try {
      const path = await assets.loadAsset(key);
      if (track.done) return;
      if (!path || url !== assets.assetUrl(key)) return fail();
      const player = track.player = this.api.createInnerAudioContext();
      track.stop = () => { try { player.stop(); } finally { player.destroy(); } };
      player.onError(fail);
      player.loop = true;
      player.volume = musicVolume;
      if (this.position?.url === url) player.startTime = this.position.at;
      player.src = path;
      if (!track.done) player.play();
    } catch { fail(); }
  }

  duck() {
    const player = this.track?.player;
    if (!player) return;
    clearTimeout(this.restoreTimer);
    player.volume = musicVolume * .5;
    this.restoreTimer = setTimeout(() => {
      if (this.track?.player === player) player.volume = musicVolume;
    }, 300);
  }

  async read(key) {
    const context = this.context;
    const path = await assets.loadAsset(key);
    if (!path) return null;
    if (context?.decodeAudioData && context.createGain && context.createBufferSource && context === this.context) {
      try { return { path, buffer: await decode(this.api, context, path) }; }
      catch { /* 较旧的微信版本仍可播放已校验的临时文件。 */ }
    }
    return { path };
  }

  sample(name) {
    const key = keyOf(name), url = assets.assetUrl(key);
    const prior = this.samples.get(name);
    if (prior && prior.url === url && (!prior.retry || Date.now() < prior.retry)) return prior.task;
    const entry = { url };
    entry.task = this.read(key).catch(() => null).then(clip => {
      if (clip && url === assets.assetUrl(key)) return clip;
      entry.retry = Date.now() + 3000;
      return null;
    });
    this.samples.set(name, entry);
    return entry.task;
  }

  // 预取最多占用两个下载槽位。断网时不把全部音效积压进公共资源队列。
  async warm() {
    const generation = ++this.warming;
    for (let i = 0; i < effects.length; i += 2) {
      const clips = await Promise.all(effects.slice(i, i + 2).map(name => this.sample(name)));
      if (generation !== this.warming || !clips.some(Boolean)) break;
    }
  }

  webVoice(voice, buffer, done) {
    const ctx = this.context, src = ctx.createBufferSource(), level = ctx.createGain();
    const stereo = ctx.createStereoPanner?.();
    voice.stop = () => {
      try { src.stop(); } finally {
        src.disconnect?.();
        level.disconnect?.();
        stereo?.disconnect?.();
      }
    };
    if (ctx.state === "suspended") ctx.resume()?.catch(() => {});
    src.buffer = buffer;
    src.loop = !!voice.loop;
    src.playbackRate.value = voice.rate;
    level.gain.value = voice.volume;
    src.connect(level);
    if (stereo) {
      const now = ctx.currentTime;
      stereo.pan.value = pan(voice.x);
      if (voice.to !== voice.x && stereo.pan.setValueAtTime && stereo.pan.linearRampToValueAtTime) {
        stereo.pan.setValueAtTime(pan(voice.x), now);
        stereo.pan.linearRampToValueAtTime(pan(voice.to), now + buffer.duration * .84);
      }
      level.connect(stereo);
      stereo.connect(ctx.destination);
    } else level.connect(ctx.destination);
    voice.update = () => {
      smooth(src.playbackRate, voice.rate, ctx.currentTime);
      smooth(level.gain, voice.volume, ctx.currentTime);
    };
    voice.fade = () => {
      smooth(level.gain, 0, ctx.currentTime);
      src.stop(ctx.currentTime + .04);
    };
    src.onended = done;
    src.start(0);
  }

  nativeVoice(voice, path, done) {
    const player = this.api.createInnerAudioContext({ useWebAudioImplement: true });
    voice.stop = () => { try { player.stop(); } finally { player.destroy(); } };
    player.onError(done);
    player.onEnded(done);
    player.loop = !!voice.loop;
    voice.update = () => {
      if (Date.now() < voice.nextUpdate) return;
      voice.nextUpdate = Date.now() + 32;
      player.volume = voice.volume;
      try { player.playbackRate = voice.rate; } catch { /* 旧版客户端使用原速。 */ }
    };
    voice.update();
    player.src = path;
    if (!voice.done) player.play();
  }

  async sound(voice) {
    const generation = this.generation, now = Date.now();
    const clip = await this.sample(voice.name);
    // 迟到的脚步、落点或已经结束的摩擦声不能补播。
    if (!clip || voice.done || generation !== this.generation || (!voice.loop && Date.now() - now > 150)) return;
    if (voice.contact && voice.contact !== this.slide) return;
    if (this.voices.size >= 6) this.release(Array.from(this.voices).find(item => !item.loop));
    this.voices.add(voice);
    const done = () => this.release(voice);
    try {
      if (clip.buffer) this.webVoice(voice, clip.buffer, done);
      else this.nativeVoice(voice, clip.path, done);
      if (["gold", "hit", "hurt", "end"].includes(voice.name)) this.duck();
    } catch { done(); }
  }

  play(name, x = 108, to = x) {
    if (!this.active() || !this.options.effects || !effects.includes(name) || name === "rub") return;
    const contact = name === "drag" || name === "ridge" ? this.slide : null;
    return this.sound({ name, x, to, contact, rate: .967 + Math.random() * .066, volume: .8 });
  }

  // 每次下滑只启动一个摩擦声源，速度取当前实际位移。碰到虫子就收尾。
  rub(speed, x, progress) {
    if (!this.active() || !this.options.effects) return;
    const wave = Math.sin(39 * progress + .77 * Math.cos(16 * progress));
    const rate = .63 + .84 * speed;
    const volume = (.23 + .4 * Math.sqrt(speed)) * (1 + .16 * wave);
    if (!this.slide) {
      this.slide = { name: "rub", loop: true, rate, volume, x, to: x };
      this.play("drag", x);
      return this.sound(this.slide);
    }
    this.slide.rate = rate;
    this.slide.volume = volume;
    if (!this.slide.done) {
      try { this.slide.update?.(); } catch { this.release(this.slide); }
    }
  }

  endRub() {
    const voice = this.slide;
    this.slide = null;
    if (!voice || voice.done) return;
    if (voice.fade) {
      voice.loop = false;
      try { return voice.fade(); } catch { /* 直接结束。 */ }
    }
    this.release(voice);
  }

  refresh() {
    this.music();
    if (this.active() && this.options.effects) {
      if (this.context === undefined) {
        try { this.context = this.api.createWebAudioContext?.() || null; }
        catch { this.context = null; }
      }
      for (const [key, clip] of this.samples) if (clip.retry) this.samples.delete(key);
      this.warm();
      return;
    }
    this.generation++;
    this.warming++;
    this.slide = null;
    this.samples.clear();
    for (const voice of this.voices) this.release(voice);
    clearTimeout(this.restoreTimer);
    if (this.track?.player) this.track.player.volume = musicVolume;
    try { this.context?.close()?.catch(() => {}); } catch { /* 系统已释放音频。 */ }
    this.context = undefined;
  }

  setOptions(options) { this.options = { ...this.options, ...options }; this.refresh(); }
  start() { this.running = true; this.paused = false; this.refresh(); }
  pause() { this.paused = true; this.refresh(); }
  resume() { this.paused = false; this.refresh(); }
  stop() { this.running = false; this.refresh(); this.position = null; }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.stop();
    this.unsubscribe();
    this.api.offAudioInterruptionBegin?.(this.interrupt);
    this.api.offAudioInterruptionEnd?.(this.restore);
    this.api.offNetworkStatusChange?.(this.network);
  }
}

module.exports = { createAudio: api => new PandaAudio(api) };
