const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const assets = require("../utils/online-assets");
const seed = require("../config/asset-seed");
const { createAudio } = require("../packages/panda/audio");

const key = name => "panda/" + name + ".mp3";
const flush = () => new Promise(resolve => setImmediate(resolve));

test("熊猫咚咚的配乐、手脚、换竹、摩擦和撞击声与首启清单一致", () => {
  const names = [
    "grove", "on", "push", "sail", "wrap", "catch", "grip", "set", "palm", "sole", "scuff",
    "drag", "rub", "ridge", "brake", "hit", "gold", "hurt", "pickup", "end",
  ];
  const keys = names.map(key);
  assert.deepEqual(Object.keys(seed).filter(k => /^panda\/.+\.mp3$/.test(k)).sort(), keys.sort());
  assert.equal(new Set(keys.map(k => seed[k])).size, keys.length);
  for (const k of keys) {
    const data = readFileSync(source(k));
    const digest = createHash("sha1").update(data).digest("hex");
    assert.equal(seed[k], digest, k);
    assert.equal(assets.assetUrl(k), "https://xwhub.cn/miniprogram/" + k.replace(".", "." + digest + "."));
    const tagged = data.toString("ascii", 0, 3) === "ID3";
    const offset = tagged ? 10 + data.subarray(6, 10).reduce((n, b) => n * 128 + b, 0) : 0;
    assert.equal(data.readUInt16BE(offset) & 0xfff6, 0xfff2, k);
    assert.ok(data.length - offset > (k === key("grove") ? 50000 : 1000), k);
  }
});

function setup(t, fetch = key => key) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const players = [], loads = [], events = new Map();
  t.mock.method(assets, "loadAsset", async name => {
    loads.push(name);
    return fetch(name);
  });
  const api = {
    createInnerAudioContext() {
      return {
        onEnded(fn) { this.end = fn; }, onError(fn) { this.fail = fn; },
        play() { players.push(this); }, stop() { this.stopped = true; }, destroy() { this.destroyed = true; },
      };
    },
  };
  for (const event of ["NetworkStatusChange", "AudioInterruptionBegin", "AudioInterruptionEnd"]) {
    api["on" + event] = fn => events.set(event, fn);
    api["off" + event] = fn => { if (events.get(event) === fn) events.delete(event); };
  }
  const audio = createAudio(api);
  t.after(() => audio.destroy());
  const active = () => players.filter(player => !player.destroyed).map(player => player.src);
  return { api, audio, active, players, loads, events, tick: ms => t.mock.timers.tick(ms) };
}

test("静音时不下载，两个开关独立，连续脚步共用缓存，撞击时配乐自动减弱", async t => {
  const { audio, active, players, loads, tick } = setup(t);
  audio.setOptions({ music: false, effects: false });
  audio.start();
  audio.play("hit");
  assert.deepEqual(loads, []);
  audio.setOptions({ music: true });
  await flush();
  assert.deepEqual(loads, [key("grove")]);
  const bg = players[0], full = bg.volume;
  assert.ok(bg.loop);
  audio.setOptions({ effects: true });
  await flush();
  assert.equal(loads.length, 20);
  await audio.play("palm");
  await audio.play("sole");
  await audio.play("palm");
  await audio.play("gold");
  assert.equal(loads.filter(k => k === key("palm")).length, 1);
  assert.deepEqual(active(), ["grove", "palm", "sole", "palm", "gold"].map(key));
  assert.ok(bg.volume < full);
  tick(320);
  assert.equal(bg.volume, full);
  audio.setOptions({ effects: false });
  assert.deepEqual(active(), [key("grove")]);
  audio.setOptions({ music: false });
  assert.deepEqual(active(), []);
});

test("单独关闭配乐后重进，恢复已保存的开关不会触发配乐下载，音效保持可用", async t => {
  const { api, audio, active, loads, events } = setup(t);
  const saved = { music: false, effects: true };
  audio.start();
  audio.setOptions(saved);
  audio.destroy();
  await flush();
  assert.deepEqual(active(), []);
  loads.length = 0;
  const next = createAudio(api);
  t.after(() => next.destroy());
  next.setOptions(saved);
  next.start();
  await flush();
  next.pause();
  events.get("NetworkStatusChange")({ isConnected: true });
  next.resume();
  await next.play("hit");
  assert.ok(!loads.includes(key("grove")));
  assert.deepEqual(active(), [key("hit")]);
});

