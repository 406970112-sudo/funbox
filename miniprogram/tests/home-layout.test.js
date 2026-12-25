const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PNG } = require("pngjs");
const { CARDS, HOME_PINNABLE_IDS, DEFAULT_HOME_PINNED, serverIds, makeEditor, updateEditor,
  resolveHomePinnedCards, discoverPath, getRecentTools } = require("../utils/discover-entries");
const { ROLE_THEMES } = require("../utils/role-themes");
const { FESTIVALS } = require("../utils/festivals");
const { assetUrl } = require("../utils/online-assets");
const source = require("../../frontend/scripts/mini-asset-source.cjs");

const slots = [[], [3], [1, 2], [1, 2, 3], [0, 1, 2, 3]];
const event = dataset => ({ currentTarget: { dataset } });
const visible = Object.fromEntries(HOME_PINNABLE_IDS.map(id => [id, "visible"]));
const ids = cards => cards.map(item => item.id);

test("首页候选与全部对战页面一致，积分与记分入口独立", () => {
  const games = require("../utils/template-catalog").filter(row => row.group === "好友对战");
  assert.equal(games.length, 6);
  assert.deepEqual(CARDS.filter(item => item.battle).map(item => item.featureId).sort(), games.map(item => item.feature).sort());
  for (const item of CARDS.filter(item => item.battle)) {
    const page = games.find(row => row.feature === item.featureId);
    assert.equal("/" + page.route, discoverPath(item.id));
    assert.ok(page.positions.includes("home"));
  }
  assert.deepEqual(serverIds({ ids: ["three-card", "gift-ledger"] }), ["threeCard", "giftLedger"]);
  for (const list of [[], ["unknown"], ["gomoku", "gomoku"], ["mahjong"], ["share-rewards"], ["rewarded-ad"]]) {
    assert.deepEqual(serverIds({ ids: list }), DEFAULT_HOME_PINNED);
  }
});

test("全部候选支持四个位置，已展示的卡片互换，移出按数量重新排列", () => {
  for (let n = 1; n <= 4; n++) {
    const start = updateEditor(makeEditor(DEFAULT_HOME_PINNED), "count", n);
    assert.deepEqual(start.items.map(c => c.slot), slots[n]);
    assert.deepEqual(updateEditor(start, "count", 4).ids, DEFAULT_HOME_PINNED);
    for (const slot of slots[n]) {
      const selected = updateEditor(start, "slot", slot);
      for (const id of HOME_PINNABLE_IDS) {
        const next = updateEditor(selected, "pick", id);
        assert.equal(next.slots[slot], id);
        assert.equal(new Set(next.ids).size, n);
        const old = start.slots.indexOf(id);
        if (old >= 0) assert.equal(next.slots[old], start.slots[slot]);
        const after = updateEditor(next, "remove");
        assert.deepEqual(after.items.map(c => c.slot), slots[Math.max(1, n - 1)]);
        if (n > 1) assert.deepEqual(after.ids.slice().sort(), next.ids.filter(x => x !== id).sort());
      }
    }
  }
  for (const allowed of [["party"], ["zombie", "party"], ["holdem", "gomoku", "zombie"]]) {
    let editor = makeEditor([allowed[0]], allowed);
    for (const count of [4, 2, 1, 3, 2]) {
      editor = updateEditor(editor, "count", count);
      assert.ok(editor.ids.every(id => allowed.includes(id)));
      assert.equal(new Set(editor.ids).size, editor.count);
    }
  }
});

test("权限过滤保留有效位置，维护不放行，隐藏的功能不能从本机布局复活", () => {
  const cards = resolveHomePinnedCards(DEFAULT_HOME_PINNED, { ...visible, gomoku: "hidden", holidays: "maintenance" });
  assert.deepEqual(ids(cards), ["threeCard", "xiangqi", "holidays"]);
  assert.deepEqual(cards.map(c => c.slot), [1, 2, 3]);
  assert.equal(cards[2].status, "maintenance");
  assert.deepEqual(resolveHomePinnedCards(["gomoku", "holdem"], {}, visible), []);
  assert.deepEqual(ids(resolveHomePinnedCards(["giftLedger", "website", "party"], visible, {})), ["party", "website"]);
});

