require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { runInNewContext } = require("node:vm");
const { PNG } = require("pngjs");
const table = "../packages/three-card/table/";
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 10000 });
  const sockets = [], commands = [], sounds = [], prompts = [], files = [], toasts = [];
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
    showToast({ title }) { toasts.push(title); },
    getRecorderManager() { return recorder; },
    createWebAudioContext() { return audio; },
    createInnerAudioContext() { return { play() {}, stop() {}, onError() {}, destroy() {} }; },
    getFileSystemManager() { return { unlink: ({ filePath }) => files.push(filePath) }; },
    showModal(o) { prompts.push(o); o.success({ confirm: true }); },
    getSetting(o) { o.success({ authSetting: { "scope.record": wx.permission } }); },
    authorize(o) { assert.equal(o.scope, "scope.record"); wx.permission = true; o.success(); },
    connectSocket({ url, header }) {
      const s = {
        packets: [], url, header,
        autoAck: true,
        send({ data, success }) {
          this.packets.push(data);
          success?.(); // SocketTask success only indicates local submission.
          if (this.autoAck && (data === "on" || data === "off")) this.roster(data === "on");
        },
        close() { this.closed = true; },
        onClose(fn) { this.lost = fn; }, onError(fn) { this.error = fn; },
        onMessage(fn) { this.receive = data => fn({ data }); },
        roster(on = false) { this.receive(JSON.stringify([2, 0, 1].map(seat => ({ seat, mic: seat !== 1 || on })))); },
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
  return { page, room, sockets, audio, recorder, prompts, commands, sounds, files, toasts, join, tick: ms => t.mock.timers.tick(ms) };
}

test("首次入桌只申请一次，五秒后即使没有点击也不再引导", async t => {
  const { page, room, tick } = mount(t);
  const requests = [];
  page.api.send = async cmd => { requests.push(cmd); return { show: true }; };
  page.receive({ ...room, version: 4, hand: null });
  page.tick();
  page.receive(room);
  page.data.sheet = "more";
  page.tick();
  page.data.sheet = "";
  assert.equal(requests.length, 0);
  page.tick();
  page.tick();
  await flush();
  assert.deepEqual(requests, [{ action: "voiceGuide", code: room.code, voiceEpoch: 2 }]);
  assert.equal(page.data.voiceGuide, true);
  tick(4999);
  assert.equal(page.data.voiceGuide, true);
  tick(1);
  page.receive({ ...room, version: 6, hand: { ...room.hand, number: 2 } });
  page.tick();
  assert.equal(page.data.voiceGuide, false);
  assert.equal(requests.length, 1);
});

test("语音引导等左侧消息清空后才申请，新消息进来时及时让位", async t => {
  const { page, room } = mount(t);
  const requests = [];
  page.api.send = async cmd => { requests.push(cmd); return { show: true }; };
  page.receive(room);
  page.data.chatDanmaku = [{ id: 1 }];
  page.tick();
  assert.equal(requests.length, 0);
  page.data.chatDanmaku = [];
  page.tick();
  await flush();
  assert.equal(page.data.voiceGuide, true);
  page.data.chatDanmaku = [{ id: 2 }];
  page.tick();
  assert.equal(page.data.voiceGuide, false);
  assert.equal(requests.length, 1);
});

test("首次引导随加入状态切换，长按打开设置即结束，再次加入不提示", async t => {
  const { page, room, sockets } = mount(t);
  const send = page.api.send;
  page.api.send = cmd => cmd.action === "voiceGuide" ? Promise.resolve({ show: true }) : send(cmd);
  page.receive(room);
  page.tick();
  await flush();
  assert.equal(page.data.voiceGuide, true);
  for (const first of [true, false]) {
    page.voiceMain();
    await flush();
    sockets.at(-1).roster();
    page.tick();
    assert.equal(page.data.voice.joined, true);
    assert.equal(page.data.voiceGuide, first);
    assert.equal(page.data.voiceHint, "");
    page.voiceManage();
    assert.equal(page.data.voicePanel, true);
    assert.equal(page.data.voiceGuide, false);
    page.voiceExit();
  }
});

test("加入语音只切换文案，不重新计算五秒，超时也不再提示长按", async t => {
  const { page, room, sockets, tick } = mount(t);
  const send = page.api.send;
  page.api.send = cmd => cmd.action === "voiceGuide" ? Promise.resolve({ show: true }) : send(cmd);
  page.receive(room);
  page.tick();
  await flush();
  tick(3000);
  page.voiceMain();
  await flush();
  sockets[0].roster();
  tick(1999);
  assert.equal(page.data.voiceGuide, true);
  tick(1);
  page.tick();
  assert.equal(page.data.voiceGuide, false);
  assert.equal(page.data.voiceHint, "");
});

test("已看过、请求失败和切后台后的迟到响应都不会显示气泡", async t => {
  const { page, room } = mount(t);
  page.receive(room);
  let calls = 0;
  for (const reply of [() => ({ show: false }), () => { throw Error("offline"); }, () => ({ show: true })]) {
    page.api.send = async () => { calls++; return reply(); };
    page.tick();
    page.tick();
    if (calls === 3) page.onHide();
    await flush();
    assert.equal(page.data.voiceGuide, false);
    page.chat.pause();
  }
  assert.equal(calls, 3);
});

test("左侧单键加入只听、开麦和闭麦，长按管理与更多菜单不会切换麦克风", async t => {
  const { page, room, recorder, prompts, sockets, commands } = mount(t);
  page.receive(room);
  page.voiceManage();
  assert.equal(commands.length, 0);
  page.voiceMain();
  await flush();
  const socket = sockets[0];
  socket.roster();
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voiceHint, "");
  page.voiceManage();
  assert.equal(page.data.voiceHint, "");
  assert.equal(page.data.voicePanel, true);
  page.voiceMain(); // 松手后即使收到额外的轻触事件，也不能穿透面板。
  assert.equal(prompts.length, 0);
  assert.equal(recorder.starts, undefined);
  page.voiceDismiss();

  await page.voiceMain();
  assert.equal(page.data.voice.opening, true);
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  assert.equal(page.data.voice.mic, true);
  page.toggleMore();
  page.voiceRoom();
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.voicePanel, true);
  assert.equal(page.data.voice.mic, true);
  page.voiceDismiss();
  await page.voiceMain();
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.data.voice.mic, false);
  assert.deepEqual(socket.packets, ["on", "off"]);
  assert.equal(commands.length, 1);
});

