const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const access = require("../miniprogram/utils/access");
const seed = require("../miniprogram/config/asset-seed");
const dir = path.join(__dirname, "../miniprogram/pages/discover");
const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
const hasJoker = rows => rows.some(row => row.id === "joker");

function mount(t, options = { stay: "1" }, saved = {}, failed = false) {
  const calls = [], notices = [], colors = [];
  let page;
  global.wx = {
    getStorageSync: key => saved[key], setStorageSync: (key, value) => { saved[key] = value; },
    showToast: ({ title }) => notices.push(title), pageScrollTo() {},
    setNavigationBarColor: patch => colors.push(patch),
    navigateTo({ url, success, fail }) {
      calls.push(url);
      if (failed) { failed = false; fail(); } else success();
    },
  };
  global.Page = def => { page = { ...def, setData(patch) { Object.assign(this.data, patch); } }; };
  const file = require.resolve(path.join(dir, "index"));
  delete require.cache[file];
  require(file);
  page.onLoad(options);
  page.onShow();
  page.onReady();
  t.after(() => {
    page.onUnload();
    delete global.Page;
    delete global.wx;
    delete require.cache[file];
  });
  return { page, calls, notices, colors };
}

test("启动自动进一次，原生返回留在发现，重复点按与最近使用", t => {
  const { page, calls } = mount(t, {});
  assert.deepEqual(calls, ["/packages/joker/index?placement=discover"]);
  page.enter("discover");
  assert.equal(calls.length, 1);
  page.onShow();
  assert.equal(page.data.selected, 1);
  assert.equal(page.data.recent[0].id, "joker");
  assert.equal(page.data.recent.length, 4);
  page.openTool(event({ id: "joker", place: "recent" }));
  assert.equal(calls[1], "/packages/joker/index?placement=recent");
  page.onShow();
  page.switchTab(event({ index: 0 }));
  for (let i = 0; i < 4; i++) {
    page.customize(event({}, String(i)));
    assert.equal(page.data.home[i].id, "joker");
    assert.equal(page.data.home.length, 4);
  }
  page.openTool(event({ id: "joker", place: "home" }));
  assert.equal(calls[2], "/packages/joker/index?placement=home");
});

test("stay=1 留在发现，支持分类、提示词、空态、清除、失败重试", t => {
  const { page, calls } = mount(t, { stay: "1" }, {}, true);
  assert.equal(calls.length, 0);
  assert.equal(hasJoker(page.data.recent), false);
  page.selectCategory(event({ index: 1 }));
  assert.equal(page.data.results.length, 0);
  page.selectCategory(event({ index: 3 }));
  assert.ok(hasJoker(page.data.results));
  page.search(event({}, "纸飞机"));
  assert.deepEqual(page.data.results, []);
  page.clearSearch(event({ hint: "扑克" }));
  assert.ok(hasJoker(page.data.results));
  page.search(event({}, " JOKER "));
  assert.deepEqual(page.data.results.map(item => item.id), ["joker"]);
  page.clearSearch(event({}));
  assert.equal(page.data.query, "");
  page.enter("discover");
  assert.equal(page.data.retryPlace, "discover");
  assert.ok(!hasJoker(page.data.recent));
  page.retry();
  assert.equal(calls.length, 2);
  page.onShow();
  assert.ok(hasJoker(page.data.recent));
});

