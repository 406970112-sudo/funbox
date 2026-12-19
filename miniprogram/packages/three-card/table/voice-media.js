// 16 kHz, mono. One byte per sample on the wire (G.711 μ-law).
const rate = 16000;
const decode = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i;
  const magnitude = (((u & 15) * 8 + 132) << ((u >> 4) & 7)) - 132;
  decode[i] = (u & 128 ? -magnitude : magnitude) / 32768;
}

function encode(pcm) {
  const bytes = new Uint8Array(pcm.length);
  let power = 0;
  for (let i = 0; i < pcm.length; i++) {
    const n = pcm[i];
    power += n * n;
    const value = Math.min(32635, Math.abs(n)) + 132;
    const exp = 24 - Math.clz32(value);
    bytes[i] = (n < 0 ? 127 : 255) ^ ((exp << 4) | ((value >> (exp + 3)) & 15));
  }
  return { bytes, audible: power > pcm.length * 220 * 220 };
}

class VoicePlayer {
  constructor() {
    this.ctx = wx.createWebAudioContext();
    this.tracks = new Map();
    this.resume();
  }
  resume() {
    if (this.ctx.state === "suspended") this.ctx.resume()?.catch(() => {});
  }
  play(seat, bytes) {
    const ctx = this.ctx;
    let track = this.tracks.get(seat);
    if (!track) {
      track = { next: 0, sources: new Set() };
      this.tracks.set(seat, track);
    }
    // Schedule each seat independently. Drop delayed bursts instead of
    // replaying an old conversation after a network stall.
    const now = ctx.currentTime;
    if (track.next - now > 0.22) return;
    if (track.next <= now) track.next = now + 0.07;
    const buffer = ctx.createBuffer(1, bytes.length, rate);
    const data = buffer.copyToChannel ? new Float32Array(bytes.length) : buffer.getChannelData(0);
    let power = 0;
    for (let i = 0; i < bytes.length; i++) {
      data[i] = decode[bytes[i]];
      power += data[i] * data[i];
    }
    if (buffer.copyToChannel) buffer.copyToChannel(data, 0, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => track.sources.delete(source);
    track.sources.add(source);
    source.start(track.next);
    track.next += bytes.length / rate;
    return power > bytes.length * 0.00004;
  }
  silence(seat) {
    const track = this.tracks.get(seat);
    if (!track) return;
    for (const node of track.sources) {
      try { node.stop(); } catch { /* already ended */ }
    }
    this.tracks.delete(seat);
  }
  close() {
    for (const seat of this.tracks.keys()) this.silence(seat);
    try { this.ctx.close()?.catch(() => {}); } catch { /* native context already released */ }
  }
}

// RecorderManager is an app singleton without portable offFrameRecorded.
// Register once and keep the old owner until its asynchronous stop completes.
let recorder, owner, queued;
function finish(result, error) {
  const current = owner;
  if (result?.tempFilePath) {
    try { wx.getFileSystemManager().unlink({ filePath: result.tempFilePath, fail() {} }); } catch { /* temporary file */ }
  }
  if (!current) return;
  owner = null;
  clearTimeout(current.timeout);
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
  if (!current || current.stopping) return;
  stop();
  current.end(error);
}
function timedOut() {
  interrupt(Error("recorder timeout"));
}
function failed(error) {
  const message = error?.errMsg || error?.message || "";
  if (owner && !owner.stopping && !owner.ready && !owner.basic &&
      error?.errno !== 112 && !/auth|privacy|permission|denied|权限|隐私/i.test(message) &&
      /audioSource|audioMode|invalid (param|option)|not support|unsupported/i.test(message)) {
    // Retry only a rejected start configuration, never a refusal or interruption.
    return begin(owner, true);
  }
  finish(null, error);
}
function setup() {
  const manager = wx.getRecorderManager();
  manager.onStart(() => {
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
    if (!current.ready) {
      clearTimeout(current.timeout);
      current.ready = true;
      current.start();
    }
    const samples = new Int16Array(frameBuffer);
    for (let i = 0; i < samples.length && owner === current && !current.stopping; i += 1024) {
      current.frame(encode(samples.subarray(i, i + 1024)));
    }
  });
  manager.onStop(finish);
  manager.onError(failed);
  manager.onInterruptionBegin?.(() => interrupt());
  manager.onPause?.(() => interrupt());
  recorder = manager;
}

function begin(current, basic) {
  clearTimeout(current.timeout);
  current.basic = basic;
  current.started = false;
  // The first native start may wait for the phone's permission dialog.
  current.timeout = setTimeout(timedOut, 20000);
  let platform;
  try { platform = wx.getDeviceInfo?.().platform; } catch { /* use automatic routing */ }
  try {
    recorder.start({
      duration: 600000, format: "PCM", sampleRate: rate, numberOfChannels: 1, frameSize: 2,
      encodeBitRate: 48000,
      ...(!basic && { audioSource: platform === "android" ? "voice_communication" : "auto", audioMode: "voiceChat" }),
    });
  } catch (error) {
    failed(error);
  }
}
function startCapture(callbacks) {
  if (owner?.stopping && !queued) {
    queued = callbacks;
    return;
  }
  if (owner) throw Error("recorder busy");
  if (!recorder) setup();
  owner = callbacks;
  begin(callbacks, false);
}
function stopCapture(callbacks) {
  if (queued === callbacks) queued = null;
  if (owner === callbacks && owner && !owner.stopping) stop();
}

module.exports = { VoicePlayer, startCapture, stopCapture };
