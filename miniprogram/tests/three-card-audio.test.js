require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
const { assetUrl, cachedAsset } = require("../utils/online-assets");
const { TableAudio } = require("../packages/three-card/table/audio");
const { HoldemAudio } = require("../packages/three-card/holdem/audio");
const { quick, validPhrase } = require("../packages/three-card/table/chat-choices");
const { BroadcastQueue, spokenActions } = require("../packages/three-card/table/broadcast");

const tableTrack = "lucky-streak";

function mount(t, storage = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const sounds = [], players = [], vibrations = [];
  global.wx = {
    getStorageSync: (key) => storage[key],
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    vibrateShort: ({ type }) => vibrations.push(type),
    createInnerAudioContext() {
      const player = {
        playbackRate: 1,
        onError(fn) { this.error = fn; },
        stop() { this.paused = true; },
        play() {
          assert.ok(!this.destroyed);
          sounds.push(path.basename(this.src, ".mp3").replace(/^fb-three-card-/, "").replace(/\.[a-f0-9]{40}$/, ""));
          this.paused = false;
        },
        destroy() { this.destroyed = true; },
      };
      players.push(player);
      return player;
    },
  };
  let page;
  const file = require.resolve("../packages/three-card/table/index");
  delete require.cache[file];
  global.Page = (controller) => { page = controller; };
  require(file);
  Object.assign(page, {
    active: true,
    api: { token: "", storage: "test" },
    _tplRuntime: { live: () => true },
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  });
  page.onLoad({});
  t.after(() => {
    page.onHide();
    delete require.cache[file];
    delete global.Page;
    delete global.wx;
  });
  const toggle = (key, value) => page.toggleAudio({ currentTarget: { dataset: { key } }, detail: { value } });
  const selectSpeaker = value => page.toggleAudio({ currentTarget: { dataset: { key: "speaker", value } }, detail: {} });
  const members = [1, 2, 3].map(id => ({ id, name: "玩家" + id, ready: true }));
  const playersInHand = members.map(p => ({ ...p, paid: 1, net: -1, share: 0, bonus: 0 }));
  const room = {
    code: "123456", version: 1, now: Date.now(), members, me: 1, cap: 10, limit: 3, records: [],
    hand: { number: 1, round: 1, turn: 0, level: 1, players: playersInHand, pot: 3, events: [], deadline: 40000 },
  };
  return { page, room, players, sounds, vibrations, toggle, selectSpeaker, tick: ms => t.mock.timers.tick(ms) };
}

test("背景音乐只在牌桌循环，三圈发牌各响一次，重复推送和返回前台不会重放旧动作", t => {
  const { page, room, sounds, players, tick } = mount(t);
  page.receive({ ...room, version: 0, hand: null });
  assert.deepEqual(sounds, []);
  room.hand.events.push({ kind: "deal", at: room.now });
  page.receive(room);
  page.receive(room);
  assert.deepEqual(sounds, [tableTrack]);
  assert.equal(players[0].loop, true);
  assert.equal(players[0].volume, 0.31);
  tick(209);
  assert.equal(sounds.length, 1);
  tick(1);
  assert.equal(sounds.at(-1), "deal");
  assert.ok(players[0].volume < players[1].volume);
  tick(870);
  assert.deepEqual(sounds, [tableTrack, "deal", "deal", "deal"]);
  players[0].currentTime = 12.25;
  page.onHide();
  assert.ok(players.every(p => p.destroyed));
  page.active = true;
  page.receive({ ...room, now: Date.now() });
  assert.equal(sounds.at(-1), tableTrack);
  assert.equal(players.at(-1).startTime, 12.25);
  page.receive({ ...room, version: 2, hand: null });
  tick(4000);
  assert.equal(sounds.length, 5);
  assert.ok(players.every(p => p.destroyed));
});

test("轮到我轻震一次，五秒提示音配两次短震，后续不逐秒震动，按键不打断落筹声", async t => {
  const { page, room, sounds, vibrations, tick } = mount(t);
  page.receive(room);
  const next = structuredClone(room);
  next.version++;
  next.hand.turn = 1;
  next.hand.pot = 4;
  next.hand.events.push({ kind: "call", seat: 0, amount: 1, pot: 4, at: room.now - 100 });
  page.receive(next);
  page.receive(next);
  assert.deepEqual(sounds, [tableTrack, "turn", "say-call"]);
  assert.deepEqual(vibrations, ["light"]);
  page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  tick(479);
  assert.equal(sounds.at(-1), "tap");
  tick(1);
  assert.equal(sounds.at(-1), "call");
  page.api.send = async () => ({ ...next, now: Date.now() });
  await page.confirmRaise();
  assert.equal(vibrations.at(-1), "medium");
  assert.equal(sounds.filter(s => s === "call").length, 1);
  tick(24520);
  const before = vibrations.length;
  page.tick();
  page.tick();
  assert.equal(sounds.filter(s => s === "clock").length, 1);
  tick(109);
  assert.deepEqual(vibrations.slice(before), ["light"]);
  tick(1);
  assert.deepEqual(vibrations.slice(before), ["light", "light"]);
  for (let left = 4; left >= 1; left--) {
    tick(1000);
    page.tick();
    page.tick();
    page.receive({ ...next, now: Date.now() });
    assert.equal(page.data.left, left);
    assert.deepEqual(vibrations.slice(before), ["light", "light"]);
  }
  page.sync = () => {};
  tick(1000);
  page.tick();
  assert.equal(page.data.left, 0);
  assert.equal(vibrations.length, before + 2);
});

