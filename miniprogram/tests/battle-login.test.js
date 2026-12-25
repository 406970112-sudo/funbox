const { test } = require("node:test");
const assert = require("node:assert/strict");
const { session, battleStorage, guestKey } = require("../utils/battle-api");
const { saveSession, clearSession } = require("../utils/auth");
const { saveRecentBattleRoom, getRecentScoreRoom, saveHostRoomPassword, getHostRoomPassword } = require("../utils/score-session");

function client(t) {
  const store = new Map([[guestKey, "original-key"]]);
  const calls = [];
  global.wx = {
    getStorageSync: key => store.get(key) || "",
    setStorageSync: (key, value) => store.set(key, structuredClone(value)),
    removeStorageSync: key => store.delete(key),
    request(opts) {
      calls.push(opts);
      opts.success({ statusCode: 200, data: { code: "123456", me: 0, members: [{ id: 3, name: "A" }] } });
    },
  };
  t.after(() => delete global.wx);
  return { store, calls };
}

const login = id => saveSession({ accessToken: id + "-token", user: { id, displayName: "B" } });

test("登录能兼容旧的单桌记录，保留账号已存的其他德扑牌桌", t => {
  const { store } = client(t);
  const old = { roomId: "old-table", code: "123451" };
  const current = { roomId: "guest-table", code: "123452" };
  const destination = battleStorage("alice", "holdem");
  store.set(destination, { rooms: [old, current] });
  store.set(battleStorage("", "holdem"), current);
  login("alice");
  assert.deepEqual(store.get(destination).rooms, [current, old]);
});

test("各玩法原房间和房主密码随首次登录保留，退出或换号不可接管", async t => {
  const { store, calls } = client(t);
  const games = ["threeCard", "gomoku", "xiangqi", "sichuan", "holdem"];
  games.forEach((game, i) => {
    const room = { code: String(123451 + i), title: "原桌", roomId: "holdem-table" };
    saveRecentBattleRoom(room, game);
    const key = battleStorage("", game);
    store.set(key, game === "holdem" ? { rooms: [room] } : { code: room.code, tracked: true });
    saveHostRoomPassword(key + "." + (game === "holdem" ? room.roomId : room.code), "4321");
  });
  login("alice");
  for (const [i, game] of games.entries()) {
    const api = session("home", game);
    const saved = store.get(api.storage);
    const code = String(123451 + i);
    assert.equal(game === "holdem" ? saved?.rooms[0].code : saved?.code, code);
    assert.equal(getHostRoomPassword(api.storage + "." + (game === "holdem" ? "holdem-table" : code)), "4321");
    assert.ok(!store.has(battleStorage("", game)));
    await api.send({ action: "sync", code });
    assert.equal(calls.at(-1).header["X-Battle-Key"], "original-key");
    assert.equal(calls.at(-1).header.Authorization, "Bearer alice-token");
  }
  clearSession();
  assert.equal(getRecentScoreRoom(), null);
  assert.ok(!store.get(guestKey));
  login("bob");
  assert.equal(getRecentScoreRoom(), null);
  await session("home").send({ action: "join", code: "123451", password: "1234" });
  assert.equal(calls.at(-1).header["X-Battle-Key"], undefined);
  clearSession();
  login("alice");
  assert.equal(getRecentScoreRoom().roomId, "123455");
});

test("只在恢复和加入时出示游客凭证，操作、新建、积分赛都使用账号", async t => {
  const { calls } = client(t);
  saveRecentBattleRoom({ code: "123456" });
  const old = session("home");
  login("alice");
  await assert.rejects(old.send({ action: "fold", code: "123456" }), /session changed/);
  const api = session("home");
  await api.send({ action: "join", code: "123456", password: "4321" });
  assert.equal(calls.pop().header["X-Battle-Key"], "original-key");
  for (const data of [{ action: "join", pointsMatch: true }, { action: "create" },
    { action: "sync", version: 10 }, { action: "ticket" }, { action: "call" }, { action: "prop" }]) {
    await api.send({ code: "123456", ...data });
    const req = calls.pop();
    assert.equal(req.header.Authorization, "Bearer alice-token");
    assert.equal(req.header["X-Battle-Key"], undefined);
    assert.doesNotMatch(JSON.stringify(req.data), /original-key/);
  }
});
