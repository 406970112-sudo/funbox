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
const links = require("../utils/xiangqi-link");
const match = require("../packages/xiangqi/match");
const board = require("../utils/xiangqi-board");

const root = path.resolve(__dirname, "..");
const key = "game.xiangqi";
const invite = "aB_-123456789012345678";
const event = dataset => ({ currentTarget: { dataset } });
const tap = (page, point) => page.tapCell(event({ point }));
const windowInfo = { windowWidth: 390, windowHeight: 750, screenHeight: 844, safeArea: { bottom: 810 } };

function mount(t, opts = {}) {
  const requests = [], routes = [], storage = new Map();
  const feature = { id: "xiangqi", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["home", "discover", "recent"] };
  const history = { ...feature, id: "game-history", visiblePlacements: ["profile"] };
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
        o.success({ statusCode: 200, data: { viewerRole: storage.get("accessToken") ? "normal" : "", features: [feature,history] } });
      } else if (o.url.includes("/page-entry/game.xiangqi?")) {
        const placement = new URL(o.url).searchParams.get("placement");
        if (!feature.enabled || !feature.visiblePlacements.includes(placement)) {
          o.success({ statusCode: 403, data: { error: "mini_feature_restricted" } });
        } else if (feature.maintenance) {
          o.success({ statusCode: 503, data: { error: "mini_feature_maintenance" } });
        } else {
          o.success({ statusCode: 200, data: { access: "visible", features: [feature, history],
            viewerRole: storage.get("accessToken") ? "normal" : "", pageKey: key, revision: 3, contract: 3, actions: [], spec } });
        }
      } else if (o.url.endsWith("/theme")) o.success({ statusCode: 200, data: {} });
      else if (o.data.action === "guest") o.success({ statusCode: 200, data: { key: "guest" } });
      else if (o.url.includes("/xiangqi?")) controller.reply?.(o);
      else o.success({ statusCode: 404, data: { error: "score_not_found" } });
      return { abort() {} };
    },
  };
  global.Page = page => { controller = page; };
  delete require.cache[require.resolve("../packages/xiangqi/table/index")];
  require("../packages/xiangqi/table/index");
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

const mate = [7069,1982,8182,120,6933,2523,3329,724,8281,3544,8869,2736,5849,18,6467,222,6253,4453,
  6051,3645,5445,5362,8962,862,6962,2441,4536,2001,6731,513,3134,4134,8367,112,2902];
const waitingRoom = () => ({
  code: "523415", title: "象棋好友局", first: "host", phase: "waiting", invite,
  me: 0, members: [{ name: "北" }], moves: [], seconds: 30, version: 1,
  idleUntil: Date.now() + 600000, now: Date.now(),
});
const respond = (req, data) => req.success({ statusCode: 200, data });

test("象棋入口受限时不展示，邀请卡和扫码保留入口来源并且免密入座", async t => {
  const { page, routes, feature, requests } = mount(t, { scene: "xqr_" + invite, from: "home" });
  assert.equal(catalog[key].route, links.page.slice(1));
  assert.equal(page._tplPlacement, "recent");
  assert.equal(links.inviteFrom("gmd_" + invite), null);
  assert.equal(links.inviteFrom("xqh_bad"), null);
  assert.equal(links.inviteFrom("https://example.com/?invite=xqd_" + invite), null);
  for (const from of ["home", "discover", "recent"]) {
    const url = encodeURIComponent(links.invitePath(invite, from).slice(1).replace("invite=", "scene="));
    assert.deepEqual(links.inviteFrom(url), { invite, from });
  }
  feature.maintenance = true;
  await page.onShow();
  assert.equal(page.data.tplReady, false);
  assert.equal(searchTools("象棋", {}).length, 0);
  feature.maintenance = false;
  await page.retryTemplate();
  assert.equal(page.data.tpl.sections.intro.title, "管理端发布的标题");
  assert.equal(page.data.sheet, "invite");
  assert.equal(getRecentTools()[0].id, "xiangqi");
  assert.equal(searchTools("楚河", getFeatureEntriesSnapshot("discover").entries)[0].id, "xiangqi");
  assert.equal(discoverPath("xiangqi", false, "recent"), links.page + "?from=recent");
  page.reply = req => respond(req, { ...waitingRoom(), invite: "", me: 1, members: [{name:"北"},{name:"南"}] });
  page.setCreateField("name","南");
  await page.join();
  const req = requests.find(o => o.data?.action === "join");
  assert.equal(req.data.invite, invite);
  assert.ok(!req.data.password);
  assert.equal(page.data.seats, 2);
  assert.equal(page.data.owner, false);
  assert.equal(page.data.sheet, "");
  assert.ok(!requests.some(o => o.data?.action === "qr"));
  wx.scanCode = o => o.success({path: "packages/xiangqi/table/index?scene=xqd_" + invite});
  page.scan();
  assert.equal(routes.at(-1), links.invitePath(invite, "discover"));
});