test("同一语音键可取消连接、开麦和重连，迟到的响应不触发开麦", async t => {
  const { page, room, sockets, recorder, tick } = mount(t);
  page.receive(room);
  page.toggleMore();
  page.voiceRoom();
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.voice.connecting, true);
  page.voiceMain();
  await flush();
  assert.equal(sockets.length, 0);
  page.voiceMain();
  await flush();
  sockets[0].roster();
  await page.voiceMain();
  assert.equal(page.data.voiceHint, "");
  assert.equal(page.data.voice.opening, true);
  await page.voiceMain();
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  assert.equal(page.data.voice.opening, false);
  assert.equal(page.data.voice.mic, false);
  sockets[0].error({});
  assert.equal(page.data.voice.retrying, true);
  page.voiceMain();
  tick(5000);
  await flush();
  assert.equal(page.data.voice.connecting, false);
  assert.equal(sockets.length, 1);
});

test("语音常驻牌桌，长按管理，更多菜单不重复展示", () => {
  const read = name => fs.readFileSync(path.join(__dirname, table, name), "utf8");
  const [keys, panel] = read("voice.wxml").split('<view wx:if="{{voicePanel');
  assert.equal(keys.match(/<button\b/g).length, 1);
  assert.match(keys, /class="voice-key voice-room [^>]*bindtap="voiceMain"[^>]*bindlongpress="voiceManage"/);
  assert.match(keys, /class="voice-count"/);
  assert.match(keys, /voiceGuide && !voice.connecting[\s\S]*'长按' : '轻点'[\s\S]*'打开' : '加入'[\s\S]*'语音设置' : '语音'/);
  assert.match(panel, /bindtap="voiceMic"[\s\S]*bindtap="voiceAll"[\s\S]*bindtap="voiceExit"/);
  const board = read("index.wxml");
  assert.match(board, /wx:if="{{voiceAvailable && !wait.viewer}}"><include src="\.\/voice.wxml"/);
  assert.doesNotMatch(board, /bindtap="voiceRoom"/);
  assert.doesNotMatch(board, /chat-with-mic/);
});

test("等待页无语音，心跳刷新人数，主动加入只听，回合切换收起面板而不退语音", async t => {
  const { page, room, commands, recorder, sockets, prompts, tick } = mount(t);
  page.receive({ ...room, version: 4, hand: null });
  page.voiceRoom();
  assert.equal(commands.length, 0);
  page.receive(room);
  page.receive({ code: room.code, version: 5, voiceCount: 2, now: room.now });
  assert.equal(page.data.voice.count, 2);
  assert.deepEqual(commands.splice(0), [{ action: "voiceGuide", code: room.code, voiceEpoch: 2 }]);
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

test("加入只听就压低配乐，牌友说话时再降低，停顿和续局保持低音量，退出后恢复", async t => {
  const { page, room, sockets, tick } = mount(t);
  page.receive(room);
  const music = page.audio.channels.music;
  const normal = music.volume;
  page.voiceRoom();
  await flush();
  assert.equal(music.volume, normal);
  sockets[0].roster();
  const listening = music.volume;
  assert.ok(listening > 0 && listening < normal / 4);
  sockets[0].receive(Uint8Array.of(0, 32, 32).buffer);
  assert.ok(music.volume < listening);
  tick(500);
  assert.equal(music.volume, listening);
  page.receive({ ...room, version: 6, hand: { ...room.hand, number: 2 } });
  assert.equal(page.audio.channels.music.volume, listening);
  page.voiceExit();
  assert.equal(page.audio.channels.music.volume, normal);
});

test("连麦不打开已关闭的音乐，手动打开时按语音音量播放，断线和重连时同步调整", async t => {
  const { page, room, join, sockets, tick } = mount(t);
  page.receive(room);
  const normal = page.audio.channels.music.volume;
  page.audio.setOption("music", false);
  const socket = await join();
  assert.equal(page.audio.channels.music, undefined);
  page.audio.setOption("music", true);
  const music = page.audio.channels.music;
  const listening = music.volume;
  assert.ok(listening < normal);
  socket.lost({ code: 1006 });
  assert.equal(music.volume, normal);
  tick(1000);
  await flush();
  sockets[1].roster();
  assert.equal(music.volume, listening);
});

test("录音分帧通过 μ-law 编解码，单人和全部静音立即停止播放且保留本人的发言", async t => {
  const { page, join, recorder, sounds, files, tick } = mount(t);
  const socket = await join();
  const music = page.audio.channels.music;
  const initial = music.volume;
  await page.voiceMic();
  assert.equal(recorder.options.format, "PCM");
  assert.equal(recorder.options.audioMode, "voiceChat");
  assert.equal(recorder.options.sampleRate, 16000);
  assert.equal(page.data.voice.opening, true);
  assert.equal(page.data.voice.mic, false);
  assert.deepEqual(socket.packets, []);
  recorder.frame({ frameBuffer: new Int16Array(1024).buffer });
  assert.deepEqual(socket.packets, ["on"]);
  assert.equal(page.data.voice.mic, true);
  assert.equal(page.data.voice.list[0].mic, true);
  const pcm = Int16Array.from({ length: 1024 }, (_, i) => Math.sin(i * 0.15) * 9000);
  recorder.frame({ frameBuffer: pcm.buffer });
  const bytes = new Uint8Array(socket.packets[1]);
  assert.equal(bytes.length, pcm.length);
  assert.ok(page.data.voice.speaking[1]);
  assert.equal(page.audio.channels.music, undefined);
  const remote = seat => socket.receive(Uint8Array.of(seat, ...bytes).buffer);
  remote(2);
  remote(0);
  assert.equal(sounds.length, 2);
  assert.ok(sounds[0].at > 3 && sounds[0].at < 3.1);
  assert.equal(sounds[0].at, sounds[1].at);
  const samples = sounds[0].buffer.samples;
  // Check the wire codec separately from the receiver's adaptive gain.
  assert.ok(bytes.every((b, i) => Math.abs(linearSample(b) - pcm[i]) < 270));
  assert.ok(samples.some(x => x > 0.1) && samples.some(x => x < -0.1));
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
  assert.equal(page.audio.channels.music, undefined);
  assert.equal(page.data.voice.mic, true);
  recorder.interrupt();
  recorder.frame({ frameBuffer: pcm.buffer });
  assert.equal(socket.packets.at(-1), "off");
  assert.deepEqual(files, ["tmp.pcm"]);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.audio.channels.music?.volume, initial);
});

function linearSample(byte) {
  const value = byte ^ 255;
  const sample = ((132 + 8 * (value & 15)) << ((value >> 4) & 7)) - 132;
  return value & 128 ? -sample : sample;
}

function tone(peak) {
  return { frameBuffer: Int16Array.from({ length: 1024 }, (_, i) => Math.sin(i * Math.PI / 16) * peak).buffer };
}

test("静音后弱声能连续上行，有增益且正常说话不削顶", async t => {
  const { page, join, recorder, tick } = mount(t);
  const socket = await join();
  await page.voiceMic();
  recorder.frame(tone(0));
  for (let i = 0; i < 32; i++) {
    tick(64);
    recorder.frame(tone(300));
  }
  const frames = socket.packets.filter(p => p instanceof ArrayBuffer);
  assert.equal(frames.length, 32);
  assert.ok(page.data.voice.speaking[1]);
  const peak = data => Math.max(...Array.from(new Uint8Array(data), linearSample));
  assert.ok(peak(frames[31]) >= 900);
  recorder.frame(tone(20000));
  assert.ok(Math.abs(peak(socket.packets.at(-1)) - 20000) < 600);
});

test("开麦须等服务器确认，持续的下行不能掩盖上行故障", async t => {
  const { page, join, recorder, tick, toasts } = mount(t);
  const socket = await join();
  socket.autoAck = false;
  await page.voiceMic();
  recorder.frame(tone(2000));
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.opening, true);
  assert.equal(socket.packets[0], "on");
  for (let i = 0; i < 65 && !socket.closed; i++) {
    tick(64);
    recorder.frame(tone(300));
    socket.receive(Uint8Array.of(0, 52, 52).buffer);
  }
  assert.ok(socket.closed && recorder.stopped);
  assert.equal(page.data.voice.mic, false);
  assert.match(toasts.join(" "), /上行|发送|开麦/);
  socket.roster(true);
  assert.equal(page.data.voice.mic, false);
});

test("等待确认时可以立即取消，迟到的名单不能打开麦克风", async t => {
  const { page, join, recorder } = mount(t);
  const socket = await join();
  socket.autoAck = false;
  await page.voiceMic();
  recorder.frame(tone(0));
  assert.equal(page.data.voice.opening, true);
  await page.voiceMic();
  socket.roster(true);
  recorder.frame(tone(9000));
  assert.deepEqual(socket.packets, ["on", "off"]);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.opening, false);
});

