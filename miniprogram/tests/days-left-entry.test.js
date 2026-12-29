const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { catalog, defaults, validate } = require("../utils/template-contract");
const { placementFor } = require("../utils/page-entry");
const { discoverPath, searchTools } = require("../utils/discover-entries");
const { getThemePreview, THEME_LABELS } = require("../utils/theme");
const { entryView } = require("../packages/admin/features/catalog");
const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");

test("还有几天只在发现和最近使用注册，四页继承权限，订阅消息直达默认校验发现入口", () => {
  for (const name of ["index", "editor", "detail", "calendar"]) {
    const entry = catalog["days." + name];
    assert.equal(entry.route, "packages/days-left/" + name);
    assert.equal(entry.login, true);
    assert.equal(entry.feature, "days-left");
    assert.deepEqual(entry.positions, ["discover", "recent"]);
    assert.equal(placementFor(entry, { id: "d-123" }), "discover");
    assert.equal(placementFor(entry, {}, { _tplPlacement: "recent" }), "recent");
    assert.equal(placementFor(entry, { from: "profile" }), "");
  }
  const admin = entryView({ id: "days-left", name: "还有几天", enabled: true, audience: "all",
    placements: ["discover", "recent"], visiblePlacements: ["discover", "recent"] });
  assert.equal(admin.group, "tools");
  assert.equal(admin.icon, "");
  assert.match(read("packages/admin/features/entry-icon.wxml"), /<fb-icon[^>]+item.id === 'days-left'[^>]+name="calendar"/);
  for (const query of ["农历", "公历", "生日", "到期", "正数日"]) {
    assert.equal(searchTools(query, { daysLeft: "visible" })[0].id, "daysLeft");
    assert.deepEqual(searchTools(query, { daysLeft: "hidden" }), []);
  }
  for (const origin of ["discover", "recent"]) {
    const url = "/packages/days-left/index" + (origin === "recent" ? "?from=recent" : "");
    assert.equal(discoverPath("daysLeft", true, origin), url);
    assert.equal(decodeURIComponent(discoverPath("daysLeft", false, origin).split("returnTo=")[1]), url);
  }
});

test("四个页面在发现被关闭时拒绝直达，最近使用通过实时模板校验后才请求日子", async t => {
  const requests = [], redirects = [];
  let page, token = "member";
  global.Page = definition => {
    page = { ...definition, setData(patch) { Object.assign(this.data, patch); } };
  };
  global.getCurrentPages = () => [page];
  global.wx = {
    getStorageSync: key => key === "accessToken" ? token : null,
    setStorageSync() {}, setNavigationBarTitle() {},
    switchTab({ url }) { redirects.push(url); },
    redirectTo({ url }) { redirects.push(url); },
    request(opts) { requests.push(opts); return { abort() { opts.fail({ errMsg: "abort" }); } }; },
  };
  t.after(() => { delete global.Page; delete global.getCurrentPages; delete global.wx; });
  const open = (key, params) => {
    const file = require.resolve("../" + catalog[key].route + ".js");
    delete require.cache[file];
    require(file);
    requests.length = 0;
    page.onLoad(params);
    const shown = page.onShow();
    assert.equal(requests.length, 1);
    assert.equal(page.data.tplReady, false);
    assert.ok(requests[0].url.includes("/page-entry/" + key + "?placement=" + (params.from || "discover")));
    return shown;
  };
  for (const key of ["days.index", "days.detail", "days.editor", "days.calendar"]) {
    const denied = open(key, { id: "day-42" });
    requests[0].success({ statusCode: 403, data: { error: "mini_feature_restricted" } });
    await denied;
    assert.equal(requests.length, 1);
    assert.equal(page.data.tplReady, false);
    assert.equal(redirects.at(-1), "/pages/index/index");
    page.onUnload();

    const allowed = open(key, { from: "recent" });
    requests[0].success({ statusCode: 200, data: {
      pageKey: key, access: "visible", viewerRole: "normal", revision: 1, ...validate(key, defaults[key]),
      features: [{ id: "days-left", enabled: true, maintenance: false, audience: "all", visiblePlacements: ["recent"] }],
    } });
    await allowed;
    assert.equal(page.data.tplReady, true);
    assert.ok(requests[1].url.endsWith("/miniprogram/days-left?placement=recent"));
    page.onUnload();
  }
  token = "";
  const pushed = open("days.index", { id: "day-42" });
  requests[0].success({ statusCode: 401, data: { error: "login_required" } });
  await pushed;
  assert.equal(decodeURIComponent(redirects.at(-1).split("returnTo=")[1]), "/packages/days-left/index?id=day-42&from=discover");
  page.onUnload();
});

