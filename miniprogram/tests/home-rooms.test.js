require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const storage = new Map();
const calls = [];
const routes = [];
const guestKey = "funbox.three-card.guest.v1";
let respond;
global.wx = {
  getStorageSync: key => storage.get(key) || "",
  setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
  removeStorageSync: key => storage.delete(key),
  request(options) {
    const call = { path: options.url.split("/api/v1")[1], header: options.header, data: options.data };
    calls.push(call);
    const result = respond(call);
    if (result === "offline") return options.fail({ errMsg: "network error" });
    options.success({ statusCode: result.statusCode || 200, data: result.body });
  },
  navigateTo(options) { routes.push(options.url); options.success?.(); options.complete?.(); },
  hideKeyboard() {},
  showToast() {},
};
const entries = require("../utils/feature-entries");
entries.watchFeatureEntries = (_, update) => {
  update({ roomJoin: "visible", roomResume: "visible", threeCard: "visible", gomoku: "visible" }, "live", "ready");
  return () => {};
};
const tools = require("../utils/discover-entries");
tools.watchHolidayCard = () => () => {};
tools.recordRecentTool = () => {};
require("../utils/theme").bindPageTheme = () => () => {};
const rooms = require("../utils/score-session");
let home, table;
global.Component = ({ methods, data }) => { home = { ...methods, data }; };
require("../pages/index/panel");
global.Page = page => { table = page; };
require("../packages/three-card/table/index");

function mount(definition) {
  return {
    ...definition, data: structuredClone(definition.data),
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  };
}
const battle = {
  code: "123456", title: "周末好友局", me: 1, version: 2, limit: 4, cap: 10,
  members: [{ id: 1, name: "阿林", ready: true }, { id: 2, name: "小叶" }], records: [], now: Date.now(),
};
const missing = { statusCode: 404, body: { error: "score_not_found" } };
function form() {
  const page = mount(home);
  page.onShow();
  page.openManualJoin();
  page.setData({ roomCode: battle.code, joinPassword: "2468", nickname: " 小叶 ", reduceMotion: true });
  return page;
}
function guestRoom(id) {
  const room = { id, name: id, status: "waiting", gameType: "mahjong" };
  const token = "private-" + id;
  rooms.saveScoreSession({ roomId: id, guestToken: token, participantId: "guest" });
  rooms.saveRecentScoreRoom(room, { kind: "guest", token });
  return room;
}
test.beforeEach(() => {
  storage.clear();
  routes.length = calls.length = 0;
  respond = () => missing;
});

for (const signed of [false, true]) {
  test((signed ? "账号" : "游客") + "从首页输码加入好友对战，分包首次打开和回桌只同步原座位", async t => {
    if (signed) {
      storage.set("accessToken", "account-token");
      storage.set("funboxUser", { id: "alice", displayName: "小叶" });
    }
    respond = ({ path, data }) => {
      if (path === "/miniprogram/score-rooms/join") return missing;
      return { body: data.action === "guest" ? { key: "private-guest-key" } : battle };
    };
    const page = form();
    await page.joinByCode();
    const url = "/packages/three-card/table/index?from=home&resume=123456";
    assert.deepEqual(routes, [url]);
    assert.equal(page.data.joinPassword, "");
    assert.equal(storage.has("funboxScoreSessionV1"), false);
    assert.doesNotMatch(JSON.stringify(storage.get("funboxRecentScoreRoomV1")), /private|token|2468|members/);
    page.onHide();
    const game = mount(table);
    game._tplPlacement = "home";
    game._tplRuntime = { live: () => true };
    let subscriptions = 0;
    game.subscribe = () => subscriptions++;
    game.onLoad(Object.fromEntries(new URL("https://example.org" + url).searchParams));
    t.after(() => { game.onHide(); game.onUnload(); page.onHide(); });
    await game.onShow();
    assert.equal(game.data.mode, "lobby");
    assert.equal(game.data.self.id, 2);
    assert.equal(subscriptions, 1);
    game.onHide();
    await page.onShow();
    assert.equal(page.data.recentRoom.name, battle.title);
    await page.resumeRoom();
    assert.deepEqual(routes, [url, url]);
    const gameCalls = calls.slice(1);
    assert.deepEqual(gameCalls.map(c => c.data.action), [...(signed ? [] : ["guest"]), "join", "sync", "sync", "sync"]);
    const join = gameCalls.find(c => c.data.action === "join");
    assert.ok(join.data.requestId);
    assert.equal(join.data.name, "小叶");
    assert.equal(join.data.password, "2468");
    for (const call of gameCalls.filter(c => c.data.action !== "guest")) {
      assert.equal(call.path, "/miniprogram/three-card?placement=home");
      assert.equal(call.data.code, battle.code);
      assert.equal(call.header.Authorization, signed ? "Bearer account-token" : undefined);
      assert.equal(call.header["X-Battle-Key"], signed ? undefined : "private-guest-key");
    }
    game.receive({ code: battle.code, left: true });
    assert.equal(rooms.getRecentScoreRoom(), null);
  });
}

