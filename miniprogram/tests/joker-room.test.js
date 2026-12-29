const test = require("node:test");
const assert = require("node:assert/strict");
const room = require("../packages/three-card/joker/room/index");
const links = require("../utils/joker-link");
const { getRecentScoreRoom } = require("../utils/score-session");
const { guestKey } = require("../utils/battle-api");

const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
const invite = "a".repeat(22);
const code = "102938";

function state(version, phase = "waiting", me = 0) {
  const members = [
    { id: 8, name: "秋", ready: true, avatarPreset: "cat" },
    { id: 4, name: "夏", ready: version > 1, avatarPreset: "panda" },
  ];
  return {
    code, version, members, me, title: "测试局", limit: 4, now: Date.now(), roomId: "ref",
    chatEnabled: true, voiceEpoch: 2, invite, passwordVersion: 1,
    hand: phase === "waiting" ? null : { turn: -1, number: 1, players: members },
    joker: { phase, seed: phase === "waiting" ? 0 : 219, moves: [],
      players: phase === "waiting" ? [] : members.map(m => ({ id: m.id, phase: "play", act: 1 })) },
  };
}

function pageFor(t, options = {}) {
  const store = new Map([[guestKey, "g-key"]]);
  global.wx = {
    getStorageSync: k => store.get(k) || "",
    setStorageSync: (k, v) => store.set(k, v),
    removeStorageSync: k => store.delete(k),
    showToast() {}, createWebAudioContext() {}, connectSocket() {},
    downloadFile: ({ fail }) => fail({}), getSystemSetting: () => ({}),
  };
  const p = {
    ...room.methods, _tplRuntime: { live: () => true }, _tplPlacement: "discover",
    data: { ...structuredClone(room.data), mode: "entry", nickname: "秋", sheet: "", prefs: {} },
    store, frames: [], errors: [], commands: [],
    setData(patch, cb) {
      for (const [path, value] of Object.entries(patch)) {
        const parts = path.split(".");
        const last = parts.pop();
        parts.reduce((o, k) => o[k], this.data)[last] = value;
      }
      cb?.();
    },
    canStartGame() { return true; },
    receiveMatch(snapshot) { this.frames.push(snapshot); this.setData({ mode: "table" }); },
    toast(text) { this.errors.push(text); },
    backEntry() { this.setData({ mode: "entry" }); },
    loadInviteCode() { this.qrRequests = (this.qrRequests || 0) + 1; },
    install() {
      this.api.watch = (id, update, status) => {
        this.listen = { id, update, status };
        return () => { this.listen = null; };
      };
      this.api.send = async command => {
        this.commands.push(command);
        return this.reply(command);
      };
    },
  };
  p.roomLoad(options);
  p.roomShow();
  p.install();
  t.after(() => p.roomUnload());
  return p;
}

