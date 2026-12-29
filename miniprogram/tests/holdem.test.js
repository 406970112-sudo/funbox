require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const holdem = require("../utils/holdem-link");
const battle = require("../utils/battle-link");
const { battleStorage, session, guestKey } = require("../utils/battle-api");
const { project, raiseOptions, describe, standings } = require("../packages/three-card/holdem/view");
const { buildPosterModel } = require("../utils/score-poster");
const { searchTools, discoverPath } = require("../utils/discover-entries");
const { saveRecentBattleRoom, getRecentScoreRoom } = require("../utils/score-session");

const event = dataset => ({currentTarget: {dataset}});
const room = (count = 6, me = 0) => {
  const members = Array.from({ length: count }, (_, i) => ({ id: i+1, name: "玩家"+i, ready: true, avatar: i }));
  const players = members.map((p, i) => ({
    ...p, totalNet: 0, paid: i === 0 ? 2 : i < 3 ? 8 : i === 3 ? 1 : 0,
    streetPaid: i === 0 ? 2 : i < 3 ? 8 : i === 3 ? 1 : 0,
    hole: i === me ? ["As", "Kh"] : [], folded: i > 2,
  }));
  return {
    roomId: "table-1", code: "123456", title: "周末", members, me, memberId: me+1, completed: 0, phase: "playing",
    version: 12, playVersion: 9, now: Date.now(), voiceEpoch: 3, limit: 6, chatEnabled: me >= 0,
    rules: { bigBlind: 2, cap: 20, turnSeconds: 30 },
    hand: {
      players, mine: players[me], pot: 19, number: 1, street: "preflop", turn: 0, turnId: 5, highest: 8,
      dealer: count-2, smallBlind: count-1, bigBlind: 0, deadline: Date.now()+30000, events: [],
      legal: me === 0 ? { callBy: 6, minRaiseTo: 14, maxRaiseTo: 20, fold: true } : undefined,
    },
  };
};
function handEnd(me = 0) {
  const r = room(2, me);
  r.phase = "handEnd";
  r.completed = 1;
  Object.assign(r.hand, { turn: -1, deadline: 0, legal: null, pot: 2, winners: [0], reason: "fold",
    events: [{ seat: 1, kind: "fold", street: "preflop", potAfter: 2 }] });
  Object.assign(r.hand.players[0], { hole: [], paid: 1, award: 2, refund: 1, handNet: 1, totalNet: 1 });
  Object.assign(r.hand.players[1], { hole: [], paid: 1, award: 0, folded: true, foldStreet: "preflop", handNet: -1, totalNet: -1 });
  return r;
}
function voting(r) {
  return { ...r, version: r.version + 1, phase: "rematch",
    rematch: { id: r.version + 1, yes: [1], deadline: Date.now() + 30000 } };
}
function mount(t, store = { [guestKey]: "local-session" }) {
  global.wx = {
    getStorageSync: key => store[key] || "", setStorageSync: (key, v) => { store[key] = v; },
    removeStorageSync: key => { delete store[key]; }, showToast() {},
  };
  let page;
  global.Page = def => { page = def; };
  const file = require.resolve("../packages/three-card/holdem/index");
  delete require.cache[file];
  require(file);
  Object.assign(page, {
    _tplPlacement: "home", active: true,
    setData(patch, done) {
      for (const [name, value] of Object.entries(patch)) {
        const keys = name.split("."), key = keys.pop();
        keys.reduce((v,k) => v[k], this.data)[key] = value;
      }
      done?.();
    },
    api: { current: () => true, storage: "test-rooms", username: "" },
    subscribe() {}, loadInviteCode() {},
  });
  page.onLoad({});
  t.after(() => {
    page.onUnload();
    delete require.cache[file];
    delete global.Page;
    delete global.wx;
  });
  return { page, store };
}