test("连续静音帧不中断，断帧自动恢复一次，仍无帧则闭麦且保留收听", async t => {
  const { page, join, recorder, tick, toasts } = mount(t);
  const socket = await join();
  await page.voiceMic();
  for (let i = 0; i < 50; i++) {
    recorder.frame(tone(0));
    tick(64);
  }
  assert.equal(recorder.starts, 1);
  assert.equal(page.data.voice.mic, true);
  assert.deepEqual(socket.packets, ["on"]);
  tick(2100);
  assert.equal(recorder.starts, 2);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.opening, true);
  assert.equal(page.audio.channels.music, undefined);
  socket.receive("pong");
  recorder.frame(tone(300));
  assert.equal(page.data.voice.mic, true);
  assert.equal(socket.packets.at(-1).byteLength, 1024);
  tick(2100);
  assert.equal(recorder.starts, 2);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.joined, true);
  assert.equal(socket.packets.at(-1), "off");
  assert.match(toasts.at(-1), /录音|麦克风/);
});

test("等待重启录音时切后台，不能继续录制或播放游戏声", async t => {
  const { page, join, recorder, tick } = mount(t);
  await join();
  await page.voiceMic();
  recorder.frame(tone(400));
  recorder.stop = () => {};
  tick(2100);
  assert.equal(page.data.voice.opening, true);
  page.onHide();
  recorder.finish({});
  tick(5000);
  assert.equal(recorder.starts, 1);
  assert.equal(page.data.voice.mic, false);
  assert.deepEqual(page.audio.channels, {});
});

