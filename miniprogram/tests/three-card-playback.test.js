const test = require("node:test");
const assert = require("node:assert/strict");
const { VoicePlayer } = require("../packages/three-card/table/voice-media");

// Each half-cycle alternates between the positive and negative μ-law code.
const tone = code => Uint8Array.from({ length: 1024 }, (_, i) => i % 32 < 16 ? code : code ^ 128);
const peak = samples => Math.max(...samples.map(Math.abs));

function mount(t, nativeMixer = true) {
  t.mock.timers.enable({ apis: ["Date"], now: 10000 });
  const contexts = [], played = [];
  global.wx = {
    createWebAudioContext() {
      const ctx = {
        currentTime: 2, state: "running", destination: {},
        close() { this.state = "closed"; },
        resume() { this.state = "running"; },
        createBuffer(_, length) {
          const samples = new Float32Array(length);
          if (nativeMixer) return { samples, copyToChannel: src => samples.set(src) };
          return { samples, getChannelData: () => samples };
        },
        createBufferSource() {
          return {
            connect(target) { this.target = target; },
            start(at) { this.at = at; played.push(this); },
            stop() { this.stopped = true; },
          };
        },
      };
      if (nativeMixer) ctx.createGain = () => ({ gain: { value: 1 }, connect(target) { this.target = target; } });
      contexts.push(ctx);
      return ctx;
    },
  };
  const player = new VoicePlayer();
  t.after(() => { player.close(); delete global.wx; });
  return { player, ctx: contexts[0], contexts, played, tick: ms => t.mock.timers.tick(ms) };
}

test("微弱人声按座位放大，停顿时的低电平底噪不随上一帧放大", t => {
  const { player, played } = mount(t);
  assert.equal(player.play(0, tone(234)), true); // 212/32768, just below the old sending threshold.
  assert.ok(peak(played[0].buffer.samples) > 0.05);
  assert.equal(player.play(0, tone(252)), false); // 24/32768
  assert.ok(peak(played[1].buffer.samples) < 0.001);
  assert.equal(player.play(1, tone(255)), false);
  assert.equal(peak(played[2].buffer.samples), 0);
});

test("同一段声音在开麦后得到补偿，手动调整语音音量不改动信号极性", t => {
  const { player, played, ctx } = mount(t);
  const voice = tone(210); // 812/32768
  const level = () => {
    ctx.currentTime += 0.064;
    player.play(0, voice);
    const samples = played.at(-1).buffer.samples;
    assert.ok(samples[1023] < 0 && samples[1000] > 0);
    return Math.abs(samples[1023]);
  };
  const normal = level();
  player.setMicActive(true);
  const open = level();
  assert.ok(open > normal * 1.2);
  player.setVolume(0.5);
  assert.ok(level() < open * 0.6);
  player.setVolume(2);
  assert.ok(level() > open * 1.7);
  player.setMicActive(false);
  player.setVolume(1);
  assert.ok(Math.abs(level() - normal) < 0.01);
});

test("轻声后突然变响的样本不会溢出，下一位轻声说话的玩家仍能听清", t => {
  const { player, played } = mount(t);
  player.play(0, tone(234));
  player.play(0, tone(128));
  player.play(1, tone(234));
  const loud = peak(played[1].buffer.samples);
  assert.ok(loud > 0.4 && loud < 0.95);
  assert.ok(peak(played[2].buffer.samples) > 0.05);
});

test("同一人从正常变为轻声时，增益逐步恢复，避免句尾忽然放大", t => {
  const { player, played, ctx } = mount(t);
  player.play(0, tone(174));
  const quiet = () => {
    ctx.currentTime += 0.064;
    player.play(0, tone(234));
    return peak(played.at(-1).buffer.samples);
  };
  const first = quiet();
  const next = quiet();
  for (let i = 0; i < 12; i++) quiet();
  assert.ok(first < next && next < quiet());
  assert.ok(quiet() > 0.05);
});

for (const nativeMixer of [true, false]) {
  test(`七人同相发言时预留混音余量，单人恢复正常音量（${nativeMixer ? "增益节点" : "兼容播放"}）`, t => {
    const { player, played, ctx } = mount(t, nativeMixer);
    for (let seat = 0; seat < 7; seat++) player.play(seat, tone(129));
    const levels = played.map(p => peak(p.buffer.samples) * (p.target.gain?.value ?? 1));
    assert.ok(levels.every(n => n > 0.05));
    assert.ok(levels.reduce((sum, n) => sum + n, 0) < 1);
    for (let seat = 1; seat < 7; seat++) player.silence(seat);
    ctx.currentTime += 0.2;
    player.play(0, tone(129));
    const solo = played.at(-1);
    assert.ok(peak(solo.buffer.samples) * (solo.target.gain?.value ?? 1) > 0.45);
  });
}

test("兼容播放器不会把同一个人下一帧当成第二个说话者压低音量", t => {
  const { player, played, ctx } = mount(t, false);
  for (let i = 0; i < 8; i++) {
    player.play(0, tone(129));
    ctx.currentTime += 0.064;
  }
  const levels = played.map(p => Math.abs(p.buffer.samples.at(-1)));
  assert.ok(Math.max(...levels) - Math.min(...levels) < 0.01);
});

test("开闭麦时恢复被录音暂停的 Web Audio，静音后不能重播旧队列", t => {
  const { player, ctx, played } = mount(t);
  for (const active of [true, false]) {
    player.play(1, tone(234));
    ctx.state = "suspended";
    player.setMicActive(active);
    assert.equal(ctx.state, "running");
    assert.ok(played.at(-1).stopped);
    player.play(1, tone(234));
    assert.ok(played.at(-1).at < ctx.currentTime + 0.1);
    player.silence(1);
  }
});

test("系统拒绝恢复时不积压音频，重新创建播放器有频率限制，退出后不再恢复", t => {
  const { player, ctx, contexts, played, tick } = mount(t);
  ctx.state = "suspended";
  ctx.resume = () => Promise.reject(Error("interrupted"));
  for (let i = 0; i < 5; i++) {
    player.play(0, tone(234));
    tick(64);
  }
  assert.equal(played.length, 0);
  tick(1000);
  player.play(0, tone(234));
  assert.equal(ctx.state, "closed");
  assert.equal(played.length, 1);
  contexts[1].state = "suspended";
  contexts[1].resume = () => { throw Error("busy"); };
  for (let i = 0; i < 15; i++) {
    player.play(0, tone(234));
    tick(64);
  }
  assert.equal(contexts.length, 2);
  player.close();
  tick(5000);
  player.resume();
  player.play(0, tone(234));
  assert.equal(contexts.length, 2);
  assert.equal(played.length, 1);
});

test("播放器标记运行但时钟停滞时仍能恢复收听，不再永久丢包", t => {
  const { player, ctx, contexts, tick, played } = mount(t);
  for (let i = 0; i < 24; i++) {
    player.play(0, tone(234));
    tick(64);
  }
  assert.equal(contexts.length, 2);
  assert.equal(ctx.state, "closed");
  assert.equal(played[0].stopped, true);
  assert.ok(!played.at(-1).stopped);
});
