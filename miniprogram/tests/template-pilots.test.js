const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { compile, print } = require("../packages/admin/utils/template-compiler");
const studio = require("../packages/admin/utils/template-studio");
const { defaults, validate, diff } = require("../utils/template-contract");

for (const key of ["feedback.history", "meetups.list"]) {
  test(key + " shares its Go baseline, preserves escaped text and rejects unknown data and JS", () => {
    const baseline = require("../../backend/internal/miniadmin/pilots/" + key + ".json");
    assert.deepEqual(defaults[key], baseline);
    const spec = structuredClone(baseline);
    spec.blocks[0].title = '周末 & "周一" <提醒>';
    spec.blocks.splice(1, 0, { type: "notice", text: "请核对时间" });
    const source = print(spec);
    assert.deepEqual(compile(source, key), spec);
    assert.equal(validate(key, spec).contract, 2);
    assert.equal(diff({ spec: baseline }, { spec }).length, 2);
    assert.throws(() => compile(source, "other"), /第 1 行/);
    for (const invalid of [
      source.replace("{{items}}", "{{token}}"),
      source.replace("<notice>", '<notice href="external">'),
      source.replace(/bindselect="[^"]+"/, 'bindselect="wx.request()"'),
      source.replace('density="comfortable"', 'density="tiny"'),
      source.replace("<notice>", "<notice><script>"),
      source.replace("</page>", "<notice>末尾</notice></page>"),
    ]) assert.throws(() => compile(invalid, key), /行，第/);
  });

  test(key + " saves typed JSON and requires a fresh, clean draft before publishing", async () => {
    const calls = [];
    const spec = defaults[key];
    const v1 = { revision: 1, spec, cover: "" };
    const api = async (path, options) => {
      if (!options) return { revisions: [v1], releases: [{ releaseId: 1, revision: 1 }] };
      calls.push({ path, ...options });
    };
    const view = await studio.open(api, key);
    assert.equal(studio.inspect(view).canSave, false);
    view.source = view.source.replace("comfortable", "compact");
    await assert.rejects(studio.submit(api, view, "publish"));
    await studio.submit(api, view, "save");
    const draft = calls[0].data;
    assert.deepEqual(Object.keys(draft).sort(), ["baseRevision", "cover", "note", "spec"]);
    assert.equal(draft.baseRevision, 1);
    const v2 = { ...draft, revision: 2 };
    const next = await studio.open(api, key, 2, { ...view, revisions: [v2, v1] });
    assert.equal(studio.inspect(next).changes.length, 1);
    const comparingDraft = { ...next, compareId: 2 };
    assert.equal(studio.inspect(comparingDraft).changes.length, 0);
    await assert.rejects(studio.submit(api, comparingDraft, "publish"));
    await studio.submit(api, next, "publish");
    assert.deepEqual(calls[1].data, { pageKey: key, revision: 2, baseReleaseId: 1 });
    const previous = await studio.open(api, key, 1, next);
    await assert.rejects(studio.submit(api, previous, "publish"));
    await studio.submit(api, previous, "restore");
    assert.equal(calls[2].data.sourceRevision, 1);
    assert.equal(calls[2].data.baseRevision, 2);
  });
}

function runtime(t, key, placement) {
  const requests = [], redirects = [];
  let token = "account";
  global.wx = {
    getStorageSync: id => id === "accessToken" ? token : null,
    setStorageSync() {},
    switchTab({ url }) { redirects.push(url); },
    request(options) {
      requests.push(options);
      return { abort() { options.aborted = true; } };
    },
    base64ToArrayBuffer: text => Uint8Array.from(Buffer.from(text, "base64")).buffer,
  };
  for (const name of ["template-page", "feature-entries", "template-runtime"]) delete require.cache[require.resolve("../utils/" + name)];
  const { createRuntime } = require("../utils/template-runtime");
  const host = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
  const controller = createRuntime(host, key, placement, {
    reset: () => ({ rows: [] }),
    async load() {
      const data = await controller.items();
      if (data) host.setData({ rows: data.rows });
    },
    expired() { token = ""; },
  });
  t.after(() => { controller.hide(); delete global.wx; });
  const reply = async (part, data, statusCode = 200) => {
    const task = requests.shift();
    assert.ok(task.url.includes(part), task.url);
    if (task.url.includes("/page-entry/") && statusCode === 200) {
      data = { access: "visible", features:[feature], viewerRole:"normal", ...data };
    }
    task.success({ statusCode, data });
    await new Promise(r => setImmediate(r));
    return task;
  };
  const feature = { id: key.split(".")[0], enabled: true, maintenance: false, visiblePlacements: [placement], audience: "all" };
  const policy = patch => reply("/miniprogram/features", { viewerRole: "normal", features: [{ ...feature, ...patch }] });
  const spec = structuredClone(defaults[key]);
  spec.blocks[0].title = "测试版本";
  const envelope = { pageKey: key, revision: 6, releaseId: 4, ...validate(key, spec) };
  return { controller, requests, data: host.data, reply, policy, envelope, redirects };
}