test("下行音频不断但 WebSocket 心跳没有回执时能检测到单向断网", async t => {
  const { join, tick } = mount(t);
  const socket = await join();
  for (let i = 0; i < 13 && !socket.closed; i++) {
    socket.receive(Uint8Array.of(0, 60, 60).buffer);
    tick(1000);
  }
  assert.ok(socket.closed);
});

test("牌桌在线但语音上行失效，重新领票切换备用通道且不自动开麦", async t => {
  const { page, join, tick, commands } = mount(t);
  const socket = await join();
  const requests = mockVoiceHTTP();
  page.data.online = true;
  for (let i = 0; i < 13 && !socket.closed; i++) {
    socket.receive(Uint8Array.of(0, 60, 60).buffer);
    tick(1000);
  }
  await flush();
  assert.equal(commands.length, 2);
  assert.deepEqual(requests[0]?.data, { action: "open", ticket: "secret 2" });
  assert.equal(page.data.voice.mic, false);
  page.voiceExit();
});

test("候补续局语音名单先到，扩桌后能直接听到新座位", async t => {
  const { page, join, room, sounds } = mount(t);
  const socket = await join();
  socket.receive(JSON.stringify([1, 3].map(seat => ({ seat, mic: seat === 3 }))));
  const voice = Uint8Array.of(3, 32, 32).buffer;
  socket.receive(voice);
  assert.equal(sounds.length, 0);
  page.chat.observe({ ...room, members: [...room.members, { id: 4 }] });
  socket.receive(voice);
  assert.equal(sounds.length, 1);
  assert.equal(page.data.voice.count, 2);
});

