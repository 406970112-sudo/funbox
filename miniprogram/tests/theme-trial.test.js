const test = require("node:test");
const assert = require("node:assert/strict");
const theme = require("../utils/theme");
const { createTabPage } = require("../utils/tab-page");

function setup(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const storage = new Map();
  const toasts = [];
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    showToast: ({ title }) => toasts.push(title),
    setNavigationBarTitle() {},
  };
  t.after(() => {
    theme.resetThemeMemoryForTest();
    delete global.wx;
  });
  return { storage, toasts };
}

test("预览跟随系统和未解锁主题不会更改偏好、权限或进行中的试用", t => {
  const { storage } = setup(t);
  theme.setServerThemeCache({ defaultTheme: "winter", revision: 2 });
  theme.setUserThemeChoice("default");
  assert.equal(theme.startThemeTrial("mid-autumn"), true);
  const original = theme.getThemeState();
  const saved = [...storage];
  const changes = [];
  theme.watchTheme(state => changes.push(state.trialId));
  assert.equal(original.trialUntil, Date.now() + 60000);
  assert.equal(theme.getThemePreview("auto").effectiveTheme, "winter");
  assert.equal(theme.getThemePreview("missing").effectiveTheme, "winter");
  assert.equal(theme.getThemePreview("role-giyu").roleTheme.id, "role-giyu");
  assert.equal(theme.getThemePreview("lantern").festivalId, "lantern");
  assert.equal(theme.getThemePreview("lantern").trialUntil, 0);
  assert.equal(theme.setUserThemeChoice("lantern"), "default");
  assert.deepEqual(theme.getThemeState(), original);
  assert.deepEqual(changes, ["mid-autumn"]);
  assert.deepEqual([...storage], saved);
});

test("倒计时按截止时间对齐秒数，停止后不再更新", t => {
  setup(t);
  const values = [];
  const tick = seconds => values.push(seconds);
  theme.watchTrialSeconds(Date.now() + 1499, tick);
  t.mock.timers.tick(498);
  assert.deepEqual(values, [2]);
  t.mock.timers.tick(1);
  t.mock.timers.tick(1000);
  assert.deepEqual(values, [2, 1, 0]);
  const stop = theme.watchTrialSeconds(Date.now() + 5000, tick);
  stop();
  t.mock.timers.tick(5000);
  assert.deepEqual(values, [2, 1, 0, 5]);
});

test("三个标签共用试用时钟，离开页面暂停刷新，提前恢复时仅提示一次", t => {
  const { toasts } = setup(t);
  theme.setUserThemeChoice("winter");
  const page = createTabPage(0);
  page.setData = patch => Object.assign(page.data, patch);
  page.getTabBar = () => null;
  page.onLoad();
  page.onShow();
  page.onHide();
  theme.startThemeTrial("mid-autumn");
  page.onShow();
  assert.equal(page.data.trialSeconds, 60);
  page.selectTab(1);
  t.mock.timers.tick(1200);
  assert.equal(page.data.trialSeconds, 59);
  page.selectTab(2);
  page.onHide();
  t.mock.timers.tick(15000);
  assert.equal(page.data.trialSeconds, 59);
  page.onShow();
  assert.equal(page.data.trialSeconds, 44);
  t.mock.timers.tick(800);
  assert.equal(page.data.trialSeconds, 43);
  page.restoreTheme();
  assert.equal(theme.endThemeTrial(), false);
  assert.equal(theme.getThemeState().trialUntil, 0);
  assert.equal(page.data.trialId, "");
  assert.equal(page.data.trialSeconds, 0);
  assert.equal(page.data.isWinter, true);
  t.mock.timers.tick(60000);
  assert.deepEqual(toasts, ["已恢复原主题"]);
  page.onHide();
  theme.startThemeTrial("lantern");
  t.mock.timers.tick(5000);
  page.onShow();
  assert.equal(page.data.trialId, "lantern");
  assert.equal(page.data.trialSeconds, 55);
  page.onUnload();
  t.mock.timers.tick(60000);
  assert.equal(page.data.trialSeconds, 55);
  assert.equal(theme.getThemeState().trialUntil, 0);
  assert.equal(theme.getThemeState().effectiveTheme, "winter");
});