test("德州的邀请、入口、最近房间以及请求路由与炸金花分开", async t => {
  const { store } = mount(t);
  const token = "abcDE-_" + "f".repeat(15);
  for (const from of ["home", "discover", "recent"]) {
    const path = holdem.invitePath(token, from);
    assert.deepEqual(holdem.inviteFrom(path), { from, invite: token });
    assert.deepEqual(holdem.inviteFrom("th_"+from[0]+"_"+token), { from, invite: token });
    assert.equal(battle.inviteFrom(path), null);
    assert.equal(holdem.inviteFrom(battle.invitePath(token,from)), null);
  }
  assert.equal(holdem.inviteFrom("th_h_bad"), null);
  assert.equal(discoverPath("holdem"), holdem.PAGE);
  assert.equal(searchTools("德州", { holdem:"hidden" }).length, 0);
  assert.ok(searchTools("德州", { holdem:"visible" }).some(p => p.id === "holdem"));
  const sent = [];
  wx.request = cmd => { sent.push(cmd); cmd.success({ statusCode: 200, data: {} }); };
  for (const game of ["holdem", "threeCard"]) await session("home",game).send({action:"join"});
  assert.match(sent[0].url, /\/holdem\?placement=home$/);
  assert.match(sent[1].url, /\/three-card\?placement=home$/);
  assert.ok(sent.every(req => req.data.waitlist && req.header["X-Battle-Key"] === store[guestKey]));
  assert.notEqual(battleStorage("user","holdem"), battleStorage("user","threeCard"));
  saveRecentBattleRoom(room(), "holdem");
  assert.equal(getRecentScoreRoom().tableId, "table-1");
  assert.match(holdem.resumePath("123456","table-1"), /roomId=table-1/);
});
test("从建房模板使用默认 20 分、1 / 2 和 30 秒，保留前导零", async t => {
  const { page } = mount(t);
  const d = page.data.draft;
  assert.deepEqual([d.limit,d.cap,d.bigBlind,d.turnSeconds], [6,20,2,30]);
  page.setCreateField("bigBlind",10);
  page.setCreateField("cap",4);
  assert.equal(d.bigBlind,2);
  page.setCreateField("cap",20);
  page.setCreateField("password","0031");
  page.setCreateField("name","小周");
  let cmd;
  page.api.send = async c => {
    cmd = c;
    return { ...room(2), hand: null, phase: "waiting", invite: "a".repeat(22), lobbyId: 10 };
  };
  assert.equal(await page.create(),true);
  assert.equal(cmd.password,"0031");
  assert.equal(cmd.cap,20);
  assert.ok(cmd.requestId);
  assert.equal(page.data.mode,"lobby");
  assert.equal(page.data.password,"0031");
  assert.equal(page.data.canStart,true);
  assert.equal(page.onShareAppMessage().path,holdem.invitePath("a".repeat(22),"home"));
});
test("加至 20 只追加 18，非法数值、其他人的回合与过期底单都不能提交", async t => {
  const { page } = mount(t);
  const v = room();
  page.receive(v);
  assert.equal(page.data.hand.mine.total,"0");
  assert.deepEqual(page.data.hand.mine.hole.map(c=>c.rank), ["A","K"]);
  page.openSheet("raise");
  for (const invalid of ["","13","21","2000","-1","1.5","1e1"]) {
    assert.equal(raiseOptions(page.data.hand,invalid).valid,false);
  }
  page.pickRaise(event({n:20}));
  assert.equal(page.data.raise.extra,18);
  const after = structuredClone(v);
  after.hand.turn = 1;
  after.hand.turnId++;
  after.hand.events.push({ kind: "raise", seat: 0, paidDelta: 18, potAfter:37, to:20 });
  after.hand.pot=37;
  after.hand.highest=20;
  after.hand.legal=null;
  after.version++;
  const sent=[];
  page.api.send=async c=>{ sent.push(c); return after; };
  await Promise.all([page.confirmRaise(),page.confirmRaise()]);
  assert.equal(sent.length,1);
  assert.equal(sent[0].to,20);
  assert.equal(sent[0].turnId,5);
  assert.equal(sent[0].playVersion,9);
  assert.equal(page.data.sheet,"");
  page.receive(v);
  assert.equal(page.room.version,after.version);
  await page.confirmRaise();
  assert.equal(sent.length,1);
});
test("确认中重试使用同一编号，心跳保留手牌与聊天", async t => {
  const { page } = mount(t);
  const state=room();
  page.receive(state);
  const sent=[];
  page.api.send=async c=>{
    sent.push(c);
    if(sent.length===1) throw Object.assign(new Error(),{isNetworkError:true});
    if(c.action==="sync") return {roomId:state.roomId,version:state.version,now:Date.now(),
      messages:[{ id:1,seat:1,text:"好牌！",at:Date.now() }]};
    return state;
  };
  await page.action(event({action:"call"}));
  assert.equal(page.data.retryWrite,true);
  await page.retry();
  assert.equal(sent[1].requestId,sent[0].requestId);
  await page.sync();
  await page.sync();
  assert.equal(page.data.hand.mine.hole.length,2);
  assert.equal(page.data.chatRows.length,1);
  assert.equal(page.data.chatLast,1);
});
test("德州换人不关聊天，推送与时钟共用一次单震、一次双震，切回牌桌再打开不补震", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100000 });
  const { page } = mount(t);
  page.sync = () => {};
  const buzz = [];
  wx.vibrateShort = ({ type }) => buzz.push(type);
  const state = room(3);
  state.rules.turnSeconds = 60;
  state.hand.events = [{ seat: 1, kind: "call", paidDelta: 6 }];
  state.hand.deadline = Date.now() + 60000;
  const other = { ...state, version: 11, hand: { ...state.hand, turn: 1, turnId: 4, legal: null } };
  page.receive(other);
  page.openTableChat();
  page.editChat({ detail: { value: "我再想想" } });
  page.chatKeyboardChange({ type: "focus", detail: { height: 300 } });
  page.receive(state);
  page.receive(state);
  assert.equal(page.data.chatPulse.myTurn, true);
  assert.deepEqual(buzz, ["light"]);
  assert.equal(page.data.progress, 100);
  t.mock.timers.tick(55000);
  page.tick();
  page.receive({ ...state, now: Date.now() });
  assert.equal(page.data.left, 5);
  assert.equal(page.data.progress, 400 / 60);
  assert.equal(page.data.chatFocus, true);
  assert.equal(page.data.chatKeyboard, 300);
  assert.equal(page.data.chatOpen, true);
  assert.deepEqual(buzz, ["light", "light"]);
  page.dismissTableChat();
  page.openTableChat();
  t.mock.timers.tick(110);
  page.tick();
  assert.deepEqual(buzz, ["light", "light", "light"]);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(1000);
    page.tick();
    assert.equal(page.data.chatOpen, true);
  }
  page.receive({ ...other, version: 13, now: Date.now(), hand: { ...other.hand, turnId: 6 } });
  assert.equal(page.data.chatOpen, true);
  assert.equal(page.data.chatPulse.myTurn, false);
  assert.equal(page.data.chatDraft, "我再想想");
  assert.equal(buzz.length, 3);
});

test("德州互动栏保留本人回合，按实际过牌条件、60 秒和不限时显示提醒，结手收起", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 100000});
  const { page } = mount(t);
  page.sync = () => {};
  const stage = require("./helpers/three-card-props.cjs")(t, page);
  const mine = room(3);
  mine.rules.turnSeconds = 60;
  mine.hand.deadline = mine.now + 60000;
  mine.hand.events = [{kind: "call", seat: 1}];
  page.receive({ ...mine, version: 11, hand: { ...mine.hand, turn: 1, turnId: 4, legal: null } });
  stage.open(1);
  page.receive(mine);
  assert.equal(stage.data.turn.left, 60);
  assert.equal(stage.data.turn.danger, "超时自动弃牌");
  t.mock.timers.tick(55000);
  page.tick();
  assert.equal(stage.data.mode, "quick");
  assert.equal(stage.data.turn.left, 5);
  assert.equal(stage.data.turn.progress, page.data.progress);
  const check = { ...mine, version: 13, now: Date.now(), hand: { ...mine.hand, legal: { check: true } } };
  page.receive(check);
  assert.equal(stage.data.turn.danger, "超时自动过牌");
  const untimed = { ...check, version: 14, rules: { ...mine.rules, turnSeconds: 0 },
    hand: { ...check.hand, deadline: 0 } };
  page.receive(untimed);
  assert.equal(stage.data.turn.left, null);
  assert.equal(stage.data.turn.urgent, false);
  page.receive({ ...handEnd(), version: 15 });
  assert.equal(stage.data.mode, "");
  assert.equal(page.data.propTurn, false);
});

test("德州切回前台时，首次同步完成前不会用后台旧倒计时补震", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100000 });
  const { page } = mount(t);
  page.sync = () => {};
  const buzz = [];
  wx.vibrateShort = ({ type }) => buzz.push(type);
  const state = room(3);
  state.hand.deadline = Date.now() + 6000;
  page.receive(state);
  page.onHide();
  t.mock.timers.tick(1200);
  page.active = true;
  page.tick();
  page.receive({ ...state, now: Date.now() }, null, true);
  t.mock.timers.tick(110);
  assert.deepEqual(buzz, []);
});

test("德州不限时只提醒轮到自己，重连和终局不补震", t => {
  const { page } = mount(t);
  const buzz = [];
  wx.vibrateShort = ({ type }) => buzz.push(type);
  const state = room(3);
  state.rules.turnSeconds = 0;
  state.hand.deadline = 0;
  state.hand.events = [{ seat: 1, kind: "check" }];
  page.receive({ ...state, version: 11, hand: { ...state.hand, turn: 1, turnId: 4, legal: null } });
  page.receive(state);
  page.tick();
  assert.equal(page.data.left, null);
  assert.equal(page.data.progress, 0);
  page.receive({ ...state, version: 13, hand: { ...state.hand, turnId: 6, deadline: Date.now() + 4000 } }, null, true);
  page.tick();
  page.receive({ ...handEnd(), version: 14 });
  assert.deepEqual(buzz, ["light"]);
});

