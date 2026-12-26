require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { canvasFactory } = require("./helpers/zombie-canvas.cjs");
const tap = dataset => ({ currentTarget: { dataset } });

let definition;
global.Page = page => { definition = page; };
require("../packages/discover/party/index");
delete global.Page;

function mount(t, motion = "full") {
  const preferences = { motion, haptics: false };
  const listeners = new Set();
  global.wx = {
    getStorageSync: key => key === "funboxInteractionPreferencesV1" ? preferences : undefined,
    onAccelerometerChange: fn => listeners.add(fn),
    offAccelerometerChange: fn => listeners.delete(fn),
  };
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, callback) {
      Object.assign(this.data, patch);
      if (callback) callback();
    },
  };
  t.after(() => { page.onUnload(); delete global.wx; });
  page.onLoad();
  page.onShow();
  const tab = index => page.switchTab({ currentTarget: { dataset: { index } } });
  return { page, listeners, tab };
}

test("backgrounding a roll lands the same dice once and only restores one shake listener", t => {
  const { page, listeners } = mount(t);
  page.rollDice();
  const expected = page._finalState;
  assert.equal(page.data.diceRolling, true);
  page.onHide();
  assert.equal(listeners.size, 0);
  page.rollDice();
  page.onShow();
  page.onShow();
  assert.equal(listeners.size, 1);
  assert.deepEqual(page.data.diceList, expected.diceList);
  assert.equal(page.data.diceTotal, expected.diceTotal);
  assert.equal(page.data.diceRolling || page.data.cupShaking, false);
  assert.equal(page._motion, null);
  assert.equal(page.data.confettiTrigger, 0);
  page.rollDice();
  assert.equal(page.data.diceRolling, true);
});

test("a covered roll is still covered after returning from another game", t => {
  const { page, tab, listeners } = mount(t);
  page.toggleCupMode();
  page.rollDice();
  const expected = page._finalState;
  assert.equal(page.data.cupShaking, true);
  tab(1);
  assert.equal(listeners.size, 0);
  tab(0);
  assert.equal(page.data.cupShaking, false);
  assert.equal(page.data.cupClosed, true);
  assert.equal(page.data.toastNonce, 0);
  assert.equal(page.data.confettiTrigger, 0);
  page.openCup();
  assert.equal(page.data.cupClosed, false);
  assert.equal(page.data.diceTotal, expected.diceTotal);
  assert.deepEqual(page.data.diceList.map(d => d.value), expected.diceList.map(d => d.value));
});

test("a late wheel completion cannot reveal or celebrate the next spin", t => {
  const { page, tab } = mount(t);
  t.mock.method(global, "setTimeout", fn => fn);
  t.mock.method(global, "clearTimeout", () => {});
  tab(1);
  page.spinWheel();
  const previous = page._wheelTimer;
  const label = page.data.wheelItems[page.data.lastHitIndex];
  const angle = page.data.wheelAngle;
  page.onHide();
  page.onShow();
  assert.equal(page.data.wheelResult, label);
  assert.equal(page.data.wheelAngle, angle);
  assert.equal(page.data.wheelSpinning, false);
  page.spinWheel();
  previous();
  assert.equal(page.data.wheelSpinning, true);
  assert.equal(page.data.wheelResult, "");
  assert.equal(page.data.confettiTrigger, 0);
  page._wheelTimer();
  assert.equal(page.data.wheelResult, page.data.wheelItems[page.data.lastHitIndex]);
  assert.equal(page.data.wheelSpinning, false);
});

test("leaving during shuffle keeps the same draw face down until players turn their cards", t => {
  const { page, tab } = mount(t);
  tab(2);
  page.shuffleSeats();
  const result = page._finalState.seats;
  assert.equal(page.data.seatPhase, "shuffling");
  page.copySeats(); // unavailable before the reveal
  tab(0);
  tab(2);
  assert.equal(page.data.seatPhase, "idle");
  assert.deepEqual(page.data.seats, result);
  assert.ok(page.data.seats.every(seat => !seat.revealed));
  assert.equal(page.data.dealt, true);
  assert.equal(page.data.toastNonce, 0);
  assert.equal(page.data.confettiTrigger, 0);
  page.tapSeatCard({ currentTarget: { dataset: { index: 1 } } });
  assert.equal(page.data.revealedCount, 1);
  assert.equal(page.data.seats[1].revealed, true);
  assert.equal(page.data.seats[1].seatLabel, result[1].seatLabel);
  page.seatAction();
  const revealing = page._finalState;
  page.onHide();
  page.onShow();
  assert.deepEqual(page.data.seats, revealing.seats);
  assert.ok(page.data.seats.every(seat => seat.revealed));
  assert.equal(page.data.confettiTrigger, 0);
  page.shuffleSeats();
  assert.equal(page.data.seatPhase, "shuffling");
});

test("motion off completes each action immediately but preserves the manual reveal step", t => {
  const { page, tab } = mount(t, "off");
  page.rollDice();
  assert.equal(page.data.diceRolling, false);
  assert.equal(page.data.diceTotal, page.data.diceList.reduce((sum, d) => sum + d.value, 0));
  tab(1);
  page.spinWheel();
  assert.equal(page.data.wheelResult, page.data.wheelItems[page.data.lastHitIndex]);
  tab(2);
  page.shuffleSeats();
  assert.equal(page.data.seatPhase, "idle");
  assert.ok(page.data.seats.every(seat => !seat.revealed));
  page.seatAction();
  assert.ok(page.data.seats.every(seat => seat.revealed));
  assert.ok(!page._finalState);
});

