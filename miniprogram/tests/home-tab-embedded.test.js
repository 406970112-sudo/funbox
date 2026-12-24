const test = require("node:test");
const assert = require("node:assert/strict");
const auth = require("../utils/auth");
const events = require("../utils/entry-events");
const { defaults, validate } = require("../utils/template-contract");
const { resetShareSession } = require("../utils/share-invite");

const tick = () => new Promise(resolve => setImmediate(resolve));

function mount(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const features = ["add-guide", "share-rewards"].map(id => ({
    id, enabled: true, maintenance: false, audience: "all", visiblePlacements: ["home"],
  }));
  const state = { token: "alice", checks: 0, added: false, calls: [], features };
  global.wx = {
    getStorageSync: key => key === "accessToken" ? state.token : key === "funboxUser" ? { id: state.token } : null,
    setStorageSync() {},
    connectSocket: () => ({
      onMessage(fn) {
        state.changed = featureId => fn({ data: JSON.stringify({ type: "features-changed", featureId }) });
      },
      onClose() {}, onError() {}, close() {},
    }),
    checkIsAddedToMyMiniProgram({ success }) { state.checks++; success({ added: state.added }); },
    request({ url, data, success }) {
      const path = url.split("/miniprogram/")[1].split("?")[0];
      state.calls.push(path);
      const reply = body => success({ statusCode: 200, data: body });
      if (path === "features") return reply({ features, viewerRole: "normal" });
      if (path === "points/share/code") return reply({ code: "a".repeat(24) });
      if (path === "points/add-guide") {
        if (data.added) state.credit = () => reply({ claimed: true, gain: 500, balance: 550 });
        else reply({ claimed: false, gain: 0 });
        return;
      }
      const pageKey = path.split("/")[1];
      reply({ pageKey, revision: 1, ...validate(pageKey, defaults[pageKey]) });
    },
  };
  auth.syncAccessToken();
  events.show();
  const components = ["add-guide", "share-rewards"].map(name => {
    let def;
    global.Component = value => { def = value; };
    const path = require.resolve("../components/" + name + "/index");
    delete require.cache[path];
    require(path);
    const component = {
      ...def.methods, data: { ...def.data, active: true, paused: false, placement: "home" },
      setData(patch) { Object.assign(this.data, patch); },
      triggerEvent() {},
    };
    def.lifetimes.attached.call(component);
    return { component, def };
  });
  [state.guide, state.share] = components.map(item => item.component);
  state.pause = value => {
    for (const { component, def } of components) {
      component.data.paused = value;
      def.properties.paused?.observer?.call(component, value);
    }
  };
  state.hide = () => components.forEach(({ component, def }) => def.pageLifetimes.hide.call(component));
  t.after(() => {
    for (const { component, def } of components) def.lifetimes.detached.call(component);
    events.hide();
    resetShareSession();
    delete global.Component;
    delete global.wx;
  });
  return state;
}

test("切走首页暂停微信检查并收起分享规则，切回保留两张卡片且不重复请求", async t => {
  const s = mount(t);
  await tick();
  assert.equal(s.guide.data.stage, "member");
  assert.equal(s.share.data.ready, true);
  s.share.openRules();
  s.calls.length = 0;
  s.pause(true);
  t.mock.timers.tick(6000);
  await tick();
  assert.equal(s.checks, 1);
  assert.equal(s.share.data.rules, false);
  s.pause(false);
  assert.equal(s.guide.data.stage, "member");
  assert.equal(s.share.data.ready, true);
  await tick();
  assert.equal(s.checks, 2);
  assert.deepEqual(s.calls, []);
  s.pause(true);
  s.hide();
  assert.equal(s.guide.data.stage, "");
  assert.equal(s.share.data.tplReady, false);
});

test("切走后迟到的奖励不弹窗，换账号不在隐藏的首页发起业务请求，入口关闭即时收起", async t => {
  const s = mount(t);
  await tick();
  s.added = true;
  t.mock.timers.tick(5000);
  await tick();
  s.pause(true);
  s.credit();
  s.credit = null;
  await tick();
  assert.equal(s.guide.data.receipt, null);
  s.calls.length = 0;
  s.token = "bob";
  auth.syncAccessToken();
  await tick();
  assert.equal(s.guide.data.stage, "");
  assert.equal(s.share.data.ready, false);
  assert.ok(!s.calls.some(path => path.startsWith("points/")));
  s.features[1].enabled = false;
  s.changed("share-rewards");
  assert.equal(s.share.data.tplReady, false);
  await tick();
  s.pause(false);
  await tick();
  assert.equal(s.share.data.tplReady, false);
  assert.ok(s.credit);
  s.credit();
  await tick();
  assert.equal(s.guide.data.receipt?.gain, 500);
  s.pause(true);
  assert.equal(s.guide.data.receipt, null);
  s.calls.length = 0;
  s.pause(false);
  await tick();
  assert.deepEqual(s.calls, []);
});

test("首页隐藏时断网撤销两张卡片，重连后先验权再按需恢复业务", async t => {
  const s = mount(t);
  await tick();
  s.pause(true);
  events.network(false);
  assert.equal(s.guide.data.tplReady, false);
  assert.equal(s.share.data.ready, false);
  s.calls.length = 0;
  s.pause(false);
  await tick();
  assert.deepEqual(s.calls, []);
  s.pause(true);
  s.features[0].maintenance = true;
  events.network(true);
  await tick();
  assert.equal(s.guide.data.tplReady, false);
  assert.match(s.guide.data.tplMessage, /维护/);
  assert.equal(s.share.data.tplReady, true);
  assert.equal(s.share.data.ready, false);
  s.pause(false);
  await tick();
  assert.equal(s.share.data.ready, true);
  assert.equal(s.checks, 1);
});