test("德州重进同桌只标记离线新增的他人消息，换桌次后重新计算未读", async t => {
  const store = { [guestKey]: "local-session" };
  const state = room(3, 1);
  const pulse = messages => ({ roomId: state.roomId, version: state.version, now: Date.now(), messages });
  const messages = [
    { id: 1, seat: 0, text: "好牌！", at: Date.now() },
    { id: 2, seat: 2, sticker: 9, at: Date.now() },
    { id: 3, seat: 1, text: "等一下", at: Date.now() },
    { id: 4, seat: 0, text: "回来了吗", at: Date.now() },
  ];
  await t.test("聊天打开期间补到的消息也已读，随后卸载页面", async first => {
    const { page } = mount(first, store);
    page.receive({ ...state, messages: messages.slice(0, 1) });
    assert.equal(page.data.chatUnread, 1);
    page.api.send = async () => pulse([messages[1]]);
    page.openTableChat();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.data.chatLast, 2);
    assert.equal(page.data.chatUnread, 0);
  });

  const { page: next } = mount(t, store);
  next.api.send = async cmd => cmd.version === state.version ? pulse([]) : { ...state, messages };
  await next.resume();
  assert.deepEqual(next.data.chatRows, messages);
  assert.deepEqual(next.data.chatBubbles, {});
  assert.equal(next.data.chatUnread, 1);
  next.openTableChat();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(next.data.chatDivider, 4);
  next.receive({ ...state, version: 13, voiceEpoch: 4, messages: [{ id: 1, seat: 2, text: "新桌", at: Date.now() }] });
  assert.equal(next.data.chatUnread, 1);
  assert.deepEqual(next.data.chatRows.map(m => m.text), ["新桌"]);
});
test("候场复核期间不重发准备，允许后沿用原请求编号", async t => {
  const { page } = mount(t);
  const lobby = { ...room(2, 1), phase: "waiting", hand: null, lobbyId: 21 };
  lobby.members[1].ready = false;
  page.receive(lobby);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (sent.length === 1) throw { isNetworkError: true };
    return { ...lobby, version: 13 };
  };
  await page.send("ready", { yes: true });
  let blocked = true;
  page._tplRuntime = { live: () => true, entryBlocked: () => blocked };
  page.canStartGame = () => !blocked;
  page.retryAt = Date.now() - 1;
  await page.tick();
  await page.retry();
  assert.equal(sent.length, 1);
  assert.equal(page.data.retryWrite, true);
  blocked = false;
  await page.retry();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0]);
});

test("德州候场返回前台先同步，已生效的准备不再重发", async t => {
  const { page } = mount(t);
  const lobby = { ...room(2, 1), phase: "waiting", hand: null, lobbyId: 21 };
  const ready = { ...lobby, version: 13, members: structuredClone(lobby.members) };
  lobby.members[1].ready = false;
  page.receive(lobby);
  page.pending = { action: "ready", yes: true, roomId: lobby.roomId, version: 12, lobbyId: 21, requestId: "ready-1" };
  page.onHide();
  let blocked = true;
  page._tplRuntime = { live: () => true, entryBlocked: () => blocked };
  page.canStartGame = () => !blocked;
  const sent = [];
  wx.request = req => {
    if (req.url.includes("/holdem?")) sent.push(req.data.action);
    req.success({ statusCode: 200, data: ready });
  };
  await page.onShow();
  blocked = false;
  await page.tick();
  assert.deepEqual(sent, ["sync"]);
  assert.equal(page.pending, null);
  assert.equal(page.room.members[1].ready, true);
});

test("本手结果发起下一手断网，原按钮可用同一请求重试，重复点击只发一次", async t => {
  const { page } = mount(t);
  const r = handEnd();
  page.receive(r);
  page.openSheet("result");
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (sent.length === 1) throw { isNetworkError: true };
    return voting(r);
  };
  const rematch = () => page.action(event({ action: "rematch" }));
  await rematch();
  assert.ok(page.data.retryWrite);
  await Promise.all([rematch(), rematch()]);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.vote.canReply, false);
  assert.equal(page.data.retryWrite, false);
  await rematch();
  assert.equal(sent.length, 2);
});

test("发起续局丢回执，同步到邀请后能立刻取消，不会重放旧邀请", async t => {
  const { page } = mount(t);
  const r = handEnd();
  page.receive(r);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd.action);
    if (cmd.action === "rematch") throw { statusCode: 502 };
    if (cmd.action === "sync") return voting(r);
    return { ...r, phase: "waiting", version: 14, hand: null };
  };
  await page.action(event({ action: "rematch" }));
  await page.sync();
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.retryWrite, false);
  assert.ok(await page.action(event({ action: "cancelRematch" })));
  assert.equal(page.data.mode, "lobby");
  assert.deepEqual(sent, ["rematch", "sync", "cancelRematch"]);
});

test("出牌超时后，旁观者更新不解锁，收到结手快照后可以发起下一手", async t => {
  const { page } = mount(t);
  const r = room(2);
  page.receive(r);
  const ended = { ...handEnd(), version: 14, playVersion: 10 };
  page.api.send = async cmd => {
    if (cmd.action === "call") throw { isNetworkError: true };
    if (cmd.action === "rematch") return voting(ended);
    throw Error(cmd.action);
  };
  await page.action(event({ action: "call" }));
  page.receive({ ...r, version: 13, waiting: [{ id: 3, name: "候补" }] });
  assert.equal(page.data.retryWrite, true);
  page.receive(ended, null, true);
  assert.equal(page.data.retryWrite, false);
  assert.ok(await page.action(event({ action: "rematch" })));
  assert.equal(page.data.sheet, "poll");
});

test("续局回应未收到回执时自动重试一次，断网不循环重发，进入下一手后解除限制", async t => {
  const { page } = mount(t);
  const r = voting(handEnd(1));
  page.receive(r);
  const sent = [];
  page.api.send = async cmd => { sent.push(cmd); throw { isNetworkError: true }; };
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  await page.respond(event({ yes: true }));
  for (const elapsed of [1200, 2400, 3600]) {
    Date.now.mock.mockImplementation(() => now + elapsed);
    page.lastPull = Date.now();
    await page.tick();
  }
  assert.equal(sent.length, 2);
  assert.equal(sent[0].action, "respond");
  assert.equal(sent[0].pollId, r.rematch.id);
  assert.deepEqual(sent[1], sent[0]);
  const next = room(2, 1);
  next.hand.number = 2;
  page.receive({ ...next, version: 14, playVersion: 10 }, null, true);
  assert.equal(page.data.retryWrite, false);
  assert.equal(page.data.vote, null);
});

test("续局名单已确定时，未受邀的旁观者不能再申请本次候补", async t => {
  const { page } = mount(t);
  const state = { ...handEnd(-1), viewer: { id: 3, name: "候补" }, memberId: 3 };
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd.action);
    return { ...state, version: 14, waiting: [state.viewer] };
  };
  page.receive({ ...state, phase: "rematch" });
  await page.action(event({ action: "queue" }));
  assert.deepEqual(sent, []);
  page.receive({ ...state, version: 13 });
  await page.action(event({ action: "queue" }));
  assert.deepEqual(sent, ["queue"]);
  assert.ok(page.data.queued);
});

