require("./helpers/native-controller.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const storage = new Map();
const requests = [];
const dialogs = [];
let response;
global.wx = {
  getStorageSync: key => storage.get(key) || "",
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  showToast() {},
  showModal: options => dialogs.push(options),
  request(options) {
    requests.push(options);
    options.success(response);
  },
};
const sessions = require("../utils/score-session");
const api = require("../utils/score-api");
const { battleRoster, choiceFor } = require("../utils/room-members");
const { project } = require("../packages/three-card/table/view");

function controller(file) {
  let definition;
  global.Page = page => { definition = page; };
  require(file);
  return () => ({
    ...definition,
    data: { ...structuredClone(definition.data), roomId: "r" },
    credential: { kind: "guest", token: "seat" },
    setData(patch, callback) { Object.assign(this.data, patch); callback?.(); },
    startRealtime() {}, stopRealtime() {}, startPolling() {}, ensureInviteToken() {}, ensureInviteCode() {},
    maybeBindParticipantAccount() {},
  });
}
const scorePage = controller("../pages/score/room/index");
const pokerPage = controller("../pages/score/poker-room/index");
const tap = (id, action = "remove") => ({ currentTarget: { dataset: { id, action } } });
function room(gameType = "generic") {
  return {
    id: "r", code: "023456", name: "周末", gameType, version: 7, status: "active", centsPerPoint: 100,
    selfParticipantId: "p0", giftBatches: [], participants: ["阿文", "小满", "春雨"].map((displayName, i) => ({
      id: "p" + i, displayName, role: i ? "guest" : "host", status: "active",
      totalPoints: [-9, 9, 0][i], joinedAt: "2026-10-01T00:00:0" + i + "Z",
      ...(gameType === "mahjong" ? { mahjongSeat: i + 1 } : {}),
    })),
  };
}
test.beforeEach(() => {
  storage.clear();
  requests.length = dialogs.length = 0;
  response = undefined;
});

test("通用与麻将记分仅房主可移出，取消不提交，确认后移除给分对象并保留结算行", async () => {
  for (const game of ["generic", "mahjong"]) {
    const page = scorePage();
    const state = room(game);
    await page.applyRoom({ ...state, selfParticipantId: "p1" });
    page.openMemberPanel();
    assert.equal(page.data.memberList, null);
    await page.applyRoom(state);
    page.openMemberPanel();
    assert.equal(page.data.sheet, "roomMembers");
    assert.equal(page.data.memberList.active[0].action, "");
    if (game === "mahjong") assert.equal(page.data.memberList.active[1].initial, "南");
    page.chooseRoomMember(tap("p0"));
    assert.equal(page.data.memberChoice, null);
    page.chooseRoomMember(tap("p1"));
    assert.match(page.data.memberChoice.title, /小满/);
    page.closeMemberPanel();
    assert.equal(page.data.memberChoice, null);
    assert.equal(requests.length, 0);
    const next = structuredClone(state);
    next.version++;
    next.participants[1].status = "removed";
    response = { statusCode: 200, data: { room: next } };
    page.chooseRoomMember(tap("p1"));
    await page.confirmMemberChange();
    assert.equal(requests.length, 1);
    const sent = requests.pop();
    assert.match(sent.url, /\/score-rooms\/r\/participants\/p1\/remove$/);
    assert.equal(sent.data.expectedRoomVersion, 7);
    assert.equal(sent.data.action, "remove");
    assert.equal(page.data.sheet, "");
    assert.ok(!page.data.recipients.some(p => p.id === "p1"));
    assert.equal(page.data.settlementRows.find(p => p.participantId === "p1").totalPoints, 9);
    page.openMemberPanel();
    page.chooseRoomMember(tap("p1", "allowRejoin"));
    assert.equal(page.data.memberChoice.confirm, "允许回房");
    assert.equal(page.data.memberList.former[0].actionLabel, "允许回房");
  }
});

test("成员管理遇到版本变化或房主转让时，旧确认不能提交", async () => {
  const page = scorePage();
  const state = room();
  await page.applyRoom(state);
  page.openMemberPanel();
  page.chooseRoomMember(tap("p1"));
  await page.applyRoom({ ...state, version: 8 });
  await page.confirmMemberChange();
  assert.match(page.data.memberError, /重新选择/);
  assert.equal(page.data.memberChoice, null);
  page.chooseRoomMember(tap("p1"));
  await page.applyRoom({ ...state, version: 9, selfParticipantId: "p2" });
  await page.confirmMemberChange();
  assert.equal(page.data.sheet, "");
  assert.equal(requests.length, 0);
});

test("炸金花记分在局玩家可撤销局后移出，待入座成员立即移出，原有审批与转让入口保留", async () => {
  const page = pokerPage();
  const state = room("zhajinhua");
  state.participants[2].seatStatus = "pending";
  state.zhaJinHuaSettings = { rulesVersion: 2, antePoints: 1, maxBetPoints: 10 };
  state.currentZhaJinHuaHand = { id: "h", phase: "betting", players: [], actions: [], potPoints: 2 };
  await page.applyRoom(state);
  page.openSheet({ currentTarget: { dataset: { sheet: "members" } } });
  assert.equal(page.data.sheet, "roomMembers");
  assert.equal(page.data.memberList.active.length, 2);
  page.chooseRoomMember(tap("p2"));
  assert.equal(page.data.memberChoice.confirm, "确认移出");
  page.closeMemberPanel();
  page.chooseRoomMember(tap("p1"));
  assert.equal(page.data.memberChoice.confirm, "确认局后移出");
  const scheduled = structuredClone(state);
  scheduled.version++;
  scheduled.participants[1].removal = "scheduled";
  response = { statusCode: 200, data: { room: scheduled } };
  await page.confirmMemberChange();
  assert.equal(page.data.memberList.active[1].actionLabel, "撤销");
  response = { statusCode: 200, data: { room: { ...state, version: 9 } } };
  await page.chooseRoomMember(tap("p1", "undoRemove"));
  assert.deepEqual(requests.map(r => r.data.action), ["remove", "undoRemove"]);
  assert.equal(page.data.memberList.active[1].action, "remove");
  await page.applyRoom({ ...state, version: 10, currentZhaJinHuaHand: null });
  assert.equal(page.data.poker.canManage, true);
  assert.equal(page.data.poker.showAdmissionNotice, true);
});

test("好友对战按稳定成员编号选择，房主不能移出自己，普通成员不生成管理列表", () => {
  const members = ["房主","小林","小雨"].map((name, i) => ({ id: 10 + i, avatar: i, name, ready: true }));
  const state = { members, me: 0, version: 7, limit: 4, records: [], removedMembers: [{ id: 5, name: "小余" }] };
  const view = project(state);
  const list = battleRoster(state, view);
  assert.equal(choiceFor(list, 10, "remove"), null);
  assert.match(choiceFor(list, "11", "remove").note, /至少 3 人/);
  assert.equal(choiceFor(list, 5, "allowRejoin").member.name, "小余");
  assert.equal(battleRoster({ ...state, me: 1 }, view), null);
  state.hand = { turn: 0, players: members };
  state.scheduled = [12];
  const playing = battleRoster(state, view);
  assert.equal(playing.active[2].action, "undoRemove");
  assert.equal(choiceFor(playing, 12, "remove"), null);
  assert.match(choiceFor(playing, 11, "remove").title, /本局结束后移出/);
});

test("移出通知关闭房间，旧游客凭证仅作为原房间入房证明，不再恢复为有效会话", async () => {
  const page = scorePage();
  const state = { ...room(), selfParticipantId: "p1" };
  sessions.saveScoreSession({ roomId: "r", participantId: "p1", guestToken: "seat" });
  await page.applyRoom(state);
  response = { statusCode: 403, data: { error: "score_member_removed" } };
  await page.loadRoom({ quiet: true });
  assert.equal(dialogs[0].title, "你已被移出房间");
  assert.equal(page.data.room, null);
  assert.equal(page.credential, null);
  assert.equal(sessions.getScoreSession("r"), null);
  assert.equal(sessions.getRecentScoreRoom(), null);
  response = { statusCode: 403, data: { error: "score_rejoin_approval" } };
  for (const [input, options, expected] of [
    [{ code: "023456" }, {}, "seat"], [{ inviteToken: "abc" }, { roomId: "r" }, "seat"], [{ code: "999999" }, {}, undefined],
  ]) {
    await assert.rejects(api.joinScoreRoom(input, options), e => /允许你回房/.test(api.getScoreErrorMessage(e)));
    const { header, data } = requests.at(-1);
    assert.equal(header["X-Score-Previous-Token"], expected);
    assert.equal(header.Authorization, undefined);
    assert.deepEqual(data, input);
  }
});

test("三个页面共用成员弹层、主题色和主包头像模板，保留原有记分操作", () => {
  const read = file => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
  for (const page of ["pages/score/room", "pages/score/poker-room", "packages/three-card/table"]) {
    assert.match(read(page + "/index.wxml"), /<include src="\/templates\/room-members.wxml"/);
  }
  const markup = read("templates/room-members.wxml");
  assert.match(markup, /<import src="\/templates\/battle-avatar.wxml"/);
  assert.match(markup, /data-action="admit"/);
  assert.match(markup, /data-action="offer_host"/);
  assert.match(markup, /bindtap="cancelHand"/);
  assert.match(markup, /bindtap="confirmMemberChange"/);
  assert.match(read("templates/room-members.wxss"), /var\(--fb-danger-soft\)/);
});

test("对战牌桌从更多菜单进入，确认提交成员编号，收到移出通知后清空房间", async () => {
  const page = controller("../packages/three-card/table/index")();
  const members = ["阿宁", "小陈", "老孟"].map((name, i) => ({ id: 5 + i, name, avatar: i, ready: true }));
  const state = {
    title: "周末局", code: "023456", me: 0, now: Date.now(), version: 8, members, limit: 3, cap: 10, records: [],
    hand: {
      number: 1, turn: 1, level: 1, round: 1, pot: 3, events: [], deadline: Date.now() + 30000,
      players: members.map(p => ({ ...p, net: -1, paid: 1, bonus: 0, share: 0, out: "" })),
    },
  };
  Object.assign(page, {
    active: true, seq: 1, _tplRuntime: { live: () => true },
    api: { token: "", username: "", storage: "test", async send(cmd) {
      requests.push(cmd);
      return { ...state, version: 9, scheduled: [6] };
    } },
  });
  page.receive(state);
  page.data.moreOpen = true;
  page.openMemberPanel();
  assert.equal(page.data.moreOpen, false);
  page.chooseRoomMember(tap(6));
  assert.equal(requests.length, 0);
  await page.confirmMemberChange();
  assert.equal(requests[0].memberId, 6);
  assert.equal(requests[0].action, "remove");
  assert.equal(requests[0].version, 8);
  assert.equal(page.data.memberList.active[1].action, "undoRemove");
  page.receive({ ...state, version: 10, me: 1 });
  assert.equal(page.data.memberList, null);
  page.receive({ code: state.code, version: 11, left: true, kicked: true });
  assert.equal(dialogs[0].title, "你已被移出房间");
  assert.equal(page.data.mode, "entry");
  assert.equal(page.data.hand, null);
  assert.deepEqual(page.data.members, []);
});

test("玩家离线时被移出，首次再开邀请保留加入页和原身份凭证", async () => {
  const page = scorePage();
  const state = room();
  sessions.saveScoreSession({ roomId: state.id, participantId: "p1", guestToken: "seat" });
  page.data.inviteToken = "original-invite";
  response = { statusCode: 403, data: { error: "score_member_removed" } };
  await page.prepareInvitePreview(async () => ({ room: state }));
  assert.equal(page.data.joinNeeded, true);
  assert.equal(page.data.inviteToken, "original-invite");
  assert.equal(sessions.getScoreSession(state.id), null);
  assert.equal(sessions.previousScoreToken(state.id), "seat");
  assert.equal(dialogs.length, 0);
});
