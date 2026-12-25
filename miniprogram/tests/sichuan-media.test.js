const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const seed = require("../config/asset-seed");
const online = require("../utils/online-assets");
const folder = path.resolve(__dirname, "../packages/three-card/sichuan");
const { face } = require(folder + "/tiles.wxs");
const { actions, drawAction } = require(folder + "/effects.draw");
const { cues, defaults } = require(folder + "/audio");
const read = key => fs.readFileSync(source(key));
const keys = Object.keys(seed).filter(key => key.startsWith("sichuan/"));
const numbers = Array.from({ length: 27 }, (_, i) => Math.floor(i / 9) * 10 + i % 9 + 1);
const backs = ["jade", "ice", "gold"];

test("牌桌只带代码，在线 PNG 和 MP3 都由网站构建和首启清单接管", () => {
  assert.equal(fs.existsSync(path.resolve(__dirname, "../assets/sichuan")), false);
  const assets = fs.readdirSync(source("sichuan")).filter(f => !f.startsWith(".")).map(f => "sichuan/" + f);
  assert.deepEqual(keys.slice().sort(), assets.sort());
  for (const key of keys) {
    assert.match(online.assetUrl(key), /^https:\/\/xwhub\.cn\/miniprogram\/sichuan\/[a-z0-9-]+\.[0-9a-f]{40}\.(png|mp3)$/);
  }
  for (const name of fs.readdirSync(folder)) {
    assert.match(name, /\.(js|json|wxml|wxss|wxs)$/);
    assert.doesNotMatch(fs.readFileSync(path.join(folder, name), "utf8"), /data:(image|audio)\/|;base64,/i);
  }
  const template = fs.readFileSync(path.join(folder, "tiles.wxml"), "utf8");
  assert.equal(template.match(/<fb-asset[^>]*fallback=""/g).length, 2);
  assert.match(template, /tile\.rank.*tile\.suit/);
});

test("27 张牌的四向牌河、副露、手牌、抛牌和暗杠牌背都指向正确图层，断网仍能区分花色", () => {
  const poses = ["rack", "lift", "heroL", "heroR", "down", "west", "up", "east", "meldB", "meldL", "meldT", "meldR"];
  const requested = new Set(["sichuan/turn-ink.png"]);
  for (const [tint, back] of backs.entries()) {
    requested.add("sichuan/turn" + tint + ".png");
    for (const n of numbers) {
      const row = Math.floor(n / 10);
      for (const pose of poses) {
        const tile = face(n, pose, back);
        assert.equal(tile.frames[0].body, "sichuan/" + pose.toLowerCase() + tint + ".png");
        assert.equal(tile.frames[0].ink, "sichuan/" + pose.toLowerCase() + "-ink.png");
        assert.equal(tile.rank, n % 10);
        assert.equal(tile.suit, "万筒条"[row]);
        assert.equal(tile.x, (n % 10 - 1) * 100);
        assert.equal(tile.y, row * 100);
        requested.add(tile.frames[0].body);
        requested.add(tile.frames[0].ink);
      }
      const flight = face(n, "down", back, false, true).frames;
      assert.equal(flight.length, 10);
      assert.equal(flight.at(-1).delay, 292);
      for (const p of ["east", "west", "up"]) assert.equal(face(n, p, back, false, true).frames.length, 1);
      for (const frame of flight) {
        requested.add(frame.body);
        requested.add(frame.ink);
      }
      assert.equal(face(n, "rack", back, true).tint, 2);
    }
    for (const pose of ["cap", "roof", "end", "right", "rightm1", "rightm2", "rightm3", "rightm4", "meldB", "meldL", "meldT", "meldR"]) {
      const hidden = face(0, pose, back);
      assert.equal(hidden.label, "牌背");
      assert.equal(hidden.frames[0].ink, "");
      if (pose.startsWith("right")) assert.equal(hidden.sideRack.length, 13 - Number(pose.slice(6)) * 3);
      if (["meldR", "meldL"].includes(pose)) assert.equal(hidden.frames[0].body, "sichuan/meldback" + tint + ".png");
      requested.add(hidden.frames[0].body);
    }
  }
  assert.deepEqual([...requested].sort(), keys.filter(k => k.endsWith(".png") && k !== "sichuan/entry.png").sort());
});

