const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
require("./helpers/native-controller.cjs");
const assets = require("../utils/online-assets");
const track = "sichuan/teahouse.mp3";
const preferences = "funbox.sichuan.preferences.1";
const settle = () => new Promise(resolve => setImmediate(resolve));
const members = ["甲", "乙", "丙", "丁"].map((name, i) => ({ name, id: i + 1, ready: true }));
const lobby = () => ({ me: 0, members, title: "茶馆", code: "123456", now: Date.now(), version: 1 });
const table = () => ({
  ...lobby(), hand: { number: 1, turn: 1, players: members },
  table: {
    number: 1, turn: 1, players: members.map(() => ({ count: 4, lack: 0 })),
    hand: [2, 3, 4, 5], net: [0, 0, 0, 0], phase: "discard", actions: [], actionId: 1,
  },
});

// 走真实页面和房间状态机，只替换下载、原生播放器和与音频无关的网络服务。
function setup(t, saved, load = async () => "wxfile://usr/teahouse.mp3") {
  const storage = { [preferences]: saved }, players = [], requests = [], events = {};
  let page;
  global.wx = {
    getStorageSync: key => storage[key] || "",
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: key => { delete storage[key]; },
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 760 }),
    createInnerAudioContext(options) {
      const player = {
        options, plays: 0, play() { this.plays++; }, onError(cb) { this.error = cb; },
        stop() { this.stopped = true; }, destroy() { this.destroyed = true; },
      };
      players.push(player);
      return player;
    },
  };
  for (const name of ["AudioInterruptionBegin", "AudioInterruptionEnd", "NetworkStatusChange"]) {
    wx["on" + name] = fn => {
      assert.ok(!events[name], "不能重复监听 " + name);
      events[name] = fn;
    };
    wx["off" + name] = fn => {
      assert.equal(events[name], fn);
      delete events[name];
    };
  }
  t.mock.method(assets, "subscribeAssets", fn => {
    events.update = fn;
    return () => { delete events.update; };
  });
  t.mock.method(assets, "loadAsset", key => {
    requests.push(key);
    return load();
  });
  require("../utils/theme").bindPageTheme = () => () => {};
  require("../packages/three-card/table/art").watchTableArt = () => () => {};
  global.Page = def => { page = def; };
  const id = require.resolve("../packages/three-card/sichuan/index");
  delete require.cache[id];
  delete require.cache[require.resolve("../packages/three-card/sichuan/audio")];
  require(id);
  delete global.Page;
  page.setData = (patch, done) => { Object.assign(page.data, patch); done?.(); };
  page._tplRuntime = { live: () => true };
  page.subscribe = page.sync = () => {};
  page.onLoad({});
  page.onShow();
  t.after(() => { page.onUnload(); delete global.wx; });
  const set = (key, value) => page.preference({ currentTarget: { dataset: { key } }, detail: { value } });
  return { page, players, requests, events, storage, set };
}

test("入口不下载，候场、开局和回房使用同一首低音量配乐，总结算即释放", async t => {
  const { page, players, requests, events } = setup(t);
  assert.deepEqual(requests, []);
  assert.equal(page.data.settings.speaker, "女声");
  page.receive(lobby());
  await settle();
  const [player] = players;
  assert.equal(player.loop, true);
  assert.equal(player.options.useWebAudioImplement, false);
  assert.equal(player.src, "wxfile://usr/teahouse.mp3");
  assert.equal(player.volume, .2);
  page.receive(table());
  page.receive(table());
  page.receive(lobby());
  events.update();
  await settle();
  assert.deepEqual(requests, [track]);
  assert.equal(player.plays, 1);
  assert.ok(!player.stopped);
  page.receive({ ...lobby(), final: { rows: [] } });
  assert.equal(page.data.mode, "final");
  assert.ok(player.stopped && player.destroyed);
  assert.deepEqual(events, {});
});

test("旧用户保留男声，候场速发只报一次，切换声线可试听，进入牌桌立即释放", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sheet = fs.readFileSync(require.resolve("../packages/three-card/sichuan/sheets.wxml"), "utf8");
  assert.match(sheet, /普通话[\s\S]*'女声','男声'/);
  assert.doesNotMatch(sheet, /川麻用语|标准用语|data-key="lang"/);
  const { page, players, storage, requests, set } = setup(t, { music: false, speaker: "男声", lang: "川麻用语" });
  assert.equal(page.data.settings.speaker, "男声");
  assert.ok(!("lang" in page.data.settings));
  page.receive({ ...lobby(), chatEnabled: true });
  const message = { id: 1, seat: 1, at: Date.now(), text: "好牌！", quickSticker: 3 };
  const heartbeat = { version: 1, now: Date.now(), messages: [message] };
  page.receive(heartbeat);
  page.receive(heartbeat);
  await settle();
  t.mock.timers.tick(100);
  assert.deepEqual(requests, ["three-card/chat-pop.mp3", "sichuan/m-q8.mp3"]);
  assert.deepEqual(players.map(p => p.plays), [1, 1]);
  set("speaker", "女声");
  await settle();
  assert.equal(requests.at(-1), "sichuan/f-21.mp3");
  assert.equal(storage[preferences].speaker, "女声");
  assert.ok(!("lang" in storage[preferences]));
  assert.ok(players[0].destroyed && players[1].destroyed && !players[2].destroyed);
  page.receive(table());
  assert.ok(players[2].destroyed);
});

