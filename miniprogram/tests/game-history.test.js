require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let accessToken = "account-token";
let historyCalls = [];
let historyResponse = { rooms: [], total: 0, limit: 5, offset: 0 };
let gameResponse;
const gameCalls = [];
const storage = new Map();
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
    getStoredUser: () => ({ id: accessToken + "-id" }),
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
    listGameHistory: async (options) => {
      gameCalls.push(options);
      return typeof gameResponse === "function" ? gameResponse(options) : gameResponse;
    },
  },
};

global.wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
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
      for (const [key, value] of Object.entries(patch)) {
        if (key === "replay.step") this.data.replay.step = value;
        else this.data[key] = value;
      }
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

const event = dataset => ({ currentTarget: { dataset } });
const chess = {
  id: 71, finishedAt: Date.now(), gameType: "gomoku", opponent: "棋友", durationMs: 81000,
  outcome: "win", reason: "五连", details: { black: false, moves: [0, 15, 1, 16, 2, 17, 3, 18, 5, 19] },
};

test("五子棋按所选时段统计全部胜负和，单局能逐手复盘，翻页清空棋盘并保留筛选", async () => {
  accessToken = "user";
  gameCalls.length = 0;
  const page = createPage({ page: 2, activeRange: "30d", reduceMotion: true });
  gameResponse = {
    total: 8, wins: 4, losses: 3, draws: 1, matches: [
      chess, { ...chess, id: 70, outcome: "loss", reason: "超时", details: { black: true, moves: [] } },
      { ...chess, id: 69, outcome: "draw", reason: "双方同意和棋" },
    ],
  };
  await page.changeGame(event({ game: "games" }));
  assert.equal(gameCalls[0].offset, 0);
  assert.match(gameCalls[0].from, /^\d{4}-/);
  assert.equal(page.data.page, 1);
  assert.equal(page.data.totalPages, 2);
  assert.deepEqual(page.data.stats, { wins: 4, losses: 3, draws: 1, rate: "50%" });
  assert.deepEqual(page.data.matches.map(m => [m.label, m.reason]), [["胜","我方五连"], ["负","我方超时"], ["和","双方同意和棋"]]);
  assert.equal(page.data.matches[0].duration, "01:21");
  page.toggleReplay(event({ id: 70 }));
  assert.equal(page.data.replay, null);
  page.toggleReplay(event({ id: 71 }));
  assert.equal(page.data.replay.step, 10);
  assert.equal(page.data.replay.stones[1].black, false);
  assert.equal(page.data.replay.stones[1].point, 15);
  page.seekReplay(event({ delta: "-1" }));
  assert.equal(page.data.replay.step, 9);
  page.seekReplay({ ...event({}), detail: { value: 0 } });
  page.seekReplay(event({ delta: "-1" }));
  assert.equal(page.data.replay.step, 0);
  await page.nextPage();
  assert.equal(page.data.page, 2);
  assert.equal(gameCalls[1].offset, 5);
  assert.equal(page.data.replay, null);
  await page.changeRange(event({ range: "all" }));
  assert.deepEqual(gameCalls[2], { limit: 5, offset: 0, from: "" });
  historyResponse = { rooms: [room(2)], total: 1 };
  await page.changeGame(event({ game: "cards" }));
  assert.equal(page.data.rooms.length, 1);
  assert.equal(page.data.matches.length, 0);
  assert.equal(page.data.stats, null);
});

test("未接入棋谱的游戏与五子棋共用游戏列表和统计，只有支持复盘的记录展示棋谱", async () => {
  accessToken = "other-games";
  const page = createPage();
  gameResponse = {
    total: 2, wins: 1, losses: 1, draws: 0, matches: [
      { id: 72, gameType: "跳棋", finishedAt: chess.finishedAt + 1000, outcome: "loss",
        durationMs: 60000, opponent: "小南", reason: "对手先到达", details: { moves: [1, 2] } },
      chess,
    ],
  };
  await page.changeGame(event({ game: "games" }));
  assert.deepEqual(page.data.games.map(g => g.label), ["牌局", "游戏"]);
  assert.deepEqual(page.data.matches.map(m => m.gameName), ["跳棋", "五子棋"]);
  assert.deepEqual(page.data.stats, { wins: 1, losses: 1, draws: 0, rate: "50%" });
  assert.deepEqual(page.data.matches[0].moves, []);
  page.toggleReplay(event({ id: 72 }));
  assert.equal(page.data.replay, null);
  page.toggleReplay(event({ id: 71 }));
  assert.equal(page.data.replay.id, 71);
});

