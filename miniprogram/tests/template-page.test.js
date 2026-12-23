const test = require("node:test");
const assert = require("node:assert/strict");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");
const { createTemplateLoader } = require("../utils/template-loader");

const tick = () => new Promise(resolve => setImmediate(resolve));
const feedback = { id: "feedback", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["profile"] };

function setup(t, key = "feedback.history") {
  const storage = {
    [ACCESS_TOKEN_STORAGE_KEY]: "token",
    "funbox.feature-entries.v1": [feedback],
    funboxUser: { role: "svip" }
  };
  const requests = [], loads = [], renders = [], clears = [];
  global.wx = {
    getStorageSync: id => storage[id],
    setStorageSync: (id, value) => { storage[id] = value; },
    request: options => requests.push(options),
  };
  t.after(() => { delete global.wx; });
  for (const name of ["template-page", "feature-entries"]) delete require.cache[require.resolve("../utils/" + name)];
  const { createTemplatePage } = require("../utils/template-page");
  const page = createTemplatePage({
    pageKey: key,
    fetchTemplate(pageKey, current) {
      const load = { pageKey, current, aborted: false };
      loads.push(load);
      const promise = new Promise((resolve, reject) => Object.assign(load, { resolve, reject }));
      return { promise, abort() { load.aborted = true; } };
    },
    render: spec => renders.push(spec),
    clear: reason => clears.push(reason),
  });
  function reply(features = [feedback], viewerRole = "normal") {
    const request = requests.shift();
    assert.match(request.url, /\/miniprogram\/features$/);
    request.success({ statusCode: 200, data: { features, viewerRole } });
  }
  return { page, storage, requests, loads, renders, clears, reply };
}

test("no template work while policy is pending, unavailable, disabled, misplaced or restricted", async t => {
  const { page, requests, loads, renders, reply } = setup(t);
  for (const [features, role] of [
    [[{ ...feedback, enabled: false }]],
    [[{ ...feedback, visiblePlacements: ["home"] }]],
    [[{ ...feedback, maintenance: true }]],
    [[{ ...feedback, audience: "vip" }], "normal"],
    [[{ ...feedback, audience: "svip" }], "invalid"],
    [[{ ...feedback, id: "notebook" }]],
    [[], "normal"],
    [[feedback], ""],
  ]) {
    const ready = page.show();
    assert.equal(loads.length, 0);
    reply(features, role);
    await ready;
  }
  const retry = page.refresh();
  requests.shift().fail({ errMsg: "network down" });
  await retry;
  assert.deepEqual(loads, []);
  assert.deepEqual(renders, []);
});

test("late results are dropped on disable, repeated allow is deduplicated and reopening reloads once", async t => {
  const { page, reply, loads, renders, clears } = setup(t);
  const visit = page.show();
  reply();
  await tick();
  assert.equal(loads.length, 1);
  assert.equal(loads[0].current(), true);
  const refresh = page.refresh();
  reply();
  await tick();
  assert.equal(loads.length, 1);
  const close = page.refresh();
  reply([{ ...feedback, enabled: false }]);
  await close;
  assert.equal(loads[0].aborted, true);
  assert.equal(loads[0].current(), false);
  assert.equal(clears.at(-1), "hidden");
  const reopen = page.refresh();
  reply();
  await tick();
  assert.equal(loads.length, 2);
  loads[0].resolve("stale");
  loads[1].resolve("new");
  await Promise.all([visit, refresh, reopen]);
  assert.deepEqual(renders, ["new"]);
  const stillOpen = page.refresh();
  reply();
  await stillOpen;
  assert.equal(loads.length, 2);
  const maintenance = page.refresh();
  reply([{ ...feedback, maintenance: true }]);
  await maintenance;
  assert.equal(clears.at(-1), "maintenance");
});

test("unknown links and unauthenticated history never load, even with a public feature", async t => {
  const { page, storage, loads, reply, requests } = setup(t);
  storage[ACCESS_TOKEN_STORAGE_KEY] = "";
  const show = page.show();
  reply([feedback], "");
  await show;
  const unknown = require("../utils/template-page").createTemplatePage({
    pageKey: "feedback.guide../wrong", fetchTemplate: () => loads.push("bad"), clear() {}, render() {}
  });
  await unknown.show();
  assert.equal(requests.length, 0);
  assert.equal(loads.length, 0);
});

test("public guide allows guests only on live approval, never after hiding or switching accounts", async t => {
  const { page, storage, loads, renders, reply } = setup(t, "feedback.guide.screenshot");
  storage[ACCESS_TOKEN_STORAGE_KEY] = "";
  const cancelled = page.show();
  page.hide();
  reply([feedback], "");
  await cancelled;
  assert.equal(loads.length, 0);
  const visit = page.show();
  reply([feedback], "");
  await tick();
  assert.equal(loads.length, 1);
  storage[ACCESS_TOKEN_STORAGE_KEY] = "another";
  assert.equal(loads[0].current(), false);
  loads[0].resolve("stale guest");
  await visit;
  const next = page.show();
  reply([{ ...feedback, audience: "vip" }], "svip");
  await tick();
  page.hide();
  assert.equal(loads[1].aborted, true);
  loads[1].resolve("stale account");
  await next;
  assert.deepEqual(renders, []);
});

test("only explicit visible starts work and an error allows a clean retry", async () => {
  const events = [];
  let count = 0;
  const loader = createTemplateLoader({
    fetchTemplate() { count++; return count === 1 ? Promise.reject(new Error("offline")) : Promise.resolve("ok"); },
    render: result => events.push(result),
    clear: reason => events.push(reason)
  });
  for (const status of [undefined, "cached", "failed", "loading", "maintenance", "available", "hidden"]) loader.apply(status);
  assert.equal(count, 0);
  await loader.apply("visible");
  assert.equal(events.at(-1), "load-failed");
  await loader.apply("visible");
  assert.equal(events.at(-1), "ok");
});

test("对局内游客登录不卸载已通过的游戏页，账号切换依旧失效",async t=>{
  const {page,storage,reply,loads,clears}=setup(t,"game.holdem");
  storage[ACCESS_TOKEN_STORAGE_KEY]="";
  const games=[{...feedback,id:"holdem",visiblePlacements:["discover"]}];
  const showing=page.show();reply(games,"");await tick();
  assert.equal(loads.length,1);loads[0].resolve({});await showing;
  storage[ACCESS_TOKEN_STORAGE_KEY]="wallet";
  const linking=page.guestGameLogin();
  assert.equal(loads[0].current(),false);reply(games,"normal");await linking;
  assert.equal(loads[0].current(),true);
  assert.equal(loads.length,1);assert.deepEqual(clears,["checking"]);
  storage[ACCESS_TOKEN_STORAGE_KEY]="another";
  page.guestGameLogin();
  assert.equal(loads[0].current(),false);
});