test("房主建房自动显示邀请码，分享只带邀请凭证，满座后收起，开局实时校验轮次", async t => {
  const { page, requests } = mount(t, { from: "discover" });
  await page.onShow();
  let pending;
  const room = waitingRoom();
  page.reply = req => {
    if (req.data.action === "qr") pending = req;
    else if (req.data.action === "sync" && req.data.version === room.version) {
      respond(req, { code: room.code, version: room.version, now: Date.now() });
    } else respond(req, structuredClone(room));
  };
  const drawn = captureCodes(links);
  page.setCreateField("name", "北");
  page.setCreateField("password", "094321");
  await page.start();
  await page.sync();
  assert.equal(page.data.disconnected, false);
  assert.equal(page.data.phase, "waiting");
  assert.equal(page.data.roomPassword, "094321");
  assert.equal(getRecentScoreRoom().gameType, "xiangqi");
  assert.equal(page.data.sheet, "");
  assert.equal(pending.data.code, room.code);
  const share = page.onShareAppMessage();
  assert.equal(share.path, links.invitePath(invite, "discover"));
  assert.match(share.title, /象棋.*免密加入/);
  assert.doesNotMatch(JSON.stringify(share), /094321|523415/);
  assert.equal(page.data.sheet, "");
  respond(pending, { inviteScene: "xqd_" + invite });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(drawn, [["chess-preview", {from:"discover",invite}]]);
  await page.showQr();
  assert.deepEqual(drawn.at(-1), ["chess-invite", {from:"discover",invite}]);
  assert.equal(page.data.sheet, "qr");
  room.members.push({name:"南"});
  room.invite = "";
  room.version++;
  await page.sync();
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.localQr, false);
  assert.equal(page.data.seats, 2);
  assert.doesNotMatch(page.onShareAppMessage().path, /invite/);
  Object.assign(room, { phase:"playing", round:1, black:1, elapsed:[0,0], startedAt:Date.now(), score:[0,0], version:3 });
  await page.startRoom();
  tap(page, 19);
  assert.equal(page.data.selected, -1);
  tap(page, 70);
  await page.sync();
  assert.equal(page.data.disconnected, false);
  assert.equal(page.data.selected, 70);
  room.version++;
  room.moves.push(7069);
  const move = tap(page, 69);
  tap(page, 69);
  await move;
  assert.equal(page.data.canPlay, false);
  assert.equal(page.data.cells[69].glyph, "炮");
  assert.deepEqual(requests.filter(o => o.data?.action === "move").map(o => o.data.point), [7069]);
  room.version++;
  room.moves.push(1982);
  await page.sync();
  assert.equal(page.data.flash, "");
  assert.equal(page.data.capturedGlyph, "馬");
  assert.equal(page.data.canPlay, true);
  assert.equal(page.data.canUndo, true);
});

test("象棋断线后只有当前房间同版本的有效心跳能代替完整房间数据", async t => {
  const { page } = mount(t);
  await page.onShow();
  const room = waitingRoom();
  page.api.send = async ({ action }) => action === "qr" ? { inviteScene: "xqh_" + invite } : room;
  await page.command("create", { password: "012345" });
  page.api.send = async () => { throw Error("offline"); };
  await page.sync();
  assert.equal(page.data.disconnected, true);
  const heartbeat = { code: room.code, version: room.version, now: Date.now() };
  for (const patch of [{ code: "123456" }, { version: 2 }, { now: undefined }]) {
    page.api.send = async () => ({ ...heartbeat, ...patch });
    await page.sync();
    assert.equal(page.data.disconnected, true);
  }
  page.api.send = async () => heartbeat;
  await page.sync();
  assert.equal(page.data.disconnected, false);
  assert.equal(page.data.seats, 1);
});