test("推送先到、校时回拨和表决恢复不重复触发，切到下一轮重新计时", t => {
  const { page, room, vibrations, tick } = mount(t);
  const send = (version, left, patch = {}) => page.receive({
    ...room, version, now: room.hand.deadline - left * 1000, hand: { ...room.hand, turn: room.me, ...patch },
  });
  send(1, 10);
  vibrations.length = 0;
  send(2, 3);
  page.tick();
  tick(110);
  send(3, 4);
  send(4, 3);
  send(5, 2, { vote: { id: 5, yes: [0], no: -1 } });
  tick(1000);
  page.tick();
  assert.deepEqual(vibrations, ["light", "light"]);
  send(6, 3);
  assert.equal(vibrations.length, 2);
  send(7, 2);
  assert.equal(vibrations.length, 2);
  send(8, 30, { round: 2 });
  tick(27000);
  page.tick();
  tick(110);
  assert.deepEqual(vibrations, Array(5).fill("light"));
});

test("旁观、后台和已换人时不震动，两个节点都遵循轮到我时震动偏好", t => {
  const storage = {};
  const { page, room, sounds, vibrations, tick } = mount(t, storage);
  page.receive(room);
  for (let i = 0; i < 5; i++) {
    tick(i ? 1000 : 25000);
    page.tick();
  }
  assert.ok(!sounds.includes("clock"));
  assert.deepEqual(vibrations, []);
  const mine = { ...room, version: 2, now: Date.now(), hand: { ...room.hand, turn: room.me, deadline: Date.now() + 6000 } };
  page.receive(mine);
  assert.deepEqual(vibrations, ["light"]);
  page.onHide();
  tick(3000);
  page.tick();
  page.active = true;
  page.tick();
  assert.equal(vibrations.length, 1);
  page.receive({ ...mine, version: 3, now: Date.now(), hand: { ...mine.hand, turn: 2 } });
  tick(1000);
  page.tick();
  assert.equal(vibrations.length, 1);
  storage.funboxInteractionPreferencesV1 = { turnReminder: true, haptics: false };
  page.receive({ ...mine, version: 4, now: Date.now() });
  assert.equal(vibrations.length, 2);
  tick(110);
  page.tick();
  assert.equal(vibrations.length, 3);
  storage.funboxInteractionPreferencesV1 = { turnReminder: false, haptics: true };
  page.receive({ ...mine, version: 5, now: Date.now(), hand: { ...mine.hand, round: 2, deadline: Date.now() + 30000 } });
  assert.equal(vibrations.length, 3);
  tick(27000);
  page.tick();
  tick(110);
  assert.equal(vibrations.length, 3);
});

test("首次收到回合已不足五秒只播紧急节奏，换人或切后台立即取消第二次震动", t => {
  const { page, room, vibrations, tick } = mount(t);
  const send = (version, turn) => page.receive({ ...room, version, now: Date.now(),
    hand: { ...room.hand, turn, deadline: Date.now() + 4500 } });
  send(1, room.me);
  send(2, 2);
  tick(120);
  assert.deepEqual(vibrations, ["light"]);
  send(3, room.me);
  page.onHide();
  tick(120);
  assert.deepEqual(vibrations, ["light", "light"]);
});

test("音乐、音效和播报分别记忆，关闭音效或切后台取消待播的落筹声", t => {
  const { page, room, players, toggle, sounds, tick } = mount(t);
  page.receive(room);
  toggle("music", false);
  assert.ok(players[0].destroyed);
  assert.deepEqual(new TableAudio().settings, { music: false, effects: true, speech: true, speaker: "female" });
  const next = structuredClone(room);
  next.version++;
  next.hand.events.push({ kind: "raise", seat: 0, amount: 2, pot: 5 });
  page.receive(next);
  toggle("effects", false);
  toggle("speech", false);
  assert.deepEqual(new TableAudio().settings, { music: false, effects: false, speech: false, speaker: "female" });
  tick(1000);
  assert.deepEqual(sounds, [tableTrack, "say-raise"]);
  toggle("music", true);
  toggle("effects", true);
  assert.deepEqual(sounds, [tableTrack, "say-raise", tableTrack, "tap"]);
  tick(500);
  page.receive({ ...next, version: 3, hand: { ...next.hand, events: [...next.hand.events, ...next.hand.events] } });
  page.onHide();
  tick(2000);
  assert.equal(sounds.length, 4);
  assert.ok(players.every(p => p.destroyed));
});

