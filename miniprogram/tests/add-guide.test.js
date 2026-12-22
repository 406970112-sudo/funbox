const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { defaults, validate } = require("../utils/template-contract");
const { entryView } = require("../packages/admin/features/catalog");
const key = "account.addGuide";
const feature = { id: "add-guide", name: "「我的小程序」添加引导", enabled: true, maintenance: false,
  audience: "all", placements: ["home", "points"], visiblePlacements: ["home", "points"] };
const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(t, token = "member", placement = "home") {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const requests = [], events = [], modals = [], links = [];
  const state = { token, added: false, checks: 0 };
  let def;
  global.Component = c => { def = c; };
  delete require.cache[require.resolve("../components/add-guide/index")];
  require("../components/add-guide/index");
  delete global.Component;
  global.wx = {
    getStorageSync(id) { return id === "accessToken" ? state.token : id === "funboxUser" ? { id: state.token } : null; },
    setStorageSync() {},
    request(r) { requests.push(r); },
    checkIsAddedToMyMiniProgram(o) { state.checks++; o.success({ added: state.added }); },
    navigateTo(o) { links.push(o.url); },
    showModal(o) { modals.push(o); },
  };
  const guide = {
    ...def.methods, data: { ...def.data, active: true, placement },
    setData(delta) { Object.assign(this.data, delta); },
    triggerEvent(name) { events.push(name); },
  };
  def.lifetimes.attached.call(guide);
  t.after(() => { def.lifetimes.detached.call(guide); delete global.wx; });
  const reply = async (part, data, statusCode = 200) => {
    const task = requests.shift();
    assert.ok(task && task.url.includes(part), task?.url || "missing " + part);
    task.success({ statusCode, data });
    await flush();
    return task;
  };
  const policy = patch => reply("/miniprogram/features", { viewerRole: state.token ? "normal" : "",
    features: [{ ...feature, ...patch }] });
  const template = async () => {
    await policy();
    await reply("/templates/" + key + "?placement=" + placement + "&contract=3",
      { pageKey: key, revision: 1, ...validate(key, defaults[key]) });
  };
  const observe = async (result, status) => reply("/points/add-guide", result, status);
  const ready = async () => {
    await template();
    const post = await observe({ claimed: false, gain: 0 });
    assert.equal(post.header.Authorization, "Bearer " + state.token);
    assert.deepEqual(post.data, { placement, added: false });
  };
  const tap = () => {
    const { type: ftType, onTap: ftAction } = guide.data.tpl.sections[guide.data.stage];
    guide.handleTemplateTap({ currentTarget: { dataset: { ftType, ftAction } } });
  };
  const active = value => { guide.data.active = value; def.properties.active.observer.call(guide); };
  const wait = async ms => { t.mock.timers.tick(ms); await flush(); };
  return { guide, policy, template, ready, observe, state, events, modals, requests, links, active, wait, tap };
}

test("the same compact guide appears before home actions and between points balance and sign-in", () => {
  for (const [file, placement] of [["pages/index/panel", "home"], ["packages/points/index", "points"]]) {
    assert.equal(JSON.parse(read(file + ".json")).usingComponents["fb-add-guide"], "/components/add-guide/index");
    const view = read(file + ".wxml");
    assert.ok(view.includes('placement="' + placement + '"'));
    const start = view.indexOf("<fb-add-guide");
    assert.ok(start > view.indexOf('hero"') && start < view.indexOf(placement === "home" ? "join-return" : "tpl.layout"));
  }
  const entry = entryView(feature);
  assert.equal(entry.visibleLabel, "首页 · 积分中心");
  assert.match(entry.rewardHint, /500 积分，每个账号限一次/);
  assert.match(entry.maintenanceHint, /暂停发放/);
});

