require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let accessToken = "account-token";
let historyCalls = [];
let historyResponse = { rooms: [], total: 0, limit: 5, offset: 0 };
const redirects = [];

const authPath = require.resolve("../utils/auth");
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: {
    clearSession() {
      accessToken = "";
    },
    getAccessToken: () => accessToken,
  },
};

const scoreAPIPath = require.resolve("../utils/score-api");
require.cache[scoreAPIPath] = {
  id: scoreAPIPath,
  filename: scoreAPIPath,
  loaded: true,
  exports: {
    getScoreErrorMessage: (error) => error.message,
    listScoreHistory: async (options) => {
      historyCalls.push(options);
      return historyResponse;
    },
  },
};

global.wx = {
  redirectTo(options) {
    redirects.push(options);
  },
  stopPullDownRefresh() {},
};

let pageDefinition;
global.Page = (definition) => {
  pageDefinition = definition;
};
require("../pages/game-history/index");

function createPage(data) {
  return {
    ...pageDefinition,
    data: { ...pageDefinition.data, ...data },
    setData(patch, callback) {
      this.data = { ...this.data, ...patch };
      if (callback) callback();
    },
  };
}

function room(index) {
  return {
    id: `room-${index}`,
    name: `牌局 ${index}`,
    gameType: "mahjong",
    settledAt: `2026-10-${String(20 + index).padStart(2, "0")}T08:30:00Z`,
    selfParticipantId: "participant-self",
    participants: [
      { id: "participant-self", displayName: "小李", totalPoints: index, amountCents: index * 100 },
    ],
  };
}

test("a transferred seat shows the former player's departure score without a settlement amount", async () => {
  accessToken = "account-token";
  const settled = room(1);
  settled.participants[0] = {
    ...settled.participants[0], status: "left", totalPoints: 0, amountCents: 0, leftAtPoints: -30,
  };
  historyResponse = { rooms: [settled], total: 1, limit: 5, offset: 0 };
  const page = createPage();
  await page.loadPage(1);
  assert.equal(page.data.rooms[0].scoreText, "-30 分");
  assert.equal(page.data.rooms[0].amountText, "离桌分数");
});

test("game history loads five records and exposes the next page", async () => {
  accessToken = "account-token";
  historyCalls = [];
  historyResponse = { rooms: [1, 2, 3, 4, 5].map(room), total: 12, limit: 5, offset: 0 };
  const page = createPage();
  await page.loadPage(1);

  assert.deepEqual(historyCalls[0], { limit: 5, offset: 0, from: "" });
  assert.equal(page.data.rooms.length, 5);
  assert.equal(page.data.total, 12);
  assert.equal(page.data.totalPages, 3);
  assert.equal(page.data.hasPrev, false);
  assert.equal(page.data.hasNext, true);

  historyResponse = { rooms: [6, 7, 8, 9, 10].map(room), total: 12, limit: 5, offset: 5 };
  await page.nextPage();
  assert.deepEqual(historyCalls[1], { limit: 5, offset: 5, from: "" });
  assert.equal(page.data.page, 2);
  assert.equal(page.data.hasPrev, true);
});

test("changing the time range resets to page one and sends an RFC3339 lower bound", async () => {
  accessToken = "account-token";
  historyCalls = [];
  historyResponse = { rooms: [], total: 0, limit: 5, offset: 0 };
  const page = createPage({ activeRange: "all", page: 2 });
  await page.changeRange({ currentTarget: { dataset: { range: "7d" } } });

  assert.equal(historyCalls.length, 1);
  assert.equal(historyCalls[0].limit, 5);
  assert.equal(historyCalls[0].offset, 0);
  assert.match(historyCalls[0].from, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(page.data.activeRange, "7d");
  assert.equal(page.data.page, 1);
});

test("game history redirects an expired session to login", () => {
  accessToken = "";
  redirects.length = 0;
  const page = createPage();
  page.onShow();
  assert.equal(redirects.length, 1);
  assert.match(redirects[0].url, /mode=login/);
  assert.match(redirects[0].url, /returnTo=/);
});

test("real settlement rows drive the chart, excluding a transferred seat with no final bill", async () => {
  accessToken = "account-token";
  const a = room(5), b = room(2), c = room(1);
  b.participants[0] = { ...b.participants[0], status: "left", leftAtPoints: 32, amountCents: 0 };
  c.participants[0].amountCents = -135;
  historyResponse = { rooms: [a,b,c], total: 3 };
  const page = createPage();
  let plotted;
  page.drawSparkline = data => { plotted = data; };
  await page.loadPage(1);
  assert.equal(page.data.summary.netText, "+3.65 金币");
  assert.equal(page.data.summary.excluded, 1);
  assert.equal(page.data.summary.winRateText, "50%");
  assert.equal(page.data.selectedRoom.id, a.id);
  assert.deepEqual(plotted.roomIds, [c.id, a.id]);
  assert.deepEqual(plotted.values, [-135, 500]);
});

test("moving on the canvas selects the chronological room and only an explicit tap opens its account detail", async t => {
  accessToken = "chart-token";
  const older = { ...room(2), gameType: "zhajinhua" };
  const newer = room(4);
  const routes = [];
  wx.navigateTo = ({url}) => routes.push(url);
  const paint = () => {};
  const ctx = new Proxy({}, { get: () => paint });
  const queries = [];
  wx.createSelectorQuery = () => ({
    select() { return this; }, fields() { return this; }, exec(cb) { queries.push(cb); },
  });
  t.after(() => { delete wx.createSelectorQuery; delete wx.navigateTo; });
  historyResponse = { rooms: [newer,older], total: 2 };
  const page = createPage({reduceMotion:true});
  await page.loadPage(1);
  const canvas = [{left: 40, width: 326, height: 72, node: {getContext: () => ctx}}];
  assert.equal(page.data.loading,false);
  queries.shift()(canvas);
  page.selectChartPoint({type:"touchstart", touches:[{clientX:43}]});
  assert.equal(page.data.selectedRoom.id, older.id);
  page.selectChartPoint({type:"touchmove", touches:[{x:319}]});
  assert.equal(page.data.selectedRoom.id, newer.id);
  page.selectChartPoint({type:"touchend", changedTouches:[{x:8}]});
  assert.equal(routes.length, 0);
  const event = {currentTarget:{dataset:{id:page.data.selectedRoom.id}}};
  page.openRoom(event);
  page.openRoom(event);
  assert.deepEqual(routes, ["/pages/score/poker-room/index?roomId=room-2&identity=account"]);
  page.onHide();
  assert.equal(page._chart,null);
  await page.loadPage(1);
  page.onHide();
  queries.shift()(canvas);
  assert.equal(page._chart,null);
});