test("德州仅限快捷语时过滤金花专属文案，发送编号与服务端记录一致", async t => {
  const { page } = mount(t);
  const state = { ...room(3, 1), quickOnly: true };
  page.receive(state);
  const { chatQuick, chatStickerOrder, chatStickers } = require("../packages/three-card/table/chat").chatData;
  const server = fs.readFileSync(path.join(__dirname, "../../backend/internal/score/battle_chat.go"), "utf8");
  const phrases = Array.from(server.matchAll(/\{"([^"]+)", (\d+)\}/g), m => ({ text: m[1], sticker: Number(m[2]) }));
  for (const { phraseId, text, sticker } of chatQuick) assert.deepEqual(phrases[phraseId - 1], { text, sticker });
  assert.match(server, new RegExp("chatStickerCount\\s*= " + chatStickers.length + "\\b"));
  assert.deepEqual(page.data.chatQuick, chatQuick);
  assert.deepEqual(page.data.chatStickerOrder, chatStickerOrder);
  assert.deepEqual(page.data.chatStickers, chatStickers);
  assert.equal(page.data.quickOnly, true);
  // 聊天遮罩是牌桌的子节点。独立层叠上下文会让相邻操作栏截获末行点击。
  const css = fs.readFileSync(path.join(__dirname, "../packages/three-card/holdem/index.wxss"), "utf8");
  assert.doesNotMatch(css, /\.h-board\s*\{[^}]*isolation:\s*isolate/);
  const sent = [];
  page.api.send = async cmd => {
    if (cmd.action === "sync") return { roomId: state.roomId, version: state.version, now: Date.now() };
    sent.push(cmd);
    const p = phrases[cmd.phraseId - 1];
    return { messages: [{ id: sent.length, seat: state.me, text: p?.text, quickSticker: p?.sticker, sticker: cmd.sticker, at: Date.now() }] };
  };
  page.openTableChat();
  page.changeChatCategory(event({ category: "德州专属" }));
  assert.deepEqual(page.data.chatPages[0].items.map(p => p.phraseId).sort(), [26,27,28,29,30,31]);
  const eligible = chatQuick.filter(p => !p.lobby && p.game !== "three");
  for (const index of chatQuick.keys()) await page.sendChatQuick(event({ index }));
  assert.deepEqual(sent.map(cmd => cmd.phraseId), eligible.map(p => p.phraseId));
  assert.deepEqual(page.data.chatRows.map(m => m.text), eligible.map(p => p.text));
  assert.deepEqual(page.data.chatRows.map(m => m.quickSticker), eligible.map(p => p.sticker));
  page.changeChatTab(event({ tab: "stickers" }));
  for (const index of chatStickerOrder.keys()) await page.sendChatSticker(event({ index }));
  assert.deepEqual(sent.slice(eligible.length).map(cmd => cmd.sticker), chatStickerOrder);
  assert.ok(sent.every(cmd => !cmd.text && cmd.voiceEpoch === state.voiceEpoch));
  page.dismissTableChat();
  assert.equal(page.data.chatBubbles[state.me].sticker, chatStickerOrder.at(-1));
  page.receive({ ...state, messages: [{ id: sent.length + 1, seat: 2, sticker: 9, at: Date.now() }] });
  assert.equal(page.data.chatBubbles[2].sticker, 9);
  assert.equal(page.data.chatRows.at(-1).sticker, 9);
});
test("两至六人座位投影与候补不复用旁观者手牌或媒体", t => {
  const { page }=mount(t);
  for (let n=2;n<=6;n++) {
    for(let me=0;me<n;me++){
      const h=project(room(n,me)).hand;
      assert.equal(h.players.filter(p=>p.hole.length).length,1);
      assert.ok(h.players.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
      assert.equal(h.mine.i,me);
    }
  }
  const r=room(4,-1);
  r.memberId=7;
  r.viewer={id:7,name:"观察员"};
  r.waiting=[r.viewer];
  r.rematch={id:5,yes:[1],invited:[7],deadline:Date.now()+30000};
  page.receive(r);
  assert.equal(page.data.hand.mine,null);
  assert.equal(page.data.chatReady,false);
  assert.equal(page.data.voiceAvailable,false);
  assert.equal(page.data.vote.canReply,true);
  assert.equal(page.data.queued,true);
});
test("整桌结果包含离座者，海报保留净分并隐藏换算和转账", () => {
  const score=standings({rows:[{id:1,name:"甲",totalNet:3},{id:2,name:"乙",totalNet:-3,left:true}]},2);
  assert.equal(score.mine.net,"-3");
  assert.equal(score.mine.left,true);
  const poster=buildPosterModel({room:{gameType:"holdem",name:"周末",handCount:2},
    settlementRows:score.rows.map(p=>({name:p.name,totalPoints:p.totalNet}))});
  assert.equal(poster.rows[0].valueText,"+3 分");
  assert.match(poster.metaLine,/共 2 手/);
  assert.equal(poster.showTransfersBox,false);
  const h=room(2).hand;
  h.winners=[0]; h.reason="fold"; h.players[0].handNet=3;
  assert.equal(describe(h,1).net,"+3");
});
test("翻牌前弃牌不补空牌，翻牌后只展示已发出的公共牌", () => {
  const r = handEnd();
  assert.equal(project(r).hand.result.board.length, 0);
  r.hand.board = ["Th", "5d", "2s"];
  assert.deepEqual(describe(r.hand, 1).board.map(c => c.rank), ["10", "5", "2"]);
});

test("德州仅候补名单消红点，短提示超时、重连和同人数换人不影响读状态", t => {
  const { page } = mount(t);
  const r = room(4);
  Object.assign(r.hand, { turn: 1, legal: null });
  const a = { id: 5, name: "甲" }, b = { id: 6, name: "乙" };
  page.receive(r, null, true);
  page.receive({ ...r, version: 13, waiting: [a] });
  assert.equal(page.data.waitFlash.name, "甲");
  assert.equal(page.data.waitUnread, 1);
  t.mock.method(Date, "now", () => r.now + 4000);
  page.tick();
  assert.equal(page.data.waitFlash, null);
  page.openSheet("more");
  assert.equal(page.data.waitUnread, 1);
  page.openMemberPanel();
  assert.equal(page.data.waitUnread, 1);
  page.dismiss();
  page.open(event({ sheet: "wait" }));
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 5: true });
  page.dismiss();
  page.receive({ ...r, version: 14, waiting: [b] }, null, true);
  assert.equal(page.data.waitUnread, 1);
  assert.equal(page.data.waitFlash, null);
  page.openSheet("wait");
  assert.deepEqual(page.data.waitNew, { 6: true });
  page.receive({ ...r, version: 15, waiting: [a, b] });
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 5: true, 6: true });
  page.dismiss();
  page.openSheet("wait");
  assert.deepEqual(page.data.waitNew, {});
});

