const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { pages, defaults, usesSections, validate, diff } = require("../utils/template-contract");
const { compile, print } = require("../packages/admin/utils/template-compiler");
const studio = require("../packages/admin/utils/template-studio");
const { withTemplate } = require("../utils/template-host");

// An include contributes its markup in the caller's scope, including region labels.
function readView(file) {
  return fs.readFileSync(file, "utf8").replace(/<include\s+src="([^"]+)"\s*\/>/g, (_, src) =>
    readView(src.startsWith("/") ? path.join(__dirname, "..", src) : path.resolve(path.dirname(file), src)));
}

test("all non-tab routes have matching local controllers, views, editable JSON and Go defaults", t => {
  execFileSync(process.execPath, [path.resolve(__dirname, "../../scripts/sync-mini-templates.cjs"), "--check"]);
  const app = require("../app.json");
  const routeCount = app.pages.length + app.subPackages.reduce((n, pkg) => n + pkg.pages.length, 0);
  assert.equal(pages.filter(p => !p.embedded).length, routeCount - app.tabBar.list.length);
  assert.deepEqual(pages.filter(p => p.embedded).map(p => p.key), ["account.addGuide", "account.shareRewards"]);
  assert.deepEqual(app.tabBar.list.map(b => b.pagePath).sort(),
    ["pages/discover/index", "pages/index/index", "pages/profile/index"]);
  assert.equal(studio.pagesFor({ owner: true }).length, pages.length);
  assert.ok(studio.pagesFor({}).every(p => !p.ownerOnly));
  let definition;
  global.Page = page => { definition = page; };
  global.Component = component => { definition = { data: component.data, ...component.methods }; };
  global.wx = { getStorageSync() {} };
  t.after(() => { delete global.Page; delete global.Component; delete global.wx; });
  for (const { key, route, noCover, movable = [] } of pages) {
    const spec = structuredClone(defaults[key]);
    assert.deepEqual(compile(print(spec), key), spec, key);
    if (!usesSections(key)) continue;
    const file = path.resolve(__dirname, "../" + route);
    definition = null;
    require(file + ".js");
    assert.equal(definition.data.tpl, null, key);
    const wxml = readView(file + ".wxml");
    assert.ok(wxml.includes("tpl.layout") && wxml.includes("tplReady"), key);
    assert.equal(wxml.includes("tpl.cover"), !noCover, key);
    assert.equal(validate(key, spec).contract, 3);
    if (noCover) assert.throws(() => validate(key, spec, true));
    for (const block of spec.blocks) {
      assert.ok(wxml.includes("region.type === '" + block.type + "'"), key + "/" + block.type);
      assert.ok(studio.sectionPreview(block).label);
      for (const name of Object.keys(block)) {
        if (["type", "density", "tone"].includes(name)) continue;
        assert.ok(wxml.includes("region." + name) || wxml.includes("tpl.sections." + block.type + "." + name),
          key + "/" + block.type + "." + name);
      }
      if (block.onTap) {
        assert.equal(typeof definition[block.onTap], "function", key + "/" + block.onTap);
        assert.ok(wxml.includes('bindtap="handleTemplateTap"'), key);
        assert.throws(() => compile(print(spec).replace('bindtap="' + block.onTap + '"', 'bindtap="request"'), key));
      }
    }
    if (movable.length) {
      const [i, j] = movable.map(type => spec.blocks.findIndex(b => b.type === type));
      [spec.blocks[i], spec.blocks[j]] = [spec.blocks[j], spec.blocks[i]];
      assert.deepEqual(compile(print(spec), key), spec);
      assert.equal(diff({ spec: defaults[key] }, { spec })[0].path, "order");
    }
    spec.blocks.splice(1, 0, { type: "notice", text: "本地预览 & 测试" });
    assert.deepEqual(compile(print(spec), key), spec);
    spec.blocks[2] = spec.blocks[0];
    assert.throws(() => validate(key, spec), /重复/);
  }
});

