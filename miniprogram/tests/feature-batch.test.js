require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const names = {
  zombie: "僵尸大作战", gomoku: "五子棋对战", xiangqi: "中国象棋", "three-card": "炸金花对战", holdem: "德州扑克对战", sichuan: "四川麻将对战",
  mahjong: "麻将记分", poker: "炸金花记分", general: "通用记分", "room-join": "加入房间", "room-resume": "继续牌局",
  "game-history": "最近战绩", notebook: "笔记本", "rewarded-ad": "看广告领积分", "share-rewards": "分享领积分", "add-guide": "添加引导",
};
const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
const index = index => event({ index });
const preview = action => event({ action });

async function mount(t) {
  let definition, title;
  const store = new Map([["accessToken", "operator"]]);
  const features = Object.entries(names).map(([id, name]) => ({
    id, name, revision: 0, placements: ["home", "discover"], visiblePlacements: id === "gomoku" ? [] : ["home"],
    audience: id === "zombie" ? "vip" : "all", maintenance: id === "xiangqi",
    enabled: !["holdem", "sichuan", "rewarded-ad", "add-guide"].includes(id),
  }));
  const env = { features, store, writes: [], notices: [], title: () => title };
  global.wx = {
    getStorageSync: k => store.get(k),
    setStorageSync: (k, v) => store.set(k, structuredClone(v)),
    showModal: o => o.success({ confirm: true }),
    showToast: o => env.notices.push(o.title),
    setNavigationBarTitle: o => { title = o.title; },
    request(o) {
      const respond = (data, statusCode = 200) => o.success({ statusCode, data: structuredClone(data) });
      if (o.url.endsWith("/session")) return respond({ userId:store.get("accessToken"), permissions: ["features.manage"] });
      if (o.url.endsWith("/mini-admin/features")) return respond({ features });
      assert.ok(o.url.endsWith("/mini-admin/features/batch"));
      assert.equal(o.method, "PUT");
      env.writes.push(o.data);
      if (env.intercept) return env.intercept(o, respond);
      const updates = o.data.items.map(({ id, revision }, i) => {
        const f = features.find(x => x.id === id);
        assert.equal(revision, f.revision);
        assert.notEqual(o.data.enabled, f.enabled);
        return Object.assign(f, { enabled:o.data.enabled, revision:revision+1, lastChangeId:env.writes.length*20+i });
      });
      respond({ features: updates });
    },
  };
  global.Page = page => { definition = page; };
  const file = require.resolve("../packages/admin/features/index");
  delete require.cache[file];
  require(file);
  t.after(() => { delete global.wx; delete global.Page; });
  env.open = async () => {
    const page = { ...definition, data:structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); } };
    page.onLoad({});
    await page.onShow();
    return page;
  };
  env.page = await env.open();
  return env;
}

