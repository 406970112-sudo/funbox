require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const table = "../packages/three-card/table/";
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 10000 });
  const sockets = [], commands = [], sounds = [], prompts = [], files = [];
  const recorder = {
    onStart(fn) { this.begin = fn; },
    onFrameRecorded(fn) { this.frame = fn; },
    onStop(fn) { this.finish = fn; },
    onError(fn) { this.error = fn; },
    onInterruptionBegin(fn) { this.interrupt = fn; },
    start(opts) { this.options = opts; this.starts = (this.starts || 0) + 1; this.begin(); },
    stop() { this.stopped = true; this.finish({ tempFilePath: "tmp.pcm" }); },
  };
  const audio = {
    currentTime: 3,
    close() { this.closed = true; },
    createBuffer(channels, count, rate) {
      assert.equal(channels, 1);
      assert.equal(rate, 16000);
      return { samples: new Float32Array(count), getChannelData() { return this.samples; } };
    },
    createBufferSource() {
      const source = { connect() {}, stop() { this.stopped = true; }, start(at) { this.at = at; } };
      sounds.push(source);
      return source;
    },
  };
  global.wx = {
    getStorageSync() { return ""; }, setStorageSync() {}, removeStorageSync() {},
    showToast() {},
    getRecorderManager() { return recorder; },
    createWebAudioContext() { return audio; },
    getFileSystemManager() { return { unlink: ({ filePath }) => files.push(filePath) }; },
    showModal(o) { prompts.push(o); o.success({ confirm: true }); },
    getSetting(o) { o.success({ authSetting: { "scope.record": wx.permission } }); },
    authorize(o) { assert.equal(o.scope, "scope.record"); wx.permission = true; o.success(); },
    connectSocket({ url, header }) {
      const s = {
        packets: [], url, header,
        send({ data }) { this.packets.push(data); },
        close() { this.closed = true; },
        onClose(fn) { this.lost = fn; }, onError(fn) { this.error = fn; },
        onMessage(fn) { this.receive = data => fn({ data }); },
        roster() { this.receive(JSON.stringify([2, 0, 1].map(seat => ({ seat, mic: seat !== 1 })))); },
      };
      sockets.push(s);
      return s;
    },
  };
  let page;
  global.Page = definition => { page = definition; };
  for (const name of ["voice-media", "voice", "index"]) delete require.cache[require.resolve(table + name)];
  require(table + "index");
  Object.assign(page, {
    active: true,
    _tplRuntime: { live: () => page.active },
    api: {
      token: "", storage: "test",
      async send(cmd) { commands.push(cmd); return { ticket: "secret " + commands.length }; },
    },
    setData(patch) { Object.assign(this.data, patch); },
  });
  t.after(() => {
    page.onHide();
    page.onUnload();
    delete global.wx;
    delete global.Page;
  });
  page.onLoad({});
  const members = [1, 2, 3].map(id => ({ id, name: "玩家" + id, ready: true }));
  const players = members.map(p => ({ ...p, paid: 1, net: -1, share: 0, bonus: 0 }));
  const room = {
    code: "123456", version: 5, voiceEpoch: 2, now: Date.now(), members, me: 1, cap: 10, limit: 3, records: [],
    hand: { number: 1, round: 1, turn: 0, level: 1, players, pot: 3, events: [], deadline: 40000 },
  };
  async function join() {
    page.receive(room);
    page.voiceRoom();
    await flush();
    sockets.at(-1).roster();
    return sockets.at(-1);
  }
  return { page, room, sockets, audio, recorder, prompts, commands, sounds, files, join, tick: ms => t.mock.timers.tick(ms) };
}

test("等待页无语音，心跳刷新人数，主动加入只听，回合切换收起面板而不退语音", async t => {
  const { page, room, commands, recorder, sockets, prompts, tick } = mount(t);
  page.receive({ ...room, version: 4, hand: null });
  page.voiceRoom();
  page.receive(room);
  page.receive({ code: room.code, version: 5, voiceCount: 2, now: room.now });
  assert.equal(page.data.voice.count, 2);
  assert.equal(commands.length, 0);
  page.voiceRoom();
  await flush();
  assert.equal(page.data.busy, false);
  assert.deepEqual(commands, [{ action: "voice", code: room.code, voiceEpoch: 2 }]);
  assert.match(sockets[0].url, /^wss:.*\/realtime\/ws\?ticket=secret%201$/);
  assert.equal(page.data.voice.joined, false);
  sockets[0].roster();
  page.voiceRoom();
  assert.equal(page.data.voicePanel, true);
  assert.deepEqual(page.data.voice.list.map(p => p.seat), [1, 0, 2]);
  assert.equal(page.data.voice.mic, false);
  assert.equal(recorder.starts, undefined);
  assert.equal(prompts.length, 0);
  tick(1000);
  page.tick();
  assert.equal(page.data.left, 29);
  page.receive({ ...room, version: 6, hand: { ...room.hand, turn: 1 } });
  assert.equal(page.data.voicePanel, false);
  assert.equal(page.data.voice.joined, true);
  page.voiceRoom();
  page.voiceDrag({ touches: [{ clientY: 10 }] });
  page.voiceDrop({ changedTouches: [{ clientY: 60 }] });
  assert.equal(page.data.voicePanel, false);
  page.voiceExit();
  assert.equal(page.data.hand.mine.acting, true);
  assert.equal(page.data.voice.count, 2);
  assert.equal(sockets[0].closed, true);
  assert.equal(commands.length, 1);
  page.voiceRoom();
  await flush();
  assert.equal(sockets.length, 2);
});

