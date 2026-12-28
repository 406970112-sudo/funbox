const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { shareSkin } = require("../components/share-rewards/theme");
const { FESTIVALS } = require("../utils/festivals");
const { ROLE_THEMES, SEA_THEMES, JUJUTSU_THEMES } = require("../utils/role-themes");
const invite = require("../utils/share-invite");
const key = "account.shareRewards";
const { defaults, validate } = require("../utils/template-contract");
const entryEvents = require("../utils/entry-events");
const auth = require("../utils/auth");
const code = "aB_" + "9".repeat(21);
const card = { path: "pages/index/index", scene: 1007, query: { shareInvite: code } };
const button = { from: "button", target: { dataset: { shareReward: "1" } } };

function setup(t, token = "") {
  const storage = { accessToken: token };
  const calls = [];
  global.wx = {
    getStorageSync: key => storage[key] || "",
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: key => { delete storage[key]; },
    login: o => o.success({ code: "wechat-code" }),
    request(o) {
      calls.push(o);
      const data = o.url.endsWith("/share/code") ? { code } : { accessToken: "new-token", user: { id: "alice" } };
      o.success({ statusCode: 200, data });
    },
  };
  auth.syncAccessToken();
  t.after(() => {
    invite.resetShareSession();
    delete global.wx;
    delete global.Component;
  });
  return { calls, storage };
}

test("首页移除扫码、输码和对应骨架，占用页面末尾而不覆盖工具", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const home = read("pages/index/panel.wxml");
  assert.doesNotMatch(home + read("templates/entry-status.wxml"), /quick-join-bar|scanToJoin|openManualJoin|扫一扫入桌|输码加入/);
  assert.ok(home.indexOf("<fb-share-rewards") > home.indexOf("homePinnedCards"));
  const component = read("components/share-rewards/index.wxml");
  const copy = JSON.stringify(defaults[key]);
  assert.match(copy, /每天最多领/);
  assert.match(component, /region.title.*2,100.*region.unit/);
  assert.match(component, /open-type="\{\{ready \? 'share'/);
  assert.match(copy, /本次访问中登录/);
  assert.match(copy, /最先邀请成功的人/);
  assert.match(copy, /按北京时间每天零点重置/);
  assert.equal(component.match(/is="share-button"/g).length, 2);
});

test("只有首页奖励按钮带邀请码，预取复用且账号切换不会带走旧分享", async t => {
  const { calls, storage } = setup(t, "alice-token");
  const page = require("../utils/tab-page").createTabPage(0);
  await Promise.all([invite.prepareShare("alice-token"), invite.prepareShare("alice-token")]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].header.Authorization, "Bearer alice-token");
  const result = page.onShareAppMessage(button);
  assert.equal(result.path, "/pages/index/index?shareInvite=" + code);
  assert.match(result.imageUrl, /^https:\/\/xwhub\.cn\/miniprogram\/share-rewards\/cover\.[a-f0-9]{40}\.png$/);
  assert.equal(page.onShareAppMessage({ from: "menu" }).path, "/pages/index/index");
  assert.equal(page.onShareTimeline().query, "");
  storage.accessToken = "bob-token";
  auth.syncAccessToken();
  assert.equal(page.onShareAppMessage(button).path, "/pages/index/index");
});

test("体验版不复用正式版分享码或待登录邀请，开发版与正式版共用", async t => {
  const { calls } = setup(t);
  let envVersion = "release";
  wx.getAccountInfoSync = () => ({ miniProgram: { envVersion } });
  await invite.prepareShare("alice");
  await invite.acceptShare(card, "");
  envVersion = "develop";
  assert.ok(invite.rewardSharePath(button, "alice"));
  assert.equal(invite.loginInvite().header["X-Funbox-Share"], code);
  envVersion = "trial";
  assert.equal(invite.rewardSharePath(button, "alice"), "");
  assert.deepEqual(invite.loginInvite(), {});
  await invite.prepareShare("alice");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].header["X-Mini-Env-Version"], "trial");
});