test("人机选子、提示、音效、悔棋、将死与历史棋局复盘", async t => {
  const { page, storage, routes } = mount(t);
  storage.set("accessToken", "first");
  storage.set("funboxUser", { id: "a", displayName: "北" });
  const cues = [];
  await page.onShow();
  page.audio.play = cue => cues.push(cue);
  page.switchMode(event({ mode:"join" }));
  page.start();
  assert.equal(page.data.cells.filter(c => c.glyph).length, 32);
  assert.equal(page.data.cells[85].glyph, "帅");
  assert.equal(page.data.area.width, 374);
  assert.equal(page.data.canPlay, true);
  tap(page, 70);
  assert.equal(page.data.cells[69].mark, "target");
  tap(page, 70);
  assert.equal(page.data.selected, -1);
  await page.hint();
  assert.ok(board.legal(board.position([]),0).includes(page.data.selected * 100 + page.data.hint));
  tap(page, page.data.hint);
  assert.equal(page.data.canPlay, false);
  assert.match(cues.at(-1), /move|capture|check/);
  page.undo();
  assert.equal(page.data.count, 0);
  assert.equal(cues.at(-1), "undo");
  page.toggleSound();
  assert.equal(storage.get("funbox.xiangqi.settings.v1").sound, false);
  tap(page, 70);
  tap(page, 69);
  assert.equal(cues.at(-1), "undo");
  page.toggleSound();
  for (const p of mate.slice(1)) page.local("move",p);
  assert.equal(page.data.phase,"result");
  assert.equal(page.data.reason,"将死");
  assert.equal(page.data.score,"1 : 0");
  assert.equal(cues.at(-1), "win");
  page.seek(0);
  assert.equal(page.data.cells.filter(c => c.glyph).length, 32);
  page.seek(1);
  assert.equal(page.data.cells[69].glyph, "炮");
  page.openHistory();
  assert.equal(routes.at(-1), "/pages/game-history/index?game=games");
  page.rematch();
  assert.equal(page.game.round,2);
  const { listPractice } = require("../utils/gomoku-practice");
  const [record] = listPractice("a");
  assert.equal(record.gameType,"xiangqi");
  assert.deepEqual(record.details.moves,mate);
  assert.equal(record.details.black,false);
  assert.equal(record.outcome,"win");
  const { replayBoard } = require("../pages/game-history/games");
  const replay = replayBoard({ ...record, moves:mate, black:true }, 1);
  assert.equal(replay.cells[0].id,89);
  assert.equal(replay.cells[89-69].glyph,"炮");
  assert.equal(replay.notation,"炮二平三");
});

test("三个难度都能应手，执黑翻转、超时判负", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.switchMode(event({mode:"join"}));
  page.choose(event({field:"first",value:"guest"}));
  page.start();
  assert.equal(page.data.cells[0].id,89);
  assert.equal(page.data.canPlay,false);
  for (const level of ["easy","medium","hard"]) {
    assert.ok(board.legal(board.position([]),0).includes(match.suggest(page.game,level)));
  }
  await new Promise(resolve => setTimeout(resolve,550));
  assert.equal(page.game.moves.length,1);
  assert.equal(page.data.canUndo,false);
  page.game.startedAt -= 31000;
  page.tick();
  assert.equal(page.data.reason,"超时");
  assert.equal(page.game.winner,1);
});

test("等待房间不再支持切换同屏，旧设置不能让一人操作双方棋子", async t => {
  const { page } = mount(t);
  await page.onShow();
  assert.equal(page.data.tpl.sections.seats.sameScreen, undefined);
  assert.equal(page.sameScreen, undefined);
  const markup = fs.readFileSync(path.join(root, "packages/xiangqi/table/index.wxml"), "utf8");
  assert.doesNotMatch(markup, /sameScreen|同屏/);
  const game = match.localGame({ ...page.data.draft, mode: "local", first: "host" }, Date.now());
  page.showGame(game);
  assert.equal(game.mode, "ai");
  tap(page, 70);
  tap(page, 69);
  tap(page, 19);
  tap(page, 82);
  page.draw();
  assert.deepEqual(game.moves, [7069]);
  assert.equal(game.phase, "playing");
  assert.equal(page.data.canPlay, false);
});