test("五子棋响应不能覆盖新分类或其他账号，失败可重试", async () => {
  accessToken = "first";
  const page = createPage();
  let finish;
  gameResponse = new Promise(resolve => { finish = resolve; });
  const pending = page.changeGame(event({ game: "games" }));
  historyResponse = { rooms: [], total: 0 };
  await page.changeGame(event({ game: "cards" }));
  finish({ matches: [chess], total: 1, wins: 1, losses: 0, draws: 0 });
  await pending;
  assert.equal(page.data.total, 0);
  gameResponse = Promise.reject(new Error("offline"));
  await page.changeGame(event({ game: "games" }));
  assert.match(page.data.errorMessage, /游戏战绩/);
  gameResponse = { matches: [chess], total: 1, wins: 1, losses: 0, draws: 0 };
  const retry = page.retryLoad();
  accessToken = "second";
  await retry;
  assert.equal(page.data.matches.length, 0);
  await page.retryLoad();
  assert.equal(page.data.total, 1);
  assert.equal(page.data.errorMessage, "");
  gameResponse = Promise.reject({ statusCode: 401 });
  await page.loadPage(1);
  assert.equal(accessToken, "");
  assert.match(redirects.at(-1).url, /mode=login/);
});

test("人机练习按账号保存最近 100 局，过滤日期后才计算胜率和分页", async () => {
  const { savePractice, LIMIT } = require("../utils/gomoku-practice");
  accessToken = "practice";
  const page = createPage();
  const game = {
    phase: "result", mode: "ai", level: "hard", me: 0, black: 1, winner: 1, reason: "认输",
    members: [{name: "我"}, {name: "小橘"}], elapsed: [1000, 2020], moves: [112],
  };
  const now = Date.now() - 60000;
  for (let i = LIMIT; i >= 0; i--) savePractice("practice-id", game, now - i * 86400000);
  gameResponse = { matches: [], total: 0, wins: 0, losses: 0, draws: 0 };
  await page.changeGame(event({ game: "games" }));
  assert.equal(page.data.total, 100);
  assert.equal(page.data.matches.length, 5);
  assert.equal(page.data.matches[0].id, "local-" + now);
  assert.equal(page.data.matches[0].gameName, "五子棋");
  assert.equal(page.data.matches[0].level, undefined);
  assert.equal(page.data.matches[0].black, false);
  assert.equal(page.data.matches[0].reason, "我方认输");
  await page.changeRange(event({ range: "7d" }));
  assert.equal(page.data.stats.losses, 7);
  await page.nextPage();
  assert.equal(page.data.matches.length, 2);
  accessToken = "another";
  await page.loadPage(2);
  assert.equal(page.data.page, 1);
  assert.equal(page.data.total, 0);
  assert.deepEqual(page.data.matches, []);
});

test("只分牌局与游戏，本机和在线对局穿插时跨页不重不漏，胜率合并计算", async () => {
  const { savePractice } = require("../utils/gomoku-practice");
  accessToken = "mixed";
  const page = createPage();
  assert.deepEqual(page.data.games.map(g => g.label), ["牌局", "游戏"]);
  const now = Date.now() - 1000;
  const remote = Array.from({length: 13}, (_, i) => ({
    ...chess, id: i + 1, finishedAt: now - 2 * i,
  }));
  gameResponse = ({ limit, offset }) => ({
    total: remote.length, wins: 13, losses: 0, draws: 0, matches: remote.slice(offset, offset + limit),
  });
  const local = [1, 7, 9, 23];
  for (const delta of local) {
    savePractice("mixed-id", {
      phase: "result", mode: "ai", me: 0, black: 0, winner: 1, reason: "认输",
      members: [{name: "我"}, {name: "小橘"}], elapsed: [2000, 0], moves: [112, 97],
    }, now - delta);
  }
  await page.changeGame(event({ game: "games" }));
  const ids = [];
  for (;;) {
    assert.equal(page.data.total, 17);
    assert.deepEqual(page.data.stats, { wins: 13, losses: 4, draws: 0, rate: "76%" });
    ids.push(...page.data.matches.map(m => m.id));
    if (!page.data.hasNext) break;
    await page.nextPage();
  }
  const expected = [...remote, ...local.map(d => ({ finishedAt: now - d, id: "local-" + (now - d) }))]
    .sort((a,b) => b.finishedAt - a.finishedAt).map(m => m.id);
  assert.deepEqual(ids, expected);
  await page.previousPage();
  assert.deepEqual(page.data.matches.map(m => m.id), expected.slice(10,15));
  gameResponse = async () => { throw { isNetworkError: true }; };
  await page.loadPage(1);
  assert.equal(page.data.partial, true);
  assert.equal(page.data.total, 4);
  gameResponse = async () => { throw { statusCode: 401 }; };
  await page.retryLoad();
  assert.equal(page.data.matches.length, 0);
  assert.equal(accessToken, "");
});