test("添加引导与入口管理共用透明插画，在浅蓝和白色卡片上都有清晰轮廓", () => {
  const { PNG } = require("pngjs");
  const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
  const entry = entryView(feature);
  assert.equal(entry.local, false);
  assert.equal(entry.icon, "add-guide/entry.png");
  assert.ok(require("../config/asset-seed")[entry.icon]);
  const guide = read("components/add-guide/index.wxml");
  assert.ok(guide.includes('src="' + entry.icon + '"'));
  assert.match(guide, /<fb-asset[^>]*mode="aspectFit"/);
  const admin = read("packages/admin/features/index.wxml");
  assert.match(admin, /<fb-asset[^>]*class="entry-picture"[^>]*src="{{item.icon}}"[^>]*mode="aspectFit"/);
  for (const view of [guide, admin]) {
    assert.doesNotMatch(view, /guide-coin|★/);
    assert.match(view, /class="guide-placeholder"/);
  }
  const { width, height, data } = PNG.sync.read(fs.readFileSync(miniAssetSource(entry.icon)));
  assert.equal(width, height);
  assert.ok(width >= 144);
  for (const background of [[241, 246, 255], [255, 255, 255]]) {
    let visible = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      assert.ok(x > 0 && x < width - 1 && y > 0 && y < height - 1, "图案边缘被裁切");
      if (background.some((value, c) => value - data[i + c] > 90)) visible++;
    }
    assert.ok(visible > width * height * 0.2);
  }
});

test("guest goes to login, then only sees add instructions and receives a single automatic receipt", async t => {
  const g = mount(t, "");
  await g.template();
  assert.equal(g.guide.data.stage, "guest");
  assert.match(g.guide.data.tpl.sections.guest.title, /先登录，再添加/);
  assert.deepEqual(g.requests, []);
  g.tap();
  assert.deepEqual(g.links, ["/pages/auth/index?returnTo=%2Fpages%2Findex%2Findex"]);
  g.active(false);
  g.state.token = "member";
  g.active(true);
  await g.ready();
  assert.equal(g.guide.data.stage, "member");
  const { member, steps } = g.guide.data.tpl.sections;
  assert.doesNotMatch(JSON.stringify([member, steps]), /登录/);
  g.tap();
  assert.equal(g.guide.data.stage, "steps");
  await g.wait(1500);
  assert.deepEqual(g.requests, []);
  g.state.added = true;
  await g.wait(1500);
  const post = await g.observe({ claimed: true, gain: 500, balance: 530 });
  assert.deepEqual(post.data, { placement: "home", added: true });
  assert.equal(g.guide.data.stage, "");
  assert.deepEqual(g.events, ["awarded"]);
  assert.match(g.modals[0].content, /30 → 530/);
  g.modals[0].success({ confirm: true });
  assert.equal(g.links.at(-1), "/packages/points/index?view=history");
  await g.wait(10000);
  assert.deepEqual(g.requests, []);
});

test("adding before login, existing credits and removals never prompt another award", async t => {
  const g = mount(t, "");
  await g.template();
  g.state.added = true;
  await g.wait(5000);
  assert.equal(g.guide.data.stage, "");
  assert.deepEqual(g.requests, []);
  g.state.token = "member";
  for (const [added, claimed] of [[true, false], [true, true], [false, true]]) {
    g.active(false);
    g.state.added = added;
    g.active(true);
    await g.template();
    await g.observe({ claimed, gain: 0 });
    assert.equal(g.guide.data.stage, "");
  }
  assert.deepEqual(g.modals, []);
});

for (const placement of ["home", "points"]) {
  test(placement + " 已添加但未领奖，原页移除后恢复引导，只上报状态变化", async t => {
    const g = mount(t, "member", placement);
    g.state.added = true;
    await g.template();
    const first = await g.observe({ claimed: false, gain: 0 });
    assert.deepEqual(first.data, { placement, added: true });
    assert.equal(g.guide.data.stage, "");
    await g.wait(5000);
    assert.deepEqual(g.requests, []);

    // The WeChat menu can close without another onShow.
    g.state.added = false;
    await g.wait(5000);
    const removed = await g.observe({ claimed: false, gain: 0 });
    assert.deepEqual(removed.data, { placement, added: false });
    assert.equal(g.guide.data.stage, "member");
    assert.deepEqual(g.modals, []);
    await g.wait(5000);
    assert.deepEqual(g.requests, []);

    g.state.added = true;
    await g.wait(5000);
    await g.observe({ claimed: true, gain: 500, balance: 500 });
    assert.equal(g.guide.data.stage, "");
    assert.equal(g.modals.length, 1);
    assert.deepEqual(g.events, ["awarded"]);
  });
}