test("录音分帧通过 μ-law 编解码，单人和全部静音立即停止播放且保留本人的发言", async t => {
  const { page, join, recorder, sounds, files, tick } = mount(t);
  wx.createInnerAudioContext = () => ({ play() {}, onError() {}, destroy() {} });
  const socket = await join();
  const music = page.audio.channels.music;
  const initial = music.volume;
  await page.voiceMic();
  assert.equal(recorder.options.format, "PCM");
  assert.equal(recorder.options.audioMode, "voiceChat");
  assert.equal(recorder.options.sampleRate, 16000);
  assert.deepEqual(socket.packets, ["on"]);
  recorder.frame({ frameBuffer: new Int16Array(1024).buffer });
  assert.equal(socket.packets.length, 1);
  const pcm = Int16Array.from({ length: 1024 }, (_, i) => Math.sin(i * 0.15) * 9000);
  recorder.frame({ frameBuffer: pcm.buffer });
  const bytes = new Uint8Array(socket.packets[1]);
  assert.equal(bytes.length, pcm.length);
  assert.ok(page.data.voice.speaking[1]);
  assert.ok(music.volume < initial);
  const remote = seat => socket.receive(Uint8Array.of(seat, ...bytes).buffer);
  remote(2);
  remote(0);
  assert.equal(sounds.length, 2);
  assert.ok(sounds[0].at > 3 && sounds[0].at < 3.1);
  assert.equal(sounds[0].at, sounds[1].at);
  const samples = sounds[0].buffer.samples;
  assert.ok(samples.every((x, i) => Math.abs(x * 32768 - pcm[i]) < 270));
  assert.deepEqual(Object.keys(page.data.voice.speaking), ["0", "1", "2"]);
  page.voiceSeat({ currentTarget: { dataset: { seat: 2 } } });
  assert.equal(sounds[0].stopped, true);
  assert.equal(sounds[1].stopped, undefined);
  page.voiceAll();
  assert.equal(sounds[1].stopped, true);
  assert.equal(page.data.voice.mic, true);
  remote(0);
  page.voiceAll();
  remote(2);
  assert.equal(sounds.length, 2);
  remote(0);
  assert.equal(sounds.length, 3);
  tick(500);
  assert.deepEqual(page.data.voice.speaking, {});
  assert.equal(music.volume, initial);
  assert.equal(page.data.voice.mic, true);
  recorder.interrupt();
  recorder.frame({ frameBuffer: pcm.buffer });
  assert.equal(socket.packets.at(-1), "off");
  assert.deepEqual(files, ["tmp.pcm"]);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.joined, true);
});

test("开麦被拒继续只听，主动去设置不自动开麦，晚到的授权不得越过退出", async t => {
  const { page, join, recorder, prompts } = mount(t);
  const socket = await join();
  wx.authorize = opts => opts.fail();
  await page.voiceMic();
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.data.voice.opening, false);
  assert.equal(prompts[0].cancelText, "继续只听");
  wx.permission = false;
  wx.openSetting = o => o.success({});
  await page.voiceMic();
  assert.equal(prompts[1].confirmText, "去设置");
  wx.permission = undefined;
  let authorize;
  wx.authorize = opts => { authorize = opts.success; };
  const pending = page.voiceMic();
  await flush();
  page.voiceExit();
  authorize();
  await pending;
  assert.equal(recorder.starts, undefined);
  assert.deepEqual(socket.packets, []);
});

