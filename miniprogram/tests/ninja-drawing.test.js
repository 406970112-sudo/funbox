const test = require("node:test");
const assert = require("node:assert/strict");
const { drawEffects, palettes } = require("../components/fb-ninja-effects/draw");

const keys = [
  "naruto", "sasuke", "sakura", "kakashi", "itachi", "gaara",
  "minato", "jiraiya", "madara", "obito", "pain", "hinata",
];
const sizes = { sky: [375, 650], hero: [343, 86], profile: [343, 91], picker: [343, 108] };

// 只提供矢量画笔，记录每次绘制的参数、透明度和合成模式，不依赖图片或宿主环境。
function frame(options = {}, now = 3000, ellipse = true) {
  const calls = [], stack = [], gradients = [];
  const initial = {
    globalAlpha: 1, globalCompositeOperation: "source-over", lineCap: "butt",
    lineJoin: "miter", lineWidth: 1, fillStyle: "#000", strokeStyle: "#000",
  };
  const ctx = {
    ...initial,
    save() {
      stack.push(Object.fromEntries(Object.keys(initial).map(name => [name, this[name]])));
    },
    restore() {
      assert.ok(stack.length, "画布状态栈不平衡");
      Object.assign(this, stack.pop());
    },
  };
  const commands = [
    "clearRect", "fillRect", "beginPath", "moveTo", "lineTo", "closePath", "arc", "stroke",
    "quadraticCurveTo", "bezierCurveTo", "translate", "rotate", "scale", "fill",
  ];
  if (ellipse) commands.push("ellipse");
  for (const name of commands) {
    ctx[name] = (...args) => {
      assert.ok(args.every(Number.isFinite), name);
      assert.ok(ctx.globalAlpha >= 0 && ctx.globalAlpha <= 1);
      calls.push({ name, args, alpha: ctx.globalAlpha, composite: ctx.globalCompositeOperation });
    };
  }
  for (const name of ["createLinearGradient", "createRadialGradient"]) {
    ctx[name] = (...args) => {
      assert.ok(args.every(Number.isFinite));
      const stops = [];
      gradients.push({ name, args, stops });
      return {
        addColorStop(offset, color) {
          assert.ok(offset >= 0 && offset <= 1);
          assert.match(color, /^(?:#[a-f0-9]{6}|rgba\([\d.,]+\))$/i);
          stops.push([offset, color]);
        },
      };
    };
  }
  const mode = options.mode || "sky";
  const [W, H] = sizes[mode];
  const stage = { ctx, key: "pain", mode, W, H, seed: 11, light: false, zones: [], started: 0, ...options };
  drawEffects(Object.freeze(stage), now);
  assert.equal(stack.length, 0);
  for (const [name, value] of Object.entries(initial)) assert.equal(ctx[name], value, name);
  return { calls, gradients };
}

test("十二款环境点缀独立绘制，四种画布的首帧和常驻帧都可用", () => {
  assert.deepEqual(Object.keys(palettes).sort(), [...keys].sort());
  assert.equal(new Set(Object.values(palettes).map(colors => colors.join())).size, keys.length);
  for (const key of keys) {
    for (const [mode, [W, H]] of Object.entries(sizes)) {
      for (const light of [false, true]) {
        const opts = { key, mode, light };
        const first = frame(opts, 0);
        assert.deepEqual(first.calls[0].args, [-1, -1, W + 2, H + 2]);
        assert.equal(first.calls[0].name, "clearRect");
        assert.ok(first.calls.some(op => op.name === "fill" || op.name === "stroke"), key + " " + mode);
        const idle = frame(opts, 3000);
        assert.ok(idle.calls.some(op => op.name === "fill" || op.name === "stroke"));
        assert.notDeepEqual(idle.calls, frame(opts, 3600).calls);
      }
    }
  }
});

test("页面按初雪三层分配 30 / 14 组粒子，轻量减速，火星、砂尘和旋涡保留升降方向", () => {
  const dots = (options, now) => frame(options, now).calls.filter(op => op.name === "arc");
  for (const light of [false, true]) {
    // 雨景远层是双色点，中、近层各有一条雨线和一个水珠。
    const { calls } = frame({ key: "pain", light });
    const rain = calls.filter(op => op.name === "stroke").length;
    const far = (calls.filter(op => op.name === "arc").length - rain) / 2;
    assert.equal(far, light ? 9 : 15);
    assert.equal(far + rain, light ? 14 : 30);
    const first = dots({ light }, 3000)[0].args[1];
    const next = dots({ light }, 3300)[0].args[1];
    const expected = .3 * (light ? .72 : 1) * (sizes.sky[1] + 34) / 13;
    assert.ok(Math.abs(next - first - expected) < 1e-8);
  }
  for (const key of keys) {
    const before = dots({ key }, 3000), after = dots({ key }, 3300);
    for (let i = 0; i < 3; i++) {
      const rising = key === "madara" || (key === "minato" && i % 2 === 0) ||
        (key === "gaara" && i % 3 !== 1) || (key === "obito" && i % 2 === 1);
      assert.equal(after[i * 2].args[1] < before[i * 2].args[1], rising, key + " " + i);
    }
  }
});

test("同一时刻的轨迹可重现，入场增强在 1650 毫秒后退去", () => {
  for (const mode of Object.keys(sizes)) {
    for (const light of [false, true]) {
      const opts = { key: "minato", mode, light };
      const normal = frame(opts);
      assert.deepEqual(frame({ ...opts, started: 1350 }), normal);
      assert.notDeepEqual(frame({ ...opts, started: 2604 }), normal);
      assert.notDeepEqual(frame({ ...opts, seed: 64 }), normal);
    }
  }
});

test("页面粒子接近文字逐渐消隐，完全遮挡时只清理画布", () => {
  const firstDot = zones => {
    const { calls } = frame({ zones });
    const [x, y, radius] = calls.find(op => op.name === "arc").args;
    return { x, y, radius, alpha: calls.find(op => op.name === "fill").alpha };
  };
  const { x, y, radius, alpha } = firstDot([]);
  const edge = x + radius * 1.45 + 3.5;
  const faded = firstDot([[edge, y - 1, edge + 3, y + 1]]);
  assert.equal(faded.x, x);
  assert.ok(Math.abs(faded.alpha - alpha / 2) < 1e-8);
  const zones = Object.freeze([Object.freeze([-20, -20, 395, 670])]);
  for (const key of keys) assert.deepEqual(frame({ key, zones }).calls.map(op => op.name), ["clearRect"]);
});

test("局部画布使用各自的渐变边界，额外避让区只从动效层挖空", () => {
  for (const [mode, start, end] of [["hero", .231, .565], ["profile", .766, 1], ["picker", .34, .72]]) {
    const opts = { key: "madara", mode };
    const { gradients, calls } = frame(opts);
    const mask = gradients.at(-1);
    assert.deepEqual(mask.args, [0, 0, 343, 0]);
    assert.equal(mask.stops[1][0], start);
    assert.equal(mask.stops.at(-1)[0], end);
    assert.equal(calls.at(-1).composite, "destination-in");
    const zones = [[30, 10, 66, 37], [100, 20, 115, 40]];
    const clipped = frame({ ...opts, zones }).calls;
    assert.deepEqual(clipped.slice(0, -2), calls);
    assert.deepEqual(clipped.filter(op => op.composite === "destination-out").map(op => op.args),
      [[29, 9, 38, 29], [99, 19, 17, 22]]);
  }
});

test("没有 ellipse 的画布使用缩放圆弧，切回其他主题时不残留点缀", () => {
  for (const key of ["naruto", "jiraiya", "pain"]) {
    const opts = { key, mode: "hero" };
    const normal = frame(opts).calls;
    const fallback = frame(opts, 3000, false).calls;
    const ellipses = normal.filter(op => op.name === "ellipse");
    assert.ok(ellipses.length);
    assert.deepEqual(fallback.filter(op => op.name === "arc" && op.args[0] === 0 && op.args[1] === 0).map(op => op.args),
      ellipses.map(({ args }) => [0, 0, args[2], args[5], args[6]]));
  }
  for (const key of ["default", "tanjiro", "toString", ""]) {
    assert.deepEqual(frame({ key }).calls.map(op => op.name), ["clearRect"]);
  }
  assert.deepEqual(frame({ W: 0 }).calls, []);
});
