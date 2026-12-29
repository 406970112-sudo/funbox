const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { PNG } = require("pngjs");
const { captureCodes } = require("./board-qr");
const { defaults, catalog } = require("../utils/template-contract");
const { getFeatureEntriesSnapshot, resolveTemplateEntry } = require("../utils/feature-entries");
const { searchTools, discoverPath, getRecentTools } = require("../utils/discover-entries");
const { manualJoinMethods, manualJoinData } = require("../utils/manual-join");
const { getRecentScoreRoom } = require("../utils/score-session");
const links = require("../utils/gomoku-link");
const match = require("../packages/gomoku/match");
const board = require("../packages/gomoku/table/board");

const root = path.resolve(__dirname, "..");
const key = "game.gomoku";
const invite = "aB_-123456789012345678";
const event = dataset => ({ currentTarget: { dataset } });
const tap = (page, point) => page.tapCell(event({ point }));
const windowInfo = { windowWidth: 390, windowHeight: 750, screenHeight: 844, safeArea: { bottom: 810 } };

function mount(t, opts = {}) {
  const requests = [], routes = [], storage = new Map();
  const feature = { id: "gomoku", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["home", "discover", "recent"] };
  const spec = structuredClone(defaults[key]);
  spec.blocks[0].title = "管理端发布的标题";
  let controller;
  global.wx = {
    getStorageSync: k => storage.get(k) || "", setStorageSync: (k,v) => storage.set(k, v),
    removeStorageSync: k => storage.delete(k), getWindowInfo: () => windowInfo,
    showToast() {}, setNavigationBarColor() {}, switchTab: o => routes.push(o.url),
    navigateTo: o => { routes.push(o.url); o.success?.(); o.complete?.(); },
    request(o) {
      requests.push(o);
      if (o.url.endsWith("/features")) {
        o.success({ statusCode: 200, data: { viewerRole: storage.get("accessToken") ? "normal" : "", features: [feature] } });
      } else if (o.url.includes("/page-entry/game.gomoku?")) {
        const placement = new URL(o.url).searchParams.get("placement");
        if (feature.id !== "gomoku" || !feature.enabled || feature.audience !== "all" || !feature.visiblePlacements.includes(placement)) {
          o.success({ statusCode: 403, data: { error: "mini_feature_restricted" } });
        } else if (feature.maintenance) {
          o.success({ statusCode: 503, data: { error: "mini_feature_maintenance" } });
        } else {
          o.success({ statusCode: 200, data: { access: "visible", features: [feature],
            viewerRole: storage.get("accessToken") ? "normal" : "", pageKey: key, revision: 3, contract: 3, actions: [], spec } });
        }
      } else if (o.url.endsWith("/theme")) o.success({ statusCode: 200, data: {} });
      else if (o.data.action === "guest") o.success({ statusCode: 200, data: { key: "guest" } });
      else if (o.url.includes("/gomoku?")) controller.reply?.(o);
      else o.success({ statusCode: 404, data: { error: "score_not_found" } });
      return { abort() {} };
    },
  };
  global.Page = page => { controller = page; };
  delete require.cache[require.resolve("../packages/gomoku/table/index")];
  require("../packages/gomoku/table/index");
  const page = Object.assign(controller, {
    setData(patch, cb) {
      for (const [k,v] of Object.entries(patch)) {
        const parts = k.replace(/\[(\d+)\]/g, ".$1").split(".");
        const item = parts.slice(0, -1).reduce((obj, field) => obj[field], this.data);
        item[parts.at(-1)] = v;
      }
      cb?.();
    },
  });
  page.onLoad(opts);
  t.after(() => { page.onUnload(); delete global.wx; delete global.Page; });
  return { page, feature, routes, requests, storage };
}

test("五子棋走独立模板、实时策略和入口来源，旧服务、越权、维护和关闭均不能启动游戏", async t => {
  const { page, feature, routes, requests } = mount(t, { scene: "gmr_" + invite, from: "home" });
  assert.equal(catalog[key].route, "packages/gomoku/table/index");
  assert.equal(page._tplPlacement, "recent");
  assert.equal(links.inviteFrom("h_" + invite), null);
  assert.equal(links.inviteFrom("http://example.com/?invite=gmh_" + invite), null);
  for (const from of ["home", "discover", "recent"]) {
    const url = encodeURIComponent(links.invitePath(invite, from).slice(1).replace("invite=", "scene="));
    assert.deepEqual(links.inviteFrom(url), { invite, from });
  }
  feature.id = "three-card";
  await page.onShow();
  assert.equal(page.data.tplReady, false);
  assert.equal(searchTools("五子棋", getFeatureEntriesSnapshot("discover").entries).length, 0);
  feature.id = "gomoku";
  feature.audience = "vip";
  await page.retryTemplate();
  feature.audience = "all";
  feature.visiblePlacements = ["home"];
  await page.retryTemplate();
  // A rejected entry carries no settings. The home panel fetches them separately.
  assert.equal(await resolveTemplateEntry("gomoku", "home", false), "visible");
  assert.equal(getFeatureEntriesSnapshot("home").entries.gomoku, "visible");
  assert.equal(getFeatureEntriesSnapshot("recent").entries.gomoku, "hidden");
  assert.deepEqual(routes, Array(3).fill("/pages/index/index"));
  feature.visiblePlacements = ["recent", "discover"];
  feature.maintenance = true;
  await page.retryTemplate();
  assert.match(page.data.tplMessage, /维护/);
  assert.equal(requests.some(o => /\/templates\/|\/miniprogram\/gomoku\?/.test(o.url)), false);
  assert.equal(requests.filter(o => o.url.includes("/page-entry/game.gomoku?placement=recent")).length, 4);
  feature.maintenance = false;
  await page.retryTemplate();
  assert.equal(page.data.tpl.sections.intro.title, "管理端发布的标题");
  assert.equal(page.data.sheet, "invite");
  assert.equal(getRecentTools()[0].id, "gomoku");
  assert.equal(searchTools("五子棋", getFeatureEntriesSnapshot("discover").entries)[0].id, "gomoku");
  assert.equal(discoverPath("gomoku", false, "recent"), links.page + "?from=recent");
  feature.enabled = false;
  await page._tplRuntime.refresh();
  assert.equal(page.data.tplReady, false);
  assert.equal(page.active, false);
  assert.equal(routes.at(-1), "/pages/index/index");
  assert.equal(requests.some(o => o.url.includes("/miniprogram/gomoku?")), false);
});

