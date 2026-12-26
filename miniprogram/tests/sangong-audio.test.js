const test = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/native-controller.cjs");
const assets = require("../utils/online-assets");
const { dealDuration } = require("../packages/three-card/sangong/dealing");
const { quick } = require("../packages/three-card/table/chat-choices");
const storageKey = "funbox.sangong.audio.v1";
const track = "sangong/lounge.mp3";
const flush = () => new Promise((resolve) => setImmediate(resolve));
const local = (key) => "wxfile://usr/" + key;
const members = ["青", "岚", "雪"].map((name, id) => ({ name, id: id + 1, ready: true }));
const lobby = () => ({
  code: "638292",
  version: 1,
  now: Date.now(),
  members,
  me: 1,
  limit: 6,
  cap: 20,
  title: "测试",
  records: [],
  sangong: { bank: "nine", timed: true, xMode: "eight", xs: [2, 3, 4, 5, 5, 6] },
});
function table(phase = "bet", me = 1) {
  const r = { ...lobby(), me, version: 2 };
  r.hand = {
    number: 1,
    starter: 0,
    turn: 0,
    deadline: r.now + 30000,
    sangong: { ...r.sangong, phase, startVersion: 2, dealAt: r.now, revealAt: r.now + dealDuration(3) },
    players: members.map((p, i) => ({ ...p, paid: i && phase !== "bet" ? 15 : 0, seen: false })),
  };
  return r;
}

// 驱动实际的页面和亮牌状态机，仅替换网络、资源缓存与微信播放器。
function mount(t, options = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const storage = {
    [storageKey]: options.saved,
    "funbox.three-card.audio.v1": { speaker: "male", music: false },
  };
  const events = {},
    played = [],
    players = [],
    requests = [],
    prompts = [];
  global.wx = {
    getStorageSync: (key) => storage[key] || "",
    setStorageSync: (key, value) => {
      storage[key] = value;
    },
    removeStorageSync: (key) => {
      delete storage[key];
    },
    showToast: ({ title }) => prompts.push(title),
    downloadFile() {},
    createInnerAudioContext(options) {
      const player = {
        options,
        onEnded(fn) {
          this.end = fn;
        },
        onError(fn) {
          this.error = fn;
        },
        play() {
          this.paused = false;
          played.push(this.src.split("/").pop().slice(0, -4));
        },
        stop() {
          this.paused = true;
        },
        destroy() {
          this.destroyed = true;
        },
      };
      players.push(player);
      return player;
    },
  };
  for (const key of ["NetworkStatusChange", "AudioInterruptionBegin", "AudioInterruptionEnd"]) {
    wx["on" + key] = (fn) => {
      assert.ok(!events[key]);
      events[key] = fn;
    };
    wx["off" + key] = (fn) => {
      assert.equal(events[key], fn);
      delete events[key];
    };
  }
  t.mock.method(assets, "subscribeAssets", (fn) => {
    events.update = fn;
    return () => {
      delete events.update;
    };
  });
  t.mock.method(assets, "currentCachedAsset", (key) => (options.load ? "" : local(key)));
  t.mock.method(assets, "loadAsset", async (key) => {
    requests.push(key);
    return options.load ? options.load(key) : local(key);
  });
  for (const module of ["table/audio", "sangong/audio", "sangong/session", "sangong/index"]) {
    delete require.cache[require.resolve("../packages/three-card/" + module)];
  }
  let page;
  global.Page = (def) => {
    page = def;
  };
  require("../packages/three-card/sangong/index");
  delete global.Page;
  Object.assign(page, {
    active: true,
    api: { current: () => true },
    _tplRuntime: { live: () => true },
    subscribe() {},
    remember() {},
    setData(patch, done) {
      for (const [path, value] of Object.entries(patch)) {
        const names = path.split("."),
          name = names.pop();
        names.reduce((obj, k) => obj[k], this.data)[name] = value;
      }
      done?.();
    },
  });
  page.onLoad();
  t.after(() => {
    page.onUnload();
    delete global.wx;
  });
  const tick = (ms) => {
    while (ms > 0) {
      const n = Math.min(50, ms);
      t.mock.timers.tick(n);
      ms -= n;
    }
  };
  const set = (key, value) => page.soundSwitch({ currentTarget: { dataset: { key } }, detail: { value } });
  const choose = (voice) => page.voicePick({ currentTarget: { dataset: { voice } } });
  return { page, audio: page.audio, tick, events, played, players, requests, prompts, storage, choose, set };
}

