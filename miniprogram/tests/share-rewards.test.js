const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
const source = require("../../frontend/scripts/mini-asset-source.cjs");
const { shareSkin } = require("../components/share-rewards/theme");
const { FESTIVALS } = require("../utils/festivals");
const { ROLE_THEMES } = require("../utils/role-themes");
const invite = require("../utils/share-invite");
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
  assert.ok(home.indexOf("<fb-share-rewards") > home.indexOf("website-card"));
  const component = read("components/share-rewards/index.wxml");
  assert.match(component, /每天最多领.*2,100.*积分/);
  assert.match(component, /open-type="\{\{ready \? 'share'/);
  assert.match(component, /本次访问中登录/);
  assert.match(component, /最先邀请成功的人/);
  assert.match(component, /按北京时间每天零点重置/);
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

test("规则独立开关，游客跳转登录，切换账号时丢弃旧请求，网络失败能重试", async t => {
  const { storage } = setup(t);
  let def, dest, late;
  global.Component = definition => { def = definition; };
  require("../components/share-rewards/index");
  const events = [];
  const panel = { data: { ...def.data }, ...def.methods,
    setData(patch) { Object.assign(this.data, patch); },
    triggerEvent(name, data) { events.push([name, data.visible]); },
  };
  wx.navigateTo = o => { dest = o.url; };
  panel.onShow();
  panel.openRules();
  assert.equal(dest, undefined);
  panel.onShareTap();
  assert.match(dest, /^\/pages\/auth\/index\?returnTo=/);
  const request = wx.request;
  wx.request = o => { late = o.success; };
  storage.accessToken = "alice";
  auth.syncAccessToken();
  assert.ok(panel.data.loading);
  auth.clearSession();
  late({ statusCode: 200, data: { code } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(panel.data.ready, false);
  wx.request = o => o.fail({ errMsg: "offline" });
  storage.accessToken = "bob";
  auth.syncAccessToken();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(panel.data.failed, true);
  wx.request = request;
  await panel.onShareTap();
  assert.equal(panel.data.ready, true);
  panel.onHide();
  assert.equal(panel.data.rules, false);
  assert.deepEqual(events, [["ruleschange", true], ["ruleschange", false]]);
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
  for (const id of ids) {
    const skin = shareSkin("theme-" + id);
    assert.equal(skin.art, "share-rewards/" + id + ".png");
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
