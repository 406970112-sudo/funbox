require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const event = (dataset = {}, value) => ({ currentTarget: { dataset }, detail: { value } });
const trial = event({ version: "trial" });
const develop = event({ version: "develop" });
const release = event({ version: "release" });
const note = event({ id: "notebook" });

function harness(t, userId) {
  const initial = {
    homeLayout: { ids: ["notebook", "memes"], revision: 6 },
    features: ["notebook", "memes"].map(id => ({
      id, name: id === "notebook" ? "笔记本" : "表情包", revision: 3,
      placements: ["home", "discover"], visiblePlacements: ["home", "discover"],
      enabled: true, audience: "all", maintenance: false,
    })),
  };
  const db = { release: structuredClone(initial), trial: structuredClone(initial), develop: structuredClone(initial) };
  const storage = new Map([["accessToken", userId]]);
  const env = { db, storage, prompts: [], writes: [], navigation: [], reads: [], accept: true };
  global.wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
    navigateTo: options => env.navigation.push(options.url),
    showModal(options) { env.prompts.push(options.content); options.success({ confirm: env.accept }); },
    request(options) {
      const { pathname, searchParams } = new URL(options.url);
      const path = pathname.split("/mini-admin")[1];
      const configVersion = searchParams.get("configVersion") || "release";
      const config = db[configVersion];
      const send = data => options.success({ statusCode: 200, data: structuredClone(data) });
      if (path === "/session") return send({ userId: storage.get("accessToken"), permissions: ["features.manage"] });
      if (options.method === "GET") {
        env.reads.push([path, configVersion]);
        if (env.intercept) return env.intercept(options, send);
        if (path === "/summary") return send({
          configVersion, summary: {
            featuresTotal: config.features.length,
            featuresDisabled: config.features.filter(f => !f.enabled).length,
            featuresMaintenance: config.features.filter(f => f.enabled && f.maintenance).length,
          },
        });
        assert.equal(path, "/features");
        // Reverse both arrays to test that columns and entries are matched by ID.
        const otherConfigs = Object.keys(db).reverse().filter(id => id !== configVersion).map(id =>
          ({ ...db[id], features: db[id].features.slice().reverse(), configVersion: id }));
        return send({ ...config, configVersion, otherConfigs, otherConfig: otherConfigs.at(-1) });
      }
      const { configVersion: bodyVersion, ...body } = options.data;
      env.writes.push({ path, configVersion, bodyVersion, body });
      const change = (id, patch) => {
        const f = config.features.find(f => f.id === id);
        return Object.assign(f, patch, { revision: f.revision + 1, lastChangeId: env.writes.length });
      };
      if (path === "/home-layout") {
        config.homeLayout = { ...body, revision: body.revision + 1 };
        return send({ configVersion, homeLayout: config.homeLayout });
      }
      if (path === "/features/batch") {
        const features = body.items.map(item => change(item.id, { enabled: body.enabled }));
        return send({ configVersion, features });
      }
      send({ configVersion, feature: change(path.split("/").at(-1), body) });
    },
  };
  env.open = async (route = "features", options = {}) => {
    let definition;
    global.Page = page => { definition = page; };
    const file = require.resolve("../packages/admin/" + route + "/index");
    delete require.cache[file];
    require(file);
    const page = { ...definition, data: structuredClone(definition.data),
      setData(patch) { Object.assign(this.data, patch); } };
    page.onLoad(options);
    await page.onShow();
    return page;
  };
  t.after(() => { delete global.Page; delete global.wx; });
  return env;
}

test("旧服务返回的好友入口不再出现在入口管理、常用入口和版本差异中", async t => {
  const env = harness(t, "legacy");
  env.storage.set("funbox.admin.entry-pins.v1.legacy", ["friends", "notebook"]);
  env.storage.set("funbox.admin.entry-batches.v1.legacy", { groups: [{ name: "旧分组", ids: ["friends", "memes"] }] });
  for (const config of Object.values(env.db)) {
    config.features.push({ ...config.features[0], id: "friends", enabled: config === env.db.release });
  }
  const page = await env.open();
  for (const version of [release, trial, develop]) {
    await page.switchVersion(version);
    assert.deepEqual(page.data.features.map(f => f.id), ["notebook", "memes"]);
    assert.deepEqual(page.data.pinIds, ["notebook"]);
    assert.deepEqual(page.data.savedGroups[0].ids, ["memes"]);
    assert.equal(page.data.diffTargets.length, 2);
    assert.deepEqual(page.data.diffs, []);
  }
  const detail = await env.open("feature", { id: "friends" });
  assert.equal(detail.data.feature, null);
  assert.equal(detail.data.ready, false);
});

