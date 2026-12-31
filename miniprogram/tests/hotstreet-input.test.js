const test = require("node:test");
const assert = require("node:assert/strict");
const { createPad, layout } = require("../packages/hotstreet/ui/pad");
const { Duel, people, moves, hand } = require("../packages/hotstreet/core/combat");
const gesture = require("../packages/hotstreet/ui/gesture");
const defense = require("../packages/hotstreet/ui/defense");

const pos = layout(0);
function point(id, key, x = 0, y = 0) {
  return { id, x: pos[key].x + x, y: pos[key].y + y };
}
function controls() {
  let time = 0;
  const commands = [];
  const d = new Duel({ mode: "practice", hero: 0, rival: 1, emit() {} });
  const f = d.fighters[0];
  f.power = 100;
  const pad = createPad({
    now: () => time,
    hold: input => d.hold(input),
    press(key) {
      commands.push(key);
      return d.press(key);
    },
  });
  return {
    f, commands,
    touch: (type, ...points) => pad.touch(type, points, ...d.fighters),
    advance(ms) {
      time += ms;
      pad.settle(f);
      d.update(ms / 1000);
    },
  };
}

test("摇杆右边缘优先向前走，闪避按钮本体仍可点击", () => {
  const { touch, f, commands } = controls();
  touch("start", point(0, "stick", 90, 15));
  assert.equal(f.pad.right, true);
  touch("end", { id: 0 });
  assert.deepEqual(commands, []);
  touch("start", point(0, "evade", -42));
  assert.deepEqual(commands, ["evade"]);
});

test("轻拨可以移动和反向，中心抖动不误触，松开移动手指不打断另一手", () => {
  const { touch, f, commands } = controls();
  touch("start", point(0, "stick", 9, 6));
  assert.equal(f.lastDir, 5);
  touch("move", point(0, "stick", 14, 2));
  assert.equal(f.pad.right, true);
  touch("move", point(0, "stick", -14, 3));
  assert.equal(f.pad.left, true);
  touch("start", point(1, "punch"));
  touch("end", { id: 0 });
  assert.equal(f.pad.left, false);
  assert.equal(f.pad.punch, true);
  touch("start", point(0, "stick", 42));
  touch("cancel");
  assert.equal(f.pad.right, false);
  assert.equal(f.pad.punch, false);
  assert.deepEqual(commands, ["punch", "stickCancel"]);
});

test("短距离正摇和反摇能衔接出招，经过中心则不补斜向", () => {
  for (const side of [1, -1]) {
    for (const neutral of [false, true]) {
      const { touch, f } = controls();
      touch("start", point(0, "stick", 0, 31));
      if (neutral) touch("move", point(0, "stick"));
      touch("move", point(0, "stick", side * 29));
      touch("start", point(1, "punch"));
      assert.equal(f.motionCode, neutral ? -1 : side === 1 ? 0 : 3);
    }
  }
});

test("快速滑到技能键边缘抬手也能出招，系统取消不会补发", () => {
  for (const [type, end] of [["end", point(0, "skill", 0, 45)], ["end", { id: 0 }], ["cancel", { id: 0 }]]) {
    const { touch, commands } = controls();
    touch("start", point(0, "punch"));
    touch("move", point(0, "skill", 0, 45));
    touch(type, end);
    assert.deepEqual(commands, type === "end" ? ["punch", "skill"] : ["punch"]);
  }
  const { touch, commands } = controls();
  touch("start", point(0, "punch"));
  touch("end", point(0, "super", -50));
  assert.deepEqual(commands, ["punch"]);
});

test("从踢横滑经过技能到防不会误放技，停留会在模拟更新前确认且只触发一次", () => {
  for (const pause of [false, true]) {
    const { touch, commands, advance } = controls();
    touch("start", point(0, "kick"));
    touch("move", point(0, "skill", 0, 25));
    if (pause) {
      advance(100);
      assert.deepEqual(commands, ["kick", "skill"]);
    }
    touch("move", point(0, "guard"));
    touch("end", { id: 0 });
    advance(100);
    assert.deepEqual(commands, pause ? ["kick", "skill"] : ["kick"]);
  }
});

test("双指同帧按防加拳时不依赖事件顺序，松开防后仍保持按拳", () => {
  const { touch, commands, f } = controls();
  touch("start", point(1, "punch"), point(0, "guard"));
  assert.deepEqual(commands, ["grip"]);
  touch("end", { id: 0 });
  assert.equal(f.pad.guard, false);
  assert.equal(f.pad.punch, true);
});

test("16 位角色左右换边后的五种搓招和五种防守示范都能用实战摇杆完成", () => {
  for (const [hero, name] of people.entries()) {
    const names = [moves[hero][0], Duel.variants[hero].name, Duel.routes[hero].rush, Duel.routes[hero].air, moves[hero][1]];
    for (const lesson of [gesture, defense]) for (const flip of [false, true]) for (let r = 0; r < 5; r++) {
      let state, frame = 0;
      const d = new Duel({ mode: "practice", hero, rival: (hero + 1) % people.length, emit: e => lesson.notice(state, e) });
      d.fighters[0].power = d.fighters[1].power = 100;
      d.dummy = "idle";
      const pad = createPad({
        now: () => frame * 1000 / 120,
        press(k) {
          if (lesson === gesture) gesture.press(state, k);
          else defense.read(state, k, true);
          return d.press(k);
        },
        hold(p) {
          if (lesson === defense) defense.read(state, "guard", !!p.guard);
          d.hold(p);
          if (lesson === gesture) gesture.observe(state);
        },
      });
      state = lesson === gesture
        ? gesture.begin(d, pad, hero, r, true, false, flip, 0, names[r], hand(hero), [])
        : defense.begin(d, pad, r, true, false, flip, 0, hand(hero), []);
      while (frame++ < 800 && !state.done) {
        pad.settle(d.fighters[0]);
        lesson.tick(state, 1 / 120);
      }
      assert.ok(state.ok, [name, r, flip, state.tip || state.msg].join("/"));
    }
  }
});

test("蹲拳转向前滑技时先更新摇杆，系统调换双指顺序也不会吞掉技能", () => {
  for (const reversed of [false, true]) {
    const { touch, advance, f } = controls();
    touch("start", point(0, "stick", 0, 75), point(1, "punch"));
    advance(30);
    const moves = [point(0, "stick", 75), point(1, "skill")];
    touch("move", ...(reversed ? moves.reverse() : moves));
    assert.equal(f.queue[0]?.key, "skill");
    assert.equal(f.queue[0].low, false);
  }
});