function mount(t) {
  const storage = new Map(), routes = [], notices = [];
  global.wx = {
    getStorageSync: k => storage.get(k), setStorageSync: (k, v) => storage.set(k, v),
    removeStorageSync: k => storage.delete(k), showToast: o => notices.push(o.title),
    navigateTo: o => routes.push(o.url),
  };
  let page;
  global.Component = ({ data, methods }) => {
    page = { ...methods, data: structuredClone(data), setData(patch) { Object.assign(this.data, patch); } };
  };
  delete require.cache[require.resolve("../pages/index/panel")];
  require("../pages/index/panel");
  t.after(() => { delete global.wx; delete global.Component; });
  Object.assign(page.data, { featureEntries: { ...visible }, discoverEntries: visible, defaultIds: DEFAULT_HOME_PINNED, entryState: "ready" });
  page.syncPinnedCards();
  return { page, routes, notices, storage };
}

test("所有对战从首页携带 home 来源进入，维护、未授权和旧卡片点击均不跳转", t => {
  const { page, routes, notices } = mount(t);
  for (const { id } of CARDS.filter(c => c.battle)) {
    page.setData({ defaultIds: [id] });
    page.syncPinnedCards();
    page.openHomeCard(event({ id }));
    assert.equal(routes.at(-1), discoverPath(id) + "?from=home");
    assert.equal(getRecentTools()[0].id, id);
    page.data.featureEntries[id] = "maintenance";
    page.syncPinnedCards();
    page.openHomeCard(event({ id }));
    page.data.featureEntries[id] = "hidden";
    page.syncPinnedCards();
    page.openHomeCard(event({ id }));
  }
  assert.equal(routes.length, 6);
  assert.equal(notices.filter(s => /维护/.test(s)).length, 6);
});

test("个人布局只在完成后写本机，取消恢复无副作用，清除后跟随管理员更新", t => {
  const { page, storage } = mount(t);
  page.openCustomTools();
  page.changeLayout(event({ action: "count", value: 2 }));
  page.changeLayout(event({ action: "pick", value: "holdem" }));
  page.saveCustomTools();
  assert.deepEqual(ids(page.data.homePinnedCards), ["holdem", "xiangqi"]);
  page.setData({ defaultIds: ["zombie"] });
  page.syncPinnedCards();
  page.openCustomTools();
  page.resetCustomTools();
  page.closeCustomTools();
  assert.deepEqual(storage.get("funbox.home.pinned.v1"), ["holdem", "xiangqi"]);
  page.openCustomTools();
  page.resetCustomTools();
  page.saveCustomTools();
  assert.equal(storage.has("funbox.home.pinned.v1"), false);
  assert.deepEqual(ids(page.data.homePinnedCards), ["zombie"]);
  page.setData({ defaultIds: ["party", "notebook", "giftLedger"] });
  page.syncPinnedCards();
  assert.deepEqual(ids(page.data.homePinnedCards), ["party", "notebook", "giftLedger"]);
  page.openCustomTools();
  page.data.featureEntries.notebook = "hidden";
  page.syncPinnedCards();
  assert.ok(!page.data.layoutEditor.allowed.includes("notebook"));
  page.setData({ entryState: "failed" });
  page.syncPinnedCards();
  assert.deepEqual(page.data.homePinnedCards, []);
  assert.equal(page.data.customToolsOpen, false);
});

test("移出倒计时和好友组局时即停止刷新，清空卡片详情", t => {
  const { page } = mount(t);
  const stopped = [];
  page._stopHolidayCard = () => stopped.push("holidays");
  page._stopMeetups = () => stopped.push("meetups");
  page.setData({ isLoggedIn: true, pinnedIds: ["holidays", "meetups"], holidayCard: {}, nextMeetup: {} });
  page.syncPinnedCards();
  assert.deepEqual(stopped, []);
  page.openCustomTools();
  page.changeLayout(event({ action: "pick", value: "gomoku" }));
  page.changeLayout(event({ action: "slot", value: 2 }));
  page.changeLayout(event({ action: "pick", value: "xiangqi" }));
  page.saveCustomTools();
  assert.deepEqual(stopped, ["holidays", "meetups"]);
  assert.equal(page.data.holidayCard, null);
  assert.equal(page.data.nextMeetup, null);
});

