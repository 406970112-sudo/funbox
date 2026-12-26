const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const assets = require("../utils/online-assets");
const seed = require("../config/asset-seed");
const { createFishingAudio } = require("../packages/fishing/audio");

test("六处钓场各有独立配乐和环境声，七个音效与首启清单、真实 MP3 文件一致", () => {
  const names = ["cast", "plop", "bite", "reel", "bubble", "splash", "reward"];
  for (let i = 0; i < 6; i++) names.push("bg" + i, "env" + i);
  const keys = names.map(name => "fishing/" + name + ".mp3");
  assert.deepEqual(Object.keys(seed).filter(key => /^fishing\/.+\.mp3$/.test(key)).sort(), keys.sort());
  assert.equal(new Set(keys.map(key => seed[key])).size, 19);
  for (const key of keys) {
    const file = fs.readFileSync(source(key));
    const digest = createHash("sha1").update(file).digest("hex");
    assert.equal(digest, seed[key]);
    assert.equal(assets.assetUrl(key), "https://xwhub.cn/miniprogram/" + key.replace(".", "." + digest + "."));
    assert.equal(file.toString("ascii", 0, 3), "ID3", key);
    const headerSize = file.subarray(6, 10).reduce((n, b) => n * 128 + b, 0);
    const audio = file.subarray(10 + headerSize);
    assert.equal(audio.readUInt16BE(0) & 0xfff6, 0xfff2, key);
    const info = Math.max(audio.indexOf("Xing"), audio.indexOf("Info"));
    assert.ok(info > 0 && info < 128, key);
    assert.equal(audio.readUInt32BE(info + 12), audio.length, key);
  }
});

const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(t, fetch = key => key) {
  const players = [], loads = [], errors = [], listeners = new Map();
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  t.mock.method(assets, "loadAsset", async key => {
    loads.push(key);
    return fetch(key);
  });
  global.wx = {
    createInnerAudioContext() {
      const player = {
        onError(fn) { this.fail = fn; }, onEnded(fn) { this.end = fn; },
        play() { players.push(this); },
        stop() { this.stopped = true; }, destroy() { this.destroyed = true; },
      };
      return player;
    },
  };
  for (const event of ["AudioInterruptionBegin", "AudioInterruptionEnd", "NetworkStatusChange"]) {
    wx["on" + event] = fn => listeners.set(event, fn);
    wx["off" + event] = fn => { if (listeners.get(event) === fn) listeners.delete(event); };
  }
  const audio = createFishingAudio({ onError: err => errors.push(err) });
  t.after(() => { audio.destroy(); delete global.wx; });
  const active = () => players.filter(p => !p.destroyed).map(p => p.src);
  return { audio, players, loads, active, errors, listeners, tick: ms => t.mock.timers.tick(ms) };
}

test("只下载所选钓场，调音不重播，切场、暂停和销毁时不遗留声音", async t => {
  const { audio, loads, active, players, listeners } = setup(t);
  audio.sync({ place: 2, mix: [54, 38, 0] });
  assert.equal(loads.length, 0);
  audio.sync({ playing: true });
  await flush();
  assert.deepEqual(loads, ["fishing/bg2.mp3", "fishing/env2.mp3"]);
  assert.ok(players.every(p => p.loop));
  const old = players[0].volume;
  audio.sync({ mix: [27, 0, 0] });
  assert.equal(players[0].volume, old / 2);
  assert.deepEqual(active(), ["fishing/bg2.mp3"]);
  audio.sync({ place: 5, mix: [54, 38, 0] });
  await flush();
  assert.deepEqual(active(), ["fishing/bg5.mp3", "fishing/env5.mp3"]);
  audio.sync({ playing: false });
  assert.deepEqual(active(), []);
  assert.ok(players.every(p => p.destroyed && p.stopped));
  audio.destroy();
  assert.equal(listeners.size, 0);
});

test("抛竿、试饵、双铃、收线、上鱼音效只在对应时机触发，音乐自动避让", async t => {
  const { audio, players, active, tick } = setup(t);
  audio.sync({ playing: true });
  await flush();
  const bg = players[0], full = bg.volume;
  audio.sync({ phase: "fly" });
  await flush();
  assert.equal(active().at(-1), "fishing/cast.mp3");
  tick(120);
  assert.equal(active().at(-1), "fishing/reel.mp3");
  tick(620);
  audio.sync({ phase: "wait" });
  await flush();
  assert.equal(active().at(-1), "fishing/plop.mp3");
  await audio.fx("tease");
  tick(10);
  assert.equal(active().at(-1), "fishing/bubble.mp3");
  assert.ok(!active().includes("fishing/bite.mp3"));
  tick(500);
  audio.sync({ phase: "bite" });
  audio.sync({ phase: "bite" });
  await flush();
  tick(18);
  assert.equal(active().filter(k => k === "fishing/bite.mp3").length, 1);
  assert.ok(bg.volume < full / 2);
  tick(950);
  audio.sync({ phase: "reel" });
  assert.ok(bg.volume < full && bg.volume > full / 3);
  audio.sync({ rod: 7, chain: 3 });
  await audio.fx("reel");
  const count = players.length;
  await audio.fx("reel");
  assert.equal(players.length, count);
  assert.ok(players.at(-1).playbackRate < 1);
  audio.sync({ phase: "land" });
  await flush();
  assert.equal(active().at(-1), "fishing/splash.mp3");
  await audio.fx("new");
  assert.equal(active().at(-1), "fishing/reward.mp3");
  tick(1000);
  assert.equal(bg.volume, full);
});

