const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, validate } = require("../utils/template-contract");
const { withTemplate } = require("../utils/template-host");
const { watchFeatureEntries } = require("../utils/feature-entries");
const { getAccessToken, saveSession } = require("../utils/auth");
const tick = () => new Promise(resolve => setImmediate(resolve));
const key = "meme.library";
const open = { id:"memes", enabled:true, maintenance:false, audience:"all", visiblePlacements:["discover"] };
let app;
global.App = definition => { app = definition; };
require("../app");
delete global.App;

test("旧名片或群邀请打开已移除的页面时返回首页", t => {
  const redirects = [];
  global.wx = { switchTab: ({ url }) => redirects.push(url) };
  t.after(() => { delete global.wx; });
  for (const name of ["person", "group"]) {
    app.onPageNotFound({ path: "packages/friends/" + name + "/index", query: { token: "expired" } });
  }
  assert.deepEqual(redirects, ["/pages/index/index", "/pages/index/index"]);
});

function launch(t, pageKey = key, token = "A", envVersion = "release") {
  const storage = new Map([["accessToken",token]]);
  const sockets = [], requests = [], redirects = [], patches = [];
  let network, reads = 0, shows = 0;
  global.wx = {
    getAccountInfoSync: () => ({ miniProgram: { envVersion } }),
    getStorageSync(k) { if (k === "accessToken") reads++; return storage.get(k); },
    setStorageSync(k,v) { storage.set(k,v); },
    removeStorageSync(k) { storage.delete(k); },
    switchTab({ url }) { redirects.push(url); },
    onNetworkStatusChange(cb) { network = online => cb({isConnected: online}); },
    request(o) {
      if (/miniprogram\/(?:features|page-entry)/.test(o.url)) requests.push(o);
      else o.fail({errMsg:"unavailable"});
      return { abort() { o.aborted = true; } };
    },
    connectSocket({url, header}) {
      assert.equal(url, "wss://www.xwhub.cn/api/v1/miniprogram/feature-events");
      const task = {
        header,
        onClose(cb) { this.end = cb; }, onError(cb) { this.error = cb; },
        onMessage(cb) { this.send = data => cb({data: JSON.stringify(data)}); },
        close() { this.closed = true; this.end(); },
      };
      sockets.push(task);
      return task;
    },
  };
  const page = { ...withTemplate(pageKey, { onShow() { shows++; } }),
    setData(patch) { patches.push(patch); Object.assign(this.data, patch); } };
  global.getCurrentPages = () => [page];
  app.onLaunch();
  app.onShow({path:"packages/meme/library/index"});
  page.onLoad({from:"discover"});
  function reply(r = requests.at(-1), statusCode = 200, data = {}) {
    r.success({statusCode, data: {pageKey, access:"visible", revision:9, ...validate(pageKey, defaults[pageKey]),
      viewerRole:"normal", features:[open], ...data}});
  }
  t.after(() => { page.onUnload(); app.onHide(); delete global.wx; delete global.getCurrentPages; });
  return { sockets, requests, redirects, patches, page, network, reply, reads:()=>reads, shows:()=>shows };
}

for (const envVersion of ["trial", "develop"]) test(envVersion + " 首开和入口事件重查携带运行版本，遇正式版快照不渲染", async t => {
  const a = launch(t, key, "A", envVersion);
  const start = a.page.onShow();
  assert.equal(a.sockets[0].header["X-Mini-Env-Version"], envVersion);
  assert.equal(a.requests[0].header["X-Mini-Env-Version"], envVersion);
  a.reply(undefined, 200, { configVersion: "release" });
  await start;
  assert.equal(a.shows(), 0);
  assert.equal(a.page.data.tplReady, false);
  a.sockets[0].send({ type: "features-changed", featureId: "memes" });
  assert.equal(a.requests[1].header["X-Mini-Env-Version"], envVersion);
  a.reply(undefined, 200, { configVersion: envVersion });
  await tick();
  assert.equal(a.shows(), 1);
  assert.equal(a.page.data.tplReady, true);
});

test("分享直达只有页面发起准入检查，维护时不渲染，恢复后重新验权", async t => {
  const a = launch(t);
  assert.equal(a.requests.length,0);
  const start = a.page.onShow();
  assert.equal(a.requests.length,1);
  a.reply(undefined,503,{error:"mini_feature_maintenance"});
  await start;
  assert.equal(a.shows(),0);
  assert.match(a.page.data.tplMessage,/维护/);
  a.sockets[0].send({type:"features-changed",featureId:"memes"});
  a.reply();
  await tick();
  assert.equal(a.shows(),1);
  assert.equal(a.page.data.tplReady,true);
});

