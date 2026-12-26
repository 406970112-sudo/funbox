const assets = require("../../utils/online-assets");

// 按晴风湖、枫溪涧、星月湾、樱花溪、极光冰湾、宝藏岛的实录响度分别配平。
const musicGain = [.89, .98, 1, .91, 1.04, .9];
const waterGain = [.87, .58, .32, .25, .19, .22];
const waterRate = [1.05, .95, .88, 1.15, .81, 1];
const rodRate = [1, 1.11, .91, 1.16, .86, 1.06, .95, .82];
const phases = { fly: "cast", wait: "plop", bite: "bite", rush: "rush", land: "land", lost: "miss" };
const duckMs = { bite: 860, rush: 530, new: 920, got: 920 };
const effects = ["cast", "plop", "bite", "reel", "bubble", "splash", "reward"];
const keyOf = name => "fishing/" + name + ".mp3";

// 同一个动作由不同长度的声音叠加。delay、length、offset 都用毫秒表示。
function cues(kind, state, demo) {
  const list = [];
  const rod = rodRate[state.rod], water = waterRate[state.place];
  const add = (name, gain, rate = 1, delay = 0, length = 0, offset = 0, pan = 0) =>
    list.push({ name, gain, rate, delay, length, offset, pan });
  switch (kind) {
    case "cast":
      add("cast", .7, rod * .91);
      add("reel", .14, 1.14, 120, 310);
      if (demo) add("plop", .76, water, 740);
      break;
    case "plop": add("plop", .69, water * (1.12 - state.lane * .1)); break;
    case "tease": add("bubble", .26, 1.2, 10, 180); break;
    case "bite":
      add("plop", .35, .88);
      add("bite", .59, water, 18);
      break;
    case "hook":
      add("cast", .58, 1.21);
      add("splash", .54, 1.17, 35);
      add("bubble", .28, .8, 160);
      break;
    case "reel":
      if (demo) {
        add("reel", .6, rod);
        add("reel", .5, rod * 1.11, 570);
        add("bubble", .32, .88, 260);
      } else {
        add("reel", .41, rod * (1 + Math.min(7, state.chain) * .035), 0, 150, (state.counter % 2) * 60);
      }
      break;
    case "rush":
      add("reel", .55, .76, 0, 350, 30, -state.dir * .44);
      add("bubble", .6, .64, 40, 650, 0, -state.dir * .5);
      break;
    case "pull": add("plop", .4, 1.4); add("reel", .38, 1.49, 0, 180); break;
    case "ice": add("bite", .27, 1.78); add("bubble", .3, 1.64, 50); break;
    case "burst": add("reel", .5, 1.55, 0, 250); add("cast", .68, .68); break;
    case "miss": add("bubble", .52, .59); add("splash", .32, .78, 190); break;
    case "wrong": add("reel", .61, .51, 0, 180); break;
    case "land":
      add("splash", .84, .88);
      if (demo) add("reward", .65, 1, 630);
      break;
    case "new": add("reward", .67); break;
    case "got": add("reward", .52, 1.21); break;
    case "sell": add("reward", .38, 1.43, 0, 570, 270); break;
    case "gear": add("reel", .22, 1.05, 0, 80, 30); break;
  }
  return list;
}

function target(param, value, seconds, now) {
  if (param.setTargetAtTime) param.setTargetAtTime(value, now, seconds);
  else param.value = value;
}

// 只从 online-assets 返回的已校验文件读取。旧版微信无法解码时仍可用原生播放器。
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

