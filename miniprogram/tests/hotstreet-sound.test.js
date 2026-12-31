const test = require("node:test");
const assert = require("node:assert/strict");
const sound = require("../packages/hotstreet/core/sound");
const { Duel } = require("../packages/hotstreet/core/combat");

function device(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const buffers = [], played = [];
  global.wx = {
    createWebAudioContext: () => ({
      sampleRate: 48000, state: "running", currentTime: 0,
      createGain: () => ({
        connect() {},
        gain: { cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} },
      }),
      createBuffer(_, length) {
        const data = new Float32Array(length);
        if (length > 4) buffers.push(data);
        return { getChannelData: () => data };
      },
      createBufferSource: () => ({
        connect() {}, disconnect() {},
        start() {
          const data = this.buffer.getChannelData(0);
          if (data.length > 4) played.push(data);
          this.onended();
        },
      }),
      close() { this.state = "closed"; },
    }),
  };
  t.after(() => { sound.close(); delete global.wx; });
  return { buffers, played, tick: () => t.mock.timers.tick(1) };
}

test("加载中分次预热双方拳、踢和技能，首次出手和命中直接复用，不提前播放", t => {
  const { buffers, played, tick } = device(t);
  sound.unlock();
  sound.prewarm([0, 1], Duel);
  assert.equal(buffers.length, 0);
  for (let i = 0; i < 500; i++) {
    const before = buffers.length;
    tick();
    assert.ok(buffers.length - before <= 1);
  }
  sound.stopWarm();
  assert.equal(played.length, 0);
  const count = buffers.length;
  assert.ok(count > 0);
  for (const hero of [0, 1]) {
    for (const key of ["punch", "kick", "skill"]) {
      const duel = new Duel({ mode: "practice", hero, rival: hero ^ 1, emit(e) {
        if (e.type === "whiff" || e.type === "hit") sound.play(e, hero);
      } });
      duel.fighters[0].x = 580;
      duel.fighters[1].x = 705;
      const before = played.length;
      duel.hold({ [key]: true });
      duel.press(key);
      duel.update(1);
      assert.ok(played.length >= before + 2);
      assert.equal(buffers.length, count, hero + "/" + key);
    }
  }
});

test("开打、静音及离开均终止预热，未完成的音效按需合成后可重复播放", t => {
  const { buffers, played, tick } = device(t);
  for (const stop of [() => sound.stopWarm(), () => sound.enable(false), () => sound.close()]) {
    sound.enable(true);
    sound.prewarm([2, 3], Duel);
    stop();
    for (let i = 0; i < 100; i++) tick();
    assert.equal(buffers.length, 0);
  }
  sound.unlock();
  sound.play({ type: "hit", stroke: 0 }, 2);
  sound.play({ type: "hit", stroke: 0 }, 2);
  assert.equal(buffers.length, 1);
  assert.equal(played.length, 2);
  assert.equal(played[0], played[1]);
});

test("静音开局再开启声音，下一击无需再次触摸就能播放", t => {
  const { played } = device(t);
  sound.enable(false);
  sound.play({ type: "hit", stroke: 0 });
  assert.equal(played.length, 0);
  sound.enable(true);
  sound.play({ type: "hit", stroke: 0 });
  assert.equal(played.length, 1);
});