test("已登录访客只上报卡片访问，不提交奖励或新老用户身份", async t => {
  const { calls } = setup(t, "friend");
  await invite.acceptShare({ ...card, path: "pages/score/room/index" }, "friend");
  await invite.acceptShare({ ...card, query: { shareInvite: "../invalid" } }, "friend");
  await invite.acceptShare({ ...card, scene: 1001 }, "friend");
  assert.equal(calls.length, 0);
  await invite.acceptShare(card, "friend");
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/points\/share\/accept$/);
  assert.deepEqual(calls[0].data, { code });
  assert.equal(calls[0].header.Authorization, "Bearer friend");
  assert.deepEqual(invite.loginInvite(), {});
});

test("游客不发分，登录失败可重试，离开小程序后邀请失效", async t => {
  const { calls } = setup(t);
  await invite.acceptShare(card, "");
  assert.equal(calls.length, 0);
  const request = wx.request;
  wx.request = o => o.success({ statusCode: 401, data: { error: "invalid_credentials" } });
  await assert.rejects(auth.login("user", "wrong"));
  wx.request = request;
  await auth.login("user", "good");
  assert.equal(calls[0].header["X-Funbox-Share"], code);
  assert.deepEqual(invite.loginInvite(), {});
  auth.clearSession();
  await invite.acceptShare(card, "");
  invite.endVisit();
  await auth.login("user", "good");
  assert.equal(calls[1].header["X-Funbox-Share"], undefined);
});

test("微信登录、手机注册使用本次邀请，过期的登录响应不会串到另一次访问", async t => {
  const { calls } = setup(t);
  for (const login of [auth.loginWithWeChat, () => auth.register({ username: "alice" })]) {
    await invite.acceptShare({ ...card, scene: 1008 }, "");
    await login();
    assert.equal(calls.at(-1).header["X-Funbox-Share"], code);
    assert.deepEqual(invite.loginInvite(), {});
    auth.clearSession();
  }
  let resolve;
  wx.request = o => { resolve = o.success; };
  const old = invite.acceptShare(card, "stale");
  invite.endVisit();
  resolve({ statusCode: 401 });
  await old;
  assert.deepEqual(invite.loginInvite(), {});
});

function mount(t, token) {
  const { storage } = setup(t, token);
  const state = { storage, requests: [], events: [], links: [], revision: 1,
    feature: { id: "share-rewards", enabled: true, maintenance: false, visiblePlacements: ["home"], audience: "all" },
    spec: structuredClone(defaults[key]) };
  wx.connectSocket = () => ({
    onMessage(callback) { state.message = event => callback({ data: JSON.stringify(event) }); },
    onClose() {}, onError() {}, close() {},
  });
  wx.navigateTo = ({ url }) => state.links.push(url);
  wx.request = r => {
    state.requests.push(r.url);
    const reply = data => r.success({ statusCode: 200, data });
    if (r.url.endsWith("/features")) {
      return reply({ viewerRole: storage.accessToken ? "normal" : "", features: [state.feature] });
    }
    if (r.url.includes("/templates/" + key + "?placement=home&contract=3")) {
      return reply({ pageKey: key, revision: state.revision, ...validate(key, state.spec) });
    }
    if (r.url.endsWith("/points/share/code")) {
      if (state.getCode) return state.getCode(r);
      return reply({ code });
    }
    assert.fail(r.url);
  };
  let def;
  global.Component = definition => { def = definition; };
  delete require.cache[require.resolve("../components/share-rewards/index")];
  require("../components/share-rewards/index");
  const panel = state.panel = { data: { ...def.data, active: true }, ...def.methods,
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, data) { state.events.push([name, data.visible]); },
  };
  entryEvents.show();
  def.lifetimes.attached.call(panel);
  t.after(() => { def.lifetimes.detached.call(panel); entryEvents.hide(); });
  state.tap = (ftType, ftAction = panel.data.tpl?.sections[ftType].onTap) =>
    panel.handleTemplateTap({ currentTarget: { dataset: { ftType, ftAction } } });
  return state;
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test("分享模板校验完成后才允许操作，登录和切换账号需重新检查，网络失败可重试", async t => {
  const state = mount(t, "");
  const { panel, storage, tap } = state;
  assert.equal(panel.data.tplReady, false);
  await tick();
  assert.equal(panel.data.tplReady, true);
  tap("shareCard", "onShareTap");
  assert.deepEqual(state.links, []);
  assert.equal(panel.data.rules, false);
  tap("shareCard");
  assert.equal(panel.data.rules, true);
  tap("rulesHeader");
  assert.equal(panel.data.rules, false);
  tap("shareAction");
  assert.match(state.links[0], /^\/pages\/auth\/index\?returnTo=/);
  let late;
  state.getCode = r => { late = r.success; };
  storage.accessToken = "alice";
  auth.syncAccessToken();
  await tick();
  assert.ok(panel.data.loading);
  auth.clearSession();
  late({ statusCode: 200, data: { code } });
  await tick();
  assert.equal(panel.data.ready, false);
  state.getCode = r => r.fail({ errMsg: "offline" });
  storage.accessToken = "bob";
  auth.syncAccessToken();
  await tick();
  assert.equal(panel.data.failed, true);
  state.getCode = null;
  await tap("shareAction");
  assert.equal(panel.data.ready, true);
  assert.deepEqual(state.events, [["ruleschange", true], ["ruleschange", false]]);
});

