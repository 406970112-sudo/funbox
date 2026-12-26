const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const assets = require("../utils/online-assets");
const seed = require("../config/asset-seed");
const { createPawsAudio } = require("../packages/paws/audio");
const { scenes, samples } = require("../packages/paws/catalog");

const keyOf = id => "paws/" + id + ".mp3";
const flush = () => new Promise(resolve => setImmediate(resolve));

test("喵喵下楼十景配乐、环境音、落地声和 25 种互动音效与首启清单一致", () => {
  const names = ["meow", "ui", "dress", "launch", "drop", "coin", "perfect", "combo", "spring", "belt",
    "wood", "crumble", "hurt", "heal", "shield", "blocked", "magnet", "star", "clock", "wing", "saved",
    "chest", "change", "lose", "win"];
  for (let i = 0; i < 10; i++) names.push("bg" + i, "air" + i, "paw" + i);
  const keys = names.map(keyOf);
  assert.equal(scenes.length, 10);
  assert.equal(new Set(scenes.map(scene => scene.track)).size, 10);
  assert.ok(samples.every(sample => names.includes(sample.id)));
  assert.deepEqual(Object.keys(seed).filter(k => /^paws\/.+\.mp3$/.test(k)).sort(), keys.sort());
  assert.equal(new Set(keys.map(k => seed[k])).size, 55);
  for (const id of names) {
    const key = keyOf(id);
    const data = fs.readFileSync(source(key));
    const digest = createHash("sha1").update(data).digest("hex");
    assert.equal(seed[key], digest, key);
    assert.equal(assets.assetUrl(key), "https://xwhub.cn/miniprogram/paws/" + id + "." + digest + ".mp3");
    // 源文件是 CBR MPEG-1/2 Layer III，无 ID3 前缀。逐帧核对帧长和时长，防止误传截断文件。
    let offset = 0, duration = 0;
    while (offset < data.length) {
      const header = data.readUInt32BE(offset);
      assert.equal((header >>> 16) & 0xfff6, 0xfff2, key);
      const mpeg1 = (header >>> 19) & 1;
      const rate = (mpeg1 ? [44100, 48000, 32000] : [22050, 24000, 16000])[(header >>> 10) & 3];
      const bitrate = (mpeg1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
        : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[(header >>> 12) & 15];
      assert.ok(rate && bitrate, key);
      offset += Math.floor((mpeg1 ? 144000 : 72000) * bitrate / rate) + ((header >>> 9) & 1);
      duration += (mpeg1 ? 1152 : 576) / rate;
    }
    assert.equal(offset, data.length);
    assert.ok(duration >= (id.startsWith("bg") ? 32 : id.startsWith("air") ? 8.6 : .1), key);
    if (id.startsWith("bg")) assert.ok(Math.abs(scenes[Number(id.slice(2))].duration - duration) < .08, key);
  }
});

function fixture(t, fetch = key => key) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const players = [], loads = [], errors = [], events = new Map();
  t.mock.method(assets, "loadAsset", async key => {
    loads.push(key);
    return fetch(key);
  });
  global.wx = {
    createInnerAudioContext() {
      return {
        onEnded(fn) { this.end = fn; }, onError(fn) { this.fail = fn; },
        play() { players.push(this); }, stop() { this.stopped = true; }, destroy() { this.destroyed = true; },
      };
    },
  };
  for (const name of ["NetworkStatusChange", "AudioInterruptionBegin", "AudioInterruptionEnd"]) {
    wx["on" + name] = fn => events.set(name, fn);
    wx["off" + name] = fn => { if (events.get(name) === fn) events.delete(name); };
  }
  const audio = createPawsAudio({ onError: message => errors.push(message) });
  t.after(() => { audio.destroy(); delete global.wx; });
  const active = () => players.filter(p => !p.destroyed).map(p => p.src);
  return { audio, active, players, loads, errors, events, tick: ms => t.mock.timers.tick(ms) };
}

test("按需取当前场景，滑杆调音不断曲，连续换景只保留一组淡出，暂停后续播", async t => {
  const { audio, loads, active, players, tick, events } = fixture(t);
  assert.equal(loads.length, 0);
  audio.sync({ mode: "menu", scene: 1 });
  await flush();
  assert.deepEqual(loads, [keyOf("bg1")]);
  const full = players[0].volume;
  audio.sync({ mix: { music: 31 } });
  tick(100);
  assert.equal(players[0].volume, full / 2);
  audio.sync({ mode: "play", mix: { fx: 0 } });
  await flush();
  assert.deepEqual(active(), [keyOf("bg1"), keyOf("air1")]);
  audio.sync({ scene: 2 });
  await flush();
  tick(150);
  assert.ok(players[2].volume > 0 && players[2].volume < .62 * .31);
  assert.equal(active().length, 4);
  audio.sync({ scene: 3 });
  await flush();
  assert.equal(active().length, 4);
  tick(400);
  assert.deepEqual(active(), [keyOf("bg3"), keyOf("air3")]);
  Object.assign(players[4], { currentTime: 9.6, duration: 40, paused: false });
  assert.deepEqual(audio.progress(), { time: 9.6, duration: 40, playing: true });
  audio.sync({ mode: "pause" });
  assert.deepEqual(active(), []);
  assert.equal(audio.progress(), null);
  audio.sync({ mode: "play" });
  await flush();
  assert.equal(players[6].startTime, 9.6);
  audio.destroy();
  assert.equal(events.size, 0);
  assert.ok(players.every(p => p.stopped && p.destroyed));
});