test("从象棋大厅直接打开游戏战绩，好友、人机和五子棋一起统计，按执子方向复盘", async () => {
  const { savePractice } = require("../utils/gomoku-practice");
  accessToken = "xiangqi-history";
  const page = createPage({ reduceMotion:true });
  page.onLoad({game:"games"});
  const now = Date.now();
  savePractice("xiangqi-history-id", {
    gameType:"xiangqi", phase:"result", mode:"ai", level:"hard", me:0, black:1, winner:0, reason:"将死",
    members:[{name:"我"},{name:"小橘"}], elapsed:[1000,2000], moves:[7069],
  },now);
  gameResponse = {
    total:2, wins:1, losses:1, draws:0,
    matches:[
      { ...chess, id:75, finishedAt:now-1, gameType:"xiangqi", outcome:"loss", reason:"将死", details:{black:true,moves:[7069,1982]} },
      { ...chess, finishedAt:now-2 },
    ],
  };
  await page.loadPage(1);
  assert.equal(page.data.activeGame,"games");
  assert.deepEqual(page.data.stats,{wins:2,losses:1,draws:0,rate:"67%"});
  assert.deepEqual(page.data.matches.map(m=>m.gameName),["中国象棋","中国象棋","五子棋"]);
  assert.deepEqual(page.data.matches.map(m=>m.mode),["人机 · 高手","好友",undefined]);
  page.toggleReplay(event({id:75}));
  assert.equal(page.data.replay.cells[7].glyph,"砲");
  page.seekReplay(event({delta:"-1"}));
  assert.equal(page.data.replay.notation,"炮二平三");
  assert.equal(page.data.replay.cells[7].glyph,"馬");
  page.seekReplay({...event({}),detail:{value:0}});
  assert.equal(page.data.replay.cells[19].glyph,"炮");
  page.toggleReplay(event({id:page.data.matches[0].id}));
  assert.equal(page.data.replay.cells[69].glyph,"炮");
});

test("军棋好友战绩按蓝方视角回放，回退时恢复暗子，未交战的棋子始终不公开", async () => {
  accessToken = "junqi-history";
  const page = createPage({ activeGame: "games" });
  const start = Array(60).fill("");
  start[25] = "b军长";
  start[30] = start[31] = "r";
  gameResponse = {
    total: 1, wins: 0, losses: 1, draws: 0,
    matches: [{ ...chess, gameType: "junqi", outcome: "loss", reason: "认输",
      details: { variant: "dark", black: true, moves: [3025],
        junqi: { start, reveals: [{ attacker: "r司令", defender: "b军长" }] } } }],
  };
  await page.loadPage(1);
  const [match] = page.data.matches;
  assert.deepEqual([match.gameName, match.mode, match.variantLabel, match.reason], ["军棋", "好友", "暗棋", "我方认输"]);
  page.toggleReplay(event({ id: match.id }));
  const area = page.data.junqiArea;
  assert.equal(area.points.length, 60);
  assert.equal(page.data.replay.lastFrom, 29);
  assert.equal(page.data.replay.lastTo, 34);
  assert.deepEqual(page.data.replay.cells[34], { side: "red", glyph: "司令", hidden: false });
  assert.deepEqual(page.data.replay.cells[28], { side: "red", glyph: "", hidden: true });
  page.seekReplay(event({ delta: "-1" }));
  assert.equal(page.data.junqiArea, area);
  assert.equal(page.data.replay.notation, "开局");
  assert.deepEqual(page.data.replay.cells[29], { side: "red", glyph: "", hidden: true });
  assert.deepEqual(page.data.replay.cells[34], { side: "blue", glyph: "军长", hidden: false });
  assert.ok(!JSON.stringify(page.data.replay).includes("司令"));
  page.seekReplay(event({ delta: "1" }));
  assert.equal(page.data.replay.notation, "红方 · 司令吃掉军长");
  page.toggleReplay(event({ id: match.id }));
  assert.equal(page.data.junqiArea, null);
});