function mount(t, key, parent = {}, options = {}) {
  const requests = [], events = [], redirects = [];
  const user = { token: "member" };
  global.wx = {
    getStorageSync: id => id === "accessToken" ? user.token : null,
    setStorageSync() {},
    switchTab({ url }) { redirects.push(url); },
    redirectTo({ url }) { redirects.push(url); },
    request(o) { requests.push(o); return { abort() { o.aborted = true; } }; },
  };
  global.getCurrentPages = () => [parent, {}];
  const page = {
    ...withTemplate(key, {
      onLoad(opts) { events.push(["load", opts]); },
      onShow() { events.push("show"); },
      onReady() { events.push("ready"); },
      onHide() { events.push("hide"); },
      onUnload() { events.push("unload"); },
      choose(e) { events.push(e.detail); },
    }),
    setData(delta) { Object.assign(this.data, delta); },
  };
  page.onLoad(options);
  const reply = async (part, data, statusCode = 200) => {
    const task = requests.shift();
    assert.ok(task && task.url.includes(part), task?.url || "missing " + part);
    task.success({ statusCode, data });
    await new Promise(resolve => setImmediate(resolve));
    return task;
  };
  const endpoint = "/miniprogram/page-entry/" + key;
  const policy = (patch = {}, spec) => {
    const f = { id:"meetups", enabled:true, maintenance:false, visiblePlacements:["discover"], audience:"all", ...patch };
    const decision = { viewerRole: user.token ? "normal" : "", features:[f] };
    if (requests[0]?.url.endsWith("/features")) return reply("/miniprogram/features", decision);
    if (!f.enabled) return reply(endpoint, { error:"mini_feature_restricted" }, 403);
    if (f.maintenance) return reply(endpoint, { error:"mini_feature_maintenance" }, 503);
    if (!user.token) return reply(endpoint, { error:"login_required" }, 401);
    return reply(endpoint, { ...decision, access:"visible", pageKey:key, revision:2, ...validate(key,spec || defaults[key]) });
  };
  t.after(() => { if (!page._tplDisposed) page.onUnload(); delete global.wx; delete global.getCurrentPages; });
  return { page, requests, user, policy, reply, events, redirects };
}

test("游戏通过入口检查后常亮，隐藏或退出时释放，回到前台重新开启", async t => {
  for (const { key, feature: id } of pages.filter(page => page.key.startsWith("game."))) {
    await t.test(key, async t => {
      const { page, policy } = mount(t, key);
      const changes = [];
      wx.setKeepScreenOn = ({ keepScreenOn }) => changes.push(keepScreenOn);
      const show = async () => {
        const pending = page.onShow();
        await policy({ id });
        await pending;
      };
      const denied = page.onShow();
      await policy({ id, maintenance: true });
      await denied;
      assert.deepEqual(changes, []);
      await show();
      assert.deepEqual(changes, [true]);
      page.onHide();
      assert.deepEqual(changes, [true, false]);
      await show();
      page.onUnload();
      assert.deepEqual(changes, [true, false, true, false]);
    });
  }
});

for (const [id, game, prefix, action, label] of [
  ["junqi", "军棋", "jqr_", "hint", "看提示"],
  ["sichuan", "四川麻将", "sc_r_", "hu", "胡牌"],
  ["sangong", "比三公", "sg_r_", "reveal", "亮出手牌"],
  ["joker", "小丑牌", "jk_r_", "play", "打出手牌"],
]) test(game + "扫码与邀请遵循原入口位置，权限收回后不使用旧模板", async t => {
  const key = "game." + id;
  const invite = "aB-c_d" + "0".repeat(16);
  const { page, requests, policy, events, redirects } = mount(t, key, {}, { from: "home", scene: prefix + invite });
  const pending = page.onShow();
  assert.ok(requests[0].url.includes("page-entry/" + key + "?placement=recent&contract=3"));
  await policy({ id, visiblePlacements: ["home"] });
  await pending;
  assert.deepEqual(redirects, ["/pages/index/index"]);
  assert.deepEqual(events, []);
  const allowed = page.onShow();
  const spec = structuredClone(defaults[key]);
  spec.blocks.find(b => b.type === "controls")[action] = label;
  await policy({ id, visiblePlacements: ["recent"] }, spec);
  await allowed;
  assert.equal(page.data.tpl.sections.controls[action], label);
  const close = page._tplRuntime.refresh();
  await policy({ id, enabled: false });
  await close;
  assert.equal(page.data.tplReady, false);
  assert.equal(page.data.tpl, null);
});

