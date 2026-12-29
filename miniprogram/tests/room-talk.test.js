const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { Room } = require("../packages/zombie/room");
const { chatMethods } = require("../packages/three-card/table/chat");
const { mediaMethods } = require("../packages/three-card/shared/table-tools");
const { TableVoice } = require("../packages/three-card/table/voice");
const { phraseAt } = require("../packages/three-card/table/chat-choices");

let definition;
global.Component = config => { definition = config; };
require("../packages/three-card/room-talk/index");
delete global.Component;
global.wx = {
  getStorageSync: () => "", setStorageSync() {}, nextTick: cb => cb(),
  showToast() {}, vibrateShort() {},
};

function setup(t, game, send) {
  const owner = {
    game: { code: "123456" }, data: { box: { w: 390, h: 700, bottom: 10 } },
    room: { paired: true }, visible: true, live: () => true, setData() {},
  };
  const ui = {
    ...definition.methods, data: structuredClone(definition.data), seq: 0,
    setData(patch, cb) { Object.assign(this.data, patch); cb?.(); },
  };
  ui.chat = new TableVoice(ui);
  t.after(() => ui.suspendTalk());
  const api = { storage: game, current: () => true, send };
  const state = {
    game, code: owner.game.code, epoch: game === "zombie" ? 0 : 1,
    members: [{ name: "阿辰" }, { name: "小满" }], me: 0, turn: 0, step: 3,
  };
  const connect = async patch => {
    ui.connectRoom(owner, api, { ...state, ...patch });
    await new Promise(resolve => setImmediate(resolve));
  };
  return { ui, connect };
}

for (const game of ["gomoku", "xiangqi"]) {
  test(game + " 聊天跟随棋桌随机头像，自选照片优先", async t => {
    const { ui, connect } = setup(t, game, async () => ({ messages: [] }));
    const members = [{ name: "甲", avatarPreset: "island" }, { name: "乙", avatarPreset: "fox" }];
    await connect({ me: 1, members });
    assert.deepEqual(ui.data.members.map(p => p.presetKey), ["avatars/island.jpg", "avatars/fox.jpg"]);
    await connect({ me: 1, playing: true, members: [members[0], { name: "乙", avatarUrl: "/avatars/boy-cap.jpg", avatarPreset: "boy-cap" }] });
    assert.equal(ui.data.self.photo, true);
    assert.match(ui.data.self.image, /boy-cap\.jpg$/);
    assert.equal(new Set(ui.data.members.flatMap(p => [p.presetKey, p.backupKey])).size, 4);
    assert.doesNotMatch(ui.data.self.presetKey, /boy-|girl-/);
  });
}

for (const [game, special] of [["gomoku", "小心双三"], ["xiangqi", "将军！"], ["zombie", "跟紧我"]]) {
  test(game + " uses the poker picker, preview, unread state and voice controls", async t => {
    const calls = [];
    const { ui, connect } = setup(t, game, async request => {
      calls.push(request);
      if (request.action === "voice") return { ticket: game + "-ticket" };
      if (request.action === "chatSync" && !request.chatAfter) {
        return { messages: [{ id: 1, at: Date.now(), seat: 1, text: "收到", quickSticker: 6 }] };
      }
      return { messages: [] };
    });
    assert.equal(ui.sendTableMessage, chatMethods.sendTableMessage);
    assert.equal(ui.voiceMain, mediaMethods.voiceMain);
    await connect({ playing: false });
    assert.equal(ui.chat.key, "");
    assert.equal(ui.data.chatUnread, 1);
    assert.equal(ui.data.chatPreview.text, "收到");
    await ui.echoChatMessage({ currentTarget: { dataset: { id: 1 } } });
    assert.equal(calls.at(-1).phraseId, 144);
    assert.equal(calls.at(-1).chatAfter, 1);
    ui.openTableChat();
    assert.equal(ui.data.chatUnread, 0);
    assert.ok(ui.data.chatPages[0].items.some(p => p.text === "可以开啦"));
    await connect({ playing: true });
    assert.equal(ui.data.chatOpen, false);
    assert.equal(ui.data.chatPulse.myTurn, game !== "zombie");
    assert.ok(ui.chat.key);
    ui.openTableChat();
    const phrase = ui.data.chatPages[0].items.find(p => p.text === special);
    assert.ok(phrase);
    await ui.sendChatQuick({ currentTarget: { dataset: { index: phrase.index } } });
    assert.equal(calls.at(-1).phraseId, phrase.phraseId);
    assert.equal(calls.at(-1).text, undefined);
    ui.dismissTableChat();
    let receive, closed = false;
    wx.createWebAudioContext = () => ({ close() {} });
    wx.connectSocket = ({ url }) => {
      assert.ok(url.endsWith("/realtime/ws?ticket=" + game + "-ticket"));
      return {
        onMessage(cb) { receive = cb; }, onError() {}, onClose() {},
        close() { closed = true; },
      };
    };
    ui.voiceMain();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.at(-1).action, "voice");
    receive({ data: JSON.stringify([{ seat: 0, mic: false }, { seat: 1, mic: true }]) });
    assert.equal(ui.data.voice.joined, true);
    assert.equal(ui.data.voice.mic, false);
    assert.equal(ui.data.voice.count, 2);
    ui.voiceManage();
    assert.equal(ui.data.voicePanel, true);
    ui.suspendTalk();
    assert.equal(ui.chat.joined, false);
    assert.equal(ui.data.voicePanel, false);
    assert.equal(closed, true);
  });
}