test("录音启动前游戏声已停，取消、启动失败和闭麦恢复只听音量", async t => {
  const { page, join, recorder } = mount(t);
  await join();
  const normal = page.audio.channels.music.volume;
  page.audio.tap();
  page.audio.play("speech", "say-call");
  let channels;
  recorder.start = () => { channels = Object.keys(page.audio.channels); recorder.begin(); };
  await page.voiceMic();
  assert.deepEqual(channels, []);
  await page.voiceMic();
  assert.equal(page.audio.channels.music.volume, normal);
  await page.voiceMic();
  recorder.error({ errMsg: "recorder busy" });
  assert.equal(page.audio.channels.music.volume, normal);
  await page.voiceMic();
  recorder.frame(tone(400));
  await page.voiceMic();
  assert.equal(page.audio.channels.music.volume, normal);
});

test("开麦时牌桌解散或返回等待页，不再重启旧配乐", async t => {
  const { page, room, join, recorder } = mount(t);
  await join();
  await page.voiceMic();
  recorder.frame(tone(300));
  let started = 0;
  wx.createInnerAudioContext = () => ({ onError() {}, play() { started++; }, destroy() {} });
  page.receive({ ...room, version: 6, hand: null });
  assert.equal(page.data.voice.joined, false);
  assert.equal(started, 0);
});

test("人声音量只影响本机语音，重新加入保留调整", async t => {
  const { page, join, sockets } = mount(t);
  await join();
  const music = page.audio.channels.music.volume;
  assert.equal(page.data.voice.volume, 100);
  page.voiceVolume({ detail: { value: 170 } });
  assert.equal(page.data.voice.volume, 170);
  assert.equal(page.audio.channels.music.volume, music);
  page.voiceExit();
  page.voiceRoom();
  await flush();
  sockets.at(-1).roster();
  assert.equal(page.data.voice.volume, 170);
});

test("持续轻声不被当成底噪，停顿后仍能立即发送", async t => {
  const { page, join, recorder, tick } = mount(t);
  const socket = await join();
  await page.voiceMic();
  recorder.frame(tone(0));
  for (let i = 0; i < 160; i++) {
    tick(64);
    if (i % 50 === 0) socket.receive("pong");
    recorder.frame(tone(80));
  }
  assert.equal(socket.packets.filter(p => p instanceof ArrayBuffer).length, 160);
  assert.equal(page.data.voice.quiet, false);
  for (let i = 0; i < 100; i++) {
    tick(64);
    if (i % 50 === 0) socket.receive("pong");
    recorder.frame(tone(0));
  }
  assert.equal(page.data.voice.quiet, true);
  const count = socket.packets.length;
  recorder.frame(tone(80));
  assert.equal(socket.packets.length, count + 1);
  assert.equal(page.data.voice.quiet, false);
});