test("进行中的棋局切到后台再回来能走完和复盘，入口关闭后不能重开", async t => {
  const { page, feature, routes } = mount(t);
  await page.onShow();
  page.data.draft = { ...page.data.draft, mode: "ai", first: "host" };
  page.start();
  const game = page.game;
  page.onHide();
  assert.equal(page._tplRuntime.live(), false);
  feature.enabled = false;
  await page.onShow();
  assert.equal(page._tplRuntime.live(), true);
  page.startLocal(game);
  assert.equal(page.game, game);
  for (const cell of [112, 97, 113, 98, 114, 99, 115, 100, 116]) page.local("move", cell);
  assert.equal(page.data.phase, "result");
  await page._tplRuntime.refresh();
  page.rematch();
  assert.equal(page.data.phase, "result");
  assert.deepEqual(routes, []);
  page.back();
  assert.equal(page.data.tplReady, false);
  assert.deepEqual(routes, ["/pages/index/index"]);
});

test("建房沿用记分房编辑器，切换人机时保留草稿，分享带小程序名称", async t => {
  const { page } = mount(t, { from: "discover" });
  await page.onShow();
  const { draft } = page.data;
  const modes = page.data.tpl.sections.modes;
  assert.equal(modes.local, undefined);
  assert.equal(draft.mode, "friend");
  assert.match(page.onShareAppMessage().title, /【你的功能盒】.*五子棋/);
  page.beginInlineEdit(event({ field: "password" }));
  page.editCreateValue({ detail: { value: "123" } });
  page.saveCreateValue(event({}));
  assert.match(page.data.roomEditor.error, /4～6/);
  page.saveCreateValue({ detail: { value: "007689" } });
  assert.equal(draft.password, "007689");
  page.beginInlineEdit(event({ field: "title" }));
  page.editCreateValue({ detail: { value: "未保存的修改" } });
  page.endInlineEdit(event({}));
  assert.equal(draft.title, "好友棋局");
  page.beginInlineEdit(event({ field: "name" }));
  page.saveCreateValue({ detail: { value: "  小北  " } });
  page.switchMode(event({ mode: "join" }));
  assert.equal(draft.mode, "ai");
  page.switchMode(event({ mode: "create" }));
  page.choose(event({ field: "mode", value: "local" }));
  assert.equal(draft.mode, "friend");
  assert.equal(draft.name, "小北");
  assert.equal(draft.password, "007689");
  page.game = { invite, title: draft.title, phase: "waiting", me: 0, members: [{ name: draft.name }] };
  const share = page.onShareAppMessage();
  assert.match(share.title, /【你的功能盒】.*五子棋.*免密加入「好友棋局」/);
  assert.equal(share.path, links.invitePath(invite, "discover"));
  assert.ok(!JSON.stringify(share).includes(draft.password));
});

test("人机预选、换点、缩放拖动、同点确认、五连、复盘与下一局", async t => {
  const { page, requests } = mount(t);
  await page.onShow();
  page.switchMode(event({ mode: "join" }));
  page.choose(event({ field: "first", value: "host" }));
  page.start();
  assert.equal(page.data.area.board, 382);
  assert.equal(page.data.cells.length, 225);
  tap(page, 112); tap(page, 0);
  assert.equal(page.data.selected, 0);
  page.zoomBoard();
  assert.equal(page.data.x, 0);
  assert.ok(page.data.area.board / 15 > 44);
  const touch = x => ({ touches: [{ clientX:x, clientY:100 }] });
  page.touchStart(touch(5)); page.touchMove(touch(100)); tap(page, 0);
  assert.deepEqual(page.game.moves, []);
  page.zoomBoard();
  assert.equal(page.data.selected, 0);
  page.touchStart(touch(5)); tap(page, 0);
  assert.deepEqual(page.game.moves, [0]);
  tap(page, 0);
  assert.equal(page.data.selected, -1);
  page.undo();
  assert.equal(page.data.step, 0);
  for (const point of [112,97,113,98,114,99,115,100,116]) {
    if (!page.data.canPlay) {
      tap(page,point);
      assert.equal(page.data.selected, -1);
      page.local("move", point);
      continue;
    }
    tap(page,point);
    assert.equal(page.data.selected, point);
    tap(page,point);
  }
  assert.equal(page.data.phase, "result");
  assert.equal(page.data.outcome, "你赢了！");
  assert.ok(page.data.stroke);
  page.shift(event({ delta: -1 }));
  assert.equal(page.data.stroke, "");
  assert.equal(page.data.last, 100);
  page.seekStep({ detail: { value: 0 } });
  assert.equal(page.data.last, -1);
  page.seek(9);
  assert.equal(page.data.stones[116].order, 9);
  page.rematch();
  assert.equal(page.data.score, "1 : 0");
  assert.equal(page.game.round, 2);
  assert.equal(page.data.step, 0);
  assert.equal(requests.some(o => o.url.includes("/miniprogram/gomoku?")), false);
});

test("人机执白会应手，提示不算点选，悔棋回到本人落子前，倒计时不被预选重置", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.data.draft = { ...page.data.draft, first:"host", mode:"ai", level:"easy", seconds:30 };
  page.start();
  await page.hint();
  assert.equal(page.data.hint, 112);
  tap(page, 112);
  assert.equal(page.data.step, 0);
  tap(page, 112);
  assert.equal(page.data.canPlay, false);
  tap(page, 0);
  assert.equal(page.data.selected, -1);
  await new Promise(resolve => setTimeout(resolve, 650));
  assert.equal(page.data.step, 2);
  page.undo();
  assert.equal(page.data.step, 0);
  page.game.startedAt = Date.now() - 29000;
  tap(page, 0); tap(page, 1);
  page.tick();
  assert.equal(page.data.remaining, 1);
  page.game.startedAt -= 2000;
  page.tick();
  assert.equal(page.data.reason, "超时");
  assert.equal(page.data.score, "0 : 1");
  assert.equal(page.data.selected, -1);
  const g = match.localGame({ first: "guest", mode: "ai", seconds: 0 }, 0);
  match.localAction(g, "move", 100, 112);
  assert.equal(match.canUndo(g), false);
  assert.equal(match.expire(g, 1e6), false);
});