test("首页布阵中的军棋可回到原局，隐藏入口后禁止跳转，行棋时清除布阵标记", async t => {
  storage.set(guestKey, "junqi-guest");
  const page = form();
  t.after(() => page.onHide());
  const game = { code: battle.code, phase: "deploy", board: ["暗棋"] };
  rooms.saveRecentBattleRoom(game, "junqi");
  const recentRoom = rooms.getRecentScoreRoom();
  assert.equal(recentRoom.status, "active");
  assert.equal(recentRoom.deploying, true);
  assert.equal(recentRoom.board, undefined);
  page.setData({ recentRoom, featureEntries: { roomResume: "visible", junqi: "hidden" } });
  await page.resumeRoom();
  assert.deepEqual(routes, []);
  page.data.featureEntries.junqi = "visible";
  respond = ({ path }) => path === "/miniprogram/junqi?placement=home" ? { body: { ...game, phase: "playing" } } : missing;
  await page.resumeRoom();
  assert.deepEqual(routes, ["/packages/junqi/table/index?from=home&resume=123456"]);
  assert.equal(page.data.recentRoom.status, "active");
  assert.equal(page.data.recentRoom.deploying, undefined);
});

const sharedBattles = [["sichuan", "四川麻将"], ["sangong", "比三公"]];
for (const [id, title] of sharedBattles) test(title + "输码入房和继续牌局仅使用开放的对战入口，积分赛预览不算入房", async t => {
  storage.set(guestKey, "mahjong-guest");
  const page = form();
  t.after(() => page.onHide());
  const game = { code: battle.code, hand: { number: 1 }, table: { phase: id === "sichuan" ? "lack" : "bet" } };
  page.data.featureEntries = { roomJoin: "visible", roomResume: "visible", mahjong: "visible", [id]: "hidden" };
  respond = ({ path }) => path.includes("/" + id + "?") ? { body: { matchPreview: true } } : missing;
  await page.joinByCode();
  assert.equal(calls.length, 1);
  page.data.featureEntries[id] = "visible";
  await page.joinByCode();
  assert.match(page.data.errorMessage, new RegExp(title + ".*确认积分赛"));
  assert.equal(rooms.getRecentScoreRoom(), null);
  assert.deepEqual(routes, []);
  respond = ({ path }) => path === "/miniprogram/" + id + "?placement=home" ? { body: game } : missing;
  await page.joinByCode();
  const url = "/packages/three-card/" + id + "/index?from=home&resume=123456";
  assert.deepEqual(routes, [url]);
  assert.equal(rooms.getRecentScoreRoom().gameType, id);
  assert.equal(rooms.getRecentScoreRoom().name, title + " · 好友对战");
  await page.validateRecentRoom();
  assert.equal(page.data.recentRoom.status, "active");
  page.data.featureEntries[id] = "maintenance";
  await page.resumeRoom();
  assert.deepEqual(routes, [url]);
  page.data.featureEntries[id] = "visible";
  await page.resumeRoom();
  assert.deepEqual(calls.at(-1).data, { action: "sync", code: game.code });
  assert.deepEqual(routes, [url, url]);
  rooms.saveRecentBattleRoom({ code: game.code, final: {} }, id);
  assert.equal(rooms.getRecentScoreRoom(), null);
});

for (const [id, title] of sharedBattles) test(title + "积分赛结算或退赛后移除回桌入口，保留游戏内结算单", async t => {
  storage.set("accessToken", "alice-token");
  storage.set("funboxUser", { id: "alice" });
  const key = "funbox." + id + ".last.alice";
  const page = form();
  t.after(() => page.onHide());
  page.data.featureEntries[id] = "visible";
  for (const result of [{ match: { done: true } }, { match: {}, me: -1, matchId: 1 }]) {
    storage.set(key, { code: battle.code });
    rooms.saveRecentBattleRoom(battle, id);
    respond = () => ({ body: { code: battle.code, ...result } });
    await page.validateRecentRoom(true);
    assert.equal(page.data.recentRoom, null);
    assert.equal(rooms.getRecentScoreRoom(), null);
    assert.equal(storage.get(key).final, true);
    assert.deepEqual(routes, []);
  }
});