test("军棋人机翻棋战绩只按手数展示当时已翻开的棋子，缺少初盘的记录仅展示摘要", async () => {
  const { savePractice } = require("../utils/gomoku-practice");
  const { create, play } = require("../utils/junqi-rules");
  accessToken = "junqi-flip";
  const page = createPage({ activeGame: "games" });
  const start = create("flip");
  const first = play(start, { from: -1, to: 0 });
  savePractice("junqi-flip-id", {
    gameType: "junqi", variant: "flip", mode: "ai", level: "medium", phase: "result", me: 0, black: 1,
    winner: 1, reason: "认输", members: [{ name: "我" }, { name: "小橘" }], elapsed: [1000, 1500],
    moves: [6000, 6001], frames: [start, first, play(first, { from: -1, to: 1 })],
  }, chess.finishedAt + 1);
  gameResponse = {
    total: 1, wins: 1, losses: 0, draws: 0,
    matches: [{ ...chess, gameType: "junqi", reason: "超时", details: { variant: "open", black: false, moves: [3025] } }],
  };
  await page.loadPage(1);
  const [practice, incomplete] = page.data.matches;
  assert.deepEqual([practice.mode, practice.variantLabel, incomplete.variantLabel], ["人机 · 进阶", "翻棋", "明棋"]);
  assert.equal(incomplete.moves.length, 0);
  page.toggleReplay(event({ id: incomplete.id }));
  assert.equal(page.data.replay, null);
  page.toggleReplay(event({ id: practice.id }));
  assert.equal(page.data.replay.cells[1].glyph, start.board[1].name);
  page.seekReplay({ ...event({}), detail: { value: 1 } });
  assert.equal(page.data.replay.cells[0].glyph, start.board[0].name);
  assert.deepEqual(page.data.replay.cells[1], { side: "neutral", glyph: "", hidden: true });
  page.seekReplay({ ...event({}), detail: { value: 0 } });
  assert.equal(page.data.replay.cells.filter(p => p && p.hidden && p.side === "neutral").length, 50);
});

test("未登录时从象棋页查看最近牌局，模板拦截后仍保留游戏分类", () => {
  const page = createPage();
  page._tplOptions = { game: "games" };
  page.redirectToAuth();
  assert.equal(decodeURIComponent(redirects.at(-1).url.split("returnTo=")[1]), "/pages/game-history/index?game=games");
});

test("德州战绩按已开放的入口查看总账，全部关闭或维护时仅显示摘要", async t => {
  const { resolveTemplateEntry } = require("../utils/feature-entries");
  const page = createPage({ activeGame: "games" });
  accessToken = "holdem-history";
  const policy = { id: "holdem", enabled: true, maintenance: false, audience: "all" };
  const links = [];
  wx.request = req => req.success({ statusCode: 200, data: { viewerRole: "normal", features: [policy] } });
  wx.navigateTo = ({ url }) => links.push(url);
  t.after(() => { delete wx.request; delete wx.navigateTo; });
  gameResponse = { total: 1, wins: 1, losses: 0, draws: 0, matches: [
    { ...chess, gameType: "holdem", id: 82, details: { title: "旧桌", count: 4, totalNet: 15, roomId: "t-1" } },
  ] };
  for (const placement of ["home", "discover", "recent", "", "maintenance"]) {
    policy.maintenance = placement === "maintenance";
    policy.visiblePlacements = placement ? [policy.maintenance ? "home" : placement] : [];
    await resolveTemplateEntry("holdem", "home", false);
    await page.loadPage(1);
    assert.equal(page.data.matches[0].reason, "+15 分");
    assert.equal(page.data.matches[0].hands, 4);
    const allowed = !!placement && !policy.maintenance;
    assert.equal(!!page.data.holdemPlacement, allowed);
    links.length = 0;
    page.toggleReplay(event({ id: 82 }));
    assert.deepEqual(links, allowed ? ["/packages/three-card/holdem/index?from=" + placement + "&statement=t-1"] : []);
  }
});

