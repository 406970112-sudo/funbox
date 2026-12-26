const assets = require("../../utils/online-assets");
const { sceneAt } = require("./engine");

const keyOf = id => "paws/" + id + ".mp3";
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const musicLevels = { menu: .67, play: .62, chest: .22, preview: .76 };
const cueLevels = { change: .29, meow: .58, ui: .4, dress: .54, launch: .69, lose: .69, win: .69, coin: .56 };
const duckMs = {
  magnet: 340, shield: 440, star: 400, clock: 430, wing: 420, saved: 560, heal: 370, combo: 420,
  blocked: 330, hurt: 310, chest: 860, meow: 420, launch: 400,
};

// 只有短音效解码到内存，长曲目用原生播放器循环，避免十首曲目同时占用解码内存。
function decode(context, path) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath: path, fail: reject,
      success({ data }) {
        try { context.decodeAudioData(data, resolve, reject)?.then?.(resolve, reject); }
        catch (err) { reject(err); }
      },
    });
  });
}

class PawsAudio {
  constructor({ onError }) {
    this.onError = onError;
    this.state = { mode: "silent", scene: 0, pure: false, mix: { on: true, music: 62, amb: 55, fx: 80 } };
    this.tracks = {};
    this.fading = {};
    this.samples = new Map();
    this.notes = new Set();
    this.interrupt = () => { this.interrupted = true; this.stop(); };
    this.resume = () => { this.interrupted = false; this.refresh(); };
    this.network = e => { if (e.isConnected) this.refresh(); };
    this.unsubscribe = assets.subscribeAssets(() => this.refresh());
    wx.onAudioInterruptionBegin?.(this.interrupt);
    wx.onAudioInterruptionEnd?.(this.resume);
    wx.onNetworkStatusChange?.(this.network);
  }

  available() { return !this.dead && !this.hidden && !this.interrupted && this.state.mix.on; }

  warn() {
    if (!this.available() || Date.now() < this.nextWarning) return;
    this.nextWarning = Date.now() + 8000;
    this.onError?.("声音暂不可用，可稍后重试");
  }

  volume(bus) {
    const { mode, mix, pure } = this.state;
    if (bus === "music") return mix.music / 100 * (musicLevels[mode] || 0) * (this.ducking ? .52 : 1);
    if (bus === "amb") return mix.amb / 100 * (mode === "play" ? .244 : mode === "preview" && !pure ? .31 : 0);
    return mix.fx / 100;
  }

  release(job) {
    if (!job || job.done) return;
    job.done = true;
    clearTimeout(job.timer);
    this.notes.delete(job);
    try { job.stop?.(); } catch { /* 系统可能已释放播放器。 */ }
  }

  ramp(job, volume, ms) {
    if (!job?.player || job.done || job.target === volume) return;
    clearTimeout(job.timer);
    const from = job.player.volume, start = Date.now();
    job.target = volume;
    const step = () => {
      if (job.done) return;
      const k = ms ? clamp((Date.now() - start) / ms, 0, 1) : 1;
      job.player.volume = from + (volume - from) * k;
      if (k < 1) job.timer = setTimeout(step, Math.min(25, ms - (Date.now() - start)));
      else if (!volume) this.release(job);
    };
    step();
  }

  async track(bus, id) {
    const prior = this.tracks[bus], level = this.volume(bus);
    if (!level) {
      this.release(this.fading[bus]);
      this.release(prior);
      this.tracks[bus] = this.fading[bus] = null;
      return;
    }
    const key = keyOf(id), url = assets.assetUrl(key);
    if (prior?.id === id && prior.url === url) {
      this.ramp(prior, level, 60);
      return;
    }
    this.release(this.fading[bus]);
    this.fading[bus] = prior;
    if (prior?.player) this.ramp(prior, 0, 360);
    else this.release(prior);
    const job = this.tracks[bus] = { id, url };
    const fail = () => {
      if (job.done || this.tracks[bus] !== job) return;
      this.tracks[bus] = null;
      this.release(job);
      this.warn();
    };
    try {
      const path = await assets.loadAsset(key);
      if (job.done || this.tracks[bus] !== job) return;
      if (!path || url !== assets.assetUrl(key)) return fail();
      const player = job.player = wx.createInnerAudioContext();
      job.stop = () => { try { player.stop(); } finally { player.destroy(); } };
      player.onError(fail);
      player.loop = true;
      const resume = this.position;
      if (bus === "music" && this.state.mode !== "preview" && resume?.url === url && resume.id === id) {
        player.startTime = resume.time;
        this.position = null;
      }
      const fade = !!prior?.player && !prior.done;
      player.volume = fade ? 0 : this.volume(bus);
      player.src = path;
      if (!job.done) player.play();
      this.ramp(job, this.volume(bus), fade ? 360 : 0);
    } catch { fail(); }
  }

