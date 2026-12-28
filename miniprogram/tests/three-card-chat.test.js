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
  const calls = [], notices = [], store = new Map();
  global.wx = {
    getStorageSync: key => store.get(key) || "", setStorageSync: (key, value) => store.set(key, value),
    removeStorageSync: key => store.delete(key),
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
  return { page, room, pulse, calls, notices, store, notify: (...args) => invalidate(...args) };
}
const row = (id, seat = 0) => ({ id, seat, text: "消息" + id, at: Date.now() });
const event = index => ({ currentTarget: { dataset: { index } } });
const input = value => ({ detail: { value } });
const flush = () => new Promise(resolve => setImmediate(resolve));

test("重进原桌首个请求拉回完整记录，已读位置独立于消息游标和账号，旧气泡不回放", async t => {
  const { page, room, pulse, store } = setup(t);
  const history = [row(1), row(2, room.me), row(3, 2), row(4)];
  page.receive(pulse(history.slice(0, 2)));
  page.openTableChat();
  await flush();
  page.receive(pulse([history[2]]));
  page.dismissTableChat();
  assert.doesNotMatch(JSON.stringify([...store.values()]), /消息[123]/);
  page.api.send = async cmd => ({
    ...room, messages: history.filter(m => m.id > cmd.chatAfter),
  });
  const reenter = async () => {
    page.clearRoom();
    page.setData({ resumeCode: room.code });
    await page.resume();
  };
  await reenter();
  assert.deepEqual(page.data.chatRows, history);
  assert.equal(page.data.chatUnread, 1);
  assert.deepEqual(page.data.chatBubbles, {});
  page.openTableChat();
  await flush();
  assert.equal(page.data.chatDivider, 4);
  await reenter();
  assert.equal(page.data.chatUnread, 0);
  page.api.storage = "different-user";
  await reenter();
  assert.equal(page.data.chatUnread, 3);
});

test("邀请恢复和输码重进都请求消息，旧版加入响应缺历史时立即静默补拉", async t => {
  const { page, room, calls, pulse } = setup(t);
  const history = [row(1)];
  page.clearRoom();
  page.link = { invite: "back" };
  page.data.resumeCode = room.code;
  page.api.send = async cmd => {
    calls.push(cmd);
    if (cmd.action === "join") return room;
    return cmd.invite ? { ...room, messages: history } : pulse(history);
  };
  await page.beginInvite();
  assert.equal(calls[0].chatAfter, 0);
  assert.deepEqual(page.data.chatRows, history);
  assert.deepEqual(page.data.chatBubbles, {});
  page.clearRoom();
  await page.send("join", { code: room.code, name: "牌友1", password: "1234" });
  await flush();
  assert.deepEqual(calls.slice(1).map(c => [c.action, c.chatAfter]), [["join", 0], ["sync", 0]]);
  assert.deepEqual(page.data.chatRows, history);
  assert.deepEqual(page.data.chatBubbles, {});
  page.receive(pulse([row(2)]));
  assert.equal(page.data.chatBubbles[0].id, 2);
});

test("从同桌邀请页返回原页面时，即使没有新消息也沿用最新已读位置", t => {
  const { page, pulse } = setup(t);
  const messages = [row(1)];
  page.receive(pulse(messages));
  page.pauseTableChat();
  const viaInvite = { ...page, data: { ...page.data }, sync() {} };
  viaInvite.openTableChat();
  page.resuming = true;
  page.receive(pulse(messages));
  assert.equal(page.data.chatUnread, 0);
  page.receive(pulse([row(2)]));
  assert.equal(page.data.chatUnread, 1);
  assert.equal(page.data.chatBubbles[0].id, 2);
});

test("牌桌信息先恢复、已读消息稍后补到时不再弹出旧气泡", async t => {
  const { page, pulse, room } = setup(t);
  const messages = [row(1), row(2, room.me)];
  page.receive(pulse(messages));
  page.openTableChat();
  await flush();
  page.clearRoom();
  page.receive(room);
  page.receive(pulse(messages));
  assert.deepEqual(page.data.chatRows, messages);
  assert.equal(page.data.chatUnread, 0);
  assert.deepEqual(page.data.chatBubbles, {});
});

test("同批重复或乱序、回执与补拉交错时按消息编号只展示一次，保留刻意重发的同文消息", t => {
  const { page, pulse } = setup(t);
  const first = row(1), second = row(2, 2), third = { ...first, id: 3 };
  page.receive(pulse([first, first, third, second]));
  assert.deepEqual(page.data.chatRows, [first, second, third]);
  assert.equal(page.data.chatLast, 3);
  assert.equal(page.data.chatUnread, 3);
  assert.equal(page.data.chatBubbles[0].id, 3);
  t.mock.timers.tick(4601);
  page.receive(pulse([second, third]));
  assert.deepEqual(page.data.chatBubbles, {});
  assert.equal(page.data.chatUnread, 3);
});

test("未读只统计仍能回看的他人消息，旧消息被本人新消息挤出时同步扣减", t => {
  const { page, pulse, room } = setup(t);
  page.receive(pulse([row(1), row(2, 2)]));
  page.receive(pulse(Array.from({ length: 59 }, (_, i) => row(i + 3, room.me))));
  assert.equal(page.data.chatUnread, 1);
  page.receive(pulse([row(62, room.me)]));
  assert.equal(page.data.chatUnread, 0);
});

test("网关超时后重试复用原请求编号，确认成功后再发相同内容仍是新消息", async t => {
  const { page, room } = setup(t);
  page.openTableChat();
  await flush();
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (sent.length === 1) throw { statusCode: 504 };
    return { messages: [row(cmd.chatAfter + 1, room.me)] };
  };
  await page.sendChatQuick(event(0));
  await page.sendChatQuick(event(0));
  await page.sendChatQuick(event(0));
  assert.equal(sent[0].requestId, sent[1].requestId);
  assert.notEqual(sent[1].requestId, sent[2].requestId);
  assert.equal(page.data.chatRows.length, 2);
});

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
  page.dismissTableChat();
  page.receive(pulse([row(3)]));
  assert.equal(d.chatUnread, 1);
  assert.equal(d.chatBubbles[0].id, 3);
  assert.equal(d.chatDanmaku.at(-1).id, 3);
});