test("记分密码错误、网络异常时不向对战重复提交，对战密码错误时保留输入", async () => {
  const wrong = { statusCode: 403, body: { error: "score_room_password_invalid" } };
  for (const scenario of ["offline", "score", "battle"]) {
    calls.length = 0;
    storage.set(guestKey, "guest");
    respond = ({ path }) => scenario === "offline" ? "offline"
      : scenario === "battle" && path.endsWith("/join") ? missing : wrong;
    const page = form();
    await page.joinByCode();
    assert.equal(calls.length, scenario === "battle" ? 2 : 1);
    assert.equal(routes.length, 0);
    assert.equal(page.data.joinPassword, "2468");
    if (scenario !== "offline") assert.equal(page.data.joinErrorField, "joinPassword");
    page.onHide();
  }
});

test("多间记分和对战按最近进入顺序回退，失效房间上的点击不会打开另一间", async () => {
  storage.set(guestKey, "private-key");
  const first = guestRoom("first");
  const second = guestRoom("second");
  rooms.saveRecentBattleRoom(battle);
  rooms.saveRecentBattleRoom({ ...battle, code: "654321", title: "最新" });
  assert.equal(rooms.getRecentScoreRoom().name, "最新");
  respond = ({ data }) => data.code === "654321" ? missing : { body: { ...battle, hand: {} } };
  const page = mount(home);
  await page.onShow();
  assert.equal(page.data.recentRoom.name, battle.title);
  assert.equal(page.data.recentRoom.status, "active");
  respond = ({ path }) => path.includes("three-card") ? { body: { ...battle, final: {} } }
    : { body: { room: path.endsWith("/second") ? { ...second, status: "cancelled" } : first } };
  await page.resumeRoom();
  assert.equal(page.data.recentRoom.name, "first");
  assert.deepEqual(routes, []);
  assert.equal(calls.at(-1).header.Authorization, "Bearer private-first");
  await page.resumeRoom();
  assert.deepEqual(routes, ["/pages/score/room/index?roomId=first&from=resume"]);
  assert.equal(rooms.credentialForRoom("first").token, "private-first");
  assert.doesNotMatch(JSON.stringify(page.data.recentRoom), /private/);
  page.onHide();
});

test("首页停留到期时重新确认，其他玩家续时后继续展示，关闭后移除", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  storage.set(guestKey, "guest");
  rooms.saveRecentBattleRoom(battle);
  respond = () => calls.length === 3 ? missing : { body: { ...battle, idleUntil: battle.now + 600000 } };
  const page = mount(home);
  await page.onShow();
  for (const count of [2, 3]) {
    t.mock.timers.tick(600000);
    await page._resumeLookup.promise;
    assert.equal(calls.length, count);
    assert.equal(!!page.data.recentRoom, count === 2);
  }
  page.onHide();
});

test("对战和记分的最近房间按账号隔离，退出后不复用登录身份", () => {
  storage.set("accessToken", "alice");
  storage.set("funboxUser", { id: "alice" });
  guestRoom("alice-room");
  rooms.saveRecentBattleRoom(battle);
  storage.set("funboxUser", { id: "bob" });
  storage.set("accessToken", "bob");
  assert.equal(rooms.getRecentScoreRoom(), null);
  assert.equal(rooms.getScoreSession("alice-room"), null);
  rooms.saveRecentBattleRoom({ ...battle, title: "bob-room" });
  storage.delete("accessToken");
  storage.delete("funboxUser");
  assert.equal(rooms.getRecentScoreRoom(), null);
  storage.set("accessToken", "refreshed");
  storage.set("funboxUser", { id: "alice" });
  assert.equal(rooms.getRecentScoreRoom().name, battle.title);
  rooms.clearRecentScoreRoom(battle.code);
  assert.equal(rooms.getRecentScoreRoom().name, "alice-room");
});

test("升级前的游客对战可以回桌，房间关闭后不会重复出现", async () => {
  storage.set(guestKey, "guest");
  storage.set("funbox.three-card.last.guest", { code: battle.code, password: "1234" });
  const page = mount(home);
  respond = () => ({ body: battle });
  await page.onShow();
  assert.equal(page.data.recentRoom.name, battle.title);
  assert.doesNotMatch(JSON.stringify(page.data.recentRoom), /password/);
  respond = () => missing;
  await page.resumeRoom();
  assert.equal(rooms.getRecentScoreRoom(), null);
  assert.deepEqual(routes, []);
  page.onHide();
});

