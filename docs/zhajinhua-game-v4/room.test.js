const test = require("node:test");
const assert = require("node:assert/strict");
const { createDemo } = require("./room");

function setup() {
  let now = 100000;
  const demo = createDemo(() => now);
  demo.automatic(false);
  const send = (action, fields) =>
    demo.send({ action, code: demo.room?.code, version: demo.room?.version, ...fields });
  const create = () => {
    send("create", { title: "周末好友局", name: "小北", password: "666666", limit: 3, cap: 10 });
    demo.addFriend();
    demo.addFriend();
    for (const i of [1, 2]) demo.step(i, { action: "ready", yes: true });
    return send("start");
  };
  return {
    demo,
    send,
    create,
    tick: (ms) => {
      now += ms;
    },
  };
}

test("聊天演示按序补收牌友消息和自己的表情，出牌版本与时限不变", () => {
  const { demo, create, send } = setup();
  const room = create();
  assert.equal(room.chatEnabled, true);
  const notices = [];
  const stop = demo.watch({ roomId: room.code, onStatus() {}, onInvalidate: (...args) => notices.push(args) });
  demo.step(1, { action: "chat", text: "你有好牌吧？" });
  assert.deepEqual(notices, [[room.version, 1]]);
  const reply = send("chat", { sticker: 3, chatAfter: 0 });
  assert.equal(reply.messages[0].text, "你有好牌吧？");
  const snapshot = send("sync", { chatAfter: 1 });
  assert.equal(snapshot.version, room.version);
  assert.equal(snapshot.hand.deadline, room.hand.deadline);
  assert.deepEqual(snapshot.messages, [reply.messages[1]]);
  assert.equal(snapshot.messages[0].sticker, 3);
  assert.deepEqual(send("sync", { chatAfter: 2 }).messages, []);
  stop();
});

test("加入需要正确的房间号和密码，支持取消准备与离开", () => {
  const { demo, send } = setup();
  const credentials = { name: "小北", code: "683291", password: "666666" };
  assert.throws(() => send("join", { ...credentials, code: "111111" }), { code: "score_not_found" });
  assert.throws(() => send("join", { ...credentials, password: "123456" }), {
    code: "score_room_password_invalid",
  });
  const guest = send("join", credentials);
  assert.equal(guest.me, 2);
  assert.equal(new Set(guest.members.map((m) => m.avatar)).size, 3);
  assert.equal(guest.invite, "");
  assert.throws(() => send("rename", { name: "小芸" }), { code: "score_nickname_conflict" });
  assert.equal(send("ready", { yes: true }).members[2].ready, true);
  assert.throws(() => send("start"), { code: "score_action_forbidden" });
  assert.equal(send("ready", { yes: false }).members[2].ready, false);
  assert.deepEqual(send("leave"), { left: true });
  assert.equal(demo.room, null);
});

test("首轮看牌对同桌保密，超时弃牌，重放过期指令不会重复记分", () => {
  const { demo, create, send, tick } = setup();
  const first = create();
  assert.ok(first.hand.players.every((p) => !p.cards));
  const looked = send("look");
  assert.equal(looked.hand.players[0].cards.length, 3);
  assert.equal(demo.choose(1).hand.players[0].cards, undefined);
  demo.choose(0);
  tick(30001);
  assert.throws(() => send("call"), { code: "score_version_conflict" });
  const next = send("sync");
  assert.equal(next.hand.players[0].out, "超时弃牌");
  assert.equal(next.hand.turn, 1);
  tick(30001);
  assert.equal(send("sync").records.length, 1);
  assert.equal(send("sync").records.length, 1);
});

test("直接确认比牌只提交一次，无效对手不扣分", () => {
  const { demo, create, send } = setup();
  create();
  for (const i of [0, 1, 2]) demo.step(i, { action: "call" });
  const before = send("sync");
  assert.throws(() => send("compare", { target: 0 }));
  const next = send("compare", { target: 1 });
  assert.equal(next.version, before.version + 1);
  assert.equal(next.hand.pot, before.hand.pot + 1);
  assert.deepEqual(next.hand.events.slice(-3).map(e => e.kind), ["startDuel", "challenge", "duel"]);
});

test("取消比牌与确认对手使用和线上播报一致的事件", () => {
  const { demo, create, send } = setup();
  create();
  for (const i of [0, 1, 2]) demo.step(i, { action: "call" });
  send("startDuel");
  assert.equal(send("cancelDuel").hand.events.at(-1).kind, "cancel");
  demo.step(1, { action: "startDuel" });
  demo.step(1, { action: "compare", target: 2 });
  const kinds = send("sync").hand.events.map(e => e.kind);
  assert.deepEqual(kinds.slice(-3), ["startDuel", "challenge", "duel"]);
});

test("续局时确认退房只释放自己的座位，其他人回等待页并保留上局", () => {
  const { demo, create, send } = setup();
  create();
  while (!demo.room.game.result) demo.step(demo.room.game.turn, { action: "fold" });
  const poll = send("rematch").rematch.id;
  const room = demo.room;
  demo.choose(1);
  assert.throws(() => send("leave", { poll: poll + 1 }));
  assert.equal(send("leave", { poll }).left, true);
  assert.equal(room.members.length, 2);
  assert.equal(room.game, null);
  assert.equal(room.rematch, null);
  assert.equal(room.records.length, 1);
});

test("全场表决、喜钱、再来一局和舍弃未完成局的总结算", () => {
  const { demo, create, send } = setup();
  create();
  const g = demo.room.game;
  [
    [12, 25, 38],
    [1, 14, 6],
    [10, 18, 34],
  ].forEach((cards, i) => {
    g.players[i].cards = cards;
  });
  send("raise", { price: 5 });
  for (const i of [1, 2]) demo.step(i, { action: "call" });
  const poll = send("propose").hand.vote.id;
  for (const i of [1, 2]) demo.step(i, { action: "vote", yes: true, poll });
  const result = send("sync");
  assert.equal(result.hand.players[0].bonus, 40);
  assert.ok(result.records[0].players.every((p) => !p.cards));
  const rematch = send("rematch").rematch.id;
  for (const i of [1, 2]) demo.step(i, { action: "respond", yes: true, poll: rematch });
  const next = send("sync");
  assert.equal(next.hand.number, 2);
  assert.equal(next.hand.turn, 1);
  const { final } = send("settle", { cents: 50 });
  assert.equal(final.excluded, 2);
  assert.deepEqual(
    final.rows.map((p) => p.amount),
    [2600, -1300, -1300],
  );
  assert.deepEqual(
    final.transfers.map((t) => t.amountCents),
    [1300, 1300],
  );
});
