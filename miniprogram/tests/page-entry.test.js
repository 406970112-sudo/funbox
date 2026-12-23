const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, validate } = require("../utils/template-contract");
const key = "meme.library";
const path = "/packages/meme/library/index";
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t) {
  const root = { data: { activeTab: 1 }, route: "pages/discover/index" };
  const stack = [root], requests = [], events = [], titles = [];
  let token = "A";
  global.wx = {
    getStorageSync: k => k === "accessToken" ? token : null, setStorageSync() {},
    setNavigationBarTitle: ({title}) => titles.push(title),
    request(o) { requests.push(o); return { abort() { o.aborted = true; } }; },
    navigateTo(o) { events.push(o.url); }, switchTab(o) { events.push(o.url); },
  };
  global.getCurrentPages = () => stack;
  const { withTemplate } = require("../utils/template-host");
  const page = { ...withTemplate(key, {
    onLoad() { events.push("load"); }, onShow() { events.push("show"); },
    onHide() { events.push("hide"); }, onAccessRevoked() { events.push("revoke"); },
  }), setData(delta) {Object.assign(this.data, delta);} };
  function show(opts = {}) {
    if (stack.length === 1) {stack.push(page); page.onLoad(opts);}
    return page.onShow();
  }
  const feature = { id: "memes", enabled: true, maintenance: false, visiblePlacements: ["discover"], audience: "all" };
  function reply(extra = {}, statusCode = 200, r = requests.at(-1)) {
    r.success({statusCode, data: {pageKey: key, access:"visible", viewerRole:"normal", features:[feature],
      revision: 9, ...validate(key, defaults[key]), ...extra }});
  }
  t.after(() => {page.onUnload(); delete global.wx; delete global.getCurrentPages;});
  return {root, page, requests, events, titles, show, reply, changeToken: v => {token = v;}};
}

test("受控页面只请求一次，缓存命中仍需本次确认，回滚使用重新发布版本", async t => {
  const { page, requests, events, show, reply } = fixture(t);
  let opened = show();
  assert.match(requests[0].url, /page-entry\/meme.library\?placement=discover&contract=3/);
  assert.deepEqual(events, []);
  reply(); await opened;
  assert.equal(requests.length, 1);
  assert.deepEqual(events, ["load","show"]);
  page.onHide();
  opened = show();
  assert.equal(page.data.tplReady, false);
  assert.match(requests[1].url, /knownRevision=9/);
  reply({unchanged:true, spec:undefined, actions:undefined}); await opened;
  assert.equal(page.data.tpl.revision, 9);
  page.onHide();
  opened = show();
  const rev = structuredClone(defaults[key]);
  rev.blocks.splice(1,0,{type:"notice",text:"重新发布"});
  reply({revision:10,...validate(key,rev)}); await opened;
  assert.equal(page.data.tpl.layout[1].text,"重新发布");
  page.onHide();
  opened = show();reply({revision:11});await opened;
  assert.notEqual(page.data.tpl.layout[1].text,"重新发布");
});

test("未知来源、超时、不完整响应、过期缓存和拒绝均不得启动业务", async t => {
  const {page,show,events,requests,reply} = fixture(t);
  for (const patch of [{access:undefined},{features:[]},{unchanged:true,revision:99},{spec:null},null]) {
    const opened = show();
    if (patch) reply(patch); else requests.at(-1).fail({errMsg:"timeout"});
    await opened;
    assert.equal(page.data.tplReady,false);
    assert.equal(page.data.tpl,null);
  }
  const opened = show();reply({error:"mini_feature_restricted"},403);await opened;
  assert.ok(!events.includes("load"));
  assert.equal(events.at(-1),"/pages/index/index");
});

test("非法的显式来源不能回退到另一个开放位置", async t => {
  const {show,requests,events}=fixture(t);
  const opening=show({from:"unknown"});
  assert.equal(requests.length,0);
  await opening;
  assert.deepEqual(events,["/pages/index/index"]);
});

