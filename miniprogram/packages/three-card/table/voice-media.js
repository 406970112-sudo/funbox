// 16 kHz, mono. One byte per sample on the wire (G.711 μ-law).
const rate = 16000;
const decode = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i;
  const magnitude = (((u & 15) * 8 + 132) << ((u >> 4) & 7)) - 132;
  decode[i] = (u & 128 ? -magnitude : magnitude) / 32768;
}

function measure(samples, scale) {
  let power = 0, peak = 0, crossings = 0;
  for (let i = 0; i < samples.length; i++) {
    const n = samples[i];
    power += n * n;
    peak = Math.max(peak, Math.abs(n));
    if (i && (samples[i - 1] < 0) !== (n < 0)) crossings++;
  }
  const rms = Math.sqrt(power / samples.length);
  // Don't boost low-level broadband hiss at BOTH ends. Short unvoiced
  // consonants still travel with the leading frame and release window.
  const hiss = rms * scale < 220 && samples.length >= 160 && crossings > samples.length * 0.35;
  return { rms, peak, hiss };
}

function encode(pcm, capture) {
  // Measure before applying gain. A sustained quiet voice must not train the
  // noise estimate upwards until the entire conversation disappears.
  const { rms, peak, hiss } = measure(pcm, 1);
  const floor = capture.floor ?? 12;
  const audible = !hiss && rms > Math.max(12, floor * 2);
  if (!audible) capture.floor = Math.min(20, floor + (rms - floor) * (rms < floor ? 0.2 : 0.03));
  // Lift soft speech before μ-law quantization. A loud onset immediately
  // limits gain for the whole frame, with a slow return between syllables.
  const target = audible ? Math.min(4, Math.max(1, 1800 / rms)) : 1;
  const prior = capture.gain ?? target;
  const gain = capture.gain = Math.min(target, prior + 0.35, Math.max(1, 31000 / (peak || 1)));
  const bytes = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const n = Math.round(pcm[i] * gain);
    const value = Math.min(32635, Math.abs(n)) + 132;
    const exp = 24 - Math.clz32(value);
    bytes[i] = (n < 0 ? 127 : 255) ^ ((exp << 4) | ((value >> (exp + 3)) & 15));
  }
  return { bytes, audible, rms };
}

// Normalize each speaker independently. Never use quiet trailing packets to
// turn up the noise floor. Ramp changes over 8 ms, with immediate peak control.
function levelVoice(data, track, volume, ceiling) {
  const { rms, peak, hiss } = measure(data, 32768);
  if (hiss || rms < 0.002) {
    track.normal = track.gain = undefined;
    return { peak, talking: false };
  }
  const speech = Math.min(1, (rms - 0.002) / 0.004);
  const desired = Math.min(1 + 11 * speech, Math.max(1, 0.12 / rms));
  // Reduce gain at once on loud syllables. Let it rise over about 250 ms.
  const previous = track.normal ?? desired;
  track.normal = desired < previous ? desired : desired + (previous - desired) * Math.exp(-data.length / (rate * 0.25));
  const target = volume * track.normal;
  const limit = ceiling / peak;
  const from = Math.min(limit, track.gain ?? target);
  const to = Math.min(limit, target);
  const ramp = Math.min(data.length, 128);
  for (let i = 0; i < data.length; i++) {
    data[i] *= i < ramp ? from + (to - from) * ((i + 1) / ramp) : to;
  }
  track.gain = to;
  return { peak: peak * Math.max(from, to), talking: true };
}