test("八人同桌轻弹幕保留多条完整文本、头像紧凑表情可共存，重返不回放", t => {
  const { page, pulse } = setup(t, 8);
  page.receive(pulse([row(1, 7), row(2, 3)]));
  assert.deepEqual(page.data.chatDanmaku.map(m => m.text), ["消息1", "消息2"]);
  assert.deepEqual(page.data.chatBubbles, {});
  page.receive(pulse([
    { id: 3, seat: 4, sticker: 25, at: Date.now() },
    { id: 4, seat: 5, text: "好牌！", quickSticker: 3, at: Date.now() },
  ]));
  assert.equal(page.data.chatBubbles[4].compact, true);
  assert.equal(page.data.chatBubbles[5].compact, true);
  assert.equal(page.data.chatDanmaku.at(-1).text, "好牌！");
  assert.deepEqual(page.data.chatDanmaku.map(m => m.id), [2, 3, 4]);
  assert.equal(page.data.chatDanmaku[1].sticker, 25);
  page.receive(pulse([row(5, 6), row(6, 2)]));
  assert.deepEqual(page.data.chatDanmaku.map(m => m.id), [4, 5, 6]);
  assert.ok(Object.values(page.data.chatBubbles).every(m => m.compact));
  page.pauseTableChat();
  page.resuming = true;
  page.receive(pulse(Array.from({ length: 63 }, (_, i) => row(i + 7))));
  assert.deepEqual(page.data.chatBubbles, {});
  assert.deepEqual(page.data.chatDanmaku, []);
  assert.equal(page.data.chatRows[0].id, 10);
  page.openTableChat();
  assert.equal(page.data.chatRows.length, 60);
  assert.equal(page.data.chatTab, "quick");
  assert.equal(page.data.chatDivider, 10);
  assert.equal(page.data.chatAnchor, "msg-69");
  assert.equal(page.data.chatAway, false);
});

test("两行分页每页六条快捷语或十个带短名的表情，筛选后保留原始消息编号", async t => {
  const { page, calls } = setup(t);
  const d = page.data;
  page.openTableChat();
  await flush();
  assert.equal(d.chatAutoClose, false);
  const items = () => d.chatPages.flatMap(p => p.items);
  const category = category => page.changeChatCategory({ currentTarget: { dataset: { category } } });
  assert.equal(d.chatCategory, "推荐");
  assert.deepEqual(d.chatCategories, ["推荐", "热门", "金花专属", "全部"]);
  assert.equal(items().length, 6);
  category("金花专属");
  assert.deepEqual(items().map(i => i.phraseId).sort(), [23,24,25]);
  category("全部");
  assert.deepEqual(d.chatPages.map(p => p.items.length), [6,6,6,1]);
  assert.deepEqual(items().filter(i => i.phraseId >= 19 && i.phraseId <= 21)
    .sort((a,b) => a.phraseId - b.phraseId).map(i => [i.phraseId, i.text, i.sticker]), [
    [19, "又想偷鸡", 25], [20, "偷鸡成功", 26], [21, "抓鸡", 28],
  ]);
  page.changeChatPage({ detail: { current: 1 } });
  assert.equal(d.chatPage, 1);
  await page.pickChatItem({ currentTarget: { dataset: { index: 5, type: "quick" } } });
  assert.equal(calls.at(-1).phraseId, 21);
  assert.equal(d.chatOpen, true);
  page.changeChatTab({ currentTarget: { dataset: { tab: "stickers" } } });
  assert.equal(d.chatCategory, "热门");
  assert.equal(d.chatPage, 0);
  assert.equal(items().length, 10);
  category("全部");
  assert.deepEqual(d.chatPages.map(p => p.items.length), [10,10,9]);
  assert.ok(items().every(i => i.short && i.short.length <= 4));
  category("偷鸡");
  assert.deepEqual(items().map(item => item.text), ["又想偷鸡", "抓鸡", "偷鸡成功", "偷鸡失败", "反偷鸡"]);
  assert.deepEqual(items().map(item => item.sticker), [25, 28, 26, 27, 29]);
  assert.equal(d.chatOneRow, true);
  await page.pickChatItem({ currentTarget: { dataset: { index: 4, sticker: 29, type: "stickers" } } });
  assert.equal(calls.at(-1).sticker, 29);
  category("常用");
  assert.equal(items()[0].sticker, 1, "连发时不换位");
  page.dismissTableChat();
  page.openTableChat();
  assert.equal(items()[0].sticker, 29);
  assert.equal(d.chatCategory, "常用");
});

test("速发与聊天共享个人成功次数，分别排序、同次数最近优先，切换面板和心跳不跳位", async t => {
  const { page, room, pulse, calls, store } = setup(t);
  const d = page.data;
  page.api.userId = "user-A";
  page.openTableChat();
  await flush();
  const pick = (index, type) => page.pickChatItem({ currentTarget: { dataset: { index, type } } });
  for (const index of [10, 10, 7, 8, 13]) await pick(index, "quick");
  page.changeChatTab({ currentTarget: { dataset: { tab: "stickers" } } });
  for (const index of [8, 8, 13, 3, 4, 1]) await pick(index, "stickers");
  page.receive(pulse([row(1)]));
  assert.deepEqual(d.chatPages[0].items.map(i => i.sticker), [1, 5, 7, 21, 2, 25, 19, 28, 9, 14]);
  page.changeChatTab({ currentTarget: { dataset: { tab: "quick" } } });
  assert.deepEqual(d.chatPages[0].items.slice(0, 3).map(i => i.phraseId), [8, 23, 19]);
  page.dismissTableChat();
  page.openChatQuickDock();
  assert.deepEqual(d.chatDockPhrases.map(p => p.index), [10, 13, 8]);
  assert.deepEqual(d.chatDockStickers.map(p => p.index), [8, 1, 4, 3]);
  const top = d.chatDockPhrases[0];
  page.receive({ ...room, version: 6, hand: { ...room.hand, turn: 2 } });
  assert.equal(d.chatDockPhrases[0], top);
  await page.pickChatItem({ currentTarget: { dataset: { type: "quick", index: top.index, fromDock: "1" } } });
  assert.equal(calls.at(-1).phraseId, top.phraseId);
  assert.equal(d.chatQuickOpen, false);
  page.openTableChat();
  assert.deepEqual(d.chatPages[0].items.slice(0, 3), d.chatDockPhrases);
  page.changeChatTab({ currentTarget: { dataset: { tab: "stickers" } } });
  page.changeChatCategory({ currentTarget: { dataset: { category: "偷鸡" } } });
  assert.deepEqual(d.chatPages[0].items.map(i => i.sticker), [26, 29, 28, 25, 27]);
  assert.doesNotMatch(JSON.stringify([...store.values()]), /有点心虚|手气不错|消息1/);
  page.clearRoom();
  page.api.userId = "user-B";
  page.receive(room);
  page.openChatQuickDock();
  assert.deepEqual(d.chatDockPhrases.map(p => p.phraseId), [8, 23, 19]);
  assert.deepEqual(d.chatDockStickers.map(p => p.sticker), [1, 5, 7, 21]);
  page.clearRoom();
  page.api.userId = "user-A";
  page.api.storage = "funbox.holdem.last.user-A";
  d.holdem = true;
  page.receive(room);
  page.openChatQuickDock();
  assert.deepEqual(d.chatDockPhrases.map(p => p.phraseId), [8, 28, 19]);
  assert.equal(d.chatDockStickers[0].index, 8);
});

