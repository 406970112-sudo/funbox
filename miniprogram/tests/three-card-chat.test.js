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
    setData(patch) { Object.assign(this.data, patch); },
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
  t.mock.timers.tick(3601);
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

test("键盘、快捷语、八个表情和自定义输入独立于出牌；网络重试复用发送编号", async t => {
  const { page, room, calls, notices } = setup(t);
  const d = page.data;
  page.openTableChat();
  await flush();
  assert.equal(d.chatQuick.length, 6);
  assert.equal(d.chatStickers.length, 8);
  page.editChat(input("  "));
  assert.equal(d.chatCanSend, false);
  page.editChat(input("真的，不骗你"));
  page.chatKeyboardChange({ detail: { height: 270 } });
  assert.equal(d.chatTab, "");
  page.chatKeyboardChange({ detail: { height: 0 } });
  let fail = false;
  page.api.send = async cmd => {
    calls.push(cmd);
    if (fail) throw { isNetworkError: true };
    return { messages: [{ id: cmd.chatAfter + 1, seat: room.me, at: Date.now(), text: cmd.text, sticker: cmd.sticker }] };
  };
  const pending = page.sendChatQuick(event(1));
  assert.equal(d.busy, false);
  await page.sendChatQuick(event(1));
  await pending;
  assert.equal(d.chatRows.length, 1);
  assert.equal(d.chatRows[0].text, "我还没看呢");
  for (let i = 0; i < 8; i++) {
    await page.sendChatSticker(event(i));
    assert.equal(d.chatRows.at(-1).sticker, i + 1);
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
  assert.equal(d.chatAnchor, "msg-10");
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

test("聊天图集为清单内的透明 PNG，九格在牌桌和白底可见，下载失败有文字和气泡兜底", () => {
  const key = "three-card/chat.png";
  const bytes = fs.readFileSync(source(key));
  assert.equal(createHash("sha1").update(bytes).digest("hex"), require("../config/asset-seed")[key]);
  const { width, height, data } = PNG.sync.read(bytes);
  assert.equal(width, height);
  assert.equal(width % 3, 0);
  const side = width / 3;
  for (let i = 0; i < 9; i++) {
    // The blue chat key is always on a light token, including its compact state.
    for (const bg of [[255,255,255], i === 8 ? [223,236,255] : [35,123,230]]) {
      let visible = 0, transparent = 0;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const at = 4 * ((y + Math.floor(i / 3) * side) * width + (i % 3) * side + x);
        if (data[at + 3] < 10) transparent++;
        if (data[at + 3] > 128 && bg.some((c, k) => Math.abs(data[at + k] - c) > 55)) visible++;
      }
      assert.ok(visible > side * side * .17 && transparent > side * side * .09, "cell " + i);
    }
  }
  const dir = __dirname + "/../packages/three-card/table/";
  const art = fs.readFileSync(dir + "chat-art.wxml", "utf8");
  assert.match(art, /binderror="chatArtError"/);
  assert.match(art, /chat-symbol/);
  const css = fs.readFileSync(dir + "voice.wxss", "utf8") + fs.readFileSync(dir + "chat.wxss", "utf8");
  for (const token of ["voice-token", "chat-compact"]) {
    assert.match(css, new RegExp("\\." + token + " *\\{[^}]*background:linear-gradient\\([^)]*#dfecff"));
  }
  assert.match(fs.readFileSync(dir + "chat.wxml", "utf8"), /item.text \|\| chatStickers/);
});