test("分享模板发布通知让当前首页重新加载卡片和弹窗，没有复用旧文案或重复取码", async t => {
  const state = mount(t, "member");
  await tick();
  const { panel, requests, tap, message } = state;
  tap("shareCard");
  state.spec.blocks[0].label = "查看详情";
  state.spec.blocks[1].title = "邀请奖励规则";
  state.revision++;
  message({ type: "features-changed", featureId: "share-rewards" });
  assert.equal(panel.data.rules, false);
  await tick();
  assert.equal(panel.data.tpl.sections.shareCard.label, "查看详情");
  assert.equal(panel.data.tpl.sections.rulesHeader.title, "邀请奖励规则");
  assert.equal(panel.data.ready, true);
  assert.equal(requests.filter(url => url.endsWith("/share/code")).length, 1);
});

test("邀请码被拒绝时只复查一次入口，旧配置不会触发循环请求", async t => {
  const state = mount(t, "member");
  let attempts = 0;
  state.getCode = r => {
    if (++attempts === 1) r.success({ statusCode: 403, data: { error: "mini_feature_restricted" } });
  };
  await tick();
  assert.equal(attempts, 1);
  assert.equal(state.requests.filter(url => url.endsWith("/features")).length, 2);
  assert.equal(state.panel.data.failed, true);
  assert.equal(state.panel.data.ready, false);
  state.getCode = r => {
    state.feature.maintenance = true;
    r.success({ statusCode: 503, data: { error: "mini_feature_maintenance" } });
  };
  await state.tap("shareAction");
  assert.equal(state.panel.data.tplReady, false);
  assert.match(state.panel.data.tplMessage, /维护/);
});

test("入口关闭、限制受众和维护时不取邀请码，弹窗收起并可重新加载发布的卡片和规则", async t => {
  const state = mount(t, "member");
  const { feature, panel, tap, requests } = state;
  feature.enabled = false;
  await panel.retryTemplate();
  assert.equal(panel.data.tplReady, false);
  assert.ok(requests.every(url => url.endsWith("/features")));
  feature.enabled = true;
  feature.audience = "vip";
  await panel.retryTemplate();
  assert.ok(requests.every(url => url.endsWith("/features")));
  feature.audience = "all";
  await panel.retryTemplate();
  await tick();
  assert.ok(panel.data.ready);
  tap("shareCard");
  feature.maintenance = true;
  await panel._tplRuntime.refresh();
  assert.equal(panel.data.rules, false);
  assert.equal(panel.data.ready, false);
  assert.match(panel.data.tplMessage, /维护/);
  assert.deepEqual(state.events, [["ruleschange", true], ["ruleschange", false]]);
  state.spec.blocks[0].title = "每日可得";
  state.spec.blocks[1].title = "邀请好友规则";
  state.spec.blocks.splice(2, 0, { type: "notice", text: "额外说明" });
  state.revision++;
  feature.maintenance = false;
  await panel.retryTemplate();
  assert.equal(panel.data.tpl.sections.shareCard.title, "每日可得");
  assert.equal(panel.data.tpl.sections.rulesHeader.title, "邀请好友规则");
  assert.equal(panel.data.tpl.layout[2].text, "额外说明");
  tap("shareCard");
  feature.visiblePlacements = [];
  await panel._tplRuntime.refresh();
  assert.equal(panel.data.rules, false);
  assert.equal(panel.data.tplReady, false);
  assert.equal(panel.data.tplMessage, "");
});