test("人机局结束时只保存一次，复盘、重新开局、游客和身份切换不写入战绩", async t => {
  const { listPractice } = require("../utils/gomoku-practice");
  const { page, storage } = mount(t);
  await page.onShow();
  page.switchMode(event({ mode: "join" }));
  page.start();
  page.local("resign");
  assert.equal(listPractice("guest").length, 0);
  page.onHide();
  storage.set("accessToken", "first");
  storage.set("funboxUser", { id: "a", displayName: "北" });
  await page.onShow();
  assert.equal(page.data.signedIn, true);
  page.choose(event({ field: "first", value: "host" }));
  page.start();
  page.startLocal(page.game);
  assert.equal(listPractice("a").length, 0);
  for (const p of [112, 97, 113, 98, 114, 99, 115, 100, 116]) page.local("move", p);
  page.seek(0);
  page.showGame(page.game);
  page.rematch();
  assert.equal(listPractice("a").length, 1);
  const [record] = listPractice("a");
  assert.equal(record.outcome, "win");
  assert.equal(record.details.black, true);
  assert.equal(record.details.moves.length, 9);
  assert.equal(record.gameType, "gomoku");
  storage.set("accessToken", "second");
  storage.set("funboxUser", { id: "b" });
  page.local("resign");
  assert.equal(listPractice("a").length, 1);
  assert.equal(listPractice("b").length, 0);
});

test("五子棋等待页仅房主满座时显示开局，好友离开后恢复邀请", async t => {
  const { page } = mount(t);
  await page.onShow();
  const room = {
    phase: "waiting", code: "702000", title: "好友棋局", invite, first: "random",
    me: 0, members: [{ name: "北" }], moves: [], seconds: 0, idleUntil: Date.now() + 600000,
  };
  let version = 1;
  page.api.send = async ({ action, version: known }) => {
    if (action === "qr") throw new Error("小程序码不可用");
    if (action === "sync" && known === version) return { code: room.code, version, now: Date.now() };
    return { ...structuredClone(room), version, now: Date.now() };
  };
  await page.command("create", { password: "012345" });
  await page.sync();
  assert.equal(page.data.disconnected, false);
  assert.equal(page.data.owner, true);
  assert.equal(page.data.roomPassword, "012345");
  assert.equal(page.data.seats, 1);
  assert.equal(page.data.players[1].name, "等待好友");
  assert.equal(page.data.localQr, true);
  let copied;
  wx.setClipboardData = ({ data, success }) => { copied = data; success(); };
  page.copyCode();
  assert.equal(copied, "房间码 702000 密码 012345");
  assert.equal(page.data.toastText, "已复制房间码和密码");
  await page.showQr();
  await page.sync();
  assert.equal(page.data.sheet, "qr");
  assert.equal(page.data.localQr, true);
  room.members.push({ name: "南" });
  version++;
  await page.sync();
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.seats, 2);
  assert.equal(page.data.players[1].name, "南");
  assert.equal(page.data.localQr, false);
  room.members.pop();
  version++;
  await page.sync();
  assert.equal(page.data.seats, 1);
  assert.equal(page.data.players[1].name, "等待好友");

  page.toEntry();
  room.me = 1;
  room.members.push({ name: "南" });
  await page.command("join", { invite });
  assert.equal(page.data.owner, false);
  assert.equal(page.data.roomPassword, "");
  assert.equal(page.data.players[0].name, "南");
  page.copyCode();
  assert.equal(copied, room.code);

  const wxml = fs.readFileSync(path.join(root, "packages/gomoku/table/index.wxml"), "utf8");
  assert.match(wxml, /region.type === 'seats'[\s\S]*src="\/templates\/board-lobby.wxml"/);
  const seats = fs.readFileSync(path.join(root, "templates/board-lobby.wxml"), "utf8");
  assert.match(seats, /wx:if="{{owner && seats === 1}}"[^>]*bindtap="showQr"/);
  assert.match(seats, /bindtap="copyCode"/);
  assert.match(seats, /wx:if="{{owner}}"[\s\S]*wx:if="{{seats === 1}}"[\s\S]*open-type="share"/);
  assert.match(seats, /<button wx:elif="{{seats === 2}}"[^>]*bindtap="startRoom"/);
  assert.match(seats, /wx:else[^>]*>.*已入座，等待房主开局/);
});

test("好友局只在同点第二次点击时提交一次，后台返回的旧快照不影响新身份", async t => {
  const { page, requests, storage } = mount(t, { from: "home" });
  await page.onShow();
  const game = {
    phase: "playing", code: "523415", version: 3, members: [{name:"北"},{name:"南"}], moves: [],
    score:[0,0], black:0, me:0, round:1, elapsed:[0,0], startedAt:Date.now(), idleUntil:Date.now()+600000, seconds:0,
  };
  page.showGame(game);
  tap(page, 1); tap(page, 2);
  assert.equal(requests.some(o => o.data?.action === "move"), false);
  const pending = tap(page, 2);
  tap(page, 2);
  await new Promise(resolve => setImmediate(resolve));
  const sent = requests.filter(o => o.data?.action === "move");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url.endsWith("/gomoku?placement=home"), true);
  assert.deepEqual(sent[0].data, { action: "move", point: 2, code:game.code, version:3 });
  assert.equal(page.data.step, 0);
  page.onHide();
  storage.set("funbox.three-card.guest.v1", "another guest");
  sent[0].success({ statusCode:200, data:{ ...game, moves:[2], version:4, now:Date.now() } });
  await pending;
  assert.equal(page.data.step, 0);
  await page.onShow();
  assert.equal(page.data.phase, "entry");
  assert.equal(getRecentScoreRoom(), null);
});

