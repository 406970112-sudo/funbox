const test = require("node:test");
const assert = require("node:assert/strict");
const { peekMethods } = require("../packages/three-card/sangong/peek");
const poker = require("../packages/three-card/table/peek");

const finger = (x, y = 480, identifier = 1) => ({ touches: [{ identifier, clientX: x, clientY: y }] });
const release = { type: "touchend", touches: [] };

function table(t, options = {}) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const feedback = [];
  global.wx = {
    getWindowInfo: () => ({ windowWidth: 390 }),
    vibrateShort: ({ type }) => feedback.push(type),
    getStorageSync: () => "",
  };
  const page = {
    ...peekMethods,
    active: true,
    data: { motion: true, motionClass: "", canReveal: true, peeked: true, mine: { seen: false }, ...options },
    room: { hand: { deadline: 7000 } },
    now: () => Date.now(),
    setData(fields) { Object.assign(this.data, fields); },
    audio: { effect: (name) => feedback.push(name) },
    updateProps() {},
    send() { assert.fail("私看手势不能提交亮牌"); },
    feedback,
  };
  page.setData(page.beginPeek());
  return page;
}

test("三公与炸金花共用手势，右搓一次最多看一张，停手保留牌角，向左可推回", (t) => {
  const p = table(t);
  for (const key of ["peekStart", "peekMove", "peekEnd", "openPeek"]) assert.equal(p[key], poker[key]);
  assert.equal(p.data.peek.phase, "gather");
  t.mock.timers.tick(880);
  assert.equal(p.data.peek.hint, "向右搓开");
  p.peekStart(finger(150));
  p.peekMove(finger(340));
  p.peekEnd(release);
  assert.equal(p.peekSession.step, 1);
  assert.equal(p.data.peek.hint, "再搓一张");
  p.peekStart(finger(150));
  p.peekEnd({ ...release, changedTouches: finger(185).touches });
  assert.ok(p.peekSession.step > 1 && p.peekSession.step < 1.55);
  const partial = p.data.peek;
  t.mock.timers.tick(600);
  assert.equal(p.data.peek, partial);
  p.peekStart(finger(230));
  p.peekMove(finger(135));
  p.peekEnd(release);
  assert.ok(p.peekSession.step < 1);
  assert.equal(p.data.peek.hint, "向右搓开");
  assert.equal(p.room.hand.deadline, 7000);
});

test("快速上手可接管收牌和逐张展开，松手展开只在本机生效", (t) => {
  const p = table(t);
  p.peekStart(finger(140));
  p.peekEnd(release);
  assert.equal(p.data.peek.phase, "slide");
  p.peekStart(finger(150));
  p.peekMove(finger(225));
  p.peekMove(finger(245));
  const corner = p.data.peek;
  assert.equal(corner.hint, "松手展开");
  assert.deepEqual(p.feedback, ["deal", "deal", "light"]);
  t.mock.timers.tick(1000);
  assert.equal(p.data.peek, corner, "旧收牌及逐张计时器不会复位手势");
  p.peekEnd(release);
  assert.equal(p.data.peek.phase, "spread");
  t.mock.timers.tick(240);
  assert.equal(p.data.peek.phase, "return");
  t.mock.timers.tick(300);
  assert.equal(p.data.peek, null);
  assert.equal(p.peekSession, null);
  assert.ok(p.data.peeked && p.data.canReveal && !p.data.mine.seen);
});

test("按住不动、取消和纵向滑动均不自动翻牌，下一张和全开可直接操作", (t) => {
  const p = table(t);
  t.mock.timers.tick(880);
  const initial = p.data.peek;
  p.peekStart(finger(150));
  p.nextPeek();
  t.mock.timers.tick(1800);
  p.peekEnd({ ...release, type: "touchcancel" });
  p.peekStart(finger(150));
  p.peekMove(finger(151, 400));
  p.peekEnd(release);
  assert.equal(p.data.peek, initial);
  p.nextPeek();
  p.nextPeek();
  assert.equal(p.data.peek.phase, "slide");
  t.mock.timers.tick(340);
  assert.equal(p.data.peek.hint, "再搓一张");
  p.openPeek();
  p.openPeek();
  t.mock.timers.tick(240);
  t.mock.timers.tick(300);
  assert.equal(p.data.peek, null);
  assert.deepEqual(p.feedback, ["deal", "flip"]);
  assert.equal(p.data.mine.seen, false);
});

test("关闭动效、减弱动效或接近截止时直接私看，不等待收牌", (t) => {
  const p = table(t, { motion: false });
  assert.equal(p.data.peek, null);
  p.setData({ motion: true, motionClass: "motion-reduced motion-light" });
  assert.equal(p.beginPeek().peek, null);
  p.setData({ motionClass: "" });
  t.mock.timers.tick(4800);
  assert.equal(p.beginPeek().peek, null);
  assert.equal(p.peekSession, null);
  t.mock.timers.tick(2000);
  assert.equal(p.data.peek, null);
});

test("跨局重置后迟到的全开、触摸和动画回调不能改变牌桌", (t) => {
  const p = table(t);
  p.openPeek();
  t.mock.timers.tick(240);
  p.resetPeek();
  p.setData(p.beginPeek());
  t.mock.timers.tick(300);
  assert.equal(p.data.peek.phase, "gather");
  p.peekStart(finger(150));
  p.resetPeek();
  p.setData({ peek: null, canReveal: false });
  p.peekMove(finger(305));
  p.peekEnd(release);
  p.openPeek();
  t.mock.timers.tick(1500);
  assert.equal(p.data.peek, null);
});
