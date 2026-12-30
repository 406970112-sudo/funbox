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
  assert.equal(games.length, 9);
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
  assert.deepEqual(resolveHomePinnedCards(["gomoku", "holdem", "party"], {}, visible), []);
  assert.equal(resolveHomePinnedCards(["party"], { party: "maintenance" }, visible)[0].status, "maintenance");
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
  const games = CARDS.filter(c => c.battle);
  assert.equal(routes.length, games.length);
  assert.equal(notices.filter(s => /维护/.test(s)).length, games.length);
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

test("比三公共用三张牌的入口，筹码加载失败时牌面仍保留，旋转后牌角不被裁切", () => {
  const template = fs.readFileSync(require.resolve("../templates/sangong-icon.wxml"), "utf8");
  const style = fs.readFileSync(require.resolve("../templates/sangong-icon.wxss"), "utf8");
  assert.equal(template.split("<fb-asset")[0].match(/<text class="sg-mark-rank">3<\/text>/g).length, 3);
  assert.match(template, /<fb-asset[^>]*src="three-card\/pot.png" mode="aspectFit" fallback=""\s*\/>/);
  for (const file of ["templates/home-layout", "templates/discover-entry", "pages/discover/panel",
    "packages/admin/features/entry-icon", "packages/points/match-wallet/index"]) {
    const markup = fs.readFileSync(require.resolve("../" + file + ".wxml"), "utf8");
    assert.match(markup, /<import src="\/templates\/sangong-icon.wxml"[\s\S]*is="sangong-icon"/, file);
  }
  const rule = name => Object.fromEntries(Array.from(style.split(name + " {")[1].split("}")[0]
    .matchAll(/(width|height|left|top|rotate)[:(]\s*(-?[\d.]+)(%|em|deg)/g),
  ([, key, value, unit]) => [key, unit === "%" ? value / 100 : +value]));
  const box = rule(".sg-mark.sg-square"), paper = rule(".sg-mark .sg-paper");
  for (const side of ["l", "m", "r"]) {
    const { left, top, width, height, rotate } = { ...paper, ...rule(".sg-mark .sg-paper-" + side) };
    const cos = Math.abs(Math.cos(rotate * Math.PI / 180)), sin = Math.abs(Math.sin(rotate * Math.PI / 180));
    const cx = box.left + box.width * (left + width / 2), cy = box.top + box.height * (top + height / 2);
    const w = width * box.width, h = height * box.height;
    assert.ok(Math.min(cx, 1 - cx) > (w * cos + h * sin) / 2, side + " 水平留白");
    assert.ok(Math.min(cy, 1 - cy) > (h * cos + w * sin) / 2, side + " 垂直留白");
  }
});

const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
const wcc = require("node:path").join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

const requiresWcc = { skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc" };
const flatten = node => node?.tag ? [node, ...node.children.flatMap(flatten)] : [];
function compileHome() {
  const cwd = require("node:path").resolve(__dirname, "..");
  const file = "./pages/index/panel.wxml";
  const templates = fs.readdirSync(cwd + "/templates").filter(f => f.endsWith(".wxml")).map(f => "./templates/" + f);
  const runtime = { window: {}, console };
  const compiled = require("node:child_process").execFileSync(wcc, [file, ...templates], { cwd, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  require("node:vm").runInNewContext(compiled, runtime);
  return runtime.$gwx(file);
}

const hasClass = (node, name) => node.attr?.class?.split(/\s+/).includes(name);
function homeTiles(render, ids, data = {}, entries = visible) {
  const homePinnedCards = resolveHomePinnedCards(ids, entries, visible);
  const tree = render({ entryState: "ready", featureEntries: entries, homePinnedCards, themeClass: "theme-new-year", ...data });
  return flatten(tree).filter(node => node.attr?.bindtap === "openHomeCard");
}

test("喜羊迎春按卡位装饰全部自定义入口，换位和切换主题后不影响横卡或其他主题", requiresWcc, () => {
  const render = compileHome();
  for (const count of [2, 3, 4]) {
    const editor = updateEditor(makeEditor(DEFAULT_HOME_PINNED), "count", count);
    for (const slot of [1, 2]) {
      const selected = updateEditor(editor, "slot", slot);
      for (const id of HOME_PINNABLE_IDS) {
        const layout = updateEditor(selected, "pick", id);
        const tiles = homeTiles(render, layout.ids);
        const tile = tiles.find(node => node.attr["data-id"] === id);
        assert.ok(tile && hasClass(tile, "ny-half"), id);
        assert.equal(hasClass(tile, "ny-half-left"), slot === 1, id);
        assert.equal(hasClass(tile, "ny-half-right"), slot === 2, id);
        assert.equal(tile.attr.hoverClass, "home-card-pressed");
        assert.equal(flatten(tile).filter(node => hasClass(node, "home-art")).length, 1, id);
        assert.equal(flatten(tile).filter(node => hasClass(node, "home-card-art")).length, 1, id);
      }
    }
  }
  const ids = ["threeCard", "sichuan", "gomoku", "holidays"];
  const { THEME_LABELS, getThemePreview } = require("../utils/theme");
  for (const id of Object.keys(THEME_LABELS)) {
    const tiles = homeTiles(render, ids, getThemePreview(id));
    assert.deepEqual(tiles.map(node => node.attr["data-id"]), ids);
    for (const [slot, tile] of tiles.entries()) {
      const middle = slot === 1 || slot === 2;
      const themed = middle && id === "new-year";
      assert.equal(hasClass(tile, "ny-half"), themed, id);
      assert.equal(hasClass(tile, "home-half"), middle && !themed, id);
      assert.equal(tile.attr.hoverClass, themed ? "home-card-pressed" : "fb-tap-card", id);
    }
  }
});

test("喜羊迎春中间卡片分开显示标题、说明和标签，保留假期、组局和维护状态", requiresWcc, () => {
  const render = compileHome();
  const copy = tile => ["scene-title", "scene-desc", "scene-tag"].map(name =>
    flatten(tile).find(node => hasClass(node, name))?.children.join(""));
  const pair = (ids, data, entries) => homeTiles(render, ids, data, entries).map(copy);
  assert.deepEqual(pair(["sichuan", "gomoku"]), [
    ["四川麻将", "4 人联机 · 血战到底", "好友对战"], ["五子棋对战", "好友联机", "人机练习"],
  ]);
  assert.deepEqual(pair(["threeCard", "notebook"]), [
    ["炸金花", "3～8 人联机", "在线对战"], ["笔记本", "想法、清单和灵感", "写笔记"],
  ]);
  assert.deepEqual(pair(["holdem", "sangong"]), [
    ["德州扑克", "2～6 人联机", "好友对战"], ["比三公", "3～8 人 · 333 最大", "好友对战"],
  ]);
  assert.deepEqual(pair(["joker", "memes"]), [
    ["小丑牌", "单人闯关 · 好友同牌", "同牌挑战"], ["表情包", "分类搜图", "热门排行"],
  ]);
  const ids = ["holidays", "meetups"];
  const holidayCard = { name: "元旦", count: 2, state: "near", dateLabel: "1.1–1.3 · 3 天" };
  const nextMeetup = { title: "周末聚餐", week: "周六", time: "18:30" };
  assert.deepEqual(pair(ids, { holidayCard, nextMeetup }), [
    ["节假日倒计时", "距元旦 2 天", "1.1–1.3 · 3 天"], ["好友组局", "周末聚餐", "周六 18:30"],
  ]);
  const during = { ...holidayCard, state: "holiday", label: "元旦假期" };
  assert.equal(pair(ids, { holidayCard: during })[0][1], "元旦假期");
  assert.equal(pair(ids, { holidayCard: { ...holidayCard, isMakeupDay: true } })[0][2], "今天调休上班");
  assert.deepEqual(pair(ids, { holidayCard, nextMeetup }, { holidays: "maintenance", meetups: "maintenance" }), [
    ["节假日倒计时", "放假安排", "维护中"], ["好友组局", "发起邀约", "维护中"],
  ]);
});

test("更多功能在横卡和半宽卡都显示品牌图和盒子兜底，编辑铅笔只在未选卡位出现", requiresWcc, () => {
  const render = compileHome();
  for (const slot of slots[4]) {
    const ids = [...DEFAULT_HOME_PINNED];
    ids[slot] = "website";
    const homePinnedCards = resolveHomePinnedCards(ids, visible, {});
    const layoutEditor = updateEditor(makeEditor(ids), "slot", slot);
    const nodes = flatten(render({ entryState: "ready", featureEntries: visible, homePinnedCards, layoutEditor, customToolsOpen: true }));
    const tile = nodes.find(n => n.attr?.["data-id"] === "website" && n.attr.bindtap === "openHomeCard");
    const logo = flatten(tile).find(n => n.attr?.class?.includes("home-art--website"));
    assert.equal(logo.tag, "wx-fb-asset");
    assert.equal(logo.attr.src, "brand/funbox-logo.png");
    assert.equal(logo.attr.mode, "aspectFit");
    assert.equal(logo.children[0].attr.class, "home-box");
    const cells = nodes.filter(n => n.attr?.["data-action"] === "slot");
    assert.equal(cells.length, 4);
    for (const cell of cells) {
      const selected = cell.attr["data-value"] === slot;
      const children = flatten(cell);
      assert.equal(children.some(n => n.attr?.class === "layout-tick"), selected);
      assert.equal(children.some(n => n.tag === "wx-fb-icon" && n.attr.name === "edit"), !selected);
    }
  }
});

test("首页四个卡位的台历都叠加假期首日，缺少日历数据时显示假期和休", requiresWcc, () => {
  const render = compileHome();
  for (const slot of slots[4]) {
    const ids = [...DEFAULT_HOME_PINNED];
    [ids[slot], ids[3]] = [ids[3], ids[slot]];
    const homePinnedCards = resolveHomePinnedCards(ids, visible, {});
    for (const holidayCard of [null, { monthBadge: "1月", dayBadge: "01" }, { monthBadge: "10月", dayBadge: "03" }]) {
      const tree = render({ entryState: "ready", featureEntries: visible, homePinnedCards, holidayCard });
      const tile = flatten(tree).find(n => n.attr?.["data-id"] === "holidays" && n.attr.bindtap === "openHomeCard");
      const icon = flatten(tile).find(n => n.attr?.class?.includes("home-art--holidays"));
      const [face, month, day] = icon.children;
      assert.equal(face.tag, "wx-fb-asset");
      assert.equal(face.attr.src, "illustrations/holiday-calendar.png");
      assert.equal(face.attr.mode, "aspectFit");
      assert.equal(face.children[0].attr.class, "home-calendar-placeholder");
      assert.equal(month.children[0], holidayCard?.monthBadge || "假期");
      assert.equal(month.attr.class.includes("home-calendar-long"), holidayCard?.monthBadge === "10月");
      assert.equal(day.children[0], holidayCard?.dayBadge || "休");
    }
  }
});

const scStyle = read("templates/sichuan-icon.wxss");
const scIcon = CARDS.find(c => c.id === "sichuan").icon;

test("四川麻将各入口与房间共用围桌搓麻图，断网显示麻字，麻将记分沿用原图", () => {
  const markup = read("templates/sichuan-icon.wxml");
  assert.equal(scIcon, "sichuan/entry.png");
  assert.ok(require("../config/asset-seed")[scIcon]);
  assert.match(markup, /<fb-asset[^>]*src="sichuan\/entry.png" mode="aspectFit" fallback="">\s*<view class="sc-mark-shell">麻<\/view>/);
  assert.match(read("components/fb-asset/index.wxml"), /<slot wx:if="{{!ready}}"/);
  assert.match(scStyle, /\.sc-mark\s*\{[^}]*width:\s*1em;\s*height:\s*1em;[^}]*pointer-events:\s*none/);
  assert.match(read("pages/index/panel.wxml"), /openMahjong[\s\S]*art-mahjong/);
  for (const file of ["templates/home-layout", "templates/discover-entry", "pages/discover/panel",
    "packages/admin/features/entry-icon", "packages/points/match-wallet/index",
    "packages/three-card/sichuan/index", "packages/three-card/table/lobby"]) {
    const page = read(file + ".wxml");
    assert.match(page, /<import src="\/templates\/sichuan-icon.wxml"[\s\S]*is="sichuan-icon"/, file);
    assert.doesNotMatch(page, /art-sichuan/, file);
    if (file.startsWith("packages/three-card/")) assert.equal(page.match(/is="sichuan-icon"/g).length, 2, file);
  }
  assert.match(read("pages/discover/panel.wxml"), /item.id === 'sichuan'.*recent-icon.*is="sichuan-icon"[\s\S]*is="discover-sichuan"/);
  assert.match(read("templates/discover-entry.wxml"), /name="discover-sichuan"[\s\S]*bindtap="openSichuan"[\s\S]*is="sichuan-icon"/);
  for (const file of ["templates/discover-entry", "packages/admin/features/index",
    "packages/points/match-wallet/index", "packages/three-card/sichuan/index"]) {
    assert.match(read(file + ".wxss"), /@import "\/templates\/sichuan-icon\.wxss"/, file);
  }
});

test("围桌搓麻图标透明、等宽高且居中，保留袖口和桌脚的空间", () => {
  const { width, height, data } = PNG.sync.read(fs.readFileSync(source(scIcon)));
  assert.equal(width, height);
  let left = width, top = height, right = 0, bottom = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 140) continue;
    const x = i / 4 % width, y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  for (const [start, end] of [[left, right], [top, bottom]]) {
    assert.ok(start > 0 && end < width - 1);
    assert.ok(end - start > width * .8);
    assert.ok(Math.abs(start + end + 1 - width) < width * .08);
  }
});

const rgb = color => color.startsWith("#") ? color.slice(1).match(/../g).map(v => parseInt(v, 16)) : color.match(/\d+/g).map(Number);

test("军棋入口、最近使用与管理页共用原生图标，每种主题的卡片底色都能区分棋子边缘", () => {
  const { THEME_LABELS, getThemePreview } = require("../utils/theme");
  const read = file => fs.readFileSync(require.resolve("../" + file), "utf8");
  const style = read("templates/junqi-mark.wxss");
  const markup = read("templates/junqi-mark.wxml");
  assert.doesNotMatch(markup + style, /fb-asset|<image|url\(|data:/);
  assert.match(markup, /军旗/);
  assert.match(style, /width: 1em; height: 1em/);
  for (const path of ["templates/home-layout", "templates/discover-entry", "pages/discover/panel", "packages/admin/features/entry-icon"]) {
    assert.match(read(path + ".wxml"), /<import src="\/templates\/junqi-mark.wxml"[^>]*>[\s\S]*is="junqi-mark"/, path);
  }
  const light = style.match(/border: [\d.]+em solid (#[\da-f]{6})/)[1];
  const dark = style.match(/--jq-bevel: (#[\da-f]{6})/)[1];
  const luminance = color => {
    const [r, g, b] = rgb(color).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const lulu = read("templates/lulu-colors.wxss");
  const gradients = ["templates/discover-entry.wxss", "pages/discover/panel.wxss", "pages/index/panel.wxss"]
    .flatMap(file => [...read(file).matchAll(/(?:\.gomoku-entry|\.home-layout|\.home-battle|\.home-half)\s*\{([^}]+)\}/g)])
    .flatMap(([_, css]) => css.match(/#[\da-f]{6}/gi) || []);
  for (const id of Object.keys(THEME_LABELS)) {
    const { effectiveTheme, themeClass, roleTheme, festivalStyle, luluTheme } = getThemePreview(id);
    assert.equal(effectiveTheme, id);
    const css = luluTheme ? lulu.split("." + themeClass + " {")[1].split("}")[0] : roleTheme?.style || festivalStyle;
    const vars = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]));
    const colors = roleTheme ? [vars["role-card"], vars["role-tint"]]
      : festivalStyle ? [vars["fest-mist"], vars["fest-tint"], vars["fest-rose"]]
      : luluTheme ? [vars["fb-surface"], vars["fb-primary-soft"], vars["ll-tint"]] : gradients;
    assert.ok(colors.length, id);
    for (const bg of colors) {
      const y = luminance(bg);
      const contrast = Math.max((luminance(light) + .05) / (y + .05), (y + .05) / (luminance(dark) + .05));
      assert.ok(contrast >= 3, id + " on " + bg);
    }
  }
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
  const battle = new Set();
  const newYear = read("templates/new-year.wxss");
  for (const side of ["left", "right"]) {
    const rule = newYear.match(new RegExp("\\.theme-new-year \\.ny-half-" + side + "[^{]*\\{([^}]+)\\}"))?.[1];
    assert.ok(rule?.includes("var(--ny-waves)"), side);
    for (const color of rule.match(/#[a-f\d]{6}/gi) || []) backgrounds.add(color);
  }
  for (const file of ["../templates/discover-entry.wxss", "../pages/discover/panel.wxss"]) {
    const css = fs.readFileSync(require.resolve(file), "utf8");
    for (const [rule] of css.matchAll(/\.battle-entry\s*\{[^}]*linear-gradient[^}]*\}/g)) {
      for (const color of rule.match(/#[a-f\d]{6}/gi) || []) battle.add(color);
    }
  }
  for (const theme of themes) {
    const group = theme.colors ? "festive" : theme.card ? "role-skin" : theme.id ? "theme-" + theme.id : "";
    const vars = Object.fromEntries((theme.style || "").split(";").map(v => v.split(":")));
    if (group === "festive" || group === "role-skin") recent.add(vars["--fest-tint"] || vars["--role-tint"]);
    if (group === "festive") battle.add(vars["--fest-mist"]).add(vars["--fest-rose"]);
    if (group === "role-skin") battle.add(vars["--role-card"]).add(vars["--role-tint"]);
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
      assert.match(template, /card.id === 'sichuan'.*home-art.*is="sichuan-icon"/);
    }
    if (id === "website") {
      // 品牌图本身铺满画布，以实际样式给图标四边留空。
      const css = read("templates/home-layout.wxss");
      const inset = Number(css.match(/\.home-art--website\s*\{[^}]*padding:\s*([.\d]+)em/)[1]);
      const gap = Math.round(width * inset / (1 - 2 * inset));
      const frame = new PNG({ width: width + 2 * gap, height: height + 2 * gap });
      PNG.bitblt(image, frame, 0, 0, width, height, gap, gap);
      ({ width, height, data } = frame);
    }
    if (id === "sangong") {
      assert.equal(icon, "three-card/pot.png");
      assert.match(template, /card.id === 'sangong'.*is="sangong-icon"/);
      assert.ok(Math.abs(width / height - .56 / .41) < .1);
      // 筹码为横图，aspectFit 在方形入口内保留上下透明区域。
      const frame = new PNG({ width, height: width });
      PNG.bitblt(image, frame, 0, 0, width, height, 0, Math.floor((width - height) / 2));
      height = width;
      data = frame.data;
    }
    const solid = [];
    assert.equal(width, height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 140) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      assert.ok(Math.min(x, y, width - x - 1, height - y - 1) >= 2, icon);
      solid.push(i);
    }
    for (const bg of id === "sangong" || id === "sichuan" ? [...backgrounds, ...recent, ...battle] : backgrounds) {
      const [r, g, b] = rgb(bg);
      let distinct = 0;
      for (const i of solid) {
        if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) > 115) distinct++;
      }
      assert.ok(distinct > width * height * .15, icon + " on " + bg);
    }
  }
});