test("开麦立即停掉所有游戏声，闭麦只续播本局配乐，不能补播发牌和落筹声", t => {
  const { page, room, players, sounds, tick } = mount(t);
  const audio = page.audio;
  page.receive(room);
  audio.duck(true, false);
  audio.channels.music.currentTime = 17;
  audio.notice({ kind: "look" }, room.hand, {});
  audio.tap();
  audio.alert("clock");
  audio.notice({ kind: "raise", paid: true }, room.hand, { kind: "chips", pace: 1, lag: 0 });
  assert.deepEqual(sounds, [tableTrack, "say-look", "look", "tap", "clock", "say-raise"]);
  sounds.length = 0;
  audio.setMicActive(true);
  assert.ok(players.every(player => player.destroyed));
  audio.tap();
  audio.alert("turn");
  audio.notice({ kind: "look" }, room.hand, {});
  audio.notice({ kind: "deal" }, room.hand, { kind: "deal", pace: 1, lag: 0 });
  audio.pauseMusic();
  audio.resumeMusic();
  audio.startMusic("123456:1");
  assert.deepEqual(sounds, []);
  audio.setMicActive(false);
  tick(2000);
  assert.deepEqual(sounds, [tableTrack]);
  assert.equal(audio.channels.music.startTime, 17);
  assert.equal(audio.channels.music.volume, 0.05);
});

test("开麦期间修改偏好、换局或隐藏页面时不会意外重启音乐", t => {
  const { page, room, sounds, toggle, selectSpeaker } = mount(t);
  page.receive(room);
  const audio = page.audio;
  audio.channels.music.currentTime = 42;
  audio.setMicActive(true);
  toggle("effects", false);
  toggle("effects", true);
  toggle("music", false);
  selectSpeaker("male");
  audio.setMicActive(false);
  assert.deepEqual(sounds, [tableTrack]);
  audio.setMicActive(true);
  audio.startMusic("123456:2");
  toggle("music", true);
  assert.deepEqual(sounds, [tableTrack]);
  audio.setMicActive(false);
  assert.equal(audio.channels.music.startTime, undefined);
  audio.notice({ kind: "look" }, room.hand, {});
  assert.deepEqual(sounds, [tableTrack, tableTrack, "say-male-look", "look"]);
  assert.deepEqual(new TableAudio().settings, { music: true, effects: true, speech: true, speaker: "male" });
  audio.setMicActive(true);
  audio.setMicActive(false, false);
  audio.stop(true);
  assert.equal(sounds.length, 4);
});

test("只听时播报和音效让出音量，说话时进一步降低，离开语音后恢复", t => {
  const { page, room } = mount(t);
  const audio = page.audio;
  audio.notice({ kind: "look" }, room.hand, {});
  const { speech, board } = audio.channels;
  const normal = [speech.volume, board.volume];
  audio.duck(true, false);
  const listening = [speech.volume, board.volume];
  assert.ok(listening[0] < normal[0] && listening[1] < normal[1]);
  audio.duck(true, true);
  audio.notice({ kind: "look" }, room.hand, {});
  assert.ok(speech.volume > 0 && speech.volume < listening[0]);
  assert.ok(board.volume > 0 && board.volume < listening[1]);
  audio.duck(false, false);
  assert.deepEqual([speech.volume, board.volume], normal);
});

test("德州连续过牌、发牌和摊牌时音效照常触发，播报给上一句留足原速时长", t => {
  const { sounds, tick } = mount(t);
  const audio = new HoldemAudio();
  const hand = { number: 1, turn: 0, street: "turn", turnId: 4 };
  const end = { ...hand, turn: -1, street: "river", winners: [0], events: [{ kind: "check", auto: true }] };
  audio.observe({ roomId: "holdem", me: 0, hand: end }, { hand });
  tick(570);
  assert.deepEqual(sounds, ["check", "say-auto", "reveal", "win"]);
  tick(410);
  assert.equal(sounds.at(-1), "win");
  tick(150);
  assert.equal(sounds.at(-1), "say-river");
  tick(630);
  assert.equal(sounds.at(-1), "say-river");
  tick(200);
  assert.equal(sounds.at(-1), "say-showdown");
  audio.stop();
});