  progress() {
    const player = this.tracks.music?.player;
    return player ? { time: player.currentTime || 0, duration: player.duration || 0, playing: !player.paused } : null;
  }

  duck(id) {
    if (!duckMs[id] || !this.tracks.music) return;
    this.duckUntil = Math.max(this.duckUntil || 0, Date.now() + duckMs[id]);
    clearTimeout(this.wake);
    this.ducking = true;
    this.ramp(this.tracks.music, this.volume("music"), 45);
    this.wake = setTimeout(() => {
      this.ducking = false;
      this.ramp(this.tracks.music, this.volume("music"), 250);
    }, this.duckUntil - Date.now());
  }

  async read(key) {
    const path = await assets.loadAsset(key);
    if (!path || !this.available()) return null;
    if (this.ctx === undefined) {
      try { this.ctx = wx.createWebAudioContext?.() || null; }
      catch { this.ctx = null; }
    }
    if (this.ctx) {
      try { return { path, buffer: await decode(this.ctx, path) }; }
      catch { /* 旧客户端可能不支持 MP3 解码，保留已校验路径。 */ }
    }
    return { path };
  }

  sample(id) {
    const key = keyOf(id), url = assets.assetUrl(key);
    const prior = this.samples.get(id);
    if (prior && prior.url === url) return prior.task;
    const task = this.read(key).catch(() => null).then(clip => {
      if (!clip || url !== assets.assetUrl(key)) {
        if (this.samples.get(id)?.task === task) this.samples.delete(id);
        return null;
      }
      return clip;
    });
    this.samples.set(id, { url, task });
    return task;
  }

  play(job, clip, done) {
    const { gain, rate, pan } = job, ctx = this.ctx;
    if (ctx && clip.buffer) {
      if (ctx.state === "suspended") ctx.resume()?.catch(() => {});
      const src = ctx.createBufferSource(), level = ctx.createGain();
      const stereo = pan && ctx.createStereoPanner?.();
      src.buffer = clip.buffer;
      src.playbackRate.value = rate;
      src.connect(level);
      if (stereo) { stereo.pan.value = pan; level.connect(stereo); stereo.connect(ctx.destination); }
      else level.connect(ctx.destination);
      job.volume = v => { level.gain.value = v * gain; };
      job.volume(this.volume("fx"));
      job.stop = () => { src.stop(); src.disconnect?.(); level.disconnect?.(); stereo?.disconnect?.(); };
      src.onended = done;
      src.start(0);
      this.duck(job.id);
      return;
    }
    const player = wx.createInnerAudioContext({ useWebAudioImplement: true });
    job.volume = v => { player.volume = v * gain; };
    job.stop = () => { try { player.stop(); } finally { player.destroy(); } };
    const start = () => {
      if (job.done || job.started) return;
      job.started = true;
      clearTimeout(job.timer);
      try { player.play(); this.duck(job.id); } catch { done(true); }
    };
    player.onEnded(done);
    player.onError(() => done(true));
    job.volume(this.volume("fx"));
    try { player.playbackRate = rate; } catch { /* 旧客户端使用原速。 */ }
    if (player.onCanplay) {
      job.timer = setTimeout(() => done(true), job.demo ? 2500 : 280);
      player.onCanplay(start);
    }
    player.src = clip.path;
    if (!player.onCanplay) start();
  }

  async cue(id, { demo = false, gain = demo ? .8 : cueLevels[id] || .64, rate = 1, pan = 0, delay = 0 } = {}) {
    if (!this.available() || !this.state.mix.fx || (this.state.mode === "preview" && this.state.pure)) return;
    if (demo) this.clearNotes();
    while (this.notes.size >= 7) this.release(this.notes.values().next().value);
    const job = { id, gain: clamp(gain, 0, 1), rate, pan, demo };
    this.notes.add(job);
    const now = Date.now(), clip = await this.sample(id);
    if (job.done) return;
    const done = fail => {
      if (job.done) return;
      this.release(job);
      if (fail === true && demo) this.warn();
    };
    // 玩家主动试听可以等待下载，实战中迟到的落地和拾取声直接丢弃。
    const remaining = delay - (Date.now() - now);
    if (!clip || (!demo && remaining < -280)) return done(true);
    const run = () => {
      if (job.done) return;
      try { this.play(job, clip, done); } catch { done(true); }
    };
    if (remaining > 0) job.timer = setTimeout(run, remaining);
    else run();
  }