test("记分房闲置后停止轮询并显示关房原因，其他房间的凭证可继续使用", async () => {
  const previous = guestRoom("earlier");
  const room = { ...guestRoom("expired"), version: 2, idleUntil: Date.now() - 1 };
  const page = mount(require("../utils/score-room-base"));
  page.credential = rooms.credentialForRoom(room.id);
  page.setData({ roomId: room.id, room });
  let stopped = 0;
  page.realtimeClose = () => stopped++;
  page.pollTimer = setInterval(() => {}, 10000);
  respond = () => ({ body: { room: { ...room, status: "cancelled", version: 3 } } });
  try {
    await page.refreshRoom();
    assert.equal(page.data.room, null);
    assert.equal(page.pollTimer, null);
    assert.equal(stopped, 1);
    assert.match(page.data.errorMessage, /10 分钟.*自动关闭/);
    assert.equal(rooms.getRecentScoreRoom().roomId, previous.id);
    assert.equal(rooms.credentialForRoom(previous.id).token, "private-earlier");
  } finally {
    clearInterval(page.pollTimer);
  }
});

test("五子棋回桌只同步当前座位，撤销首页展示时保留发现页的回桌凭据", async t => {
  const key = require("../utils/battle-api").battleStorage("", "gomoku");
  const game = { code: "634921", title: "晚间棋局", phase: "playing" };
  storage.set(guestKey, "chess-guest");
  storage.set(key, { code:game.code, tracked:true });
  rooms.saveHostRoomPassword(key + "." + game.code, "3321");
  rooms.saveRecentBattleRoom(game, "gomoku");
  const page = mount(home);
  t.after(() => page.onHide());
  respond = call => {
    assert.equal(call.path,"/miniprogram/gomoku?placement=home");
    assert.deepEqual(call.data,{ action:"sync", code:game.code });
    assert.equal(call.header["X-Battle-Key"], "chess-guest");
    return { body:game };
  };
  await page.onShow();
  assert.equal(page.data.recentRoom.gameType, "gomoku");
  assert.equal(page.data.recentRoom.status, "active");
  await page.resumeRoom();
  assert.deepEqual(routes,["/packages/gomoku/table/index?from=home&resume=634921"]);
  page.onHide();
  respond = () => ({ statusCode:403, body:{error:"mini_feature_restricted"} });
  await page.onShow();
  assert.equal(page.data.recentRoom, null);
  assert.equal(storage.get(key).code, game.code);
  assert.equal(rooms.getHostRoomPassword(key + "." + game.code), "3321");
});

test("首页移除已自动结算的牌桌后，游客仍能从炸金花查看上次结算", async t => {
  storage.set(guestKey, "guest");
  const key = "funbox.three-card.last.guest";
  storage.set(key, { code: battle.code, tracked: true });
  rooms.saveRecentBattleRoom(battle);
  const rows = [...battle.members, { id: 3, name: "小明" }].map((p, i) => ({
    ...p, avatar: i, net: i === 1 ? 2 : -1, amount: i === 1 ? 200 : -100, bonus: 0, won: i === 1,
  }));
  const result = { ...battle, members: rows, records: [{ number: 1, winners: [1], players: rows, events: [] }],
    final: { reason: "idle", rows, cents: 100, settledAt: Date.now() } };
  respond = () => ({ body: result });
  const page = mount(home);
  await page.onShow();
  assert.equal(rooms.getRecentScoreRoom(), null);
  page.onHide();
  const game = mount(table);
  game._tplPlacement = "home";
  game._tplRuntime = { live: () => true };
  game.onLoad({});
  t.after(() => { game.onHide(); game.onUnload(); });
  await game.onShow();
  assert.equal(game.data.resumeCode, battle.code);
  assert.equal(game.data.resumeFinal, true);
  await game.resume();
  assert.equal(game.data.mode, "final");
  assert.equal(game.data.final.idle, true);
  assert.equal(game.data.final.personal.amountText, "+2.00 金币");
  assert.match(game.data.final.statement, /自动结算/);
  assert.equal(calls.at(-1).data.action, "sync");
});

const { saveSession, clearSession } = require("../utils/auth");
const invite = "aB_-123456789012345678";
const login = () => saveSession({ accessToken: "alice-token", user: { id: "alice", displayName: "玩家B" } });

