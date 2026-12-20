require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");

function setup(t, n = 3) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 100000 });
  let page, invalidate;
  const calls = [], notices = [];
  global.wx = {
    getStorageSync: () => "", setStorageSync() {}, removeStorageSync() {},
    showToast: ({ title }) => notices.push(title),
  };
  global.Page = d => { page = d; };
  const file = require.resolve("../packages/three-card/table/index");
  delete require.cache[file];
  require(file);
  const members = Array.from({ length: n }, (_, i) => ({ id: i + 1, name: "牌友" + i, ready: true, avatar: i }));
  const players = members.map(p => ({ ...p, paid: 1, net: -1, share: 0, bonus: 0 }));
  const room = {
    code: "123456", version: 5, voiceEpoch: 2, now: Date.now(), members, me: 1, cap: 10,
    limit: n, records: [], chatEnabled: true,
    hand: { number: 1, round: 1, turn: 0, level: 1, players, pot: n, events: [], deadline: Date.now() + 30000 },
  };
  const pulse = messages => ({ code: room.code, version: room.version, now: Date.now(), messages });
  Object.assign(page, {
    active: true, _tplRuntime: { live: () => page.active },
    api: {
      token: "", storage: "test", watch: (_, cb) => { invalidate = cb; return () => {}; },
      async send(cmd) { calls.push(cmd); return pulse([]); },
    },
    setData(patch, callback) { Object.assign(this.data, patch); callback?.(); },
  });
  page.onLoad({});
  page.receive(room);
  t.after(() => {
    page.onHide();
    page.onUnload();
    delete require.cache[file];
    delete global.wx;
    delete global.Page;
  });
  return { page, room, pulse, calls, notices, notify: (...args) => invalidate(...args) };
}
const row = (id, seat = 0) => ({ id, seat, text: "消息" + id, at: Date.now() });
const event = index => ({ currentTarget: { dataset: { index } } });
const input = value => ({ detail: { value } });
const flush = () => new Promise(resolve => setImmediate(resolve));

test("牌桌独立消息游标处理同版本通知、补拉和乱序重复，头像气泡会消失，未读可回看", async t => {
  const { page, room, pulse, notify, calls } = setup(t);
  const d = page.data;
  assert.equal(d.chatReady, true);
  page.subscribe();
  notify(room.version, 1);
  await flush();
  assert.deepEqual(calls[0], { action: "sync", code: room.code, version: room.version, chatAfter: 0 });
  const messages = [row(1), { id: 2, seat: 2, at: Date.now(), sticker: 3 }];
  page.receive(pulse(messages));
  page.receive(pulse([messages[0]]));
  notify(0, 2);
  assert.equal(calls.length, 1);
  assert.equal(d.chatUnread, 2);
  assert.equal(d.chatBubbles[0].side, "right");
  assert.equal(d.chatBubbles[2].side, "left");
  assert.equal(d.chatBubbles[2].sticker, 3);
  t.mock.timers.tick(4601);
  assert.deepEqual(d.chatBubbles, {});
  assert.equal(d.chatUnread, 2);
  assert.deepEqual(d.chatRows, messages);
  page.openTableChat();
  assert.equal(d.chatUnread, 0);
  assert.equal(d.chatDivider, 1);
  assert.equal(calls.at(-1).chatAfter, 2);
  page.toggleChatBubbles();
  page.dismissTableChat();
  page.receive(pulse([row(3)]));
  assert.equal(d.chatUnread, 1);
  assert.deepEqual(d.chatBubbles, {});
});

test("八人同桌关闭气泡不影响历史，长列表保留 60 条，重返桌面不重复弹旧消息", t => {
  const { page, pulse } = setup(t, 8);
  page.receive(pulse([row(1, 7), row(2, 3)]));
  assert.deepEqual(Object.keys(page.data.chatBubbles), ["3"]);
  page.pauseTableChat();
  page.resuming = true;
  page.receive(pulse(Array.from({ length: 63 }, (_, i) => row(i + 3))));
  assert.deepEqual(page.data.chatBubbles, {});
  assert.equal(page.data.chatRows[0].id, 6);
  page.openTableChat();
  assert.equal(page.data.chatTab, "");
  assert.equal(page.data.chatDivider, 6);
  assert.equal(page.data.chatAnchor, "msg-6");
});