test("点击即发起，目标页只消费同一次同账号的授权，离开后作废", async t => {
  const {page,requests,show,events,reply,changeToken} = fixture(t);
  const { navigateTo } = require("../utils/page-entry");
  navigateTo(wx, {url:path});
  assert.equal(requests.length,1);
  assert.equal(events[0],path);
  const opened=show();
  assert.equal(requests.length,1);
  reply();await opened;
  assert.equal(page.data.tplReady,true);
  page.onHide();
  const returning=show();assert.equal(requests.length,2);
  changeToken("B");reply();await returning;
  assert.equal(page.data.tplReady,false);
});

test("列表被拒绝后，先前复查的迟到结果不能重新触发加载", async t => {
  const {requests,events}=fixture(t);
  let page;
  global.Page=def=>{page={...def,setData(patch){Object.assign(this.data,patch);}};};
  require("../pages/feedback/history/index");
  t.after(()=>{page.onUnload();delete global.Page;});
  const start=page.onShow();
  const pageKey="feedback.history";
  const decision={viewerRole:"normal",features:[{id:"feedback",enabled:true,maintenance:false,audience:"all",visiblePlacements:["profile"]}]};
  requests[0].success({statusCode:200,data:{access:"visible",...decision,pageKey,revision:1,...validate(pageKey,defaults[pageKey])}});
  await tick();
  assert.ok(requests[1].url.includes("/items?"));
  const refresh=page.runtime.refresh();
  requests[1].success({statusCode:403,data:{error:"mini_feature_restricted"}});
  await tick();
  requests[2].success({statusCode:200,data:decision});
  await Promise.all([start,refresh]);
  assert.equal(requests.length,3);
  assert.equal(page.data.templateReady,false);
  assert.equal(events.at(-1),"/pages/index/index");
});

test("跳转失败、超时或账号切换都会丢弃预先发起的请求", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { requests, show, reply, changeToken, page } = fixture(t);
  const { navigateTo } = require("../utils/page-entry");
  let failed = 0;
  navigateTo({ navigateTo(options) { options.fail(); } }, { url: path, fail() { failed++; } });
  assert.equal(failed, 1);
  assert.equal(requests[0].aborted, true);
  navigateTo(wx, { url: path });
  t.mock.timers.tick(3000);
  assert.equal(requests[1].aborted, true);
  navigateTo(wx, { url: path });
  changeToken("B");
  const start = show();
  assert.equal(requests[2].aborted, true);
  assert.equal(requests[3].header.Authorization, "Bearer B");
  reply({}, 200, requests[2]);
  await tick();
  assert.equal(page.data.tplReady, false);
  reply({error:"mini_feature_restricted"}, 403);
  await start;
  assert.equal(page.data.tplReady, false);
});

test("已加载的受控页面在隐藏期间换号，不得用旧数据恢复正文", async t => {
  const { requests, show, reply, events, changeToken, page } = fixture(t);
  const start = show();
  reply(); await start;
  page.onHide();
  changeToken("B");
  await show();
  assert.equal(requests.length, 1);
  assert.equal(page.data.tplReady, false);
  assert.equal(page.data.tpl, null);
  assert.deepEqual(events.slice(-2), ["revoke", "/pages/index/index"]);
});

test("公开直接页面也能并行加载，不发送账号令牌或额外的入口请求", async t => {
  const { root, requests } = fixture(t);
  const { navigateTo } = require("../utils/page-entry");
  const { withTemplate } = require("../utils/template-host");
  const direct = "account.legal";
  navigateTo(wx, {url:"/pages/legal/index?type=privacy"});
  assert.match(requests[0].url, /templates\/account\.legal\?placement=direct/);
  assert.equal(requests[0].header.Authorization, undefined);
  const page = { ...withTemplate(direct, {}), setData(delta) { Object.assign(this.data, delta); } };
  global.getCurrentPages = () => [root, page];
  page.onLoad({type:"privacy"});
  const opened = page.onShow();
  assert.equal(requests.length, 1);
  requests[0].success({statusCode: 200, data: {pageKey:direct, revision:3, ...validate(direct, defaults[direct])}});
  await opened;
  assert.equal(page.data.tpl.revision, 3);
  page.onUnload();
});
