const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadHaptics({ reduced = false, withVibrate = true } = {}) {
  const calls = [];
  const timers = [];
  const moduleObj = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../utils/haptics.js"), "utf8"), {
    module: moduleObj,
    exports: moduleObj.exports,
    require: () => ({ getInteractionPreferences: () => ({ haptics: !reduced }) }),
    wx: withVibrate ? { vibrateShort: (opts) => calls.push(opts.type) } : {},
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
  });
  return { haptics: moduleObj.exports, calls, timers };
}

function loadComponent(relPath, { reduced = false } = {}) {
  let definition;
  const timers = [];
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, relPath), "utf8"), {
    require: () => ({ shouldCelebrate: () => !reduced, getInteractionPreferences: () => ({ motion: reduced ? "light" : "full" }) }),
    Component: (def) => { definition = def; },
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms, cleared: false });
      return timers.length;
    },
    clearTimeout: (id) => {
      if (timers[id - 1]) timers[id - 1].cleared = true;
    },
  });
  const instance = {
    properties: Object.fromEntries(
      Object.entries(definition.properties || {}).map(([k, v]) => [k, v.value]),
    ),
    data: { ...(definition.data || {}) },
    setData(patch) { Object.assign(this.data, patch); },
    ...definition.methods,
    _observers: definition.observers || {},
    _lifetimes: definition.lifetimes || {},
  };
  return { instance, timers };
}

test("haptics uses the configured vibration preference and supports devices without vibration", () => {
  const enabled = loadHaptics({ reduced: false, withVibrate: true });
  enabled.haptics.tapLight();
  enabled.haptics.tapMedium();
  enabled.haptics.notifyWarn();
  assert.deepEqual(enabled.calls, ["light", "medium", "heavy"]);

  enabled.haptics.notifySuccess();
  assert.deepEqual(enabled.calls, ["light", "medium", "heavy", "light"]);
  assert.equal(enabled.timers.length, 1);
  enabled.timers[0].fn();
  assert.deepEqual(enabled.calls, ["light", "medium", "heavy", "light", "medium"]);

  const muted = loadHaptics({ reduced: true, withVibrate: true });
  muted.haptics.tapLight();
  muted.haptics.tapMedium();
  muted.haptics.notifySuccess();
  muted.haptics.notifyWarn();
  assert.deepEqual(muted.calls, []);
  assert.equal(muted.timers.length, 0);

  const unsupported = loadHaptics({ reduced: false, withVibrate: false });
  assert.doesNotThrow(() => {
    unsupported.haptics.tapLight();
    unsupported.haptics.notifySuccess();
  });
});

test("app.json registers global fb-toast and fb-confetti components with all files present", () => {
  const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../app.json"), "utf8"));
  assert.equal(appJson.usingComponents["fb-toast"], "/components/fb-toast/index");
  assert.equal(appJson.usingComponents["fb-confetti"], "/components/fb-confetti/index");

  for (const name of ["fb-toast", "fb-confetti"]) {
    for (const ext of [".json", ".js", ".wxml", ".wxss"]) {
      const target = path.resolve(__dirname, `../components/${name}/index${ext}`);
      assert.equal(fs.existsSync(target), true, `missing ${target}`);
    }
  }
});

test("fb-toast displays floating glass pill and auto-hides after duration", () => {
  const { instance, timers } = loadComponent("../components/fb-toast/index.js", { reduced: false });
  instance.properties.text = "已置顶到顶部";
  instance.properties.tone = "success";
  instance.properties.duration = 1600;
  instance._observers.nonce.call(instance, 1);

  assert.equal(instance.data.visible, true);
  assert.equal(instance.data.displayText, "已置顶到顶部");
  assert.equal(instance.data.displayTone, "success");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 1600);

  timers[0].fn();
  assert.equal(instance.data.visible, false);
});

test("fb-confetti bursts 20 particles when motion is enabled and stays silent when reduced", () => {
  const normal = loadComponent("../components/fb-confetti/index.js", { reduced: false });
  normal.instance._observers.trigger.call(normal.instance, 12345);
  assert.equal(normal.instance.data.active, true);
  assert.equal(normal.instance.data.pieces.length, 20);
  normal.timers[0].fn();
  assert.equal(normal.instance.data.active, false);
  assert.equal(normal.instance.data.pieces.length, 0);

  normal.instance.properties.gold = true;
  normal.instance._observers.trigger.call(normal.instance, 12346);
  assert.match(normal.instance.data.pieces[0].style, /background:#ffdf6b/);

  const reduced = loadComponent("../components/fb-confetti/index.js", { reduced: true });
  reduced.instance._observers.trigger.call(reduced.instance, 12345);
  assert.equal(reduced.instance.data.active, false);
  assert.equal(reduced.instance.data.pieces.length, 0);
});

test("resetting an anchored preview clears the old burst without cancelling full-screen celebrations", () => {
  for (const anchored of [true, false]) {
    const { instance, timers } = loadComponent("../components/fb-confetti/index.js");
    instance.properties.anchored = anchored;
    instance._observers.trigger.call(instance, 1);
    instance._observers.trigger.call(instance, 0);
    assert.equal(instance.data.active, !anchored);
    assert.equal(timers[0].cleared, anchored);
    instance._observers.trigger.call(instance, 1);
    assert.equal(instance.data.pieces.length, 20);
  }
});
