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
let recorder, owner;
function finish(result) {
  const current = owner;
  if (!current) return;
  owner = null;
  clearTimeout(current.timeout);
  if (result?.tempFilePath) {
    try { wx.getFileSystemManager().unlink({ filePath: result.tempFilePath, fail() {} }); } catch { /* temporary file */ }
  }
  if (!current.stopping) current.end();
}
function stop() {
  if (!owner) return;
  owner.stopping = true;
  clearTimeout(owner.timeout);
  try { recorder.stop(); } catch { finish(); }
}
function interrupt() {
  const current = owner;
  if (!current || current.stopping) return;
  stop();
  current.end();
}
function setup() {
  const manager = wx.getRecorderManager();
  manager.onStart(() => {
    if (!owner || owner.stopping) return stop();
    owner.started = true;
    owner.start();
  });
  manager.onFrameRecorded(({ frameBuffer }) => {
    if (!owner?.started || owner.stopping || !frameBuffer?.byteLength || frameBuffer.byteLength % 2) return;
    clearTimeout(owner.timeout);
    const samples = new Int16Array(frameBuffer);
    for (let i = 0; i < samples.length && owner && !owner.stopping; i += 1024) {
      owner.frame(encode(samples.subarray(i, i + 1024)));
    }
  });
  manager.onStop(finish);
  manager.onError(() => finish());
  manager.onInterruptionBegin?.(interrupt);
  manager.onPause?.(interrupt);
  recorder = manager;
}

function startCapture(callbacks) {
  if (owner) throw Error("recorder busy");
  if (!recorder) setup();
  let platform;
  try { platform = wx.getDeviceInfo?.().platform; } catch { /* use automatic routing */ }
  owner = callbacks;
  callbacks.timeout = setTimeout(interrupt, 4500);
  try {
    recorder.start({
      duration: 600000, format: "PCM", sampleRate: rate, numberOfChannels: 1, frameSize: 2,
      audioSource: platform === "android" ? "voice_communication" : "auto", audioMode: "voiceChat",
    });
  } catch {
    finish();
  }
}
function stopCapture(callbacks) {
  if (owner === callbacks && owner && !owner.stopping) stop();
}

module.exports = { VoicePlayer, startCapture, stopCapture };