test("断线、切后台立即停麦，重新验座后只听，同桌续局保留，回大厅后不自动加入", async t => {
  const { page, room, join, recorder, sockets, tick } = mount(t);
  const socket = await join();
  await page.voiceMic();
  page.voiceAll();
  socket.lost({ code: 1006 });
  assert.equal(recorder.stopped, true);
  assert.equal(page.data.voice.connecting, true);
  tick(1000);
  await flush();
  sockets[1].roster();
  socket.lost({ code: 4001 });
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.all, true);
  await page.voiceMic();
  page.onHide();
  assert.equal(sockets[1].closed, true);
  page.active = true;
  page.receive({ code: room.code, version: 5, now: room.now });
  await flush();
  sockets[2].roster();
  assert.equal(page.data.voice.mic, false);
  page.receive({ ...room, version: 6, hand: { ...room.hand, number: 2 } });
  assert.equal(page.data.voice.joined, true);
  page.receive({ ...room, version: 7, hand: null });
  assert.equal(sockets[2].closed, true);
  page.receive({ ...room, version: 8, voiceEpoch: 7 });
  assert.equal(page.data.voice.joined, false);
  assert.equal(page.data.voice.all, false);
  assert.equal(recorder.starts, 2);
});

test("重连允许取消，离桌后丢弃迟到的凭证和语音帧", async t => {
  const { page, join, sockets, sounds, tick } = mount(t);
  const first = await join();
  first.error({});
  page.voiceRoom();
  tick(15000);
  assert.equal(sockets.length, 1);
  let complete;
  page.api.send = () => new Promise(resolve => { complete = resolve; });
  page.voiceRoom();
  page.clearRoom();
  complete({ ticket: "expired" });
  await flush();
  first.receive(Uint8Array.of(0, 121).buffer);
  assert.equal(sockets.length, 1);
  assert.equal(sounds.length, 0);
  assert.equal(page.data.voice.joined, false);
});

test("长时间离线不空转，恢复网络只重连一次，换桌后失效的凭证不再重试", async t => {
  const { page, sockets, commands, join, tick } = mount(t);
  let network;
  wx.onNetworkStatusChange = callback => { network = callback; };
  wx.offNetworkStatusChange = callback => { if (network === callback) network = null; };
  await join();
  network({ isConnected: false });
  tick(60000);
  assert.equal(sockets[0].closed, true);
  assert.equal(commands.length, 1);
  network({ isConnected: true });
  network({ isConnected: true });
  await flush();
  assert.equal(sockets.length, 2);
  sockets[1].roster();
  assert.equal(page.data.voice.mic, false);
  page.api.send = async () => { throw { code: "score_action_forbidden" }; };
  sockets[1].lost({ code: 1006 });
  tick(1000);
  await flush();
  assert.equal(page.data.voice.connecting, false);
  assert.equal(network, null);
});

test("两个透明语音图集在对战分包内，每枚图标与使用底色可辨", () => {
  const { include, ignore } = require("../project.config.json").packOptions;
  const folder = "packages/three-card/art";
  assert.ok(include.some(rule => rule.type === "folder" && rule.value === folder));
  const read = name => fs.readFileSync(path.join(__dirname, table, name), "utf8");
  const markup = read("voice.wxml") + read("fragments.wxml");
  assert.ok(read("index.wxml").includes('src="./voice.wxml"'));
  const white = [255,255,255], blue = [43,88,245], ice = [219,235,255];
  for (const [name, backgrounds] of [
    ["tools", [ice, ice]],
    ["icons", [[255,235,235], ice, ice, blue, blue, white, ice, white, white, white, white, ice]],
  ]) {
    const file = folder + "/voice-" + name + ".png";
    assert.ok(markup.includes('src="/' + file + '"'));
    assert.ok(!ignore.some(rule => file === rule.value || file.startsWith(rule.value + "/")));
    const { width, height, data } = PNG.sync.read(fs.readFileSync(path.join(__dirname, "..", file)));
    assert.equal(width, height * backgrounds.length);
    backgrounds.forEach((bg, i) => {
      let visible = 0, clear = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < height; x++) {
        const at = (y * width + i * height + x) * 4;
        if (!data[at + 3]) clear++;
        if (data[at + 3] > 128 && bg.some((c, k) => Math.abs(data[at + k] - c) > 55)) visible++;
      }
      assert.ok(visible > height ** 2 * .08 && clear > height ** 2 * .15, name + " icon " + i);
    });
  }
});

function mockVoiceHTTP() {
  const requests = [];
  wx.arrayBufferToBase64 = data => Buffer.from(data).toString("base64");
  wx.base64ToArrayBuffer = data => Uint8Array.from(Buffer.from(data, "base64")).buffer;
  wx.request = options => {
    const task = {
      ...options,
      reply(data) { options.success({ statusCode: 200, data }); },
      abort() { this.aborted = true; options.fail({ errMsg: "aborted" }); },
    };
    requests.push(task);
    return task;
  };
  return requests;
}

