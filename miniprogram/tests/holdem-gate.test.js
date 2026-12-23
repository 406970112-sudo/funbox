const test = require("node:test");
const assert = require("node:assert/strict");
const { withTemplate } = require("../utils/template-host");
const { defaults, validate } = require("../utils/template-contract");
const { getFeatureEntriesSnapshot, resolveTemplateEntry } = require("../utils/feature-entries");

test("德州入口按来源授权，扫码、旧邀请和缓存都不能绕过管控，关闭不影响炸金花", async t => {
  const requests = [], redirects = [], starts = [];
  const policy = { id: "holdem", enabled: true, audience: "all", maintenance: false, visiblePlacements: ["home", "recent"] };
  const features = [policy, { ...policy, id: "three-card", visiblePlacements: ["discover", "home", "recent"] }];
  const pageKey = "game.holdem";
  const spec = defaults[pageKey];
  const { actions, contract } = validate(pageKey, spec, false);
  global.wx = {
    getStorageSync() { return ""; }, setStorageSync() {},
    switchTab({ url }) { redirects.push(url); },
    request(req) {
      requests.push(req.url);
      if (req.url.endsWith("/features")) return req.success({ statusCode: 200, data: { features, viewerRole: "" } });
      if (!policy.enabled || !policy.visiblePlacements.includes(new URL(req.url).searchParams.get("placement"))) {
        return req.success({ statusCode: 403, data: { error: "mini_feature_restricted" } });
      }
      req.success({ statusCode: 200, data: { access: "visible", features, viewerRole: "", pageKey, spec, actions, revision: 12, contract } });
    },
  };
  t.after(() => { delete global.wx; });
  const open = async opts => {
    const page = withTemplate(pageKey, { data: {}, onShow() { starts.push(this._tplPlacement); } });
    page.setData = patch => Object.assign(page.data, patch);
    page.onLoad(opts);
    t.after(() => page.onUnload());
    await page.onShow();
    return page;
  };
  const token = "a".repeat(22);
  const hidden = await open({ scene: "th_d_" + token, from: "home" });
  assert.equal(hidden.data.tplReady, false);
  assert.deepEqual(redirects, ["/pages/index/index"]);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /page-entry\/game\.holdem\?placement=discover&contract=3/);
  assert.equal(await resolveTemplateEntry("holdem", "discover", false), "hidden");
  const entry = origin => getFeatureEntriesSnapshot(origin).entries;
  assert.equal(entry("discover").holdem, "hidden");
  assert.equal(entry("discover").threeCard, "visible");
  assert.equal(entry("home").holdem, "visible");
  assert.equal(entry("recent").holdem, "visible");
  const table = await open({ invite: "th_r_" + token, from: "discover" });
  assert.match(requests.at(-1), /page-entry\/game\.holdem\?placement=recent&contract=3/);
  assert.equal(table.data.tpl.revision, 12);
  policy.maintenance = true;
  await table._tplRuntime.refresh();
  assert.equal(table.data.tplReady, false);
  assert.match(table.data.tplMessage, /维护/);
  policy.enabled = false;
  policy.maintenance = false;
  await table.retryTemplate();
  assert.equal(table.data.tplReady, false);
  assert.deepEqual(starts, ["recent"]);
  assert.equal(await resolveTemplateEntry("holdem", "home", false), "hidden");
  assert.equal(entry("home").holdem, "hidden");
  assert.equal(entry("home").threeCard, "visible");
  assert.equal(requests.filter(url => url.includes("/templates/")).length, 0);
  assert.equal(requests.filter(url => url.includes("/page-entry/")).length, 3);
});