class VoicePlayer {
  constructor() {
    this.tracks = new Map();
    this.volume = 1;
    this.rebuildAt = 0;
    this.open();
  }
  open() {
    const ctx = this.ctx = wx.createWebAudioContext();
    this.mixer = null;
    try {
      if (ctx.createGain) {
        const mixer = ctx.createGain();
        mixer.gain.value = 1;
        mixer.connect(ctx.destination);
        this.mixer = mixer;
      }
    } catch { /* Older clients can still use the per-buffer peak limit. */ }
    this.clock = undefined;
    this.retryAt = 0;
    this.resume();
  }
  setVolume(value) {
    if (Number.isFinite(value)) this.volume = Math.min(2, Math.max(0.5, value));
  }
  setMicActive(active) {
    this.mic = active;
    this.resume();
  }
  resume() {
    const ctx = this.ctx;
    if (ctx?.state !== "suspended") return;
    for (const seat of this.tracks.keys()) this.silence(seat);
    this.retryAt = Date.now() + 300;
    try { ctx.resume()?.catch(() => {}); } catch { /* Recheck on the next packet. */ }
  }
  ready() {
    const ctx = this.ctx;
    if (!ctx) return false;
    const at = Date.now();
    if (ctx.state === "suspended" && at >= this.retryAt) this.resume();
    // A recorder transition can also leave a "running" context with a frozen
    // clock. Detect this before the queue limit discards every incoming frame.
    const closed = ctx.state === "closed";
    if (!closed && this.clock !== ctx.currentTime) {
      this.clock = ctx.currentTime;
      this.advancedAt = at;
    }
    if (closed || at - this.advancedAt > 800) {
      if (at < this.rebuildAt) return false;
      this.rebuildAt = at + 3000;
      this.close();
      this.open();
    }
    return this.ctx.state !== "suspended" && this.ctx.state !== "closed";
  }
  // Each seat plays sequentially. Only its largest queued peak can contribute
  // to the simultaneous mix, even when several packets arrive in a burst.
  headroom(now, current, peak = 0) {
    let sum = 0;
    for (const track of this.tracks.values()) {
      let max = current === track ? peak : 0;
      for (const [node, frame] of track.sources) {
        if (frame.end <= now) track.sources.delete(node);
        else max = Math.max(max, frame.peak);
      }
      if (this.mixer) sum += max;
      else if (track !== current) sum += Math.max(0, max - 0.07);
    }
    // Without a shared gain node, already-scheduled sources can't be turned
    // down. Keep at least 0.07 peak available for each of six other speakers.
    if (!this.mixer) return Math.max(0, 0.96 - 6 * 0.07 - sum);
    const value = sum > 0.96 ? 0.96 / sum : 1;
    if (this.mixer.gain.value !== value) this.mixer.gain.value = value;
  }
  play(seat, bytes) {
    if (!this.ready()) return false;
    const ctx = this.ctx;
    let track = this.tracks.get(seat);
    if (!track) {
      track = { next: 0, sources: new Map() };
      this.tracks.set(seat, track);
    }
    // Schedule each seat independently. Drop delayed bursts instead of
    // replaying an old conversation after a network stall.
    const now = ctx.currentTime;
    if (track.next - now > 0.22) return;
    if (track.next <= now) track.next = now + 0.07;
    const buffer = ctx.createBuffer(1, bytes.length, rate);
    const data = buffer.copyToChannel ? new Float32Array(bytes.length) : buffer.getChannelData(0);
    for (let i = 0; i < bytes.length; i++) data[i] = decode[bytes[i]];
    const ceiling = this.mixer ? 0.88 : this.headroom(now, track);
    const { peak, talking } = levelVoice(data, track, this.volume * (this.mic ? 1.6 : 1), ceiling);
    if (this.mixer) this.headroom(now, track, peak);
    if (buffer.copyToChannel) buffer.copyToChannel(data, 0, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.mixer || ctx.destination);
    source.onended = () => track.sources.delete(source);
    track.sources.set(source, { end: track.next + bytes.length / rate, peak });
    source.start(track.next);
    track.next += bytes.length / rate;
    return talking;
  }
  silence(seat) {
    const track = this.tracks.get(seat);
    if (!track) return;
    for (const node of track.sources.keys()) {
      try { node.stop(); } catch { /* already ended */ }
    }
    this.tracks.delete(seat);
  }
  close() {
    for (const seat of this.tracks.keys()) this.silence(seat);
    try { this.ctx?.close()?.catch(() => {}); } catch { /* native context already released */ }
    this.ctx = this.mixer = null;
  }
}

// RecorderManager is an app singleton without portable offFrameRecorded.
// Register once and keep the old owner until its asynchronous stop completes.
let recorder, owner, queued, dictation;
// WechatSI 和房间通话共用系统麦克风。闭麦的 stop 异步结束后才能交给插件。
async function reserveDictation(session) {
  if (dictation || queued || (owner && !owner.stopping)) throw Error("recorder busy");
  dictation = session;
  if (owner) await new Promise(resolve => { owner.afterStop = resolve; });
}
function releaseDictation(session) {
  if (dictation === session) dictation = null;
}
const dictating = () => !!dictation;