test("前台定时复查超时、断网和重连不会拆掉在玩的牌桌，恢复后可以再开局", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { page, policy, requests, events, redirects } = mount(t, "game.threeCard");
  const entries = require("../utils/entry-events");
  entries.show();
  t.after(() => entries.hide());
  const pending = page.onShow();
  await policy({ id: "three-card" });
  await pending;
  page.room = { code: "123456", me: 0, hand: { number: 3 } };
  page.setData({ mode: "table", sheet: "raise" });
  const layout = page.data.tpl;
  t.mock.timers.tick(30000);
  const check = requests.shift();
  assert.match(check.url, /\/miniprogram\/features$/);
  check.fail({ errMsg: "request:fail timeout" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.data.tplMessage, "");
  assert.equal(page._tplRuntime.live(), true);
  assert.equal(page.canStartGame(), false);
  entries.network(false);
  assert.equal(page.data.tplReady, true);
  entries.network(true);
  await policy({ id: "three-card" });
  assert.equal(page.canStartGame(), true);
  assert.equal(page.data.tpl, layout);
  assert.equal(page.data.sheet, "raise");
  assert.deepEqual(events, [["load", {}], "show"]);
  assert.deepEqual(redirects, []);
});

test("首局候场在断网、切网和分享返回时保留房间，复核通过前不能开局，关闭入口后退出", async t => {
  for (const [key, id] of [
    ["game.threeCard", "three-card"], ["game.holdem", "holdem"], ["game.sichuan", "sichuan"],
    ["game.sangong", "sangong"], ["game.joker", "joker"], ["game.gomoku", "gomoku"], ["game.xiangqi", "xiangqi"], ["game.junqi", "junqi"],
    ["game.zombie", "zombie"], ["score.room", "room-join"], ["score.pokerRoom", "room-join"],
  ]) await t.test(key, async t => {
    const score = key.startsWith("score.");
    const { page, policy, events, requests, redirects } = mount(t, key);
    const entries = require("../utils/entry-events");
    const titles = [];
    wx.setNavigationBarTitle = ({ title }) => titles.push(title);
    let push;
    wx.connectSocket = () => ({ onClose() {}, onError() {}, onMessage(fn) { push = fn; } });
    entries.show();
    t.after(() => entries.hide());
    const open = { id, visiblePlacements: [score ? "home" : "discover"] };
    const start = page.onShow();
    await policy(open);
    await start;
    const room = { id: "r1", code: "123456", me: 0, completed: 0, records: [] };
    if (score) {
      page.credential = { kind: "account", token: "member" };
      page.setData({ room: { ...room, status: "waiting" } });
    } else if (id === "joker") {
      page.setData({ mode: "room", room: { ...room, waiting: true } });
    } else if (id === "gomoku" || id === "xiangqi" || id === "junqi") {
      page.game = { ...room, phase: "waiting" };
      page.setData({ phase: "waiting" });
    } else {
      page.room = room;
      page.setData(id === "zombie" ? { scene: "party" } : { mode: "lobby" });
    }
    const canStart = score ? () => !require("../utils/score-room-base").writesPaused.call(page) : () => page.canStartGame();
    const layout = page.data.tpl;
    function checkWaiting() {
      assert.equal(page.data.tplMessage, "");
      assert.equal(page.data.tplReady, true);
      assert.equal(page.data.tpl, layout);
      assert.equal(titles.length, 1);
      assert.equal(canStart(), false);
      assert.deepEqual(redirects, []);
    }
    assert.equal(canStart(), true);
    entries.network(true);
    checkWaiting();
    await policy(open);
    assert.equal(canStart(), true);
    entries.network(false);
    checkWaiting();
    assert.equal(requests.length, 0);
    entries.network(true);
    checkWaiting();
    assert.match(requests[0].url, /\/features$/);
    await policy(open);
    assert.equal(canStart(), true);
    assert.deepEqual(events, [["load", {}], "show"]);
    page.onHide();
    assert.equal(page._tplRuntime.live(), false);
    const returning = page.onShow();
    checkWaiting();
    await policy(open);
    await returning;
    assert.equal(canStart(), true);
    assert.deepEqual(events, [["load", {}], "show", "hide", "show"]);
    push({ data: JSON.stringify({ type: "features-changed", featureId: id }) });
    checkWaiting();
    await policy({ ...open, enabled: false });
    assert.equal(page.data.tplReady, false);
    assert.deepEqual(redirects, ["/pages/index/index"]);
  });
});