test("炸金花闲置结算可展开全桌净分和积分流向，手动结算沿用原比例", async () => {
  accessToken = "three-card-history";
  const page = createPage({ activeGame: "games", reduceMotion: true });
  const details = {
    memberId: 2, completed: 3, cents: 100,
    rows: [
      { id: 1, name: "老林", count: 3, wins: 2, net: 3, bonus: 5, amount: 300 },
      { id: 2, name: "小李", count: 2, wins: 1, net: -1.5, bonus: -2.5, amount: -150 },
      { id: 3, name: "小刘", count: 3, wins: 0, net: -1.5, bonus: -2.5, amount: -150 },
    ],
    transfers: [
      { fromParticipantId: "2", toParticipantId: "1", amountCents: 150 },
      { fromParticipantId: "3", toParticipantId: "1", amountCents: 150 },
    ],
  };
  const match = { gameType: "three-card", id: 90, finishedAt: Date.now(), durationMs: 900000,
    outcome: "loss", opponent: "老友局", reason: "idle", details };
  gameResponse = { total: 2, wins: 0, losses: 2, draws: 0, matches: [
    match, { ...match, id: 91, reason: "manual", finishedAt: match.finishedAt - 1000,
      details: { ...details, cents: 50, excluded: 4,
        rows: details.rows.map(p => ({ ...p, amount: p.amount / 2 })),
        transfers: details.transfers.map(p => ({ ...p, amountCents: 75 })) } },
  ] };
  await page.loadPage(1);
  const [idle, manual] = page.data.matches;
  assert.equal(idle.gameName, "炸金花");
  assert.equal(idle.opponent, "老友局");
  assert.match(idle.ended, /自动结算/);
  assert.equal(idle.reason, "-1.5 分");
  assert.equal(idle.amountText, "-1.50 金币");
  assert.equal(idle.hands, 2);
  page.toggleReplay(event({ id: 90 }));
  assert.equal(page.data.replay.id, 90);
  assert.equal(idle.statement.rateText, "1.00 金币");
  assert.equal(idle.statement.rows[1].mine, true);
  assert.equal(idle.statement.rows[0].amountText, "+3.00 金币");
  assert.equal(idle.statement.rows[1].bonusText, "-2.5");
  assert.deepEqual(idle.statement.transfers[0], { fromName: "小李", toName: "老林", amountText: "1.50 金币" });
  page.toggleReplay(event({ id: 90 }));
  assert.equal(page.data.replay, null);
  assert.doesNotMatch(manual.ended, /自动/);
  assert.equal(manual.statement.rateText, "0.50 金币");
  assert.equal(manual.amountText, "-0.75 金币");
  assert.equal(manual.statement.excluded, 4);
});

