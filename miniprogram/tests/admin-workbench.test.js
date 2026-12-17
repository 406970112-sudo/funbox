require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const accountId = "a4c012f2-a751-4f6c-9c35-0025fab53b16";

function harness(routes) {
  let token = "mini-admin-token";
  let modal;
  const requests = [];
  const downloads = [];
  const previews = [];
  const navigation = [];
  global.wx = {
    getStorageSync: () => token,
    request(options) {
      const url = new URL(options.url);
      const path = url.pathname.replace(/^\/api\/v1/, "");
      const route = `${options.method} ${path}`;
      requests.push({ ...options, route });
      const handler = routes[route];
      if (!handler) throw new Error(`Unexpected request ${route}`);
      options.success({ statusCode: 200, data: typeof handler === "function" ? handler(options) : handler });
    },
    downloadFile(options) {
      downloads.push(options);
      options.success({ statusCode: 200, tempFilePath: "wxfile://feedback.png" });
    },
    previewImage(options) { previews.push(options); },
    showModal(options) { modal = options; },
    showToast() {},
    navigateTo(options) { navigation.push(options.url); },
    setClipboardData() {},
  };
  return { requests, downloads, previews, navigation, setToken(value) { token = value; }, confirm(accepted = true) { modal.success({ confirm: accepted }); } };
}

function createPage(name, options = {}) {
  let definition;
  global.Page = (input) => { definition = input; };
  const file = require.resolve(`../packages/admin/${name}/index.js`);
  delete require.cache[file];
  require(file);
  const mount = () => {
    const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
    Object.defineProperties(page, { route: { value: "packages/admin/" + name + "/index" }, remount: { value: mount } });
    page.onLoad(options);
    return page;
  };
  return mount();
}

function event(dataset = {}, detail = {}) {
  return { currentTarget: { dataset }, detail };
}

test("workbench shows only modules granted to the mini-program session", async () => {
  const env = harness({ "GET /mini-admin/session": { owner: false, permissions: ["feedback.manage"] } });
  const page = createPage("workbench");
  await page.onShow();
  assert.deepEqual(page.data.modules.map((module) => module.id), ["feedback"]);
  page.openModule(event({ id: "features" }));
  page.openModule(event({ id: "meetups" }));
  page.openModule(event({ id: "feedback" }));
  assert.deepEqual(env.navigation, ["/packages/admin/feedback/index"]);
  assert.equal(env.requests[0].header.Authorization, "Bearer mini-admin-token");
});

test("meetup shortcut and 组队 search open the same editor and publish all three placements", async () => {
  const placements = ["home", "discover", "recent"];
  const feature = { id: "meetups", name: "好友组局", placements, visiblePlacements: placements,
    enabled: true, audience: "all", maintenance: false, revision: 2 };
  const env = harness({
    "GET /mini-admin/session": { permissions: ["features.manage"] },
    "GET /mini-admin/summary": { summary: { featuresTotal: 12 } },
    "GET /mini-admin/features": { features: [feature, { ...feature, id: "notebook", name: "笔记本" }] },
    "PUT /mini-admin/features/meetups": ({ data }) => ({ feature: { ...feature, ...data, revision: 3 } }),
  });
  const workbench = createPage("workbench");
  await workbench.onShow();
  workbench.openModule(event({ id: "meetups" }));
  const list = createPage("features");
  await list.onShow();
  for (const value of ["组队", "好友组队", "好友组局", "meetups"]) {
    list.editSearch(event({}, { value }));
    assert.deepEqual(list.data.items.map(item => item.id), ["meetups"]);
  }
  list.openFeature(event({ id: "meetups" }));
  assert.deepEqual(env.navigation, Array(2).fill("/packages/admin/feature/index?id=meetups"));
  const editor = createPage("feature", { id: "meetups" });
  await editor.onShow();
  assert.deepEqual(editor.data.placements.map(item => item.name), ["首页", "发现", "最近使用"]);
  editor.togglePlacement(event({ id: "home" }));
  editor.changeMaintenance(event({}, { value: true }));
  const pending = editor.publish();
  env.confirm();
  await pending;
  assert.deepEqual(env.requests.at(-1).data, { enabled: true, visiblePlacements: ["discover", "recent"],
    audience: "all", maintenance: true, revision: 2 });
  assert.equal(editor.data.feature.revision, 3);
});