async function waitingSichuan(t) {
  const a = mount(t, "game.sichuan");
  const start = a.page.onShow();
  await a.policy({ id: "sichuan" });
  await start;
  a.page.room = { code: "123456", me: 0 };
  a.page.setData({ mode: "lobby" });
  return a;
}

test("候场时业务接口明确关闭入口，立即收回房间", async t => {
  const { page, redirects } = await waitingSichuan(t);
  page.retryTemplate({ code: "mini_feature_restricted", statusCode: 403 });
  assert.equal(page.data.tplReady, false);
  assert.deepEqual(redirects, ["/pages/index/index"]);
});

test("候场时入口复核返回拒绝访问或无效数据，不能按断网保留页面", async t => {
  for (const code of [403, 200]) await t.test(String(code), async t => {
    const { page, reply } = await waitingSichuan(t);
    const check = page._tplRuntime.refresh();
    await reply("/features", {}, code);
    await check;
    assert.equal(page.data.tplReady, false);
    assert.equal(page._tplRuntime.live(), false);
  });
});

test("候场复核超时保留座位并暂停开局，维护时收起房间", async t => {
  const { page, policy, requests, events } = await waitingSichuan(t);
  const check = page._tplRuntime.refresh();
  requests.shift().fail({ errMsg: "request:fail timeout" });
  await check;
  assert.equal(page.data.tplReady, true);
  assert.equal(page.canStartGame(), false);
  assert.deepEqual(events, [["load", {}], "show"]);
  const next = page._tplRuntime.refresh();
  await policy({ id: "sichuan", maintenance: true });
  await next;
  assert.equal(page.data.tplReady, false);
  assert.match(page.data.tplMessage, /维护/);
});

for (const background of [true, false]) test("候场" + (background ? "切后台" : "跳转子页") + "前的授权响应不能解锁返回后的开局", async t => {
  const { page, policy, requests, redirects } = await waitingSichuan(t);
  const entries = require("../utils/entry-events");
  entries.show();
  t.after(() => entries.hide());
  const old = page._tplRuntime.refresh();
  page.onHide();
  if (background) {
    entries.hide();
    entries.show();
  }
  const returning = page.onShow();
  await policy({ id: "sichuan" });
  await old;
  assert.equal(page.canStartGame(), false);
  assert.equal(requests.length, 1);
  await policy({ id: "sichuan", enabled: false });
  await returning;
  assert.deepEqual(redirects, ["/pages/index/index"]);
});

