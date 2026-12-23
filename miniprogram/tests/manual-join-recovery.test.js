require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let requests, navigation, storage;
let policy;
const apiPath = require.resolve("../utils/score-api");
const { joinScoreRoom } = require(apiPath);
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true,
  exports: {
    joinScoreRoom: (input, options) => wx.request ? joinScoreRoom(input, options)
      : new Promise((resolve, reject) => requests.push({ input, resolve, reject })),
    getScoreRoom: async () => room,
    getScoreErrorMessage: error => error.message,
  },
};
const entries = require("../utils/feature-entries");
entries.watchFeatureEntries = (placement, update) => {
  update({ roomJoin: policy, roomResume: "visible" }, "live", "ready");
  return () => {};
};
require("../utils/discover-entries").watchHolidayCard = () => () => {};
global.wx = {
  getStorageSync: key => storage[key] || "",
  setStorageSync: (key, value) => { storage[key] = value; },
  removeStorageSync: key => { delete storage[key]; },
  navigateTo: options => { navigation.push(options); },
  hideKeyboard() {},
};

const room = { id: "guest-room", gameType: "zhajinhua", name: "周末局", status: "waiting" };
const joined = { room, guestToken: "private-token", actor: { participantId: "guest" } };
const pages = ["index", "score/mahjong", "score/general", "score/poker"].map(path => {
  let definition;
  global.Page = page => { definition = page; };
  global.Component = ({ data, methods }) => { definition = { data, ...methods }; };
  require("../pages/" + path + (path === "index" ? "/panel" : "/index"));
  return definition;
});

function event(field, value) {
  return { currentTarget: { dataset: { field } }, detail: { value } };
}

function form(definition, initialStorage = {}) {
  policy = "visible";
  requests = [];
  navigation = [];
  storage = { ...initialStorage };
  const page = {
    ...definition, data: { ...definition.data, mode: "join" },
    setData(patch) { Object.assign(this.data, patch); },
  };
  page.onShow();
  page.openManualJoin();
  page.handleJoinField(event("roomCode", "123456"));
  page.handleJoinField(event("joinPassword", "2468"));
  page.handleJoinField(event("nickname", "小林"));
  return page;
}

test("home and all score forms advance focus on six digits and reject incomplete passwords", () => {
  for (const definition of pages) {
    const page = form(definition);
    page.focusJoinField(event("roomCode"));
    page.handleJoinField(event("roomCode", "01234"));
    assert.equal(page.data.focusedJoinField, "roomCode");
    page.handleJoinField(event("roomCode", "012345"));
    page.blurJoinField(event("roomCode"));
    assert.equal(page.data.focusedJoinField, "joinPassword");
    page.handleJoinField(event("joinPassword", "12"));
    page.nextJoinField(event("joinPassword"));
    assert.equal(page.data.joinErrorField, "joinPassword");
    page.handleJoinField(event("joinPassword", "1234"));
    page.nextJoinField(event("joinPassword"));
    assert.equal(page.data.focusedJoinField, "nickname");
    assert.equal(page.data.errorMessage, "");
    assert.equal(requests.length, 0);
  }
});

test("background joins finish once, clear the password and wait for an explicit return to the correct table", async () => {
  for (const definition of pages) {
    const page = form(definition);
    const joining = page.joinByCode();
    page.onHide();
    requests[0].resolve(joined);
    await joining;
    await page.onShow();
    assert.equal(requests.length, 1);
    assert.equal(page.data.joining, false);
    assert.equal(page.data.manualJoinOpen, false);
    assert.equal(page.data.joinPassword, "");
    assert.equal(page.data.joinedRoomName, room.name);
    assert.equal(storage.funboxRecentScoreRoomV1.roomId, room.id);
    assert.equal(navigation.length, 0);
    page.returnToJoinedRoom();
    page.returnToJoinedRoom();
    assert.equal(navigation.length, 1);
    assert.equal(navigation[0].url, "/pages/score/poker-room/index?roomId=guest-room");
    navigation[0].fail();
    navigation[0].complete();
    assert.equal(page.data.joinedRoomName, room.name);
    page.returnToJoinedRoom();
    navigation[1].success();
    navigation[1].complete();
    assert.equal(page.data.joinedRoomName, "");
    assert.equal(requests.length, 1);
  }
});

test("a hidden join failure keeps credentials and restores only the field rejected by the server", async () => {
  for (const definition of pages) {
    for (const [scoreCode, field] of [
      ["score_room_password_invalid", "joinPassword"], ["score_nickname_conflict", "nickname"],
      ["score_not_found", "roomCode"], ["network_down", ""],
    ]) {
      const page = form(definition);
      const joining = page.joinByCode();
      page.onHide();
      requests[0].reject({ scoreCode, message: "请检查后重试" });
      await joining;
      assert.equal(page.data.focusedJoinField, "");
      await page.onShow();
      assert.equal(page.data.joining, false);
      assert.equal(page.data.manualJoinOpen, true);
      assert.equal(page.data.roomCode, "123456");
      assert.equal(page.data.joinPassword, "2468");
      assert.equal(page.data.nickname, "小林");
      assert.equal(page.data.errorMessage, "请检查后重试");
      assert.equal(page.data.focusedJoinField, field);
      assert.equal(requests.length, 1);
      assert.equal(navigation.length, 0);
    }
  }
});