function finish(result, error) {
  const current = owner;
  if (!current) return;
  if (result?.tempFilePath) {
    try { wx.getFileSystemManager().unlink({ filePath: result.tempFilePath, fail() {} }); } catch { /* temporary file */ }
  }
  owner = null;
  clearTimeout(current.timeout);
  current.afterStop?.();
  if (!current.stopping) current.end(error);
  if (queued) {
    const next = queued;
    queued = null;
    startCapture(next);
  }
}
function stop() {
  if (!owner) return;
  owner.stopping = true;
  clearTimeout(owner.timeout);
  // A cancelled native start may never produce onStop.
  owner.timeout = setTimeout(finish, 2000);
  try { recorder.stop(); } catch { finish(); }
}
function interrupt(error) {
  const current = owner;
  if (!current || current.stopping) {
    // Native interruption can race the asynchronous stop of the previous
    // owner. Do not turn the microphone back on after a phone call.
    const waiting = queued;
    queued = null;
    waiting?.end(error);
    return;
  }
  stop();
  current.end(error);
}
function timedOut() {
  interrupt(Error(owner?.ready ? "recorder stalled" : "recorder timeout"));
}
function failed(error) {
  const message = error?.errMsg || error?.message || "";
  if (owner && !owner.stopping && !owner.ready && owner.mode !== "basic" &&
      error?.errno !== 112 && !/auth|privacy|permission|denied|权限|隐私/i.test(message) &&
      /audioSource|audioMode|invalid (param|option)|not support|unsupported/i.test(message)) {
    // Retry only a rejected start configuration, never a refusal or interruption.
    const keepSource = owner.mode === "chat" && owner.android && /audioMode/i.test(message) && !/audioSource/i.test(message);
    return begin(owner, keepSource ? "source" : "basic");
  }
  finish(null, error);
}
function setup() {
  const manager = wx.getRecorderManager();
  manager.onStart(() => {
    // 插件也可能触发全局录音事件，不能停止别人的录音。
    if (!owner && (dictation || (typeof getApp === "function" && getApp()?.friendVoiceRecording))) return;
    if (!owner || owner.stopping) {
      try { manager.stop(); } catch { /* cancelled while starting */ }
      return;
    }
    if (owner.started) return;
    owner.started = true;
    clearTimeout(owner.timeout);
    owner.timeout = setTimeout(timedOut, 4500);
  });
  manager.onFrameRecorded(({ frameBuffer }) => {
    const current = owner;
    if (!current?.started || current.stopping || !frameBuffer?.byteLength || frameBuffer.byteLength % 2) return;
    // onStart alone does not guarantee PCM delivery. Silence is a valid frame.
    clearTimeout(current.timeout);
    current.timeout = setTimeout(timedOut, 2000);
    if (!current.ready) {
      current.ready = true;
      current.start();
    }
    const samples = new Int16Array(frameBuffer);
    for (let i = 0; i < samples.length && owner === current && !current.stopping; i += 1024) {
      current.frame(encode(samples.subarray(i, i + 1024), current));
    }
  });
  manager.onStop(finish);
  manager.onError(failed);
  manager.onInterruptionBegin?.(() => interrupt());
  manager.onPause?.(() => interrupt());
  recorder = manager;
}

function begin(current, mode) {
  clearTimeout(current.timeout);
  current.mode = mode;
  current.started = false;
  // The first native start may wait for the phone's permission dialog.
  current.timeout = setTimeout(timedOut, 20000);
  try {
    recorder.start({
      duration: 600000, format: "PCM", sampleRate: rate, numberOfChannels: 1, frameSize: 2,
      encodeBitRate: 48000,
      ...(mode !== "basic" && { audioSource: current.android ? "voice_communication" : "auto" }),
      ...(mode === "chat" && { audioMode: "voiceChat" }),
    });
  } catch (error) {
    failed(error);
  }
}
function startCapture(callbacks) {
  if (dictation) throw Error("recorder busy");
  if (owner?.stopping && !queued) {
    queued = callbacks;
    return;
  }
  if (owner) throw Error("recorder busy");
  if (!recorder) setup();
  owner = callbacks;
  try { callbacks.android = wx.getDeviceInfo?.().platform === "android"; } catch { /* automatic input */ }
  begin(callbacks, "chat");
}
function stopCapture(callbacks) {
  if (queued === callbacks) queued = null;
  if (owner === callbacks && owner && !owner.stopping) stop();
}

module.exports = { VoicePlayer, startCapture, stopCapture, reserveDictation, releaseDictation, dictating };