test("网络切换期间房间过期，回到大厅仍能等到本次复核结果", async t => {
  const { page, policy } = await waitingSichuan(t);
  const entries = require("../utils/entry-events");
  entries.show();
  t.after(() => entries.hide());
  entries.network(true);
  page.room = null;
  page.setData({ mode: "entry" });
  page.finishGameSession();
  assert.equal(page.data.tplReady, true);
  assert.equal(page.canStartGame(), false);
  await policy({ id: "sichuan" });
  assert.equal(page.canStartGame(), true);
});

test("续局请求先于入口通知被拒时留在结算页，身份失效则重新验权", async t => {
  const { page, policy, requests, redirects } = mount(t, "game.threeCard");
  const notices = [];
  wx.showToast = ({ title }) => notices.push(title);
  const pending = page.onShow();
  await policy({ id: "three-card" });
  await pending;
  page.setData({ mode: "matchResult" });
  const denied = page.retryTemplate({ code: "mini_feature_restricted" });
  assert.equal(page.data.tplReady, true);
  assert.equal(page.canStartGame(), false);
  assert.equal(notices[0], "该入口暂未开放");
  assert.match(requests[0].url, /\/miniprogram\/features$/);
  await policy({ id: "three-card", enabled: false });
  await denied;
  assert.deepEqual(redirects, []);
  const expired = page.retryTemplate({ statusCode: 401, code: "unauthorized" });
  assert.equal(page.data.tplReady, false);
  await policy({ id: "three-card", enabled: false });
  await expired;
  assert.deepEqual(redirects, ["/pages/index/index"]);
});

test("军棋布阵、行棋和结算阶段关闭入口时保留原局并禁止再来一局", async t => {
  const { page, policy, redirects } = mount(t, "game.junqi");
  const pending = page.onShow();
  await policy({ id: "junqi" });
  await pending;
  for (const phase of ["deploy", "playing", "result"]) {
    page.setData({ phase });
    const checking = page._tplRuntime.refresh();
    await policy({ id: "junqi", enabled: false });
    await checking;
    assert.equal(page.canStartGame(), false);
    assert.equal(page._tplRuntime.live(), true);
    assert.deepEqual(redirects, []);
  }
  page.setData({ phase: "lobby" });
  page.finishGameSession();
  assert.equal(page.data.tplReady, false);
  assert.deepEqual(redirects, ["/pages/index/index"]);
});

test("小丑牌单人和同牌对战在幕间与结算保留原桌，收回权限后禁止新开", async t => {
  for (const match of [false, true]) await t.test(match ? "同牌挑战" : "单人闯关", async t => {
    const { page, policy, redirects } = mount(t, "game.joker");
    const id = "joker";
    const pending = page.onShow();
    await policy({ id });
    await pending;
    if (match) page.api = { current: () => true };
    for (const mode of ["table", "shop", "table", "final"]) {
      page.setData({ mode, match });
      const checking = page._tplRuntime.refresh();
      await policy({ id, enabled: false });
      await checking;
      assert.equal(page.canStartGame(), false);
      assert.equal(page._tplRuntime.live(), true);
      assert.deepEqual(redirects, []);
    }
    page.setData({ mode: "entry" });
    page.finishGameSession();
    assert.equal(page.data.tplReady, false);
    assert.deepEqual(redirects, ["/pages/index/index"]);
  });
});