test("比三公在历史中展开换算和积分流向，积分赛按名次展示，均无炸金花喜钱", async t => {
  accessToken = "sangong-history";
  const page = createPage({ activeGame: "games", reduceMotion: true });
  wx.navigateTo = () => assert.fail("结算单应在历史内展开");
  t.after(() => { delete wx.navigateTo; });
  const rows = [12, 8, -20].map((net, i) => ({
    id: i + 1, net, name: "玩家" + i, count: 2, wins: 1, amount: net * 10, bonus: 0,
  }));
  const details = { memberId: 1, completed: 2, rows, cents: 10, transfers: [
    { fromParticipantId: "3", toParticipantId: "1", amountCents: 120 },
    { fromParticipantId: "3", toParticipantId: "2", amountCents: 80 },
  ] };
  const match = { id: 141, gameType: "sangong", outcome: "win", opponent: "周末局", reason: "idle",
    details, durationMs: 90000, finishedAt: Date.now() };
  const points = { ...details, pointsMatch: true, rows: [...rows].reverse().map((row, i) => ({ ...row, rank: i + 1 })) };
  gameResponse = { total: 4, wins: 4, losses: 0, draws: 0, matches: [match,
    { ...match, id: 142, reason: "points", details: points },
    { ...match, id: 143, reason: "points", details: { ...points, exit: "leave" } },
    { ...match, id: 144, details: null },
  ] };
  await page.loadPage(1);
  const [normal, ranked, exited, noDetail] = page.data.matches;
  assert.ok(page.data.matches.every(item => item.gameName === "比三公"));
  assert.doesNotMatch(JSON.stringify(page.data.matches), /bonus|喜钱|炸金花/);
  assert.equal(normal.reason, "+12 分");
  assert.equal(normal.amountText, "+1.20 金币");
  assert.equal(normal.statement.rateText, "0.10 金币");
  assert.equal(normal.statement.rows[0].champion, true);
  assert.deepEqual(normal.statement.transfers[1], { fromName: "玩家2", toName: "玩家1", amountText: "0.80 金币" });
  assert.equal(ranked.amountText, "第 3 名");
  assert.equal(ranked.statement.rows[0].champion, true);
  assert.equal(exited.statement.exited, true);
  assert.ok(!exited.statement.rows.some(p => p.champion));
  assert.doesNotMatch(JSON.stringify([ranked, exited]), /金币|amountCents|rateText/);
  page.toggleReplay(event({ id: normal.id }));
  assert.equal(page.data.replay.id, normal.id);
  page.toggleReplay(event({ id: ranked.id }));
  assert.equal(page.data.replay.id, ranked.id);
  page.toggleReplay(event({ id: ranked.id }));
  page.toggleReplay(event({ id: noDetail.id }));
  assert.equal(page.data.replay, null);
});

test("四川麻将普通场按净分并列，积分赛沿用服务端名次，战绩不展示金币或喜钱", async () => {
  accessToken = "sichuan-history";
  const page = createPage({ activeGame: "games", reduceMotion: true });
  const rows = [6, 6, -4, -8].map((net, id) => ({ id, net, name: "玩家" + id, count: 3, wins: 1, amount: net * 10, bonus: 5 }));
  const details = { memberId: 0, completed: 3, rows, cents: 10, transfers: [{ amountCents: 50 }] };
  const match = { id: 101, gameType: "sichuan", outcome: "win", opponent: "周末", reason: "idle",
    details, durationMs: 300000, finishedAt: Date.now() };
  gameResponse = { total: 2, wins: 2, losses: 0, draws: 0, matches: [match, {
    ...match, id: 102, reason: "points", finishedAt: match.finishedAt - 1000,
    details: { ...details, pointsMatch: true, rows: rows.slice().reverse().map((row, i) => ({ ...row, rank: i + 1 })) },
  }] };
  await page.loadPage(1);
  const [normal, points] = page.data.matches;
  assert.equal(normal.gameName, "四川麻将");
  assert.equal(normal.reason, "+6 分");
  assert.equal(normal.amountText, "第 1 名 · 雀神");
  assert.deepEqual(normal.statement.rows.map(row => row.rank), [1, 1, 3, 4]);
  assert.equal(points.amountText, "第 4 名");
  assert.match(points.ended, /积分赛/);
  assert.equal(points.statement.rows[0].netText, "-8");
  assert.doesNotMatch(JSON.stringify(page.data.matches), /金币|bonus|amountCents|rateText/);
  page.toggleReplay(event({ id: 101 }));
  assert.equal(page.data.replay.id, 101);
});

test("历史五子棋复盘有五颗星位和终局五连，拖动与切页会停止播放", async () => {
  accessToken = "review";
  const page = createPage();
  gameResponse = { matches:[chess], total:1, wins:1, losses:0, draws:0 };
  await page.changeGame(event({ game:"games" }));
  page.toggleReplay(event({ id:71 }));
  assert.deepEqual(page.data.replay.stars.map(s => s.point), [48,56,112,168,176]);
  assert.deepEqual(page.data.replay.stones.filter(s => s.winning).map(s => s.point), [15,16,17,18,19]);
  page.playHistory();
  assert.equal(page.data.replay.step,0);
  page.previewReplay({ ...event({}), detail:{ value:5 } });
  assert.equal(page.data.autoplay,false);
  assert.equal(page.data.replay.step,5);
  page.playHistory();
  await page.loadPage(1);
  assert.equal(page.data.autoplay,false);
});