function fixture() {
  let token = "first", now = Date.parse("2027-01-01T15:59:59Z");
  const listeners = new Set(), timers = new Map(), requests = [];
  const auth = { getAccessToken: () => token, onSessionChange(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
  const page = { data: {}, setData(patch) { Object.assign(this.data, patch); } };
  const http = { request(opts) {
    const call = { ...opts };
    requests.push(call);
    opts.onTask({ abort() { call.aborted = true; } });
    return new Promise((resolve, reject) => Object.assign(call, { resolve, reject }));
  } };
  const context = {
    module: {}, require: name => ({ "./auth": auth, "./request": http })[name],
    Date: class extends Date { static now() { return now; } },
    setTimeout(fn, delay) { timers.set(fn, delay); return fn; }, clearTimeout(fn) { timers.delete(fn); },
  };
  vm.runInNewContext(read("utils/days-left-preview.js"), context);
  const api = context.module.exports;
  return {
    page, requests, timers,
    sync: () => api.syncDaysPreview(page, token),
    stop: () => api.syncDaysPreview(page, null),
    save: (records, owner = token) => api.updateDaysPreview(owner, records),
    login(next) { token = next; for (const fn of listeners) fn(token); },
    midnight() {
      const [[fn, delay]] = timers;
      assert.equal(delay, 1000);
      now += delay;
      timers.delete(fn);
      fn();
    },
  };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test("发现摘要不在游客、预览和隐藏页加载，换号立即清除，旧请求不会覆盖保存结果", async () => {
  const f = fixture();
  f.page.data.themePreview = true;
  f.sync();
  f.page.data.themePreview = false;
  f.page._visible = false;
  f.sync();
  f.page._visible = true;
  f.login("");
  f.sync();
  assert.equal(f.requests.length, 0);
  f.login("first");
  f.sync();
  f.sync();
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].path, "/miniprogram/days-left?preview=1");
  assert.equal(f.requests[0].bearerToken, "first");
  f.stop();
  assert.equal(f.requests[0].aborted, true);
  assert.equal(f.timers.size, 0);
  f.sync();
  f.requests[0].resolve({ records: [{ title: "旧请求", date: "2027-01-03" }] });
  await tick();
  assert.equal(f.page.data.daysCard.title, undefined);
  f.save([{ title: "已保存", date: "2027-01-03", note: "不应泄露" }]);
  f.requests[1].resolve({ records: [] });
  await tick();
  f.stop();
  f.sync();
  assert.equal(f.requests.length, 2);
  assert.deepEqual({ ...f.page.data.daysCard }, { title: "已保存", tail: "2天后", month: 1, day: "03" });
  f.login("second");
  assert.equal(f.page.data.daysCard, null);
  f.save([{ title: "上一个账号", date: "2027-01-04" }], "first");
  f.sync();
  assert.equal(f.requests[2].bearerToken, "second");
  f.requests[2].reject(new Error("offline"));
  await tick();
  assert.equal(f.page.data.daysCard.title, undefined);
  f.stop();
});

test("摘要按置顶、未到期、其余未完成排序，北京时间跨日后重新取当年日期", async () => {
  const f = fixture();
  const old = { title: "旧日子", type: "up", date: "2026-12-31" };
  const next = { title: "生日", type: "birthday", date: "2027-01-02" };
  f.save([old]);
  f.sync();
  assert.equal(f.page.data.daysCard.tail, "已过1天");
  f.stop();
  f.save([old, next, { ...old, pinned: true, done: true }]);
  f.sync();
  assert.equal(f.page.data.daysCard.tail, "明天");
  f.stop();
  f.save([next, { title: "置顶", date: "2026-12-30", pinned: true }]);
  f.sync();
  assert.equal(f.page.data.daysCard.tail, "逾期2天");
  f.midnight();
  assert.equal(f.requests.length, 1);
  assert.equal(f.page.data.daysCard.title, undefined);
  f.requests[0].resolve({ records: [next] });
  await tick();
  assert.equal(f.page.data.daysCard.title, "生日");
  assert.equal(f.page.data.daysCard.tail, "今天");
  f.stop();
});

const wcc = path.join(process.env.WCC_DIR ||
  "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
  process.platform === "win32" ? "wcc.exe" : "wcc");

test("入口管理在常用和列表中为还有几天单独渲染日历，节假日仍用原插画", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, () => {
  const file = "./packages/admin/features/index.wxml";
  const files = ["templates", "packages/admin", "packages/admin/features"].flatMap(dir =>
    fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith(".wxml")).map(f => "./" + dir + "/" + f));
  const ctx = { console, window: {} };
  vm.runInNewContext(execFileSync(wcc, files, { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }), ctx);
  const items = ["days-left", "holidays"].map(id => entryView({ id, name: id, enabled: true, audience: "all",
    placements: ["discover"], visiblePlacements: ["discover"] }));
  const flat = node => node?.tag ? [node, ...node.children.flatMap(flat)] : [];
  const nodes = flat(ctx.$gwx(file)({ ready: true, tplReady: true, tpl: { layout: [{ type: "filters" }, { type: "results" }] },
    tags: [], items, pins: items }));
  for (const item of items) {
    const links = nodes.filter(n => n.attr?.["data-id"] === item.id && n.attr.bindtap === "openSettings");
    assert.equal(links.length, 2, item.id);
    for (const link of links) {
      const icon = flat(link).find(n => n.tag === "wx-fb-icon" || n.tag === "wx-fb-asset");
      if (item.id === "days-left") assert.equal(icon.attr.name, "calendar");
      else assert.equal(icon.attr.src, "illustrations/holiday-entry.png");
    }
  }
});