test("关闭事件同步隐藏内容，迟到的成功响应不能恢复；离开后不再跳转", async t => {
  const a = launch(t);
  const start = a.page.onShow();
  a.reply();
  await start;
  const socket = a.sockets[0];
  socket.send({type:"ready"});
  socket.send({type:"features-changed",featureId:"notebook"});
  assert.equal(a.requests.length,1);
  assert.equal(a.page.data.tplReady,true);
  socket.send({type:"features-changed",featureId:"memes"});
  assert.equal(a.page.data.tplReady,false);
  socket.send({type:"features-changed",featureId:"memes"});
  assert.equal(a.requests[1].aborted,true);
  a.reply(a.requests[1]);
  await tick();
  assert.equal(a.shows(),1);
  a.reply(undefined,403,{error:"mini_feature_restricted"});
  await tick();
  assert.equal(a.page.data.tpl,null);
  assert.deepEqual(a.redirects,["/pages/index/index"]);
  a.page.onHide();
  app.onHide();
  assert.equal(socket.closed,true);
  socket.send({type:"features-changed"});
  assert.equal(a.requests.length,3);
});

test("批量变更只重新校验命中的当前页面", async t => {
  const a = launch(t);
  const start = a.page.onShow();
  a.reply();
  await start;
  const socket = a.sockets[0];
  socket.send({ type: "features-changed", featureIds: ["notebook", "meetups"] });
  assert.equal(a.page.data.tplReady, true);
  assert.equal(a.requests.length, 1);
  socket.send({ type: "features-changed", featureIds: ["notebook", "memes"] });
  assert.equal(a.page.data.tplReady, false);
  assert.equal(a.requests.length, 2);
  a.reply(undefined, 403, { error: "mini_feature_restricted" });
  await tick();
  assert.deepEqual(a.redirects, ["/pages/index/index"]);
});

test("断网即隐藏，重连才可恢复，版本未变只更新可见状态", async t => {
  const a = launch(t);
  const start = a.page.onShow();
  a.reply(); await start;
  a.network(false);
  assert.equal(a.page.data.tplReady,false);
  assert.equal(a.requests.length,1);
  a.network(true);
  assert.equal(a.requests.length,2);
  assert.equal(a.sockets.length,2);
  assert.match(a.requests[1].url,/knownRevision=9/);
  a.reply(undefined,200,{unchanged:true,spec:undefined,actions:undefined});
  await tick();
  assert.equal(a.page.data.tplReady,true);
  a.page.onHide();
  const returning = a.page.onShow();
  a.reply(undefined,200,{unchanged:true,spec:undefined,actions:undefined});
  await returning;
  assert.equal("tpl" in a.patches.at(-1),false);
});

test("前台会话读取不反复访问本地存储，账号更换同步清空卡片和页面", async t => {
  const a = launch(t);
  const start = a.page.onShow();
  a.reply(); await start;
  let entries;
  const stop = watchFeatureEntries("discover", e => {entries = e;}, {useConfirmed:true});
  t.after(stop);
  assert.equal(entries.memes,"visible");
  const initialReads = a.reads();
  for (let i=0; i<50; i++) assert.ok(a.page._tplRuntime.live());
  assert.equal(a.reads(),initialReads);
  saveSession({accessToken:"B",user:{id:2,role:"normal"}});
  assert.equal(getAccessToken(),"B");
  assert.equal(entries.memes,"hidden");
  assert.equal(a.page.data.tplReady,false);
  assert.equal(a.page.data.tpl,null);
  assert.deepEqual(a.redirects,["/pages/index/index"]);
  assert.equal(a.requests.at(-1).header.Authorization,"Bearer B");
});

test("入口推送重连时静默复核，30 秒复查仍能收回权限", async t => {
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  const a = launch(t);
  const start = a.page.onShow();
  a.reply(); await start;
  a.sockets[0].send({type:"ready"});
  a.sockets[0].error();
  t.mock.timers.tick(1000);
  a.patches.length = 0;
  a.sockets[1].send({type:"ready"});
  assert.equal(a.page.data.tplMessage, "");
  assert.equal(a.page.data.tplReady, true);
  assert.match(a.requests[1].url, /\/features$/);
  a.reply(); await tick();
  assert.deepEqual(a.patches, []);
  t.mock.timers.tick(30000);
  assert.match(a.requests.at(-1).url,/features$/);
  a.reply(undefined,200,{features:[{...open,enabled:false}]});
  await tick();
  assert.equal(a.page.data.tplReady,false);
  assert.equal(a.shows(),1);
  assert.deepEqual(a.redirects,["/pages/index/index"]);
});