test("失败与重复回执不累计，重试成功、速发和跟发各计一次，旧静默设置失效", async t => {
  const { page, room, pulse, store } = setup(t);
  store.set("funbox.tableChat.prefs.v1", { mode: "mute", autoClose: false, recentStickers: [29] });
  page.clearRoom();
  page.receive(room);
  const d = page.data;
  assert.equal(d.chatAutoClose, false);
  page.receive(pulse([{ ...row(1), sticker: 3, text: "" }]));
  assert.equal(d.chatBubbles[0].sticker, 3);
  assert.equal(d.chatDanmaku[0].sticker, 3);
  page.openTableChat();
  await flush();
  const sent = { ...row(2, room.me), sticker: 12, text: "" };
  page.api.send = async () => { throw { isNetworkError: true }; };
  await page.sendChatSticker(event(13));
  page.api.send = async () => pulse([sent]);
  await page.retryPendingChat();
  page.receive(pulse([sent]));
  await page.echoChatMessage({ currentTarget: { dataset: { id: 1 } } });
  page.dismissTableChat();
  page.openChatQuickDock();
  assert.deepEqual(d.chatDockStickers.map(i => i.sticker), [3, 12, 1, 5]);
  await page.pickChatItem({ currentTarget: { dataset: { type: "stickers", sticker: 12, fromDock: "1" } } });
  page.openChatQuickDock();
  assert.equal(d.chatDockStickers[0].sticker, 12);
  assert.deepEqual(d.chatDockPhrases.map(p => p.phraseId), [8, 23, 19]);
});

test("文字聊天最多发送 80 字，仅快捷语模式下键盘确认也不能发送", async t => {
  const { page, calls } = setup(t);
  page.openTableChat();
  await flush();
  const text = "好".repeat(80);
  page.editChat(input(text + "了"));
  assert.equal(page.data.chatCanSend, false);
  await page.sendChatText();
  page.editChat(input(text));
  assert.equal(page.data.chatLength, 80);
  assert.equal(page.data.chatCanSend, true);
  page.setData({ quickOnly: true });
  await page.sendChatText(input(text));
  assert.equal(calls.some(cmd => cmd.action === "chat"), false);
  assert.equal(page.data.chatDraft, text);

  page.setData({ quickOnly: false });
  await page.sendChatText(input(text));
  assert.equal(calls.at(-1).action, "chat");
  assert.equal(calls.at(-1).text, text);
  assert.equal(page.data.chatDraft, "");
  assert.equal(page.data.chatLength, 0);
  assert.equal(page.data.chatCanSend, false);
});

test("金花 19 条快捷语、29 个表情与输入草稿互不影响，网络重试复用发送编号", async t => {
  const { page, room, calls, notices } = setup(t);
  const d = page.data;
  page.openTableChat();
  await flush();
  const eligible = d.chatQuick.filter(p => !p.lobby && p.game !== "holdem");
  assert.deepEqual(eligible.map(p => p.text), [
    "这也能赢！", "好牌！", "你在演我？", "又想偷鸡", "偷鸡成功", "抓鸡",
    "稳住啊", "让我想想", "别催嘛",
    "我跟了", "有点心虚", "我认输", "太会了！", "手气不错", "再来一局", "快点呀", "比一把！", "闷到底", "看牌别吓我",
  ]);
  assert.deepEqual(eligible.map(p => p.sticker), [9, 3, 8, 25, 26, 28, 4, 12, 22, 15, 10, 13, 6, 16, 1, 19, 15, 11, 3]);
  assert.deepEqual(d.chatStickers.slice(0, 9),
    ["笑死我了", "比心", "偷偷看牌", "稳了", "梭哈", "漂亮", "递茶", "真的假的", "震惊"]);
  assert.equal(d.chatStickers.length, 29);
  assert.deepEqual([...d.chatStickerOrder].sort((a, b) => a - b), Array.from({ length: 29 }, (_, i) => i + 1));
  page.editChat(input("  "));
  assert.equal(d.chatCanSend, false);
  page.editChat(input("真的，不骗你"));
  page.chatKeyboardChange({ detail: { height: 270 } });
  assert.equal(d.chatTab, "quick");
  assert.equal(d.chatFocus, true);
  assert.equal(d.chatKeyboard, 270);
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
  for (let i = 1; i < d.chatQuick.length; i++) await page.sendChatQuick(event(i));
  assert.deepEqual(d.chatRows.map(m => m.text), eligible.map(p => p.text));
  assert.deepEqual(d.chatRows.map(m => m.quickSticker), eligible.map(p => p.sticker));
  for (let i = 0; i < d.chatStickerOrder.length; i++) {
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
  assert.equal(d.chatAnchor, "msg-49");
});

test("四人桌自己和对方的快捷语、纯表情在各自头像显示，关闭聊天不重复回放", async t => {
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
  page.receive(pulse([{ ...quick, id: 6, at: Date.now() }]));
  page.dismissTableChat();
  assert.equal(d.chatBubbles[room.me].id, 6);
  assert.equal(d.chatDanmaku.at(-1).id, 6);
  page.openTableChat();
  page.dismissTableChat();
  assert.deepEqual(d.chatBubbles, {});
  assert.equal(d.chatRows.length, 6);
});

test("速发浮条、发后回桌、+1跟发、长按预览、@牌友与按住看桌均正常协作", async t => {
  const { page, room, calls, pulse } = setup(t, 4);
  const d = page.data;
  page.api.send = async cmd => {
    calls.push(cmd);
    const phrase = d.chatQuick.find(p => p.phraseId === cmd.phraseId);
    return { messages: [{ id: cmd.chatAfter + 1, seat: room.me, at: Date.now(),
      text: phrase?.text || cmd.text, quickSticker: phrase?.sticker, sticker: cmd.sticker }] };
  };
  // 长按聊天入口后，忽略入口自身的 tap，但不吞掉第一次点选快捷语。
  page.openChatQuickDock({ type: "longpress" });
  page.openTableChat();
  assert.equal(d.chatQuickOpen, true);
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatDockPhrases.length, 3);
  assert.equal(d.chatDockStickers.length, 4);
  await page.pickChatItem({ currentTarget: { dataset: { index: d.chatDockPhrases[1].index, type: "quick", fromDock: "1" } } });
  assert.equal(d.chatQuickOpen, false);
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatBubbles[room.me].side, "self");
  // 他人快捷语支持在轻弹幕直接 +1 同款跟发
  page.receive(pulse([{ id: 2, seat: 0, text: "好牌！", quickSticker: 3, at: Date.now() }]));
  assert.equal(d.chatDanmaku.at(-1).canEcho, true);
  await page.echoChatMessage({ currentTarget: { dataset: { id: 2 } } });
  assert.equal(calls.at(-1).phraseId, 8);
  // 默认留在聊天，显式选择发后回桌才关闭。
  page.openTableChat();
  await flush();
  assert.equal(d.chatAutoClose, false);
  await page.pickChatItem({ currentTarget: { dataset: { index: 1, type: "quick" } } });
  assert.equal(d.chatOpen, true);
  page.toggleChatAutoClose();
  assert.equal(d.chatAutoClose, true);
  await page.pickChatItem({ currentTarget: { dataset: { index: 1, type: "quick" } } });
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatBubbles[room.me].quickSticker, 3);
  // 长按预览防误触、滚动历史、@牌友插入与清空、按住看桌
  page.openTableChat();
  await flush();
  page.toggleChatAutoClose();
  page.changeChatTab({ currentTarget: { dataset: { tab: "stickers" } } });
  page.peekChatItem({ currentTarget: { dataset: { index: 11, sticker: 3, type: "stickers" } } });
  assert.equal(d.chatPeek.text, "偷偷看牌");
  page.clearChatPeek();
  await page.pickChatItem({ currentTarget: { dataset: { index: 11, sticker: 3, type: "stickers" } } });
  assert.notEqual(calls.at(-1).sticker, 3);
  t.mock.timers.tick(400);
  await page.pickChatItem({ currentTarget: { dataset: { index: 11, sticker: 3, type: "stickers" } } });
  assert.equal(calls.at(-1).sticker, 3);
  page.chatFeedHeight = 90;
  page.chatScroll({ detail: { scrollHeight: 300, scrollTop: 20 } });
  const priorAnchor = d.chatAnchor;
  page.receive(pulse([row(10)]));
  assert.equal(d.chatAway, true);
  assert.equal(d.chatAnchor, priorAnchor);
  page.chatLatest();
  assert.equal(d.chatAnchor, "msg-10");
  assert.equal(d.chatMentions.length, 3);
  page.insertChatChip({ currentTarget: { dataset: { text: "@牌友0" } } });
  assert.equal(d.chatDraft, "@牌友0");
  assert.equal(d.chatCanSend, true);
  page.clearChatDraft();
  assert.equal(d.chatDraft, "");
  page.chatKeyboardChange({ detail: { height: 280 } });
  assert.equal(d.chatRecentTwo.length, 2);
  page.chatBackdrop();
  assert.equal(d.chatKeyboard, 0);
  assert.equal(d.chatOpen, true);
  page.glanceTable();
  assert.equal(d.chatGlance, true);
  page.endGlanceTable();
  assert.equal(d.chatGlance, false);
  assert.equal(d.chatOpen, true);
});