test("对战与记分选 12 项只关闭 10 项，按实际成功名单恢复并支持撤销", async t => {
  const { page, writes, features, title, open } = await mount(t);
  page.toggleBatch();
  assert.equal(title(), "批量开关");
  page.useBatchGroup(index(0));
  assert.equal(page.data.batch.closeCount, 10);
  assert.equal(page.data.batch.openCount, 2);
  assert.ok(page.data.batch.partial);
  page.previewBatch(preview("close"));
  assert.equal(page.data.batchPlan.changes.length, 10);
  assert.match(page.data.batchPlan.reason, /德州扑克对战、四川麻将对战已关闭/);
  await page.closeSheet();
  assert.deepEqual(writes, []);
  assert.equal(page.data.selectedIds.length, 12);
  page.previewBatch(preview("close"));
  await Promise.all([page.publishBatch(), page.publishBatch()]);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].items.every(item => Object.keys(item).sort().join() === "id,revision" && item.id !== "holdem"));
  assert.deepEqual(page.data.lastBatch.ids, writes[0].items.map(v => v.id));
  assert.equal(title(), "入口管理");
  assert.equal(page.data.pins[0].state, "closed");
  assert.equal(page.data.batchMode, false);
  page.onHide();
  const again = await open();
  again.toggleBatch();
  again.useBatchGroup(index(-1));
  assert.equal(again.data.selectedIds.length, 10);
  assert.equal(again.data.batch.closeCount, 0);
  again.previewBatch(preview("open"));
  const changes = again.data.batchPlan.changes;
  assert.equal(changes.find(x => x.id === "xiangqi").nextState, "maintenance");
  assert.equal(changes.find(x => x.id === "gomoku").nextState, "unset");
  assert.equal(changes.find(x => x.id === "zombie").note, "VIP 与 SVIP");
  await again.publishBatch();
  assert.equal(again.data.pins[0].state, "shown");
  assert.equal(features.find(f => f.id === "holdem").revision, 0);
  assert.equal(features.find(f => f.id === "sichuan").revision, 0);
  assert.equal(again.data.lastBatch.enabled, true);
  await again.undoBatch();
  assert.equal(writes.length, 3);
  assert.equal(writes[2].undo, true);
  assert.ok(writes[2].items.every(v => v.revision === 2));
  assert.equal(again.data.lastBatch.enabled, false);
  assert.equal(again.data.batchUndo, null);
  again.chooseGroup(event({id:"recent"}));
  assert.equal(again.data.items.length, 10);
  assert.ok(again.data.items.every(v => v.state === "closed"));
});

test("全选与取消全选仅影响当前结果，跨分类搜索与已选清单保留其他选择", async t => {
  const { page, writes } = await mount(t);
  page.chooseGroup(event({id:"tools"}));
  page.toggleBatch();
  page.openSettings(event({id:"notebook"}));
  assert.equal(page.data.sheet, "");
  page.chooseGroup(event({id:"games"}));
  page.selectBatchScope();
  assert.equal(page.data.selectedIds.length, 7);
  assert.ok(page.data.batch.all);
  page.openFilters();
  page.chooseFilter(event({key:"state",id:"closed"}));
  page.applyFilters();
  assert.equal(page.data.items.length, 2);
  page.selectBatchScope();
  assert.equal(page.data.selectedIds.length, 5);
  page.removeFilter(event({key:"state"}));
  page.editSearch(event({},"通用记分"));
  page.selectBatchScope();
  page.editSearch(event({},"不存在"));
  assert.equal(page.data.items.length, 0);
  page.reviewBatch();
  page.pickBatchItem(event({id:"zombie"}));
  assert.equal(page.data.batch.selected.length, 5);
  assert.ok(page.data.selectedIds.includes("general"));
  await page.closeSheet();
  page.toggleBatch();
  assert.equal(page.data.group, "tools");
  assert.equal(page.data.search, "");
  assert.deepEqual(page.data.selectedIds, []);
  assert.deepEqual(writes, []);
});

test("分组可新增、编辑成员、改名、删除，按管理员隔离，不发布开关", async t => {
  const { page, store, writes, open } = await mount(t);
  page.toggleBatch();
  page.selectBatchScope();
  page.editBatchGroup(index(-1));
  page.nameBatchGroup(event({}, "  对战与记分 "));
  assert.equal(page.data.groupDraft.valid, false);
  page.nameBatchGroup(event({}, " 周末 "));
  page.saveBatchGroup();
  const next = await open();
  next.toggleBatch();
  assert.equal(next.data.batch.quick[0].name, "周末");
  next.manageBatches();
  next.editBatchGroup(index(0));
  next.nameBatchGroup(event({}, "周末活动"));
  next.pickBatchMember(event({id:"zombie"}));
  next.saveBatchGroup();
  assert.equal(next.data.savedGroups[0].name, "周末活动");
  next.useBatchGroup(index(0));
  assert.ok(!next.data.selectedIds.includes("zombie"));
  assert.equal(next.data.selectedIds.length, Object.keys(names).length - 1);
  store.set("accessToken","another");
  await next.onShow();
  assert.equal(next.data.batchMode, false);
  assert.equal(next.data.savedGroups.length, 2);
  store.set("accessToken","operator");
  await next.onShow();
  next.toggleBatch();
  next.manageBatches();
  await next.deleteBatchGroup(index(0));
  assert.equal((await open()).data.savedGroups.length, 2);
  assert.equal(writes.length, 0);
});