test("入口对比按版本和入口 ID 匹配，单项与快捷发布只更新选中版本", async t => {
  const env = harness(t, "single");
  const page = await env.open();
  page.openDiff();
  assert.equal(page.data.comparing, true);
  assert.deepEqual(page.data.diffs, []);
  await page.switchVersion(trial);
  assert.equal(page.data.comparing, false);
  page.editSearch(event({}, "笔记本"));
  page.openSettings(note);
  page.changeAudience(event({ audience: "vip" }));
  page.togglePlacement(event({ id: "home" }));
  page.changeMaintenance(event({}, true));
  await page.publish();
  assert.match(env.prompts.at(-1), /仅体验版生效/);
  assert.equal(env.db.release.features[0].revision, 3);
  assert.equal(env.writes[0].bodyVersion, "trial");
  assert.deepEqual(page.data.diffs.map(f => f.id), ["notebook"]);
  const lines = page.data.diffs[0].lines;
  assert.deepEqual(lines.map(row => row.id), ["release", "trial", "develop"]);
  assert.equal(lines[1].value, "发现\nVIP 与 SVIP\n维护中");
  assert.equal(lines[2].value, lines[0].value);
  await page.switchVersion(release);
  assert.equal(page.data.search, "笔记本");
  assert.deepEqual(page.data.diffs[0].lines, lines);
  assert.equal(page.data.items[0].statusLabel, "已展示");
  page.openDiff();
  page.diffEdit(note);
  assert.equal(page.data.draft.audience, "all");
  await page.closeSheet();
  await page.toggleFeature(note);
  assert.match(env.prompts.at(-1), /仅正式版生效/);
  assert.equal(env.db.release.features[0].enabled, false);
  assert.equal(env.db.trial.features[0].enabled, true);
  assert.equal(env.writes[1].bodyVersion, undefined);
  assert.match(page.data.diffs[0].lines[0].value, /^入口已关闭/);
  assert.equal(env.db.develop.features[0].enabled, true);
  await page.switchVersion(develop);
  assert.equal(page.data.configVersion, "develop");
  assert.equal(page.data.versionLabel, "开发版");
  assert.match(page.data.scopeText, /开发版/);
  page.openDiff();
  page.diffEdit(note);
  page.changeAudience(event({ audience: "svip" }));
  await page.publish();
  assert.match(env.prompts.at(-1), /仅开发版生效/);
  assert.equal(env.writes[2].bodyVersion, "develop");
  assert.equal(env.writes[2].configVersion, "develop");
  assert.equal(env.db.release.features[0].audience, "all");
  assert.equal(env.db.trial.features[0].audience, "vip");
  assert.equal(env.db.develop.features[0].audience, "svip");
  assert.match(page.data.diffs[0].lines[2].value, /仅 SVIP/);
});

for (const [version, label] of [["trial", "体验版"], ["develop", "开发版"]]) {
  test(label + "工作台统计和子页面保持目标版本，账号切换后不沿用另一人的数据", async t => {
    const env = harness(t, "workbench-" + version);
    const bench = await env.open("workbench");
    const list = await env.open();
    await list.switchVersion(event({ version }));
    await list.toggleFeature(note);
    list.openFeature(note);
    list.openHomeLayout(event());
    assert.deepEqual(env.navigation, [
      "/packages/admin/feature/index?id=notebook&configVersion=" + version,
      "/packages/admin/features/index?layout=1&configVersion=" + version,
    ]);
    env.intercept = options => options.fail({ errMsg: "offline" });
    await bench.onShow();
    assert.equal(bench.data.versionLabel, label);
    assert.deepEqual(bench.data.quickStats, []);
    assert.equal(bench.data.modules[0].badge, "");
    env.intercept = null;
    await bench.onShow();
    assert.equal(bench.data.versionLabel, label);
    assert.equal(bench.data.quickStats.at(-1).label, label + "已关闭");
    assert.equal(bench.data.quickStats.at(-1).value, 1);
    bench.openModule(event({ id: "features", state: "closed" }));
    assert.match(env.navigation.at(-1), new RegExp("state=closed&configVersion=" + version + "$"));
    assert.deepEqual(env.reads.at(-1), ["/summary", version]);
    const filtered = await env.open("features", { state: "closed", configVersion: version });
    assert.equal(filtered.data.items.length, 1);
    env.storage.set("accessToken", "other-account");
    await bench.onShow();
    assert.equal(bench.data.versionLabel, "正式版");
    assert.equal(bench.data.quickStats.at(-1).value, 0);
    assert.deepEqual(env.reads.at(-1), ["/summary", "release"]);
    await list.onShow();
    assert.equal(list.data.configVersion, "release");
    assert.equal(list.data.features[0].enabled, true);
    await filtered.onShow();
    assert.equal(filtered.data.configVersion, "release");
    assert.equal(filtered.data.items.length, 2);
  });
}