test("changing quantity previews dice, and only a tap can uncover a completed roll", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const { page, listeners } = mount(t);
  assert.equal(page.data.diceTotal, 12);
  page.selectDiceCount(tap({ count: 6 }));
  assert.deepEqual(page.data.diceList.map(d => d.value), [5, 3, 4, 6, 1, 2]);
  assert.equal(page.data.diceRolling, false);
  assert.equal(page.data.diceReady, true);
  page.toggleCupMode();
  page.diceAction();
  const result = page._finalState;
  t.mock.timers.tick(884);
  page.diceAction();
  assert.equal(page.data.cupShaking, true);
  t.mock.timers.tick(300);
  assert.equal(page.data.cupShaking, false);
  page.selectDiceCount(tap({ count: 2 }));
  page.toggleCupMode();
  listeners.forEach(fn => fn({ x: 2.1 }));
  assert.equal(page.data.cupMode && page.data.cupClosed, true);
  assert.equal(page.data.diceCount, 6);
  assert.equal(page.data.confettiTrigger, 0);
  page.diceAction();
  assert.equal(page.data.cupClosed, false);
  assert.deepEqual(page.data.diceList, result.diceList);
  assert.equal(page.data.confettiTrigger, 1);
});

test("one completion paints the settled dice even if a late animation frame arrives first", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { page, tab } = mount(t);
  const queries = [];
  wx.createSelectorQuery = () => ({
    select() { return this; }, fields() { return this; },
    exec(callback) { queries.push(callback); },
  });
  const canvas = canvasFactory().createCanvas();
  const clear = t.mock.method(canvas.getContext("2d"), "clearRect");
  let frame;
  canvas.requestAnimationFrame = fn => { frame = fn; return 1; };
  canvas.cancelAnimationFrame = () => {};
  page.onReady();
  tab(1);
  queries.shift()([{ node: canvas, width: 326 }]);
  assert.equal(clear.mock.callCount(), 0);
  tab(0);
  queries.pop()([{ node: canvas, width: 326 }]);
  let now = 0;
  t.mock.method(Date, "now", () => now);
  page.diceAction();
  const before = clear.mock.callCount();
  now = 941;
  frame();
  t.mock.timers.tick(941);
  assert.equal(clear.mock.callCount(), before + 1);
  assert.equal(page.data.diceRolling, false);
  assert.equal(page.data.stageReady, true);
});

test("after manual flips the remaining cards reveal once, dealer last, and copy in seat order", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { page, tab } = mount(t);
  tab(2);
  page.pickPlayers();
  page.selectPlayerCount(tap({ count: 6 }));
  page.seatAction();
  t.mock.timers.tick(949);
  assert.equal(page.data.seatPhase, "shuffling");
  t.mock.timers.tick(1);
  const order = page.data.seats.slice().sort((a, b) => a.order - b.order);
  const player = page.data.seats.indexOf(order[1]);
  page.tapSeatCard(tap({ index: player }));
  page.tapSeatCard(tap({ index: player }));
  assert.equal(page.data.revealedCount, 1);
  page.seatAction();
  t.mock.timers.tick(5 * 370 + 219);
  assert.equal(page.data.revealedCount, 5);
  assert.equal(page.data.dealerName, "");
  assert.equal(page.data.seats.find(s => s.isDealer).revealed, false);
  t.mock.timers.tick(1);
  assert.equal(page.data.dealerName, order[0].name);
  assert.equal(page.data.seatDone, true);
  assert.equal(page.data.confettiTrigger, 1);
  wx.setClipboardData = ({ fail }) => fail();
  page.copySeats();
  assert.equal(page.data.sheet, "copy");
  const lines = page.data.copyText.split("\n").slice(1);
  order.forEach((card, i) => assert.equal(lines[i], (i + 1) + " 号位　" + card.name + (i ? "" : "（庄家 / 先手）")));
});

test("tapping an undealt card focuses the right name after the keyboard changes height", t => {
  const { page, tab } = mount(t, "off");
  tab(2);
  page.tapSeatCard(tap({ index: 3 }));
  assert.equal(page.data.focusField, "field-3");
  page.onFieldFocus(tap({ index: 3 }));
  page.onKeyboardChange({ detail: { height: 308 } });
  assert.equal(page.data.scrollTarget, "field-3");
  page.setData({ nameDraft: ["阿宁", " 阿宁 ", "", ""] });
  page.saveNames();
  assert.match(page.data.sheetError, /重复/);
  page.setData({ nameDraft: ["阿宁", "小乐", "", ""] });
  page.saveNames();
  assert.deepEqual(page.data.playerNames, ["阿宁", "小乐", "玩家 3", "玩家 4"]);
  assert.equal(page.data.keyboardHeight, 0);
  page.seatAction();
  page.editNames();
  page.saveNames();
  assert.equal(page.data.dealt, true);
  page.editNames();
  page.setData({ nameDraft: ["阿宁", "小蓝", "", ""] });
  page.saveNames();
  assert.equal(page.data.dealt, false);
});