test("联机轮询不会取消预选或收起设置面板，对局结束时关闭设置", async t => {
  const { page } = mount(t);
  await page.onShow();
  const game = {
    phase: "playing", code: "523415", version: 3, members: [{name:"北"},{name:"南"}], moves: [],
    score:[0,0], black:0, me:0, round:1, elapsed:[0,0], startedAt:Date.now(), idleUntil:Date.now()+600000, seconds:0,
  };
  page.showGame(game);
  page.api.send = async () => ({...game, now:Date.now()});
  tap(page, 12);
  await page.sync();
  assert.equal(page.data.selected, 12);
  page.openSheet(event({ sheet: "settings" }));
  await page.sync();
  tap(page, 12);
  assert.equal(page.data.sheet, "settings");
  assert.equal(page.data.count, 0);
  page.api.send = async () => ({...game, version:4, moves:[12,13], now:Date.now()});
  await page.sync();
  assert.equal(page.data.sheet, "settings");
  assert.equal(page.data.selected, -1);
  page.api.send = async () => ({...game, phase:"result", winner:0, version:5, now:Date.now()});
  await page.sync();
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.phase, "result");
});

test("首页输码只在明确未找到原房间时尝试五子棋，回桌不重复入座", async t => {
  const { page, requests, routes } = mount(t);
  const home = {
    ...manualJoinMethods, setData:page.setData,
    data:{...manualJoinData, homeEntry:true, reducedMotion:true, roomCode:"523415", joinPassword:"1234", nickname:"北",
      featureEntries:{ roomJoin:"visible", threeCard:"visible", gomoku:"visible" }},
  };
  page.reply = o => o.success({statusCode:200,data:{code:"523415",title:"好友局",phase:"waiting"}});
  await home.joinByCode();
  assert.equal(routes[0], links.resumePath("523415"));
  assert.equal(getRecentScoreRoom().gameType, "gomoku");
  assert.deepEqual(requests.filter(o => o.data?.action === "join").map(o => new URL(o.url).pathname),
    ["/api/v1/miniprogram/three-card","/api/v1/miniprogram/gomoku"]);
  requests.length = 0;
  home.data.roomCode = "123456";
  home.data.joinPassword = "1234";
  home.data.featureEntries.gomoku = "hidden";
  await home.joinByCode();
  assert.ok(!requests.some(o => o.url.includes("gomoku")));
});

test("创建房间共用滑块和编辑图标，冬日对局设置有独立实色背景", () => {
  const file = name => fs.readFileSync(path.join(root, "packages/gomoku/table", name), "utf8");
  const page = file("index.wxml"), css = file("index.wxss") + file("../../../templates/board-ui.wxss");
  for (const template of ["room-mode-tabs", "room-create-info", "room-create-editor"]) {
    assert.ok(page.includes('is="' + template + '"'));
  }
  assert.match(css, /@import ".*score-entry\.wxss"/);
  assert.match(page, /class="top row card/);
  assert.match(css, /\.board-game\.theme-winter\s*\{[^}]*--sheet:#[a-f0-9]{6};/);
  assert.match(css, /\.sheet\s*\{[^}]*background:var\(--sheet\)/);
  assert.doesNotMatch(page, /同屏|region\.local|左方先手|右方先手/);
});

test("发现、搜索和最近使用共用在线透明五子棋插画，浅色卡片上能看清棋盘和黑白棋子", () => {
  const icon = "points/gomoku.png";
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const card = read("templates/discover-entry.wxml").split('<template name="discover-gomoku">')[1].split("</template>")[0];
  const recent = read("pages/discover/panel.wxml").split('class="recent-row"')[1].split("</scroll-view>")[0];
  for (const markup of [card, recent]) {
    assert.ok(markup.includes('src="' + icon + '" mode="aspectFit"'));
  }
  assert.ok(require("../config/asset-seed")[icon]);
  assert.equal(fs.existsSync(path.join(root, "assets/icons", path.basename(icon))), false);
  const { width, height, data } = PNG.sync.read(fs.readFileSync(require("../../frontend/scripts/mini-asset-source.cjs")(icon)));
  assert.ok(width === height && width >= 160);
  let clear = 0, black = 0, white = 0, gold = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 10) clear++;
    if (data[i + 3] < 230) continue;
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 90) black++;
    if (Math.min(data[i], data[i + 1], data[i + 2]) > 225) white++;
    if (data[i] > 200 && data[i + 1] > 120 && data[i + 2] < 150) gold++;
  }
  assert.ok(clear > width * height * .15);
  assert.ok(gold > width * height * .1);
  assert.ok(Math.min(black, white) > width * height * .005);
});

test("首页可配置棋局卡片，发现和最近使用兼容主题，棋盘使用在线木纹和本地绘制的棋子", () => {
  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(root, "../scripts/sync-mini-gomoku.cjs"), "--check"]);
  const file = name => fs.readFileSync(path.resolve(root, name), "utf8");
  const { featureView } = require("../packages/admin/utils/feature");
  const entry = featureView({ id: "gomoku", placements: ["home","discover","recent"], visiblePlacements: ["home"] });
  assert.equal(entry.visibleLabel, "首页卡片与回桌");
  assert.match(file("pages/index/panel.wxml"), /bindtap="openHomeCard"/);
  const [card] = require("../utils/home-layout").resolveHomePinnedCards(["gomoku"], { gomoku: "visible" });
  assert.equal(card.icon, "points/gomoku.png");
  assert.equal(card.battle, true);
  assert.doesNotMatch(file("templates/discover-entry.wxml") + file("utils/discover-entries.js"), /同屏/);
  for (const theme of ["theme-winter","theme-new-year","festive","role-skin"]) {
    assert.ok(file("templates/discover-entry.wxss").includes("." + theme + " .gomoku-entry"));
  }
  assert.match(file("pages/discover/panel.wxml"), /item.id === 'gomoku'/);
  assert.match(file("packages/discover/index/index.wxml"), /discover-gomoku/);
  assert.equal(board.cells[224].label, "O15");
  const { packOptions } = require("../project.config.json");
  for (const name of ["keyboard-clay.png", "scan-clay.png"]) {
    const icon = "icons/" + name;
    assert.ok(file("packages/gomoku/table/index.wxml").includes('src="' + icon + '"'));
    assert.ok(require("../config/asset-seed")[icon]);
    const { data } = PNG.sync.read(fs.readFileSync(require("../../frontend/scripts/mini-asset-source.cjs")(icon)));
    assert.ok(data.some((v,i) => i % 4 === 0 && v < 110 && data[i+3] > 200));
  }
  assert.ok(!packOptions.include.some(o => o.value === "packages/gomoku/art"));
  const boardPage = file("packages/gomoku/table/index.wxml");
  assert.doesNotMatch(boardPage, /packages\/\w+\/art\//);
  assert.match(boardPage, /gomoku\/maple.jpg/);
  assert.match(boardPage, /fb-asset/);
  assert.match(file("packages/gomoku/table/index.wxss"), /radial-gradient/);
});

