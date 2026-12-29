const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boardPage } = require("../utils/board-page");
const links = require("../utils/junqi-link");
const rules = require("../packages/junqi/match");
const { play, initial } = require("../packages/junqi/table/play");
const { saveProgress, restorePractice } = require("../utils/board-practice");
const { history, playback, frame } = require("../utils/junqi-replay");
const { listPractice } = require("../utils/gomoku-practice");
const { layout } = require("../utils/junqi-board");
const event = dataset => ({ currentTarget: { dataset } });

function setup(t) {
  const store = new Map();
  global.wx = {
    getStorageSync: k => store.get(k),
    setStorageSync: (k,v) => store.set(k, structuredClone(v)),
    removeStorageSync: k => store.delete(k),
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 750 }),
  };
  const page = boardPage({ gameId: "junqi", gameTitle: "军棋", links, rules, play, initial });
  Object.assign(page, {
    api: { token: "test", storage: "test.junqi", userId: "1", current: () => true },
    active: true, _tplRuntime: { live: () => true }, canStartGame: () => true,
    updateProps() {}, finishGameSession() {},
    setData(patch, done) {
      for (const [key, value] of Object.entries(patch)) {
        if (key.startsWith("draft.")) this.data.draft[key.slice(6)] = value;
        else this.data[key] = value;
      }
      done?.();
    },
    tap(point) { return this.tapCell(event({ point })); },
  });
  Object.assign(page.data, { confirm: false, vibration: false, effects: true, sound: false, practiceFace: { seed: 3 } });
  t.after(() => {
    page.resetBoardView();
    page.cancelAnalysis();
    page.stopReplay();
    delete global.wx;
  });
  return page;
}

test("布阵的暗子、换位、撤销、存取和明棋亮明都按阶段生效", t => {
  const p = setup(t);
  p.choose(event({ field: "variant", value: "open" }));
  p.start();
  assert.equal(p.data.phase, "deploy");
  assert.equal(p.data.canPlay, false);
  assert.ok(p.data.cells.slice(0,30).every(cell => !cell || cell.hidden && !cell.glyph));
  const before = p.data.cells;
  p.tap(30);
  assert.equal(p.data.marks[31], "switchable");
  p.tap(31);
  assert.deepEqual(p.data.cells[31], before[30]);
  p.undoDeploy();
  assert.deepEqual(p.data.cells, before);
  p.saveFormation();
  p.shuffle();
  p.useFormation();
  assert.deepEqual(p.data.cells, before);
  p.deploy();
  assert.equal(p.data.phase, "playing");
  assert.equal(p.data.canPlay, true);
  assert.ok(p.data.cells.every(cell => !cell || !cell.hidden && cell.glyph));
  assert.equal(p.game.moves.length, 0);
});

test("二次确认可取消，走棋后回看不会覆盖对局，悔棋可撤回两手", async t => {
  const p = setup(t);
  p.start();
  p.deploy();
  const start = p.data.cells;
  p.data.confirm = true;
  p.tap(30); p.tap(25);
  assert.equal(p.data.pendingLabel, "A7");
  assert.equal(p.data.count, 0);
  p.tap(31);
  assert.equal(p.data.pending, null);
  p.tap(30); p.tap(25); p.tap(25);
  assert.equal(p.data.count, 1);
  assert.equal(p.data.canPlay, false);
  await p.analyze(p.game, false);
  assert.equal(p.data.count, 2);
  p.openLiveReview();
  p.seek(0);
  assert.deepEqual(p.data.reviewFrame.cells, start);
  assert.equal(p.data.step, 2);
  p.tap(32); p.tap(27);
  assert.equal(p.data.count, 2);
  p.closeLiveReview();
  p.undo();
  assert.equal(p.data.count, 0);
  assert.deepEqual(p.data.cells, start);
  await p.hint();
  assert.ok(p.data.hintTo >= 0);
  assert.ok(p.data.marks[p.data.hintTo]);
});

test("翻棋直接开局，历史战绩只保留逐手可见的信息，重赛交换先手", t => {
  const p = setup(t);
  p.choose(event({ field: "variant", value: "flip" }));
  p.start();
  assert.equal(p.data.phase, "playing");
  assert.ok(p.data.cells.every(c => !c || c.hidden && c.side === "neutral" && !c.glyph));
  p.tap(0);
  const name = p.data.cells[0].glyph;
  assert.ok(name);
  p.local("resign");
  assert.equal(p.data.phase, "result");
  p.toggleNotation();
  assert.ok(p.data.notationRows[0].red.includes(name));
  p.seek(0);
  assert.equal(p.data.cells[0].glyph, "");
  const [record] = listPractice("1");
  assert.ok(record.details.junqi.start.every(k => k === "" || k === "?"));
  assert.ok(record.details.junqi.reveals[0].defender.endsWith(name));
  assert.deepEqual(listPractice("2"), []);
  p.rematch();
  assert.equal(p.game.round, 2);
  assert.equal(p.data.count, 0);
  assert.equal(p.data.players[0].color, "blue");
  assert.equal(p.data.canPlay, false);
});