test("德州开麦不补播第二张牌和摊牌，切麦不能取消结算停乐或误停下一局", t => {
  const { sounds, tick } = mount(t);
  const audio = new HoldemAudio();
  const hand = { number: 1, turn: 0, street: "flop", turnId: 4 };
  const room = { roomId: "holdem", me: 0, hand };
  const end = { ...room, hand: { ...hand, turn: -1, street: "river", winners: [0], events: [{ kind: "call" }] } };
  audio.observe(room, { members: [] });
  assert.deepEqual(sounds, ["teahouse", "deal"]);
  audio.setMicActive(true);
  audio.observe(end, room);
  tick(1800);
  audio.setMicActive(false);
  assert.deepEqual(sounds, ["teahouse", "deal"]);
  audio.observe(room, { members: [] });
  audio.observe(end, room);
  audio.setMicActive(true);
  tick(1800);
  audio.setMicActive(false);
  assert.deepEqual(sounds.slice(2), ["teahouse", "deal", "call", "say-call"]);
  audio.setMicActive(true);
  audio.observe(room, { members: [] });
  audio.setMicActive(false);
  tick(1000);
  assert.deepEqual(sounds.slice(6), ["teahouse"]);
  audio.observe(end, room);
  audio.observe({ ...room, hand: { ...hand, number: 2 } }, end);
  tick(2000);
  assert.ok(audio.channels.music);
  audio.stop();
});

test("从更多进入对局设置切换播报音色，默认女声，切换只打断旧播报并记住选择", t => {
  const { page, room, sounds, selectSpeaker, toggle } = mount(t);
  selectSpeaker("male");
  page.receive(room);
  page.toggleMore();
  page.open({ currentTarget: { dataset: { sheet: "settings" } } });
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.audioSettings.speaker, "female");
  const audio = page.audio;
  const music = audio.channels.music;
  const speak = () => audio.notice({ kind: "look" }, room.hand, {});
  speak();
  assert.equal(sounds.at(-2), "say-look");
  const female = audio.channels.speech;
  const board = audio.channels.board;
  selectSpeaker("male");
  assert.equal(page.data.audioSettings.speaker, "male");
  assert.equal(page.data.sheet, "settings");
  assert.ok(female.destroyed);
  assert.ok(!board.destroyed && !music.destroyed);
  speak();
  assert.equal(sounds.at(-2), "say-male-look");
  toggle("speech", false);
  speak();
  assert.deepEqual(sounds.slice(-3), ["say-male-look", "look", "look"]);
  assert.deepEqual(new TableAudio().settings, { music: true, effects: true, speech: false, speaker: "male" });
  toggle("speech", true);
  selectSpeaker("female");
  speak();
  assert.equal(sounds.at(-2), "say-look");
  assert.equal(new TableAudio().settings.speaker, "female");
  assert.equal(sounds.filter(name => name === tableTrack).length, 1);
});

test("本人弃牌仍持续播放，同局中断后续播，回到房间后不再唤醒播放器", t => {
  const { page, room, players, sounds, tick } = mount(t);
  const begin = new Set(), end = new Set();
  wx.onAudioInterruptionBegin = fn => begin.add(fn);
  wx.onAudioInterruptionEnd = fn => end.add(fn);
  wx.offAudioInterruptionBegin = fn => begin.delete(fn);
  wx.offAudioInterruptionEnd = fn => end.delete(fn);
  page.receive(room);
  const music = players[0];
  const next = structuredClone(room);
  next.version++;
  next.hand.players[1].out = "弃牌";
  next.hand.events.push({ kind: "fold", seat: 1 });
  page.receive(next);
  page.receive({ version: next.version, code: room.code, now: room.now });
  assert.deepEqual(sounds, [tableTrack, "say-fold", "fold"]);
  assert.equal(begin.size, 1);
  assert.equal(end.size, 1);
  const resume = [...end][0];
  begin.forEach(fn => fn());
  music.paused = true;
  tick(1000);
  page.tick();
  assert.equal(music.paused, true);
  resume();
  assert.equal(music.paused, false);
  music.paused = true;
  tick(1000);
  page.tick();
  assert.equal(music.paused, false);
  assert.equal(players.filter(p => p.loop).length, 1);
  page.receive({ ...room, version: 3, hand: null });
  assert.ok(music.destroyed);
  assert.equal(begin.size + end.size, 0);
  resume();
  assert.equal(sounds.filter(s => s === tableTrack).length, 3);
});