test("德州各人数牌桌都能从短提示直达候补名单", t => {
  const { page } = mount(t);
  for (let n = 2; n <= 6; n++) {
    const r = { ...room(n), roomId: "table-" + n };
    Object.assign(r.hand, { turn: 1, legal: null });
    page.receive(r);
    page.receive({ ...r, version: 13, waiting: [{ id: 7, name: "阿林" }] });
    assert.deepEqual(page.data.waitFlash?.ids, [7], n + " 人桌");
    page.open(event({ sheet: "wait" }));
    assert.equal(page.data.sheet, "wait");
    assert.equal(page.data.waitFlash, null);
    assert.equal(page.data.waitUnread, 0);
    page.resetRoom();
  }
});

test("德州房主轮到自己立即收起提示，非房主不提示", t => {
  const { page } = mount(t);
  const waiting = [{ id: 6, name: "阿林" }];
  const r = room(4);
  const playing = { ...r, hand: { ...r.hand, turn: 1, legal: null } };
  page.receive(playing);
  page.receive({ ...playing, version: 13, waiting });
  assert.ok(page.data.waitFlash);
  page.receive({ ...r, version: 14, waiting, hand: { ...r.hand, turnId: 6, events: [{ seat: 1, kind: "call" }] } });
  assert.equal(page.data.waitFlash, null);
  assert.equal(page.data.waitUnread, 1);
  for (const me of [1, -1]) {
    page.resetRoom();
    const next = room(5, me);
    Object.assign(next.hand, { turn: 2, legal: null });
    page.receive(next);
    page.receive({ ...next, version: 13, waiting });
    assert.equal(page.data.waitFlash, null);
    assert.equal(page.data.waitUnread, 0);
  }
});

test("候补退出后释放已选名额，重新选择后按原名单重试续局", async t => {
  const { page } = mount(t);
  const waiting = [{ id: 3, name: "甲" }, { id: 4, name: "乙" }];
  const r = { ...handEnd(), limit: 3, waiting };
  page.receive(r);
  await page.action(event({ action: "rematch" }));
  assert.equal(page.data.sheet, "wait");
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 3: true, 4: true });
  page.togglePick(event({ id: 3 }));
  const updated = { ...r, version: 13, waiting: waiting.slice(1) };
  page.receive(updated);
  assert.equal(page.data.pickedCount, 0);
  page.togglePick(event({ id: 4 }));
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (sent.length === 1) throw { isNetworkError: true };
    const poll = voting(updated);
    poll.rematch.invited = [4];
    return poll;
  };
  await page.inviteWaiting();
  await page.inviteWaiting();
  assert.deepEqual(sent[0].ids, [4]);
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.vote.people[2].name, "乙");
});

test("仅房主能核对总结算，续局中、已预约或还没开局时不能重复发起", async t => {
  const { page } = mount(t);
  for (const r of [handEnd(1), voting(handEnd()), { ...room(2), settleAfterHand: true },
    { ...room(2), hand: null, phase: "waiting" }]) {
    page.resetRoom();
    page.receive(r);
    const before = page.data.sheet;
    const sent = [];
    page.api.send = async cmd => { sent.push(cmd); };
    await page.openSheet("rate");
    assert.equal(page.data.sheet, before);
    assert.equal(sent.length, 0);
  }
});

test("总结算必须先核对本桌战绩，回执丢失后同步到终局不再提示重试", async t => {
  const { page } = mount(t);
  const r = handEnd();
  const statement = { completed: 1, rows: [
    { id: 1, rank: 1, name: "小周", count: 1, totalNet: 1 }, { id: 2, rank: 2, name: "小满", count: 1, totalNet: -1 },
  ] };
  const sent = [];
  page.receive(r);
  page.api.send = async cmd => {
    sent.push(cmd.action);
    if (cmd.action === "statement") return { ...r, statement };
    if (cmd.action === "sync") return { ...r, version: 13, phase: "settled", hand: null, final: statement };
    throw { isNetworkError: true };
  };
  await page.action(event({ action: "settle" }));
  assert.deepEqual(sent, []);
  await page.openSheet("rate");
  assert.equal(page.data.statement.mine.net, "+1");
  await page.action(event({ action: "settle" }));
  assert.equal(page.data.retryWrite, true);
  await page.sync();
  assert.equal(page.data.mode, "final");
  assert.equal(page.data.retryWrite, false);
  assert.deepEqual(sent, ["statement", "settle", "sync"]);
});

test("结算单与海报保留并列排名及离座分数，匿名分享不泄露昵称", t => {
  const { page } = mount(t);
  const rows = [
    { id: 1, rank: 1, name: "小周", count: 2, totalNet: 3 },
    { id: 2, rank: 1, name: "小满", count: 1, totalNet: 3, left: true },
    { id: 3, rank: 3, name: "小林", count: 2, totalNet: -6 },
  ];
  page.setData({ title: "周末", final: standings({ completed: 2, rows }, 1) });
  let copied;
  wx.setClipboardData = ({data}) => { copied = data; };
  page.copyStatement();
  assert.equal(copied.match(/赌神/g)?.length, 2);
  assert.match(copied, /周末.*2 手/);
  assert.match(copied, /1.*小满.*离座.*\+3/);
  assert.match(copied, /3.*小林.*-6/);
  page.setData({ anonymous: true });
  page.copyStatement();
  page.poster();
  assert.doesNotMatch(copied, /小周|小满|小林/);
  assert.deepEqual(page.data.posterRows.map(p => p.rank), [1, 1, 3]);
  for (const row of page.data.posterRows) assert.ok(copied.includes(row.name));
  const model = buildPosterModel({ room: page.data.posterRoom, settlementRows: page.data.posterRows });
  assert.equal(model.championTitle, "赌神");
  assert.ok(!model.battle?.avatar);
  assert.doesNotMatch(JSON.stringify(model), /小周|小满|小林/);
});