test("暂停配乐时可单独试听动作，换页和中断及时取消延迟的入水声和奖励音", async t => {
  const { audio, players, active, tick, listeners } = setup(t);
  await audio.preview("cast");
  assert.deepEqual(active(), ["fishing/cast.mp3"]);
  audio.stopPreview();
  tick(900);
  assert.equal(players.length, 1);
  audio.sync({ playing: true, listening: true });
  await flush();
  await audio.preview("land");
  listeners.get("AudioInterruptionBegin")();
  tick(1000);
  assert.deepEqual(active(), []);
  assert.ok(!players.some(p => p.src.endsWith("reward.mp3")));
  audio.hide();
  listeners.get("AudioInterruptionEnd")();
  await flush();
  assert.deepEqual(active(), []);
  audio.show();
  await flush();
  assert.deepEqual(active(), ["fishing/bg0.mp3", "fishing/env0.mp3"]);
  audio.sync({ mix: [0, 0, 0] });
  await audio.preview("bite");
  assert.deepEqual(active(), []);
});

test("场景下载慢不会串场，重新联网可重试，后台不补播过期提示", async t => {
  let online = false, resolve;
  const stalled = new Promise(done => { resolve = done; });
  const { audio, listeners, active, errors, players } = setup(t, key => {
    if (!online) return "";
    if (key.includes("0.") || key.endsWith("bite.mp3")) return stalled;
    return key;
  });
  audio.sync({ playing: true });
  await flush();
  assert.equal(errors.length, 1);
  assert.deepEqual(active(), []);
  online = true;
  listeners.get("NetworkStatusChange")({ isConnected: true });
  audio.sync({ place: 3 });
  await flush();
  assert.deepEqual(active(), ["fishing/bg3.mp3", "fishing/env3.mp3"]);
  audio.sync({ phase: "bite" });
  audio.hide();
  resolve("old.mp3");
  await flush();
  assert.equal(players.length, 2);
  assert.deepEqual(active(), []);
});

test("旧客户端无法解码时使用原生播放器，过期的咬钩提示不会补响", async t => {
  const { audio, players, active, tick } = setup(t);
  const pending = [], native = wx.createInnerAudioContext;
  wx.createWebAudioContext = () => ({
    createGain() {}, createBufferSource() {}, decodeAudioData(data, done, fail) { fail(); },
  });
  wx.getFileSystemManager = () => ({ readFile({ success }) { success({}); } });
  wx.createInnerAudioContext = () => {
    const player = native();
    player.onCanplay = fn => pending.push(fn);
    return player;
  };
  audio.sync({ playing: true, mix: [0, 0, 72], phase: "bite" });
  await flush();
  tick(18);
  assert.equal(pending.length, 2);
  tick(500);
  pending.forEach(fn => fn());
  assert.equal(players.length, 0);
  await audio.preview("land");
  pending.at(-1)();
  pending.at(-1)();
  assert.deepEqual(active(), ["fishing/splash.mp3"]);
});

test("支持 Web Audio 时下水压低高频、冲刺有方向、退出释放音频图", async t => {
  const { audio, tick, players } = setup(t);
  const nodes = [], positions = [];
  const param = () => ({ setTargetAtTime(value) { this.value = value; } });
  const filter = { frequency: param(), Q: param(), connect() {} };
  const context = {
    currentTime: 1,
    decodeAudioData(path, done) { done({ path }); },
    createBiquadFilter() { return filter; },
    createGain() { return { gain: param(), connect() {} }; },
    createStereoPanner() { return { pan: {}, connect() { positions.push(this.pan.value); } }; },
    createBufferSource() {
      const source = {
        playbackRate: {}, connect() {}, start() { nodes.push(this); }, stop() { this.stopped = true; },
      };
      return source;
    },
    close() { this.closed = true; },
  };
  wx.createWebAudioContext = () => context;
  wx.getFileSystemManager = () => ({ readFile({ filePath, success }) { success({ data: filePath }); } });
  audio.sync({ playing: true });
  await flush();
  assert.equal(nodes.filter(n => n.loop).length, 2);
  audio.sync({ place: 3 });
  await flush();
  assert.equal(nodes.filter(n => n.loop && !n.stopped).length, 4);
  tick(300);
  assert.equal(nodes.filter(n => n.loop && !n.stopped).length, 2);
  audio.sync({ phase: "rush", dir: -1 });
  await flush();
  tick(40);
  assert.equal(filter.frequency.value, 870);
  assert.deepEqual(positions, [.44, .5]);
  audio.sync({ phase: "rest" });
  assert.equal(filter.frequency.value, 18600);
  assert.equal(players.length, 0);
  audio.hide();
  assert.ok(context.closed && nodes.every(n => n.stopped));
});