test("旧版关闭音效的用户可单开播报，连续操作只读一次，扣分和胜负不重复报比牌", t => {
  const { page, room, toggle, sounds, tick } = mount(t, {
    "funbox.three-card.audio.v1": { effects: false },
  });
  page.receive(room);
  assert.equal(page.data.audioSettings.speech, false);
  toggle("speech", true);
  assert.deepEqual(new TableAudio().settings, { effects: false, speech: true, music: true, speaker: "female" });
  const seen = structuredClone(room);
  seen.version++;
  seen.hand.players[0].seen = true;
  seen.hand.events.push({ kind: "look", at: room.now, seat: 0 });
  page.receive(seen);
  page.receive(seen);
  assert.deepEqual(sounds, [tableTrack, "say-look"]);
  assert.deepEqual(page.data.banners, []);
  const next = structuredClone(seen);
  next.version++;
  next.hand.players[2].seen = true;
  next.hand.events.push({ kind: "look", at: room.now, seat: 2 });
  next.hand.events.push(...["call", "raise", "fold", "startDuel", "challenge", "duel"].map(kind =>
    ({ kind, at: room.now, seat: kind === "fold" ? 1 : 0, target: 2, amount: 1 })));
  page.receive(next);
  page.receive(next);
  tick(1200);
  tick(780);
  assert.equal(page.audio.channels.speech.playbackRate, 1);
  tick(spokenActions.raise.ms);
  tick(spokenActions.fold.ms);
  tick(420);
  tick(525);
  assert.deepEqual(sounds, [tableTrack, "say-look", "say-call", "say-raise", "say-fold", "say-compare"]);
  toggle("speech", false);
  assert.ok(!page.audio.channels.speech);
  assert.equal(page.audio.channels.music.paused, false);
});

test("自己和其他座位连续加注时，两套音色均复用同一条原速语音", t => {
  const { page, sounds, tick } = mount(t);
  const audio = page.audio;
  audio.setOption("effects", false);
  for (const speaker of ["female", "male"]) {
    audio.setOption("speaker", speaker);
    const queue = new BroadcastQueue(item => audio.notice(item, { mine: { i: 0 } }));
    queue.enqueue([0, 1, 2].map(seat => ({ kind: "raise", seat, at: Date.now(), duration: 1500 })));
    const src = audio.channels.speech.src;
    tick(1500);
    tick(975);
    assert.equal(audio.channels.speech.src, src);
    assert.equal(audio.channels.speech.playbackRate, 1);
    assert.deepEqual(sounds.slice(-3), Array(3).fill(speaker === "male" ? "say-male-raise" : "say-raise"));
    queue.stop();
  }
});

test("积压操作仍留出两套原速播报中较长一条的播放时间", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [kind, line] of Object.entries(spokenActions)) {
    // 本版播报为 96 kbps 恒定码率，每毫秒 12 字节，整文件计时包含首帧和编码填充。
    const ms = Math.max(...["say-", "say-male-"].map(prefix => {
      const data = fs.readFileSync(miniAssetSource("three-card/" + prefix + line.name + ".mp3"));
      assert.equal(data.readUInt16BE(0), 0xfff3);
      assert.equal(data[2] >> 4, 10);
      return data.length / 12;
    }));
    const played = [];
    const queue = new BroadcastQueue(item => played.push(item), () => 5000);
    queue.enqueue([{ kind, at: 1000, duration: 1200 }, { kind: "call", at: 1001, duration: 1200 }]);
    t.mock.timers.tick(ms);
    assert.equal(played.length, 1, kind);
    t.mock.timers.tick(100);
    assert.equal(played[1]?.kind, "call");
    queue.stop();
  }
});

test("喜钱音效对齐亮牌，切后台取消待播音效，返回后只看本局结果", t => {
  const { page, room, sounds, tick } = mount(t);
  page.receive(room);
  const events = [
    { kind: "bonus", seat: 2, bonus: "顺金", amount: 10 },
    { kind: "bonus", seat: 0, bonus: "AAA", amount: 40 },
  ];
  const hand = { ...room.hand, turn: -1, winners: [0], events };
  const end = { ...room, hand, records: [hand], version: 2 };
  page.receive(end);
  tick(579);
  assert.deepEqual(sounds, [tableTrack]);
  tick(1);
  assert.deepEqual(sounds, [tableTrack, "bonus"]);
  tick(1820);
  const target = { dataset: { key: page.data.banners[0].key } };
  page.onBonusEnd({ target, currentTarget: target, detail: { animationName: "bonus-show" } });
  assert.equal(page.data.banners[0].bonus, "AAA");
  page.onHide();
  page.active = true;
  page.receive(end);
  tick(4000);
  assert.equal(page.data.sheet, "result");
  assert.deepEqual(page.data.banners, []);
  assert.deepEqual(sounds, [tableTrack, "bonus"]);
});