test("历史棋局可以复盘旧同屏记录，不再写入新的同屏记录", t => {
  const { storage } = mount(t);
  const { savePractice, listPractice } = require("../utils/gomoku-practice");
  const legacy = { id: "local-xq-1", gameType: "xiangqi", finishedAt: 1, outcome: "win",
    details: { mode: "local", black: false, moves: mate } };
  storage.set("funbox.gomoku.practice.v1.a", [legacy]);
  savePractice("a", { ...match.localGame({ first: "host" }, 0), mode: "local", phase: "result" }, 2);
  const records = listPractice("a");
  assert.deepEqual(records, [legacy]);
  const { replayBoard } = require("../pages/game-history/games");
  assert.equal(replayBoard({ ...records[0], ...records[0].details }, 1).notation, "炮二平三");
});

test("首页输码按游戏类型查找，回桌使用象棋路径", async t => {
  const { page, requests, routes } = mount(t);
  const home = {
    ...manualJoinMethods, setData:page.setData,
    data:{...manualJoinData, homeEntry:true, reducedMotion:true, roomCode:"523415", joinPassword:"1234", nickname:"北",
      featureEntries:{roomJoin:"visible", threeCard:"visible", gomoku:"visible", xiangqi:"visible"}},
  };
  page.reply = req => respond(req,waitingRoom());
  await home.joinByCode();
  assert.equal(routes[0],links.resumePath("523415"));
  assert.equal(getRecentScoreRoom().gameType,"xiangqi");
  assert.deepEqual(requests.filter(o => o.data?.action === "join").map(o => new URL(o.url).pathname.split("/").pop()),
    ["three-card","gomoku","xiangqi"]);
});

test("象棋首屏有棋盘与棋子兜底且不依赖其他分包", () => {
  execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", path.resolve(root, "../scripts/sync-mini-xiangqi.cjs"), "--check"]);
  const file = name => fs.readFileSync(path.join(root,name),"utf8");
  const page = file("packages/xiangqi/table/index.wxml");
  assert.match(page, /region.type === 'seats'[\s\S]*src="\/templates\/board-lobby.wxml"/);
  const markup = page + file("templates/board-lobby.wxml");
  const styles = file("packages/xiangqi/table/index.wxss") + file("templates/board-ui.wxss");
  assert.doesNotMatch(markup,/一步绝杀|packages\/gomoku/);
  assert.match(markup,/is="room-create-info"/);
  assert.match(markup,/is="room-mode-tabs"/);
  assert.match(markup,/class="qr-thumb" bindtap="showQr"/);
  assert.match(markup,/<button class="primary" open-type="share">{{region.invite}}/);
  assert.match(markup,/class="face empty" open-type="share"/);
  assert.match(styles,/\.board-game\.theme-winter\s*\{[^}]*--sheet:#[a-f0-9]{6};/);
  assert.match(styles,/@import ".*score-entry.wxss"/);
  assert.match(file("pages/discover/panel.wxml"),/is="discover-xiangqi"/);
  const { packOptions } = require("../project.config.json");
  assert.ok(!packOptions.include.some(o => o.value === "packages/xiangqi/art"));
  const boardPage = file("packages/xiangqi/table/index.wxml");
  assert.doesNotMatch(boardPage, /packages\/\w+\/art\//);
  assert.match(boardPage, /gomoku\/maple.jpg/);
  assert.match(boardPage, /fb-asset/);
  assert.match(file("templates/xiangqi-board.wxss"), /radial-gradient/);
});

test("发现、搜索与最近使用共用在线透明象棋插画，红黑棋子在浅色卡片上清晰可辨", () => {
  const icon = "points/xiangqi.png";
  const read = name => fs.readFileSync(path.join(root, name), "utf8");
  const card = read("templates/discover-entry.wxml").split('<template name="discover-xiangqi">')[1].split("</template>")[0];
  const recent = read("pages/discover/panel.wxml").split('class="recent-row"')[1].split("</scroll-view>")[0];
  for (const markup of [card, recent]) {
    assert.ok(markup.includes('src="' + icon + '" mode="aspectFit"'));
  }
  assert.match(read("packages/discover/index/index.wxml"), /is="discover-xiangqi"/);
  assert.ok(require("../config/asset-seed")[icon]);
  assert.equal(fs.existsSync(path.join(root, "assets/icons", path.basename(icon))), false);
  const { width, height, data } = PNG.sync.read(fs.readFileSync(require("../../frontend/scripts/mini-asset-source.cjs")(icon)));
  assert.ok(width === height && width >= 160);
  let clear = 0, red = 0, black = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 10) clear++;
    if (data[i + 3] < 230) continue;
    if (data[i] > 160 && data[i + 1] < 90 && data[i + 2] < 80) red++;
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 90) black++;
  }
  assert.ok(clear > width * height * .15);
  assert.ok(Math.min(red, black) > width * height * .005);
});