test("版本对比按实际广告设置逐字段显示，忽略修订号和变更时间", async t => {
  const env = harness(t, "reward");
  const ad = {
    id: "rewarded-ad", name: "看广告领积分", audience: "signed_in",
    enabled: true, maintenance: false, placements: ["points"], visiblePlacements: ["points"],
    rewardedAd: { adUnitId: "adunit-id", reward: 30, dailyLimit: 5, cooldownSeconds: 15 },
  };
  env.db.release.features.push({ ...ad, revision: 1, lastChangeId: 5 });
  env.db.trial.features.push({ ...ad, revision: 2, lastChangeId: 8 });
  env.db.develop.features.push({ ...ad, revision: 1, lastChangeId: 12 });
  const page = await env.open();
  assert.deepEqual(page.data.diffs, []);
  await page.switchVersion(trial);
  page.openSettings(event({ id: ad.id }));
  page.editAd(event({ key: "reward" }, "20"));
  page.editAd(event({ key: "cooldownSeconds" }, "0"));
  await page.publish();
  assert.deepEqual(page.data.diffs[0].lines.map(row => row.value), [
    "每次 30 积分\n观看间隔 15 秒", "每次 20 积分\n观看间隔 0 秒", "每次 30 积分\n观看间隔 15 秒",
  ]);
  assert.equal(env.db.release.features.at(-1).rewardedAd.reward, 30);
});

test("独立完整设置和首页布局保留版本，保存后对比页可以直达对应版本", async t => {
  const env = harness(t, "layout");
  const page = await env.open("feature", { configVersion: "trial", id: "notebook" });
  page.changeMaintenance(event({}, true));
  await page.publish();
  page.openHomeLayout(note);
  assert.match(env.navigation.at(-1), /layout=1&focus=notebook&configVersion=trial$/);
  const layout = await env.open("features", { configVersion: "trial", layout: "1" });
  layout.openFeature(note);
  assert.match(env.navigation.at(-1), /id=notebook&fromLayout=1&configVersion=trial$/);
  layout.changeLayout(event({ action: "count", value: 1 }));
  await layout.saveHomeLayout();
  assert.match(env.prompts.at(-1), /仅体验版生效/);
  assert.equal(env.db.release.homeLayout.revision, 6);
  assert.equal(env.db.trial.homeLayout.revision, 7);
  assert.ok(env.writes.every(w => w.configVersion === "trial" && w.bodyVersion === "trial"));
  const list = await env.open("features", { configVersion: "trial" });
  assert.deepEqual(list.data.diffs.map(item => item.id), ["_layout", "notebook"]);
  list.openDiff();
  list.diffEdit(event({ id: "_layout" }));
  assert.match(env.navigation.at(-1), /layout=1&configVersion=trial$/);
});

test("常用入口与分组沿用旧数据，批量选择、发布、撤销均隔离版本", async t => {
  const env = harness(t, "groups");
  env.storage.set("funbox.admin.entry-pins.v1.groups", ["memes"]);
  env.storage.set("funbox.admin.entry-batches.v1.groups", { groups: [{ name: "旧分组", ids: ["notebook"] }] });
  const page = await env.open();
  page.editPins();
  page.pickPin(note);
  page.savePins();
  page.toggleBatch();
  page.editBatchGroup(event({ index: 0 }));
  page.nameBatchGroup(event({}, "正式版分组"));
  page.saveBatchGroup();
  await page.closeSheet();
  page.useBatchGroup(event({ index: 0 }));
  env.accept = false;
  await page.switchVersion(trial);
  assert.deepEqual(page.data.selectedIds, ["notebook"]);
  env.accept = true;
  await page.switchVersion(trial);
  assert.deepEqual(page.data.selectedIds, []);
  assert.deepEqual(page.data.pinIds, ["memes"]);
  assert.equal(page.data.savedGroups[0].name, "旧分组");
  page.useBatchGroup(event({ index: 0 }));
  page.previewBatch(event({ action: "close" }));
  await page.publishBatch();
  assert.equal(page.data.diffs.length, 1);
  await page.undoBatch();
  assert.equal(page.data.diffs.length, 0);
  assert.equal(env.writes[1].body.undo, true);
  assert.ok(env.writes.every(w => w.configVersion === "trial" && w.bodyVersion === "trial"));
  page.toggleBatch();
  page.selectBatchScope();
  page.previewBatch(event({ action: "close" }));
  await page.publishBatch();
  await page.switchVersion(release);
  assert.equal(page.data.batchUndo, null);
  assert.equal(page.data.lastBatch, null);
  assert.equal(page.data.savedGroups[0].name, "正式版分组");
  assert.deepEqual(page.data.pinIds, ["memes", "notebook"]);
  assert.equal(page.data.features[0].revision, 3);
});