test("feature publish retains locations when switched off and includes the editor revision", async () => {
  const feature = { id: "notebook", name: "笔记本", placements: ["home", "discover", "profile"], visiblePlacements: ["home", "profile"], enabled: true, audience: "signed_in", maintenance: false, revision: 4 };
  const env = harness({
    "GET /mini-admin/session": { owner: false, permissions: ["features.manage"] },
    "GET /mini-admin/features": { features: [feature] },
    "PUT /mini-admin/features/notebook": (options) => ({ feature: { ...feature, ...options.data, revision: 5 } }),
  });
  const page = createPage("feature", { id: "notebook" });
  assert.equal(page.route, "packages/admin/feature/index");
  await page.onShow();
  page.changeEnabled(event({}, { value: false }));
  const pending = page.publish();
  env.confirm();
  await pending;
  assert.deepEqual(env.requests.at(-1).data, { enabled: false, visiblePlacements: ["home", "profile"], audience: "signed_in", maintenance: false, revision: 4 });
  assert.equal(page.data.feature.revision, 5);
});

test("the login-only switch publishes the supported audience without changing visibility settings", async () => {
  let feature = { id: "holidays", name: "节假日倒计时", placements: ["home", "discover", "recent"], visiblePlacements: ["discover"], enabled: true, audience: "all", maintenance: false, revision: 3 };
  const env = harness({
    "GET /mini-admin/session": { owner: false, permissions: ["features.manage"] },
    "GET /mini-admin/features": { features: [feature] },
    "PUT /mini-admin/features/holidays": ({ data }) => {
      feature = { ...feature, ...data, revision: feature.revision + 1 };
      return { feature };
    },
  });
  const page = createPage("feature", { id: "holidays" });
  await page.onShow();
  page.changeRequireLogin(event({}, { value: true }));
  let pending = page.publish();
  env.confirm();
  await pending;
  assert.deepEqual(env.requests.at(-1).data, { enabled: true, visiblePlacements: ["discover"], audience: "signed_in", maintenance: false, revision: 3 });

  page.changeAudience(event({}, { value: "1" }));
  assert.equal(page.data.draft.audience, "vip");
  page.changeRequireLogin(event({}, { value: false }));
  pending = page.publish();
  env.confirm();
  await pending;
  assert.equal(env.requests.at(-1).data.audience, "all");
});

test("feedback screenshots use the authorized API and reply completes the feedback", async () => {
  const attachment = `/api/v1/mini-admin/feedback/${accountId}/images/public-image`;
  const item = { id: accountId, description: "点击保存后页面仍然显示正在保存", status: "pending", images: [{ id: "1", path: attachment }, { id: "2", path: "https://other.invalid/info" }] };
  const env = harness({
    "GET /mini-admin/session": { owner: false, permissions: ["feedback.manage"] },
    [`GET /mini-admin/feedback/${accountId}`]: { item },
    [`POST /mini-admin/feedback/${accountId}/resolve`]: (options) => ({ item: { ...item, status: options.data.status, adminReply: options.data.reply } }),
  });
  const page = createPage("feedback-detail", { id: accountId });
  await page.onShow();
  await page.openImage(event({ index: 1 }));
  assert.equal(env.downloads.length, 0);
  await page.openImage(event({ index: 0 }));
  assert.equal(env.downloads[0].header.Authorization, "Bearer mini-admin-token");
  assert.deepEqual(env.previews[0].urls, ["wxfile://feedback.png"]);
  await page.markProcessing();
  assert.equal(page.data.item.status, "processing");
  page.editReply(event({}, { value: "太短" }));
  await page.submitReply();
  const reply = "保存时的卡顿问题已修复，可以重新打开页面使用。";
  page.editReply(event({}, { value: reply }));
  await page.submitReply();
  assert.deepEqual(env.requests.at(-1).data, { status: "resolved", reply });
  assert.equal(page.data.item.status, "resolved");
  assert.equal(env.requests.filter((request) => request.method === "POST").length, 2);
});

test("authorization confirmation cannot be submitted after switching accounts", async () => {
  const env = harness({
    "GET /mini-admin/session": { owner: true, permissions: [] },
    "GET /mini-admin/grants": { grants: [] },
    "GET /mini-admin/grant-changes": { changes: [], total: 0 },
    [`GET /mini-admin/users/${accountId}`]: { user: { id: accountId, displayName: "牌友", accountType: "wechat" } },
    [`GET /mini-admin/grants/${accountId}`]: { grant: { permissions: [] } },
  });
  const page = createPage("grants");
  await page.onShow();
  page.editUserId(event({}, { value: accountId }));
  await page.findUser();
  page.changePermissions(event({}, { value: ["feedback.manage"] }));
  const pending = page.saveGrant();
  env.setToken("different-account");
  env.confirm();
  await pending;
  assert.ok(env.requests.every((request) => request.method === "GET"));
});