function friendGame(extra = {}) {
  return {
    ...match.localGame({ first: "host", seconds: 30 }, Date.now()),
    mode: "friend", code: "523415", version: 3, members: [{ name: "北" }, { name: "小禾" }],
    idleUntil: Date.now() + 600000, ...extra,
  };
}

test("好友房按座位显示服务端随机头像，保留自选头像，加载失败后避开对方", async t => {
  const { page } = mount(t);
  await page.onShow();
  for (const me of [0, 1]) {
    const game = friendGame({ me, members: [{name:"北", avatarPreset:"island"}, {name:"南", avatarPreset:"fox"}] });
    page.showGame(game);
    const expected = ["avatars/island.jpg", "avatars/fox.jpg"];
    for (const player of page.data.players) assert.equal(player.fallback, expected[player.seat]);
    game.members[1].avatarUrl = "/avatars/girl-braids.jpg";
    game.members[1].avatarPreset = "girl-braids";
    page.showGame(game);
    const index = 1 - me;
    assert.match(page.data.players[index].image, /girl-braids\.jpg$/);
    page.avatarError(event({ index }));
    assert.equal(page.data.players[index].image, "");
    assert.notEqual(page.data.players[index].fallback, expected[0]);
    assert.doesNotMatch(page.data.players[index].fallback, /girl-|boy-/);
  }
});

test("按钮落子与同点确认共用预选，换点或取消后旧按钮不会下错位置", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.data.draft = { ...page.data.draft, mode: "ai", first: "host", seconds: 30 };
  page.start();
  const started = page.game.startedAt;
  const area = page.data.area;
  tap(page, 0);
  assert.equal(page.data.selected, 0);
  page.cancelSelection(event({ point: 0 }));
  assert.equal(page.data.selected, -1);
  page.confirmMove(event({ point: 0 }));
  tap(page, 112);
  tap(page, 115);
  page.confirmMove(event({ point: 112 }));
  page.cancelSelection(event({ point: 112 }));
  assert.equal(page.data.selected, 115);
  assert.equal(page.data.cells[page.data.selected].label, "K8");
  assert.equal(page.game.startedAt, started);
  assert.deepEqual(page.game.moves, []);
  assert.deepEqual(page.data.area, area);
  page.zoomBoard();
  page.cancelTouch();
  page.confirmMove(event({ point: 115 }));
  page.confirmMove(event({ point: 115 }));
  assert.deepEqual(page.game.moves, [115]);
  assert.equal(page.data.selected, -1);
  page.local("move", 129);
  page.touchStart({ touches: [{ clientX: 12, clientY: 20 }] });
  tap(page, 127);
  tap(page, 115);
  assert.equal(page.data.selected, 127);
  assert.match(page.data.toastText, /已有棋子/);
  page.setPreference({ ...event({key:"confirm"}), detail:{value:false} });
  assert.equal(page.data.selected, -1);
  page.confirmMove(event({ point: 127 }));
  assert.equal(page.game.moves.length, 2);
});

test("联机确认按钮核对当前行棋权、限时和提交状态，失败重连后可重新确认", async t => {
  const { page } = mount(t);
  await page.onShow();
  const g = friendGame({me: 1, black: 0, moves: [112]});
  page.showGame(g);
  const sent = [];
  page.api.send = async payload => {
    if (payload.action === "sync") return { code:g.code, version:g.version, now:Date.now() };
    sent.push(payload);
    if (sent.length === 1) throw Error("timeout");
    return { ...g, version:4, moves:[112,0], now:Date.now() };
  };
  const button = event({ point:0 });
  tap(page, 0);
  for (const key of ["sheet","busy","propTray","disconnected"]) {
    page.setData({ [key]: true });
    await page.confirmMove(button);
    page.setData({ [key]: false });
  }
  page.clockOffset = 31000;
  await page.confirmMove(button);
  page.clockOffset = 0;
  assert.equal(sent.length, 0);
  const pending = page.confirmMove(button);
  page.cancelSelection(button);
  await page.confirmMove(button);
  await pending;
  assert.equal(page.data.pendingPoint, 0);
  assert.equal(page.data.disconnected, true);
  assert.equal(sent.length, 1);
  await page.sync();
  assert.equal(page.data.selected, 0);
  await page.confirmMove(button);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], {action:"move", code:g.code, version:3, point:0});
  assert.equal(page.data.last, 0);
  assert.equal(page.data.canPlay, false);
  assert.equal(page.data.selected, -1);
});

test("逐手复盘后回到终局停止播放，恢复末手与五连，保留再战邀请", async t => {
  const { page } = mount(t);
  await page.onShow();
  const offer = { action: "rematch", by: 1, until: Date.now() + 20000 };
  page.showGame(friendGame({ phase:"result", moves:[0,15,1,16,2,17,3,18,4], winner:0, reason:"五连", offer }));
  page.toggleReplay();
  assert.equal(page.data.last, -1);
  page.seek(8);
  assert.equal(page.data.cells[page.data.last].label, "D2");
  assert.equal(page.data.stroke, "");
  page.backToEnd();
  assert.equal(page.data.replaying, false);
  assert.equal(page.data.step, page.data.count);
  assert.equal(page.data.cells[page.data.last].label, "E1");
  assert.ok(page.data.stroke);
  assert.equal(page.data.offer.action, "rematch");
});

test("上下信息行预留固定高度，限时、语音、申请和小屏都能显示完整棋盘", () => {
  const game = friendGame();
  function height(windowHeight, extra = {}, zoom = true) {
    const info = { windowHeight, windowWidth:390, screenHeight:windowHeight + 80, safeArea:{ bottom:windowHeight + 46 } };
    return board.area(info, zoom, { ...game, ...extra }, false).height;
  }
  assert.equal(height(750, {}, false), 382);
  assert.equal(height(750), 750 - 34 - 280);
  assert.equal(height(667), 667 - 34 - 214);
  assert.equal(height(476), 476 - 34 - 189);
  assert.equal(height(476, { voiceEpoch:1, offer:{by:1} }), 476 - 34 - 189 - (132 - 48));
  assert.equal(height(476, { voiceEpoch:1, offer:{by:0} }), height(476) - 54);
  assert.equal(height(667, { voiceEpoch:0 }), height(667) - 56);
  assert.ok(height(667, { voiceEpoch:1, offer:{by:1} }) <= 667 - 34 - 214 - 56 - (124 - 56));
});