test("切换失败或旧服务端不确认版本时保留原配置，已离开页面的迟到响应无效", async t => {
  const env = harness(t, "stale");
  const page = await env.open();
  env.intercept = (options, send) => send(env.db.release);
  await page.switchVersion(trial);
  assert.match(page.data.error, /未确认配置版本/);
  assert.equal(page.data.configVersion, "release");
  const old = await env.open("feature", { id: "notebook", configVersion: "trial" });
  assert.equal(old.data.ready, false);
  assert.equal(old.data.feature, null);
  env.intercept = options => options.fail({ errMsg: "offline" });
  await page.switchVersion(trial);
  assert.equal(page.data.configVersion, "release");
  assert.match(page.data.error, /网络/);
  let delayed;
  env.intercept = (options, send) => { delayed = () => send({ ...env.db.trial, configVersion: "trial" }); };
  const pending = page.switchVersion(trial);
  assert.equal(page.data.busy, true);
  assert.equal(page.data.configVersion, "release");
  await page.toggleFeature(note);
  assert.equal(env.writes.length, 0);
  page.onHide();
  delayed();
  await pending;
  assert.equal(page.data.configVersion, "release");
  assert.equal(page.data.busy, false);
});

test("开发版布局和批量撤销互不影响另外两版，分组和常用入口独立保存", async t => {
  const env = harness(t, "three");
  const before = structuredClone(env.db.release);
  const page = await env.open("features", { configVersion: "develop" });
  const oldPins = page.data.pinIds;
  page.editPins();
  page.pickPin(note);
  page.savePins();
  assert.notDeepEqual(page.data.pinIds, oldPins);
  page.toggleBatch();
  page.selectBatchScope();
  page.previewBatch(event({ action: "close" }));
  await page.publishBatch();
  assert.equal(page.data.diffs.length, 2);
  await page.undoBatch();
  assert.equal(page.data.diffs.length, 0);
  assert.ok(env.storage.has("funbox.admin.entry-batches.v1.three.develop"));
  await page.switchVersion(trial);
  assert.deepEqual(page.data.pinIds, oldPins);
  assert.equal(page.data.lastBatch, null);
  const layout = await env.open("features", { layout: "1", configVersion: "develop" });
  layout.changeLayout(event({ action: "count", value: 1 }));
  await layout.saveHomeLayout();
  assert.match(env.prompts.at(-1), /仅开发版生效/);
  await page.onShow();
  assert.deepEqual(page.data.diffs.map(item => item.id), ["_layout"]);
  const [online, testing, dev] = page.data.diffs[0].lines;
  assert.equal(online.value, testing.value);
  assert.notEqual(online.value, dev.value);
  assert.ok(env.writes.every(w => w.configVersion === "develop" && w.bodyVersion === "develop"));
  assert.deepEqual(env.db.release, before);
  assert.deepEqual(env.db.trial, before);
});

test("两版本服务端仍能进行两版对比，开发版未获确认时不可编辑或误写正式版", async t => {
  const env = harness(t, "compat");
  env.db.trial.features[0].enabled = false;
  env.intercept = (o, send) => send({
    ...env.db.release, configVersion: "release",
    otherConfig: { ...env.db.trial, configVersion: "trial" },
  });
  const page = await env.open();
  page.openDiff();
  assert.equal(page.data.comparing, true);
  assert.deepEqual(page.data.diffs[0].lines.map(row => row.id), ["release", "trial"]);
  await page.switchVersion(develop);
  assert.equal(page.data.configVersion, "release");
  assert.match(page.data.error, /未确认配置版本/);
  const jump = await env.open("feature", { id: "notebook", configVersion: "develop" });
  assert.equal(jump.data.ready, false);
  assert.equal(jump.data.feature, null);
  assert.equal(env.writes.length, 0);
});

test("三版对比缺少快照时不显示配置一致，错误目标不能读取正式版", async t => {
  const env = harness(t, "incomplete");
  const page = await env.open();
  assert.deepEqual(page.data.versions.map(item => item.label), ["正式版", "体验版", "开发版"]);
  assert.deepEqual(page.data.diffTargets.map(item => item.id), ["trial", "develop"]);
  page.openDiff();
  env.intercept = (o, send) => send({
    ...env.db.release, configVersion: "release",
    otherConfigs: [{ ...env.db.trial, configVersion: "trial" }],
  });
  await page.onShow();
  page.openDiff();
  assert.equal(page.data.comparing, false);
  assert.deepEqual(page.data.diffTargets, []);
  const reads = env.reads.length;
  const bad = await env.open("feature", { id: "notebook", configVersion: "development" });
  assert.equal(bad.data.ready, false);
  assert.match(bad.data.error, /配置版本无效/);
  assert.equal(env.reads.length, reads);
  assert.equal(env.writes.length, 0);
});
