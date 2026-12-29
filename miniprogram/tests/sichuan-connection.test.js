const test = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/native-controller.cjs");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");
const { initialRules } = require("../packages/three-card/sichuan/view");

// Exercise real session changes and room callbacks without a media download or socket.
require("../utils/theme").bindPageTheme = () => () => {};
require("../packages/three-card/table/art").watchTableArt = () => () => {};
function setup(t) {
  const storage = {}, notices = [], calls = [];
  global.wx = {
    getStorageSync: (key) => storage[key] || "",
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: (key) => { delete storage[key]; },
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 760 }),
    showToast: ({ title }) => notices.push(title),
    showModal: ({ title }) => notices.push(title),
    reLaunch: () => calls.push("home"),
  };
  let page;
  global.Page = (controller) => { page = controller; };
  const key = require.resolve("../packages/three-card/sichuan/index");
  delete require.cache[key];
  require(key);
  delete global.Page;
  page.setData = (patch, done) => {
    for (const [key, value] of Object.entries(patch)) {
      const path = key.split(".");
      const name = path.pop();
      path.reduce((data, field) => data[field], page.data)[name] = value;
    }
    done?.();
  };
  page._tplRuntime = { live: () => true };
  page.subscribe = () => calls.push("subscribe");
  page.loadMatchBalance = () => calls.push("balance");
  page.loadInviteCode = () => calls.push("qr");
  page.onLoad({});
  page.onShow();
  t.after(() => {
    page.onUnload();
    delete global.wx;
  });
  function login(id) {
    page.onHide();
    storage[ACCESS_TOKEN_STORAGE_KEY] = "token-" + id;
    storage.funboxUser = { id, displayName: "玩家" + id };
    page.onShow();
  }
  return { page, calls, notices, login };
}

function room(count = 4) {
  return {
    members: Array.from({ length: count }, (_, i) => ({ name: "成员" + i, id: i + 1, ready: true })),
    me: 0, limit: 4, version: count, code: "123456", title: "周末局", rules: initialRules,
    records: [], now: Date.now(), invite: "invite-token",
  };
}

test("积分邀请登录后保留确认窗口，凭证只在确认时提交，切换账号后清空", async (t) => {
  const { page, calls, login } = setup(t);
  page.link = { invite: "private-invite" };
  page.api.send = async () => ({ matchPreview: true, title: "周末局", limit: 4 });
  await page.beginInvite();
  page.send = (action, fields) => calls.push({ action, fields });
  login(1);
  assert.equal(page.data.matchIntent?.title, "周末局");
  assert.equal(JSON.stringify(page.data).includes("private-invite"), false);
  assert.deepEqual(calls, []);
  page.confirmMatch();
  assert.deepEqual(calls, [{ action: "join", fields: { invite: "private-invite", name: "玩家1", pointsMatch: true } }]);
  page.setData({ inviteName: "旧昵称", "draft.code": "333444", "draft.joinPassword": "8437", matchBalance: 150 });
  login(2);
  assert.equal(page.data.matchIntent, null);
  assert.equal(page.matchFields, null);
  assert.equal(page.data.inviteName, "");
  assert.equal(page.data.draft.code, "");
  assert.equal(page.data.draft.joinPassword, "");
  assert.equal(page.data.draft.name, "玩家2");
  assert.equal(page.data.matchBalance, null);
});

test("房主放大邀请码后满员自动收起，出现空位时重新加载", (t) => {
  const { page, calls } = setup(t);
  page.receive(room(1));
  page.drawLocalCode = () => calls.push("draw");
  page.setData({ qrLocal: true });
  page.qr();
  page.receive(room(2));
  page.receive(room(3));
  assert.deepEqual(calls, ["qr", "subscribe", "draw"]);
  assert.equal(page.data.sheet, "qr");
  page.receive(room(4));
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.canInvite, false);
  page.receive({ ...room(3), version: 5 });
  assert.deepEqual(calls, ["qr", "subscribe", "draw", "qr"]);
});

test("房间已满时积分确认返回重试，仍能重新打开原邀请", async (t) => {
  const { page, login } = setup(t);
  login(1);
  page.previewMatch({ title: "川麻局", limit: 4 }, { invite: "original" });
  page.api.send = async () => { throw { code: "score_room_full" }; };
  await page.confirmMatch();
  assert.equal(page.data.inviteStep, "retry");
  assert.equal(page.data.matchIntent, null);
  const sent = [];
  page.api.send = async (command) => {
    sent.push(command);
    return { matchPreview: true, title: "川麻局", limit: 4 };
  };
  await page.retryJoin();
  assert.equal(sent[0]?.invite, "original");
  assert.equal(page.data.matchIntent?.title, "川麻局");
});