test("实际解码牌底和图集，逐格检查透明边缘和可见印记，翻面图与 16 帧动作对齐", () => {
  for (const key of keys.filter(k => k.endsWith(".png"))) {
    const { width, height, data } = PNG.sync.read(read(key));
    const ink = key.endsWith("-ink.png");
    const flip = key.startsWith("sichuan/turn");
    const cols = ink ? 9 : flip ? 4 : 1;
    const rows = ink ? flip ? 24 : 3 : flip ? 4 : 1;
    const w = width / cols, h = height / rows;
    assert.ok(Number.isInteger(w) && Number.isInteger(h), key);
    if (flip) assert.deepEqual([w, h], [88, 106]);
    if (ink && !flip) {
      const body = read(key.replace("-ink.png", "0.png"));
      assert.deepEqual([w, h], [body.readUInt32BE(16), body.readUInt32BE(20)], key);
    }
    for (let y = 0; y < height; y += h) {
      for (let x = 0; x < width; x += w) {
        let clear = 0, visible = 0;
        for (let j = y; j < y + h; ++j) {
          for (let i = x; i < x + w; ++i) {
            const p = 4 * (j * width + i);
            if (data[p + 3] < 8) clear++;
            if (data[p + 3] > 60 && (!ink || Math.min(data[p], data[p + 1], data[p + 2]) < 160)) visible++;
          }
        }
        assert.ok(clear && visible > (flip ? 20 : w * h * .015), key + " " + x + "," + y);
      }
    }
  }
});

test("画布有图和无图都能从四家座位播放整组动作，裁切不越界且绘制状态始终配对", () => {
  const images = {};
  for (const [name, file] of Object.entries({ rack: "rack0", rackInk: "rack-ink", cap: "cap0", turn: "turn0", turnInk: "turn-ink" })) {
    const png = read("sichuan/" + file + ".png");
    images[name] = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
  }
  const { createCanvas } = canvasFactory();
  for (const [kind, info] of Object.entries(actions)) {
    for (const art of [images, {}, { rack: images.rack, rackInk: images.rackInk }]) {
      const canvas = createCanvas(1000, 500), ctx = canvas.getContext("2d");
      const text = new Set();
      ctx.fillText = label => text.add(label);
      for (const seat of [0, 1, 2, 3]) {
        for (const t of [.06, .2, .31, .48, .69, .96]) {
          drawAction(ctx, kind, t, seat === 0 ? 1 : 29, seat, art);
          assert.equal(canvas.depth, 0, kind);
        }
      }
      assert.ok(text.has(info.title), kind);
      if (["kong", "add", "dark", "pung", "hu", "self"].includes(kind)) {
        if (art.rack) assert.ok(ctx.frames > 0, kind);
        else assert.ok(text.has("万") && text.has("条"), kind);
      }
    }
  }
});