test("放大后在棋盘底边预选，好友申请消失时平移不越界", async t => {
  const { page } = mount(t);
  await page.onShow();
  const offer = { action: "draw", by: 1, until: Date.now() + 20000 };
  const g = friendGame({ offer });
  page.showGame(g);
  page.zoomBoard();
  const { height, board: size } = page.data.area;
  page.onPan({ detail: { x: 0, y: height - size, source: "touch" } });
  tap(page, 210);
  page.showGame({ ...g, version: 4, offer: null });
  assert.equal(page.data.selected, 210);
  assert.ok(page.data.area.height > height);
  assert.equal(page.pan.y, page.data.area.height - size);
  assert.doesNotMatch(page.data.panEdges, /south/);
});

test("复盘中收到再战邀请保留进度，过期、旧版本和重复回应不会提交", async t => {
  const { page } = mount(t);
  await page.onShow();
  const game = friendGame({ phase: "result", moves: [0,15,1,16,2,17,3,18,4], reason: "五连", winner: 0 });
  page.showGame(game);
  assert.deepEqual(Object.keys(page.data.stones).filter(p => page.data.stones[p].winning), ["0","1","2","3","4"]);
  page.seek(4);
  const offer = { action: "rematch", by: 1, until: Date.now() + 25000 };
  page.showGame({ ...game, offer, version: 4 });
  assert.equal(page.data.step, 4);
  assert.equal(page.data.stroke, "");
  assert.equal(page.data.offer.accept, "接受邀请");
  const sent = [];
  page.api.send = async req => {
    sent.push(req);
    return { ...game, now: Date.now(), version: 5 };
  };
  const reply = version => page.respond(event({ version, yes: "no" }));
  await reply(3);
  page.clockOffset = 26000;
  await reply(4);
  assert.equal(sent.length, 0);
  page.clockOffset = 0;
  await Promise.all([reply(4), reply(4)]);
  assert.deepEqual(sent.map(r => [r.action, r.yes]), [["respond", false]]);
  assert.equal(page.data.step, 4);
  assert.equal(page.data.offer, null);
});

test("发出的再战邀请区分被拒、过期、好友离开，离开确认不会直接退房", async t => {
  const { page } = mount(t);
  await page.onShow();
  const game = friendGame({ phase: "result", moves: [0,1], reason: "认输", winner: 1 });
  const offer = { action: "rematch", by: 0, until: Date.now() + 25000 };
  page.showGame({ ...game, offer });
  page.seek(1);
  page.back();
  assert.equal(page.data.sheet, "confirm");
  page.closeSheet();
  page.api.send = async () => ({ ...game, version: 4, now: Date.now() });
  await page.sync();
  assert.equal(page.data.resultNotice, "小禾暂时不想再来一局");
  page.showGame({ ...game, version: 5, offer });
  assert.equal(page.data.resultNotice, "");
  page.api.send = async () => ({ ...game, version: 6, now: offer.until });
  await page.sync();
  assert.equal(page.data.resultNotice, "邀请已过期");
  page.roomClosed(game.code, true);
  assert.equal(page.data.ended, true);
  assert.equal(page.data.step, 1);
});

test("设置中收到悔棋保留设置，独立计算手数和回应时间，重连前禁止提交", async t => {
  const { page } = mount(t);
  await page.onShow();
  const offer = { action: "undo", by: 1, until: Date.now() + 12000 };
  const game = friendGame({ moves: [0, 1], startedAt: Date.now() - 25000, offer });
  page.showGame(game);
  assert.equal(page.data.offer.undoSteps, 1);
  assert.equal(page.data.remaining, 5);
  assert.equal(page.data.offerSeconds, 12);
  page.openSheet(event({sheet:"settings"}));
  page.openSheet(event({sheet:"rules"}));
  page.closeSheet();
  assert.equal(page.data.sheet, "settings");
  page.api.send = async () => ({ ...game, version: 4, moves: [0,1,2], now: Date.now() });
  await page.sync();
  assert.equal(page.data.sheet, "settings");
  assert.equal(page.data.offer.undoSteps, 2);
  page.closeSheet();
  page.showGame(game);
  page.api.send = async () => { throw Error("offline"); };
  await page.sync();
  tap(page, 12);
  assert.equal(page.data.selected, -1);
  let sends = 0;
  page.api.send = async () => { sends++; return { ...game, now: Date.now() }; };
  await page.respond(event({ version:3, yes:"yes" }));
  assert.equal(sends, 0);
  await page.sync();
  tap(page, 12);
  assert.equal(page.data.selected, 12);
});

test("手动加入保留输入并定位错误，认输确认可取消，局面改变后不可误提交", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.openSheet(event({sheet:"join"}));
  page.setData({joinCode:"123456", joinPassword:"12", "draft.name":"小禾"});
  page.join();
  assert.equal(page.data.errorField, "joinPassword");
  assert.equal(page.data.joinCode, "123456");
  page.closeSheet();
  page.setData({"draft.first":"host"});
  page.startLocal();
  const resign = () => page.confirmAction(event({action:"resign"}));
  resign();
  assert.equal(page.data.sheet, "confirm");
  page.closeSheet();
  assert.equal(page.data.phase, "playing");
  resign();
  page.local("move", 112);
  page.commitAction();
  assert.equal(page.data.phase, "playing");
  assert.equal(page.data.sheet, "");
  resign();
  page.commitAction();
  assert.equal(page.data.phase, "result");
  assert.equal(page.data.reason, "认输");
});