test("grant lookup preserves the current permissions even outside the first page", async () => {
  const user = { id: accountId, displayName: "牌友", accountType: "wechat" };
  harness({
    "GET /mini-admin/session": { owner: true, permissions: [] },
    "GET /mini-admin/grants": (options) => ({
      grants: new URL(options.url).searchParams.get("offset") === "1"
        ? [{ user, permissions: ["features.manage"] }]
        : [{ user: { id: "other", displayName: "另一个用户" }, permissions: ["users.read"] }],
      total: 2,
    }),
    "GET /mini-admin/grant-changes": { changes: [], total: 0 },
    [`GET /mini-admin/users/${accountId}`]: { user },
    [`GET /mini-admin/grants/${accountId}`]: { grant: { permissions: ["features.manage"] } },
  });
  const page = createPage("grants");
  await page.onShow();
  page.editUserId(event({}, { value: accountId }));
  await page.findUser();
  assert.deepEqual(page.data.selected, ["features.manage"]);
  await page.loadMoreGrants();
  assert.deepEqual(page.data.grants.map((grant) => grant.id), ["other", accountId]);
});

test("workbench surfaces summary KPIs and badges and preserves view on silent refresh", async () => {
  const env = harness({
    "GET /mini-admin/session": { owner: true, permissions: [], userId: accountId, displayName: "负责人" },
    "GET /mini-admin/summary": {
      summary: { pendingFeedback: 3, processingFeedback: 1, featuresTotal: 10, featuresDisabled: 1, featuresMaintenance: 1, usersTotal: 42, grantsTotal: 2 },
    },
  });
  const page = createPage("workbench");
  await page.onShow();
  assert.equal(page.data.userId, accountId);
  assert.equal(page.data.quickStats.length, 3);
  const feedbackMod = page.data.modules.find((m) => m.id === "feedback");
  assert.equal(feedbackMod.badge, "3 条待处理");
  // Second onShow performs silent refresh without clearing ready state.
  let clearedReady = false;
  const origSetData = page.setData.bind(page);
  page.setData = (patch) => {
    if (patch.ready === false) clearedReady = true;
    origSetData(patch);
  };
  await page.onShow();
  assert.equal(clearedReady, false);
  assert.equal(env.requests.filter((r) => r.route === "GET /mini-admin/summary").length, 2);
});

test("reopening workbench restores the same account's view while rechecking permissions", async () => {
  let hasAccess = true;
  const env = harness({
    "GET /mini-admin/session": () => ({ owner: hasAccess, permissions: [], userId: accountId }),
    "GET /mini-admin/summary": { summary: { pendingFeedback: 3 } },
  });
  const first = createPage("workbench");
  await first.onShow();
  first.onUnload();

  const reopened = first.remount();
  const refresh = reopened.onShow();
  assert.equal(reopened.data.ready, true);
  assert.equal(reopened.data.loading, false);
  assert.equal(reopened.data.quickStats[0].value, 3);
  await refresh;
  assert.equal(env.requests.filter(({ route }) => route === "GET /mini-admin/session").length, 2);

  hasAccess = false;
  await reopened.onShow();
  assert.equal(reopened.data.denied, true);
  const denied = reopened.remount();
  assert.equal(denied.data.ready, false);
  assert.deepEqual(denied.data.quickStats, []);
  await denied.onShow();

  hasAccess = true;
  await reopened.onShow();
  env.setToken("different-account");
  const different = reopened.remount();
  assert.equal(different.data.ready, false);
  assert.deepEqual(different.data.quickStats, []);
});

test("a transient summary failure keeps KPIs but removes modules with revoked grants", async () => {
  let permissions = ["feedback.manage", "features.manage"];
  let summaryAvailable = true;
  harness({
    "GET /mini-admin/session": () => ({ owner: false, permissions }),
    "GET /mini-admin/summary": () => {
      if (!summaryAvailable) throw new Error("network down");
      return { summary: { pendingFeedback: 3, featuresTotal: 10 } };
    },
  });
  const page = createPage("workbench");
  await page.onShow();
  permissions = ["feedback.manage"];
  summaryAvailable = false;
  await page.onShow();
  assert.deepEqual(page.data.modules.map(({ id, badge }) => [id, badge]), [["feedback", "3 条待处理"]]);
  assert.deepEqual(page.data.quickStats.map(({ id, value }) => [id, value]), [["feedback", 3]]);
});