test("页面模板支持管理端编辑并发布，入口管理分别控制首页、发现和最近使用", async t => {
  const studio = require("../packages/admin/utils/template-studio");
  const { featureView, featurePayload } = require("../packages/admin/utils/feature");
  const entry = studio.pagesFor({owner:true}).find(p => p.key === key);
  assert.equal(entry.title,"中国象棋");
  assert.equal(entry.group,"好友对战");
  assert.equal(entry.feature,"xiangqi");
  const { page, feature, routes, requests } = mount(t,{from:"discover"});
  feature.placements = ["home","discover","recent"];
  feature.visiblePlacements = ["home"];
  feature.revision = 2;
  const item = featureView(feature);
  assert.equal(item.visibleLabel,"首页卡片与回桌");
  assert.equal(item.placementLabel,"首页卡片与回桌 · 发现 · 最近使用");
  await page.onShow();
  assert.equal(page.data.tplReady,false);
  assert.equal(await resolveTemplateEntry("xiangqi","home",false),"visible");
  assert.equal(getFeatureEntriesSnapshot("home").entries.xiangqi,"visible");
  assert.equal(getFeatureEntriesSnapshot("discover").entries.xiangqi,"hidden");
  assert.equal(getFeatureEntriesSnapshot("recent").entries.xiangqi,"hidden");
  Object.assign(feature,featurePayload(item,{visiblePlacements:["discover","recent"]}));
  await page.retryTemplate();
  assert.equal(page.data.tplReady,true);
  assert.equal(getFeatureEntriesSnapshot("home").entries.xiangqi,"hidden");
  assert.equal(getFeatureEntriesSnapshot("recent").entries.xiangqi,"visible");
  assert.ok(requests.some(o=>o.url.includes("/page-entry/game.xiangqi?placement=discover&contract=3")));
  const revisions = [{revision:1,spec:defaults[key],cover:""}];
  const releases = [{releaseId:1,revision:1}];
  const view = await studio.open(null,key,1,{revisions,releases});
  view.source = view.source.replace("邀请好友","微信邀请").replace("轮到你走棋","请走棋");
  assert.equal(studio.inspect(view).canSave,true);
  const update = await studio.submit((url,args)=>({url,...args}),view,"save");
  assert.equal(update.url,"/templates/game.xiangqi/draft");
  assert.equal(update.data.spec.blocks.find(b=>b.type==="seats").invite,"微信邀请");
  assert.equal(update.data.spec.blocks.find(b=>b.type==="table").turn,"请走棋");
  const saved = await studio.open(null,key,2,{revisions:[{...update.data,revision:2},...revisions],releases});
  const publish = await studio.submit((url,args)=>({url,...args}),saved,"publish");
  assert.deepEqual(publish.data,{pageKey:key,revision:2,baseReleaseId:1});
  feature.enabled = false;
  await page._tplRuntime.refresh();
  assert.equal(page.data.tplReady,false);
  assert.equal(page.active,false);
  assert.equal(routes.at(-1),"/pages/index/index");
});

test("微信小程序码在等待页与弹窗复用，关闭弹窗仍可分享，离开时清理临时文件", async t => {
  const { page } = mount(t, {from:"recent"});
  await page.onShow();
  const writes = [], removed = [];
  wx.env = {USER_DATA_PATH:"wxfile://usr"};
  wx.getFileSystemManager = () => ({
    writeFile(o) { writes.push(o.filePath); o.success(); },
    unlink(o) { removed.push(o.filePath); },
  });
  page.api.send = async ({action}) => action === "qr" ? {imageBase64:"AA==",mediaType:"image/jpeg"} : waitingRoom();
  await page.command("create",{password:"000008"});
  await new Promise(resolve => setImmediate(resolve));
  assert.match(page.data.qrPath, /xiangqi-523415-\d+\.jpg$/);
  await page.showQr();
  assert.equal(page.data.sheet,"qr");
  page.closeSheet();
  assert.equal(page.data.sheet,"");
  assert.equal(page.onShareAppMessage().path, links.invitePath(invite,"recent"));
  assert.equal(writes.length,1);
  assert.deepEqual(removed,[]);
  page.onHide();
  assert.deepEqual(removed,writes);
});

