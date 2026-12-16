require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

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
  assert.equal(page.data.diceRolling || page.data.trayShaking, false);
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

test("leaving during shuffle reveals the original order without replaying a dealer toast", t => {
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
  assert.ok(page.data.seats.every(seat => seat.revealed));
  assert.equal(page.data.toastNonce, 0);
  assert.equal(page.data.confettiTrigger, 0);
  page.shuffleSeats();
  assert.equal(page.data.seatPhase, "shuffling");
});

test("motion off presents results immediately on all three tabs", t => {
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
  assert.ok(page.data.seats.every(seat => seat.revealed));
  assert.ok(!page._finalState);
});