test("a replaced board seat cannot inherit late chat responses from the previous epoch", async t => {
  let resolveOld;
  const { ui, connect } = setup(t, "gomoku", req => req.voiceEpoch === 1
    ? new Promise(resolve => { resolveOld = resolve; })
    : Promise.resolve({ messages: [] }));
  await connect({ epoch: 1 });
  await connect({ epoch: 2 });
  resolveOld({ messages: [{ id: 1, seat: 1, at: Date.now(), text: "旧消息" }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ui.data.chatRows, []);
  assert.equal(ui.data.chatUnread, 0);
});

test("squad media stays on the current seat socket and settles on disconnection", async () => {
  let sent, sequence;
  const room = new Room({});
  room._id = "guest";
  room.onTalk = id => { sequence = id; };
  const link = room._link = { open: true, task: { send: msg => { sent = JSON.parse(msg.data); } } };
  room._receive({
    type: "welcome", paired: true, role: 0, token: "t".repeat(32),
    invite: "i".repeat(32), talkId: "s".repeat(32),
  }, link, { type: "create" });
  const pending = room.sendMedia({ action: "voice", code: room.invite });
  assert.deepEqual(sent, { type: "media", data: { id: 1, command: { action: "voice" } } });
  room._receive({ type: "media", id: 1, ticket: "ticket" }, link);
  assert.equal((await pending).ticket, "ticket");
  room._receive({ type: "chatChanged", sequence: 4 }, link);
  assert.equal(sequence, 4);
  const sync = room.sendMedia({ action: "chatSync", chatAfter: 0 });
  room.suspend();
  await assert.rejects(sync, { isNetworkError: true });
  await assert.rejects(room.sendMedia({ action: "voice" }), { isNetworkError: true });
});

test("the three games agree with the server on every quick phrase and sticker", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../backend/internal/score/duo_chat.go"), "utf8");
  const catalog = new Map([...source.matchAll(/(\d+):\s*\{"\w+", "([^"]+)", (\d+)\}/g)]
    .map(([, id, text, sticker]) => [Number(id), [text, Number(sticker)]]));
  const page = { data: { talkGame: "gomoku" } };
  assert.ok(catalog.size > 0);
  for (let i = 0, p; (p = phraseAt(page, i)); i++) {
    assert.deepEqual(catalog.get(p.phraseId), [p.text, p.sticker]);
    catalog.delete(p.phraseId);
  }
  assert.equal(catalog.size, 0);
});

test("compact board layout reserves a row only during online play with room chat", () => {
  const { boardHeight } = require("../utils/board-view");
  for (const chess of [true, false]) {
    for (const windowHeight of [568, 668, 780]) {
      const info = { windowHeight };
      const local = { phase: "playing", mode: "ai" };
      const old = { phase: "playing", code: "123456" };
      const online = { ...old, voiceEpoch: 1 };
      const full = boardHeight(info, local, chess);
      assert.equal(boardHeight(info, old, chess), full);
      assert.equal(full - boardHeight(info, online, chess), windowHeight <= 700 ? 56 : 66);
      assert.equal(boardHeight(info, { ...online, phase: "result" }, chess),
        boardHeight(info, { ...old, phase: "result" }, chess));
    }
  }
});