test("河界被占或窄屏时将军提示移到边缘，关闭动效及将死仍保留将帅标记", async t => {
  const { page } = mount(t);
  await page.onShow();
  const game = { ...match.localGame({ first:"guest", seconds:0 }, Date.now()), mode:"friend", code:"123456" };
  function check(moves, flash) {
    page.showGame({ ...game, moves: moves.slice(0, -1) });
    page.showGame({ ...game, moves });
    assert.equal(page.data.check, true);
    assert.equal(page.data.cells.some(c => c.glyph === "将" && c.danger), true);
    assert.equal(page.data.flash, flash);
  }
  check([5445,222,6401], "将军");
  check(mate.slice(0,29), "将军");
  assert.equal(page.data.flashEdge, true);
  check([5647,222,6401], "将军");
  wx.getWindowInfo = () => ({ windowWidth:320, windowHeight:470 });
  check([5647,222,6401], "将军");
  assert.equal(page.data.flashEdge, true);
  page.setData({ motionClass: "motion-reduced motion-off" });
  check([5445,222,6401], "");
  page.setData({ motionClass: "" });
  page.showGame({ ...game, moves:mate, phase:"result", winner:0, reason:"将死" });
  assert.equal(page.data.flash, "");
  assert.equal(page.data.check, true);
});

test("短屏收到求和保留双方信息、完整棋盘和按钮空间，同意后进入结算", async t => {
  const { page } = mount(t);
  await page.onShow();
  wx.getWindowInfo = () => ({ windowWidth:375, windowHeight:583 });
  const game = { ...match.localGame({ first:"host", seconds:30 },Date.now()), mode:"friend", code:"812345", version:4,
    offer:{action:"draw", by:1, until:Date.now()+18000} };
  page.showGame(game);
  assert.equal(page.data.offer.accept,"同意和棋");
  assert.ok(page.data.area.height + 2*56 + 122 + 3*6 + 6 + 10 <= 583);
  page.api.send = async req => {
    assert.equal(req.yes,true);
    return { ...game, phase:"result", reason:"双方同意和棋", winner:-1, version:5, offer:null, now:Date.now() };
  };
  await page.respond(event({ version:4, yes:"yes" }));
  assert.equal(page.data.phase, "result");
  assert.equal(page.data.won, false);
  assert.equal(page.data.flash, "");
});

test("复盘展开棋谱可按手跳转，拖动立即显示指定局面", async t => {
  const { page } = mount(t);
  await page.onShow();
  page.switchMode(event({ mode:"join" }));
  page.start();
  for (const point of mate) page.local("move",point);
  page.toggleNotation();
  assert.equal(page.data.notationRows.length,18);
  page.jumpMove(event({step:1}));
  assert.equal(page.data.notation,"炮二平三");
  page.previewStep({detail:{value:2}});
  assert.equal(page.data.step,2);
  assert.equal(page.data.cells[82].side,"black");
  page.seekStep({detail:{value:3}});
  assert.equal(page.data.cells[82].side,"red");
});

test("黑方点炮时有待确认预览，服务端确认后仅按黑方视角滑行", async t => {
  const {page} = mount(t);
  await page.onShow();
  const room = { ...match.localGame({ first:"guest",seconds:0 }, Date.now()), mode:"friend", code:"123456",
    version:4, moves:[7069], now:Date.now() };
  page.showGame(room);
  tap(page,19);
  page.api.send = async () => ({...room, moves:[7069,1982],version:5});
  const pending = tap(page,82);
  assert.equal(page.data.pendingFrom,19);
  assert.equal(page.data.pendingPoint,82);
  assert.equal(page.data.pendingGlyph,"砲");
  assert.equal(page.data.cells[7].glyph,"馬");
  await pending;
  assert.equal(page.data.pendingPoint,-1);
  assert.equal(page.data.cells[7].glyph,"砲");
  assert.equal(page.data.slideTo,82);
  assert.match(page.data.slideStyle,/--dy:700%/);
  assert.deepEqual(page.data.eaten,["馬",""]);
});