test("比三公配乐仅在房内循环，换局不断，播报及语聊降低音量，麦克风、后台和结算让出声道", (t) => {
  const { page, audio, played, events, requests } = mount(t);
  assert.deepEqual(requests, []);
  assert.deepEqual(page.data.audioSettings, { music: true, effects: true, speech: true, speaker: "female" });
  page.receive(lobby());
  const music = audio.channels.music;
  assert.ok(music.loop && !music.options.useWebAudioImplement);
  assert.equal(music.src, local(track));
  assert.equal(music.volume, 0.18);
  page.receive(table());
  page.receive(table());
  assert.deepEqual(played, ["lounge", "s-ready", "f-bet"]);
  assert.equal(music.volume, 0.086);
  audio.channels.speech.end();
  assert.equal(music.volume, 0.18);
  audio.duck(true, true);
  assert.equal(music.volume, 0.015);
  audio.duck(false, false);
  music.currentTime = 17;
  audio.setMicActive(true);
  assert.ok(music.destroyed);
  audio.tap();
  audio.chatMessage(8);
  assert.equal(played.length, 3);
  audio.setMicActive(false);
  assert.equal(audio.channels.music.startTime, 17);
  events.AudioInterruptionBegin();
  assert.deepEqual(audio.channels, {});
  events.AudioInterruptionEnd();
  audio.channels.music.currentTime = 24;
  page.onHide();
  assert.deepEqual(events, {});
  page.active = true;
  page.receive(table());
  assert.equal(audio.channels.music.startTime, 24);
  assert.equal(played.at(-1), "lounge");
  page.receive({ ...lobby(), version: 4, final: { rows: [], cents: 100 } });
  assert.equal(played.at(-1), "f-finish");
  assert.deepEqual(events, {});
  assert.ok(!audio.channels.music);
});

test("等候页切换男声后可试听整局，收起立即停，三项声音开关互相独立", (t) => {
  const { page, played, audio, tick, choose, storage, prompts, set } = mount(t);
  page.receive(lobby());
  page.openSheet("settings");
  choose("male");
  assert.equal(played.at(-1), "m-show");
  assert.equal(storage[storageKey].speaker, "male");
  assert.equal(storage["funbox.three-card.audio.v1"].music, false);
  page.listen();
  assert.equal(page.data.audioTesting, true);
  tick(6270);
  assert.equal(page.data.audioTesting, false);
  assert.deepEqual(played.slice(-11), [
    "m-bet",
    "s-bet",
    "m-deal",
    "s-deal",
    "s-deal",
    "s-deal",
    "m-show",
    "s-flip",
    "s-boom",
    "m-boom",
    "s-collect",
  ]);
  page.listen();
  tick(100);
  page.dismiss();
  const n = played.length;
  tick(7000);
  assert.equal(played.length, n);
  assert.ok(!page.data.audioTesting);
  page.openSheet("settings");
  set("speech", false);
  page.listen();
  tick(6300);
  assert.ok(played.slice(n + 1).every((name) => name.startsWith("s-")));
  set("music", false);
  assert.ok(!audio.channels.music);
  set("effects", false);
  page.listen();
  assert.equal(prompts.at(-1), "请先开启一种声音");
  set("speech", true);
  assert.equal(played.at(-1), "m-bet");
  assert.deepEqual(storage[storageKey], { speaker: "male", music: false, effects: false, speech: true });
  set("effects", true);
  assert.equal(played.at(-1), "s-bet");
});

test("六人桌每三张及发给自己时播放发牌声，首两圈紧凑、末圈渐缓", (t) => {
  const { audio, page, tick, played } = mount(t);
  page.data.me = 2;
  audio.notice({ kind: "deal" }, { starter: 3, players: Array(6) }, { pace: 1, lag: 0 });
  const beeps = () => played.filter((s) => s === "s-deal").length;
  let previous = 0;
  for (const [i, at] of [170, 281, 503, 940, 1059, 1297, 1840, 2020, 2380].entries()) {
    tick(at - previous - 1);
    assert.equal(beeps(), i);
    tick(1);
    assert.equal(beeps(), i + 1);
    previous = at;
  }
  tick(1000);
  assert.equal(beeps(), 9);
});

test("减弱动画重连只播剩余圈的发牌声，与静态牌面出现时间一致", (t) => {
  const { audio, page, tick, played } = mount(t);
  page.data.dealFx = { quiet: true };
  audio.notice({ kind: "deal" }, { starter: 3, players: Array(6) }, { pace: 1, lag: 1300 });
  tick(539);
  assert.deepEqual(played, []);
  tick(1);
  assert.deepEqual(played, ["s-deal"]);
  tick(2000);
  assert.deepEqual(played, ["s-deal"]);
});