test("下滑只建一个循环，速度带动摩擦音量和音高，换竹的声音向着落点移动", async t => {
  const { api, audio, active } = setup(t);
  const sources = [], pans = [], levels = [];
  const context = {
    currentTime: 0,
    decodeAudioData(file, done) { done({ file, duration: .18 }); },
    createBufferSource() {
      return {
        playbackRate: {}, connect() {}, start() { sources.push(this); },
        stop(at) { this.stopped = true; this.at = at; },
      };
    },
    createGain() {
      const gain = {};
      levels.push(gain);
      return { gain, connect() {} };
    },
    createStereoPanner() {
      const pan = {
        setValueAtTime(x) { this.value = x; },
        linearRampToValueAtTime(x) { this.end = x; },
      };
      pans.push(pan);
      return { pan, connect() {} };
    },
    close() { this.closed = true; },
  };
  api.createWebAudioContext = () => context;
  api.getFileSystemManager = () => ({ readFile({ filePath, success }) { success({ data: filePath }); } });
  audio.start();
  await flush();
  await audio.rub(.1, 36, .1);
  const slide = sources[1], rate = slide.playbackRate.value, level = levels[1].value;
  assert.ok(slide.loop);
  audio.rub(1, 36, .8);
  assert.ok(slide.playbackRate.value > rate && levels[1].value > level);
  assert.deepEqual(sources.map(s => s.buffer.file), ["drag", "rub"].map(key));
  audio.endRub();
  assert.ok(slide.stopped && slide.at < .05 && levels[1].value === 0);
  await audio.play("sail", 36, 178);
  assert.ok(pans[2].value < 0 && pans[2].end > 0);
  audio.pause();
  assert.ok(context.closed && sources.every(s => s.stopped));
  assert.deepEqual(active(), []);
});

test("无 Web Audio 时使用原生播放，系统中断叠加暂停不自动出声，继续游戏接着播放配乐", async t => {
  const { audio, active, players, events } = setup(t);
  audio.start();
  await flush();
  players[0].currentTime = 12.15;
  audio.rub(.4, 30, .2);
  audio.rub(.7, 30, .4);
  await flush();
  assert.deepEqual(active(), ["grove", "drag", "rub"].map(key));
  assert.ok(players[2].loop);
  audio.endRub();
  players[1].end();
  assert.deepEqual(active(), [key("grove")]);
  events.get("AudioInterruptionBegin")();
  audio.pause();
  events.get("AudioInterruptionEnd")();
  await flush();
  assert.deepEqual(active(), []);
  audio.resume();
  await flush();
  assert.deepEqual(active(), [key("grove")]);
  assert.equal(players.at(-1).startTime, 12.15);
  audio.stop();
  audio.resume();
  await flush();
  assert.deepEqual(active(), []);
  audio.destroy();
  assert.equal(events.size, 0);
  assert.ok(players.every(p => p.stopped && p.destroyed));
});

test("弱网不排长队，联网重试，晚到的脚步、摩擦和退出后的音乐都不补播", async t => {
  let online = false, resolve;
  const slow = new Promise(done => { resolve = done; });
  const { audio, active, loads, events, tick } = setup(t, k =>
    !online ? "" : ["grove", "rub", "palm"].map(key).includes(k) ? slow : k);
  audio.start();
  await flush();
  assert.equal(loads.length, 3);
  online = true;
  events.get("NetworkStatusChange")({ isConnected: true });
  audio.play("palm");
  audio.rub(.5, 128, .1);
  audio.endRub();
  tick(500);
  audio.setOptions({ music: false });
  resolve("late.mp3");
  await flush();
  assert.deepEqual(active(), []);
  await audio.play("palm");
  assert.deepEqual(active(), ["late.mp3"]);
  audio.setOptions({ music: true });
  audio.destroy();
  await flush();
  assert.deepEqual(active(), []);
});