test("房主建房、邀请、准备、开局、同版本恢复与最终结算", async t => {
  const p = pageFor(t);
  p.roomOpen("create");
  p.roomEdit(event({ field: "title" }));
  p.roomSave(event({}, "  测试局  "));
  p.roomEdit(event({ field: "password" }));
  p.roomSave(event({}, "56"));
  assert.match(p.data.room.error, /密码/);
  p.roomSave(event({}, "5666"));
  p.roomLimit(event({ n: 4 }));
  p.reply = () => state(1);
  await p.roomCreate();
  assert.equal(p.commands[0].action, "create");
  assert.equal(p.commands[0].title, "测试局");
  assert.equal(p.commands[0].password, "5666");
  assert.equal(p.data.room.password, "5666");
  assert.equal(p.data.room.waiting, true);
  assert.equal(p.data.room.canStart, false);
  assert.equal(p.listen.id, code);
  assert.equal(p.qrRequests, 1);
  assert.deepEqual(links.inviteFrom(p.roomShare().path), { invite, from: "discover" });
  assert.equal(getRecentScoreRoom().gameType, "joker");
  p.roomStart();
  assert.equal(p.commands.length, 1);
  p.reply = () => state(2);
  p.listen.update(2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(p.data.room.canStart, true);
  assert.equal(p.data.players[1].seat, 1);
  assert.match(p.data.players[1].presetKey, /^avatars\//);
  p.reply = () => state(3, "playing");
  await p.roomStart();
  assert.equal(p.commands.at(-1).version, 2);
  assert.equal(p.frames.length, 1);
  assert.equal(p.roomShare(), null);
  assert.equal(p.data.voiceAvailable, true);
  p.roomReceive(state(1));
  p.roomReceive(state(3, "playing"));
  assert.equal(p.frames.length, 1);
  p.data.syncError = true;
  await p.sync();
  assert.equal(p.commands.at(-1).version, 0);
  assert.equal(p.frames.length, 2);
  p.roomReceive({ ...state(4, "finished"), final: {}, closed: true });
  assert.equal(p.frames.at(-1).joker.phase, "finished");
  assert.equal(p.listen, null);
  assert.equal(p.data.chatReady, false);
  assert.equal(p.data.resumeCode, "");
  assert.equal(p.store.has(p.api.storage), false);
});

test("访客手输房间、修改昵称、准备、暂离重连与真实退赛", async t => {
  const p = pageFor(t);
  p.roomOpen("join");
  p.roomPanel(event({ panel: "manual" }));
  p.roomInput(event({ field: "code" }, code));
  p.roomJoin();
  assert.equal(p.data.room.focus, "joinPassword");
  p.roomInput(event({ field: "joinPassword" }, "1234"));
  p.roomInput(event({ field: "name" }, "夏"));
  p.reply = () => state(1, "waiting", 1);
  await p.roomJoin();
  assert.equal(p.commands[0].password, "1234");
  assert.equal(p.data.room.host, false);
  assert.equal(p.data.room.joinPassword, "");
  assert.equal(p.data.me, 1);
  assert.equal(p.roomShare(), null);
  p.roomSeat(event({ i: 1, field: "name" }));
  p.reply = () => {
    const r = state(2, "waiting", 1);
    r.members[1].name = "新昵称";
    r.members[1].ready = false;
    return r;
  };
  await p.roomSave(event({}, "新昵称"));
  assert.equal(p.commands.at(-1).action, "rename");
  assert.equal(p.data.self.name, "新昵称");
  p.reply = () => state(3, "waiting", 1);
  await p.roomReady();
  assert.equal(p.commands.at(-1).yes, true);
  assert.equal(p.commands.at(-1).version, 2);
  p.roomExit();
  assert.equal(p.data.resumeCode, code);
  assert.equal(p.listen, null);
  assert.equal(p.data.mode, "entry");
  p.reply = () => state(4, "playing", 1);
  await p.roomResume();
  assert.equal(p.commands.at(-1).action, "sync");
  assert.equal(p.data.mode, "table");
  p.reply = () => state(5, "playing", 1);
  await p.roomLeave();
  assert.equal(p.commands.at(-1).action, "leave");
  assert.equal(p.data.resumeCode, "");
  assert.equal(p.room, null);
});

test("邀请令牌按入口验证，游客主动填昵称，积分赛须登录并再次确认", async t => {
  const p = pageFor(t);
  p.roomOpen("join");
  wx.scanCode = ({ success, complete }) => { success({ result: "sg_d_" + invite }); complete(); };
  p.roomScan();
  assert.match(p.data.room.error, /小丑牌/);
  p.reply = () => { throw { code: "score_action_forbidden" }; };
  wx.scanCode = ({ success, complete }) => { success({ path: links.invitePath(invite, "discover") }); complete(); };
  p.roomScan();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(p.commands[0].action, "sync");
  assert.equal(p.data.room.invite, true);
  p.roomInput(event({ field: "name" }, "新朋友"));
  p.reply = () => ({ matchPreview: true, title: "积分赛", hostName: "秋", limit: 4 });
  await p.roomJoin();
  assert.equal(p.commands[1].invite, invite);
  assert.equal(p.data.matchIntent.title, "积分赛");
  assert.ok(!JSON.stringify(p.data.matchIntent).includes(invite));
  p.confirmMatch();
  assert.equal(p.commands.length, 2);
  p.roomHide();
  p.store.set("accessToken", "token");
  p.store.set("funboxUser", { id: 122, displayName: "夏" });
  p.data.mode = "entry";
  p.roomShow();
  p.install();
  assert.equal(p.data.signedIn, true);
  assert.equal(p.data.mode, "room");
  assert.equal(p.commands.length, 2);
  p.reply = () => ({ ...state(2, "waiting", 1), match: {} });
  await p.confirmMatch();
  assert.equal(p.commands.at(-1).pointsMatch, true);
  assert.equal(p.commands.at(-1).invite, invite);
  assert.equal(p.data.room.points, true);
  assert.equal(p.data.matchIntent, null);
});

test("请求防重入，掉线重试复用编号，旧同步回执不能覆盖新版本或重新打开已退出页面", async t => {
  const p = pageFor(t);
  let resolve;
  p.roomOpen("create");
  p.reply = () => new Promise(done => { resolve = done; });
  const creating = p.roomCreate();
  await p.roomCreate();
  p.roomExit();
  assert.equal(p.commands.length, 1);
  assert.equal(p.data.mode, "room");
  resolve(Promise.reject({ isNetworkError: true }));
  await creating;
  p.reply = () => state(1);
  await p.roomCreate();
  assert.equal(p.commands[0].requestId, p.commands[1].requestId);
  p.reply = () => { throw { isNetworkError: true }; };
  await p.sync();
  assert.equal(p.data.roomOffline, true);
  assert.equal(p.room.code, code);
  p.reply = () => new Promise(done => { resolve = done; });
  const old = p.sync();
  p.roomReceive(state(4, "playing"));
  resolve(state(2));
  await old;
  assert.equal(p.room.version, 4);
  const delayed = p.sync();
  p.roomExit();
  resolve(state(5, "finished"));
  await delayed;
  assert.equal(p.room, null);
  assert.equal(p.data.mode, "entry");
  assert.equal(p.frames.length, 1);
  p.reply = () => { throw { code: "score_not_found" }; };
  await p.roomResume();
  assert.equal(p.data.resumeCode, "");
  assert.match(p.errors.at(-1), /房间已关闭/);
});

test("文字、表情和互动道具使用真实聊天模块，心跳只推送新消息，离开时清理草稿", async t => {
  const p = pageFor(t);
  p.roomReceive(state(1));
  assert.equal(p.data.chatReady, true);
  p.reply = command => command.action === "sync" ? { code, version: 1, now: Date.now() } :
    { messages: [{ id: p.data.chatLast + 1, seat: 0, text: command.text, sticker: command.sticker, at: Date.now() }] };
  p.openTableChat();
  p.setChatDraft("等一下");
  await p.sendChatText();
  assert.equal(p.data.chatDraft, "");
  assert.equal(p.commands.at(-1).action, "chat");
  assert.equal(p.commands.at(-1).voiceEpoch, 2);
  await p.sendTableMessage({ sticker: 4 });
  assert.equal(p.data.chatRows.length, 2);
  assert.equal(p.commands.at(-1).chatAfter, 1);
  p.setChatDraft("稍等");
  p.roomReceive(state(3, "playing"));
  assert.equal(p.data.chatOpen, false);
  assert.equal(p.data.chatDraft, "稍等");
  const msg = { id: 3, seat: 1, text: "加油", at: Date.now() };
  p.roomReceive({ code, version: 3, messages: [msg, msg] });
  assert.equal(p.data.chatRows.length, 3);
  assert.equal(p.data.chatUnread, 1);
  const stage = { sync() {}, open(seat, full) { this.target = { seat, full }; }, pause() {} };
  p.selectComponent = () => stage;
  p.openChatReactions({ ...event({ i: 1 }), type: "longpress" });
  assert.deepEqual(stage.target, { seat: 1, full: true });
  assert.equal(p.api.voicePath, "/miniprogram/joker/voice");
  p.roomExit();
  assert.equal(p.data.chatDraft, "");
  assert.equal(p.data.chatReady, false);
});

test("房主移出与允许回房沿用成员管理，旧版本二次确认必须重新选择", async t => {
  const p = pageFor(t);
  p.roomReceive(state(1));
  p.roomMembers();
  p.chooseRoomMember(event({ id: 4, action: "remove" }));
  assert.equal(p.data.memberChoice.member.name, "夏");
  p.roomReceive(state(2));
  await p.confirmMemberChange();
  assert.equal(p.commands.length, 0);
  assert.match(p.data.memberError, /重新选择/);
  p.chooseRoomMember(event({ id: 4, action: "remove" }));
  p.reply = () => {
    const r = state(3);
    r.removedMembers = [r.members.pop()];
    return r;
  };
  await p.confirmMemberChange();
  assert.equal(p.commands.at(-1).memberId, 4);
  assert.equal(p.data.members.length, 1);
  assert.equal(p.data.room.canStart, false);
  p.roomMembers();
  p.chooseRoomMember(event({ id: 4, action: "allowRejoin" }));
  assert.equal(p.data.memberChoice.allow, true);
  p.reply = () => state(4);
  await p.confirmMemberChange();
  assert.equal(p.commands.at(-1).action, "allowRejoin");
});

test("积分建房确认前不发请求，余额竞争后可重新确认，切号清空原房间", async t => {
  const p = pageFor(t);
  p.roomHide();
  p.store.set("accessToken", "first");
  p.store.set("funboxUser", { id: 1, displayName: "秋" });
  p.roomShow();
  p.install();
  p.roomOpen("create");
  p.data.room.points = true;
  p.roomCreate();
  assert.equal(p.commands.length, 0);
  assert.equal(p.data.matchIntent.create, true);
  assert.ok(!("password" in p.data.matchIntent));
  p.walletReady();
  p.reply = () => { throw { code: "match_low" }; };
  await p.confirmMatch();
  assert.equal(p.data.matchIntent.create, true);
  assert.equal(p.data.walletMounted, false);
  p.reply = () => ({ ...state(1), match: {} });
  await p.confirmMatch();
  assert.equal(p.commands.at(-1).action, "create");
  assert.equal(p.commands.at(-1).pointsMatch, true);
  p.roomHide();
  p.store.set("accessToken", "second");
  p.store.set("funboxUser", { id: 2, displayName: "夏" });
  p.roomShow();
  assert.equal(p.data.mode, "entry");
  assert.equal(p.room, null);
  assert.equal(p.data.accountName, "夏");
  assert.equal(p.data.resumeCode, "");
  assert.equal(p.roomShare(), null);
});

test("暂离期间首页已确认结算，游客仍能从大厅查阅一次结算并清理续房入口", async t => {
  const p = pageFor(t);
  p.store.set(p.api.storage,{ code, final:true, tracked:true });
  p.roomHide();
  p.roomShow();
  p.install();
  assert.equal(p.data.resumeFinal,true);
  assert.equal(p.data.resumeCode,code);
  p.reply = () => ({ ...state(7, "finished"), final:{}, closed:true });
  await p.roomResume();
  assert.equal(p.frames.at(-1).joker.phase,"finished");
  assert.equal(p.data.resumeCode,"");
  assert.equal(p.store.has(p.api.storage),false);
});

test("小丑牌快捷语、表情和常用项独立，沿用系统消息编号", t => {
  const { choicesFor, picker, phraseAt, recordUsage } = require("../packages/three-card/table/chat-choices");
  const p = pageFor(t);
  p.roomReceive(state(1));
  const waiting = choicesFor(p, "lobby");
  assert.ok(waiting.quick.some(q => q.text === "可以开啦"));
  p.roomReceive(state(2, "playing"));
  const play = choicesFor(p, "normal");
  assert.equal(play.game, "joker");
  assert.equal(p.data.chatPulse.unit, "幕");
  assert.ok(play.quick.every(q => !q.game && !q.lobby && !/偷鸡|抓鸡|我跟了/.test(q.text)));
  assert.ok(play.stickers.every(q => q.sticker <= 24 && q.sticker !== 5));
  assert.deepEqual(picker(play, "quick").chatCategories, ["推荐", "热门", "全部"]);
  assert.deepEqual(picker(play, "stickers").chatCategories, ["热门", "牌桌", "情绪", "全部"]);
  for (const q of play.quick) assert.equal(phraseAt(p, q.index).phraseId, q.phraseId);
  recordUsage(p, { phraseId: 16 });
  assert.equal(choicesFor(p, "normal").quick[0].phraseId, 16);
  const other = choicesFor({ data: { chatPulse: {} }, api: p.api }, "normal");
  assert.equal(other.wordCat, "热门");
  assert.ok(other.quick.some(q => q.text === "闷到底"));
  assert.ok(picker(other, "quick").chatCategories.includes("金花专属"));
});