test("关闭庆祝特效时，喜钱只显示原有的简短播报", t => {
  const { page, room, tick } = mount(t, { funboxInteractionPreferencesV1: { celebration: false } });
  page.receive(room);
  const events = [{ kind: "bonus", seat: 1, bonus: "豹子", amount: 20 }];
  const hand = { ...room.hand, turn: -1, winners: [1], events };
  page.receive({ ...room, hand, records: [hand], version: 2 });
  const [notice] = page.data.banners;
  assert.equal(notice.animated, false);
  assert.equal(notice.value, "+20 分");
  assert.equal(notice.flare, null);
  tick(3000);
  assert.equal(page.data.sheet, "result");
});

test("减少动效仍按比牌、分池、喜钱顺序响，平分底池也为本人庆祝，尊重震动偏好", t => {
  const { page, room, sounds, vibrations, tick } = mount(t, {
    funboxInteractionPreferencesV1: { haptics: false, turnReminder: false },
  });
  page.data.motionClass = "motion-reduced";
  page.receive(room);
  page.toggleMore();
  const end = structuredClone(room);
  end.version++;
  end.hand.turn = -1;
  end.hand.winners = [0, 1];
  end.hand.events = [
    { kind: "challenge", seat: 2, target: 1 },
    { kind: "duel", seat: 1, target: 2 },
    { kind: "pot" },
    { kind: "bonus", seat: 1, bonus: "AAA", amount: 40 },
  ];
  page.receive(end);
  assert.deepEqual(sounds, [tableTrack, "tap", "say-compare", "challenge"]);
  for (const ms of [1500, 2000, 1870]) tick(ms);
  assert.deepEqual(sounds.slice(-3), ["duel", "win", "bonus"]);
  assert.equal(page.data.banners[0].flare, null);
  assert.deepEqual(vibrations, []);
  assert.ok(page.audio.channels.music);
  tick(3000);
  assert.equal(page.data.sheet, "result");
  assert.ok(!page.audio.channels.music);
  page.receive(end);
  assert.ok(!page.audio.channels.music);
  page.clearRoom();
  tick(5000);
  assert.equal(sounds.length, 7);
});

test("设备不支持音频或播放器抛错时仍能发牌、换人并震动", t => {
  const { page, room, vibrations, tick } = mount(t);
  delete wx.createInnerAudioContext;
  page.receive(room);
  wx.createInnerAudioContext = () => { throw new Error("unavailable"); };
  const hand = { ...room.hand, turn: 1, events: [{ kind: "look", seat: 0 }] };
  page.receive({ ...room, version: 2, hand });
  tick(1200);
  assert.ok(page.data.hand.mine.acting);
  assert.deepEqual(vibrations, ["light"]);
});

function downloads() {
  const files = new Set(), requests = [];
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.getFileSystemManager = () => ({
    accessSync(file) { if (!files.has(file)) throw Error("missing"); },
    getFileInfo({ filePath, success }) { success({ digest: filePath.split(".").at(-2) }); },
    copyFileSync(src, dest) { files.add(dest); },
  });
  wx.downloadFile = options => requests.push(options);
  const reply = (i, path) => {
    const req = requests[i];
    req.success({ statusCode: 200, tempFilePath: path || "tmp/" + req.url.split("/").pop() });
  };
  return { files, requests, reply };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test("开麦取消所有待下载游戏声，闭麦后即便旧短音仍在有效期也不补播", async t => {
  const { page, sounds } = mount(t);
  const { requests, reply } = downloads();
  const audio = page.audio;
  audio.startMusic("test:1");
  audio.alert("turn");
  audio.play("speech", "say-look");
  audio.play("board", "deal");
  audio.tap();
  assert.equal(requests.length, 4);
  audio.setMicActive(true);
  reply(0);
  reply(1);
  await flush();
  assert.equal(requests.length, 5);
  assert.deepEqual(sounds, []);
  audio.setMicActive(false);
  reply(2);
  reply(3);
  reply(4);
  await flush();
  assert.deepEqual(sounds, [tableTrack]);
});

test("配乐校验后才播放，同局请求合并，回到牌桌复用缓存，忽略旧播放器错误", async t => {
  const { page, players, sounds } = mount(t);
  const { files, requests, reply } = downloads();
  const audio = page.audio;
  audio.startMusic("test:1");
  audio.keepMusicPlaying();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, assetUrl("three-card/lucky-streak.mp3"));
  assert.deepEqual(sounds, []);
  reply(0);
  await flush();
  const music = players[0];
  assert.equal(music.src, cachedAsset("three-card/lucky-streak.mp3"));
  assert.match(music.src, /^wxfile:\/\/usr\/.+\.mp3$/);
  assert.ok(files.has(music.src));
  page.onHide();
  assert.ok(music.destroyed);
  audio.startMusic("test:1");
  music.error();
  assert.equal(requests.length, 1);
  assert.equal(players[1].src, music.src);
  assert.equal(audio.channels.music, players[1]);
  assert.deepEqual(sounds, [tableTrack, tableTrack]);
});