test("在线切网时保留已打开的笔记，切网前的在途请求不能替代新复核", async t => {
  const a = launch(t, "notes.editor");
  const features = [{ ...open, id: "notebook" }];
  const start = a.page.onShow();
  a.reply(undefined, 200, { features });
  await start;
  const old = a.page._tplRuntime.refresh();
  a.network(true);
  assert.equal(a.page._tplRuntime.live(), true);
  assert.equal(a.requests.length, 3);
  assert.match(a.requests[2].url, /\/features$/);
  a.reply(a.requests[1], 200, { features });
  await old;
  assert.equal(a.page.data.tplReady, true);
  a.reply(undefined, 200, { features: [{ ...features[0], enabled: false }] });
  await tick();
  assert.equal(a.page.data.tplReady, false);
  assert.deepEqual(a.redirects, ["/pages/index/index"]);
});

test("入口推送重连时还在首次准入，旧响应不能提前展示房间", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const a = launch(t, "game.sichuan");
  const first = a.page.onShow();
  a.sockets[0].error();
  t.mock.timers.tick(1000);
  a.sockets[1].send({ type: "ready" });
  assert.equal(a.requests[0].aborted, true);
  a.reply(a.requests[0], 200, { features: [{ ...open, id: "sichuan" }] });
  await first;
  assert.equal(a.page.data.tplReady, false);
  a.reply(undefined, 503, { error: "mini_feature_maintenance" });
  await tick();
  assert.match(a.page.data.tplMessage, /维护/);
  assert.equal(a.shows(), 0);
});

for (const allowed of [true, false]) {
  test("游客对局原地登录仅复核一次，" + (allowed ? "获准后恢复原座位" : "受限时保持隐藏"), async t => {
    const a = launch(t, "game.gomoku", "");
    const start = a.page.onShow();
    const game = { ...open, id: "gomoku" };
    a.reply(undefined, 200, { viewerRole: "", features: [game] });
    await start;
    assert.equal(a.page._tplRuntime.live(), true);
    saveSession({ accessToken: "A", user: { id: 1, role: "normal" } });
    assert.equal(a.page.data.tplLinking, true);
    assert.equal(a.page._tplRuntime.live(), false);
    const check = a.page._tplRuntime.guestGameLogin();
    assert.equal(a.requests.length, 2);
    assert.match(a.requests[1].url, /features$/);
    assert.equal(a.requests[1].header.Authorization, "Bearer A");
    a.reply(undefined, 200, { features: [{ ...game, enabled: allowed }] });
    await check;
    assert.equal(a.shows(), 1);
    assert.equal(a.page.data.tplLinking, false);
    assert.equal(a.page.data.tplReady, allowed);
    assert.equal(a.page._tplRuntime.live(), allowed);
    assert.equal(a.redirects.length, allowed ? 0 : 1);
  });
}

test("前台卡片和受控页的 30 秒轮询共用一次请求", async t => {
  t.mock.timers.enable({apis:["setInterval"]});
  const a = launch(t);
  const start = a.page.onShow();
  a.reply(); await start;
  const stop = watchFeatureEntries("discover", () => {}, {useConfirmed:true});
  t.after(stop);
  t.mock.timers.tick(30000);
  assert.equal(a.requests.length, 2);
  a.reply(); await tick();
  assert.equal(a.page._tplRuntime.live(), true);
  app.onHide();
  t.mock.timers.tick(30000);
  assert.equal(a.requests.length, 2);
});

