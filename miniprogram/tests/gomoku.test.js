const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { PNG } = require("pngjs");
const { defaults, catalog } = require("../utils/template-contract");
const { getFeatureEntriesSnapshot } = require("../utils/feature-entries");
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
      } else if (o.url.includes("/templates/")) {
        o.success({ statusCode: 200, data: { pageKey: key, revision: 3, contract: 3, actions: [], spec } });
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
  assert.equal(getFeatureEntriesSnapshot("home").entries.gomoku, "visible");
  assert.equal(getFeatureEntriesSnapshot("recent").entries.gomoku, "hidden");
  assert.deepEqual(routes, Array(3).fill("/pages/index/index"));
  feature.visiblePlacements = ["recent", "discover"];
  feature.maintenance = true;
  await page.retryTemplate();
  assert.match(page.data.tplMessage, /维护/);
  assert.equal(requests.some(o => /templates|gomoku/.test(o.url)), false);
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
  page.game = { invite, title: draft.title };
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
  page.hint();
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
  let version = 0;
  page.api.send = async ({ action }) => {
    if (action === "qr") throw new Error("小程序码不可用");
    return { ...structuredClone(room), version: ++version, now: Date.now() };
  };
  await page.command("create", { password: "012345" });
  assert.equal(page.data.owner, true);
  assert.equal(page.data.roomPassword, "012345");
  assert.equal(page.data.seats, 1);
  assert.equal(page.data.players[1].name, "等待好友");
  await page.showQr();
  assert.equal(page.data.sheet, "qr");
  assert.equal(page.data.localQr, true);
  room.members.push({ name: "南" });
  await page.sync();
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.seats, 2);
  assert.equal(page.data.players[1].name, "南");
  room.members.pop();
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

  const wxml = fs.readFileSync(path.join(root, "packages/gomoku/table/index.wxml"), "utf8");
  const seats = wxml.slice(wxml.indexOf("region.type === 'seats'"), wxml.indexOf("</scroll-view>"));
  assert.match(seats, /wx:if="{{owner}}"[\s\S]*wx:if="{{seats === 1}}"[\s\S]*open-type="share"[\s\S]*bindtap="showQr"/);
  assert.match(seats, /<button wx:elif="{{seats === 2}}"[^>]*bindtap="startRoom"/);
  assert.match(seats, /wx:else[^>]*>已入座，等待房主开局/);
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
  const page = file("index.wxml"), css = file("index.wxss");
  for (const template of ["room-mode-tabs", "room-create-info", "room-create-editor"]) {
    assert.ok(page.includes('is="' + template + '"'));
  }
  assert.match(css, /@import ".*score-entry\.wxss"/);
  assert.match(page, /class="top row card/);
  assert.match(css, /\.gomoku\.theme-winter\s*\{[^}]*--sheet:#[a-f0-9]{6};/);
  assert.match(css, /\.sheet\s*\{[^}]*background:var\(--sheet\)/);
  assert.doesNotMatch(page, /同屏|region\.local|左方先手|右方先手/);
});

test("发现、搜索和最近使用共用主包内的透明五子棋插画，浅色卡片上能看清棋盘和黑白棋子", () => {
  const icon = "assets/icons/gomoku.png";
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const card = read("templates/discover-entry.wxml").split('<template name="discover-gomoku">')[1].split("</template>")[0];
  const recent = read("pages/discover/panel.wxml").split('class="recent-row"')[1].split("</scroll-view>")[0];
  for (const markup of [card, recent]) {
    assert.ok(markup.includes('src="/' + icon + '" mode="aspectFit"'));
  }
  const { packOptions } = require("../project.config.json");
  assert.ok(!packOptions.ignore.some(rule => icon === rule.value || icon.startsWith(rule.value + "/")));
  const { width, height, data } = PNG.sync.read(fs.readFileSync(path.join(root, icon)));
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

test("首页无独立棋局卡片，发现和最近使用兼容主题，离线棋盘资源随包可用", () => {
  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(root, "../scripts/sync-mini-gomoku.cjs"), "--check"]);
  const file = name => fs.readFileSync(path.resolve(root, name), "utf8");
  const { featureView } = require("../packages/admin/utils/feature");
  const entry = featureView({ id: "gomoku", placements: ["home","discover","recent"], visiblePlacements: ["home"] });
  assert.equal(entry.visibleLabel, "首页输码和回桌");
  assert.doesNotMatch(file("pages/index/panel.wxml"), /openGomoku|gomoku-icon|discover-gomoku/);
  assert.doesNotMatch(file("pages/index/panel.js"), /openGomoku/);
  assert.doesNotMatch(file("templates/discover-entry.wxml") + file("utils/discover-entries.js"), /同屏/);
  for (const theme of ["theme-winter","theme-new-year","festive","role-skin"]) {
    assert.ok(file("templates/discover-entry.wxss").includes("." + theme + " .gomoku-entry"));
  }
  assert.match(file("pages/discover/panel.wxml"), /item.id === 'gomoku'/);
  assert.match(file("packages/discover/index/index.wxml"), /discover-gomoku/);
  assert.equal(board.cells[224].label, "O15");
  const { packOptions } = require("../project.config.json");
  for (const name of ["keyboard-clay.png", "scan-clay.png"]) {
    const icon = "assets/icons/" + name;
    assert.ok(file("packages/gomoku/table/index.wxml").includes('src="/' + icon + '"'));
    assert.ok(!packOptions.ignore.some(rule => icon === rule.value || icon.startsWith(rule.value + "/")));
    const { data } = PNG.sync.read(fs.readFileSync(path.join(root, icon)));
    assert.ok(data.some((v,i) => i % 4 === 0 && v < 110 && data[i+3] > 200));
  }
  const dir = "packages/gomoku/art";
  assert.ok(packOptions.include.some(item => item.value === dir));
  for (const asset of ["pieces.png","maple.jpg","invite.jpg","girl-braids.jpg","cat.jpg","move.wav"]) {
    const name = dir + "/" + asset;
    assert.ok(!packOptions.ignore.some(rule => name === rule.value || name.startsWith(rule.value + "/")));
    const bytes = fs.readFileSync(path.join(root, name));
    if (name.endsWith(".png")) assert.equal(PNG.sync.read(bytes).width, 736);
    if (name.endsWith(".jpg")) {
      assert.equal(bytes.readUInt16BE(0), 0xffd8);
      assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9);
    }
    if (name.endsWith(".wav")) assert.equal(bytes.toString("ascii",8,12),"WAVE");
  }
});
