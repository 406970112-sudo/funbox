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
  assert.equal(pages.filter(p => !p.embedded).length, 53);
  assert.deepEqual(pages.filter(p => p.embedded).map(p => p.key), ["account.addGuide", "account.shareRewards"]);
  assert.deepEqual(require("../app.json").tabBar.list.map(b => b.pagePath).sort(),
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
  for (const key of ["game.gomoku", "game.xiangqi", "game.threeCard", "game.holdem", "game.zombie"]) {
    await t.test(key, async t => {
      const { page, policy } = mount(t, key);
      const changes = [];
      wx.setKeepScreenOn = ({ keepScreenOn }) => changes.push(keepScreenOn);
      const id = pages.find(p => p.key === key).feature;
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