test("离桌、关闭声音、短音迟到或返回错误内容时不会补播", async t => {
  const { page, sounds, tick } = mount(t);
  const { requests, reply } = downloads();
  const audio = page.audio;
  audio.startMusic("test:1");
  audio.alert("clock");
  audio.play("speech", "say-look");
  audio.play("ui", "tap");
  assert.equal(requests.length, 4);
  reply(3, "tmp/fallback.html");
  await flush();
  assert.equal(cachedAsset("three-card/tap.mp3"), "");
  tick(800);
  reply(1);
  await flush();
  page.onHide();
  reply(0);
  reply(2);
  await flush();
  assert.deepEqual(sounds, []);
  audio.startMusic("test:2");
  assert.deepEqual(sounds, [tableTrack]);
  audio.setOption("music", false);
  assert.ok(!audio.channels.music);
  page.onHide();
  for (let i = 4; i < requests.length; i++) reply(i);
  await flush();
});

test("炸金花和德州等待页分别预取本桌配乐，开局复用同一份下载", async t => {
  const { page, sounds } = mount(t, { "funbox.three-card.audio.v1": { effects: false, speech: false } });
  const { requests, reply } = downloads();
  for (const [audio, track] of [[page.audio, tableTrack], [new HoldemAudio(), "teahouse"]]) {
    const index = requests.length;
    const loading = audio.preload();
    audio.startMusic("room:1");
    assert.equal(requests.length, index + 1);
    assert.equal(requests[index].url, assetUrl("three-card/" + track + ".mp3"));
    reply(index);
    await loading;
    assert.equal(sounds.at(-1), track);
    assert.equal(requests.length, index + 1);
    audio.stop();
  }
});

test("等待页只预取开启的声音，音频最多占两个下载位置，隐藏后停止排队", async t => {
  const { page, room, sounds } = mount(t, { "funbox.three-card.audio.v1": { music: false, speech: false } });
  const { requests, reply } = downloads();
  page.receive({ ...room, hand: null });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, assetUrl("three-card/deal.mp3"));
  reply(0);
  await flush();
  assert.equal(requests.length, 3);
  assert.ok(requests.every(r => !/say-|teahouse|lucky-streak/.test(r.url)));
  page.onHide();
  reply(1);
  reply(2);
  await flush();
  assert.equal(requests.length, 3);
  assert.deepEqual(sounds, []);
});

test("切换后只预取新音色的行动和聊天播报，之前请求的女声即使及时下载也不再播放", async t => {
  const { page, room, sounds, selectSpeaker } = mount(t, {
    "funbox.three-card.audio.v1": { music: false, effects: false, speech: true },
  });
  page.receive(room);
  page.toggleMore();
  const { requests, reply } = downloads();
  const speak = () => page.audio.notice({ kind: "call" }, room.hand, {});
  speak();
  assert.equal(requests[0].url, assetUrl("three-card/say-call.mp3"));
  selectSpeaker("male");
  reply(0);
  await flush();
  assert.deepEqual(sounds, []);
  speak();
  for (let i = 1; i < requests.length; i++) {
    reply(i);
    await flush();
  }
  assert.deepEqual(sounds, ["say-male-call"]);
  assert.equal(requests.length, 33);
  assert.ok(requests.slice(1).every(r => r.url.includes("/say-male-")));
  const chats = requests.filter(r => r.url.includes("/say-male-chat-")).map(r => r.url);
  const lobby = { data: { chatPulse: { lobby: true } } };
  assert.deepEqual(chats.sort(), quick.filter(p => validPhrase(lobby, p))
    .map(p => assetUrl("three-card/say-male-chat-" + p.phraseId + ".mp3")).sort());
});