test("牌桌内登录通过入口复核后直接绑定原座位，再用账号操作和订阅", async t => {
  const a = launch(t, "game.threeCard", "");
  const game = { ...open, id: "three-card" };
  const start = a.page.onShow();
  a.reply(undefined, 200, { viewerRole: "", features: [game] });
  await start;
  const { guestKey } = require("../utils/battle-api");
  wx.setStorageSync(guestKey, "guest-proof");
  const room = { code:"123456", version:5, me:1, members:[{id:1}, {id:2, name:"A"}] };
  a.page.room = room;
  const api = a.page.api = require("../packages/three-card/table/api").session("discover");
  const calls = [], original = wx.request;
  wx.request = req => {
    if (!req.url.includes("/miniprogram/three-card?")) return original(req);
    calls.push(req);
    if (req.data.action !== "sync") req.success({ statusCode:200, data:room });
  };
  let subscriptions = 0;
  a.page.subscribe = () => { subscriptions++; };
  saveSession({accessToken:"account", user:{id:"alice", displayName:"B"}});
  api.pinWallet();
  const check = a.page._tplRuntime.guestGameLogin();
  assert.equal(calls.length, 0);
  a.reply(undefined, 200, {features:[game]});
  await tick();
  assert.equal(a.page._tplRuntime.live(), false);
  assert.equal(a.page.data.tplLinking, true);
  calls[0].success({ statusCode:200, data:room });
  await check;
  assert.deepEqual(calls.map(req => req.data.action), ["sync"]);
  assert.equal(calls[0].data.code, "123456");
  assert.equal(calls[0].header.Authorization, "Bearer account");
  assert.equal(calls[0].header["X-Battle-Key"], "guest-proof");
  assert.equal(subscriptions, 1);
  assert.equal(a.page.room.members[1].name, "A");
  await api.send({action:"call", code:room.code});
  assert.equal(calls.at(-1).header.Authorization, "Bearer account");
  assert.equal(calls.at(-1).header["X-Battle-Key"], undefined);
});

let tableDefinition;
async function guestTable(t) {
  const a = launch(t, "game.threeCard", "");
  if (!tableDefinition) {
    global.Page = definition => { tableDefinition = definition; };
    try { require("../packages/three-card/table/index"); } finally { delete global.Page; }
  }
  const { page } = a;
  Object.assign(page, tableDefinition, { data: structuredClone(tableDefinition.data), subscribe() {} });
  wx.setStorageSync(require("../utils/battle-api").guestKey, "guest-proof");
  const calls = [], request = wx.request;
  wx.request = req => req.url.includes("/miniprogram/three-card?") ? calls.push(req) : request(req);
  const features = [{ ...open, id: "three-card" }];
  page.onLoad({ from: "discover" });
  const start = page.onShow();
  a.reply(undefined, 200, { viewerRole: "", features });
  await start;
  const room = { code: "123456", version: 5, me: 1, members: [{ id: 1, name: "房主" }, { id: 2, name: "A" }],
    now: Date.now(), records: [], title: "好友局", limit: 4, cap: 10 };
  page.receive(room);
  function login() {
    saveSession({ accessToken: "alice-token", user: { id: "alice", displayName: "B" } });
    page.api.pinWallet();
    const check = page._tplRuntime.guestGameLogin();
    a.reply(undefined, 200, { features });
    return check;
  }
  return { ...a, room, calls, features, login };
}

test("游客轮询未完成时登录，重新加载后迟到的游客退房消息不能清掉账号座位", async t => {
  const { page, room, calls, login, requests, reply, features } = await guestTable(t);
  const old = page.sync();
  const check = login();
  await tick();
  if (calls[1]) {
    calls[1].success({ statusCode: 200, data: room });
    await tick();
  }
  assert.match(requests.at(-1).url, /page-entry/);
  reply(undefined, 200, { features });
  await tick();
  const restore = calls.at(-1);
  assert.equal(restore.header.Authorization, "Bearer alice-token");
  assert.equal(restore.data.action, "sync");
  assert.ok(!restore.data.version);
  restore.success({ statusCode: 200, data: room });
  await check;
  await tick();
  assert.equal(page.data.self?.id, 2);
  calls[0].success({ statusCode: 403, data: { error: "score_action_forbidden" } });
  await old;
  assert.equal(page.data.self?.name, "A");
  const next = page.sync();
  assert.equal(calls.at(-1).data.version, 5);
  assert.equal(calls.at(-1).header.Authorization, "Bearer alice-token");
  calls.at(-1).success({ statusCode: 200, data: room });
  await next;
});

for (const logout of [false, true]) {
  test("游客座位绑定中" + (logout ? "退出" : "换号") + "，迟到的绑定结果不能恢复旧牌桌或卡住页面", async t => {
    const { page, room, calls, login, redirects } = await guestTable(t);
    const check = login();
    await tick();
    assert.equal(calls[0].header.Authorization, "Bearer alice-token");
    assert.equal(page.data.tplLinking, true);
    if (logout) require("../utils/auth").clearSession();
    else saveSession({ accessToken: "bob-token", user: { id: "bob" } });
    calls[0].success({ statusCode: 200, data: room });
    await check;
    assert.equal(page.data.tplLinking, false);
    assert.equal(page.data.tplReady, false);
    assert.equal(page._tplRuntime.live(), false);
    assert.deepEqual(redirects, ["/pages/index/index"]);
    assert.equal(calls.length, 1);
  });
}
