require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function mount(name, options = {}) {
  let definition;
  global.Page = page => { definition = page; };
  const file = require.resolve("../packages/admin/" + name + "/index.js");
  delete require.cache[file];
  require(file);
  const page = {
    ...definition, route: "packages/admin/" + name + "/index",
    data: { ...definition.data },
    setData(patch) { Object.assign(this.data, patch); },
  };
  page.onLoad(options);
  return page;
}

function harness(t) {
  const session = { userId: "operator", permissions: ["users.read", "users.points"] };
  const requests = [];
  const env = {
    session, requests,
    preview: () => ({ total: 3217, day: "2026-12-26", byRole: { normal: 3200, vip: 17 } }),
  };
  global.wx = {
    getStorageSync: key => key === "accessToken" ? "token" : "",
    request(options) {
      const url = new URL(options.url);
      requests.push(url);
      const success = data => options.success({ statusCode: 200, data });
      const route = url.pathname.split("/mini-admin/")[1];
      if (route === "session") return success(session);
      if (route === "users") {
        const total = url.searchParams.has("q") ? 0 : url.searchParams.has("role") ? 17 : 3218;
        return success({ users: [], total });
      }
      if (route === "points-batches/preview") {
        const data = env.preview(options);
        if (data) success(data);
        return;
      }
      assert.fail("Unexpected request " + url.pathname);
    },
  };
  t.after(() => { delete global.wx; delete global.Page; delete global.getCurrentPages; });
  return env;
}

test("给分入口展示服务器的发放人数与筛选匹配人数，核对时采用新预览结果", async t => {
  const env = harness(t);
  const users = mount("users");
  await users.onShow();
  assert.equal(users.data.batchCount, "3,217");
  assert.equal(users.data.matchedCount, "");
  await users.chooseRole({ currentTarget: { dataset: { role: "vip" } } });
  assert.equal(users.data.matchedCount, "17");
  assert.equal(users.data.batchCount, "3,217");
  const batch = mount("points-batch", { filtered: "1" });
  global.getCurrentPages = () => [users, batch];
  await batch.onShow();
  assert.equal(batch.data.matchedCount, "17");
  assert.equal(batch.data.count, "3,217");
  env.preview = () => ({ total: 3219, day: "2026-12-26", byRole: { normal: 3202, vip: 17 } });
  await batch.reviewBatch();
  assert.equal(batch.data.count, "3,219");
  assert.equal(batch.data.review.expectedTotal, 3219);
  assert.equal(batch.data.sum, "321,900");
  for (const url of env.requests.filter(url => url.pathname.endsWith("/preview"))) {
    assert.ok(["", "?amount=100"].includes(url.search));
  }
  users.editSearch({ detail: { value: "没有匹配" } });
  await users.searchUsers();
  assert.equal(users.data.matchedCount, "0");
  assert.equal(users.data.batchCount, "3,219");
});

test("统计接口慢、不可用或权限收回时，列表可用且不会沿用过期发放人数", async t => {
  const env = harness(t);
  const users = mount("users");
  let delayed;
  env.preview = req => { delayed = req; };
  await users.onShow();
  assert.ok(users.data.ready);
  assert.equal(users.data.batchCount, "");
  env.preview = () => ({ total: 0 });
  await users.onShow();
  assert.equal(users.data.batchCount, "0");
  delayed.success({ statusCode: 200, data: { total: 1000 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(users.data.batchCount, "0");
  env.preview = () => ({ total: -1 });
  await users.onShow();
  assert.equal(users.data.batchCount, "");
  env.preview = req => req.fail({ errMsg: "network unavailable" });
  await users.onShow();
  assert.ok(users.data.ready && users.data.canBatch);
  assert.equal(users.data.batchCount, "");
  env.preview = req => req.success({ statusCode: 403, data: {} });
  await users.onShow();
  assert.ok(users.data.ready && !users.data.canBatch);
  env.session.permissions = ["users.read"];
  env.requests.length = 0;
  await users.onShow();
  assert.equal(users.data.canBatch, false);
  assert.equal(env.requests.some(url => url.pathname.includes("points-batches")), false);
  env.session.permissions.push("users.points");
  env.preview = req => req.success({ statusCode: 401, data: {} });
  await users.onShow();
  assert.equal(users.data.denied, true);
  assert.equal(users.data.ready, false);
});

test("筛选信息无法核实时不展示匹配人数，确认按钮始终标明发放人数", async t => {
  harness(t);
  const batch = mount("points-batch", { filtered: "1" });
  await batch.onShow();
  assert.equal(batch.data.matchedCount, "");
  assert.equal(batch.data.count, "3,217");
  global.getCurrentPages = () => [{
    route: "packages/admin/users/index", session: { userId: "other" },
    data: { canBatch: true, matchedCount: "7" },
  }, batch];
  await batch.onShow();
  assert.equal(batch.data.matchedCount, "");
  const markup = name => fs.readFileSync(path.join(__dirname, "../packages/admin", name, "index.wxml"), "utf8");
  assert.match(markup("users"), /给全体用户发积分/);
  assert.match(markup("users"), /列表匹配 .*matchedCount.*不影响发放范围/);
  assert.match(markup("points-batch"), /核对发放范围/);
  assert.match(markup("points-batch"), /bindtap="sendBatch".*再次发给.*确认发给.*{{count}} 人/);
});
