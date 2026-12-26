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
  const requests = [], events = [], visibility = [], links = [];
  const state = { token, added: false, checks: 0 };
  let def;
  global.Component = c => { def = c; };
  delete require.cache[require.resolve("../components/add-guide/index")];
  require("../components/add-guide/index");
  delete global.Component;
  global.wx = {
    getStorageSync(id) {
      if (id === "funboxInteractionPreferencesV1") return state.preferences;
      return id === "accessToken" ? state.token : id === "funboxUser" ? { id: state.token } : null;
    },
    setStorageSync() {},
    request(r) { requests.push(r); },
    checkIsAddedToMyMiniProgram(o) { state.checks++; o.success({ added: state.added }); },
    navigateTo(o) { links.push(o.url); },
  };
  const guide = {
    ...def.methods, data: { ...def.data, active: true, placement },
    setData(delta) { Object.assign(this.data, delta); },
    triggerEvent(name, detail) {
      if (name === "receiptchange") visibility.push(detail.visible);
      else events.push(name);
    },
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
  return { guide, policy, template, ready, observe, state, events, visibility, requests, links, active, wait, tap };
}

test("the shared guide appears before home actions and between points balance and sign-in", () => {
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

test("首页小金币堆保持静态堆叠，到账只滑落一枚，图片失败时仍有占位", t => {
  const { guide } = mount(t);
  const markup = read("components/add-guide/index.wxml");
  const coins = read("components/add-guide/coins.wxss");
  assert.equal(guide.data.cardCoins.length, 6);
  assert.equal(guide.data.receiptCoins.length, 14);
  assert.equal(markup.match(/class="sliding-coin"/g).length, 1);
  assert.match(markup, /<root-portal wx:if="{{receipt}}">[\s\S]*bindtap="replaySlide"/);
  assert.match(markup, /<fb-asset[^>]+src="points\/coin.png"[^>]+fallback=""[^>]*>\s*<view class="gold-fallback"/);
  assert.ok(require("../config/asset-seed")["points/coin.png"]);
  assert.match(coins, /prefers-reduced-motion:\s*no-preference/);
  assert.match(coins, /--slide:\s*720ms 80ms linear both/);
  assert.doesNotMatch(coins, /infinite/);
});

test("首页引导随主题切换卡片、按钮与扫光，角色配色覆盖深浅模式", () => {
  const home = read("pages/index/panel.wxss");
  const guide = read("components/add-guide/index.wxss");
  const rule = selector => home.split("\n" + selector + " {")[1].split("}")[0];
  assert.match(rule(".home-page.theme-new-year"), /--guide-button: linear-gradient/);
  assert.match(rule(".home-page.festive"), /--guide-button: var\(--fest-primary\)/);
  const role = rule(".home-page.role-skin");
  for (const token of ["card", "tint", "edge", "accent", "contrast", "glow"]) {
    assert.ok(role.includes("var(--role-" + token + ")"), token);
  }
  for (const token of ["guide-bg", "guide-button", "guide-button-ink", "guide-sweep", "role-muted", "role-ink", "role-accent"]) {
    assert.ok(guide.includes("var(--" + token + ","), token);
  }
});

test("首页星标和金币在每套主题的卡片底色上都有清晰轮廓，星标与入口管理共用", () => {
  const { PNG } = require("pngjs");
  const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
  const entry = entryView(feature);
  assert.ok(!entry.icon.startsWith("/"));
  assert.equal(entry.icon, "add-guide/entry.png");
  assert.ok(require("../config/asset-seed")[entry.icon]);
  const guide = read("components/add-guide/index.wxml");
  assert.ok(guide.includes('src="' + entry.icon + '"'));
  assert.match(guide, /<fb-asset[^>]*mode="aspectFit"/);
  const admin = read("packages/admin/features/entry-icon.wxml");
  assert.match(admin, /<fb-asset[^>]*class="entry-picture"[^>]*src="{{item.icon}}"[^>]*mode="aspectFit"/);
  for (const view of [guide, admin]) {
    assert.doesNotMatch(view, /guide-coin|★/);
    assert.match(view, /class="guide-placeholder"/);
  }
  const { FESTIVALS } = require("../utils/festivals");
  const { ROLE_THEMES } = require("../utils/role-themes");
  const backgrounds = new Set(["#fffdf3", "#fff2d9", "#fdfefe", "#f0f7ff", "#ffffff"]);
  for (const theme of [...FESTIVALS, ...ROLE_THEMES]) {
    const vars = Object.fromEntries(theme.style.split(";").map(pair => pair.split(":")));
    if (vars["--fest-mist"]) backgrounds.add(vars["--fest-mist"]);
    else backgrounds.add(vars["--role-card"]).add(vars["--role-tint"]);
  }
  for (const key of [entry.icon, "points/coin.png"]) {
    const { width, height, data } = PNG.sync.read(fs.readFileSync(miniAssetSource(key)));
    assert.equal(width, height);
    if (key === entry.icon) assert.ok(width >= 144);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const x = i / 4 % width, y = Math.floor(i / 4 / width);
      assert.ok(x > 0 && x < width - 1 && y > 0 && y < height - 1, "图案边缘被裁切");
    }
    for (const color of backgrounds) {
      const rgb = color.startsWith("#") ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g).map(Number);
      let visible = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] >= 128 && rgb.some((value, c) => Math.abs(value - data[i + c]) > 90)) visible++;
      }
      assert.ok(visible > width * height * 0.2, key + " 在 " + color + " 上不清晰");
    }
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
  assert.deepEqual(g.visibility, [true]);
  assert.deepEqual(g.guide.data.receipt, { gain: 500, before: 30, balance: 530, animate: true });
  g.guide.replaySlide();
  assert.equal(g.guide.data.slideId, 1);
  assert.equal(g.guide.data.receipt.balance, 530);
  assert.deepEqual(g.events, ["awarded"]);
  g.guide.viewHistory();
  g.guide.viewHistory();
  assert.equal(g.guide.data.receipt, null);
  assert.deepEqual(g.visibility, [true, false]);
  assert.deepEqual(g.links.slice(1), ["/packages/points/index?view=history"]);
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
    assert.equal(g.guide.data.receipt, null);
  }
  assert.deepEqual(g.visibility, []);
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
    assert.equal(g.guide.data.receipt, null);
    await g.wait(5000);
    assert.deepEqual(g.requests, []);

    g.state.added = true;
    await g.wait(5000);
    await g.observe({ claimed: true, gain: 500, balance: 500 });
    assert.equal(g.guide.data.stage, "");
    assert.deepEqual(g.guide.data.receipt, { gain: 500, before: 0, balance: 500, animate: true });
    g.guide.finishReceipt();
    g.guide.finishReceipt();
    g.guide.viewHistory();
    assert.equal(g.guide.data.receipt, null);
    assert.deepEqual(g.visibility, placement === "home" ? [true, false] : []);
    assert.deepEqual(g.links, []);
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
  assert.equal(g.guide.data.receipt, null);
  await g.wait(2000);
  g.state.token = "next";
  const post = await g.observe({ claimed: true, gain: 500, balance: 500 });
  assert.deepEqual(post.data, { placement: "points", added: true });
  assert.deepEqual(g.events, []);
  assert.equal(g.guide.data.receipt, null);
});