test("入口管理支持分享入口和提示，模板不能覆盖发分数值或挤压按钮", () => {
  const { entryView, filteredView, emptyFilter } = require("../packages/admin/features/catalog");
  const entry = entryView({ id: "share-rewards", name: "分享领积分", placements: ["home"], visiblePlacements: ["home"], enabled: true });
  assert.equal(entry.group, "other");
  assert.equal(entry.visibleLabel, "首页");
  assert.equal(entry.icon, "share-rewards/cover.png");
  for (const search of ["邀请好友", "规则弹窗", "fxljf"]) {
    const result = filteredView({ features: [entry], group: "other", search }, { ...emptyFilter, location: "home" });
    assert.deepEqual(result.items.map(item => item.id), ["share-rewards"]);
  }
  assert.match(entry.rewardHint, /暂停发分/);
  assert.match(entry.maintenanceHint, /暂停/);
  const spec = structuredClone(defaults[key]);
  const { sectionPreview } = require("../packages/admin/utils/template-studio");
  assert.equal(sectionPreview(spec.blocks[0]).texts[0], "每天最多领 2,100 积分");
  assert.match(sectionPreview(spec.blocks[3]).texts[1], /新用户.*\+100.*2,000/);
  assert.match(sectionPreview(spec.blocks[3]).texts[2], /老用户.*\+10.*100/);
  spec.blocks[0].title = "超出首页卡片容量的标题";
  assert.throws(() => validate(key, spec), /8 字/);
  spec.blocks[0].title = "每日可得";
  spec.blocks[3].newAmount = 500;
  assert.throws(() => validate(key, spec), /未注册属性/);
});

test("全部主题共用动效，背景均有首启摘要，按钮和规则文字满足深浅色对比度", () => {
  const seed = require("../config/asset-seed");
  function luma(hex) {
    const [r, g, b] = hex.slice(1).match(/../g).map(h => parseInt(h, 16) / 255)
      .map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
    return .2126 * r + .7152 * g + .0722 * b + .05;
  }
  function contrast(a, b, label) {
    assert.ok(Math.max(luma(a) / luma(b), luma(b) / luma(a)) >= 4.5, label);
  }
  const ids = ["default", "winter", "new-year", ...FESTIVALS.map(t => t.id), ...ROLE_THEMES.map(t => t.id)];
  const covers = new Map(ids.map(id => [id, "share-rewards/" + id + ".png"]));
  for (const role of JUJUTSU_THEMES) covers.set(role.id, "share-rewards/default.png");
  for (const role of SEA_THEMES) covers.set(role.id, "sea/" + role.key + "-share.png");
  for (const [id, cover] of covers) {
    const skin = shareSkin("theme-" + id);
    assert.equal(skin.art, cover);
    assert.ok(seed[skin.art]);
    const { width, height } = PNG.sync.read(fs.readFileSync(source(skin.art)));
    assert.deepEqual([width, height], [750, 362]);
    const colors = Object.fromEntries(skin.style.split(";").map(pair => pair.slice(2).split(":")));
    for (const background of ["start", "horizon", "mist", "base", "card"]) {
      for (const text of ["text", "muted", "primary"]) contrast(colors[text], colors[background], id);
    }
    for (const fill of ["action", "shine"]) contrast(colors.foreground, colors[fill], id);
  }
  assert.equal(shareSkin(""), shareSkin("theme-default"));
  const atlas = PNG.sync.read(fs.readFileSync(source("share-rewards/motion.png")));
  assert.deepEqual([atlas.width, atlas.height], [288 * 8, 160 * 8]);
  assert.ok(atlas.data.some((value, i) => i % 4 === 3 && value === 0));
});