test("押注落桌后从庄家发三圈，重收不重播，按亮牌、结算补帧与收筹时间触发", (t) => {
  const { page, played, tick } = mount(t, { saved: { speaker: "male" } });
  page.receive(table("bet", 0));
  assert.equal(played.at(-1), "m-bank");
  const deal = table("reveal", 0);
  page.receive(deal);
  page.receive(structuredClone(deal));
  tick(370);
  assert.ok(!played.includes("s-bet"));
  tick(dealDuration(3) - 370);
  assert.deepEqual(played.slice(-7), ["s-bet", "s-bet", "m-deal", "s-deal", "s-deal", "s-deal", "m-show"]);
  assert.ok(page.data.canReveal);
  const reveal = structuredClone(deal);
  reveal.now = Date.now();
  Object.assign(reveal.hand.players[0], { seen: true, cards: [1, 14, 27], kind: "333", fx: "boom" });
  page.receive(reveal);
  tick(390);
  assert.equal(played.at(-1), "s-flip");
  const done = structuredClone(reveal);
  done.now = Date.now();
  done.hand.sangong.phase = "done";
  done.hand.turn = -1;
  done.hand.players[0].net = 180;
  for (const i of [1, 2])
    Object.assign(done.hand.players[i], { seen: true, cards: [0, 4, 26], net: -90, kind: "8点" });
  page.receive(done);
  tick(1600);
  assert.deepEqual(played.slice(-4), ["s-flip", "s-boom", "m-boom", "s-collect"]);
  assert.equal(played.filter((name) => name === "m-boom").length, 1);
  page.skipReveal();
  assert.ok(!page.audio.channels.speech);
});

test("普通点数、单双公、各档大牌、全部 22 句快捷语按实际声线匹配，快捷语不截断报牌", (t) => {
  const { audio, played, tick } = mount(t);
  const check = (label, fx, line, detail = "") => {
    audio.reveal({ quiet: true, label, fx, detail, flare: { flights: [] } });
    tick(40);
    assert.equal(played.at(-1), "f-" + line);
  };
  for (let i = 0; i < 10; i++) {
    const n = "零一二三四五六七八九"[i];
    check(i < 9 ? i + "点" : "九点", i < 9 ? "" : "nine", i < 9 ? "p" + i : "nine");
    for (const [prefix, key] of [
      ["单公", "a"],
      ["双公", "b"],
    ]) {
      check(i < 9 ? prefix + n : "九点", i < 9 ? "" : "nine", key + i, i < 9 ? "" : prefix + n);
    }
  }
  for (const fx of ["mixed", "small", "big", "boom"]) check("", fx, fx);
  audio.chatMessage(1, true);
  assert.equal(played.at(-1), "chat-pop");
  audio.channels.speech.end();
  const phrases = quick.filter((item) => item.game !== "holdem");
  assert.equal(phrases.length, 22);
  for (const { phraseId } of phrases) {
    audio.chatMessage(phraseId);
    assert.equal(played.at(-1), "f-q" + phraseId);
  }
});

test("断网重连重试音乐，迟到的提示和离房后的异步下载不会补播", async (t) => {
  let online = false,
    unblock;
  const wait = new Promise((resolve) => {
    unblock = resolve;
  });
  const { audio, page, events, played, tick } = mount(t, {
    load: (key) => (!online ? "" : key === track ? local(track) : wait.then(() => local(key))),
  });
  page.receive(lobby());
  await flush();
  assert.deepEqual(played, []);
  online = true;
  events.NetworkStatusChange({ isConnected: true });
  await flush();
  assert.deepEqual(played, ["lounge"]);
  audio.chatMessage(1);
  tick(1000);
  unblock();
  await flush();
  assert.deepEqual(played, ["lounge"]);
  page.listen();
  page.resetSession();
  await flush();
  tick(7000);
  assert.deepEqual(played, ["lounge"]);
  assert.deepEqual(events, {});
});

test("押注剩五秒提醒与续局邀请只报一次，普通牌提前亮牌后结算有赢分和收筹声", (t) => {
  const { page, played, tick } = mount(t);
  const bet = table();
  bet.hand.deadline = Date.now() + 5500;
  page.receive(bet);
  tick(600);
  page.tick();
  page.tick();
  assert.equal(played.filter((name) => name === "f-hurry").length, 1);
  const deal = table("reveal");
  deal.hand.sangong.revealAt = Date.now();
  deal.hand.deadline = Date.now() + 5000;
  page.receive(deal);
  page.tick();
  assert.equal(played.filter((name) => name === "f-hurry").length, 1);
  const own = structuredClone(deal);
  own.now = Date.now();
  Object.assign(own.hand.players[1], { seen: true, cards: [0, 13, 28], kind: "8点" });
  page.receive(own);
  tick(620);
  assert.equal(played.at(-1), "f-p8");
  const end = structuredClone(own);
  end.now = Date.now();
  end.hand.sangong.phase = "done";
  end.hand.turn = -1;
  end.hand.deadline = 0;
  end.hand.players[1].net = 30;
  Object.assign(end.hand.players[0], { seen: true, cards: [1, 14, 38], kind: "7点", net: -15 });
  Object.assign(end.hand.players[2], { seen: true, cards: [12, 25, 2], kind: "6点", net: -15 });
  page.receive(end);
  tick(650);
  assert.deepEqual(played.slice(-3), ["s-flip", "f-p8", "s-collect"]);
  tick(350);
  assert.equal(played.at(-1), "s-win");
  const invite = { ...end, rematch: { id: 7, deadline: Date.now() + 30000, yes: [0] } };
  page.receive(invite);
  page.receive(structuredClone(invite));
  assert.equal(played.filter((name) => name === "f-next").length, 1);
});
