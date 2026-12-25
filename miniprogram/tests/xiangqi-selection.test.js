const test = require("node:test");
const assert = require("node:assert/strict");
const board = require("../utils/xiangqi-board");
const match = require("../packages/xiangqi/match");
const { selection, emptySelection } = require("../packages/xiangqi/table/selection");
const { trace } = require("../packages/xiangqi/table/trace");

const checkRed = [8871, 1922, 6051, 3140, 5849, 4049];
const checkBlack = [7067, 726, 5849, 3140, 4940];
const marked = page => page.data.rescuePoints.flatMap((on, id) => on ? [id] : []);

function mount(t, line = []) {
  const game = match.localGame({ first: line.length % 2 ? "guest" : "host", seconds: 0 }, 0);
  for (const point of line) match.localAction(game, "move", 0, point);
  assert.deepEqual(game.moves, line);
  const page = {
    ...selection, game, live: () => true, now: () => 0, sounds: [], commands: [],
    data: { ...board.diagram(game, line.length), ...emptySelection(), pendingPoint: -1 },
    setData(patch) {
      for (const [key, value] of Object.entries(patch)) {
        const cell = /^cells\[(\d+)\]\.mark$/.exec(key);
        if (cell) this.data.cells[cell[1]].mark = value;
        else this.data[key] = value;
      }
    },
    tap(point) { return this.tapCell({ currentTarget: { dataset: { point } } }); },
    playSound(sound) { this.sounds.push(sound); },
    cancelAnalysis() { this.data.analyzing = false; },
    local(action, point) { match.localAction(this.game, action, this.now(), point); },
    command(action, { point }) { this.commands.push([action, point]); this.data.pendingPoint = point % 100; },
  };
  t.after(() => clearTimeout(page.invalidTimer));
  return page;
}

test("点炮显示 12 处合法落点，改选与再次点击取消保留原有音效和触觉", t => {
  const feedback = [];
  global.wx = { vibrateShort: ({ type }) => feedback.push(type) };
  t.after(() => { delete global.wx; });
  const page = mount(t);
  page.tap(70);
  assert.equal(page.data.selectionTitle, "炮 · 可走 12 处");
  assert.equal(page.data.selectionHelp, "蓝点可走，红圈可吃");
  assert.equal(page.data.cells.filter(c => c.mark === "target").length, 12);
  page.tap(54);
  assert.equal(page.data.selectionTitle, "兵 · 可走 1 处");
  assert.equal(page.data.selectionHelp, "点蓝点走棋");
  page.tap(54);
  assert.equal(page.data.selected, -1);
  assert.equal(page.data.selectionTitle, "");
  page.tap(70);
  page.tap(67);
  assert.deepEqual(page.game.moves, [7067]);
  assert.deepEqual(page.sounds, ["pick", "pick", "pick"]);
  assert.deepEqual(feedback, ["light", "light", "light", "medium"]);
});

test("误点解释炮架、马腿及将帅照面，保留原选子并从最后一次误点重新计时", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = mount(t);
  page.tap(19);
  assert.match(page.data.invalidReason, /红方/);
  page.tap(70);
  assert.equal(page.data.invalidReason, "");
  page.tap(25);
  assert.match(page.data.invalidReason, /隔一枚/);
  assert.equal(page.data.selected, 70);
  assert.equal(page.data.cells[67].mark, "target");
  t.mock.timers.tick(1000);
  page.tap(82);
  page.tap(75);
  t.mock.timers.tick(1000);
  assert.match(page.data.invalidReason, /马腿/);
  assert.equal(page.data.invalidPoint, 75);
  t.mock.timers.tick(1000);
  assert.equal(page.data.invalidPoint, -1);
  assert.equal(page.data.invalidReason, "");
  assert.equal(page.data.selected, 82);
  const pinned = mount(t, [5849, 3140, 4940, 118, 4031, 726]);
  pinned.tap(31);
  pinned.tap(30);
  assert.equal(pinned.data.invalidReason, "将帅不能照面");
});

test("双方视角应将只标合法棋子，选子或收起即清理，不能解将时解释原因", t => {
  const page = mount(t, checkRed);
  page.toggleRescue();
  assert.deepEqual(marked(page), [64, 70, 83, 84, 86, 87]);
  page.toggleRescue();
  assert.equal(page.data.rescue, false);
  assert.deepEqual(marked(page), []);
  page.toggleRescue();
  page.tap(54);
  assert.equal(page.data.selectionTitle, "这枚棋子暂时不能走");
  assert.equal(page.data.rescue, false);
  page.tap(45);
  assert.match(page.data.invalidReason, /应将/);
  page.tap(70);
  assert.equal(page.data.selectionTitle, "点标记位置应将");
  assert.equal(page.data.invalidPoint, -1);
  const black = mount(t, checkBlack);
  black.toggleRescue();
  assert.deepEqual(marked(black), [2, 3, 5, 6, 19, 25]);
  black.tap(19);
  assert.equal(black.data.cells[70].mark, "picked");
  assert.equal(black.data.cells[67].mark, "target");
  assert.deepEqual(marked(black), []);
});

test("提示展示着法及吃子、解将、将军、将死原因，点击前不修改棋局", t => {
  for (const [moves, point, title] of [
    [[], 7067, "炮二平五"],
    [[], 7007, "炮二进七 · 吃馬"],
    [checkRed, 7067, "炮二平五 · 解将"],
    [checkBlack.slice(0, -1), 4940, "兵五进一 · 将军"],
    [[7067, 118, 6731, 726, 6437, 2736], 3740, "炮八平五 · 将死"],
  ]) {
    const page = mount(t, moves);
    page.displayHint(point);
    assert.equal(page.data.selectionTitle, title);
    assert.equal(page.data.selectionHelp, "点箭头处落子");
    assert.equal(page.data.hintTrace, trace(Math.floor(point / 100), point % 100, false));
    assert.equal(page.data.cells.find(c => c.id === point % 100).mark, "hint");
    assert.deepEqual(page.game.moves, moves);
    page.tap(point % 100);
    assert.deepEqual(page.game.moves, [...moves, point]);
  }
});

test("黑方提示按实际棋盘与翻转方向绘制，改选与取消移除提示路径", t => {
  const page = mount(t, checkBlack);
  page.data.area = { width: 374 };
  page.displayHint(222);
  assert.equal(page.data.hintTrace, trace(2, 22, true, 374));
  page.tap(19);
  assert.equal(page.data.hintTrace, "");
  page.displayHint(222);
  page.tap(2);
  assert.equal(page.data.selected, -1);
  assert.equal(page.data.hintTrace, "");
});

test("局中回看、弹窗、断线、待同步及超时屏蔽棋盘操作，线上落子只提交一次", t => {
  for (const blocked of [{ liveReview: true }, { propTray: true }, { busy: true }, { sheet: "settings" },
    { pendingPoint: 0 }, { disconnected: true }]) {
    const page = mount(t, checkRed);
    Object.assign(page.data, blocked);
    page.toggleRescue();
    page.tap(70);
    page.displayHint(7067);
    assert.equal(page.data.selected, -1);
    assert.equal(page.data.rescue, false);
  }
  const page = mount(t);
  Object.assign(page.game, { mode: "friend", code: "123456", seconds: 30 });
  page.now = () => 30000;
  page.tap(70);
  assert.equal(page.data.selected, -1);
  page.now = () => 29000;
  page.tap(70);
  page.tap(67);
  page.tap(67);
  assert.deepEqual(page.commands, [["move", 7067]]);
  assert.deepEqual(page.game.moves, []);
  assert.equal(page.data.selected, 70);
});