test("feedback list defaults to pending and switches filters without re-fetching session", async () => {
  const env = harness({
    "GET /mini-admin/session": { owner: false, permissions: ["feedback.manage"] },
    "GET /mini-admin/feedback": { items: [{ id: "f1", title: "卡顿", description: "点击后无响应", status: "pending", images: [{ id: "i1" }] }], total: 1 },
  });
  const page = createPage("feedback");
  await page.onShow();
  assert.equal(page.data.status, "pending");
  assert.equal(page.data.items[0].imageCount, 1);
  await page.chooseStatus(event({ status: "resolved" }));
  assert.equal(page.data.status, "resolved");
  assert.equal(env.requests.filter((r) => r.route === "GET /mini-admin/session").length, 1);
});

test("feature editor supports pill toggles, resetDraft, and multi-image feedback preview", async () => {
  const feature = { id: "holidays", name: "节假日倒计时", placements: ["home", "discover", "recent"], visiblePlacements: ["discover"], enabled: true, audience: "all", maintenance: false, revision: 2 };
  harness({
    "GET /mini-admin/session": { owner: false, permissions: ["features.manage"] },
    "GET /mini-admin/features": { features: [feature] },
  });
  const page = createPage("feature", { id: "holidays" });
  await page.onShow();
  page.togglePlacement(event({ id: "home" }));
  assert.deepEqual(page.data.draft.visiblePlacements, ["home", "discover"]);
  assert.equal(page.data.changed, true);
  page.resetDraft();
  assert.deepEqual(page.data.draft.visiblePlacements, ["discover"]);
  assert.equal(page.data.changed, false);

  const img1 = `/api/v1/mini-admin/feedback/${accountId}/images/a`;
  const img2 = `/api/v1/mini-admin/feedback/${accountId}/images/b`;
  const env2 = harness({
    "GET /mini-admin/session": { owner: false, permissions: ["feedback.manage"] },
    [`GET /mini-admin/feedback/${accountId}`]: { item: { id: accountId, description: "双图反馈", status: "pending", images: [{ id: "1", path: img1 }, { id: "2", path: img2 }] } },
  });
  const detail = createPage("feedback-detail", { id: accountId });
  await detail.onShow();
  await detail.openImage(event({ index: 0 }));
  assert.equal(env2.downloads.length, 2);
  assert.equal(env2.previews[0].urls.length, 2);
  detail.useQuickReply(event({ text: detail.data.quickReplies[0].text }));
  assert.ok(detail.data.replyTrimLength >= 10);
});

test("payment managers can save credentials without caching them and activate only verified goods", async () => {
  const pair = { token: "GeneratedToken", encodingAESKey: "A".repeat(43) };
  const status = {
    configured: false, verifiedAt: 0, revision: 0, offerId: "1450774799",
    products: [{ name: "春节", theme: "new-year", id: "fb_new_year", active: false }],
  };
  const env = harness({
    "GET /mini-admin/session": { permissions: ["payments.manage"] },
    "GET /mini-admin/summary": {},
    "GET /mini-admin/xpay": () => ({ ...status }),
    "POST /mini-admin/xpay/generate": pair,
    "PUT /mini-admin/xpay": ({ data }) => {
      if (!status.configured) {
        assert.deepEqual(data.enabled, []);
        assert.equal(data.token, pair.token);
        assert.equal(data.appKey, "privateKey");
      } else {
        assert.equal(data.confirmPublished, true);
        assert.deepEqual(data.enabled, ["new-year"]);
        assert.equal(data.token, undefined);
      }
      status.revision++;
      status.configured = true;
      status.products[0].active = data.enabled.length > 0;
      return { ...status };
    },
  });
  const work = createPage("workbench");
  await work.onShow();
  assert.deepEqual(work.data.modules.map(m => m.id), ["xpay"]);
  work.openModule(event({ id: "xpay" }));
  assert.deepEqual(env.navigation, ["/packages/admin/xpay/index"]);
  const page = createPage("xpay");
  await page.onShow();
  page.input(event({ field: "appKey" }, { value: "privateKey" }));
  await page.generate();
  assert.doesNotMatch(JSON.stringify(page.data), /privateKey|GeneratedToken/);
  const save = page.save();
  env.confirm();
  await save;
  assert.deepEqual(page.draft, {});
  page.toggle(event({ id: "all" }));
  assert.equal(page.data.count, 0);
  status.verifiedAt = 1797482221;
  await page.reload();
  page.toggle(event({ id: "all" }));
  const enable = page.save();
  env.confirm();
  await enable;
  assert.equal(page.data.activeCount, 1);
  page.edit();
  page.input(event({ field: "token" }, { value: "neverCache" }));
  page.onHide();
  assert.deepEqual(page.draft, {});
  assert.equal(page.data.ready, false);
});