test("12 条快捷语、24 个表情与输入草稿互不影响，网络重试复用发送编号", async t => {
  const { page, room, calls, notices } = setup(t);
  const d = page.data;
  page.openTableChat();
  await flush();
  assert.deepEqual(d.chatQuick.map(p => p.text), [
    "这也能赢！", "好牌！", "你在演我？", "稳住啊", "让我想想", "别催嘛",
    "我跟了", "有点心虚", "我认输", "太会了！", "手气不错", "再来一局",
  ]);
  assert.deepEqual(d.chatQuick.map(p => p.sticker), [9, 3, 8, 4, 12, 22, 15, 10, 13, 6, 16, 1]);
  assert.deepEqual(d.chatStickers.slice(0, 9),
    ["笑死我了", "比心", "偷偷看牌", "稳了", "惊呆", "漂亮", "太难了", "真的假的", "震惊"]);
  assert.equal(d.chatStickers.length, 24);
  assert.deepEqual([...d.chatStickerOrder].sort((a, b) => a - b), Array.from({ length: 24 }, (_, i) => i + 1));
  page.editChat(input("  "));
  assert.equal(d.chatCanSend, false);
  page.editChat(input("真的，不骗你"));
  page.chatKeyboardChange({ detail: { height: 270 } });
  assert.equal(d.chatTab, "quick");
  assert.equal(d.chatHideHead, true);
  page.chatKeyboardChange({ detail: { height: 0 } });
  let fail = false;
  page.api.send = async cmd => {
    calls.push(cmd);
    if (fail) throw { isNetworkError: true };
    const phrase = d.chatQuick.find(p => p.phraseId === cmd.phraseId);
    return { messages: [{ id: cmd.chatAfter + 1, seat: room.me, at: Date.now(),
      text: phrase?.text || cmd.text, quickSticker: phrase?.sticker, sticker: cmd.sticker }] };
  };
  const pending = page.sendChatQuick(event(0));
  assert.equal(d.busy, false);
  await page.sendChatQuick(event(1));
  await pending;
  assert.equal(d.chatRows.length, 1);
  assert.equal(d.chatRows[0].text, "这也能赢！");
  for (let i = 1; i < 12; i++) await page.sendChatQuick(event(i));
  assert.deepEqual(d.chatRows.map(m => m.text), d.chatQuick.map(p => p.text));
  assert.deepEqual(d.chatRows.map(m => m.quickSticker), d.chatQuick.map(p => p.sticker));
  for (let i = 0; i < 24; i++) {
    await page.sendChatSticker(event(i));
    assert.equal(d.chatRows.at(-1).sticker, d.chatStickerOrder[i]);
  }
  assert.equal(d.chatDraft, "真的，不骗你");
  fail = true;
  await page.sendChatText();
  assert.equal(notices.length, 1);
  assert.equal(d.chatDraft, "真的，不骗你");
  fail = false;
  await page.sendChatText();
  assert.equal(calls.at(-1).requestId, calls.at(-2).requestId);
  assert.equal(calls.at(-1).voiceEpoch, 2);
  assert.equal(calls.at(-1).action, "chat");
  assert.equal(d.chatRows.at(-1).text, "真的，不骗你");
  assert.equal(d.chatDraft, "");
  assert.equal(d.chatUnread, 0);
  assert.equal(d.chatAnchor, "msg-37");
});

test("四人桌自己和对方的快捷语、纯表情在各自头像显示，关闭开关后不回放", async t => {
  const { page, pulse, room } = setup(t, 4);
  const d = page.data;
  page.openTableChat();
  await flush();
  const quick = { ...row(1, room.me), text: "这也能赢！", quickSticker: 9 };
  const face = { id: 2, seat: 0, sticker: 24, at: Date.now() };
  page.receive(pulse([quick, face]));
  assert.deepEqual(d.chatBubbles, {});
  assert.equal(d.chatUnread, 0);
  t.mock.timers.tick(5200);
  page.dismissTableChat();
  assert.equal(d.chatBubbles[room.me].side, "self");
  assert.equal(d.chatBubbles[room.me].quickSticker, 9);
  assert.equal(d.chatBubbles[0].sticker, 24);
  page.receive(pulse([quick, face, { ...row(3, 2), text: quick.text }, { ...row(4, 3), quickSticker: 10 }]));
  assert.equal(Object.keys(d.chatBubbles).length, 4);
  assert.equal(d.chatBubbles[2].quickSticker, undefined);
  assert.equal(d.chatBubbles[3].quickSticker, 10);
  assert.equal(d.chatUnread, 2);
  page.openTableChat();
  page.dismissTableChat();
  assert.deepEqual(d.chatBubbles, {});
  page.receive(pulse([{ ...face, seat: room.me, id: 5, at: Date.now() }]));
  assert.equal(d.chatBubbles[room.me].sticker, 24);
  assert.equal(d.chatUnread, 0);
  page.openTableChat();
  page.toggleChatBubbles();
  page.receive(pulse([{ ...quick, id: 6, at: Date.now() }]));
  page.toggleChatBubbles();
  page.dismissTableChat();
  assert.deepEqual(d.chatBubbles, {});
  assert.equal(d.chatRows.length, 6);
});