test("双端增益不会放大持续的低电平白噪声，随后轻声仍能完整收发", async t => {
  const { page, join, recorder, sounds, tick, audio } = mount(t);
  const socket = await join();
  await page.voiceMic();
  let seed = 947;
  const feed = frame => {
    const start = socket.packets.length;
    recorder.frame(frame);
    for (const packet of socket.packets.slice(start)) {
      if (packet instanceof ArrayBuffer) socket.receive(Uint8Array.of(2, ...new Uint8Array(packet)).buffer);
    }
    tick(64);
    audio.currentTime += 0.064;
  };
  for (let i = 0; i < 48; i++) {
    const noise = Int16Array.from({ length: 1024 }, () => {
      seed = seed * 16807 % 2147483647;
      return (seed / 2147483647 - 0.5) * 280;
    });
    feed({ frameBuffer: noise.buffer });
  }
  assert.ok(sounds.length < 12);
  assert.ok(sounds.every(s => s.buffer.samples.every(sample => Math.abs(sample) < 0.01)));
  assert.equal(page.data.voice.speaking[1], undefined);
  const before = sounds.length;
  for (let i = 0; i < 8; i++) feed(tone(180));
  assert.ok(sounds.length >= before + 8);
  assert.ok(Math.max(...sounds.at(-1).buffer.samples) > 0.1);
});

test("快速开关后第一轮延迟的开麦名单不能确认第二轮录音", async t => {
  const { page, join, recorder } = mount(t);
  const socket = await join();
  socket.autoAck = false;
  await page.voiceMic();
  recorder.frame(tone(0));
  await page.voiceMic();
  await page.voiceMic();
  recorder.frame(tone(0));
  assert.deepEqual(socket.packets, ["on", "off", "on"]);
  socket.roster(true);
  socket.roster(true); // Other listeners coming and going also produce snapshots.
  assert.equal(page.data.voice.mic, false);
  socket.roster(false);
  assert.equal(page.data.voice.opening, true);
  socket.roster(true);
  assert.equal(page.data.voice.mic, true);
});

test("等待旧录音停止时收到系统录音中断，不得启动已排队的重试", async t => {
  const { page, join, recorder, tick } = mount(t);
  const socket = await join();
  await page.voiceMic();
  recorder.frame(tone(400));
  recorder.stop = () => {};
  tick(2100);
  recorder.interrupt();
  recorder.finish({});
  recorder.frame(tone(400));
  assert.equal(recorder.starts, 1);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.opening, false);
  assert.equal(socket.packets.at(-1), "off");
});

