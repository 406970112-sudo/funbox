require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

const event = (dataset = {}, value) => ({ currentTarget: { dataset }, detail: { value } });
const trial = event({ version: "trial" });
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
  const db = { release: structuredClone(initial), trial: structuredClone(initial) };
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
        const other = configVersion === "trial" ? "release" : "trial";
        return send({
          ...config, configVersion,
          otherConfig: { ...db[other], features: db[other].features.slice().reverse(), configVersion: other },
        });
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

test("入口对比按 ID 匹配，单项与快捷发布只更新目标版本，正式版注明开发版同步", async t => {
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
  assert.deepEqual(lines.map(row => row.right), ["发现", "VIP 与 SVIP", "维护中"]);
  await page.switchVersion(release);
  assert.equal(page.data.search, "笔记本");
  assert.deepEqual(page.data.diffs[0].lines, lines);
  assert.equal(page.data.items[0].statusLabel, "已展示");
  page.openDiff();
  page.diffEdit(note);
  assert.equal(page.data.draft.audience, "all");
  await page.closeSheet();
  await page.toggleFeature(note);
  assert.match(env.prompts.at(-1), /正式版和开发版同步生效/);
  assert.equal(env.db.release.features[0].enabled, false);
  assert.equal(env.db.trial.features[0].enabled, true);
  assert.equal(env.writes[1].bodyVersion, undefined);
  assert.equal(page.data.diffs[0].lines[0].left, "入口已关闭");
});

test("工作台统计和子页面保持上次的目标版本，账号切换后不沿用另一人的数据", async t => {
  const env = harness(t, "workbench");
  const bench = await env.open("workbench");
  const list = await env.open();
  await list.switchVersion(trial);
  await list.toggleFeature(note);
  list.openFeature(note);
  list.openHomeLayout(event());
  assert.deepEqual(env.navigation, [
    "/packages/admin/feature/index?id=notebook&configVersion=trial",
    "/packages/admin/features/index?layout=1&configVersion=trial",
  ]);
  env.intercept = options => options.fail({ errMsg: "offline" });
  await bench.onShow();
  assert.equal(bench.data.versionLabel, "体验版");
  assert.deepEqual(bench.data.quickStats, []);
  assert.equal(bench.data.modules[0].badge, "");
  env.intercept = null;
  await bench.onShow();
  assert.equal(bench.data.versionLabel, "体验版");
  assert.equal(bench.data.quickStats.at(-1).label, "体验版已关闭");
  assert.equal(bench.data.quickStats.at(-1).value, 1);
  bench.openModule(event({ id: "features", state: "closed" }));
  assert.match(env.navigation.at(-1), /state=closed&configVersion=trial$/);
  assert.deepEqual(env.reads.at(-1), ["/summary", "trial"]);
  const filtered = await env.open("features", { state: "closed", configVersion: "trial" });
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

test("版本对比按实际广告设置逐字段显示，忽略修订号和变更时间", async t => {
  const env = harness(t, "reward");
  const ad = {
    id: "rewarded-ad", name: "看广告领积分", audience: "signed_in",
    enabled: true, maintenance: false, placements: ["points"], visiblePlacements: ["points"],
    rewardedAd: { adUnitId: "adunit-id", reward: 30, dailyLimit: 5, cooldownSeconds: 15 },
  };
  env.db.release.features.push({ ...ad, revision: 1, lastChangeId: 5 });
  env.db.trial.features.push({ ...ad, revision: 2, lastChangeId: 8 });
  const page = await env.open();
  assert.deepEqual(page.data.diffs, []);
  await page.switchVersion(trial);
  page.openSettings(event({ id: ad.id }));
  page.editAd(event({ key: "reward" }, "20"));
  page.editAd(event({ key: "cooldownSeconds" }, "0"));
  await page.publish();
  assert.deepEqual(page.data.diffs[0].lines, [
    { left: "每次 30 积分", right: "每次 20 积分" },
    { left: "观看间隔 15 秒", right: "观看间隔 0 秒" },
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