test("小屏单行表情、滑动换组、长按预览、翻历史及键盘收起不误发", async t => {
  const { page, calls, pulse } = setup(t, 4);
  wx.getWindowInfo = () => ({ windowHeight: 670 });
  page.openTableChat();
  await flush();
  const d = page.data;
  assert.equal(d.chatItems.length, 3);
  page.nextChatPage();
  assert.equal(d.chatItems[0].text, "稳住啊");
  page.changeChatTab({ currentTarget: { dataset: { tab: "stickers" } } });
  assert.equal(d.chatItems.length, 6);
  page.chatDrag({ touches: [{ clientX: 135, clientY: 200 }] });
  page.chatSwipe({ changedTouches: [{ clientX: 41, clientY: 204 }] });
  assert.equal(d.chatPage, 2);
  page.peekChatItem(event(6));
  assert.equal(d.chatPeek.text, "偷偷看牌");
  page.chatSwipe({});
  page.pickChatItem(event(6));
  assert.equal(calls.filter(c => c.action === "chat").length, 0);
  t.mock.timers.tick(400);
  await page.pickChatItem(event(6));
  assert.equal(calls.at(-1).sticker, 3);
  page.chatFeedHeight = 90;
  page.chatScroll({ detail: { scrollHeight: 300, scrollTop: 20 } });
  page.receive(pulse([row(1)]));
  assert.equal(d.chatAway, true);
  assert.equal(d.chatAnchor, "");
  page.chatLatest();
  assert.equal(d.chatAnchor, "msg-1");
  page.chatKeyboardChange({ detail: { height: 280 } });
  assert.equal(d.chatInputOnly, true);
  page.chatBackdrop();
  assert.equal(d.chatKeyboard, 0);
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatPage, 2);
  page.glanceTable();
  page.chatDrop({});
  assert.equal(d.chatGlance, false);
  assert.equal(d.chatOpen, true);
});

test("轮到自己、表决时收起并保留草稿，同桌续局保留记录，离桌隔离迟到响应", async t => {
  const { page, room, pulse } = setup(t);
  const d = page.data;
  page.receive(pulse([row(1)]));
  page.openTableChat();
  await flush();
  page.editChat(input("等我一下"));
  page.receive({ ...room, version: 6, hand: { ...room.hand, turn: 2 } });
  assert.equal(d.chatOpen, true);
  page.receive({ ...room, version: 7, hand: { ...room.hand, turn: 1 } });
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatDraft, "等我一下");
  page.openTableChat();
  page.receive({ ...room, version: 8, hand: { ...room.hand, vote: { id: 8, yes: [0], no: -1 } } });
  assert.equal(d.chatOpen, false);
  assert.equal(d.sheet, "poll");
  page.receive({ ...room, version: 9, hand: { ...room.hand, number: 2 } });
  assert.equal(d.chatRows.length, 1);
  page.openTableChat();
  await flush();
  let finish;
  page.api.send = () => new Promise(r => { finish = r; });
  const pending = page.sendChatText();
  page.receive({ ...room, version: 10, hand: null });
  assert.equal(d.chatReady, false);
  assert.equal(d.chatDraft, "");
  page.receive({ ...room, version: 11, voiceEpoch: 10 });
  finish({ messages: [row(2, 1)] });
  await pending;
  assert.deepEqual(d.chatRows, []);
  assert.equal(d.chatSending, false);
  page.receive({ ...room, chatEnabled: false, version: 12 });
  assert.equal(d.chatReady, false);
});