test("入口推送只阻止新局，原对局、补位等待和总结算保留至玩家离开", async t => {
  for (const [key, id] of [["game.threeCard", "three-card"], ["game.holdem", "holdem"], ["game.sichuan", "sichuan"], ["game.sangong", "sangong"]]) {
    await t.test(key, async t => {
      const { page, policy, events, redirects } = mount(t, key);
      let push;
      wx.connectSocket = () => ({ onClose() {}, onError() {}, onMessage(fn) { push = fn; } });
      const entries = require("../utils/entry-events");
      entries.show();
      t.after(() => entries.hide());
      const pending = page.onShow();
      await policy({ id });
      await pending;
      page.room = { code: "123456", me: 0, hand: { number: 1 } };
      page.setData({ mode: "table" });
      push({ data: JSON.stringify({ type: "features-changed", featureIds: [id] }) });
      assert.equal(page.data.tplReady, true);
      await policy({ id, enabled: false });
      assert.equal(page.canStartGame(), false);
      page.room = { code: "123456", me: 0, completed: 1, records: [{ number: 1 }] };
      for (const mode of ["lobby", "final", "matchResult"]) {
        if (mode === "matchResult") page.room = null;
        page.setData({ mode });
        const checking = page._tplRuntime.refresh();
        await policy({ id, enabled: false });
        await checking;
        assert.equal(page._tplRuntime.live(), true);
      }
      assert.deepEqual(events, [["load", {}], "show"]);
      assert.deepEqual(redirects, []);
      page.setData({ mode: "entry" });
      page.finishGameSession();
      assert.equal(page.data.tplReady, false);
      assert.deepEqual(redirects, ["/pages/index/index"]);
    });
  }
});

test("在局保护不适用于候补、未开局房间、撤销人群权限或切换账号", async t => {
  for (const state of ["viewer", "waiting", "audience", "account"]) {
    await t.test(state, async t => {
      const { page, policy, user, redirects } = mount(t, "game.holdem");
      const pending = page.onShow();
      await policy({ id: "holdem" });
      await pending;
      page.room = { code: "123456", me: 0, viewer: state === "viewer" };
      page.setData({ mode: state === "waiting" ? "lobby" : "table" });
      if (state === "account") {
        page.onHide();
        user.token = "another";
        await page.onShow();
      } else {
        const check = page._tplRuntime.refresh();
        await policy({ id: "holdem", ...(state === "audience" ? { audience: "vip" } : { enabled: false }) });
        await check;
      }
      assert.equal(page.data.tplReady, false);
      assert.deepEqual(redirects, ["/pages/index/index"]);
    });
  }
});

test("管理后台的游戏结算与表情包生成结果使用各自的标题", () => {
  const preview = key => studio.sectionPreview(defaults[key].blocks.find(b => b.type === "result"));
  for (const key of ["game.junqi", "game.xiangqi", "game.gomoku"]) {
    assert.equal(studio.sectionPreview(defaults[key].blocks.find(b => b.type === "table")).label, "棋局");
    assert.equal(preview(key).label, "游戏结算");
  }
  assert.equal(preview("game.paws").label, "游戏结算");
  assert.deepEqual(preview("game.paws").texts, ["再来一局", "返回首页", "继续挑战"]);
  assert.equal(preview("game.panda").label, "游戏结算");
  assert.deepEqual(preview("game.panda").texts, ["再来一局", "继续游戏", "返回"]);
  assert.equal(preview("meme.caption").label, "生成结果");
});

for (const [id, fields] of [
  ["fishing", { play: { cast: "开始抛竿" }, sound: { ambient: "自然声" } }],
  ["paws", { play: { guide: "按住左右两侧控制小猫" }, sound: { ambient: "自然声" } }],
  ["hotstreet", { roster: { title: "全员格斗", practice: "试招" }, play: { pause: "暂停中" }, result: { again: "再战" } }],
  ["panda", { intro: { start: "开始挑战" }, play: { hit: "下滑" }, sound: { effects: "动作音效" }, result: { again: "再玩一局" } }],
]) test(id + " 从最近使用打开，采用已发布的区块文案，收回入口后仅能完成本轮", async t => {
  const key = "game." + id;
  const { page, requests, policy, redirects } = mount(t, key, {}, { from: "recent" });
  const pending = page.onShow();
  assert.ok(requests[0].url.includes("page-entry/" + key + "?placement=recent&contract=3"));
  const spec = structuredClone(defaults[key]);
  for (const block of spec.blocks) Object.assign(block, fields[block.type]);
  await policy({ id, visiblePlacements: ["recent"] }, spec);
  await pending;
  for (const [type, values] of Object.entries(fields)) {
    for (const [field, label] of Object.entries(values)) assert.equal(page.data.tpl.sections[type][field], label);
  }
  assert.equal(page.canStartGame(), true);
  page.setData({ [id + "Active"]: true });
  const check = page._tplRuntime.refresh();
  await policy({ id, enabled: false });
  await check;
  assert.equal(page.data.tplReady, true);
  assert.equal(page.canStartGame(), false);
  page.setData({ [id + "Active"]: false });
  page.finishGameSession();
  assert.equal(page.data.tplReady, false);
  assert.deepEqual(redirects, ["/pages/index/index"]);
});