test("三人同时胡牌和点杠花触发专用播报，同一动作刷新不重播", t => {
  const { page } = setup(t, { music: false });
  const events = [];
  page.play = kind => events.push(kind);
  const room = table();
  page.receive(room);
  const update = (id, kind, winners, point = false) => {
    const players = room.table.players.map((p, i) =>
      winners.includes(i) ? { ...p, won: { pat: { direct: kind === "bloom", point } } } : p);
    const event = { id, kind, winners, i: winners[0], n: 3, from: 0 };
    const state = { ...room, table: { ...room.table, actionId: id, event, players } };
    page.receive(state);
    page.receive(state);
  };
  update(2, "two", [1, 2]);
  update(3, "two", [1, 2, 3]);
  update(4, "bloom", [1]);
  update(5, "bloom", [1], true);
  assert.deepEqual(events.slice(1), ["two", "three", "bloom", "point"]);
});

test("当前玩家定缺后提示出牌，流局与有人胡牌的结算分开，离房不再补播", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { page } = setup(t, { music: false });
  const events = [];
  page.play = kind => events.push(kind);
  const room = table();
  page.receive({ ...room, table: { ...room.table, phase: "lack", actions: ["lack"], suggest: [1] } });
  const opening = { ...room, table: { ...room.table, actionId: 2, turn: 0, actions: ["discard"],
    event: { id: 2, kind: "lack" } } };
  page.receive(opening);
  t.mock.timers.tick(500);
  assert.equal(events.at(-1), "lack");
  page.receive(opening);
  t.mock.timers.tick(800);
  assert.equal(events.at(-1), "play");
  const done = { ...room, table: { ...room.table, turn: -1, actionId: 3, done: true, reason: "牌墙已空" } };
  page.receive(done);
  t.mock.timers.tick(3000);
  assert.equal(events.at(-1), "wash");
  page.receive(room);
  page.receive({ ...done, table: { ...done.table, reason: "三家已胡" } });
  t.mock.timers.tick(3000);
  assert.equal(events.at(-1), "end");
  page.receive(room);
  page.receive(done);
  page.resetRoom();
  const count = events.length;
  t.mock.timers.tick(3000);
  assert.equal(events.length, count);
});

test("过自摸不会再报同一张牌，另一回合再次摸到同一张仍会报牌", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { page } = setup(t, { music: false });
  const events = [];
  page.play = (kind, n) => { if (kind === "draw") events.push(n); };
  const room = table();
  page.receive(room);
  const hu = { ...room.table, turn: 0, drawn: 5, phase: "hu", actions: ["win", "pass"],
    win: { gain: 6, fan: 2, text: "门清" }, actionId: 2, event: { id: 2, kind: "discard", i: 3, n: 4 } };
  page.receive({ ...room, table: hu });
  t.mock.timers.tick(1500);
  page.receive({ ...room, table: { ...hu, phase: "discard", actions: ["discard"], actionId: 3 } });
  t.mock.timers.tick(1500);
  assert.deepEqual(events, [5]);
  page.receive({ ...room, table: { ...hu, actionId: 7, event: { ...hu.event, id: 7 } } });
  t.mock.timers.tick(1500);
  assert.deepEqual(events, [5, 5]);
});

test("兼容旧静音设置，独立记住开关和音量，音乐调整不打断牌声或播报", async t => {
  const markup = file => fs.readFileSync(require.resolve("../packages/three-card/" + file + ".wxml"), "utf8");
  assert.match(markup("table/lobby"), /<button[^>]*sc-music-entry[\s\S]*?bindtap="open" data-sheet="settings"/);
  assert.match(markup("sichuan/index"), /class="sc-sound" bindtap="open" data-sheet="settings"/);
  assert.match(markup("sichuan/sheets"), /<slider value="{{settings.musicVol}}" data-key="musicVol"[^>]*bindchange="preference"/);
  const { page, players, requests, storage, set } = setup(t, { audioOn: false, clipVol: 42 });
  page.receive(lobby());
  assert.deepEqual(requests, []);
  assert.ok(page.data.toggles.some(item => item.key === "music"));
  set("audioOn", true);
  await settle();
  const fx = [];
  page.fx = () => ({ configure: opts => fx.push(opts), stop() {} });
  set("musicVol", 36);
  assert.equal(players[0].volume, .36);
  set("musicVol", 0);
  assert.ok(players[0].destroyed);
  set("musicVol", 26);
  await settle();
  assert.equal(players[1].volume, .26);
  page.preference({ currentTarget: { dataset: { key: "music", value: false } } });
  assert.ok(players[1].destroyed);
  assert.equal(fx.length, 0);
  set("audioOn", false);
  set("audioOn", true);
  await settle();
  assert.equal(players.length, 2);
  assert.equal(storage[preferences].music, false);
  assert.equal(storage[preferences].musicVol, 26);
  assert.equal(storage[preferences].clipVol, 42);
  set("music", true);
  await settle();
  set("effects", false);
  set("speech", false);
  assert.equal(players[2].volume, .26);
  assert.ok(!players[2].stopped);
  set("audioOn", false);
  assert.ok(players[2].destroyed);
  assert.equal(storage[preferences].music, true);
});