function checkArt(bytes, columns, rows = columns) {
  const { width, height, data } = PNG.sync.read(bytes);
  assert.equal(width / columns, height / rows);
  assert.equal(width % columns, 0);
  const side = width / columns;
  for (let i = 0; i < columns * rows; i++) {
    // The fixed chat key stays on the same light token in every voice state.
    const backgrounds = i === 8 ? [[255,255,255], [223,236,255]] : [[255,255,255], [225,237,255], [35,123,230]];
    for (const bg of backgrounds) {
      let visible = 0, transparent = 0;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const at = 4 * ((y + Math.floor(i / columns) * side) * width + (i % columns) * side + x);
        if (data[at + 3] < 10) transparent++;
        if (data[at + 3] > 128 && bg.some((c, k) => Math.abs(data[at + k] - c) > 55)) visible++;
      }
      assert.ok(visible > side * side * .17 && transparent > side * side * .09, "cell " + i);
    }
  }
}

test("聊天图集和橘猫加载失败互不影响，迟到的失败回调不能清空新图", () => {
  const { chatMethods } = require("../packages/three-card/table/chat");
  const art = { chat: "new.png", chatFaces: "faces.png", chatShock: "shock.png" };
  const page = { data: { art }, setData(patch) {
    for (const [key, value] of Object.entries(patch)) art[key.slice(4)] = value;
  } };
  const fail = dataset => chatMethods.chatArtError.call(page, { currentTarget: { dataset } });
  fail({ slot: "chat", src: "old.png" });
  assert.equal(art.chat, "new.png");
  fail({ slot: "chat", src: "new.png" });
  assert.deepEqual(art, { chat: "", chatFaces: "faces.png", chatShock: "shock.png" });
  fail({ slot: "chatFaces", src: "faces.png" });
  assert.equal(art.chatFaces, "");
  fail({ slot: "chatShock", src: "shock.png" });
  assert.equal(art.chatShock, "");
});

test("所有聊天图集使用在线资源，快捷语和独立表情在消息与桌上使用同一套图片", () => {
  const key = "three-card/chat.png";
  const bytes = fs.readFileSync(source(key));
  assert.equal(createHash("sha1").update(bytes).digest("hex"), require("../config/asset-seed")[key]);
  checkArt(bytes, 3);
  const dir = __dirname + "/../packages/three-card/table/";
  const art = fs.readFileSync(dir + "chat-art.wxml", "utf8");
  for (const [name, columns, rows] of [["shocked-cat", 1, 1], ["chat-faces", 5, 3]]) {
    const file = "three-card/" + name + ".png";
    const data = fs.readFileSync(source(file));
    assert.equal(createHash("sha1").update(data).digest("hex"), require("../config/asset-seed")[file]);
    checkArt(data, columns, rows);
  }
  assert.doesNotMatch(art, /src="\//);
  assert.match(art, /message.sticker \|\| message.quickSticker/);
  assert.match(art, /chat-fallback/);
  assert.match(art, /binderror="chatArtError"/);
  assert.match(art, /chat-symbol/);
  const css = fs.readFileSync(dir + "voice.wxss", "utf8") + fs.readFileSync(dir + "chat.wxss", "utf8");
  assert.match(css, /\.voice-token *\{[^}]*background:linear-gradient\([^)]*#dfecff/);
  assert.match(css, /\.chat-entry *\{[^}]*right:var\(--voice-inset\)/);
  const chat = fs.readFileSync(dir + "chat.wxml", "utf8");
  assert.match(chat, /class="voice-key chat-entry"[\s\S]*class="voice-token"/);
  assert.doesNotMatch(chat.split("</button>")[0], /voice\.|chat-compact/);
  assert.match(chat, /item.quickSticker/);
  assert.match(chat, /换一组/);
  assert.match(chat, /adjust-position="{{false}}"/);
  assert.match(css, /\.chat-grid\s*\{[^}]*grid-template-columns:repeat\(6,/);
  for (const page of ["index.wxml", "../holdem/index.wxml"]) {
    const markup = fs.readFileSync(dir + page, "utf8");
    assert.match(markup, /message:chatBubbles\[me\]/);
    assert.match(markup, /message:chatBubbles\[item.i\]/);
  }
});