test("管理工作台有独立草稿，展示位置、开放对象、维护和总开关均对本机生效", t => {
  const { page, calls, notices } = mount(t, {}, {});
  page.onShow();
  page.switchTab(event({ index: 2 }));
  page.workbench();
  page.manage();
  page.toggle(event({ id: "enabled" }, false));
  page.close();
  assert.equal(access.settings().enabled, true);
  function edit(id, value) {
    page.manage();
    page.toggle(event({ id }, value));
    page.apply();
  }
  edit("home");
  assert.ok(!hasJoker(page.data.home));
  assert.ok(hasJoker(page.data.results));
  edit("discover");
  page.search(event({}, "小丑牌"));
  assert.ok(!hasJoker(page.data.results));
  assert.ok(hasJoker(page.data.recent));
  edit("recent");
  assert.ok(!hasJoker(page.data.recent));
  assert.equal(access.gate("share"), "");
  page.enter("discover");
  assert.match(notices.at(-1), /未对游客开放/);
  edit("discover");
  edit("guests", true);
  assert.ok(!hasJoker(page.data.results));
  assert.match(access.gate("share"), /未对游客开放/);
  edit("guests", false);
  edit("maintenance", true);
  assert.equal(page.data.results[0].maintenance, true);
  page.enter("discover");
  assert.match(notices.at(-1), /维护/);
  edit("enabled", false);
  assert.ok(!hasJoker(page.data.results));
  assert.equal(calls.length, 1);
});

function luminance(color) {
  const rgb = color.startsWith("#") ? color.slice(1).match(/../g).map(channel => parseInt(channel, 16)) : color.match(/\d+/g).map(Number);
  return rgb.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
    .reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
}
function contrast(fg, bg) {
  const a = luminance(fg) + .05, b = luminance(bg) + .05;
  return Math.max(a, b) / Math.min(a, b);
}

test("切换跟随系统及所有主题时入口、卡位、原生导航和色板变量保持有效", t => {
  const { page, colors } = mount(t, { stay: "1", theme: "role-giyu" });
  assert.equal(page.data.themeClass, "theme-role-giyu");
  page.search(event({}, "小丑牌"));
  const themes = page.data.themes;
  assert.equal(new Set(themes.map(t => t.id)).size, themes.length);
  assert.equal(themes.length, 67);
  for (const [i, choice] of themes.entries()) {
    page.theme(event({}, String(i)));
    assert.equal(page.data.themeClass, "theme-" + (choice.id === "auto" ? "default" : choice.id));
    assert.match(colors.at(-1).backgroundColor, /^#[a-f0-9]{6}$/i, choice.id);
    assert.equal(page.data.results[0].id, "joker");
    assert.equal(page.data.home[0].id, "joker");
    assert.ok(!choice.name.includes("undefined"));
    const vars = Object.fromEntries((page.data.roleStyle || page.data.festivalStyle).split(";").map(s => s.split(":")));
    // 首张卡片与搜索单卡沿用 battle-entry 的渐变，验证两个色标。
    const role = page.data.roleStyle;
    if (!role && !page.data.festivalStyle) continue;
    const ink = role ? "--role-ink" : "--fest-ink";
    const muted = role ? "--role-muted" : "--fest-muted";
    for (const bg of role ? ["--role-card", "--role-tint"] : ["--fest-mist", "--fest-rose"]) {
      assert.ok(contrast(vars[ink], vars[bg]) >= 4.5, choice.id);
      assert.ok(contrast(vars[muted], vars[bg]) >= 4.5, choice.id);
    }
  }
});

test("现有棋牌与底栏都在在线素材清单中，小丑牌用同一份可缩放原生图形", t => {
  const { page } = mount(t);
  const keys = ["brand/funbox-logo.png", "sichuan/entry.png", "three-card/pot.png",
    ...page.data.results.map(row => row.icon).filter(Boolean),
    ...page.data.list.flatMap(row => [row.iconPath, row.selectedIconPath])];
  for (const key of keys) assert.match(seed[key] || "", /^[a-f0-9]{40}$/, key);
  const view = fs.readFileSync(path.join(dir, "index.wxml"), "utf8");
  const style = fs.readFileSync(path.join(dir, "index.wxss"), "utf8");
  assert.match(view, /template is="joker-emblem"/);
  assert.match(view, /include src="\/custom-tab-bar\/index.wxml"/);
  assert.match(style, /\.recent-icon \.joker-mark \{ font-size: 56rpx/);
  assert.match(style, /\.discover-entry-art \.joker-mark \{ font-size: 96rpx/);
  assert.match(style, /:only-child \.joker-mark \{ font-size: 100rpx/);
});
