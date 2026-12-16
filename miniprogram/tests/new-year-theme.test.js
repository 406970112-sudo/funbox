const test = require("node:test");
const assert = require("node:assert/strict");
const theme = require("../utils/theme");

test("new year effects scale with motion, suspend on hide and resume on show", t => {
  let def;
  global.Component = input => { def = input; };
  t.after(() => { delete global.Component; });
  require("../components/fb-new-year/index");
  const instance = {
    data: { ...def.data, motion: "full" },
    setData(patch) { Object.assign(this.data, patch); },
  };
  def.lifetimes.attached.call(instance);
  const full = instance.data.particles;
  assert.equal(full.length, 32);
  assert.deepEqual(new Set(full.map(p => p.kind)), new Set(["foil", "petal", "star"]));
  def.pageLifetimes.hide.call(instance);
  assert.equal(instance.data.paused, true);
  def.observers.motion.call(instance, "light");
  assert.equal(instance.data.particles.length, 10);
  def.pageLifetimes.show.call(instance);
  assert.equal(instance.data.paused, false);
  def.observers.motion.call(instance, "off");
  assert.deepEqual(instance.data.particles, []);
  def.observers.motion.call(instance, "full");
  assert.deepEqual(instance.data.particles, full);
});

test("an admin's saved new year choice is restored only after reauthorization", async t => {
  const storage = new Map([["accessToken", "session"]]);
  global.wx = {
    request: req => req.success({ statusCode: 200, data: {
      theme: { defaultTheme: "winter", revision: 3 }, festivalAdminId: "admin",
    } }),
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
  };
  t.after(() => {
    theme.resetThemeMemoryForTest();
    delete global.wx;
  });
  await theme.refreshServerTheme();
  theme.setUserThemeChoice("new-year");
  theme.resetThemeMemoryForTest();
  assert.equal(theme.getThemeState().effectiveTheme, "winter");
  await theme.refreshServerTheme();
  const page = {
    data: theme.getInitialPageThemeData(),
    setData(patch) { Object.assign(this.data, patch); },
  };
  const binding = theme.bindPageTheme(page, { persistent: true, refresh: false });
  assert.equal(page.data.themeClass, "theme-new-year");
  assert.equal(page.data.isWinter, false);
  theme.setUserThemeChoice("auto");
  assert.equal(page.data.themeClass, "theme-winter");
  assert.equal(page.data.isWinter, true);
  theme.setServerThemeCache({ defaultTheme: "new-year", revision: 4 });
  assert.equal(page.data.themeClass, "theme-new-year");
  assert.equal(page.data.themeSummaryLabel, "跟随系统（喜羊迎春）");
  assert.equal(page.data.isWinter, false);
  theme.setUserThemeChoice("default");
  assert.equal(page.data.themeClass, "");
  assert.equal(page.data.isWinter, false);
  binding.stop();
});