test("Android 不支持 audioMode 时保留通话输入源，拒绝授权不能再重试", async t => {
  const { page, join, recorder } = mount(t);
  await join();
  wx.getDeviceInfo = () => ({ platform: "android" });
  await page.voiceMic();
  recorder.error({ errMsg: "audioMode not supported" });
  assert.equal(recorder.options.audioMode, undefined);
  assert.equal(recorder.options.audioSource, "voice_communication");
  recorder.error({ errMsg: "permission denied" });
  assert.equal(recorder.starts, 2);
  assert.equal(page.data.voice.opening, false);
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

test("首次开麦等隐私授权完成才申请录音，取消开麦后丢弃迟到的授权", async t => {
  const { page, join, recorder } = mount(t);
  let agree;
  wx.requirePrivacyAuthorize = o => { agree = o.success; };
  const socket = await join();
  assert.equal(agree, undefined);
  const opening = page.voiceMic();
  await flush();
  assert.equal(wx.permission, undefined);
  assert.equal(page.data.voice.opening, true);
  await page.voiceMic();
  agree();
  await opening;
  assert.equal(wx.permission, undefined);
  assert.equal(recorder.starts, undefined);
  assert.deepEqual(socket.packets, []);
  const retry = page.voiceMic();
  await flush();
  agree();
  await retry;
  assert.equal(wx.permission, true);
  assert.equal(recorder.starts, 1);
});

test("系统禁用微信麦克风时引导去手机设置，返回后仍需手动开麦", async t => {
  const { page, join, prompts, recorder } = mount(t);
  const socket = await join();
  wx.permission = true;
  let system = "denied";
  wx.getAppAuthorizeSetting = () => ({ microphoneAuthorized: system });
  wx.openAppAuthorizeSetting = o => { system = "authorized"; o.success({}); };
  await page.voiceMic();
  assert.equal(recorder.starts, undefined);
  assert.match(prompts[0].content, /微信.*麦克风/);
  assert.equal(system, "authorized");
  assert.equal(page.data.voice.opening, false);
  assert.deepEqual(socket.packets, []);
  await page.voiceMic();
  assert.equal(recorder.starts, 1);
});

test("微信隐私指引未声明麦克风时说明原因，继续只听", async t => {
  const { page, join, toasts, recorder } = mount(t);
  const socket = await join();
  wx.authorize = o => o.fail({ errno: 112, errMsg: "authorize:fail api scope is not declared in the privacy agreement" });
  await page.voiceMic();
  assert.equal(page.data.voice.joined, true);
  assert.equal(page.data.voice.opening, false);
  assert.equal(recorder.starts, undefined);
  assert.deepEqual(socket.packets, []);
  assert.match(toasts.at(-1), /隐私.*麦克风/);
});

test("等待系统弹窗不消耗首帧时间，首帧有声时先通知开麦再发音频", async t => {
  const { page, join, recorder, tick } = mount(t);
  recorder.start = () => {};
  const socket = await join();
  await page.voiceMic();
  tick(5000);
  assert.equal(page.data.voice.opening, true);
  recorder.begin();
  recorder.frame({ frameBuffer: new ArrayBuffer(1) });
  assert.equal(page.data.voice.mic, false);
  recorder.frame({ frameBuffer: new Int16Array(1024).fill(5000).buffer });
  assert.equal(page.data.voice.mic, true);
  assert.equal(socket.packets.at(-2), "on");
  assert.equal(socket.packets.at(-1).byteLength, 1024);
});

test("未收到录音帧时不显示开麦，超时释放后可再试", async t => {
  const { page, join, recorder, tick, toasts } = mount(t);
  const socket = await join();
  await page.voiceMic();
  tick(5000);
  assert.equal(page.data.voice.mic, false);
  assert.equal(page.data.voice.opening, false);
  assert.equal(page.data.voice.joined, true);
  assert.deepEqual(socket.packets.filter(p => p !== "ping"), []);
  assert.match(toasts.at(-1), /未收到.*声音|录音超时/);
  await page.voiceMic();
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  assert.equal(page.data.voice.mic, true);
});

test("左侧和本人头像显示收听状态，面板左键提示下一步操作", async t => {
  const { page, join, recorder, toasts } = mount(t);
  const socket = await join();
  page.voiceRoom();
  const check = (label, action, icon, statusIcon) => {
    assert.deepEqual(page.data.voice.micButton, { label, action, icon, statusIcon });
  };
  // 图集从零开始，3、7 是麦克风，4、8 带斜杠，11 是等待图标。
  check("只听", "开麦", 3, 8);
  page.voiceAll();
  check("已闭麦", "开麦", 3, 8);
  page.voiceAll();
  await page.voiceMic();
  check("开麦中", "取消开麦", 11, 11);
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  socket.roster(); // 收到旧的服务端闭麦状态时仍以本机录音为准。
  check("已开麦", "闭麦", 3, 7);
  assert.doesNotMatch(toasts.join(" "), /麦克风已关闭|已闭麦/);
  await page.voiceMic();
  check("只听", "开麦", 3, 8);
});

test("语音图集解码失败时退回本地图形，迟到的错误不能清空新图或闭麦", async t => {
  const { page, join, recorder } = mount(t);
  await join();
  await page.voiceMic();
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  page.data.art = { tools: "wxfile://tools", icons: "wxfile://new", chip: "wxfile://chip" };
  const fail = src => page.voiceArtError({ currentTarget: { dataset: { src } } });
  fail("wxfile://old");
  fail("wxfile://tools");
  assert.deepEqual(page.data.art, { tools: "", icons: "wxfile://new", chip: "wxfile://chip" });
  fail("wxfile://new");
  assert.equal(page.data.art.icons, "");
  assert.equal(page.data.voice.mic, true);
});

test("闭麦后立即再开，等旧录音停止再启动，不能发送旧帧或覆盖新状态", async t => {
  const { page, join, recorder } = mount(t);
  const socket = await join();
  const frame = { frameBuffer: new Int16Array(1024).fill(2100).buffer };
  recorder.stop = () => {};
  await page.voiceMic();
  recorder.frame(frame);
  await page.voiceMic();
  await page.voiceMic();
  assert.equal(page.data.voice.opening, true);
  assert.equal(recorder.starts, 1);
  recorder.frame(frame);
  assert.equal(socket.packets.length, 3);
  assert.equal(socket.packets.at(-1), "off");
  recorder.finish({});
  assert.equal(recorder.starts, 2);
  recorder.frame(frame);
  assert.equal(page.data.voice.mic, true);
  assert.equal(socket.packets.at(-2), "on");
  await page.voiceMic();
  await page.voiceMic();
  page.voiceExit();
  recorder.finish({});
  assert.equal(recorder.starts, 2);
  assert.equal(socket.packets.at(-1), "off");
});

test("录音器拒绝通话参数时改用默认输入源，权限错误不能重试或误报开麦", async t => {
  const { page, join, recorder, toasts } = mount(t);
  const socket = await join();
  wx.getDeviceInfo = () => ({ platform: "android" });
  await page.voiceMic();
  recorder.error({ errMsg: "operateRecorder:fail audioSource not supported" });
  assert.equal(recorder.starts, 2);
  assert.equal(recorder.options.audioMode, undefined);
  assert.equal(recorder.options.audioSource || "auto", "auto");
  assert.equal(recorder.options.format, "PCM");
  recorder.error({ errno: 112 });
  assert.equal(page.data.voice.opening, false);
  assert.match(toasts.at(-1), /隐私.*麦克风/);
  await page.voiceMic();
  recorder.error({ errMsg: "operateRecorder:fail audioSource permission denied" });
  assert.equal(recorder.starts, 3);
  assert.equal(page.data.voice.mic, false);
  assert.deepEqual(socket.packets, []);
  assert.match(toasts.at(-1), /授权/);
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
  assert.match(page.data.voiceHint, /语音已恢复.*已关闭/);
  tick(2000);
  assert.equal(page.data.voiceHint, "");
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

test("两个透明语音图集随网站发布，每枚图标与使用底色可辨", () => {
  const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
  const read = name => fs.readFileSync(path.join(__dirname, table, name), "utf8");
  const markup = read("voice.wxml") + read("fragments.wxml");
  assert.ok(read("index.wxml").includes('src="./voice.wxml"'));
  const white = [255,255,255], blue = [43,88,245], ice = [219,235,255], green = [7,133,101];
  for (const [name, backgrounds] of [
    ["tools", [ice, ice]],
    ["icons", [[255,235,235], ice, ice, green, blue, white, ice, white, white, white, white, ice]],
  ]) {
    const file = "three-card/voice-" + name + ".png";
    assert.ok(markup.includes('src="{{art.' + name + '}}"'));
    assert.ok(require("../utils/online-assets").assetUrl(file));
    const png = fs.readFileSync(miniAssetSource(file));
    const digest = require("node:crypto").createHash("sha1").update(png).digest("hex");
    assert.equal(digest, require("../config/asset-seed")[file]);
    const { width, height, data } = PNG.sync.read(png);
    assert.equal(width, height * backgrounds.length);
    // 按模板的实际取图位置检查，避免只验证等分后的原图。
    const shift = name === "icons" && markup.match(/wx:if="\{\{art\.icons\}\}"[^>]*translateX\(\{\{([^}]+)\}\}%\)/);
    backgrounds.forEach((bg, i) => {
      const left = shift ? Math.round(-width * runInNewContext(shift[1], { n: i }) / 100) : i * height;
      let visible = 0, clear = 0;
      for (let y = 0; y < height; y++) for (let x = 0; x < height; x++) {
        const at = (y * width + left + x) * 4;
        if (left + x >= width || !data[at + 3]) { clear++; continue; }
        if (name === "icons" && (i === 1 || i === 2)) {
          assert.ok(data[at + 2] > data[at], "静音全部和恢复收听的喇叭不应混入红色听筒");
          assert.ok(x > 0 && x < height - 1, "喇叭两侧应留有透明像素");
        }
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
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
  const mic = requests.shift();
  assert.deepEqual(mic.data, { action: "send", session: "private", mic: true });
  assert.equal(page.data.voice.mic, false);
  recorder.frame({ frameBuffer: new Int16Array(1024).fill(2048).buffer });
  mic.reply({});
  await flush();
  assert.equal(page.data.voice.mic, true);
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
  recorder.frame({ frameBuffer: new ArrayBuffer(2048) });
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