test("德州战绩、总结算和战报海报的赌神都按净分名次授予，未参赛不授予", t => {
  const { page } = mount(t);
  const board = standings({ completed: 1, rows: [
    { id: 1, name: "甲", rank: 1, count: 1, totalNet: 1 },
    { id: 2, name: "乙", rank: 2, count: 1, totalNet: -1 },
    { id: 3, name: "丙", rank: 0, count: 0, totalNet: 0 },
  ] }, 2);
  assert.deepEqual(board.rows.map(r => r.champion), [true, false, false]);
  page.setData({ title: "好友桌", final: { ...board, rows: board.rows.slice(0,2) } });
  page.poster();
  const model = buildPosterModel({ room: page.data.posterRoom, settlementRows: page.data.posterRows });
  assert.equal(model.championTitle, "赌神");
  assert.equal(model.mvp.name, "甲");
  assert.equal(model.battle.avatar, board.rows[0].image);
  assert.equal(model.mvp.primaryValue, "+1 分");
  assert.equal(model.showTransfersBox, false);
});
test("入口图片、桌面资源及绑定事件能在原生分包解析",t=>{
  const { page }=mount(t);
  const icon=PNG.sync.read(fs.readFileSync(require("../../frontend/scripts/mini-asset-source.cjs")("points/holdem.png")));
  assert.ok(icon.width>=80 && icon.height===icon.width);
  const pixels=Array.from({length:icon.width*icon.height},(_,i)=>icon.data.subarray(i*4,i*4+4));
  for(const bg of [[245,247,250],[215,232,251]]) {
    assert.ok(pixels.filter(c=>c[3]>180 && bg.some((v,i)=>Math.abs(v-c[i])>60)).length>500);
  }
  for (const file of ["index","sheets","cards"]) {
    const src=fs.readFileSync(path.join(__dirname,"../packages/three-card/holdem/"+file+".wxml"),"utf8");
    for(const [,name] of src.matchAll(/\b(?:catch|bind)\w+="(\w+)"/g)) {
      assert.equal(typeof page[name],"function",name);
    }
  }
  const map=require("../config/asset-seed");
  const { HoldemAudio }=require("../packages/three-card/holdem/audio");
  const audio=new HoldemAudio();
  for(const speaker of ["male","female"]){
    audio.settings.speaker=speaker;
    for(const name of audio.options.lines) {
      const file=audio.speechName(name);
      assert.ok(map[(file.includes("/")?"":"three-card/")+file+".mp3"],name);
    }
  }
});

test("建房或加入待确认时，恢复上桌不占用重试锁", async t => {
  const { page, store } = mount(t);
  store[page.api.storage] = { rooms: [{ code: "111111", roomId: "old" }] };
  const sent = [];
  page.api.send = async c => {
    sent.push(c);
    if (sent.length % 2) throw { isNetworkError: true };
    return room(2);
  };
  for (const action of ["create", "join"]) {
    await page.send(action);
    await page.resume();
    assert.equal(page.data.busy, false);
    assert.ok(!page.resumeTarget);
    assert.ok(page.data.retryWrite);
    assert.equal(await page.retry(), true);
    assert.deepEqual(sent.at(-1), sent.at(-2));
    page.resetRoom();
  }
  assert.deepEqual(sent.map(c => c.action), ["create", "create", "join", "join"]);
});

function openInvitation(page, store, reply, account = false) {
  const invite = "b".repeat(22);
  if (account) {
    store[require("../config/index").ACCESS_TOKEN_STORAGE_KEY] = "signed-in";
    store.funboxUser = { id: "user", displayName: "小周" };
  }
  page.active = false;
  page.onLoad({ invite: "th_h_" + invite });
  wx.request = req => {
    if (!req.url.includes("/holdem?")) return req.success({ statusCode: 200, data: {} });
    const data = reply(req.data);
    req.success({ statusCode: 200, data });
  };
  return page.onShow();
}

test("游客从本人邀请先同步原座位，不用再取昵称或加入", async t => {
  const { page, store } = mount(t);
  const sent = [];
  await openInvitation(page, store, cmd => { sent.push(cmd); return room(2, 1); });
  assert.deepEqual(sent, [{ action: "sync", invite: "b".repeat(22), preview: true }]);
  assert.equal(page.data.mode, "table");
  assert.equal(page.data.hand.mine.hole.length, 2);
  assert.equal(page.data.inviteStep, "");
});

for (const back of [true, false]) {
  test("登录用户打开不同桌的邀请，显示双方房名与原桌状态，再选择" + (back ? "回原桌" : "加入新桌"), async t => {
    const { page, store } = mount(t);
    const old = room(2);
    const target = { ...room(2, 1), roomId: "new", title: "好友桌", code: "222222" };
    store[battleStorage("user", "holdem")] = { rooms: [{ code: old.code, title: old.title, roomId: old.roomId }] };
    const sent = [];
    await openInvitation(page, store, cmd => {
      sent.push(cmd);
      if (cmd.action === "join") return target;
      if (cmd.invite) return { preview: true, roomId: target.roomId, title: target.title };
      return old;
    }, true);
    assert.deepEqual(sent.map(c => c.action), ["sync", "sync"]);
    assert.equal(page.data.inviteStep, "switch");
    assert.equal(page.data.inviteTitle, target.title);
    assert.match(page.data.inviteOrigin.status, /轮到你/);
    assert.equal(page.data.inviteOrigin.title, old.title);
    assert.ok(!page.room);
    if (back) await page.returnToOriginal();
    else await page.continueInvite();
    assert.equal(page.room.roomId, back ? old.roomId : target.roomId);
    assert.equal(sent.filter(c => c.action === "join").length, back ? 0 : 1);
    assert.ok(sent.every(c => ["sync", "join"].includes(c.action)));
    assert.equal(page.link, null);
  });
}

test("最后五秒自动收起更多和异步详情，保留加注及弃牌确认", t => {
  const { page } = mount(t);
  const r = room(2);
  page.receive(r);
  for (const sheet of ["more", "scores", "raise", "fold"]) {
    page.reading = {};
    page.setData({ sheet, left: 7, reading: true });
    r.hand.deadline = Date.now() + (sheet === "scores" ? 3600 : 4600);
    page.tick();
    if (sheet === "raise" || sheet === "fold") assert.equal(page.data.sheet, sheet);
    else {
      assert.equal(page.data.sheet, "");
      assert.ok(!page.reading && !page.data.reading);
    }
  }
});

test("德州累计 13 人同名换座仍可识别，海报完整且净分守恒", t => {
  const { page } = mount(t);
  const rows = Array.from({ length: 13 }, (_, i) => ({
    id: i + 1, firstSeat: i === 12 ? 3 : i === 2 ? 13 : i + 1,
    name: i === 2 || i === 12 ? "小满" : "玩家" + i,
    rank: i === 12 ? 13 : 1, left: i >= 6, totalNet: i === 12 ? -12 : 1,
  }));
  const final = standings({ completed: 7, rows }, 13);
  assert.match(final.mine.name, /3/);
  assert.match(final.rows[2].name, /13/);
  assert.notEqual(final.mine.name, final.rows[2].name);
  assert.equal(final.rows[0].name, rows[0].name);
  page.setData({ final });
  page.poster();
  const model = buildPosterModel({ room: page.data.posterRoom, settlementRows: page.data.posterRows });
  assert.equal(model.rows.length, 13);
  assert.equal(model.rows.reduce((sum, row) => sum + row.totalPoints, 0), 0);
  assert.equal(model.rows.at(-1).name, final.mine.name);
  assert.match(model.metaLine, /13 位玩家/);
  assert.equal(buildPosterModel({ room: { gameType: "zhajinhua", battle: {} }, settlementRows: page.data.posterRows }).rows.length, 12);
});