test("速发面板跨回合保留，发后回桌只关闭本次发送所在的聊天", async t => {
  const { page, room } = setup(t);
  const d = page.data;
  page.sync = () => {};
  page.openChatQuickDock();
  page.receive({ ...room, version: 6, hand: { ...room.hand, turn: room.me, deadline: Date.now() + 6000 } });
  t.mock.timers.tick(1000);
  page.tick();
  assert.equal(d.left, 5);
  assert.equal(d.chatQuickOpen, true);
  page.dismissChatQuickDock();
  page.openTableChat();
  page.chatKeyboardChange({ type: "focus", detail: { height: 270 } });
  page.editChat(input("第一条"));
  await page.sendChatText();
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatKeyboard, 270);
  page.toggleChatAutoClose();
  page.editChat(input("发完回桌"));
  await page.sendChatText();
  assert.equal(d.chatOpen, false);
  page.openTableChat();
  assert.equal(d.chatAutoClose, true);
  let finish;
  page.api.send = () => new Promise(resolve => { finish = resolve; });
  page.editChat(input("慢消息"));
  const pending = page.sendChatText();
  page.dismissTableChat();
  page.openTableChat();
  finish({ messages: [] });
  await pending;
  assert.equal(d.chatOpen, true);
  page.editChat(input("再发一条"));
  const next = page.sendChatText();
  page.editChat(input("新草稿"));
  finish({ messages: [] });
  await next;
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatDraft, "新草稿");
});

test("轮到自己和最后五秒都保留聊天、输入焦点与草稿，表决时收起，弱网支持重发", async t => {
  const { page, room, pulse } = setup(t);
  const d = page.data;
  page.receive(pulse([row(1)]));
  page.openTableChat();
  await flush();
  assert.equal(d.chatMeta[1].showRound, true);
  assert.equal(d.chatMeta[1].round, 1);
  page.editChat(input("等我一下"));
  page.chatKeyboardChange({ type: "focus", detail: { height: 270 } });
  page.receive({ ...room, version: 6, hand: { ...room.hand, turn: 2 } });
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatPulse.myTurn, false);
  // 轮到自己时只更新标题栏，不打断输入。
  page.receive({ ...room, version: 7, hand: { ...room.hand, turn: 1, deadline: Date.now() + 25000 } });
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatPulse.myTurn, true);
  assert.equal(d.chatDraft, "等我一下");
  assert.equal(d.chatPulse.statusText, "轮到你了");
  t.mock.timers.tick(20000);
  page.tick();
  assert.equal(d.left, 5);
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatKeyboard, 270);
  assert.equal(d.chatFocus, true);
  page.glanceTable();
  assert.equal(d.chatGlance, true);
  page.endGlanceTable();
  assert.equal(d.chatFocus, true);
  assert.equal(d.chatDraft, "等我一下");
  page.dismissTableChat();
  page.openTableChat();
  await flush();
  t.mock.timers.tick(1000);
  page.tick();
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatDraft, "等我一下");
  page.receive({ ...room, version: 8, hand: { ...room.hand, vote: { id: 8, yes: [0], no: -1 } } });
  assert.equal(d.chatOpen, false);
  assert.equal(d.sheet, "poll");
  page.receive({ ...room, version: 9, hand: { ...room.hand, number: 2 } });
  assert.equal(d.chatRows.length, 1);
  page.openTableChat();
  await flush();
  // 乐观上屏 + 失败就地重发复用 requestId
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (sent.length === 1) throw { isNetworkError: true };
    return { messages: [{ id: 2, seat: room.me, text: cmd.text, at: Date.now() }] };
  };
  await page.sendChatText();
  assert.equal(d.chatPending.status, "failed");
  await page.retryPendingChat();
  assert.equal(sent[1].requestId, sent[0].requestId);
  assert.equal(d.chatPending, null);
  assert.equal(d.chatRows.at(-1).text, "等我一下");
  assert.equal(d.chatMeta[2].showRound, true);
  assert.equal(d.chatMeta[2].round, 2);
  let finish;
  page.api.send = () => new Promise(r => { finish = r; });
  page.editChat(input("再发一条"));
  const pending = page.sendChatText();
  page.receive({ ...room, version: 10, hand: null, voiceEpoch: 10 });
  assert.equal(d.chatReady, true);
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatDraft, "");
  page.receive({ ...room, version: 11, voiceEpoch: 10 });
  finish({ messages: [row(3, 1)] });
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
  const gutter = Math.floor(side * .05);
  for (let i = 0; i < columns * rows; i++) {
    // The fixed chat key stays on the same light token in every voice state.
    const backgrounds = i === 8 && columns === 3
      ? [[255,255,255], [223,236,255]]
      : [[255,255,255], [225,237,255], [35,123,230], [243,246,252], [16,44,90]];
    for (const bg of backgrounds) {
      let visible = 0, transparent = 0;
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const at = 4 * ((y + Math.floor(i / columns) * side) * width + (i % columns) * side + x);
        if (bg === backgrounds[0] && (x < gutter || y < gutter || x >= side - gutter || y >= side - gutter)) {
          assert.equal(data[at + 3], 0, "图集安全边内不应出现相邻图案，格子 " + i);
        }
        if (data[at + 3] < 10) transparent++;
        if (data[at + 3] > 128 && bg.some((c, k) => Math.abs(data[at + k] - c) > 55)) visible++;
      }
      assert.ok(visible > side * side * .17 && transparent > side * side * .09, "cell " + i);
    }
  }
}