test("明杠、暗杠、补杠保留各自音效，默认普通话女声，旧方言设置不影响报牌", () => {
  const plan = (kind, options) => cues(kind, 19, 0, { ...defaults, ...options })
    .map(x => [x.key.slice("sichuan/".length, -4), x.delay]);
  assert.deepEqual(plan("kong"), [["s-gust", 0], ["s-kong", 148], ["f-ming", 83]]);
  assert.deepEqual(plan("dark"), [["s-rain", 0], ["s-turn", 63], ["s-kong", 171], ["s-shower", 222], ["f-dark", 83]]);
  assert.deepEqual(plan("add"), [["s-draw", 0], ["s-swirl", 18], ["s-drop", 222], ["s-gust", 280], ["f-add", 83]]);
  for (const [kind, line] of Object.entries({ kong: "ming", dark: "dark", add: "add" })) {
    assert.deepEqual(plan(kind, { effects: false, lang: "川麻用语", speaker: "男声" }), [["m-" + line, 83]]);
  }
  assert.deepEqual(plan("moon", { effects: false }), [["f-moon", 92]]);
  assert.deepEqual(plan("bloom", { effects: false, speaker: "男声" }), [["m-bloom", 92]]);
  assert.deepEqual(plan("hu", { mic: true }), []);
  assert.deepEqual(plan("pung", { audioOn: false }), []);
  assert.deepEqual(plan("self", { speech: false }), [["s-draw", 0], ["s-sparks", 164]]);
  assert.deepEqual(cues("draw", 23, 3).map(c => c.channel), ["draw"], "不报对家的暗牌");
  assert.deepEqual(cues("sticker", 5, 0).map(c => c.key), ["three-card/chat-pop.mp3"]);
  assert.equal(cues("tick")[0].key, "three-card/clock.mp3");
});

test("两种普通话声线覆盖 27 张牌、所有动作和真实快捷语编号，表情不串成快捷语", () => {
  const { choicesFor, quickByTextAndSticker } = require("../packages/three-card/table/chat-choices");
  const page = { data: { sichuan: true, chatPulse: { lobby: true } } };
  const { quick, stickers } = choicesFor(page, "lobby");
  const actions = ["pung", "kong", "dark", "add", "hu", "self", "moon", "bloom", "point", "two", "three",
    "pass", "swap", "lack", "lack0", "lack1", "lack2", "play", "start", "tick", "end", "wash"];
  assert.equal(quick.length, 24);
  const requested = new Set();
  for (const speaker of ["男声", "女声"]) {
    const prefix = speaker === "女声" ? "sichuan/f-" : "sichuan/m-";
    const check = (kind, n, line) => {
      const list = cues(kind, n, 0, { ...defaults, speaker, lang: "川麻用语" });
      const expected = line ? [prefix + line + ".mp3"] : [];
      assert.deepEqual(list.filter(c => c.channel === "voice").map(c => c.key), expected, kind + " " + n);
      if (line) requested.add(expected[0]);
    };
    for (const n of numbers) {
      check("drop", n, n);
      check("draw", n, n);
    }
    for (const kind of actions) check(kind, 0, kind === "kong" ? "ming" : kind);
    for (const { phraseId, text, sticker } of quick) {
      assert.equal(quickByTextAndSticker.get(text + "#" + sticker), phraseId);
      check("chat", phraseId, "q" + phraseId);
    }
    for (const { sticker } of stickers) check("sticker", sticker);
  }
  assert.deepEqual([...requested].sort(), keys.filter(k => /^sichuan\/[fm]-/.test(k)).sort());
  for (const key of requested) {
    if (key.startsWith("sichuan/f-")) assert.notEqual(seed[key], seed[key.replace("/f-", "/m-")], key);
  }
});

test("所有录音为完整 MP3，音频头登记的长度和实际文件相符", () => {
  for (const name of keys.filter(key => key.endsWith(".mp3"))) {
    const data = read(name);
    assert.equal(data.toString("ascii", 0, 3), "ID3", name);
    const start = 10 + data.subarray(6, 10).reduce((v, b) => v * 128 + b, 0);
    const audio = data.subarray(start);
    assert.equal(audio.readUInt16BE(0) & 0xfff6, 0xfff2, name);
    const header = Math.max(audio.indexOf("Xing"), audio.indexOf("Info"));
    assert.ok(header > 0 && header < 128, name);
    assert.equal(audio.readUInt32BE(header + 12), audio.length, name);
  }
});

test("快捷消息不打断正在下载或播放的报牌，仍有消息提示音", t => {
  global.wx = { createInnerAudioContext() {} };
  t.after(() => { delete global.wx; });
  const audio = new (require(folder + "/audio").TableAudio)();
  const prepared = [];
  audio.prepare = cue => prepared.push(cue.key);
  audio.pending.add({ channel: "voice" });
  audio.play("chat", 8);
  assert.equal(audio.pending.size, 1);
  audio.pending.clear();
  audio.active.set("voice", {});
  audio.play("chat", 8);
  assert.ok(audio.active.has("voice"));
  assert.deepEqual(prepared, ["three-card/chat-pop.mp3", "three-card/chat-pop.mp3"]);
});