test("旧混合存储在写入任一棋种后仍能读取，各自保留最近一百局", () => {
  const { savePractice, listPractice } = require("../utils/gomoku-practice");
  const game = { phase:"result", mode:"ai", level:"easy", me:0, black:1, winner:1, reason:"认输",
    members:[{name:"我"},{name:"小橘"}], elapsed:[1,2], moves:[112] };
  const legacy = { finishedAt:1, gameType:"xiangqi", id:"old", outcome:"loss", details:{moves:[7069]} };
  storage.set("funbox.gomoku.practice.v1.legacy",[legacy]);
  for (let i=2; i<=102; i++) savePractice("legacy",game,i);
  assert.equal(listPractice("legacy").at(-1).id,"old");
  for (let i=103; i<=203; i++) savePractice("legacy",{...game,gameType:"xiangqi",moves:[7069]},i);
  const records = listPractice("legacy");
  assert.equal(records.length,200);
  assert.equal(records[99].finishedAt,104);
  assert.equal(records.at(-1).finishedAt,3);
});

test("积分赛归档沿用离场时剩余积分名次，隐藏金币换算和流向", async () => {
  accessToken = "points-match-history";
  const page = createPage({ activeGame: "games", reduceMotion: true });
  const details = { memberId: 2, completed: 1, pointsMatch: true, exit: "timeout", cents: 0,
    rows: [
      { id: 2, name: "小李", rank: 1, count: 1, wins: 0, net: -3, bonus: -2, amount: 0 },
      { id: 1, name: "小林", rank: 2, count: 1, wins: 1, net: 3, bonus: 2, amount: 0 },
    ] };
  gameResponse = { total: 1, wins: 0, losses: 1, draws: 0, matches: [
    { gameType: "three-card", id: 94, finishedAt: Date.now(), durationMs: 1000,
      outcome: "loss", opponent: "好友桌", reason: "points", details },
  ] };
  await page.loadPage(1);
  const [item] = page.data.matches;
  assert.match(item.ended, /积分赛.*超时/);
  assert.equal(item.amountText, "第 1 名");
  assert.equal(item.statement.pointsMatch, true);
  assert.equal(item.statement.exited, true);
  assert.equal(item.statement.rows[1].amountText, "第 2 名");
  assert.equal(item.statement.rows[1].bonusText, "+2");
  assert.doesNotMatch(JSON.stringify(item), /金币/);
});

test("小丑牌从本机读取当前账号单人场，好友场使用服务端排名和积分，不重复计入", async () => {
  accessToken = "joker-player";
  const report = { id:"solo", finishedAt:Date.now(), mode:"标准", total:1300, best:330, won:true, act:3,
    team:[{name:"鼓点"}], log:[], standings:[] };
  storage.set("funbox.joker.v1.account.joker-player-id.history", [report, {...report,id:"friends",standings:[{mine:true}]}]);
  storage.set("funbox.joker.v1.guest.history", [report]);
  gameResponse = {total:1,wins:0,losses:1,draws:0,matches:[
    {id:13,gameType:"joker",outcome:"loss",finishedAt:Date.now()-1000,reason:"finished",opponent:"双人巡演",durationMs:45600,
      details:{memberId:2,pointsMatch:true,rows:[
        {id:1,rank:1,total:1200,name:"小南",net:10},{id:2,rank:2,total:980,name:"小北",net:-10},
      ]}},
  ]};
  const page = createPage({ reduceMotion:true });
  await page.changeGame(event({game:"games"}));
  assert.equal(page.data.total,2);
  assert.equal(page.data.stats.rate,"50%");
  const [solo,friend] = page.data.matches;
  assert.equal(solo.statement.best,330);
  assert.equal(solo.statement.team,"鼓点");
  assert.equal(friend.amountText,"第 2 名");
  assert.equal(friend.statement.rows.find(r=>r.mine).netText,"-10");
  page.toggleReplay(event({id:solo.id}));
  assert.equal(page.data.replay.id,solo.id);
  accessToken = "joker-other";
  await page.loadPage(1);
  assert.equal(page.data.total,1);
});