class FishingAudio {
  constructor(options) {
    this.state = { place: 0, mix: [54, 38, 72], rod: 0, lane: 1, chain: 0, dir: 1, counter: 0,
      phase: "rest", playing: false, panel: false, listening: false };
    this.onError = options.onError;
    this.tracks = [];
    this.fading = [];
    this.notes = new Set();
    this.samples = new Map();
    this.interrupt = () => { this.interrupted = true; this.stop(); };
    this.resume = () => { this.interrupted = false; this.refresh(); };
    this.network = evt => { if (evt.isConnected) this.refresh(); };
    this.unsubscribe = assets.subscribeAssets(() => this.refresh());
    wx.onAudioInterruptionBegin?.(this.interrupt);
    wx.onAudioInterruptionEnd?.(this.resume);
    wx.onNetworkStatusChange?.(this.network);
  }

  available() { return !this.dead && !this.hidden && !this.interrupted; }

  warn() {
    if (!this.available() || Date.now() < this.nextWarning) return;
    this.nextWarning = Date.now() + 8000;
    this.onError?.("声音暂不可用，可稍后重试");
  }

  open() {
    if (this.opened) return;
    this.opened = true;
    if (!wx.createWebAudioContext) return;
    let ctx;
    try {
      ctx = wx.createWebAudioContext();
      if (!ctx.decodeAudioData || !ctx.createGain || !ctx.createBufferSource) throw new Error();
      if (ctx.state === "suspended") ctx.resume()?.catch(() => {});
      let output = ctx.destination;
      if (ctx.createDynamicsCompressor) {
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -13;
        comp.ratio.value = 4;
        comp.attack.value = .003;
        comp.release.value = .19;
        comp.knee.value = 10;
        comp.connect(output);
        output = comp;
      }
      if (ctx.createBiquadFilter) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 18600;
        filter.Q.value = -2;
        filter.connect(output);
        this.filter = filter;
      }
      this.output = output;
      this.context = ctx;
    } catch {
      try { ctx?.close()?.catch(() => {}); } catch { /* 使用原生播放器。 */ }
    }
  }

  async read(name) {
    const context = this.context;
    const path = await assets.loadAsset(keyOf(name));
    if (!path) return null;
    if (context && context === this.context) {
      try { return { path, buffer: await decode(context, path) }; }
      catch { /* 解码不可用时交给原生播放器。 */ }
    }
    return { path };
  }

  // 只为本页保留七个短音效，场景音乐随钓场释放。
  sample(name) {
    const url = assets.assetUrl(keyOf(name));
    const prior = this.samples.get(name);
    if (prior && prior.url === url) return prior.task;
    const task = this.read(name).catch(() => null).then(clip => {
      if (!clip && this.samples.get(name)?.task === task) this.samples.delete(name);
      return clip;
    });
    this.samples.set(name, { url, task });
    return task;
  }

  async warm() {
    if (this.warming) return;
    const batch = this.warming = {};
    for (const name of effects) {
      if (batch !== this.warming || !this.state.playing || !this.state.mix[2]) break;
      if (!await this.sample(name)) break;
    }
    if (this.warming === batch) this.warming = null;
  }

  play(job, clip, volume, done) {
    const ctx = this.context;
    if (ctx && clip.buffer) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = clip.buffer;
      source.loop = !!job.loop;
      source.playbackRate.value = job.rate || 1;
      source.connect(gain);
      let destination = (job.loop && this.filter) || this.output;
      if (job.pan && (ctx.createStereoPanner || ctx.createPanner)) {
        try {
          const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createPanner();
          if (pan.pan) pan.pan.value = job.pan;
          else {
            pan.panningModel = "equalpower";
            pan.setPosition(job.pan, 0, -Math.sqrt(1 - job.pan * job.pan));
          }
          pan.connect(destination);
          destination = pan;
        } catch { /* 无左右声像支持时保留冲刺声。 */ }
      }
      gain.connect(destination);
      gain.gain.value = job.loop ? 0 : volume;
      job.volume = v => target(gain.gain, v, .045, ctx.currentTime);
      if (job.loop) job.fade = () => target(gain.gain, 0, .075, ctx.currentTime);
      job.stop = () => { source.stop(); source.disconnect?.(); gain.disconnect?.(); };
      source.onended = done;
      source.start(0, (job.offset || 0) / 1000);
      if (job.loop) job.volume(volume);
      if (job.length) {
        const end = ctx.currentTime + job.length / 1000;
        gain.gain.setTargetAtTime?.(0, end - .025, .007);
        source.stop(end);
      }
    } else {
      const player = wx.createInnerAudioContext({ useWebAudioImplement: !job.loop });
      job.volume = v => { player.volume = v; };
      job.stop = () => { try { player.stop(); } finally { player.destroy(); } };
      let started = false;
      const start = () => {
        if (started || !job.stop) return;
        started = true;
        clearTimeout(job.timer);
        try {
          player.play();
          if (job.stop && job.length) job.timer = setTimeout(() => done(), job.length);
        } catch { done(true); }
      };
      player.onError(() => done(true));
      if (!job.loop) player.onEnded(done);
      player.loop = !!job.loop;
      player.volume = volume;
      if (job.offset) player.startTime = job.offset / 1000;
      try { if (job.rate) player.playbackRate = job.rate; } catch { /* 旧客户端维持原速。 */ }
      if (!job.loop && player.onCanplay) {
        job.timer = setTimeout(() => done(true), job.demo ? 2500 : 280);
        player.onCanplay(start);
      }
      player.src = clip.path;
      if (job.loop || !player.onCanplay) start();
    }
  }

  release(job) {
    if (!job) return;
    clearTimeout(job.timer);
    this.notes.delete(job);
    const stop = job.stop;
    job.stop = null;
    job.volume = null;
    try { stop?.(); } catch { /* 播放器已被系统释放。 */ }
  }

  levels() {
    const { mix, place, phase, panel, listening } = this.state;
    const focus = !panel && !listening;
    const deep = focus && (phase === "reel" || phase === "rush");
    const duck = this.ducking || (focus && phase === "bite");
    const music = duck ? .31 : deep ? .49 : panel && !listening ? .65 : 1;
    const water = deep ? .24 : duck ? .46 : 1;
    return [
      Math.min(1, mix[0] / 100 * .91 * musicGain[place] * music),
      Math.min(1, mix[1] / 100 * 1.28 * waterGain[place] * water),
      mix[2] / 100 * 1.18,
      deep ? 870 : 18600,
    ];
  }

  balance() {
    const levels = this.levels();
    try {
      if (this.filter) target(this.filter.frequency, levels[3], .14, this.context.currentTime);
      this.tracks.forEach((job, i) => job?.volume?.(levels[i]));
      for (const job of this.notes) job.volume?.(Math.min(1, job.gain * levels[2]));
    } catch { this.warn(); }
  }

  async track(i) {
    const { place, mix } = this.state;
    const name = (i ? "env" : "bg") + place;
    const url = assets.assetUrl(keyOf(name));
    const prior = this.tracks[i];
    if (mix[i] && prior && prior.name === name && prior.url === url) return;
    this.tracks[i] = null;
    this.release(this.fading[i]);
    this.fading[i] = null;
    if (mix[i] && prior?.fade) {
      // 快速切场时每个声部最多保留一条淡出的旧轨。
      this.fading[i] = prior;
      try { prior.fade(); } catch { this.release(prior); }
      prior.timer = setTimeout(() => {
        this.fading[i] = null;
        this.release(prior);
      }, 300);
    } else this.release(prior);
    if (!mix[i]) return;
    const job = this.tracks[i] = { name, url, loop: true };
    const fail = () => {
      if (this.tracks[i] !== job) return;
      this.tracks[i] = null;
      this.release(job);
      this.warn();
    };
    try {
      const clip = await this.read(name);
      if (this.tracks[i] !== job) return;
      if (!clip || assets.assetUrl(keyOf(name)) !== url) return fail();
      this.play(job, clip, this.levels()[i], fail);
    } catch { fail(); }
  }

  refresh() {
    if (!this.available() || !this.state.playing || !this.state.mix.some(Boolean)) return;
    this.open();
    this.track(0);
    this.track(1);
    this.warm();
    this.balance();
  }

  sync(next) {
    if (this.dead) return;
    const prior = this.state;
    const s = this.state = { ...prior, ...next };
    if (next.mix) s.mix = next.mix.slice();
    if (s.place !== prior.place || s.listening !== prior.listening || !s.mix[2] || (!s.playing && prior.playing)) {
      this.stopPreview();
    }
    if (!s.playing || !s.mix.some(Boolean)) {
      if (prior.playing || !s.mix[2]) this.stop();
      return;
    }
    if (!prior.playing || prior.place !== s.place || s.mix.some((v, i) => v !== prior.mix[i])) this.refresh();
    else if (s.phase !== prior.phase || s.panel !== prior.panel || s.listening !== prior.listening) this.balance();
    if (!s.listening && prior.phase !== s.phase && phases[s.phase]) this.fx(phases[s.phase]);
  }

  async fx(kind, demo = false) {
    const { playing, mix, listening } = this.state;
    if (!this.available() || !mix[2] || (!demo && (!playing || listening))) return;
    if (demo) this.stopPreview();
    const now = Date.now();
    if (kind === "reel" && !demo) {
      if (now < this.nextReel) return;
      this.nextReel = now + 86;
    }
    this.open();
    const jobs = cues(kind, this.state, demo);
    // 限制弱网积压的任务和原生音频实例，优先保留最近的操作。
    while (this.notes.size + jobs.length > 8) this.release(this.notes.values().next().value);
    jobs.forEach(job => { job.demo = demo; this.notes.add(job); });
    const clips = await Promise.all(jobs.map(job => this.sample(job.name)));
    // 手动试听等待整组加载。游戏中迟到的提示音必须丢弃，避免误提竿。
    if (!this.notes.has(jobs[0])) return jobs.forEach(job => this.release(job));
    if (!demo && Date.now() - now > 280) return jobs.forEach(job => this.release(job));
    if (duckMs[kind]) {
      clearTimeout(this.wake);
      this.ducking = true;
      this.balance();
      this.wake = setTimeout(() => { this.ducking = false; this.balance(); }, duckMs[kind]);
    }
    jobs.forEach((job, i) => {
      const done = failed => {
        if (!this.notes.has(job)) return;
        this.release(job);
        if (demo && failed === true) this.warn();
      };
      if (!clips[i]) return done(true);
      const run = () => {
        if (!this.notes.has(job)) return;
        try { this.play(job, clips[i], Math.min(1, job.gain * this.levels()[2]), done); }
        catch { done(true); }
      };
      if (job.delay) job.timer = setTimeout(run, job.delay);
      else run();
    });
  }

  preview(kind) { return this.fx(kind, true); }

  stopPreview() {
    for (const job of this.notes) this.release(job);
    clearTimeout(this.wake);
    this.ducking = false;
    this.nextReel = 0;
    this.balance();
  }

  stopTracks() {
    const old = this.tracks.concat(this.fading);
    this.tracks = [];
    this.fading = [];
    old.forEach(job => this.release(job));
  }

  stop() {
    this.stopPreview();
    this.stopTracks();
    this.samples.clear();
    this.warming = null;
    try { this.context?.close()?.catch(() => {}); } catch { /* 已释放。 */ }
    this.context = this.output = this.filter = null;
    this.opened = false;
  }

  hide() { this.hidden = true; this.stop(); }
  show() { this.hidden = false; this.refresh(); }

  destroy() {
    this.dead = true;
    this.stop();
    this.unsubscribe();
    wx.offAudioInterruptionBegin?.(this.interrupt);
    wx.offAudioInterruptionEnd?.(this.resume);
    wx.offNetworkStatusChange?.(this.network);
  }
}

module.exports = { createFishingAudio: (options = {}) => new FishingAudio(options) };