test("重复 canplay、后台切换、关闭音量与旧下载回调都不能重播牌声", async t => {
  const id = require.resolve(folder + "/audio");
  const players = [];
  let finish;
  t.mock.method(online, "currentCachedAsset", () => "");
  t.mock.method(online, "loadAsset", key => new Promise(resolve => { finish = () => resolve("wxfile://usr/" + key); }));
  global.wx = { createInnerAudioContext() {
    const player = {
      plays: 0, play() { this.plays++; }, stop() {}, destroy() { this.destroyed = true; },
      onCanplay(callback) { this.ready = callback; }, onError(callback) { this.error = callback; },
    };
    players.push(player);
    return player;
  } };
  delete require.cache[id];
  const audio = new (require(id).TableAudio)();
  t.after(() => { audio.stop(); delete require.cache[id]; delete global.wx; });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  audio.play("pick");
  audio.stop();
  finish();
  await settle();
  assert.equal(players.length, 0);
  audio.play("pick");
  finish();
  await settle();
  players[0].ready();
  players[0].ready();
  assert.equal(players[0].plays, 1);
  audio.play("pick");
  const late = finish;
  audio.configure({ clipVol: 0 });
  assert.ok(players[0].destroyed);
  late();
  await settle();
  assert.equal(players.length, 1);
});

test("隐藏的暗杠只画背面，清空缓存后不显示臆测的数字", () => {
  const canvas = canvasFactory().createCanvas(), ctx = canvas.getContext("2d");
  const words = new Set();
  ctx.fillText = label => words.add(label);
  drawAction(ctx, "dark", .55, 0, 3, {});
  assert.deepEqual([...words], ["暗杠"]);
});

test("新动作、退到后台和离桌都会取消上一段动画，关闭动态效果仍有文字提示", async t => {
  const id = require.resolve(folder + "/effects");
  let definition;
  global.Component = conf => { definition = conf; };
  global.wx = {};
  t.mock.method(online, "loadAsset", async () => "");
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  delete require.cache[id];
  require(id);
  t.after(() => { delete global.Component; delete global.wx; delete require.cache[id]; });
  const canvas = canvasFactory().createCanvas();
  const ctx = canvas.getContext("2d");
  const labels = new Set(), frames = [];
  ctx.fillText = title => labels.add(title);
  canvas.requestAnimationFrame = fn => frames.push(fn);
  canvas.cancelAnimationFrame = () => {};
  const component = {
    ...definition.methods, data: { ...definition.data, back: "jade" },
    createSelectorQuery() {
      return { select() { return this; }, fields() { return this; }, exec(cb) { cb([{ node: canvas, width: 720 }]); } };
    },
    setData(change) { Object.assign(this.data, change); },
  };
  definition.lifetimes.attached.call(component);
  definition.lifetimes.ready.call(component);
  await new Promise(resolve => setImmediate(resolve));
  component.play("pung", 19, 2);
  component.play("self", 21, 0);
  now += 380;
  frames.shift()();
  frames.shift()();
  assert.equal(labels.has("碰"), false);
  assert.ok(labels.has("自摸"));
  definition.pageLifetimes.hide.call(component);
  frames.shift()();
  assert.equal(frames.length, 0);
  definition.pageLifetimes.show.call(component);
  component.data.reduceMotion = true;
  component.play("hu", 23, 3);
  assert.equal(component.data.label, "胡");
  component.play("point", 23, 3);
  assert.equal(component.data.label, "点杠花 · 杠后补牌 · 点杠方付分");
  component.stop();
  assert.equal(component.data.label, "");
  definition.lifetimes.detached.call(component);
  assert.equal(component.canvas, null);
});