  dispatch(game, events) {
    if (!this.available() || !game || game.done || !events?.length || !this.state.mix.fx) return;
    if (this.round !== game) {
      this.round = game;
      this.lastCoin = this.lastDrop = this.lastPaw = -1;
    }
    const { t } = game, pan = clamp((game.x - 120) / 230, -.5, .5);
    const find = type => events.find(e => e.type === type);
    if (find("chest")) { this.clearNotes(); return this.cue("chest", { gain: .83 }); }
    const protect = find("blocked") || find("hurt") || find("saved");
    if (protect) {
      for (const job of this.notes) if (job.id === "coin") this.release(job);
      return this.cue(protect.type, { gain: .71, pan });
    }
    const prize = find("combo") || find("heal") || find("perfect"), loot = find("loot"), step = find("step");
    if (step && t - this.lastPaw > .091) {
      this.lastPaw = t;
      const { kind, speed } = step.value;
      if (["grass", "crumble", "spring", "belt"].includes(kind)) {
        const id = kind === "grass" ? "paw" + sceneAt(game) : kind === "crumble" ? "wood" : kind;
        const gain = (prize || loot ? .53 : .75) * clamp(speed / 195, .54, 1.03);
        this.cue(id, { gain, pan, rate: .967 + Math.random() * .066 });
      }
    }
    if (loot && !game.waiting) this.cue(loot.value, { gain: .57, pan, delay: step ? 26 : 0 });
    if (prize) this.cue(prize.type, { gain: prize.type === "combo" ? .65 : .54, pan: pan * .55, delay: loot ? 158 : 39 });
    if (find("money") && t - this.lastCoin > .076 && !prize) {
      const gain = (t - this.lastCoin < .21 ? .30 : .45) * (loot ? .57 : 1);
      this.lastCoin = t;
      this.cue("coin", { gain, rate: .95 + ((game.picked - 1) % 6) * .047, pan: pan * .7, delay: loot ? 94 : 0 });
    }
    if (find("drop") && t - this.lastDrop > .34) {
      this.lastDrop = t;
      this.cue("drop", { gain: .165, pan, rate: .97 + Math.random() * .06 });
    }
    if (find("break")) this.cue("crumble", { gain: .29, pan });
  }

  clearNotes() {
    for (const job of this.notes) this.release(job);
    clearTimeout(this.wake);
    clearTimeout(this.steps);
    this.steps = null;
    this.duckUntil = 0;
    this.ducking = false;
    this.ramp(this.tracks.music, this.volume("music"), 100);
  }

  previewSteps() {
    const id = "paw" + this.state.scene;
    this.cue(id, { gain: .63, pan: -.14, delay: 830 });
    this.cue(id, { gain: .58, pan: .18, rate: .965, delay: 2360 });
    this.steps = setTimeout(() => this.previewSteps(), 8600);
  }

  refresh() {
    if (!this.available()) return;
    const { scene, mode, mix, pure } = this.state;
    this.track("music", "bg" + scene);
    this.track("amb", "air" + scene);
    if (mode === "preview" && !pure && mix.fx && !this.steps) this.previewSteps();
    if (mode === "play" && mix.fx) {
      for (const id of ["paw" + scene, "coin", "drop"]) this.sample(id);
    }
    for (const job of this.notes) job.volume?.(this.volume("fx"));
  }

  remember() {
    const prior = this.tracks.music;
    if (this.state.mode !== "preview" && prior?.player?.currentTime) {
      this.position = { id: prior.id, url: prior.url, time: prior.player.currentTime };
    }
  }

  sync(next) {
    if (this.dead) return;
    const prev = this.state;
    const mix = { ...prev.mix, ...next.mix };
    const state = { ...prev, ...next, mix };
    const changed = prev.mode !== state.mode || prev.scene !== state.scene || prev.pure !== state.pure;
    if (!changed && Object.keys(mix).every(k => mix[k] === prev.mix[k])) return;
    if (prev.mode === "play" && (!musicLevels[state.mode] || !mix.music || !mix.on)) this.remember();
    this.state = state;
    if (!mix.on) return this.stop();
    if ((!mix.fx || changed) && !(state.mode === "chest" && prev.mode === "play" && mix.fx)) this.clearNotes();
    this.refresh();
  }

  stop() {
    this.remember();
    this.clearNotes();
    for (const bus of ["music", "amb"]) {
      this.release(this.tracks[bus]);
      this.release(this.fading[bus]);
    }
    this.tracks = {};
    this.fading = {};
    this.samples.clear();
    try { this.ctx?.close()?.catch(() => {}); } catch { /* 已释放。 */ }
    this.ctx = undefined;
  }

  hide() { this.hidden = true; this.stop(); }
  show() { this.hidden = false; this.refresh(); }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.stop();
    this.round = null;
    this.unsubscribe();
    wx.offAudioInterruptionBegin?.(this.interrupt);
    wx.offAudioInterruptionEnd?.(this.resume);
    wx.offNetworkStatusChange?.(this.network);
  }
}

module.exports = { createPawsAudio: (options = {}) => new PawsAudio(options) };