test("所有主题下入口 PNG 在半宽和横卡实际渐变底色上可辨，图片保持透明留白与等比显示", () => {
  const style = fs.readFileSync(require.resolve("../pages/index/panel.wxss"), "utf8");
  const template = fs.readFileSync(require.resolve("../templates/home-layout.wxml"), "utf8");
  assert.match(template, /<fb-asset[^>]*src="{{card.icon}}" mode="aspectFit" fallback=""/);
  assert.match(template, /home-art-mark/);
  assert.match(style, /role-dark .home-tile .home-art[^}]+drop-shadow/);
  const themes = [{}, { id: "winter" }, { id: "new-year" }, ...FESTIVALS, ...ROLE_THEMES];
  const backgrounds = new Set();
  const recent = new Set(["#f4f7fc", "#ffede2", "#e8f1fd"]);
  for (const theme of themes) {
    const group = theme.colors ? "festive" : theme.card ? "role-skin" : theme.id ? "theme-" + theme.id : "";
    const vars = Object.fromEntries((theme.style || "").split(";").map(v => v.split(":")));
    if (group === "festive" || group === "role-skin") recent.add(vars["--fest-tint"] || vars["--role-tint"]);
    for (const selector of ["", ...(group ? ["." + group + " "] : [])]) {
      const rule = style.split("\n" + selector + ".home-layout {")[1].split("}")[0];
      for (const [, name, value] of rule.matchAll(/(--tile-[\w-]+):\s*([^;]+)/g)) vars[name] = value;
    }
    for (const name of ["--tile-battle", "--tile-paper", "--tile-holiday"]) {
      let value = vars[name];
      for (let k = 0; k < 3; k++) value = value.replace(/var\(([^)]+)\)/g, (_, key) => vars[key]);
      const colors = value.match(/#[a-f\d]+|rgb\([\d,]+\)/gi);
      assert.ok(colors?.length && !value.includes("undefined"), value);
      for (const color of colors) backgrounds.add(color === "#fff" ? "#ffffff" : color);
    }
  }
  assert.equal(themes.length, 37);
  for (const { id, icon } of CARDS.filter(c => c.icon)) {
    assert.ok(assetUrl(icon).startsWith("https://xwhub.cn/miniprogram/"));
    const image = PNG.sync.read(fs.readFileSync(source(icon)));
    let { data, width, height } = image;
    if (id === "sichuan") {
      assert.equal(icon, "illustrations/tabletop-atlas.png");
      assert.match(template, /home-art art art-sichuan/);
      const css = fs.readFileSync(require.resolve("../app.wxss"), "utf8").split(".art-sichuan .art-atlas {")[1].split("}")[0];
      const size = Object.fromEntries(Array.from(css.matchAll(/([a-z]+):\s*(-?[\d.]+)%/g), m => [m[1], Number(m[2]) / 100]));
      width = Math.round(image.width / size.width);
      height = Math.round(image.height / size.height);
      const frame = new PNG({ width, height });
      PNG.bitblt(image, frame, Math.round(-size.left * width), Math.round(-size.top * height), width, height, 0, 0);
      data = frame.data;
    }
    const solid = [];
    let left = width, right = 0, top = height, bottom = 0;
    assert.equal(width, height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 140) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      assert.ok(Math.min(x, y, width - x - 1, height - y - 1) >= 2, icon);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      solid.push(i);
    }
    if (id === "sichuan") {
      assert.ok(Math.abs(left + right + 1 - width) <= .04 * width, "麻将图标水平居中");
      assert.ok(Math.abs(top + bottom + 1 - height) <= .04 * height, "麻将图标垂直居中");
    }
    for (const bg of id === "sichuan" ? [...backgrounds, ...recent] : backgrounds) {
      const [r, g, b] = bg.startsWith("#") ? bg.slice(1).match(/../g).map(v => parseInt(v, 16)) : bg.match(/\d+/g).map(Number);
      let distinct = 0;
      for (const i of solid) {
        if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > 115) distinct++;
      }
      assert.ok(distinct > width * height * .15, icon + " on " + bg);
    }
  }
});