test("a newer guest session cannot be overwritten by a late join or stale return action", async () => {
  for (const definition of pages) {
    const page = form(definition);
    const joining = page.joinByCode();
    page.onHide();
    const session = { roomId: "new", sessionId: "new-session", guestToken: "new-token" };
    storage.funboxScoreSessionV1 = session;
    requests[0].resolve(joined);
    await joining;
    await page.onShow();
    assert.equal(page.data.joining, false);
    assert.equal(page.data.joinedRoomName, "");
    page.returnToJoinedRoom();
    assert.equal(navigation.length, 0);
    assert.deepEqual(storage.funboxScoreSessionV1, session);
  }
});

const alice = { accessToken: "alice-token", funboxUser: { id: "a", displayName: "阿青" } };
const bob = { accessToken: "bob-token", funboxUser: { id: "b", displayName: "小白" } };

test("returning users keep their manual join fields, but switching accounts or logging out clears them", async () => {
  for (const definition of pages) {
    const page = form(definition, alice);
    page.closeManualJoin();
    page.onHide();
    storage.accessToken = "refreshed-token";
    await page.onShow();
    page.openManualJoin();
    assert.equal(page.data.roomCode, "123456");
    assert.equal(page.data.joinPassword, "2468");
    assert.equal(page.data.nickname, "小林");
    page.closeManualJoin();
    page.onHide();
    storage = { ...bob };
    await page.onShow();
    page.openManualJoin();
    assert.equal(page.data.roomCode, "");
    assert.equal(page.data.joinPassword, "");
    assert.equal(page.data.nickname, bob.funboxUser.displayName);
    page.handleJoinField(event("roomCode", "987654"));
    page.handleJoinField(event("joinPassword", "2026"));
    page.onHide();
    storage = {};
    await page.onShow();
    assert.equal(page.data.manualJoinOpen, false);
    assert.equal(page.data.roomCode, "");
    assert.equal(page.data.joinPassword, "");
    assert.equal(page.data.nickname, "");
  }
});

test("an old account's join cannot restore a seat or errors after logout, even when it resolves before onShow", async () => {
  for (const definition of pages) {
    for (const failure of [false, true]) {
      const page = form(definition, alice);
      const pending = page.joinByCode();
      page.onHide();
      storage = {};
      if (failure) {
        await page.onShow();
        page.openManualJoin();
        page.handleJoinField(event("roomCode", "333333"));
        requests[0].reject({ scoreCode: "score_room_password_invalid", message: "密码不正确" });
      } else {
        requests[0].resolve(joined);
      }
      await pending;
      if (!failure) await page.onShow();
      assert.equal(page.data.joining, false);
      assert.equal(page.data.errorMessage, "");
      assert.equal(page.data.joinedRoomName, "");
      assert.equal(page.data.joinPassword, "");
      assert.equal(page.data.roomCode, failure ? "333333" : "");
      assert.equal(storage.funboxScoreSessionV1, undefined);
      assert.equal(navigation.length, 0);
    }
  }
});

test("an expired account can still finish its guest join across a hide and show", async t => {
  t.after(() => { delete wx.request; });
  for (const definition of pages) {
    const page = form(definition, alice);
    let guestRequest;
    const issued = [];
    const guestPending = new Promise(resolve => {
      wx.request = options => {
        // Theme refresh on page show must not replace the pending guest join.
        if (options.url.endsWith("/miniprogram/theme")) {
          options.success({ statusCode: 200, data: { defaultTheme: "default" } });
          return;
        }
        issued.push(options.header.Authorization);
        if (options.header.Authorization) options.success({ statusCode: 401, data: { error: "unauthorized" } });
        else { guestRequest = options; resolve(); }
      };
    });
    const pending = page.joinByCode();
    page.onHide();
    await guestPending;
    assert.deepEqual(issued, ["Bearer alice-token", undefined]);
    assert.equal(storage.accessToken, undefined);
    await page.onShow();
    assert.equal(page.data.joining, true);
    guestRequest.success({ statusCode: 200, data: joined });
    await pending;
    assert.equal(page.data.joinedRoomName, room.name);
    assert.equal(page.data.joinPassword, "");
    assert.equal(storage.funboxScoreSessionV1.roomId, room.id);
    assert.equal(navigation.length, 0);
  }
});

test("关闭加入入口后，首页和三个记分页禁止重新打开弹窗、提交或从旧回桌提示跳转", async () => {
  for (const definition of pages) {
    const page = form(definition);
    const joining = page.joinByCode();
    page.onHide();
    requests[0].resolve(joined);
    await joining;
    policy = "hidden";
    await page.onShow();
    assert.equal(page.data.joinedRoomName, "");
    page.openManualJoin();
    assert.equal(page.data.manualJoinOpen, false);
    await page.joinByCode();
    page.returnToJoinedRoom();
    assert.equal(requests.length, 1);
    assert.equal(navigation.length, 0);
  }
});

test("三个记分入口的手动加入弹窗均随动态模板一起隐藏", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  for (const game of ["mahjong", "poker", "general"]) {
    const markup = fs.readFileSync(path.join(__dirname, "../pages/score", game, "index.wxml"), "utf8");
    assert.match(markup, /<block wx:if="{{tplReady && tpl}}">\s*<include src="\/templates\/manual-join.wxml" \/>\s*<\/block>/);
  }
});