test("游客在微信菜单移除后恢复首页登录引导，不请求积分接口", async t => {
  const g = mount(t, "");
  g.state.added = true;
  await g.template();
  assert.equal(g.guide.data.stage, "");
  g.state.added = false;
  await g.wait(5000);
  assert.equal(g.guide.data.stage, "guest");
  assert.deepEqual(g.requests, []);
});

test("已领过积分时停止检测，移除也不再显示奖励引导", async t => {
  const g = mount(t);
  g.state.added = true;
  await g.template();
  await g.observe({ claimed: true, gain: 0 });
  g.state.added = false;
  await g.wait(10000);
  assert.equal(g.state.checks, 1);
  assert.equal(g.guide.data.stage, "");
  assert.deepEqual(g.requests, []);
});

test("no checks on denied, unconfirmed, maintenance, or unsupported entries", async t => {
  const g = mount(t);
  for (const patch of [{ visiblePlacements: ["points"] }, { enabled: false }, { audience: "vip" }, { id: "unknown" }, { maintenance: true }]) {
    await g.policy(patch);
    assert.equal(!!g.guide.data.tplMessage, !!patch.maintenance);
    assert.equal(g.guide.data.stage, "");
    assert.deepEqual(g.requests, []);
    g.active(false);
    g.active(true);
  }
  delete wx.checkIsAddedToMyMiniProgram;
  await g.template();
  assert.equal(g.state.checks, 0);
  assert.deepEqual(g.requests, []);
});

test("steps collapse in place, home close is per viewer and inactive tabs stop checking", async t => {
  const g = mount(t);
  await g.ready();
  g.tap();
  g.guide.close();
  assert.equal(g.guide.data.stage, "member");
  g.guide.close();
  g.active(false);
  await g.wait(45000);
  assert.equal(g.state.checks, 1);
  g.active(true);
  await g.ready();
  assert.equal(g.guide.data.stage, "");
  g.active(false);
  g.state.token = "next";
  g.active(true);
  await g.ready();
  assert.equal(g.guide.data.stage, "member");
});

test("points checks on return, retries a failed request and ignores a late credit for another login", async t => {
  const g = mount(t, "member", "points");
  await g.ready();
  g.active(false);
  g.state.added = true;
  g.active(true);
  await g.template();
  await g.observe({}, 503);
  assert.deepEqual(g.modals, []);
  await g.wait(2000);
  g.state.token = "next";
  const post = await g.observe({ claimed: true, gain: 500, balance: 500 });
  assert.deepEqual(post.data, { placement: "points", added: true });
  assert.deepEqual(g.events, []);
  assert.deepEqual(g.modals, []);
});

test("a policy change during the guide prevents late callbacks and further observations", async t => {
  const g = mount(t);
  await g.ready();
  g.tap();
  g.state.added = true;
  await g.wait(1500);
  const pending = g.requests.shift();
  assert.equal(pending.data.added, true);
  await g.wait(28500);
  await g.policy({ enabled: false });
  pending.success({ statusCode: 200, data: { claimed: true, gain: 500, balance: 500 } });
  await g.wait(5000);
  assert.equal(g.guide.data.stage, "");
  assert.deepEqual(g.modals, []);
  assert.deepEqual(g.links, []);
  assert.deepEqual(g.requests, []);
});

test("an invalid WeChat result never prepares a credit and the next valid observation recovers", async t => {
  const g = mount(t, "member", "points");
  g.state.added = null;
  await g.template();
  assert.deepEqual(g.requests, []);
  assert.equal(g.guide.data.stage, "");
  g.state.added = false;
  await g.wait(2000);
  await g.observe({ claimed: false, gain: 0 });
  assert.equal(g.guide.data.stage, "member");
  g.state.added = true;
  await g.wait(5000);
  await g.observe({ claimed: true, gain: 500, balance: 500 });
  assert.deepEqual(g.events, ["awarded"]);
  assert.equal(g.modals.length, 1);
});
