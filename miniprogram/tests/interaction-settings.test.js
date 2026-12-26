require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const prefs = require("../utils/ui-motion");
const haptics = require("../utils/haptics");
const theme = require("../utils/theme");
const { ROLE_THEMES } = require("../utils/role-themes");
const { defaults, validate } = require("../utils/template-contract");

function setup(t, storage = {}) {
  const calls = [], notices = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key,value) => { storage[key] = value; },
    vibrateShort: ({type}) => calls.push(type),
    showToast: ({title}) => notices.push(title),
  };
  theme.resetThemeMemoryForTest();
  t.after(() => { theme.resetThemeMemoryForTest(); delete global.wx; delete global.Page; });
  return { calls, notices };
}

function mount(t) {
  let page;
  global.Page = def => { page = { ...def, data: { ...def.data }, setData(patch) { Object.assign(this.data, patch); } }; };
  const file = require.resolve("../pages/interaction-settings/index");
  delete require.cache[file];
  require(file);
  page.onShow();
  t.after(() => page.onUnload());
  return page;
}

const tap = id => ({ currentTarget: { dataset: { id } } });
const toggle = (id, value) => ({ ...tap(id), detail: { value } });

test("legacy device settings are respected without overwriting local poker options", t => {
  const storage = { funboxMahjongReducedMotionV1: true, funboxPokerFeedback: { potMotion: false, vibrate: false } };
  setup(t,storage);
  assert.deepEqual(prefs.getInteractionPreferences(),{motion:"light",haptics:false,turnReminder:false,celebration:true});
  assert.equal(prefs.motionClass(),"motion-reduced motion-light");
  prefs.setReduceMotionEnabled(false);
  assert.equal(prefs.shouldCelebrate(),true);
  assert.equal(storage.funboxPokerFeedback.potMotion,false);
  assert.equal(prefs.getInteractionPreferences().haptics,false);
  prefs.setInteractionPreferences({motion:"off",haptics:true});
  assert.equal(prefs.motionClass(),"motion-reduced motion-off");
  assert.equal(prefs.shouldCelebrate(),false);
  assert.equal(prefs.setInteractionPreferences({motion:"invalid",turnReminder:"yes"}).motion,"off");
});

test("operation, turn reminder and celebration choices are independent", t => {
  const { calls } = setup(t);
  prefs.setInteractionPreferences({ motion: "full", haptics:false, turnReminder:true, celebration:false });
  haptics.tapLight();
  haptics.notifySuccess();
  haptics.remindTurn();
  assert.deepEqual(calls, ["light"]);
  assert.equal(prefs.shouldCelebrate(),false);
  prefs.setInteractionPreferences({motion:"off", haptics:true, turnReminder:false});
  haptics.remindTurn();
  haptics.tapMedium();
  assert.deepEqual(calls, ["light","medium"]);
});

test("guest settings page persists changes immediately and stays truthful when storage fails", t => {
  const {notices} = setup(t);
  const page = mount(t);
  page.selectLevel(tap("light"));
  page.toggleOption(toggle("haptics", false));
  page.onShow();
  assert.equal(page.data.selected,1);
  assert.equal(page.data.prefs.haptics,false);
  wx.setStorageSync = () => { throw new Error("storage full"); };
  page.selectLevel(tap("off"));
  assert.equal(page.data.selected,1);
  assert.match(notices[0],/未保存/);
});

test("轻量和关闭时暂停庆祝，忽略迟到的开关事件并保留上次选择", t => {
  setup(t);
  const page = mount(t);
  for (const enabled of [true, false]) {
    page.toggleOption(toggle("celebration", enabled));
    for (const level of ["light", "off"]) {
      page.selectLevel(tap(level));
      page.toggleOption(toggle("celebration", !enabled));
      assert.equal(prefs.getInteractionPreferences().celebration, enabled);
      assert.equal(page.data.prefs.celebration, enabled);
      assert.equal(prefs.shouldCelebrate(), false);
    }
    page.selectLevel(tap("full"));
    assert.equal(prefs.shouldCelebrate(), enabled);
  }
});

test("清单预览可一键重播，连续点按只触发一次，切档或离开会取消待播放的反馈", t => {
  const { calls } = setup(t);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = mount(t);
  page.preview();
  assert.equal(page.data.sampleDone, true);
  t.mock.timers.tick(100);
  page.preview();
  assert.equal(page.data.sampleDone, false);
  t.mock.timers.tick(100);
  page.preview();
  assert.equal(page.data.sampleDone, false);
  t.mock.timers.tick(100);
  assert.equal(page.data.sampleDone, true);
  t.mock.timers.tick(100);
  assert.deepEqual(calls, ["light", "medium", "light", "medium"]);
  page.preview();
  page.selectLevel(tap("off"));
  t.mock.timers.tick(500);
  assert.equal(page.data.sampleDone, false);
  page.preview();
  t.mock.timers.tick(100);
  page.preview();
  page.onHide();
  const before = calls.length;
  t.mock.timers.tick(500);
  assert.equal(calls.length, before);
  assert.equal(page.data.sampleDone, false);
});

test("跟随系统的摘要随后台更新，试用主题优先且不覆盖原选择", t => {
  setup(t);
  const page = mount(t);
  assert.equal(page.data.themeValue, "跟随系统 · 默认晴日");
  theme.setServerThemeCache({ defaultTheme: "winter", revision: 1 });
  assert.equal(page.data.themeValue, "跟随系统 · 冬日初雪");
  theme.setServerThemeCache({ defaultTheme: "mid-autumn", revision: 2 });
  assert.equal(page.data.themeValue, "跟随系统 · 桂香月满");
  for (const role of ROLE_THEMES) {
    assert.equal(theme.startThemeTrial(role.id), true);
    assert.equal(page.data.themeValue, role.name + "（试用中）");
    assert.equal(page.data.currentTheme.src, role.src);
    assert.equal(page.data.themeState.roleTheme.style, role.style);
  }
  assert.equal(theme.getUserThemeChoice(), "auto");
  theme.setUserThemeChoice("default");
  assert.equal(page.data.themeValue, "默认晴日");
  assert.equal(page.data.themeState.roleTheme, null);
});

test("旧版已发布的默认提示使用新版文案，保留运营自定义内容和隐藏设置", () => {
  const key = "account.preferences";
  const spec = structuredClone(defaults[key]);
  const example = spec.blocks.find(b => b.type === "example");
  const current = () => validate(key, spec).spec.blocks.find(b => b.type === "example");
  const hint = "设置自动保存在本机，游客和登录用户共用。";
  assert.equal(example.hint, hint);
  for (const previous of ["主题与交互偏好保存在本机。", "主题与交互偏好自动保存在本机，游客和登录用户共用；选择「跟随系统」时将自动同步系统默认主题。"]) {
    example.hint = previous;
    assert.equal(current().hint, hint);
  }
  example.hint = "仅此设备生效";
  example.showBlock = false;
  assert.deepEqual(current(), example);
});