test("批量开启排除广告，涉及积分时预告影响，冲突刷新后必须再次核对", async t => {
  const env = await mount(t);
  const { page, features, writes } = env;
  page.toggleBatch();
  page.useBatchGroup(index(1));
  assert.equal(page.data.batch.skipAd, true);
  assert.equal(page.data.batch.openCount, 1);
  page.previewBatch(preview("open"));
  assert.match(page.data.batchPlan.reason, /看广告领积分/);
  assert.deepEqual(page.data.batchPlan.changes.map(v => v.id), ["add-guide"]);
  await page.closeSheet();
  page.previewBatch(preview("close"));
  assert.match(page.data.batchPlan.warning, /旧分享链接/);
  env.intercept = (_, reply) => {
    features.find(f => f.id === "share-rewards").revision++;
    reply({ error:"feature_changed" },409);
  };
  await page.publishBatch();
  assert.equal(page.data.busy, false);
  assert.equal(page.data.refreshing, false);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.batchUndo, null);
  assert.equal(page.data.lastBatch, null);
  assert.equal(page.data.selectedIds.length, 3);
  page.previewBatch(preview("close"));
  assert.equal(page.data.batchPlan.changes[0].revision, 1);
  await page.onPullDownRefresh();
  await page.publishBatch();
  assert.equal(writes.length,1);
});

test("批量操作中切换身份、断网及权限收回都不会误报成功", async t => {
  const env = await mount(t);
  const { page, store } = env;
  const start = () => {
    if (!page.data.batchMode) { page.toggleBatch(); page.useBatchGroup(index(0)); }
    page.previewBatch(preview("close"));
    return page.publishBatch();
  };
  env.intercept = o => o.fail({errMsg:"offline"});
  await start();
  assert.equal(page.data.lastBatch, null);
  assert.equal(page.data.batchUndo, null);
  assert.equal(page.data.busy, false);
  let finish;
  env.intercept = (_,reply) => { finish = () => reply({features:env.features}); };
  const pending = start();
  store.set("accessToken","next");
  await page.onShow();
  finish();
  await pending;
  assert.equal(page.data.batchMode,false);
  assert.equal(page.data.lastBatch,null);
  assert.equal(page.data.batchUndo,null);
  env.intercept = (_,reply) => reply({error:"mini_admin_required"},403);
  await start();
  assert.equal(page.data.denied,true);
  assert.equal(page.data.batchMode,false);
  assert.equal(page.data.batchUndo,null);
});

test("批量操作在管理分包内只增加代码，首次打开不依赖额外素材或远程配置", () => {
  const dir = path.resolve(__dirname, "../packages/admin/features");
  for (const file of fs.readdirSync(dir)) assert.match(file,/\.(js|json|wxml|wxss)$/);
  const markup = fs.readFileSync(path.join(dir, "batch.wxml"),"utf8");
  for (const file of ["index.wxml", "batch.wxml"]) {
    assert.match(fs.readFileSync(path.join(dir, file), "utf8"), /<import src="\.\/entry-icon\.wxml"/);
  }
  assert.doesNotMatch(markup, /<image|data:|<web-view/);
  assert.match(markup, /bindtap="publishBatch"/);
  assert.match(markup, /bindtap="undoBatch"/);
  assert.match(fs.readFileSync(path.join(dir, "index.wxml"),"utf8"), /bindtap="toggleBatch"/);
});