function openTable(t, options) {
  const game = mount(table);
  game._tplPlacement = "home";
  game._tplRuntime = { live: () => true };
  game.subscribe = () => {};
  game.onLoad(options);
  t.after(() => { if (game.active) game.onHide(); game.onUnload(); });
  return game;
}

test("炸金花游客对局中登录返回，同步原手牌与累计净分，首页仍能回桌", async t => {
  storage.set(guestKey, "guest-proof");
  const members = [battle.members[0], { id: 2, name: "玩家A" }, { id: 3, name: "小明" }];
  const players = members.map(p => ({ ...p, paid: 1, net: -1, bonus: 0, won: false }));
  const room = { ...battle, members, version: 10, now: Date.now(),
    records: [{ number: 1, pot: 3, winners: [1], players: players.map(p => p.id === 2 ? { ...p, net: 2, won: true } : p) }],
    hand: { number: 2, level: 1, round: 1, pot: 3, turn: 0, events: [], deadline: Date.now() + 30000,
      players: players.map(p => p.id === 2 ? { ...p, seen: true, cards: [2, 3, 4] } : p) } };
  respond = ({ data }) => data.action === "sync" && data.invite
    ? { statusCode: 403, body: { error: "score_action_forbidden" } }
    : { body: data.action === "join" ? { ...battle, members } : room };
  const game = openTable(t, { invite: "h_" + invite });
  await game.onShow();
  game.setData({ inviteName: "玩家A" });
  await game.joinInvite();
  assert.equal(game.data.mode, "lobby");
  await game.sync();
  assert.equal(game.data.mode, "table");
  game.onHide();
  calls.length = 0;
  login();
  await game.onShow();
  assert.deepEqual(calls.map(c => c.data.action), ["sync"]);
  const { data, header } = calls[0];
  assert.equal(data.code, "123456");
  assert.ok(!data.version);
  assert.equal(header.Authorization, "Bearer alice-token");
  assert.equal(header["X-Battle-Key"], "guest-proof");
  assert.equal(game.data.self.id, 2);
  assert.equal(game.data.self.name, "玩家A");
  assert.equal(game.data.hand.mine.balance, 1);
  assert.deepEqual(game.data.hand.mine.cards.map(c => c.rank), ["4", "5", "6"]);
  assert.equal(game.data.wait.viewer, false);
  game.onHide();
  const page = mount(home);
  t.after(() => page.onHide());
  await page.onShow();
  assert.equal(page.data.recentRoom?.roomId, battle.code);
  assert.doesNotMatch(JSON.stringify(page.data.recentRoom), /guest-proof|alice-token/);
  await page.resumeRoom();
  assert.deepEqual(routes, ["/packages/three-card/table/index?from=home&resume=123456"]);
});

test("游客回首页再登录，首页直接验证原座位，不发起新加入", async t => {
  storage.set(guestKey, "guest-proof");
  rooms.saveRecentBattleRoom(battle);
  login();
  respond = () => ({ body: battle });
  const page = mount(home);
  t.after(() => page.onHide());
  await page.onShow();
  assert.deepEqual(calls.map(c => c.data), [{ action: "sync", code: "123456" }]);
  assert.equal(calls[0].header.Authorization, "Bearer alice-token");
  assert.equal(calls[0].header["X-Battle-Key"], "guest-proof");
  assert.equal(page.data.recentRoom?.roomId, battle.code);
});

for (const switchAccount of [false, true]) {
  test("游客离开页面登录后重新扫码，" + (switchAccount ? "切换账号不能继承游客座位" : "原账号携带游客凭证恢复座位"), async t => {
    storage.set(guestKey, "guest-proof");
    rooms.saveRecentBattleRoom(battle);
    login();
    if (switchAccount) {
      clearSession();
      saveSession({ accessToken: "bob-token", user: { id: "bob" } });
      assert.equal(rooms.getRecentScoreRoom(), null);
    }
    respond = () => switchAccount ? missing : { body: battle };
    const game = openTable(t, { scene: "h_" + invite });
    await game.onShow();
    const { data, header } = calls[0];
    assert.equal(data.invite, invite);
    assert.equal(header.Authorization, switchAccount ? "Bearer bob-token" : "Bearer alice-token");
    assert.equal(header["X-Battle-Key"], switchAccount ? undefined : "guest-proof");
    assert.equal(game.data.self?.id, switchAccount ? undefined : 2);
  });
}