test("三种玩法的蓝方进度可恢复，回放和原局一致，非法阵型和越界坐标被拒绝", t => {
  const { api } = setup(t);
  for (const variant of ["dark", "open", "flip"]) {
    const game = rules.localGame({ variant, first: "guest", level: "medium", seconds: 30 }, 1000);
    game.phase = "playing";
    const moves = variant === "flip" ? [6000, 6001, 6002, 6003] : [3036, 2923, 3438, 2521];
    moves.forEach((point, i) => rules.localAction(game, "move", 1500 + i * 500, point));
    assert.deepEqual(game.moves, moves);
    saveProgress(api, game, 3300);
    const saved = wx.getStorageSync(api.storage + ".practice");
    const restored = restorePractice(api, rules, "测试", 4000, 4);
    assert.deepEqual(restored.moves, game.moves);
    assert.equal(restored.startedAt, 3700);
    assert.deepEqual(restored.elapsed, game.elapsed);
    const view = { ...game, junqi: history(game) };
    view.frames = playback(view);
    for (let i = 0; i <= game.moves.length; i++) {
      assert.deepEqual(frame(restored, i), frame(game, i));
      assert.deepEqual(frame(view, i), frame(game, i));
    }
    saved.moves.push(6060);
    assert.equal(restorePractice(api, rules, "测试", 4000, 4), null);
    saved.moves.pop();
    saved.initial[0].name = "未知";
    assert.equal(restorePractice(api, rules, "测试", 4000, 4), null);
  }
});

test("限时练习布阵不耗时，重新布阵时取消不会清空原有进度", t => {
  const p = setup(t);
  p.data.draft.seconds = 30;
  p.start();
  assert.equal(rules.expire(p.game, p.game.startedAt + 60000), false);
  p.deploy();
  p.tap(30); p.tap(25);
  const before = wx.getStorageSync(p.api.storage + ".practice");
  p.startLocal(p.game);
  assert.equal(p.data.phase, "deploy");
  assert.deepEqual(wx.getStorageSync(p.api.storage + ".practice"), before);
  p.deploy();
  assert.equal(rules.expire(p.game, p.game.startedAt + 30000), true);
  assert.equal(p.game.winner, 1);
  assert.equal(p.game.reason, "超时");
});

test("好友先确认时保留蓝方本地布阵，确认后锁定，发出的走法转换为红方坐标", t => {
  const p = setup(t);
  const g = rules.localGame({ variant: "dark", first: "guest", level: "medium", seconds: 0 }, 1000);
  const snapshot = { ...g, code: "123456", mode: "friend", version: 1, junqi: { ...history(g), ready: [false,false] } };
  delete snapshot.frames;
  p.showGame({ ...snapshot });
  p.shuffle();
  const edited = p.data.cells;
  p.tap(30);
  p.showGame({ ...snapshot, version: 2, junqi: { ...snapshot.junqi, ready: [true,false] } });
  assert.equal(p.data.otherReady, true);
  assert.equal(p.data.selected, 30);
  assert.deepEqual(p.data.cells, edited);
  let request;
  p.command = (action, data) => { request = { action, ...data }; };
  p.deploy();
  assert.equal(request.action, "deploy");
  assert.ok(rules.validFormation(request.formation));
  const locked = { ...snapshot, version: 3, junqi: { ...snapshot.junqi, ready: [false,true] } };
  p.showGame(locked);
  assert.equal(p.data.deployed, true);
  const cells = p.data.cells;
  p.shuffle(); p.tap(31);
  assert.deepEqual(p.data.cells, cells);
  p.showGame({ ...locked, phase: "playing", version: 4, moves: [3036], junqi: { ...locked.junqi, ready: [true,true], reveals: [{}] } });
  assert.equal(p.data.canPlay, true);
  p.tap(32); p.tap(27);
  assert.deepEqual(request, { action: "move", point: 2732 });
});

test("军棋独立邀请令牌保留来源，棋盘在手机宽度内留出安全区", () => {
  const token = "B".repeat(22);
  for (const from of ["home", "discover", "recent"]) {
    assert.deepEqual(links.inviteFrom(encodeURIComponent(links.invitePath(token, from))), { from, invite: token });
  }
  assert.equal(links.inviteFrom("xqh_" + token), null);
  for (const [windowWidth, windowHeight] of [[320, 560], [375, 640], [390, 745], [430, 825]]) {
    const size = layout({ windowWidth, windowHeight }, { phase: "playing", showCoords: true });
    assert.equal(size.points.length, 60);
    assert.ok(size.width < windowWidth && size.height <= windowHeight - 174);
    assert.ok(size.dy > 18 && size.dx > 50);
  }
});