test("聊天图集和橘猫加载失败互不影响，迟到的失败回调不能清空新图", () => {
  const { chatMethods } = require("../packages/three-card/table/chat");
  const art = { chat: "new.png", chatFaces: "faces.png", chatShock: "shock.png", chatBluff: "bluff.png" };
  const page = { data: { art }, setData(patch) {
    for (const [key, value] of Object.entries(patch)) art[key.slice(4)] = value;
  } };
  const fail = dataset => chatMethods.chatArtError.call(page, { currentTarget: { dataset } });
  fail({ slot: "chat", src: "old.png" });
  assert.equal(art.chat, "new.png");
  fail({ slot: "chat", src: "new.png" });
  assert.deepEqual(art, { chat: "", chatFaces: "faces.png", chatShock: "shock.png", chatBluff: "bluff.png" });
  fail({ slot: "chatBluff", src: "bluff.png" });
  assert.equal(art.chatBluff, "");
  assert.equal(art.chatFaces, "faces.png");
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
  for (const [name, columns, rows] of [["shocked-cat", 1, 1], ["chat-faces", 5, 3], ["chat-bluff", 5, 1]]) {
    const file = "three-card/" + name + ".png";
    const data = fs.readFileSync(source(file));
    assert.equal(createHash("sha1").update(data).digest("hex"), require("../config/asset-seed")[file]);
    assert.equal(data[25], 3, "表情图集用索引色 PNG");
    checkArt(data, columns, rows);
  }
  assert.doesNotMatch(art, /src="\//);
  assert.match(art, /data-slot="chatBluff"/);
  assert.match(art, /message.sticker[^]*message.quickSticker/);
  assert.match(art, /chat-motion-{{message.motion}}/);
  assert.match(art, /chat-fallback/);
  assert.match(art, /binderror="chatArtError"/);
  assert.match(art, /chat-symbol/);
  const css = fs.readFileSync(dir + "voice.wxss", "utf8") + fs.readFileSync(dir + "chat.wxss", "utf8");
  assert.match(css, /\.voice-token *\{[^}]*background:linear-gradient\([^)]*#dfecff/);
  assert.match(css, /\.chat-entry *\{[^}]*right:var\(--voice-inset\)/);
  const chat = fs.readFileSync(dir + "chat.wxml", "utf8");
  assert.match(chat, /class="voice-key chat-entry[\s\S]*class="voice-token"/);
  assert.doesNotMatch(chat.split("</button>")[0], /voice\.|chat-compact/);
  assert.match(chat, /item.quickSticker/);
  assert.match(chat, /chat-quick-dock/);
  assert.match(chat, /chat-danmaku/);
  assert.match(chat, /chat-pulse/);
  assert.match(chat, /chat-pulse-urgent/);
  assert.match(chat, /chat-pulse-go[^>]*>回牌桌/);
  assert.doesNotMatch(chat, /wx:else[^>]*bindtouchstart="glanceTable"/);
  assert.match(css, /--chat-head:46px/);
  assert.match(css, /--chat-head:44px/);
  assert.match(chat, /chat-echo-btn/);
  assert.match(chat, /adjust-position="{{false}}"/);
  assert.match(chat, /wx:if="{{!quickOnly}}" class="chat-footer /);
  assert.match(chat, /<input value="{{chatDraft}}"[^>]*maxlength="80"[^>]*bindconfirm="sendChatText"/);
  assert.match(chat, /<swiper .*chat-pages/);
  assert.doesNotMatch(chat, /<picker /);
  assert.match(chat, /bindtap="changeChatCategory"/);
  assert.match(chat, /{{item.short}}/);
  assert.match(chat, /class="chat-pill-text">{{item.text}}/);
  assert.match(chat, /class="chat-sender">[^]*?item.id === chatDivider[^]*?新消息/);
  assert.match(css, /\.chat-panel\s*\{[^}]*height:calc\([^}]*var\(--chat-row\) \* 4/);
  assert.match(css, /\.chat-pages\s*\{[^}]*var\(--chat-cell\) \* 2/);
  assert.match(chat, /wx:for="{{chatDanmaku}}" wx:key="id"/);
  assert.doesNotMatch(chat, /index === chatDanmaku.length - 1/);
  assert.match(css, /\.chat-danmaku\s*\{[^}]*left:var\(--voice-inset\);bottom:calc\(var\(--chat-key-top\) \+ 6px\)/);
  assert.match(css, /\.board:not\(\.h-board\) \.chat-danmaku\s*\{[^}]*--beside:min\(74vw,304px,[^}]*width:var\(--beside\)/);
  assert.match(css, /\.chat-danmaku-item\.chat-over-hand\s*\{[^}]*opacity:\.6;[^}]*backdrop-filter:none/);
  assert.match(chat, /chatHandOverlap\[item.id\].*?!wait.viewer.*?fx.kind !== 'deal'.*?!fx.seats\[me\].hideHand \|\| pendingDuels\[me\]/);
  assert.match(css, /--chat-key-top:calc\(var\(--voice-bottom\) \+ var\(--voice-height\)\)/);
  assert.match(css, /button\.voice-key\s*\{[^}]*bottom:var\(--voice-bottom\)[^}]*height:var\(--voice-height\)/);
  assert.match(css, /\.pop-self\.pop-sticker\s*\{[^}]*bottom:48%/);
  const holdemCss = fs.readFileSync(dir + "../holdem/index.wxss", "utf8");
  assert.doesNotMatch(holdemCss, /\.h-board \.(?:voice-key|voice-room|chat-entry|chat-danmaku)\s*\{[^}]*(?:bottom|left|right):\d/);
  assert.match(css, /\.chat-pop\.pop-sticker\s*\{[^}]*background:none/);
  assert.match(css, /button\.chat-quick-pill\s*\{[^}]*width:33.333/);
  assert.match(css, /button\.chat-sticker-key\s*\{[^}]*width:20%/);
  assert.match(css, /\.chat-quick-dock\s*\{[^}]*position:absolute[^}]*width:clamp\(140px,39vw,152px\)/);
  assert.doesNotMatch(chat, /1秒速发|不遮牌|chat-mode|chat-rec-tag|chat-muted-dot/);
  assert.doesNotMatch(fs.readFileSync(dir + "../holdem/sheets.wxml", "utf8"), /toggleChatBubbles|桌上聊天气泡/);
  assert.ok(chat.indexOf('class="chat-latest"') < chat.indexOf('class="chat-history"'));
  for (const page of ["index.wxml", "../holdem/index.wxml"]) {
    const markup = fs.readFileSync(dir + page, "utf8");
    assert.match(markup, /message:chatBubbles\[me\]/);
    assert.match(markup, /message:chatBubbles\[item.i\]/);
  }
});

test("局势推荐随倒计时变化，轮到自己、弃牌、结算和表决分别推荐，长按固定只占一个位置", async t => {
  const { page, calls, room } = setup(t);
  const d = page.data;
  const ids = () => d.chatDockPhrases.map(p => p.phraseId);
  const tap = dataset => ({ currentTarget: { dataset } });
  page.openChatQuickDock();
  assert.deepEqual(ids(), [8, 23, 19]);
  const patch = { left: 5 };
  page.refreshChatScene(patch);
  page.setData(patch);
  assert.deepEqual(ids(), [22, 9, 8]);
  assert.deepEqual(d.chatDockPhrases.map(p => !!p.suggested), [true, true, false]);
  const item = tap({ index: d.chatDockPhrases[2].index, type: "quick", fromDock: "1" });
  page.peekChatItem(item);
  assert.equal(d.chatPeek.spoken, true);
  await page.pickChatItem(item);
  assert.equal(calls.filter(c => c.action === "chat").length, 0);
  page.toggleChatPin();
  assert.deepEqual(ids(), [8, 22, 23]);
  assert.equal(d.chatDockPhrases[0].pinned, true);
  page.peekChatItem(tap({ type: "stickers", sticker: 27 }));
  assert.equal(d.chatPeek.detail, "我被看穿了");
  page.toggleChatPin();
  assert.deepEqual(ids(), [22, 9, 8]);
  assert.equal(d.chatDockStickers[0].sticker, 27);
  page.openTableChat(tap({ dock: "1" }));
  assert.equal(d.chatTab, "quick");
  assert.deepEqual(d.chatPages[0].items.slice(0, 3), d.chatDockPhrases);
  page.changeChatTab(tap({ tab: "stickers" }));
  assert.equal(d.chatTab, "stickers");
  page.peekChatItem(tap({ type: "stickers", sticker: 27 }));
  assert.equal(d.chatPeek.pinned, true);
  page.toggleChatPin();
  assert.equal(d.chatPin, "");
  page.dismissTableChat();
  for (const [state, expected] of [
    [{ turn: room.me }, [11, 12]],
    [{ players: room.hand.players.map((p,i) => ({ ...p, out: i === room.me })) }, [19, 21]],
    [{ turn: -1 }, [1, 20]],
    [{ turn: -1, vote: {} }, [18, 17]],
  ]) {
    page.room = { ...room, hand: { ...room.hand, ...state } };
    page.openChatQuickDock();
    assert.deepEqual(ids().slice(0, 2), expected);
    page.dismissChatQuickDock();
  }
});

test("最近四十条成功记录按账号和游戏隔离，定向互动不影响表情常用顺序", t => {
  const { page } = setup(t);
  const { recordUsage, choicesFor, pinChatChoice } = require("../packages/three-card/table/chat-choices");
  const top = () => choicesFor(page, "normal");
  for (let i = 0; i < 21; i++) recordUsage(page, { phraseId: 14 });
  for (let i = 0; i < 19; i++) recordUsage(page, { phraseId: 12 });
  assert.equal(top().dock[0].phraseId, 14);
  recordUsage(page, { phraseId: 12 });
  assert.equal(top().dock[0].phraseId, 12);
  recordUsage(page, { sticker: 9 });
  for (let i = 0; i < 5; i++) recordUsage(page, { sticker: 7, chatTarget: 0 });
  pinChatChoice(page, "q23");
  assert.equal(top().dock[0].phraseId, 23);
  page.data.holdem = true;
  assert.equal(top().dock[0].phraseId, 8);
  assert.equal(top().stickers[0].sticker, 9);
  assert.equal(top().pin, undefined);
  recordUsage(page, { phraseId: 27 });
  assert.equal(top().dock[0].phraseId, 27);
  page.data.holdem = false;
  assert.equal(top().dock[0].phraseId, 23);
  assert.equal(top().quick[0].phraseId, 12);
});

test("左侧保留最新三条，每条各计六秒，重复回执不续期，本人头像表情单独消失", t => {
  const { page, room, pulse } = setup(t, 8);
  const ids = () => page.data.chatDanmaku.map(m => m.id);
  const tick = ms => t.mock.timers.tick(ms);
  page.receive(pulse([row(1)]));
  tick(1000);
  const sticker = { id: 2, at: Date.now(), seat: room.me, sticker: 3 };
  page.receive(pulse([sticker]));
  tick(1000);
  page.receive(pulse([row(3)]));
  tick(1000);
  page.receive(pulse([sticker, row(4)]));
  assert.deepEqual(ids(), [2, 3, 4]);
  assert.equal(page.data.chatBubbles[room.me].side, "self");
  assert.equal(page.data.chatBubbles[room.me].sticker, 3);
  tick(2600);
  assert.equal(page.data.chatBubbles[room.me], undefined);
  assert.deepEqual(ids(), [2, 3, 4]);
  tick(1140);
  assert.deepEqual(page.data.chatDanmaku.map(m => m.leaving), [true, false, false]);
  tick(260);
  assert.deepEqual(ids(), [3, 4]);
  tick(1000);
  assert.deepEqual(ids(), [4]);
  tick(1000);
  assert.deepEqual(ids(), []);
  assert.equal(page.data.chatRows.length, 4);
  assert.equal(page.data.chatUnread, 3);
});

test("金花左侧消息按每行实际宽度和上移后的落点判断遮牌，旧测量不能覆盖新结果", async t => {
  const { page, pulse } = setup(t);
  const results = [];
  wx.nextTick = queueMicrotask;
  page.createSelectorQuery = () => {
    const selectors = [];
    const select = name => ({ boundingClientRect() { selectors.push(name); } });
    return { select, selectAll: select, exec(done) {
      assert.deepEqual(selectors, [".chat-danmaku", ".chat-danmaku-item", ".my-hand .card"]);
      const rows = page.data.chatDanmaku.map(m => ({
        dataset: { id: m.id }, left: 8, right: m.text.length >= 12 ? 225 : 90,
      }));
      results.push(top => done([{ bottom: 600, height: 30 }, rows, [{ left: 100, right: 173, top, bottom: 650 }]]));
    } };
  };
  const long = id => ({ ...row(id), text: "我就不信你这把还能拿豹子" });
  page.receive(pulse([long(1)]));
  await flush();
  results.shift()(570);
  assert.deepEqual(page.data.chatHandOverlap, { 1: true });
  page.receive(pulse([row(2)]));
  await flush();
  results.shift()(570);
  assert.deepEqual(page.data.chatHandOverlap, {}); // 第一行已移到牌上方，短消息够不到牌。
  page.receive(pulse([long(3)]));
  await flush();
  const stale = results.shift();
  page.onResize();
  await flush();
  results.shift()(520);
  assert.deepEqual(page.data.chatHandOverlap, { 1: true, 3: true });
  stale(570);
  assert.deepEqual(page.data.chatHandOverlap, { 1: true, 3: true });
  page.data.holdem = true;
  page.onResize();
  await flush();
  assert.equal(results.length, 0);
});

test("翻牌完成后重新判断，气泡只碰到斜牌外框的空角时不变淡", async t => {
  const { page, pulse } = setup(t);
  wx.nextTick = queueMicrotask;
  const select = () => ({ boundingClientRect() {} });
  const rows = [149, 233].map((right, i) => ({ dataset: { id: i + 1 }, left: 9, right }));
  const cards = [
    { left: 97, right: 199, top: 507, bottom: 629 },
    { left: 176, right: 254, top: 508, bottom: 613 },
    { left: 231, right: 333, top: 507, bottom: 629 },
  ];
  let bottom = 549;
  page.createSelectorQuery = () => ({
    select, selectAll: select, exec: done => done([{ bottom, height: 32 }, rows, cards]),
  });
  page.receive(pulse([row(1), row(2)]));
  await flush();
  assert.deepEqual(page.data.chatHandOverlap, { 2: true });
  bottom += 12;
  page.onHandMotionEnd({ detail: { animationName: "show-card" } });
  await flush();
  assert.deepEqual(page.data.chatHandOverlap, { 1: true, 2: true });
});

test("延迟到达的消息只显示剩余时间，不补播头像气泡，满六秒只留聊天记录", t => {
  const { page, pulse } = setup(t);
  const at = Date.now();
  page.receive(pulse([{ ...row(1), at: at - 6000 }, { ...row(2), at: at - 5200, quickSticker: 3 }]));
  assert.deepEqual(page.data.chatBubbles, {});
  assert.deepEqual(page.data.chatDanmaku.map(m => m.id), [2]);
  t.mock.timers.tick(799);
  assert.equal(page.data.chatDanmaku.length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(page.data.chatDanmaku, []);
  assert.equal(page.data.chatRows.length, 2);
});

test("同款按五秒内不同座位聚合，穿插其他消息不中断，回执不重复响，手输同文不计", t => {
  const { page, room, pulse } = setup(t);
  const alerts = [];
  page.audio.chatMessage = (...args) => alerts.push(args);
  const phrase = (id, seat) => ({ ...row(id, seat), quickSticker: 3, text: "好牌！" });
  const latest = () => page.data.chatDanmaku.at(-1);
  page.receive(pulse([phrase(1, 0)]));
  page.receive(pulse([phrase(1, 0)]));
  assert.deepEqual(alerts, [[8, true]]);
  page.receive(pulse([row(2), row(3)]));
  t.mock.timers.tick(1000);
  page.receive(pulse([phrase(4, 2), phrase(5, 2)]));
  assert.deepEqual(page.data.chatDanmaku.map(m => m.id), [2, 3, 5]);
  assert.deepEqual(latest().seats, [0, 2]);
  assert.ok(latest().canEcho);
  page.receive(pulse([phrase(6, room.me)]));
  assert.deepEqual(latest().seats, [0, 2, 1]);
  assert.equal(latest().canEcho, false);
  assert.deepEqual(alerts.at(-1), [8, false]);
  page.receive(pulse([{ ...row(7), text: "好牌！" }]));
  assert.deepEqual(latest().seats, [0]);
  assert.deepEqual(alerts.at(-1), [0, true]);
  t.mock.timers.tick(4000);
  page.receive(pulse([phrase(8, 2)]));
  assert.deepEqual(latest().seats, [2]);
});

test("头像互动正确发送到零号座位，和普通表情分离，换座后不误发，比牌仍优先", async t => {
  const { page, calls, room } = setup(t);
  const tap = dataset => ({ currentTarget: { dataset } });
  page.api.send = async cmd => {
    calls.push(cmd);
    return { messages: [{ ...row(1, room.me), text: "", sticker: cmd.sticker, chatTarget: cmd.chatTarget }] };
  };
  page.openChatReactions(tap({ i: 0 }));
  await page.sendChatReaction(tap({ sticker: 7 }));
  assert.equal(calls.at(-1).chatTarget, 0);
  assert.equal(page.data.chatBubbles[0].sticker, 7);
  assert.ok(Number.isFinite(page.data.chatBubbles[0].dx));
  assert.equal(page.data.chatMeta[1].reaction, "给牌友0递了杯茶");
  assert.equal(page.data.chatDanmaku[0].canEcho, false);
  page.openChatReactions(tap({ i: 0 }));
  page.room.members[0].id = 101;
  await page.sendChatReaction(tap({ sticker: 2 }));
  assert.equal(calls.filter(c => c.action === "chat").length, 1);
  page.canChooseOpponent = () => true;
  let selected;
  page.selectOpponent = e => { selected = e.currentTarget.dataset.n; };
  page.openChatReactions(tap({ i: 2, n: 2 }));
  assert.equal(selected, 2);
  assert.equal(page.data.chatRecipient, null);
});

test("金花等待页共享聊天游标，准备时不收起，首局保留历史、未读和草稿", async t => {
  const { page, room, calls } = setup(t);
  const d = page.data;
  const lobby = { ...room, chatId: "test-chat", version: 6, voiceEpoch: 0, hand: null,
    members: room.members.map(p => ({ ...p, ready: p.id !== 2 })) };
  page.receive(lobby);
  assert.equal(d.chatReady, true);
  assert.equal(d.chatPreview, null);
  assert.equal(d.chatPulse.statusText, "2/3 已准备 · 等你准备");
  const msg = (id, seat) => ({ id, seat, text: "快点呀", quickSticker: 19, at: Date.now() });
  page.receive({ ...lobby, messages: [msg(1, 0), msg(2, 2), msg(3, 2)] });
  assert.deepEqual(d.chatPreview.seats, [0, 2]);
  assert.equal(d.chatPreview.canEcho, true);
  assert.equal(d.chatUnread, 3);
  assert.equal(d.chatBubbles[2].quickSticker, 19);
  assert.deepEqual(d.chatDanmaku.map(m => m.id), [3]);
  assert.deepEqual(d.chatDanmaku[0].seats, [0, 2]);
  assert.equal(d.chatDanmaku[0].canEcho, true);
  t.mock.timers.tick(5500);
  assert.deepEqual(d.chatBubbles, {});
  assert.equal(d.chatPreview.id, 3);
  page.api.send = async cmd => {
    calls.push(cmd);
    return cmd.action === "chat" ? { messages: [msg(4, room.me)] } :
      { code: lobby.code, version: page.room.version, now: Date.now() };
  };
  await page.echoChatMessage({ currentTarget: { dataset: { id: 3 } } });
  assert.equal(calls.at(-1).phraseId, 22);
  assert.equal(calls.at(-1).chatAfter, 3);
  assert.equal(d.chatPreview.canEcho, false);
  page.openChatQuickDock();
  assert.deepEqual(d.chatDockPhrases.map(p => p.text), ["快点呀", "等我一下", "再喊一位"]);
  assert.deepEqual(d.chatDockStickers.map(p => p.sticker), [19, 2, 7, 1]);
  page.openTableChat({ currentTarget: { dataset: { dock: "1" } } });
  await flush();
  assert.equal(d.chatUnread, 0);
  assert.equal(d.chatDivider, 1);
  assert.deepEqual(d.chatPages[0].items.map(p => p.phraseId), [22, 32, 33, 12, 34, 10]);
  page.editChat(input("等我一下"));
  page.receive({ ...lobby, version: 7, members: room.members }, { action: "ready" });
  assert.equal(d.chatOpen, true);
  assert.equal(d.chatPulse.statusText, "3/3 已准备 · 等房主开局");
  page.dismissTableChat();
  page.receive({ code: room.code, version: 7, now: Date.now(), messages: [msg(5, 2)] });
  assert.equal(d.chatUnread, 1);
  assert.equal(d.chatDanmaku.at(-1).id, 5);
  page.openChatQuickDock();
  page.receive({ ...room, version: 8, chatId: lobby.chatId, voiceEpoch: 0,
    hand: { ...room.hand, events: [{ kind: "deal", at: Date.now() }] } });
  assert.equal(d.chatQuickOpen, false);
  assert.equal(d.chatPreview, null);
  assert.equal(d.chatLast, 5);
  assert.equal(d.chatRows.length, 5);
  assert.equal(d.chatUnread, 1);
  assert.equal(d.chatDraft, "等我一下");
  assert.equal(d.chatMeta[5].round, 0);
  assert.deepEqual(d.chatBubbles, {});
  assert.deepEqual(d.chatDanmaku, []);
  page.receive({ code: room.code, version: 8, now: Date.now(), messages: [row(6, 2)] });
  assert.equal(d.chatMeta[6].showRound, true);
});

test("两种玩法的等待页都沿用牌桌抽屉高度，展开时移除操作栏，收起时共用左侧气泡", () => {
  const read = file => fs.readFileSync(__dirname + "/../packages/three-card/table/" + file, "utf8");
  const css = read("lobby-chat.wxss");
  assert.doesNotMatch(css, /\.chat-panel[^{]*\{[^}]*height\s*:/);
  assert.doesNotMatch(css, /\.chat-mask[^{]*\{[^}]*bottom\s*:/);
  for (const page of ["index.wxml", "../holdem/index.wxml"]) {
    assert.match(read(page), /<view wx:if="{{!chatOpen}}" class="lobby-dock /);
  }
  for (const view of ["chat.wxml", "lobby-chat.wxml"]) assert.match(read(view), /is="chat-danmaku-item"/);
  assert.match(read("lobby-chat.wxml"), /chatDanmaku.length - \(chatLobbyLines \|\| 1\)/);
});

test("等待页只弹新消息，按空隙展示最新三条，点击定位并在收起后恢复预览", async t => {
  const { page, room } = setup(t);
  const d = page.data;
  const lobby = { ...room, version: 6, hand: null, voiceEpoch: 6, messages: [row(1)] };
  const dock = { top: 510, bottom: 753 };
  const foot = { bottom: 398 };
  const viewport = { scrollTop: 0 };
  wx.nextTick = queueMicrotask;
  page.createSelectorQuery = () => ({
    select() { return this; }, boundingClientRect() { return this; },
    selectViewport() { return this; }, scrollOffset() { return this; },
    exec: cb => cb?.([foot, dock, viewport]),
  });
  page.receive(lobby);
  await flush();
  assert.equal(d.chatLobbyLines, 3);
  assert.deepEqual(d.chatDanmaku, []);
  page.receive({ ...lobby, messages: [row(2), row(3), row(4), row(5)] });
  await flush();
  assert.deepEqual(d.chatDanmaku.map(m => m.id), [3, 4, 5]);
  assert.equal(d.chatPreview.id, 5);
  assert.deepEqual(d.chatBubbles, {});
  dock.top = 365;
  dock.bottom = 600;
  page.onResize();
  await flush();
  assert.equal(d.chatLobbyLines, 0);
  page.onPageScroll({ scrollTop: 71 });
  assert.equal(d.chatLobbyLines, 1);
  page.onPageScroll({ scrollTop: 102 });
  assert.equal(d.chatLobbyLines, 2);
  page.openTableChat({ currentTarget: { dataset: { id: 4 } } });
  assert.equal(d.chatAnchor, "msg-4");
  assert.deepEqual(d.chatDanmaku, []);
  page.glanceTable();
  assert.equal(d.chatGlance, true);
  page.endGlanceTable();
  assert.equal(d.chatGlance, false);
  assert.equal(d.chatOpen, true);
  page.receive({ ...lobby, messages: [row(6)] });
  assert.deepEqual(d.chatDanmaku, []);
  page.dismissTableChat();
  await flush();
  assert.deepEqual(d.chatDanmaku.map(m => m.id), [6]);
  t.mock.timers.tick(6000);
  assert.deepEqual(d.chatDanmaku, []);
  assert.equal(d.chatPreview.id, 6);
});

test("房间聊天可以直达输入、给指定座位送表情，座位重排时清理旧互动", async t => {
  const { page, room, calls } = setup(t, 5);
  const d = page.data;
  const lobby = { ...room, version: 6, hand: null, voiceEpoch: 6, messages: [row(1)] };
  page.receive(lobby);
  assert.equal(d.chatPreview.text, "消息1");
  assert.deepEqual(d.chatBubbles, {});
  page.api.send = async cmd => {
    calls.push(cmd);
    if (cmd.action === "sync") return { code: lobby.code, version: 6, now: Date.now() };
    return { messages: [{ id: cmd.chatAfter + 1, seat: room.me, at: Date.now(), text: cmd.text, sticker: cmd.sticker, chatTarget: cmd.chatTarget }] };
  };
  const tap = dataset => ({ currentTarget: { dataset } });
  page.openTableChat(tap({ compose: "1" }));
  await flush();
  assert.equal(d.chatFocus, true);
  assert.equal(d.chatTab, "");
  page.editChat(input("到齐了吗"));
  await page.sendChatText();
  assert.equal(d.chatPreview.text, "到齐了吗");
  page.dismissTableChat();
  page.openChatReactions(tap({ i: 4 }));
  await page.sendChatReaction(tap({ sticker: 7 }));
  assert.equal(calls.at(-1).chatTarget, 4);
  assert.equal(d.chatPreview.canEcho, false);
  assert.match(d.chatPreview.text, /牌友4/);
  assert.equal(d.chatBubbles[4].seat, 1);
  assert.ok(d.chatBubbles[4].dy < 0);
  page.openChatReactions(tap({ i: 3 }));
  page.receive({ ...lobby, version: 7, voiceEpoch: 7, messages: [], members: room.members.slice(0, 4) });
  assert.equal(d.chatRecipient, null);
  assert.equal(d.chatPreview, null);
  assert.deepEqual(d.chatRows, []);
  page.receive({ ...lobby, version: 8, me: -1, viewer: room.members[1] });
  assert.equal(d.chatReady, false);
  page.openTableChat();
  assert.equal(d.chatOpen, false);
});