test("实时连接正常时单次请求失败不会永久显示同步中", async (t) => {
  const { page } = setup(t);
  page.room = room();
  page.socketOnline = page.data.online = true;
  page.api.send = async () => { throw new Error("offline"); };
  await page.sync();
  assert.equal(page.data.online, false);
  page.api.send = async () => ({ version: 4, now: Date.now() });
  await page.sync();
  assert.equal(page.data.online, true);
  page.socketOnline = page.data.online = false;
  await page.sync();
  assert.equal(page.data.online, false);
});

test("房间修改重试前恢复订阅，切换账号不重放旧命令", (t) => {
  const { page, calls, login } = setup(t);
  page.room = room();
  page.pending = { action: "configure", requestId: "retry" };
  page.send = (action, fields) => calls.push([action, fields.requestId]);
  page.onHide();
  page.onShow();
  assert.deepEqual(calls, ["subscribe", ["configure", "retry"]]);
  login(1);
  assert.equal(page.pending, null);
  assert.equal(calls.length, 2);
});

test("被移出、续局超时和解散显示具体原因，主动离开才直接回首页", async (t) => {
  const { page, notices, calls } = setup(t);
  for (const [kicked, ask, text] of [[true, false, /移出/], [false, true, /续局超时/], [false, false, /关闭|解散/]]) {
    page.room = room();
    page.data.vote = ask ? { ask: true } : null;
    page.receive({ left: true, kicked, version: 5 });
    assert.match(notices.at(-1), text);
  }
  assert.deepEqual(calls, []);
  page.room = room();
  page.api.send = async () => ({ left: true });
  await page.send("leave");
  assert.deepEqual(calls, ["home"]);
});

test("轮到自己时收起遮挡，聊天计时条及续局邀请同步", (t) => {
  const { page } = setup(t);
  const r = room();
  r.me = 1;
  r.chatEnabled = true;
  r.hand = { number: 1, turn: 0, players: r.members };
  r.table = {
    hand: [1, 2, 3, 4], phase: "discard", net: [0, 0, 0, 0], number: 1, turn: 0,
    players: r.members.map(() => ({ count: 4, lack: 0 })), actionId: 1, actions: [], deadline: r.now + 30000,
  };
  page.receive(r);
  page.setData({ sheet: "settings", voicePanel: true });
  const mine = { ...r.table, turn: 1, actions: ["discard"], actionId: 2, deadline: r.now + 15000 };
  page.receive({ ...r, table: mine });
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.voicePanel, false);
  assert.equal(page.data.progress, 50);
  page.room.table.deadline = Date.now() + page.offset + 10000;
  page.lastSync = Date.now();
  page.tick();
  assert.equal(page.data.progress, 33);
  page.setData({ chatOpen: true, chatDraft: "等一下" });
  const rematch = { id: 5, yes: [0], deadline: r.now + 30000 };
  page.receive({ ...r, version: 5, rematch, table: { ...mine, done: true, actions: [], turn: -1 } });
  assert.equal(page.data.vote.ask, true);
  assert.equal(page.data.chatOpen, false);
  assert.equal(page.data.chatDraft, "等一下");
});

test("四川麻将道具栏按本人可用操作提示，托管不提醒，续局和切后台收起", (t) => {
  const { page } = setup(t);
  const stage = {
    ticks: 0,
    sync(owner, game, board, status) {
      assert.equal(owner, page);
      assert.equal(board, false);
      this.status = status;
    },
    tickTurn() { this.ticks++; },
    pause() { this.paused = true; },
  };
  page.selectComponent = id => id === "#propStage" ? stage : null;
  const r = room();
  const table = {
    number: 1, turn: -1, phase: "swap", actions: ["exchange"], deadline: r.now + 30000,
    players: r.members.map(() => ({ count: 4, lack: -1 })), hand: [1, 2, 3, 4],
    actionId: 1000, net: [0, 0, 0, 0],
  };
  page.receive({ ...r, chatEnabled: true, table, hand: { number: 1, turn: 0, players: r.members } });
  assert.equal(stage.status.blocked, false);
  assert.equal(stage.status.mine, true);
  assert.equal(stage.status.deadline, table.deadline);
  assert.equal(stage.status.danger, "超时自动换牌");
  page.data.propTurn = true;
  page.lastSync = Date.now();
  page.tick();
  assert.equal(stage.ticks, 1);
  for (const [action, verb] of [["lack", "定缺"], ["discard", "出牌"], ["pung", "过牌"], ["win", "胡牌"]]) {
    table.actions = [action];
    page.updateProps();
    assert.equal(stage.status.mine, true);
    assert.equal(stage.status.danger, "超时自动" + verb);
  }
  page.room.auto = true;
  page.updateProps();
  assert.equal(stage.status.mine, false);
  assert.equal(stage.status.blocked, false);
  page.room.rematch = { id: 5, yes: [0], deadline: r.now + 30000 };
  page.updateProps();
  assert.equal(stage.status.blocked, true);
  page.onHide();
  assert.equal(stage.paused, true);
});