test("德州语音引导避开旁观和本人回合，轮到自己立即收起", async t => {
  const { page } = mount(t);
  wx.createWebAudioContext = () => ({ close() {} });
  wx.connectSocket = () => {};
  const calls = [];
  page.api.send = async cmd => { calls.push(cmd); return { show: true }; };
  page.receive({ ...room(2, -1), viewer: true, version: 10 });
  page.receive({ ...room(2), version: 11 });
  assert.equal(calls.length, 0);
  const state = room(2);
  state.hand.turn = 1;
  state.hand.legal = null;
  page.receive(state);
  await Promise.resolve();
  assert.deepEqual(calls, [{ action: "voiceGuide", code: state.code, voiceEpoch: 3 }]);
  assert.equal(page.data.voiceGuide, true);
  page.receive({ ...room(2), version: 13 });
  assert.equal(page.data.voiceGuide, false);
  page.receive({ ...state, version: 14 });
  assert.equal(calls.length, 1);
  assert.equal(page.data.voiceGuide, false);
});

for (const code of [4002, "voice_session_revoked", "voice_session_closed", "voice_session_replaced", 4001, null]) {
  const restore = [4002, "voice_session_revoked", null].includes(code);
  test("候补入座时核验新代次并只听，旧设备不抢连 " + (code || "先收换人通知"), t => {
    const { page } = mount(t);
    wx.createWebAudioContext = () => ({ close() {} });
    wx.connectSocket = () => {};
    const tickets = [];
    page.api.send = cmd => { tickets.push(cmd); return new Promise(() => {}); };
    const state = room(2);
    page.receive(state);
    page.voiceRoom();
    page.chat.roster([{ seat: 0, mic: true }]);
    page.chat.mic = true;
    if (code) page.chat.disconnected({ code });
    page.receive(state);
    assert.equal(tickets.length, 1);
    const next = { ...room(3), version: state.version + 1, voiceEpoch: 4 };
    page.receive(next);
    page.receive(next);
    assert.deepEqual(tickets.map(cmd => cmd.voiceEpoch), restore ? [3, 4] : [3]);
    assert.ok(!page.chat.mic && !page.chat.opening);
    if (restore) page.chat.disconnected({ code: 4002 });
    page.voiceExit();
    page.receive({ ...next, version: state.version + 2, voiceEpoch: 5 });
    assert.notEqual(tickets.at(-1).voiceEpoch, 5);
  });
}

test("换人通知不能让已失去资格、变更成员或换桌的听众恢复收听", t => {
  const { page } = mount(t);
  wx.createWebAudioContext = () => ({ close() {} });
  wx.connectSocket = () => {};
  const tickets = [];
  page.api.send = cmd => { tickets.push(cmd); return new Promise(() => {}); };
  for (const change of [
    { roomId: "other" }, { ...room(2, 1) }, { voiceDisabled: true }, { chatEnabled: false },
    { leaving: [1] }, { hand: null }, { viewer: { id: 1 } }, { final: {} },
  ]) {
    const original = room(2);
    page.room = original;
    page.chat.observe(original);
    page.voiceRoom();
    page.chat.disconnected({ code: 4002 });
    const next = { ...original, ...change, voiceEpoch: 4 };
    page.room = next;
    page.chat.observe(next);
    page.chat.observe({ ...original, voiceEpoch: 5 });
    assert.equal(page.chat.wanted, false);
    assert.deepEqual(tickets.splice(0).map(c => c.voiceEpoch), [3]);
  }
});

test("原桌状态查询失败时保留选择，重试仅在确认已离座后才进入新桌", async t => {
  const { page, store } = mount(t);
  const old = room(2);
  store[battleStorage("user", "holdem")] = { rooms: [old] };
  let attempts = 0;
  const target = { ...room(2, 1), roomId: "new", title: "好友桌", code: "222222" };
  const actions = [];
  await openInvitation(page, store, cmd => {
    actions.push(cmd.action);
    if (cmd.action === "join") return target;
    if (cmd.invite) return { preview: true, roomId: target.roomId, title: target.title };
    if (!attempts++) throw new Error("offline");
    return { roomId: old.roomId, left: true };
  }, true);
  assert.equal(page.data.inviteStep, "retry");
  assert.deepEqual(actions, ["sync", "sync"]);
  await page.retryInvite();
  assert.deepEqual(actions, ["sync", "sync", "sync", "sync", "join"]);
  assert.equal(page.room.roomId, "new");
  assert.deepEqual(store[page.api.storage].rooms.map(r => r.roomId), ["new"]);
});

test("德州弃牌后优先推荐观战语，头像仍可看详情，也能给零号玩家发定向互动", async t => {
  const { page } = mount(t);
  const state = room(4, 3);
  page.receive(state);
  page.openChatQuickDock();
  assert.deepEqual(page.data.chatDockPhrases.slice(0, 2).map(item => item.phraseId), [19, 21]);
  page.dismissChatQuickDock();
  page.openChatReactions(event({ i: 0 }));
  page.chatMemberProfile();
  assert.equal(page.data.sheet, "person");
  assert.equal(page.data.person.i, 0);
  page.dismiss();
  page.api.send = async cmd => {
    assert.equal(cmd.action, "chat");
    assert.equal(cmd.chatTarget, 0);
    return { messages: [{ id: 1, seat: state.me, sticker: cmd.sticker, chatTarget: cmd.chatTarget, at: Date.now() }] };
  };
  page.openChatReactions(event({ i: 0 }));
  await page.sendChatReaction(event({ sticker: 19 }));
  assert.equal(page.data.chatBubbles[0].sticker, 19);
  assert.equal(page.data.chatMeta[1].reaction, "催了催玩家0");
  assert.equal(page.data.chatMeta[1].canEcho, false);
});

test("德州等待页沿用文字开关、快捷语和表情，准备不打断聊天，开局关闭抽屉", async t => {
  const { page } = mount(t);
  const d = page.data;
  const playing = room(3, 1);
  playing.hand.events = [{ kind: "bigBlind", seat: 2, paidDelta: 2 }];
  const lobby = { ...playing, version: 10, phase: "waiting", hand: null, quickOnly: true,
    members: playing.members.map(p => ({ ...p, ready: p.id !== 2 })),
    messages: [{ id: 1, seat: 0, text: "来了", at: Date.now() }] };
  page.receive(lobby);
  assert.equal(d.chatReady, true);
  assert.equal(d.voiceAvailable, false);
  assert.equal(d.chatPreview.canEcho, false);
  assert.deepEqual(d.chatDanmaku, []);
  assert.match(d.chatPulse.statusText, /等你准备/);
  const sent = [];
  page.api.send = async cmd => {
    if (cmd.action === "sync") return { roomId: lobby.roomId, version: 10, now: Date.now() };
    sent.push(cmd);
    return { messages: [{ id: 2, seat: 1, text: "等我一下", quickSticker: 22, at: Date.now() }] };
  };
  page.openChatQuickDock();
  const phrase = d.chatDockPhrases[1];
  assert.equal(phrase.phraseId, 32);
  await page.pickChatItem(event({ index: phrase.index, type: "quick", fromDock: "1" }));
  assert.equal(sent[0].voiceEpoch, lobby.voiceEpoch);
  assert.equal(sent[0].chatAfter, 1);
  assert.equal(sent[0].phraseId, 32);
  assert.equal(d.chatQuickOpen, false);
  assert.equal(d.chatPreview.text, "等我一下");
  assert.deepEqual(d.chatDanmaku.map(m => m.id), [2]);
  assert.equal(d.chatDanmaku[0].canEcho, false);
  page.openTableChat(event({ compose: "1" }));
  assert.deepEqual(d.chatDanmaku, []);
  assert.equal(d.chatFocus, false);
  assert.equal(d.chatTab, "quick");
  assert.ok(d.chatCategories.includes("德州专属"));
  page.receive({ ...lobby, version: 11, members: playing.members }, { action: "ready" });
  assert.equal(d.chatOpen, true);
  assert.match(d.chatPulse.statusText, /等房主开局/);
  page.receive({ ...playing, quickOnly: true });
  assert.equal(d.chatOpen, false);
  assert.equal(d.chatReady, true);
  assert.equal(d.chatLast, 2);
  assert.equal(d.chatMeta[2].phraseId, 32);
  assert.equal(d.chatPreview, null);
});

