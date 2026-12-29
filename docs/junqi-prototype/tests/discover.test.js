const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const access = require("../miniprogram/pages/discover/access");
const themes = require("../miniprogram/pages/discover/themes");
const seed = require("../miniprogram/config/asset-seed");

let definition;
global.Page = page => { definition = page; };
require("../miniprogram/pages/discover/index");
delete global.Page;

const tap = dataset => ({ currentTarget: { dataset } });
const input = value => ({ detail: { value } });

function mount(options = {}, data = {}, fail = false) {
  const routes = [], notices = [];
  global.wx = {
    getStorageSync(key) { return data[key]; },
    setStorageSync(key, value) { data[key] = value; },
    navigateTo({ url, success, fail: refused }) {
      routes.push(url);
      if (fail) refused();
      else if (success) success();
    },
    showToast({ title }) { notices.push(title); },
    setNavigationBarColor() {}, setNavigationBarTitle() {}, navigateBack() {}, hideKeyboard() {},
  };
  const page = {
    ...definition, data: structuredClone(definition.data),
    setData(patch, callback) {
      Object.assign(this.data, patch);
      if (callback) callback();
    },
  };
  page.onLoad(options);
  page.onShow();
  page.onReady();
  return { page, data, routes, notices };
}

test("冷启动直达大厅一次，返回、搜索别名、空结果、最近使用和历史棋局", () => {
  const { page, routes, data } = mount();
  assert.deepEqual(routes, ["/packages/junqi/table/index?placement=discover"]);
  assert.equal(page.data.mounted, false);
  page.onShow();
  assert.ok(page.data.mounted && page.data.hasRecent);
  for (const value of ["军棋", "军旗", "陆战棋", "翻棋", "junqi"]) {
    page.onSearchInput(input(value));
    assert.deepEqual(page.data.sections[0].items.map(item => item.id), ["junqi"]);
  }
  page.onSearchInput(input("没有这项工具"));
  assert.equal(page.data.sections[0].items.length, 0);
  page.cancelSearch();
  page.openCard(tap({ placement: "recent" }));
  assert.match(routes.at(-1), /placement=recent$/);
  page.onShow();
  page.switchTab(tap({ index: 2 }));
  page.openCard(tap({ placement: "discover", history: true }));
  assert.match(routes.at(-1), /placement=discover&history=1$/);
  data["jq.practice"] = { moves: [] };
  page.onShow();
  page.switchTab(tap({ index: 0 }));
  assert.ok(page.data.resume);
  page.openCard(tap({ placement: "home", resume: true }));
  assert.match(routes.at(-1), /placement=home&resume=1$/);
});

test("首次跳转失败仍能手动重试，子面板不自动跳转", () => {
  const { page, routes, notices } = mount({}, {}, true);
  assert.ok(page.data.mounted);
  assert.match(notices[0], /重试/);
  page.openCard(tap({ placement: "discover" }));
  assert.equal(routes.length, 2);
  for (const panel of ["workbench", "settings"]) {
    assert.deepEqual(mount({ panel }).routes, []);
  }
});

test("首页四个位置、总开关、各入口、开放对象、维护拦截和恢复", () => {
  const { page, data, routes, notices } = mount({ panel: "settings" });
  const save = () => { page.saveEntry(); page.onShow(); };
  for (let value = 0; value < 4; value++) {
    page.editEntry(tap({ key: "position", value }));
    save();
    assert.equal(page.data.homeCards[value].id, "junqi");
    assert.equal(page.data.homeCards[value].wide, value === 0 || value === 3);
  }
  for (const key of access.placements) {
    page.resetEntry();
    page.editEntry(tap({ key }));
    save();
    for (const p of access.placements) assert.equal(access.status(p), key === p ? "hidden" : "visible");
  }
  page.resetEntry();
  page.editEntry(tap({ key: "enabled" }));
  save();
  for (const p of access.placements) assert.equal(access.status(p), "hidden");
  assert.ok(!page.data.homeCards.some(c => c.id === "junqi"));
  page.resetEntry();
  page.editEntry(tap({ key: "maintenance" }));
  save();
  for (const placement of access.placements) {
    assert.equal(access.status(placement), "maintenance");
    page.openCard(tap({ placement }));
  }
  assert.deepEqual(routes, []);
  assert.ok(notices.length === 3 && notices.every(n => n.includes("维护")));
  page.resetEntry();
  for (let audience = 0; audience < 4; audience++) {
    page.editEntry(tap({ key: "audience", value: audience }));
    save();
    for (let identity = 0; identity < 4; identity++) {
      page.changeIdentity(input(identity));
      assert.equal(access.status(), identity < audience ? "hidden" : "visible");
    }
  }
  page.resetEntry();
  save();
  for (const p of access.placements) assert.equal(access.status(p), "visible");
  assert.equal(access.status("unknown"), "hidden");
  for (const patch of [{ enabled: false }, { maintenance: true }, { discover: false }]) {
    const cold = mount({}, { ...data, "jq.entry": patch });
    assert.deepEqual(cold.routes, []);
    assert.ok(cold.page.data.mounted);
  }
});

function luminance(color) {
  const rgb = color.startsWith("#") ? color.slice(1).match(/../g).map(h => parseInt(h, 16)) :
    color.match(/\d+/g).map(Number);
  const [r, g, b] = rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}

function contrast(a, b) {
  const l = luminance(a), r = luminance(b);
  return (Math.max(l, r) + .05) / (Math.min(l, r) + .05);
}

test("每种主题能即时切换，入口文字与卡片渐变端点可辨，军棋图标不依赖下载", () => {
  const { page } = mount();
  page.onShow();
  const lulu = readFileSync(join(__dirname, "../miniprogram/templates/lulu-colors.wxss"), "utf8");
  for (const item of page.data.list) assert.ok(seed[item.iconPath] && seed[item.selectedIconPath]);
  for (const [i, label] of themes.labels.entries()) {
    page.changeTheme(input(i));
    const { themeName, themeClass, roleStyle, festivalStyle, isLulu, sections } = page.data;
    assert.equal(themeName, label);
    assert.equal(sections[0].items.find(item => item.id === "junqi").icon, "");
    let palette;
    if (roleStyle || festivalStyle) {
      const c = Object.fromEntries((roleStyle || festivalStyle).split(";").map(line =>
        line.replace(/^--(role|fest)-/, "").split(":")));
      palette = [c.ink, c.muted, c.card || c.mist, c.tint];
    } else if (isLulu) {
      const css = lulu.split("." + themeClass + " {")[1].split("}")[0];
      const c = Object.fromEntries([...css.matchAll(/--([\w-]+): (#[\da-f]{6});/g)].map(m => [m[1], m[2]]));
      palette = [c["fb-ink"], c["fb-muted"], c["fb-surface"], c["ll-tint"], c["fb-primary-soft"]];
    } else {
      palette = {
        "theme-default": ["#172139", "#566682", "#fff7e8", "#ffebcd"],
        "theme-winter": ["#13223d", "#566682", "#f5fbff", "#d9ebff"],
        "theme-new-year": ["#3a211c", "#745549", "#fff6e2", "#ffdbc3"],
      }[themeClass];
    }
    const [ink, muted, ...backgrounds] = palette;
    for (const bg of backgrounds) {
      assert.ok(contrast(ink, bg) >= 4.5, label + " 标题");
      assert.ok(contrast(muted, bg) >= 4.5, label + " 副标题");
    }
  }
});