test("actual runtime ignores cached layouts while hidden and aborts an in-flight business request on revocation", async t => {
  const { controller, requests, data, reply, policy, envelope, redirects } = runtime(t, "meetups.list", "recent");
  const first = controller.show();
  await reply("meetups.list?placement=recent", envelope);
  const task = requests[0];
  assert.equal(data.layout[0].title, "测试版本");
  const refresh = controller.refresh();
  requests.reverse();
  await policy({ enabled: false });
  await refresh;
  assert.equal(task.aborted, true);
  assert.deepEqual(redirects, ["/pages/index/index"]);
  assert.equal(data.templateMessage, "");
  await reply("meetups.list/items", { rows: [1] });
  await first;
  assert.deepEqual(data.rows, []);
  assert.deepEqual(data.layout, []);
  const hidden = controller.show();
  await reply("/page-entry/", {error:"mini_feature_restricted"}, 403);
  await hidden;
  assert.equal(requests.length, 0);
  const reopened = controller.show();
  await reply("knownRevision=6", { pageKey: envelope.pageKey, revision: 6, contract: 1, unchanged: true });
  await reply("meetups.list/items", { rows: [2] });
  await reopened;
  assert.equal(data.layout[0].title, "测试版本");
  assert.deepEqual(data.rows, [2]);
});

test("policy changes between check and download clear the screen, then recover on the next live approval", async t => {
  const { controller, requests, data, reply, policy, envelope, redirects } = runtime(t, "feedback.history", "profile");
  const first = controller.show();
  await reply("feedback.history?", { error: "mini_feature_restricted" }, 403);
  await first;
  assert.deepEqual(redirects, ["/pages/index/index"]);
  assert.equal(data.templateMessage, "");
  assert.equal(requests.length, 0);
  assert.equal(data.templateReady, false);
  const second = controller.show();
  await reply("feedback.history?", envelope);
  await reply("feedback.history/items", { error: "mini_feature_maintenance" }, 503);
  await second;
  assert.equal(data.templateReady, false);
  assert.match(data.templateMessage, /维护/);
  assert.equal(redirects.length, 1);
  assert.deepEqual(data.layout, []);
});

test("cover integrity is checked before attaching a template and no private data is cached", async t => {
  const { controller, data, reply, policy, envelope } = runtime(t, "feedback.history", "profile");
  const digest = createHash("sha256").update("abc").digest("hex");
  const image = "data:image/png;base64," + Buffer.from("abc").toString("base64");
  for (const hash of [digest, "bad"]) {
    const visit = controller.show();
    await reply("feedback.history?", { ...envelope, contract: 2, cover: { digest: hash, data: image } });
    assert.equal(data.cover, hash === digest ? image : "");
    if (hash === digest) {
      assert.equal(data.layout[0].title, "测试版本");
      await reply("/items", { rows: ["private"] });
    } else {
      assert.equal(data.templateReady, false);
      assert.deepEqual(data.layout, []);
    }
    await visit;
    controller.hide();
    assert.deepEqual(data.rows, []);
    assert.equal(data.cover, "");
  }
});

test("unsupported meetup placement fails closed without starting any request", async t => {
  const { controller, requests, data, redirects } = runtime(t, "meetups.list", "invalid");
  await controller.show();
  assert.equal(requests.length, 0);
  assert.equal(data.templateReady, false);
  assert.equal(data.templateMessage, "");
  assert.deepEqual(redirects, ["/pages/index/index"]);
});