test("积分赛按不可变成员编号显示可用积分，破产玩家离席，剩余分相同并列第一", t => {
  const {page} = mount(t);
  const r = room(3);
  r.matchId=1;
  r.match={players:{1:{id:1,name:"甲",initial:68,balance:68},2:{id:2,name:"乙",initial:80,balance:80},
    3:{id:3,name:"丙",initial:12,balance:12}},completed:0};
  page.receive(r);
  assert.equal(page.data.matchLeft[1],66);
  assert.equal(page.data.matchLeft[3],4);
  assert.equal(page.data.canSettle,false);
  page.data.reduced=true;
  const players=Object.fromEntries(Object.values(r.match.players).map(p=>[p.id,
    {...p,settled:true,balance:p.id===3?0:80,exit:p.id===3?"out":"",exitHand:10}]));
  page.receive({...r,version:r.version+1,hand:null,match:{players,done:true,completed:10}});
  assert.equal(page.room,null);
  assert.equal(page.data.mode,"matchResult");
  assert.deepEqual(page.data.matchResult.rows.map(p=>p.rank),[1,1,3]);
  assert.equal(page.data.matchResult.mine.net,"+12");
  assert.equal(page.data.matchResult.rows[2].exit,"out");
  page.closeMatchResult();
  assert.equal(page.data.mode,"entry");
});

test("德州道具扣分回执立即收紧加注和跟注，不改服务端合法操作快照", t => {
  const { page } = mount(t);
  const r = room(3);
  r.matchId = 1;
  r.match = {players: {1:{id:1,balance:32},2:{id:2,balance:20},3:{id:3,balance:21}}};
  page.receive(r);
  page.applyPropBalance(13);
  assert.equal(page.data.hand.legal.maxRaiseTo, 15);
  page.applyPropBalance(6);
  assert.equal(page.data.hand.legal.maxRaiseTo, 0);
  assert.equal(page.data.hand.legal.callBy, 6);
  page.applyPropBalance(5);
  assert.equal(page.data.hand.legal.shortBy, 1);
  assert.equal(page.data.matchLeft[1], 5);
  assert.match(page.data.hand.extra, /仅可弃牌/);
  page.send = () => assert.fail("积分不足仍提交跟注");
  page.action(event({action: "call"}));
  assert.equal(r.hand.legal.maxRaiseTo, 20);
  assert.equal(r.hand.legal.callBy, 6);
});

test("积分赛待补积分不足时德州不显示可过牌", () => {
  const r=room(2);
  r.hand.legal={shortBy:1,callBy:0,fold:true};
  assert.match(project(r).hand.extra,/仅可弃牌/);
});

test("德州积分赛未开邀请时可局间结算，已退出牌友不再加入续局名单", t=>{
  const {page}=mount(t);
  const r=handEnd();
  r.matchId=1;
  r.match={completed:1,players:{1:{id:1,name:"甲",balance:21,initial:20},2:{id:2,name:"乙",balance:19,initial:20}}};
  page.receive(r);
  assert.equal(page.data.canSettle,true);
  const v=voting(r);
  v.members=[...r.members,{id:3,name:"已离场"}];
  v.match.players[3]={id:3,exit:"out",balance:0,initial:10};
  page.receive(v);
  assert.equal(page.data.canSettle,false);
  assert.deepEqual(page.data.vote.people.map(p=>p.id),[1,2]);
});

test("德州积分赛离场后用原房间查逐手记录与详情，再开一桌恢复规则", async t => {
  const { page } = mount(t);
  const r = handEnd();
  const players = {
    1: { id: 1, name: "甲", balance: 21, initial: 20, exit: "timeout", exitHand: 1, settled: true },
    2: { id: 2, name: "乙", balance: 19, initial: 20, settled: true },
  };
  page.receive({ ...r, hand: null, matchId: 1, match: { completed: 1, done: true, players } });
  assert.equal(page.room, null);
  page.api.send = async command => {
    assert.equal(command.roomId, r.roomId);
    if (command.action === "records") return { memberId: 1, records: [r.hand] };
    assert.equal(command.action, "detail");
    assert.equal(command.handNo, 1);
    return { memberId: 1, detail: r.hand };
  };
  await page.showMatchRecords();
  assert.equal(page.data.sheet, "records");
  assert.equal(page.data.history[0].net, "+1");
  await page.openDetail(event({ n: 1 }));
  assert.equal(page.data.detail.net, "+1");
  page.dismiss();
  page.againMatch();
  assert.equal(page.data.matchMode, true);
  assert.equal(page.data.draft.title, r.title);
  assert.equal(page.data.draft.limit, r.limit);
  assert.equal(page.data.draft.bigBlind, r.rules.bigBlind);
  assert.match(page.data.draft.password, /^\d{6}$/);
  assert.equal(page.historyID, null);
});

test("德州我的对局中重看积分赛，保留本人离场快照和未完场座位", async t => {
  const { page, store } = mount(t);
  const saved = { rooms: [{ code: "123456", roomId: "different-table" }] };
  store[page.api.storage] = saved;
  const r = handEnd();
  const players = {
    1: { id: 1, name: "甲", balance: 21, initial: 20, exit: "timeout", exitHand: 1, settled: true },
    2: { id: 2, name: "乙", balance: 19, initial: 20 },
  };
  page.api.send = async c => {
    assert.equal(c.action, "statement");
    return { ...r, hand: null, phase: "settled", matchId: 1, match: { completed: 1, players } };
  };
  await page.historyTable(r.roomId, true);
  assert.equal(page.data.mode, "matchResult");
  assert.equal(page.data.matchResult.mine.exit, "timeout");
  assert.equal(page.data.matchResult.mine.net, "+1");
  assert.equal(page.historyID, r.roomId);
  assert.deepEqual(store[page.api.storage], saved);
});