test("各主题切换保留日期双卡、搜索、最近图标与动态日期，关闭入口不留日子名称", {
  skip: !fs.existsSync(wcc) && "需要微信开发者工具的 wcc",
}, () => {
  const file = "./pages/discover/panel.wxml";
  const files = [file, ...fs.readdirSync(path.join(root, "templates")).filter(f => f.endsWith(".wxml")).map(f => "./templates/" + f)];
  const ctx = { console, window: {} };
  vm.runInNewContext(execFileSync(wcc, files, { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 }), ctx);
  const render = ctx.$gwx(file), clone = vm.runInContext("JSON.parse", ctx);
  const flat = n => n?.tag ? [n, ...(n.children || []).flatMap(flat)] : [];
  const base = {
    activeCategory: "life", entryState: "ready", featureEntries: { holidays: "visible", daysLeft: "visible" },
    toolGroups: { life: { items: [{ id: "holidays" }, { id: "daysLeft" }] } },
    recentTools: [{ id: "daysLeft", shortLabel: "还有几天" }], pairedDates: true,
    daysCard: { title: "妈妈生日", day: "08", month: 3, tail: "明天" },
    holidayCard: { name: "元旦", count: 8, state: "near" },
  };
  for (const name of Object.keys(THEME_LABELS)) {
    const tree = render(clone(JSON.stringify({ ...base, ...getThemePreview(name) })), {}, {});
    const nodes = flat(tree);
    const cards = nodes.filter(n => n.attr?.class?.includes("date-entry"));
    assert.deepEqual(cards.map(n => n.attr.bindtap), ["openHolidays", "openDaysLeft"], name);
    assert.equal(nodes.filter(n => n.attr?.class === "days-art").length, 2, name);
    assert.ok(!nodes.some(n => n.attr?.class?.includes("holiday-slot")), name);
    assert.ok(JSON.stringify(tree).includes("妈妈生日"), name);
    assert.ok(JSON.stringify(tree).includes("8天后"), name);
  }
  const guest = render({ ...base, daysCard: null, searchQuery: "农历", searchResults: [{ id: "daysLeft" }] }, {}, {});
  assert.match(JSON.stringify(guest), /记下重要日子/);
  assert.doesNotMatch(JSON.stringify(guest), /妈妈生日|openHolidays/);
  const hidden = render({ ...base, toolGroups: {}, recentTools: [], featureEntries: { daysLeft: "hidden" } }, {}, {});
  assert.doesNotMatch(JSON.stringify(hidden), /妈妈生日|openDaysLeft/);
});