test("短屏再战留足回放与按钮空间，局内收到申请不丢预选，认输确认仅在走棋后失效", async t => {
  const { page } = mount(t);
  await page.onShow();
  wx.getWindowInfo = () => ({ windowWidth:320, windowHeight:510 });
  const g = friendGame({moves:[1,2]});
  page.showGame(g);
  tap(page, 13);
  const offer = { action:"draw", by:1, until:Date.now() + 15000 };
  page.showGame({ ...g, version:4, offer });
  assert.equal(page.data.selected, 13);
  page.confirmAction(event({ action:"resign" }));
  page.api.send = async () => ({ ...g, version:5, now:Date.now() });
  await page.sync();
  assert.equal(page.data.sheet, "confirm");
  page.api.send = async () => ({ ...g, version:6, moves:[1,2,13], now:Date.now() });
  await page.sync();
  assert.equal(page.data.sheet, "");
  page.showGame({ ...g, phase:"result", reason:"认输", version:7, offer:{ ...offer, action:"rematch" } });
  assert.ok(page.data.area.height + 56 + 50 + 116 + 3*6 + 6 + 10 <= 510);
});

test("五子棋本地备用码在缩略图、放大与收起后都能解出同一邀请", async t => {
  const { page } = mount(t, {from:"discover"});
  await page.onShow();
  const drawn = captureCodes(links);
  page.api.send = async ({action}) => {
    if (action === "qr") throw Error("unavailable");
    return friendGame({ phase:"waiting", invite, members:[{name:"北"}], now:Date.now() });
  };
  await page.command("create", { password:"098765" });
  await page.showQr();
  page.closeSheet({ type:"tap" });
  require("../utils/sheet-motion").finishSheetClose(page);
  const expected = {from:"discover",invite};
  assert.deepEqual(drawn, [["chess-preview",expected],["chess-invite",expected],["chess-preview",expected]]);
});

test("首次进入的失效邀请会提示，手动入房被拒后仅标记密码框且保留原值", async t => {
  const { page } = mount(t, { invite: "invalid" });
  await page.onShow();
  assert.match(page.data.toastText, /重新获取/);
  page.openSheet(event({ sheet:"join" }));
  page.setData({ joinCode:"123456", joinPassword:"1234", "draft.name":"北" });
  page.api.send = async () => { throw { code:"score_room_password_invalid" }; };
  await page.join();
  assert.equal(page.data.errorField, "joinPassword");
  assert.equal(page.data.joinPassword, "1234");
  assert.equal(page.data.draft.name, "北");
  assert.equal(page.data.busy, false);
});

test("过期申请在短屏只提示一次，局内走棋导致的撤销不报拒绝", async t => {
  const { page } = mount(t);
  await page.onShow();
  wx.getWindowInfo = () => ({ windowWidth:320, windowHeight:510 });
  const game = friendGame({ moves:[0, 1] });
  const offer = { action:"draw", by:0, until:Date.now() + 12000 };
  page.showGame({ ...game, offer });
  page.api.send = async () => ({ ...game, version:4, now:offer.until });
  await page.sync();
  assert.equal(page.data.turnNotice, "申请已过期");
  page.setData({ turnNotice:"" });
  await page.sync();
  assert.equal(page.data.turnNotice, "");
  page.showGame({ ...game, version:5, offer });
  page.showGame({ ...game, version:6, moves:[0,1,2], now:Date.now() });
  assert.equal(page.data.turnNotice, "");
});

test("接收再战邀请时不停回放，服务端确认后停止，继承累计比分", async t => {
  const { page } = mount(t);
  await page.onShow();
  const game = friendGame({ phase:"result", moves:[0,1,2,3], reason:"认输", winner:1, score:[0,1] });
  page.showGame(game);
  page.toggleReplay();
  page.seek(2);
  const offer = { action:"rematch", by:1, until:Date.now() + 25000 };
  page.showGame({ ...game, version:4, offer });
  assert.equal(page.data.step, 2);
  assert.equal(page.data.replaying, true);
  page.api.send = async () => friendGame({ version:5, round:2, score:[0,1], now:Date.now() });
  await page.respond(event({ version:4, yes:"yes" }));
  assert.equal(page.data.phase, "playing");
  assert.equal(page.data.replaying, false);
  assert.equal(page.data.step, 0);
  assert.equal(page.data.score, "0 : 1");
});

test("单点练习存档保留用时和选项，离开、覆盖和重开不会误改先手", async t => {
  const { page, storage } = mount(t);
  let alert;
  wx.enableAlertBeforeUnload = options => { alert = options.message; };
  wx.disableAlertBeforeUnload = () => { alert = ""; };
  await page.onShow();
  page.switchMode(event({ mode:"join" }));
  page.choose(event({field:"first", value:"host"}));
  page.choose(event({field:"seconds", value:"30"}));
  page.setPreference({ ...event({key:"confirm"}), detail:{value:false} });
  const settings = storage.get("funbox.gomoku.settings.v1");
  assert.equal(settings.seconds, 30);
  assert.equal(settings.mode, "ai");
  assert.equal(settings.confirm, false);
  assert.equal(settings.password, undefined);
  page.start();
  assert.ok(alert);
  const faces = page.data.players.map(p => p.fallback);
  assert.equal(new Set(faces).size, 2);
  tap(page, 112);
  assert.deepEqual(page.game.moves, [112]);
  page.local("move", 97);
  page.game.startedAt -= 9000;
  page.showConfirmation("quit");
  page.commitAction();
  assert.equal(alert, "");
  assert.equal(page.data.resumePractice, true);
  page.start();
  assert.equal(page.data.confirmation.action, "overwrite");
  page.setData({ sheet:"", confirmation:null });
  page.resumeLocal();
  assert.deepEqual(page.data.players.map(p => p.fallback), faces);
  assert.deepEqual(page.game.moves,[112,97]);
  assert.ok(page.data.remaining <= 21 && page.data.remaining >= 20);
  page.showConfirmation("restart");
  page.commitAction();
  assert.equal(page.game.black,0);
  assert.equal(page.game.round,1);
  assert.deepEqual(page.game.moves,[]);
  page.local("resign");
  page.back();
  assert.equal(page.data.resumePractice,false);
});