test("场景持续试听中可无缝切纯音乐，静音和离开面板取消落地模拟", async t => {
  const { audio, active, players, tick } = fixture(t);
  audio.sync({ mode: "preview", scene: 7 });
  await flush();
  tick(840);
  assert.deepEqual(active(), ["bg7", "air7", "paw7"].map(keyOf));
  audio.sync({ pure: true });
  tick(9000);
  assert.deepEqual(active(), [keyOf("bg7")]);
  assert.equal(players.length, 3);
  audio.sync({ pure: false });
  await flush();
  tick(2400);
  assert.deepEqual(active(), ["bg7", "air7", "paw7", "paw7"].map(keyOf));
  audio.sync({ mix: { on: false } });
  tick(10000);
  assert.deepEqual(active(), []);
  audio.sync({ mode: "silent", mix: { on: true } });
  await audio.cue("meow", { demo: true });
  await audio.cue("shield", { demo: true });
  tick(10000);
  assert.deepEqual(active(), [keyOf("shield")]);
});

test("按起点和楼层挑选落地材质，金币合并、护盾优先、道具压低配乐并恢复", async t => {
  const { audio, active, tick, players } = fixture(t);
  audio.sync({ mode: "play", scene: 0 });
  await flush();
  const game = { origin: 9, level: 11, x: 120, t: 1, picked: 2 };
  audio.dispatch(game, [{ type: "step", value: { kind: "grass", speed: 218 } }, { type: "money" }]);
  game.t += .03;
  audio.dispatch(game, [{ type: "money" }, { type: "money" }]);
  await flush();
  assert.deepEqual(active(), ["bg0", "air0", "paw0", "coin"].map(keyOf));
  const normal = players[0].volume;
  audio.dispatch(game, [{ type: "money" }, { type: "blocked" }, { type: "hurt" }]);
  await flush();
  tick(60);
  assert.deepEqual(active(), ["bg0", "air0", "paw0", "blocked"].map(keyOf));
  assert.ok(players[0].volume < normal * .6);
  tick(420);
  tick(270);
  assert.equal(players[0].volume, normal);
  audio.dispatch(game, [{ type: "chest" }]);
  audio.sync({ mode: "chest" });
  await flush();
  assert.deepEqual(active(), ["bg0", "chest"].map(keyOf));
});

test("弱网晚到不串场，恢复网络仅重试所选配乐，中断与后台不补播", async t => {
  let online = false, finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { audio, active, events, errors, loads } = fixture(t, key =>
    !online ? "" : [keyOf("bg0"), keyOf("win")].includes(key) ? pending : key);
  audio.sync({ mode: "menu", scene: 0 });
  await flush();
  assert.equal(errors.length, 1);
  online = true;
  events.get("NetworkStatusChange")({ isConnected: true });
  audio.sync({ scene: 9 });
  await flush();
  assert.deepEqual(loads, ["bg0", "bg0", "bg9"].map(keyOf));
  audio.cue("win");
  events.get("AudioInterruptionBegin")();
  audio.hide();
  events.get("AudioInterruptionEnd")();
  finish("stale.mp3");
  await flush();
  assert.deepEqual(active(), []);
  audio.show();
  await flush();
  assert.deepEqual(active(), [keyOf("bg9")]);
});

test("无 Web Audio 时仍可按计划播放，忽略过期落地提示、重入和已取消的就绪事件", async t => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { audio, active, tick } = fixture(t, key => key === keyOf("paw8") ? pending : key);
  const triggers = [], native = wx.createInnerAudioContext;
  wx.createInnerAudioContext = () => {
    const player = native();
    player.onCanplay = fn => triggers.push(fn);
    return player;
  };
  const late = audio.cue("paw8");
  tick(400);
  finish("late.mp3");
  await late;
  assert.equal(triggers.length, 0);
  await audio.cue("paw1");
  tick(300);
  triggers[0]();
  assert.deepEqual(active(), []);
  await audio.cue("meow", { demo: true });
  triggers[1]();
  triggers[1]();
  assert.deepEqual(active(), [keyOf("meow")]);
  await audio.cue("shield", { demo: true });
  audio.hide();
  triggers[2]();
  assert.deepEqual(active(), []);
});

test("短音效优先走 Web Audio 缓存，方向与音量随动作更新，退出释放音频图", async t => {
  const { audio, players, loads } = fixture(t);
  const sources = [], pans = [];
  const context = {
    decodeAudioData(file, done) { done({ file }); },
    createBufferSource() {
      return { playbackRate: {}, connect() {}, start() { sources.push(this); }, stop() { this.stopped = true; } };
    },
    createGain() { return { gain: {}, connect() {} }; },
    createStereoPanner() { return { pan: {}, connect() { pans.push(this.pan.value); } }; },
    close() { this.closed = true; },
  };
  wx.createWebAudioContext = () => context;
  wx.getFileSystemManager = () => ({ readFile({ filePath, success }) { success({ data: filePath }); } });
  await audio.cue("coin", { pan: -.32 });
  await audio.cue("coin", { pan: .28, rate: 1.15 });
  assert.equal(players.length, 0);
  assert.deepEqual(loads, [keyOf("coin")]);
  assert.deepEqual(pans, [-.32, .28]);
  assert.equal(sources[1].playbackRate.value, 1.15);
  audio.hide();
  assert.ok(context.closed && sources.every(s => s.stopped));
});
