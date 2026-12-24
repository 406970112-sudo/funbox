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

function launch(t, pageKey = key, token = "A") {
  const storage = new Map([["accessToken",token]]);
  const sockets = [], requests = [], redirects = [], patches = [];
  let network, reads = 0, shows = 0;
  global.wx = {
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
    connectSocket({url}) {
      assert.equal(url, "wss://www.xwhub.cn/api/v1/miniprogram/feature-events");
      const task = {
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

test("WebSocket 重连复核漏掉的变更，30 秒复查在无推送时同样收回权限", async t => {
  t.mock.timers.enable({apis:["setTimeout","setInterval"]});
  const a = launch(t);
  const start = a.page.onShow();
  a.reply(); await start;
  a.sockets[0].send({type:"ready"});
  a.sockets[0].error();
  t.mock.timers.tick(1000);
  a.sockets[1].send({type:"ready"});
  assert.equal(a.page.data.tplReady,false);
  a.reply(); await tick();
  assert.equal(a.page.data.tplReady,true);
  t.mock.timers.tick(30000);
  assert.match(a.requests.at(-1).url,/features$/);
  a.reply(undefined,200,{features:[{...open,enabled:false}]});
  await tick();
  assert.equal(a.page.data.tplReady,false);
  assert.equal(a.shows(),2);
  assert.deepEqual(a.redirects,["/pages/index/index"]);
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