test("两套播报、聊天和牌桌 MP3 已加入在线清单，分包不带媒体文件", t => {
  const { page, sounds, players } = mount(t);
  const dir = miniAssetSource("three-card");
  const root = path.join(__dirname, "..");
  const audio = page.audio;
  audio.startMusic("123456:1");
  audio.tap();
  audio.alert("turn");
  audio.alert("clock");
  for (const kind of ["deal", "look", "fold", "call", "raise", "challenge", "duel", "pot", "bonus", "pot",
    "timeout", "proposal", "vote", "resume", "cancel"]) {
    audio.notice({ kind }, { winners: sounds.includes("pot") ? [0] : [], mine: { i: 0 } }, { kind: "" });
  }
  assert.equal(players.length, 5);
  const lobby = { data: { chatPulse: { lobby: true } } };
  const chatLines = quick.filter(p => validPhrase(lobby, p)).map(p => p.phraseId);
  assert.equal(chatLines.length, 22);
  audio.clearActions();
  for (const id of chatLines) audio.chatMessage(id, true);
  audio.setOption("speaker", "male");
  for (const id of chatLines) audio.chatMessage(id);
  for (const kind of ["look", "fold", "call", "raise", "challenge", "timeout", "proposal", "vote", "resume", "cancel"]) {
    audio.notice({ kind }, {}, {});
  }
  const files = fs.readdirSync(dir).filter(file => file.endsWith(".mp3"));
  const holdem = new HoldemAudio();
  holdem.startMusic("holdem:1");
  assert.equal(sounds.at(-1), "teahouse");
  holdem.stop();
  assert.equal(files.length, 80);
  assert.deepEqual([...new Set(sounds)].map(name => name + ".mp3").sort(), files.sort());
  for (const file of files) {
    assert.match(assetUrl("three-card/" + file), /^https:\/\/xwhub\.cn\/miniprogram\/three-card\/.+\.[a-f0-9]{40}\.mp3$/);
    const mp3 = fs.readFileSync(path.join(dir, file));
    // 24 kHz 播报使用 MPEG-2 Layer III，原有背景音乐和音效使用 MPEG-1 Layer III。
    assert.ok(mp3.length > 1024 && mp3[0] === 0xff && [0xfa, 0xf2].includes(mp3[1] & 0xfe), file);
  }
  const sub = path.join(root, "packages/three-card");
  const bytes = fs.readdirSync(sub, { recursive: true }).map(file => fs.statSync(path.join(sub, file)))
    .reduce((sum, stat) => sum + (stat.isFile() ? stat.size : 0), 0);
  assert.deepEqual(fs.readdirSync(sub, { recursive: true }).filter(file => /\.(png|jpe?g|webp|mp3)$/i.test(file)), []);
  assert.ok(bytes < 2 * 1024 * 1024, bytes);
});

test("炸金花全套快捷语可长按试听，德州扑克只播放原有的十句", t => {
  const { page, sounds } = mount(t);
  const holdem = new HoldemAudio();
  const shared = [22, 11, 9, 8, 10, 12, 19, 16, 1, 18];
  page.data.chatPulse = { lobby: true };
  for (const [audio, isHoldem] of [[page.audio, false], [holdem, true]]) {
    page.audio = audio;
    page.data.holdem = isHoldem;
    for (const speaker of ["female", "male"]) {
      audio.setOption("speaker", speaker);
      for (const [index, phrase] of quick.entries()) {
        if (!validPhrase(page, phrase)) continue;
        const { phraseId } = phrase;
        const spoken = !isHoldem || shared.includes(phraseId);
        page.peekChatItem({ currentTarget: { dataset: { type: "quick", index } } });
        assert.equal(page.data.chatPeek.phraseId, phraseId);
        assert.equal(page.data.chatPeek.spoken, spoken, phrase.text);
        sounds.length = 0;
        page.previewChatVoice();
        const name = (speaker === "male" ? "say-male-chat-" : "say-chat-") + phraseId;
        assert.deepEqual(sounds, spoken ? [name] : []);
        if (spoken) {
          const key = (isHoldem ? "holdem/" : "three-card/") + name + ".mp3";
          assert.equal(audio.channels.chatWord.src, assetUrl(key));
          assert.ok(fs.existsSync(miniAssetSource(key)));
        }
      }
    }
    audio.stop();
  }
});

test("聊天气泡音间隔至少 1.5 秒，音效、配音、开麦和行动播报各自生效", t => {
  const { page, sounds, tick } = mount(t);
  const a = page.audio;
  a.chatMessage(0, true);
  tick(1499);
  a.chatMessage(22, true);
  assert.deepEqual(sounds, ["chat-pop", "say-chat-22"]);
  tick(1);
  a.chatMessage(0, true);
  assert.equal(sounds.filter(s => s === "chat-pop").length, 2);
  a.setOption("effects", false);
  tick(1500);
  a.chatMessage(11, true);
  assert.equal(sounds.at(-1), "say-chat-11");
  assert.equal(sounds.filter(s => s === "chat-pop").length, 2);
  a.play("speech", "say-call");
  a.chatMessage(8, true);
  assert.equal(sounds.at(-1), "say-call");
  a.setOption("speech", false);
  a.chatMessage(8, false);
  assert.equal(sounds.at(-1), "say-call");
  a.setOption("speech", true);
  a.setMicActive(true);
  a.chatMessage(22, true);
  assert.equal(sounds.at(-1), "say-call");
});