test("语聊时压低音乐，麦克风与微信中断都结束才接续，切回前台恢复进度", async t => {
  const { page, players, events } = setup(t);
  page.receive(table());
  await settle();
  const [first] = players;
  page.audio.duck(true, false);
  const listening = first.volume;
  page.audio.duck(true, true);
  assert.ok(first.volume > 0 && first.volume < listening && listening < .2);
  first.currentTime = 13;
  page.audio.setMicActive(true);
  assert.ok(first.destroyed);
  events.AudioInterruptionBegin();
  page.audio.setMicActive(false, true);
  await settle();
  assert.equal(players.length, 1);
  events.AudioInterruptionEnd();
  await settle();
  assert.equal(players[1].startTime, 13);
  page.audio.duck(false);
  assert.equal(players[1].volume, .2);
  players[1].currentTime = 21;
  events.AudioInterruptionBegin();
  assert.ok(players[1].destroyed);
  page.audio.setMicActive(true);
  events.AudioInterruptionEnd();
  await settle();
  assert.equal(players.length, 2);
  page.audio.setMicActive(false);
  await settle();
  assert.equal(players[2].startTime, 21);
  players[2].currentTime = 31;
  page.onHide();
  assert.ok(players[2].destroyed);
  assert.deepEqual(events, {});
  page.onShow();
  await settle();
  assert.equal(players[3].startTime, 31);
  page.onUnload();
  assert.ok(players[3].destroyed);
  assert.deepEqual(events, {});
});

test("慢下载不挡开局，关闭、切页与退出后旧回调不会串房或打断新播放器", async t => {
  const downloads = [];
  const { page, players, set } = setup(t, {}, () => new Promise((resolve, reject) => downloads.push({ resolve, reject })));
  page.receive(lobby());
  page.receive(table());
  assert.equal(page.data.mode, "table");
  assert.equal(downloads.length, 1);
  set("music", false);
  set("music", true);
  page.onHide();
  page.onShow();
  page.resetRoom();
  page.receive({ ...lobby(), code: "654321" });
  assert.equal(downloads.length, 4);
  downloads[3].resolve("new");
  await settle();
  downloads[0].resolve("muted");
  downloads[1].reject(new Error("offline"));
  downloads[2].resolve("old room");
  await settle();
  assert.equal(players.length, 1);
  assert.equal(players[0].src, "new");
  assert.ok(!players[0].destroyed);
  page.resetRoom();
  assert.ok(players[0].destroyed);
});

test("清单更新后只使用最新下载，旧资源回调不会切断当前配乐", async t => {
  let version = "one";
  const downloads = [];
  const { page, players, events } = setup(t, {}, () => new Promise(resolve => downloads.push(resolve)));
  t.mock.method(assets, "assetUrl", () => version);
  page.receive(lobby());
  version = "two";
  events.update();
  downloads[0]("old");
  downloads[1]("new");
  await settle();
  assert.deepEqual(players.map(p => p.src), ["new"]);
  version = "three";
  events.update();
  downloads[2]("latest");
  await settle();
  assert.ok(players[0].destroyed);
  players[0].error();
  assert.equal(players[1].src, "latest");
  assert.ok(!players[1].destroyed);
});

test("首次下载失败只自动重试一次，联网和手动开启可重试，退出会撤销重试", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let path = "";
  const { page, players, requests, events, set } = setup(t, {}, async () => path);
  page.receive(lobby());
  await settle();
  t.mock.timers.tick(3000);
  await settle();
  t.mock.timers.tick(30000);
  await settle();
  assert.deepEqual(requests, [track, track]);
  path = "verified";
  events.NetworkStatusChange({ isConnected: true });
  await settle();
  players[0].error();
  assert.ok(players[0].destroyed);
  set("music", false);
  set("music", true);
  await settle();
  players[0].error();
  assert.ok(!players[1].destroyed);
  players[1].error();
  page.resetRoom();
  t.mock.timers.tick(3000);
  await settle();
  assert.equal(requests.length, 4);
  assert.deepEqual(events, {});
});