test("常亮接口异常不阻断游戏加载和退出", async t => {
  const { page, policy, events } = mount(t, "game.gomoku");
  wx.setKeepScreenOn = () => { throw Error("unsupported"); };
  const pending = page.onShow();
  await policy({ id: "gomoku" });
  await pending;
  page.onUnload();
  assert.deepEqual(events, [["load", {}], "show", "hide", "unload"]);
});

test("查看最近战绩不改变屏幕常亮状态", async t => {
  const { page, policy } = mount(t, "score.history");
  const changes = [];
  wx.setKeepScreenOn = ({ keepScreenOn }) => changes.push(keepScreenOn);
  const pending = page.onShow();
  await policy({ id: "game-history", visiblePlacements: ["profile"] });
  await pending;
  page.onUnload();
  assert.deepEqual(changes, []);
});

test("every feature-backed section page leaves a closed entry silently without loading content", async t => {
  for (const entry of pages.filter(p => p.feature && usesSections(p.key))) {
    await t.test(entry.key, async t => {
      const { page, requests, policy, events, redirects } = mount(t, entry.key);
      const start = page.onShow();
      await policy({ id: entry.feature, visiblePlacements: entry.positions, enabled: false });
      await start;
      assert.deepEqual(redirects, entry.embedded ? [] : ["/pages/index/index"]);
      assert.equal(page.data.tplMessage, "");
      assert.equal(page.data.tpl, null);
      assert.deepEqual(events, []);
      assert.deepEqual(requests, []);
    });
  }
});

test("a guest following a private link only goes to login when the feature is open", async t => {
  const { page, policy, redirects, user } = mount(t, "ledger.overview");
  user.token = "";
  for (const enabled of [false, true]) {
    const start = page.onShow();
    await policy({ id: "gift-ledger", enabled, audience: "signed_in" });
    await start;
  }
  assert.equal(redirects[0], "/pages/index/index");
  assert.match(redirects[1], /^\/pages\/auth\/index\?/);
});

test("a policy response after leaving the page cannot send the next page home", async t => {
  const { page, policy, redirects } = mount(t, "notes.detail");
  const pending = page.onShow();
  page.onHide();
  await policy({ id: "notebook", enabled: false });
  await pending;
  assert.deepEqual(redirects, []);
});

test("a closed entry unwinds nested pages to the home panel from any tab", async t => {
  const { page, policy, redirects } = mount(t, "meetups.create");
  for (const activeTab of [1, 2]) {
    const root = { data: { activeTab }, selectTab() {} };
    const stack = [root, { route: "packages/meetups/list/index" }, page];
    global.getCurrentPages = () => stack;
    wx.navigateBack = ({ delta }) => stack.splice(-delta);
    const start = page.onShow();
    await policy({ enabled: false });
    await start;
    assert.deepEqual(stack, [root]);
    assert.equal(root.pendingTab, 0);
    page.onHide();
  }
  assert.deepEqual(redirects, []);
});

test("a failed home navigation offers retry without restoring closed content", async t => {
  const { page, policy } = mount(t, "notes.editor");
  let fail;
  wx.switchTab = options => { fail = options.fail; };
  const start = page.onShow();
  await policy({ id: "notebook", enabled: false });
  await start;
  fail();
  assert.match(page.data.tplMessage, /无法返回首页/);
  assert.equal(page.data.tpl, null);
});