test("a policy change during the guide prevents late callbacks and further observations", async t => {
  const g = mount(t);
  const events = require("../utils/entry-events");
  events.show();
  t.after(events.hide);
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
  assert.equal(g.guide.data.receipt, null);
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
  assert.equal(g.guide.data.receipt.balance, 500);
});

test("已在别处领取时只刷新余额，不展示到账弹窗", async t => {
  const g = mount(t);
  await g.ready();
  g.state.added = true;
  await g.wait(5000);
  await g.observe({ claimed: true, gain: 0, balance: 560 });
  assert.deepEqual(g.events, ["awarded"]);
  assert.equal(g.guide.data.receipt, null);
  assert.deepEqual(g.visibility, []);
});

for (const preferences of [{ motion: "light" }, { motion: "off" }, { celebration: false }]) {
  test("收起页面清除回执，关闭动效仍可查看到账积分 " + JSON.stringify(preferences), async t => {
    const g = mount(t);
    g.state.preferences = preferences;
    await g.ready();
    g.state.added = true;
    await g.wait(5000);
    await g.observe({ claimed: true, gain: 500, balance: 560 });
    assert.deepEqual(g.guide.data.receipt, { gain: 500, before: 60, balance: 560, animate: false });
    g.guide.replaySlide();
    assert.equal(g.guide.data.slideId, 0);
    g.active(false);
    assert.equal(g.guide.data.receipt, null);
    assert.deepEqual(g.visibility, [true, false]);
    g.guide.viewHistory();
    assert.deepEqual(g.links, []);
  });
}
