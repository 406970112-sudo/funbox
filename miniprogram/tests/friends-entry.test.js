const test = require("node:test");
const assert = require("node:assert/strict");
const { defaults, validate } = require("../utils/template-contract");
const { acceptPageFeatures } = require("../utils/feature-entries");
const flush = () => new Promise(resolve => setImmediate(resolve));
const pages = {};
for (const name of ["index", "person", "group"]) {
  global.Page = def => { pages[name] = def; };
  require("../packages/friends/" + name + "/index");
}
delete global.Page;

function launch(t, name, opts, token = "user") {
  const redirects = [], requests = [], stack = [];
  const page = { ...pages[name], route: "packages/friends/" + name + "/index",
    data: structuredClone(pages[name].data), setData(patch, cb) { Object.assign(this.data, patch); cb?.(); } };
  global.getCurrentPages = () => stack;
  global.wx = {
    getStorageSync(key) { return key === "accessToken" ? token : null; }, setStorageSync() {},
    request(opts) { requests.push(opts); return { abort() {} }; },
    switchTab(o) { redirects.push(o.url); }, redirectTo(o) { redirects.push(o.url); },
  };
  stack.push(page);
  t.after(() => { page.onUnload(); delete global.wx; delete global.getCurrentPages; });
  page.onLoad(opts);
  page.onShow();
  const answer = async (suffix, data, statusCode = 200) => {
    const req = requests.shift();
    assert.ok(req?.url.endsWith(suffix), req?.url || "missing " + suffix);
    req.success({ statusCode, data });
    await flush();
  };
  const entry = "/page-entry/friends." + name + "?placement=profile&contract=3";
  assert.equal(requests.length, 1);
  assert.equal(page.data.tplReady, false);
  return { page, entry, answer, redirects, requests };
}

test("guest invitation links return to the same friend code or group after login", async t => {
  for (const [name, key, value] of [["person","code","654321"],["group","token","abc-123-def"]]) {
    await t.test(name, async t => {
      const { entry, answer, redirects, requests } = launch(t, name, { [key]: value, from: "profile" }, "");
      await answer(entry, { error: "login_required" }, 401);
      assert.equal(requests.length, 0);
      const url = new URL(redirects[0], "https://example.org");
      assert.equal(url.pathname, "/pages/auth/index");
      const back = new URL(url.searchParams.get("returnTo"), url.origin);
      assert.equal(back.pathname, "/packages/friends/" + name + "/index");
      assert.equal(back.searchParams.get(key), value);
      assert.equal(back.searchParams.get("from"), "profile");
    });
  }
});

test("real template host blocks a closed invite without sign-in and clears conversations on live maintenance", async t => {
  await t.test("closed", async t => {
    const { entry, answer, page, redirects, requests } = launch(t, "person", { code: "123456" }, "");
    await answer(entry, { error: "mini_feature_restricted" }, 403);
    assert.deepEqual(redirects, ["/pages/index/index"]);
    assert.equal(requests.length, 0);
    assert.equal(page.data.info, null);
  });
  await t.test("maintenance", async t => {
    const { entry, answer, page, requests } = launch(t, "index", {});
    const feature = { id: "friends", enabled: true, audience: "signed_in", visiblePlacements: ["profile"], maintenance: false };
    const key = "friends.index";
    await answer(entry, { access: "visible", pageKey: key, revision: 1, viewerRole: "normal",
      features: [feature], ...validate(key, defaults[key]) });
    assert.equal(page.data.tplReady, true);
    const peer = { id: "b", name: "阿布" };
    await answer("/friends/contacts", { me: { id: "a", name: "小安" }, friends: [peer], incoming: [], outgoing: [], blocked: [], settings: {} });
    await answer("/friends/threads", { threads: [{ peerId: "b", last: { kind: "text", text: "下午见" } }] });
    assert.equal(page.data.rows[0].summary, "下午见");
    acceptPageFeatures("user", { viewerRole: "normal", features: [{ ...feature, maintenance: true }] });
    await flush();
    assert.equal(page.data.tplReady, false);
    assert.match(page.data.tplMessage, /维护/);
    assert.deepEqual(page.data.rows, []);
    assert.equal(requests.length, 0);
  });
});