test("提交失败先核对棋局，同版本解除待确认且保留预选，不重复提交", async t => {
  const { page } = mount(t);
  await page.onShow();
  const g = friendGame();
  page.showGame(g);
  let calls = 0;
  page.api.send = async payload => {
    if (payload.action === "sync") return { code:g.code, version:g.version, now:Date.now() };
    calls++;
    throw Object.assign(Error("timeout"),{isNetworkError:true});
  };
  tap(page, 3);
  const task = tap(page, 3);
  assert.equal(page.data.pendingPoint,3);
  assert.equal(page.data.count,0);
  await task;
  tap(page,4); tap(page,4);
  assert.equal(calls,1);
  assert.equal(page.data.pendingPoint,3);
  assert.equal(page.data.disconnected,true);
  await page.sync();
  assert.equal(page.data.disconnected,false);
  assert.equal(page.data.retrying,false);
  assert.equal(page.data.pendingPoint,-1);
  assert.equal(page.data.selected,3);
  assert.equal(page.data.canPlay,true);
});

test("缩放手拖后可回到上次绑定的原点，提示计算不能覆盖新预选", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.data.draft = { ...page.data.draft, mode:"ai", first:"host" };
  page.start();
  tap(page,0);
  page.zoomBoard();
  page.onPan({ detail:{x:-200,y:-50,source:"touch"} });
  const writes = [];
  const set = page.setData.bind(page);
  page.setData = (patch,cb) => { if ("x" in patch) writes.push(patch.x); set(patch,cb); };
  page.layoutBoard(true);
  assert.deepEqual(writes.slice(-2),[-200,0]);
  const pending = page.hint();
  tap(page,1);
  await pending;
  assert.equal(page.data.selected,1);
  assert.equal(page.data.hint,-1);
});

test("拖到边界只提示可继续移动的方向，惯性滑停不落子，重开清空空盘预选", async t => {
  const {page} = mount(t);
  await page.onShow();
  page.data.draft = {...page.data.draft, mode:"ai", first:"host"};
  page.start();
  page.zoomBoard();
  page.onPan({detail:{x:0,y:0,source:"friction"}});
  assert.equal(page.data.panEdges,"east south");
  page.touchStart({touches:[{clientX:2,clientY:2}]});
  tap(page,0);
  assert.equal(page.data.selected,-1);
  page.zoomBoard();
  page.touchStart({touches:[{clientX:2,clientY:2}]});
  tap(page,0);
  assert.equal(page.data.selected,0);
  page.showConfirmation("restart");
  page.commitAction();
  assert.equal(page.data.selected,-1);
});

test("预选轮询与明确拒绝不会吞掉落点，超时后以服务端新版本为准", async t => {
  const {page} = mount(t);
  await page.onShow();
  const g = friendGame();
  page.showGame(g);
  let finish;
  page.api.send = () => new Promise(resolve=>{finish=resolve;});
  const old = page.sync();
  tap(page,5);
  let reject;
  page.api.send = () => new Promise((_,fail)=>{reject=fail;});
  const move = tap(page,5);
  finish({...g,now:Date.now()});
  await old;
  assert.equal(page.data.pendingPoint,5);
  reject({statusCode:400,code:"score_invalid_input"});
  await move;
  assert.equal(page.data.pendingPoint,-1);
  assert.equal(page.data.selected,5);
  page.api.send = async () => {throw {isNetworkError:true};};
  await tap(page,5);
  assert.equal(page.data.pendingPoint,5);
  page.api.send = async () => ({...g,version:4,moves:[5],now:Date.now()});
  await page.sync();
  assert.equal(page.data.pendingPoint,-1);
  assert.equal(page.data.selected,-1);
  assert.equal(page.data.count,1);
  assert.equal(page.data.canPlay,false);
});

test("续练按身份隔离，非法偏好回到默认值，登录后不会续上游客棋局", async t => {
  const {page,storage} = mount(t);
  storage.set("funbox.gomoku.settings.v1",{mode:"local",level:"other",first:"red",seconds:90,confirm:"no"});
  await page.onShow();
  assert.equal(page.data.confirm,true);
  assert.equal(page.data.draft.mode,"friend");
  assert.equal(page.data.draft.level,"medium");
  assert.equal(page.data.draft.first,"random");
  assert.equal(page.data.draft.seconds,0);
  page.data.draft = {...page.data.draft,mode:"ai",first:"host"};
  page.start();
  page.local("move",112);
  page.onHide();
  storage.set("accessToken","a");
  storage.set("funboxUser",{id:"a"});
  await page.onShow();
  assert.equal(page.data.resumePractice,false);
  page.onHide();
  storage.delete("accessToken");
  storage.delete("funboxUser");
  await page.onShow();
  assert.equal(page.data.resumePractice,true);
  page.resumeLocal();
  assert.deepEqual(page.game.moves,[112]);
});

test("过期好友房间不会挡住续练，未过期仍优先回桌", async t => {
  const {page,storage} = mount(t);
  await page.onShow();
  page.data.draft = {...page.data.draft,mode:"ai",first:"host"};
  page.start();
  page.local("move",112);
  storage.set(page.api.storage,{code:"664411",idleUntil:Date.now()-1000});
  page.toEntry();
  assert.equal(page.data.resumeCode,"");
  assert.equal(page.data.resumePractice,true);
  storage.set(page.api.storage,{code:"664411",idleUntil:Date.now()+180000});
  page.toEntry();
  assert.equal(page.data.resumeCode,"664411");
});

test("好友入座只在房主端提醒一次，分享封面从在线清单获取且不携带密码", async t => {
  const {page} = mount(t);
  await page.onShow();
  const cues = [];
  wx.vibrateShort = ({type}) => cues.push(type);
  page.audio.play = cue => cues.push(cue);
  const room = {phase:"waiting", code:"702000", title:"好友棋局", invite, first:"host",
    me:0, members:[{name:"北"}], moves:[], seconds:0, idleUntil:Date.now()+600000};
  let version = 0;
  page.api.send = async ({action}) => {
    if (action === "qr") throw new Error("备用码");
    return {...structuredClone(room), version:++version, now:Date.now()};
  };
  await page.command("create",{password:"011223"});
  const share = page.onShareAppMessage();
  assert.match(share.imageUrl,/^https:\/\/xwhub\.cn\/miniprogram\/gomoku\/invite\.[0-9a-f]{40}\.jpg$/);
  assert.ok(!JSON.stringify(share).includes("011223"));
  room.members.push({name:"南"});
  await page.sync();
  await page.sync();
  assert.deepEqual(cues,["light","on"]);
});