test("closed, restricted, maintenance or unconfirmed entries never load a view, business controller or cached data", async t => {
  const { page, events, requests, policy, reply, redirects } = mount(t, "meetups.create");
  const start = page.onShow();
  page.onReady();
  await policy({ enabled: false });
  await start;
  for (const patch of [{ maintenance: true }, { audience: "svip" }, { visiblePlacements: ["recent"] }]) {
    const check = page.onShow();
    await policy(patch);
    await check;
    if (patch.maintenance) assert.match(page.data.tplMessage, /维护/);
    assert.equal(page.data.tpl, null);
    assert.deepEqual(requests, []);
  }
  await page._tplRuntime.refresh();
  assert.equal(requests.length, 0, "pending navigation cannot restart the page");
  const failed = page.onShow();
  await reply("/page-entry/meetups.create", {}, 503);
  await failed;
  assert.match(page.data.tplMessage, /无法确认/);
  assert.deepEqual(redirects, Array(3).fill("/pages/index/index"));
  assert.deepEqual(events, []);
  const next = page._tplRuntime.refresh();
  const spec = structuredClone(defaults["meetups.create"]);
  spec.blocks[0].title = "选个类型";
  spec.blocks[0].tone = "accent";
  await policy({},spec);
  await next;
  assert.equal(page.data.tpl.sections.category.title, "选个类型");
  assert.equal(page.data.tpl.layout[0].skin, " ft-accent");
  assert.deepEqual(events, [["load", {}], "show", "ready"]);
  const tap = ftAction => page.handleTemplateTap({ currentTarget: { dataset: { ftType: "category", ftAction } }, detail: "sports" });
  tap("onUnload");
  tap("choose");
  const close = page._tplRuntime.refresh();
  await policy({ enabled: false });
  await close;
  assert.equal(redirects.length, 4);
  assert.equal(page.data.tplMessage, "");
  tap("choose");
  assert.equal(page.data.tpl, null);
  assert.deepEqual(events.slice(3), ["sports", "hide"]);
  assert.deepEqual(requests, []);
  const show = page.retryTemplate();
  await policy();
  await show;
  page.onUnload();
  assert.deepEqual(events.slice(5), ["show", "hide", "unload"]);
});

test("hiding during fetch aborts it and a late response cannot start a controller", async t => {
  const { page, requests, policy, events } = mount(t, "meetups.create");
  const pending = page.onShow();
  page.onHide();
  assert.equal(requests[0].aborted, true);
  await policy();
  await pending;
  assert.equal(page.data.tpl, null);
  assert.deepEqual(events, []);
});

test("admin templates require a current grant and ignore responses after switching accounts", async t => {
  const { page, events, requests, reply, template, user, redirects } = mount(t, "admin.templates");
  const first = page.onShow();
  await reply("/page-entry/admin.templates", { pageKey:"admin.templates",access:"visible",session:{permissions:["users.read"]} });
  await first;
  assert.deepEqual(redirects, []);
  assert.deepEqual(requests, []);
  const second = page.retryTemplate();
  user.token = "other";
  await reply("/page-entry/admin.templates", {pageKey:"admin.templates",access:"visible",session:{permissions:["templates.edit"]},revision:1,...validate("admin.templates",defaults["admin.templates"])});
  await second;
  assert.deepEqual(events, []);
});

test("created rooms inherit the game gate and do not depend on manual joining", async t => {
  const { page, policy, requests } = mount(t, "score.room", { _tplKey: "score.general" }, { roomId: "1", created: "1" });
  const pending = page.onShow();
  assert.match(requests[0].url, /placement=general&contract=3/);
  await policy({ id:"general", visiblePlacements:["home"] });
  await pending;
  assert.equal(page.data.tplReady, true);
});