test("普通玩家一直同步中，语音连接失败后凭新票走 HTTPS，与同桌互听并能退出", async t => {
  const { page, room, sockets, commands, recorder, sounds, tick } = mount(t);
  const requests = mockVoiceHTTP();
  page.receive(room);
  assert.equal(page.data.online, false);
  page.voiceRoom();
  await flush();
  sockets[0].error({ errMsg: "url not in domain list" });
  await flush();
  assert.equal(sockets[0].closed, true);
  assert.equal(commands.length, 2);
  const open = requests.shift();
  assert.match(open.url, /^https:\/\/[^?]+\/miniprogram\/three-card\/voice$/);
  assert.deepEqual(open.data, { action: "open", ticket: "secret 2" });
  open.reply({ session: "private" });
  await flush();
  assert.equal(page.data.voice.joined, false);
  const first = requests.shift();
  assert.deepEqual(first.data, { action: "poll", session: "private" });
  first.reply({ members: [{ seat: 0, mic: true }, { seat: 1, mic: false }], frames: ["AAEB"] });
  await flush();
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.data.voice.mic, false);
  assert.equal(sounds.length, 1);
  sockets[0].lost({ code: 4001 });
  const poll = requests.shift();
  await page.voiceMic();
  const mic = requests.shift();
  assert.deepEqual(mic.data, { action: "send", session: "private", mic: true });
  recorder.frame({ frameBuffer: new Int16Array(1024).fill(2048).buffer });
  mic.reply({});
  await flush();
  const send = requests.shift();
  assert.equal(Buffer.from(send.data.frames[0], "base64").length, 1024);
  send.reply({});
  await flush();
  page.voiceExit();
  assert.equal(recorder.stopped, true);
  assert.equal(poll.aborted, true);
  assert.deepEqual(requests.shift().data, { action: "close", session: "private" });
  poll.reply({ frames: ["AAEB"] });
  tick(20000);
  await flush();
  assert.equal(sounds.length, 1);
  assert.equal(page.data.voice.joined, false);
  assert.equal(commands.length, 2);
});

test("语音握手无响应时切换通道，取消后清理迟到的会话，不冒充已加入", async t => {
  const { page, room, tick, sockets } = mount(t);
  const requests = mockVoiceHTTP();
  page.receive(room);
  page.voiceRoom();
  await flush();
  tick(3500);
  await flush();
  assert.equal(sockets[0].closed, true);
  const open = requests.shift();
  page.voiceRoom();
  open.reply({ session: "late" });
  sockets[0].roster();
  await flush();
  assert.deepEqual(requests.map(r => r.data), [{ action: "close", session: "late" }]);
  assert.equal(page.data.voice.joined, false);
  assert.equal(page.data.voice.connecting, false);
});

test("备用通道断网立即停麦，恢复后重新验座且保持闭麦", async t => {
  const { page, room, tick, commands, recorder } = mount(t);
  const requests = mockVoiceHTTP();
  let network;
  wx.onNetworkStatusChange = listener => { network = listener; };
  wx.connectSocket = ({ fail }) => fail({ errMsg: "connectSocket:fail" });
  page.receive(room);
  page.voiceRoom();
  await flush();
  requests.shift().reply({ session: "first" });
  await flush();
  requests.shift().reply({ members: [{ seat: 1, mic: false }] });
  await flush();
  const poll = requests.shift();
  await page.voiceMic();
  const speaking = requests.shift();
  network({ isConnected: false });
  assert.ok(poll.aborted && speaking.aborted && recorder.stopped);
  assert.deepEqual(requests.shift().data, { action: "close", session: "first" });
  network({ isConnected: true });
  await flush();
  const reconnect = requests.shift();
  assert.deepEqual(reconnect.data, { action: "open", ticket: "secret 3" });
  reconnect.reply({ session: "second" });
  await flush();
  requests.shift().reply({ members: [{ seat: 1, mic: false }] });
  await flush();
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.joined, true);
  assert.equal(recorder.starts, 1);
  page.voiceExit();
  tick(30000);
  assert.equal(commands.length, 3);
});

test("另一台设备接管语音后，备用通道停止接收和重连", async t => {
  const { page, room, tick, commands, sockets } = mount(t);
  const requests = mockVoiceHTTP();
  page.receive(room);
  page.voiceRoom();
  await flush();
  sockets[0].lost({ code: 1006 });
  await flush();
  requests.shift().reply({ session: "old" });
  await flush();
  requests.shift().reply({ members: [{ seat: 1, mic: false }] });
  await flush();
  assert.equal(page.data.voice.joined, true);
  requests.shift().success({ statusCode: 410, data: { error: "voice_session_closed" } });
  await flush();
  tick(30000);
  await flush();
  assert.equal(commands.length, 2);
  assert.equal(page.data.voice.connecting, false);
  assert.equal(page.data.voice.joined, false);
});