test("points grants include and lock user lookup independently of membership", async () => {
  harness({
    "GET /mini-admin/session": { owner: true },
    "GET /mini-admin/grants": { grants: [], total: 0 },
    "GET /mini-admin/grant-changes": { changes: [], total: 0 },
  });
  const page = createPage("grants");
  await page.onShow();
  page.applyTarget({ id: accountId }, { permissions: [] });
  const toggle = id => page.togglePermission(event({ id }));
  const locked = () => page.data.permissions.find(p => p.id === "users.read").lockedByDep;
  toggle("users.points");
  toggle("users.read");
  assert.deepEqual(page.data.selected, ["users.read", "users.points"]);
  assert.equal(locked(), true);
  toggle("users.role");
  toggle("users.points");
  assert.equal(locked(), true);
  toggle("users.role");
  assert.equal(locked(), false);
});

function userDetail(session, post) {
  const path = "/mini-admin/users/" + accountId;
  const env = harness({
    "GET /mini-admin/session": session,
    ["GET " + path]: { user: { id: accountId, displayName: "牌友", role: "normal" } },
    ["GET " + path + "/role-changes"]: { changes: [], total: 0 },
    ["GET " + path + "/points"]: { balance: 12 },
    ["POST " + path + "/points"]: post,
  });
  return { ...env, page: createPage("user", { id: accountId }) };
}

test("top-ups require a separate permission and another account", async () => {
  for (const session of [{ userId: accountId, owner: true }, { userId: "other", permissions: ["users.read", "users.role"] }]) {
    const { page, requests } = userDetail(session);
    await page.onShow();
    assert.equal(page.data.ready, true);
    assert.equal(page.data.canTopUp, false);
    assert.ok(!requests.some(r => r.route.endsWith("/points")));
  }
});

test("top-up validates the amount, confirms once and retries the same credit after a lost response", async () => {
  let attempts = 0;
  const { page, requests, confirm } = userDetail({ userId: "other", permissions: ["users.read", "users.points"] }, ({ data }) => {
    if (++attempts === 1) throw new Error("connection lost");
    return { balance: 12 + data.amount, latest: { amount: data.amount, createdAt: "2026-12-17T01:00:00Z" } };
  });
  await page.onShow();
  assert.equal(page.data.canEdit, false);
  assert.equal(page.data.canTopUp, true);
  assert.equal(page.data.points.balance, 12);
  const edit = value => page.editAmount(event({}, { value }));
  for (const invalid of ["0", "-1", "0.5", "1e2", "1000001"]) {
    edit(invalid);
    await page.topUp();
    assert.ok(page.data.amountError);
  }
  edit("38");
  page.editTopUpReason(event({}, { value: "  活动奖励  " }));
  const submit = async () => {
    const pending = page.topUp();
    page.topUp();
    confirm();
    await pending;
  };
  await submit();
  assert.equal(page.data.amount, "38");
  await submit();
  const posts = requests.filter(r => r.method === "POST");
  assert.equal(posts.length, 2);
  assert.ok(posts[0].data.requestId);
  assert.deepEqual(posts[0].data, posts[1].data);
  assert.equal(posts[0].data.reason, "活动奖励");
  assert.equal(page.data.points.balance, 50);
  assert.equal(page.data.amount, "");
  assert.equal(page.data.topUpReason, "");
  edit("38");
  await submit();
  assert.notEqual(requests.at(-1).data.requestId, posts[0].data.requestId);
});

test("cancelling or switching accounts during the top-up confirmation never credits points", async () => {
  const { page, requests, confirm, setToken } = userDetail({ owner: true, userId: "owner" });
  await page.onShow();
  page.editAmount(event({}, { value: "10" }));
  let pending = page.topUp();
  await page.onPullDownRefresh();
  confirm(false);
  await pending;
  assert.equal(page.data.busy, false);
  pending = page.topUp();
  setToken("other");
  confirm();
  await pending;
  assert.equal(page.data.denied, true);
  assert.ok(requests.every(request => request.method === "GET"));
});
