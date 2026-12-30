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
    const page = { ...definition, data: { ...definition.data }, setData(patch, done) {
      for (const [path, value] of Object.entries(patch)) {
        const parts = path.split(".");
        const field = parts.pop();
        parts.reduce((obj, key) => obj[key], this.data)[field] = value;
      }
      if (done) done();
    } };
    Object.defineProperties(page, { route: { value: "packages/admin/" + name + "/index" }, remount: { value: mount } });
    page.onLoad(options);
    return page;
  };
  return mount();
}

function event(dataset = {}, detail = {}) {
  return { currentTarget: { dataset }, detail };
}

function entry(id, name, patch = {}) {
  const placements = ["home", "discover", "recent"];
  return { id, name, enabled: true, maintenance: false, audience: "all", placements,
    visiblePlacements: placements, revision: 3, ...patch };
}

async function featureList(features, routes = {}) {
  const session = { userId: accountId, permissions: ["features.manage"] };
  const env = harness({
    "GET /mini-admin/session": session,
    "GET /mini-admin/features": { features },
    ...routes,
  });
  const store = new Map();
  const read = wx.getStorageSync;
  wx.getStorageSync = key => key === "accessToken" ? read() : store.get(key);
  wx.setStorageSync = (key, value) => store.set(key, value);
  const page = createPage("features");
  await page.onShow();
  return { page, session, env };
}

const ids = items => items.map(item => item.id);

test("广告入口独有字段支持搜索、模拟、校验、单独调价和关闭保留参数", async () => {
  const ad = entry("rewarded-ad", "看广告领积分", {
    enabled: false, audience: "mini_admin", placements: ["points"], visiblePlacements: ["points"],
    rewardedAd: { adUnitId: "", reward: 50, dailyLimit: 3, cooldownSeconds: 60 },
  });
  const writes = [];
  const { page, env } = await featureList([ad, entry("notebook", "笔记本")], {
    "PUT /mini-admin/features/rewarded-ad": ({data}) => {
      writes.push(data);
      return { feature: { ...ad, ...data, revision: data.revision + 1 } };
    },
  });
  const open = event({id: ad.id});
  page.editSearch(event({}, {value:"广告位"}));
  assert.deepEqual(ids(page.data.items), [ad.id]);
  page.toggleFeature(open);
  assert.equal(page.data.sheet, "settings");
  assert.equal(page.data.feature.audienceLabel, "仅小程序管理员");
  const demo = page.previewAd();
  env.confirm(); await demo;
  assert.equal(page.data.previewCount,1);
  assert.equal(page.data.changed,false);
  page.changeEnabled(event({}, {value:true}));
  assert.match(page.data.adError,/广告位/);
  await page.publish();
  assert.equal(writes.length,0);
  const input = (key,value) => page.editAd(event({key},{value}));
  input("adUnitId"," adunit-12345678 ");
  input("reward","1.25");
  assert.match(page.data.adError,/每次奖励/);
  input("reward","80");
  input("dailyLimit","0");
  assert.match(page.data.adError,/每日上限/);
  input("dailyLimit","5");
  input("cooldownSeconds","0");
  assert.equal(page.data.adError,"");
  assert.equal(ad.rewardedAd.reward,50);
  page.changeAudience(event({audience:"signed_in"}));
  let publish = page.publish();
  env.confirm(); await publish;
  assert.deepEqual(writes[0].rewardedAd,{adUnitId:"adunit-12345678",reward:80,dailyLimit:5,cooldownSeconds:0});
  assert.equal(writes[0].audience,"signed_in");
  page.openSettings(open);
  input("reward","99");
  page.resetDraft();
  assert.equal(page.data.draft.rewardedAd.reward,80);
  input("reward","99");
  publish=page.publish();
  env.confirm(); await publish;
  assert.equal(writes[1].rewardedAd.reward,99);
  const disable=page.toggleFeature(open);
  env.confirm(); await disable;
  assert.equal(writes[2].enabled,false);
  assert.deepEqual(writes[2].rewardedAd,writes[1].rewardedAd);
  page.openSettings(event({id:"notebook"}));
  assert.equal(page.data.draft.rewardedAd,undefined);
  assert.ok(!ids(page.data.audiences).includes("mini_admin"));
  assert.ok(!env.requests.some(r=>r.route.includes("/points/ad/")));
});

test("feature rows reuse seeded entry artwork on light card backgrounds", async () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { PNG } = require("pngjs");
  const seed = require("../config/asset-seed");
  const source = require("../../frontend/scripts/mini-asset-source.cjs");
  const sources = {
    "pages/index/panel": { mahjong: "tabletop-atlas", "room-resume": "tabletop-atlas", general: "general-score", poker: "poker-score",
      website: "funbox-logo" },
    "packages/gomoku/table/index": { "room-join": "scan-clay" },
    "templates/discover-entry": { gomoku: "gomoku", xiangqi: "xiangqi", "three-card": "battle-cards", holdem: "holdem",
      "gift-ledger": "gift-ledger-entry", holidays: "holiday-entry", party: "party-entry", meetups: "meetup-entry", memes: "meme-entry" },
    "templates/sichuan-icon": { sichuan: "entry" },
    "templates/sangong-icon": { sangong: "pot" },
    "templates/note-art": { notebook: "notebook-entry" },
    "pages/game-history/index": { "game-history": "history-entry" },
    "pages/feedback/index": { feedback: "feedback-entry" },
  };
  const root = path.resolve(__dirname, "..");
  const { page } = await featureList(Object.values(sources).flatMap(group => Object.keys(group).map(id => entry(id, id))));
  for (const [file, icons] of Object.entries(sources)) {
    const markup = fs.readFileSync(path.join(root, file + ".wxml"), "utf8");
    for (const [id, name] of Object.entries(icons)) {
      const item = page.data.items.find(item => item.id === id);
      const src = item.icon;
      assert.ok(src && src.endsWith("/" + name + ".png") && markup.includes(src), id);
      assert.ok(seed[src], src);
      const { width, height, data } = PNG.sync.read(fs.readFileSync(source(src)));
      const atlas = name === "tabletop-atlas";
      const cell = atlas ? width / 3 : width;
      const rows = atlas ? height / 2 : height;
      let contrast = 0;
      for (let y = 0; y < rows; ++y) {
        for (let x = 0; x < cell; ++x) {
          const i = 4 * (width * y + x + (id === "mahjong" ? cell : 0));
          if (data[i + 3] >= 128 && Math.min(data[i], data[i + 1], data[i + 2]) < 184) contrast++;
        }
      }
      assert.ok(contrast > cell * rows * 0.04, id + " needs a contrasting background");
    }
  }
});

test("还有几天支持单独关闭发现、保留最近使用和关闭整个功能，节假日入口不受影响", async () => {
  const positions = ["discover", "recent"];
  const days = entry("days-left", "还有几天", { placements: positions, visiblePlacements: positions });
  const { page, env } = await featureList([days, entry("holidays", "节假日倒计时")], {
    "PUT /mini-admin/features/days-left": ({ data }) => ({ feature: { ...days, ...data, revision: data.revision + 1 } }),
  });
  page.chooseGroup(event({ id: "tools" }));
  assert.deepEqual(ids(page.data.items), ["days-left", "holidays"]);
  for (const value of ["还有几天", "hyjt", "农历生日", "日子详情"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["days-left"], value);
  }
  page.openSettings(event({ id: days.id }));
  assert.equal(page.data.homePosition, "");
  assert.deepEqual(page.data.placements, [
    { id: "discover", name: "发现", checked: true },
    { id: "recent", name: "最近使用", checked: true },
  ]);
  page.togglePlacement(event({ id: "discover" }));
  const publishing = page.publish();
  env.confirm();
  await publishing;
  assert.deepEqual(env.requests.at(-1).data, {
    enabled: true, visiblePlacements: ["recent"], maintenance: false, audience: "all", revision: 3,
  });
  assert.equal(page.data.items[0].visibleLabel, "最近使用");
  const closing = page.toggleFeature(event({ id: days.id }));
  env.confirm();
  await closing;
  assert.equal(page.data.items[0].state, "closed");
  assert.equal(page.data.features.find(item => item.id === "holidays").state, "shown");
});

test("聚会决定器可在实用工具中搜索并独立设置位置、开放对象、维护和总开关", async () => {
  const party = entry("party", "聚会决定器");
  const { page, env } = await featureList([party, entry("holidays", "节假日倒计时")], {
    "PUT /mini-admin/features/party": ({ data }) => ({ feature: { ...party, ...data, revision: data.revision + 1 } }),
  });
  page.chooseGroup(event({ id: "tools" }));
  assert.deepEqual(ids(page.data.items), ["holidays", "party"]);
  for (const value of ["聚会决定器", "party", "jhjdq", "摇骰子", "大转盘", "抽签定庄"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["party"], value);
  }
  page.openSettings(event({ id: party.id }));
  assert.equal(page.data.homePosition, "未放置");
  assert.deepEqual(ids(page.data.placements), ["home", "discover", "recent"]);
  page.togglePlacement(event({ id: "home" }));
  page.changeRequireLogin(event({}, { value: true }));
  page.changeMaintenance(event({}, { value: true }));
  const publish = page.publish();
  env.confirm();
  await publish;
  assert.deepEqual(env.requests.at(-1).data, {
    enabled: true, visiblePlacements: ["discover", "recent"], audience: "signed_in", maintenance: true, revision: 3,
  });
  assert.equal(page.data.items[0].state, "maintenance");
  const close = page.toggleFeature(event({ id: party.id }));
  env.confirm();
  await close;
  assert.equal(page.data.items[0].state, "closed");
  assert.equal(page.data.features.find(item => item.id === "holidays").state, "shown");
});

test("军棋按名称、别名和拼音搜索，单独开放不影响象棋，两者均可批量管理", async () => {
  const game = entry("junqi", "军棋对战", { enabled: false, revision: 0 });
  const other = entry("xiangqi", "中国象棋", { enabled: false });
  const { page, env } = await featureList([game, other], {
    "PUT /mini-admin/features/junqi": ({ data }) => ({ feature: { ...game, ...data, revision: 1 } }),
  });
  page.chooseGroup(event({ id: "games" }));
  assert.deepEqual(ids(page.data.items), ["xiangqi", "junqi"]);
  for (const value of ["军棋", "军旗", "陆战棋", "junqi", "jq"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["junqi"], value);
  }
  const open = page.toggleFeature(event({ id: "junqi" }));
  env.confirm();
  await open;
  assert.equal(page.data.items[0].state, "shown");
  assert.equal(page.data.features.find(item => item.id === "xiangqi").enabled, false);
  page.toggleBatch();
  assert.deepEqual(page.data.batch.presets[0].ids, ["xiangqi", "junqi"]);
});

test("小丑牌独立出现在好友对战、入口搜索与批量管理", async () => {
  const game = entry("joker", "小丑牌", { enabled: false, revision: 0 });
  const other = entry("sangong", "比三公 · 好友对战", { enabled: false });
  const { page, env } = await featureList([other, game], {
    "PUT /mini-admin/features/joker": ({ data }) => ({ feature: { ...game, ...data, revision: data.revision + 1 } }),
  });
  page.chooseGroup(event({ id: "games" }));
  assert.deepEqual(ids(page.data.items), ["sangong", "joker"]);
  for (const value of ["小丑牌", "同牌挑战", "joker", "xcp", "巡演"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["joker"], value);
  }
  const open = page.toggleFeature(event({ id: "joker" }));
  env.confirm();
  await open;
  assert.equal(page.data.items[0].state, "shown");
  page.openSettings(event({ id: "joker" }));
  assert.equal(page.data.homePosition, "未放置");
  assert.deepEqual(ids(page.data.placements), ["home", "discover", "recent"]);
  assert.match(page.data.feature.maintenanceHint, /继续至结算/);
  page.togglePlacement(event({ id: "home" }));
  page.changeRequireLogin(event({}, { value: true }));
  page.changeMaintenance(event({}, { value: true }));
  const publish = page.publish();
  env.confirm();
  await publish;
  assert.deepEqual(env.requests.at(-1).data, { enabled: true, visiblePlacements: ["discover", "recent"],
    audience: "signed_in", maintenance: true, revision: 1 });
  assert.equal(page.data.items[0].state, "maintenance");
  assert.equal(page.data.features.find(item => item.id === "sangong").enabled, false);
  page.toggleBatch();
  assert.deepEqual(page.data.batch.presets[0].ids, ["sangong", "joker"]);
});

test("比三公可在好友对战分组搜索、单独开启和批量管理，炸金花入口保持原设置", async () => {
  const game = entry("sangong", "比三公 · 好友对战", { enabled: false, revision: 0 });
  const other = entry("three-card", "炸金花 · 好友对战", { audience: "vip" });
  const { page, env } = await featureList([other, game], {
    "PUT /mini-admin/features/sangong": ({ data }) => ({ feature: { ...game, ...data, revision: 1 } }),
  });
  page.chooseGroup(event({ id: "games" }));
  assert.deepEqual(ids(page.data.items), ["three-card", "sangong"]);
  for (const value of ["比三公", "333", "bsg", "九点坐庄"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["sangong"], value);
  }
  assert.equal(page.data.items[0].label, "比三公对战");
  const open = page.toggleFeature(event({ id: "sangong" }));
  env.confirm();
  await open;
  assert.deepEqual(env.requests.at(-1).data, { enabled: true, visiblePlacements: game.placements,
    maintenance: false, audience: "all", revision: 0 });
  assert.equal(page.data.items[0].state, "shown");
  assert.equal(page.data.features.find(item => item.id === "three-card").audience, "vip");
  page.toggleBatch();
  assert.deepEqual(page.data.batch.presets[0].ids, ["three-card", "sangong"]);
});

test("喵喵下楼支持按别名搜索和单独调位，替换首页卡片保留钓鱼入口权限", async () => {
  const homeLayout = { ids: ["fishing"], revision: 3 };
  const features = [entry("paws", "喵喵下楼"), entry("fishing", "悠闲钓鱼")];
  const { page, env } = await featureList(features, {
    "GET /mini-admin/features": { features, homeLayout },
    "PUT /mini-admin/home-layout": ({ data }) => ({ homeLayout: { ...data, revision: 4 } }),
  });
  page.chooseGroup(event({ id: "tools" }));
  assert.deepEqual(ids(page.data.items), ["fishing", "paws"]);
  for (const value of ["喵喵下楼", "mmxl", "下一百层", "paws"]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), ["paws"], value);
  }
  page.openHomeLayout(event({ id: "paws" }));
  assert.deepEqual(env.navigation, ["/packages/admin/features/index?layout=1&focus=paws"]);
  const layout = createPage("features", { layout: "1", focus: "paws" });
  await layout.onShow();
  assert.equal(layout.data.layoutFocus.icon, "paws/entry.png");
  layout.changeLayout(event({ action: "slot", value: 3 }));
  layout.applyHomePosition();
  assert.deepEqual(layout.data.layoutWarnings, []);
  const save = layout.saveHomeLayout();
  env.confirm();
  await save;
  assert.deepEqual(env.requests.filter(r => r.method === "PUT").map(r => [r.route, r.data]),
    [["PUT /mini-admin/home-layout", { ids: ["paws"], revision: 3 }]]);
});

test("entry search distinguishes scorekeeping from battles and searches page titles across groups", async () => {
  const { page, env } = await featureList([
    entry("poker", "炸金花"), entry("three-card", "炸金花 · 好友对战"),
    entry("notebook", "笔记本"), entry("room-join", "加入房间"), entry("future", "新功能"),
  ]);
  assert.deepEqual(page.data.items.filter(t => t.name.includes("炸金花")).map(t => t.label),
    ["炸金花对战", "炸金花记分"]);
  page.chooseGroup(event({ id: "score" }));
  assert.deepEqual(ids(page.data.items), ["poker", "room-join"]);
  for (const [value, expected] of [
    ["炸金花", ["three-card", "poker"]], ["  ZJH ", ["three-card", "poker"]],
    ["Three-card", ["three-card"]], ["记分", ["poker", "room-join"]],
    ["加密", ["notebook"]], ["编辑笔记", ["notebook"]],
  ]) {
    page.editSearch(event({}, { value }));
    assert.deepEqual(ids(page.data.items), expected, value);
  }
  assert.match(page.data.items[0].meta, /编辑笔记/);
  page.clearSearch();
  assert.deepEqual(ids(page.data.items), ["poker", "room-join"]);
  page.chooseGroup(event({ id: "other" }));
  assert.deepEqual(ids(page.data.items), ["future"]);
  assert.equal(env.requests.length, 2);
});

test("recent changes show published entries newest first and keep search, filters and catalog order independent", async () => {
  const features = [
    entry("gomoku", "五子棋对战", { lastChangeId: 7 }),
    entry("notebook", "笔记本", { enabled: false, lastChangeId: 12 }),
    entry("meetups", "好友组局", { revision: 0 }),
  ];
  const { page } = await featureList(features);
  assert.ok(ids(page.data.groups).includes("recent"));
  page.chooseGroup(event({ id: "recent" }));
  assert.deepEqual(ids(page.data.items), ["notebook", "gomoku"]);
  page.openFilters();
  page.chooseFilter(event({ key: "state", id: "closed" }));
  assert.equal(page.data.filterAction.count, 1);
  page.applyFilters();
  assert.deepEqual(ids(page.data.items), ["notebook"]);
  page.removeFilter(event({ key: "state" }));
  page.editSearch(event({}, { value: "组局" }));
  assert.deepEqual(ids(page.data.items), ["meetups"]);
  page.clearSearch();
  assert.deepEqual(ids(page.data.items), ["notebook", "gomoku"]);
  features[2] = { ...features[2], revision: 1, lastChangeId: 13, maintenance: true };
  await page.onShow();
  assert.deepEqual(ids(page.data.items), ["meetups", "notebook", "gomoku"]);
  page.chooseGroup(event({ id: "" }));
  assert.deepEqual(ids(page.data.items), ["gomoku", "meetups", "notebook"]);
});

test("quick toggles and sheet publications move a single entry to the front only after confirmation", async () => {
  const features = [entry("gomoku", "五子棋对战", { revision: 0 }), entry("notebook", "笔记本", { revision: 0 })];
  let lastChangeId = 0;
  const save = index => ({ data }) => {
    features[index] = { ...features[index], ...data, revision: data.revision + 1, lastChangeId: ++lastChangeId };
    return { feature: features[index] };
  };
  const { page, env } = await featureList(features, {
    "PUT /mini-admin/features/gomoku": save(0),
    "PUT /mini-admin/features/notebook": save(1),
  });
  page.chooseGroup(event({ id: "recent" }));
  assert.deepEqual(page.data.items, []);
  page.recoverResults();
  assert.equal(page.data.group, "");
  const toggle = async (id, confirm = true) => {
    const pending = page.toggleFeature(event({ id }));
    env.confirm(confirm);
    await pending;
  };
  await toggle("gomoku");
  page.chooseGroup(event({ id: "recent" }));
  assert.deepEqual(ids(page.data.items), ["gomoku"]);
  assert.equal(page.data.items[0].enabled, false);
  page.openSettings(event({ id: "notebook" }));
  page.changeAudience(event({ audience: "vip" }));
  const pending = page.publish();
  env.confirm();
  await pending;
  assert.deepEqual(ids(page.data.items), ["notebook", "gomoku"]);
  await toggle("gomoku", false);
  assert.deepEqual(ids(page.data.items), ["notebook", "gomoku"]);
  await toggle("gomoku");
  assert.deepEqual(ids(page.data.items), ["gomoku", "notebook"]);
  assert.equal(page.data.items[0].enabled, true);
  await page.onPullDownRefresh();
  assert.deepEqual(ids(page.data.items), ["gomoku", "notebook"]);
});

test("filter drafts count actual vs supported placements, keep audience and allow cross-group recovery", async () => {
  const { page } = await featureList([
    entry("gomoku", "五子棋对战"), entry("holdem", "德州扑克 · 好友对战", { enabled: false }),
    entry("notebook", "笔记本", { audience: "signed_in", visiblePlacements: ["discover"] }),
    entry("meetups", "好友组局", { maintenance: true }), entry("holidays", "节假日倒计时", { visiblePlacements: [] }),
  ]);
  page.openFilters();
  page.chooseLocation(event({ location: "home" }));
  assert.equal(page.data.filterAction.count, 2);
  page.closeSheet();
  assert.equal(page.data.items.length, 5);
  page.openFilters();
  page.chooseLocation(event({ location: "home" }));
  page.chooseFilter(event({ key: "mode", id: "supported" }));
  assert.equal(page.data.filterAction.count, 5);
  page.chooseFilter(event({ key: "audience", id: "signed_in" }));
  page.applyFilters();
  assert.deepEqual(ids(page.data.items), ["notebook"]);
  page.removeFilter(event({ key: "audience" }));
  page.chooseGroup(event({ id: "tools" }));
  page.openFilters();
  page.chooseFilter(event({ key: "state", id: "closed" }));
  page.applyFilters();
  assert.deepEqual(ids(page.data.items), ["holdem"]);
  page.openFilters();
  page.clearFilters();
  page.chooseFilter(event({ key: "state", id: "unset" }));
  page.applyFilters();
  assert.deepEqual(ids(page.data.items), ["holidays"]);
  page.editSearch(event({}, { value: "组局" }));
  assert.equal(page.data.items.length, 0);
  page.recoverResults();
  assert.deepEqual(ids(page.data.items), ["meetups"]);
  assert.equal(page.data.search, "组局");
});

test("common entries preserve order, permit clearing, and never leak to another administrator", async () => {
  const features = ["mahjong", "meetups", "notebook", "memes", "xiangqi"].map(id => entry(id, id));
  const { page, env, session } = await featureList(features);
  assert.deepEqual(ids(page.data.pins), ["mahjong", "meetups", "notebook", "memes"]);
  page.editPins();
  page.pickPin(event({ id: "xiangqi" }));
  assert.equal(page.data.pinDraft.length, 4);
  page.pickPin(event({ id: "meetups" }));
  page.closeSheet();
  assert.equal(page.data.pins.length, 4);
  page.editPins();
  for (const id of ["meetups", "xiangqi"]) page.pickPin(event({ id }));
  page.savePins();
  const next = page.remount();
  await next.onShow();
  assert.deepEqual(ids(next.data.pins), ["mahjong", "notebook", "memes", "xiangqi"]);
  next.editPins();
  for (const id of ids(next.data.pins)) next.pickPin(event({ id }));
  next.savePins();
  await next.onPullDownRefresh();
  assert.deepEqual(next.data.pins, []);
  next.editPins();
  session.userId = "other-admin";
  env.setToken("different-token");
  await next.onShow();
  assert.ok(!next.data.sheet);
  assert.deepEqual(ids(next.data.pins), ["mahjong", "meetups", "notebook", "memes"]);
  assert.ok(env.requests.every(r => r.method === "GET"));
});

test("settings sheet confirms the real revision, refreshes pins and preserves the filtered list", async () => {
  const item = entry("notebook", "笔记本", { audience: "signed_in" });
  const { page, env } = await featureList([item], {
    "PUT /mini-admin/features/notebook": ({ data }) => ({ feature: { ...item, ...data, revision: data.revision + 1 } }),
  });
  page.editSearch(event({}, { value: "编辑笔记" }));
  page.openSettings(event({ id: "notebook" }));
  page.togglePlacement(event({ id: "home" }));
  page.changeAudience(event({ audience: "vip" }));
  page.changeMaintenance(event({}, { value: true }));
  const cancel = page.closeSheet();
  env.confirm(false);
  await cancel;
  assert.ok(page.data.changed);
  const publishing = page.publish();
  env.confirm();
  await publishing;
  assert.deepEqual(env.requests.at(-1).data, { enabled: true, visiblePlacements: ["discover", "recent"],
    maintenance: true, audience: "vip", revision: 3 });
  assert.ok(!page.data.sheet);
  assert.equal(page.data.pins[0].maintenance, true);
  assert.equal(page.data.search, "编辑笔记");
  assert.equal(page.data.items[0].revision, 4);
  const disable = page.toggleFeature(event({ id: "notebook" }));
  env.confirm();
  await disable;
  assert.equal(env.requests.at(-1).data.revision, 4);
  assert.equal(page.data.items[0].enabled, false);
  assert.equal(page.data.pins[0].enabled, false);
});

test("a refresh keeps the draft revision but reset uses the latest server settings", async () => {
  const features = [entry("notebook", "笔记本")];
  const { page, session } = await featureList(features);
  page.openSettings(event({ id: "notebook" }));
  page.changeAudience(event({ audience: "vip" }));
  features[0] = { ...features[0], revision: 4, maintenance: true };
  await page.onShow();
  assert.equal(page.data.draft.audience, "vip");
  assert.equal(page.data.draft.revision, 3);
  page.resetDraft();
  assert.equal(page.data.draft.revision, 4);
  assert.equal(page.data.draft.maintenance, true);
  assert.equal(page.data.changed, false);
  session.permissions = [];
  await page.onShow();
  assert.equal(page.data.denied, true);
  assert.equal(page.data.feature, null);
  assert.equal(page.data.draft, null);
  assert.deepEqual(page.data.pins, []);
});

async function templateEditor(owner) {
  const { defaults } = require("../utils/template-contract");
  const history = key => ({
    revisions: [{ revision: 1, spec: defaults[key], cover: "" }],
    releases: [{ revision: 1, releaseId: 1 }],
  });
  const env = harness({
    "GET /mini-admin/session": { owner, permissions: ["templates.edit"] },
    "GET /mini-admin/templates/feedback.history/revisions": history("feedback.history"),
    "GET /mini-admin/templates/notes.editor/revisions": history("notes.editor"),
  });
  const page = createPage("templates");
  await page.onShow();
  page.openChooser();
  return { page, env };
}

test("template chooser browses permitted groups and searches across them locally", async () => {
  const { page, env } = await templateEditor(true);
  const { data } = page;
  assert.equal(data.chooser.group, "反馈");
  assert.equal(data.chooser.expanded, true);
  page.selectGroup(event({ tab: data.chooser.groups.indexOf("笔记本") }));
  assert.equal(data.chooser.expanded, false);
  assert.ok(data.chooser.items.every(p => p.group === "笔记本"));
  page.toggleGroups();
  assert.equal(data.chooser.expanded, true);
  page.searchPages(event({}, { value: "反馈详情" }));
  assert.deepEqual(data.chooser.items.map(p => p.key), ["feedback.detail", "admin.feedbackDetail"]);
  page.searchPages(event({}, { value: "  ADMIN.  详情 " }));
  assert.ok(data.chooser.items.some(p => p.key === "admin.feedbackDetail"));
  page.searchPages(event({}, { value: "不存在的页面" }));
  assert.deepEqual(data.chooser.items, []);
  page.clearSearch();
  assert.equal(data.chooser.searching, false);
  assert.ok(data.chooser.items.some(p => p.key === "notes.editor"));
  assert.equal(env.requests.length, 2);
});

test("template chooser respects grants, ignores reselection and preserves drafts on cancellation", async () => {
  const { page, env } = await templateEditor(false);
  const { data } = page;
  assert.ok(!data.chooser.groups.includes("管理工作台"));
  page.searchPages(event({}, { value: "admin." }));
  assert.deepEqual(data.chooser.items, []);
  page.pickPage(event({ key: "admin.templates" }));
  page.clearSearch();
  page.editNote(event({}, { value: "未保存说明" }));
  await page.pickPage(event({ key: data.key }));
  assert.equal(data.chooser, null);
  for (const accept of [false, true]) {
    page.openChooser();
    page.searchPages(event({}, { value: "编辑笔记" }));
    const pending = page.pickPage(event({ key: "notes.editor" }));
    env.confirm(accept);
    await pending;
    if (!accept) {
      assert.equal(data.view.note, "未保存说明");
      assert.equal(env.requests.length, 2);
    }
  }
  assert.equal(data.key, "notes.editor");
  page.openChooser();
  assert.equal(data.chooser.group, "笔记本");
  assert.equal(data.chooser.query, "");
  page.closeChooser();
  page.chooserKeyboard(event({}, { height: 0 }));
  assert.equal(data.chooser, null);
});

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

test("meetups are managed through the feature list with 组队 search and all three placements", async () => {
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
  assert.deepEqual(workbench.data.modules.map(m => m.id), ["features", "theme"]);
  workbench.openModule(event({ id: "meetups" }));
  workbench.openModule(event({ id: "features" }));
  const list = createPage("features");
  await list.onShow();
  for (const value of ["组队", "好友组队", "好友组局", "meetups"]) {
    list.editSearch(event({}, { value }));
    assert.deepEqual(list.data.items.map(item => item.id), ["meetups"]);
  }
  list.openFeature(event({ id: "meetups" }));
  assert.deepEqual(env.navigation, ["/packages/admin/features/index", "/packages/admin/feature/index?id=meetups"]);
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

test("only owners can reach grants from user management, including after permissions refresh", async () => {
  let owner = true;
  const env = harness({
    "GET /mini-admin/session": () => ({ owner, permissions: ["users.read"] }),
    "GET /mini-admin/summary": { summary: { usersTotal: 0, grantsTotal: 1 } },
    "GET /mini-admin/users": { users: [], total: 0 },
  });
  const work = createPage("workbench");
  await work.onShow();
  assert.deepEqual(work.data.modules.map(m => m.id), ["features", "theme", "templates", "feedback", "users", "props", "themes", "xpay"]);
  work.openModule(event({ id: "grants" }));
  work.openModule(event({ id: "users" }));
  const users = createPage("users");
  await users.onShow();
  assert.equal(users.data.canManageGrants, true);
  users.openGrants();
  owner = false;
  await users.onShow();
  assert.equal(users.data.canManageGrants, false);
  users.openGrants();
  assert.deepEqual(env.navigation, ["/packages/admin/users/index", "/packages/admin/grants/index"]);
  const grants = createPage("grants");
  await grants.onShow();
  assert.equal(grants.data.denied, true);
  assert.ok(!env.requests.some(r => r.route.includes("/grants")));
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
  assert.deepEqual(page.data.groups, ["日常运营", "界面配置", "交易设置"]);
  assert.deepEqual(page.data.task, { state: "pending", amount: 3, label: "条反馈待处理", action: "去处理" });
  assert.deepEqual(page.data.quickStats.map(({ state, value }) => [state, value]), [
    ["processing", 1], ["maintenance", 1], ["closed", 1],
  ]);
  assert.equal(page.data.modules.find(item => item.id === "features").badge, "10 个入口");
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

test("工作台按权限展示待办，点击提醒只跳转已授权的状态列表", async () => {
  const summary = { pendingFeedback: 3, processingFeedback: 2, featuresTotal: 12, featuresDisabled: 1, featuresMaintenance: 0, usersTotal: 1286 };
  const session = { permissions: ["feedback.manage", "features.manage"], userId: accountId };
  const env = harness({
    "GET /mini-admin/session": session, "GET /mini-admin/summary": { summary },
  });
  const page = createPage("workbench");
  await page.onShow();
  assert.deepEqual(page.data.groups, ["日常运营", "界面配置"]);
  page.openModule(event({ id: "feedback", state: page.data.task.state }));
  for (const stat of page.data.quickStats) page.openModule(event(stat));
  assert.deepEqual(env.navigation, [
    "/packages/admin/feedback/index?status=pending", "/packages/admin/feedback/index?status=processing",
    "/packages/admin/features/index?state=maintenance", "/packages/admin/features/index?state=closed",
  ]);
  summary.pendingFeedback = 0;
  await page.onShow();
  assert.equal(page.data.task.action, "继续跟进");
  assert.equal(page.data.task.state, "processing");
  summary.processingFeedback = 0;
  await page.onShow();
  assert.equal(page.data.task.action, "查看记录");
  page.openModule(event({ id: "feedback", state: page.data.task.state }));
  assert.equal(env.navigation.at(-1), "/packages/admin/feedback/index?status=all");
  delete summary.processingFeedback;
  await page.onShow();
  assert.equal(page.data.task, null, "缺少统计时不能显示已全部处理");
  assert.equal(page.data.quickStats.length, 2);
  session.permissions = ["users.read"];
  await page.onShow();
  assert.deepEqual(page.data.groups, ["日常运营"]);
  assert.equal(page.data.modules[0].badge, "1,286 人");
  assert.deepEqual(page.data.quickStats, []);
  page.openModule(event({ id: "features", state: "closed" }));
  assert.equal(env.navigation.length, 5);
});

test("账号弹层只读取当前账号的头像，可复制 ID，离开或失去权限时关闭", async () => {
  const session = { permissions: ["feedback.manage"], userId: accountId, displayName: "小盒" };
  const env = harness({ "GET /mini-admin/session": session, "GET /mini-admin/summary": { summary: {} } });
  const read = wx.getStorageSync;
  const user = { id: "another", avatarPreset: "boy-shirt" };
  wx.getStorageSync = key => key === "funboxUser" ? user : read();
  let copied = "";
  wx.setClipboardData = ({ data }) => { copied = data; };
  const page = createPage("workbench");
  await page.onShow();
  assert.equal(page.data.avatarPresetKey, "");
  assert.equal(page.data.initial, "小");
  user.id = accountId;
  await page.onShow();
  assert.equal(page.data.avatarPresetKey, "avatars/boy-shirt.jpg");
  assert.equal(page.data.roleName, "运营人员");
  page.showIdentity();
  assert.equal(page.data.identityOpen, true);
  page.copyMyId();
  assert.equal(copied, accountId);
  assert.equal(page.data.identityOpen, false);
  page.showIdentity();
  page.onHide();
  assert.equal(page.data.identityOpen, false);
  session.userId = "";
  await page.onShow();
  page.copyMyId();
  assert.equal(env.navigation.pop(), "/pages/profile-settings/index");
  page.showIdentity();
  page.onAccessRevoked();
  assert.equal(page.data.identityOpen, false);
  assert.equal(page.data.avatarPresetKey, "");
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
  assert.equal(reopened.data.task.amount, 3);
  await refresh;
  assert.equal(env.requests.filter(({ route }) => route === "GET /mini-admin/session").length, 2);

  hasAccess = false;
  await reopened.onShow();
  assert.equal(reopened.data.denied, true);
  const denied = reopened.remount();
  assert.equal(denied.data.ready, false);
  assert.deepEqual(denied.data.quickStats, []);
  assert.equal(denied.data.task, null);
  await denied.onShow();

  hasAccess = true;
  await reopened.onShow();
  env.setToken("different-account");
  const different = reopened.remount();
  assert.equal(different.data.ready, false);
  assert.deepEqual(different.data.quickStats, []);
  assert.equal(different.data.task, null);
});

test("a transient summary failure keeps KPIs but removes modules with revoked grants", async () => {
  let permissions = ["feedback.manage", "features.manage"];
  let summaryAvailable = true;
  harness({
    "GET /mini-admin/session": () => ({ owner: false, permissions }),
    "GET /mini-admin/summary": () => {
      if (!summaryAvailable) throw new Error("network down");
      return { summary: { pendingFeedback: 3, processingFeedback: 1, featuresTotal: 10, featuresDisabled: 2 } };
    },
  });
  const page = createPage("workbench");
  await page.onShow();
  permissions = ["feedback.manage"];
  summaryAvailable = false;
  await page.onShow();
  assert.deepEqual(page.data.modules.map(({ id, badge }) => [id, badge]), [["feedback", "3 条待处理"]]);
  assert.equal(page.data.task.amount, 3);
  assert.deepEqual(page.data.quickStats.map(({ id, value }) => [id, value]), [["feedback", 1]]);
  assert.deepEqual(page.data.groups, ["日常运营"]);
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

const batchPath = "/mini-admin/points-batches";
const sample = { id: 7, amount: 88, total: 1286, reason: "元旦福利", operatorId: accountId,
  operatorName: "清风", createdAt: "2026-12-24T08:20:00Z" };
const audience = { day: "2026-12-24", total: 1286, byRole: { normal: 1036, vip: 176, svip: 70, admin: 4 } };

function batchHarness(routes = {}, session = { userId: accountId, permissions: ["users.points", "users.read"] }) {
  const env = harness({
    "GET /mini-admin/session": session,
    ["GET " + batchPath + "/preview"]: audience,
    "GET /mini-admin/users": { users: [], total: 0 },
    ...routes,
  });
  const store = new Map();
  const read = wx.getStorageSync;
  wx.getStorageSync = key => key === "accessToken" ? read() : store.get(key);
  wx.setStorageSync = (key, v) => store.set(key, v);
  wx.removeStorageSync = key => store.delete(key);
  return { ...env, store, session, posts: () => env.requests.filter(r => r.method === "POST") };
}

test("批量给分只向积分管理员开放，列表筛选不会成为发放条件", async () => {
  const env = batchHarness({}, { userId: accountId, permissions: ["users.read"] });
  const users = createPage("users");
  await users.onShow();
  users.openBatch();
  assert.equal(env.navigation.length, 0);
  const denied = createPage("points-batch");
  await denied.onShow();
  assert.equal(denied.data.denied, true);
  assert.ok(!env.requests.some(r => r.route.includes("points-batches")));
  env.session.permissions.push("users.points");
  await users.onShow();
  await users.chooseRole(event({ role: "vip" }));
  users.openBatch();
  assert.deepEqual(env.navigation, ["/packages/admin/points-batch/index?filtered=1"]);
  const page = createPage("points-batch", { filtered: "1" });
  await page.onShow();
  assert.equal(page.data.sum, "128,600");
  assert.equal(page.data.filtered, true);
  assert.equal(new URL(env.requests.at(-1).url).search, "");
  page.toggleRange();
  assert.equal(page.data.expanded, true);
  assert.deepEqual(page.data.byRole.map(r => r.count), ["1,036", "176", "70", "4"]);
  for (const value of ["", "0", "-1", "0.5", "1000001", "1e3"]) {
    page.editAmount(event({}, { value }));
    await page.reviewBatch();
    assert.equal(page.data.canReview, false);
    assert.equal(page.data.review, null);
  }
  page.editAmount(event({}, { value: "1000000" }));
  assert.equal(page.data.sum, "1,286,000,000");
  page.editReason(event({}, { value: "字".repeat(101) }));
  await page.reviewBatch();
  assert.equal(page.data.review, null);
  assert.equal(env.posts().length, 0);
});

test("核对当日重复发放，取消不清空，再次确认双击只提交一次", async () => {
  const env = batchHarness({
    ["GET " + batchPath + "/preview"]: o => new URL(o.url).searchParams.get("amount") === "88"
      ? { ...audience, previous: sample } : audience,
    ["POST " + batchPath]: { ...sample, id: 8 },
  });
  const page = createPage("points-batch");
  await page.onShow();
  page.sendBatch();
  page.editAmount(event({ value: "88" }));
  page.editReason(event({ value: "元旦福利" }));
  await page.reviewBatch();
  assert.equal(page.data.review.previous.id, 7);
  assert.equal(page.data.sum, "113,168");
  page.cancelReview();
  page.sendBatch();
  assert.equal(env.posts().length, 0);
  await page.reviewBatch();
  page.editAmount(event({ value: "500" }));
  await Promise.all([page.sendBatch(), page.sendBatch()]);
  assert.equal(env.posts().length, 1);
  const { requestId, ...body } = env.posts()[0].data;
  assert.ok(requestId);
  assert.deepEqual(body, { expectedDay: audience.day, expectedTotal: 1286, previousId: 7, amount: 88, reason: "元旦福利" });
  assert.equal(env.store.size, 0);
  assert.equal(page.data.record.sum, "113,168");
  assert.equal(page.data.view, "result");
  await page.onShow();
  await page.reviewBatch();
  assert.equal(page.data.review, null);
  page.openRecipients();
  assert.equal(env.navigation.at(-1), "/packages/admin/users/index?batch=8");
});

test("丢失回执只查不写，原标识重试，重进页面可找回已成功的批次", async () => {
  let done = false;
  const env = batchHarness({
    ["GET " + batchPath + "/preview"]: o => {
      if (!done) return audience;
      assert.equal(new URL(o.url).searchParams.get("requestId"), env.posts()[0].data.requestId);
      return { ...audience, receipt: sample };
    },
    ["POST " + batchPath]: () => { throw Object.assign(new Error(), { isNetworkError: true }); },
  });
  const page = createPage("points-batch");
  await page.onShow();
  page.editAmount(event({ value: "88" }));
  page.editReason(event({ value: "元旦福利" }));
  for (let i = 0; i < 2; i++) {
    await page.reviewBatch();
    await page.sendBatch();
    assert.equal(page.data.uncertain, true);
    assert.equal(page.data.review, null);
    assert.equal(env.posts().length, i + 1);
  }
  assert.deepEqual(env.posts()[0].data, env.posts()[1].data);
  assert.deepEqual([...env.store.values()], [env.posts()[0].data.requestId]);
  page.onHide();
  done = true;
  const reopened = page.remount();
  await reopened.onShow();
  assert.equal(reopened.data.view, "result");
  assert.equal(reopened.data.record.id, sample.id);
  assert.equal(env.posts().length, 2);
  assert.equal(env.store.size, 0);
});

test("清理本地标识失败仍显示回执，重进时只核对已到账批次", async () => {
  const env = batchHarness({
    ["GET " + batchPath + "/preview"]: o => new URL(o.url).searchParams.has("requestId")
      ? { ...audience, receipt: sample } : audience,
    ["POST " + batchPath]: sample,
  });
  const page = createPage("points-batch");
  await page.onShow();
  page.editAmount(event({ value: "88" }));
  page.editReason(event({ value: "元旦福利" }));
  await page.reviewBatch();
  const remove = wx.removeStorageSync;
  wx.removeStorageSync = () => { throw new Error("storage unavailable"); };
  await page.sendBatch();
  assert.equal(page.data.view, "result");
  assert.equal(env.store.size, 1);
  wx.removeStorageSync = remove;
  const reopened = page.remount();
  await reopened.onShow();
  assert.equal(reopened.data.record.id, sample.id);
  assert.equal(env.store.size, 0);
  assert.equal(env.posts().length, 1);
});

test("并发冲突重新核对，切账号、离开确认页、存储失败均不提交", async () => {
  let previous;
  const env = batchHarness({
    ["GET " + batchPath + "/preview"]: () => ({ ...audience, previous }),
    ["POST " + batchPath]: () => {
      previous = sample;
      throw { statusCode: 409, code: "points_batch_repeated" };
    },
  });
  const page = createPage("points-batch");
  await page.onShow();
  page.editAmount(event({ value: "88" }));
  await page.reviewBatch();
  await page.sendBatch();
  assert.equal(page.data.review, null);
  assert.match(page.data.error, /相同分值/);
  await page.reviewBatch();
  assert.equal(page.data.review.previousId, sample.id);
  page.onHide();
  await page.sendBatch();
  await page.onShow();
  await page.reviewBatch();
  wx.setStorageSync = () => { throw new Error("full"); };
  await page.sendBatch();
  assert.match(page.data.error, /尚未发放/);
  await page.reviewBatch();
  env.setToken("other");
  await page.sendBatch();
  assert.equal(page.data.denied, true);
  assert.equal(env.posts().length, 1);
});

test("发放记录、详情、到账名单和个人流水按实际批次串联", async () => {
  const env = batchHarness({
    ["GET " + batchPath]: { batches: [sample], total: 1 },
    ["GET " + batchPath + "/7"]: sample,
    ["GET " + batchPath + "/7/users"]: { users: [{ id: "u", displayName: "小满", role: "vip" }], total: 1 },
    "GET /mini-admin/users/u": { user: { id: "u", displayName: "小满", role: "vip" } },
    "GET /mini-admin/users/u/role-changes": { changes: [], total: 0 },
    "GET /mini-admin/users/u/points": { balance: 94 },
    "GET /mini-admin/users/u/points/ledger": { balance: 94, entries: [{ id: 1, delta: 88, source: "admin" }, { id: 2, delta: 6, source: "match-sichuan" }, { id: 3, delta: 4, source: "match-sangong" }] },
  });
  const history = createPage("points-batch", { view: "records" });
  await history.onShow();
  assert.equal(history.data.items[0].sum, "113,168");
  history.openDetail(event({ id: 7 }));
  const detail = createPage("points-batch", { id: "7" });
  await detail.onShow();
  assert.equal(detail.data.view, "detail");
  detail.openRecipients();
  const recipients = createPage("users", { batch: "7" });
  await recipients.onShow();
  assert.equal(recipients.data.canBatch, false);
  recipients.openBatch();
  await recipients.chooseRole(event({ role: "vip" }));
  assert.ok(env.requests.at(-1).url.includes("/points-batches/7/users?role=vip"));
  recipients.openUser(event({ id: "u" }));
  assert.deepEqual(env.navigation, ["/packages/admin/points-batch/index?id=7", "/packages/admin/users/index?batch=7",
    "/packages/admin/user/index?id=u&panel=ledger"]);
  const user = createPage("user", { id: "u", panel: "ledger" });
  await user.onShow();
  assert.equal(user.data.pointsPanel, "ledger");
  assert.equal(user.data.ledger.entries[0].label, "管理员充值");
  assert.equal(user.data.ledger.entries[1].label, "四川麻将积分赛");
  assert.equal(user.data.ledger.entries[2].label, "比三公积分赛");
});

function userDetail(session, post, ledger) {
  const path = "/mini-admin/users/" + accountId;
  const env = harness({
    "GET /mini-admin/session": session,
    ["GET " + path]: { user: { id: accountId, displayName: "牌友", role: "normal" } },
    ["GET " + path + "/role-changes"]: { changes: [], total: 0 },
    ["GET " + path + "/points"]: { balance: 12 },
    ["POST " + path + "/points"]: post,
    ["GET " + path + "/points/ledger"]: ledger,
  });
  return { ...env, page: createPage("user", { id: accountId }) };
}

test("top-ups require a separate permission and another account", async () => {
  for (const session of [{ userId: accountId, owner: true }, { userId: "other", permissions: ["users.read", "users.role"] }]) {
    const { page, requests } = userDetail(session);
    await page.onShow();
    assert.equal(page.data.ready, true);
    assert.equal(page.data.canManagePoints, false);
    await page.togglePoints(event({ panel: "ledger" }));
    assert.equal(page.data.pointsPanel, "");
    assert.ok(!requests.some(r => r.route.includes("/points")));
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
  assert.equal(page.data.canManagePoints, true);
  assert.equal(page.data.points.balance, 12);
  page.togglePoints(event({ panel: "adjust" }));
  const edit = value => page.editAmount(event({}, { value }));
  for (const invalid of ["0", "-1", "0.5", "1e2", "1000001"]) {
    edit(invalid);
    await page.adjustPoints();
    assert.ok(page.data.amountError);
  }
  edit("38");
  page.editPointsReason(event({}, { value: "  活动奖励  " }));
  const submit = async () => {
    const pending = page.adjustPoints();
    page.adjustPoints();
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
  assert.equal(page.data.pointsReason, "");
  assert.equal(page.data.pointsPanel, "");
  page.togglePoints(event({ panel: "adjust" }));
  edit("38");
  await submit();
  assert.notEqual(requests.at(-1).data.requestId, posts[0].data.requestId);
});

test("cancelling or switching accounts during the top-up confirmation never credits points", async () => {
  const { page, requests, confirm, setToken } = userDetail({ owner: true, userId: "owner" });
  await page.onShow();
  page.togglePoints(event({ panel: "adjust" }));
  page.editAmount(event({}, { value: "10" }));
  let pending = page.adjustPoints();
  await page.onPullDownRefresh();
  confirm(false);
  await pending;
  assert.equal(page.data.busy, false);
  pending = page.adjustPoints();
  setToken("other");
  confirm();
  await pending;
  assert.equal(page.data.denied, true);
  assert.ok(requests.every(request => request.method === "GET"));
});

test("deduction requires a reason and available balance, confirms the account and retries safely", async () => {
  let attempts = 0;
  const { page, requests } = userDetail({ owner: true, userId: "owner" }, () => {
    if (++attempts === 1) throw new Error("connection lost");
    return { balance: 0 };
  });
  let modal;
  wx.showModal = options => { modal = options; };
  await page.onShow();
  page.togglePoints(event({ panel: "adjust" }));
  const amount = value => page.editAmount(event({}, { value }));
  const reason = value => page.editPointsReason(event({}, { value }));
  amount("5");
  reason("赠送");
  page.chooseDirection(event({ direction: "deduct" }));
  assert.equal(page.data.amount, "");
  assert.equal(page.data.pointsReason, "");
  amount("13");
  assert.match(page.data.amountError, /余额/);
  await page.adjustPoints();
  amount("12");
  reason("   ");
  await page.adjustPoints();
  reason("字".repeat(101));
  await page.adjustPoints();
  assert.equal(modal, undefined);
  reason(" 重复发放 ");
  const submit = async accepted => {
    const pending = page.adjustPoints();
    page.adjustPoints();
    assert.equal(modal.confirmText, "扣除");
    assert.match(modal.content, /12 → 0/);
    assert.ok(modal.content.includes(accountId));
    assert.match(modal.content, /重复发放/);
    modal.success({ confirm: accepted });
    await pending;
  };
  await submit(false);
  assert.equal(attempts, 0);
  await submit(true);
  assert.equal(page.data.points.balance, 12);
  await submit(true);
  const posts = requests.filter(r => r.method === "POST");
  assert.equal(posts.length, 2);
  assert.ok(posts[0].data.requestId);
  assert.deepEqual(posts[1].data, posts[0].data);
  assert.deepEqual(posts[0].data, { operation: "deduct", expectedBalance: 12, amount: 12, reason: "重复发放", requestId: posts[0].data.requestId });
  assert.equal(page.data.points.balance, 0);
  assert.equal(page.data.pointsPanel, "");
  assert.equal(page.data.deduct, false);
});

test("points ledger loads on demand, filters and pages independently of membership history", async () => {
  const { page, requests } = userDetail({ userId: "ops", permissions: ["users.read", "users.points"] }, null, ({ url }) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get("limit"), "5");
    if (params.get("filter") === "income") return { balance: 8, entries: [] };
    if (params.get("before") === "3") return { balance: 8, entries: [
      { id: 2, delta: -10, theme: "new-year", balance: 0 }, { id: 1, delta: 10, source: "sign", balance: 10 },
    ] };
    return { balance: 8, hasMore: true, entries: [
      { id: 4, delta: -2, source: "admin", balance: 8, reason: "重复", operatorName: "甲" },
      { id: 3, delta: 10, source: "admin", balance: 10 },
    ] };
  });
  await page.onShow();
  assert.equal(page.data.pointsPanel, "");
  assert.ok(!requests.some(r => r.route.endsWith("/ledger")));
  await page.togglePoints(event({ panel: "ledger" }));
  assert.equal(page.data.points.balance, 8);
  assert.deepEqual(page.data.ledger.entries.map(e => e.label), ["管理员扣除", "管理员充值"]);
  assert.equal(page.data.ledger.entries[0].reason, "重复");
  const scrolled = [];
  wx.pageScrollTo = ({ selector }) => scrolled.push(selector);
  const next = page.turnLedger(event({ step: "next" }));
  assert.equal(page.data.loadingLedger, true);
  assert.equal(page.data.ledger.entries[0].id, 4);
  await next;
  assert.deepEqual(scrolled, ["#points-panel"]);
  assert.deepEqual(page.data.ledger.entries.map(e => e.label), ["兑换 · 喜羊迎春", "每日签到奖励"]);
  assert.equal(page.data.offset, 0);
  await page.turnLedger(event({ step: "prev" }));
  assert.equal(page.data.ledger.entries[0].id, 4);
  await page.filterLedger(event({ filter: "income" }));
  assert.deepEqual(page.data.ledgerPages, [0]);
  assert.deepEqual(page.data.ledger.entries, []);
  await page.togglePoints(event({ panel: "ledger" }));
  assert.equal(page.data.pointsPanel, "");
});

test("ledger failure can retry inline and losing points permission clears private records", async () => {
  const session = { userId: "ops", permissions: ["users.read", "users.points"] };
  let failed = false;
  const { page } = userDetail(session, null, () => {
    if (!failed) {
      failed = true;
      throw new Error("offline");
    }
    return { entries: [{ id: 1, source: "admin", reason: "内部备注", delta: 12 }], balance: 12 };
  });
  await page.onShow();
  await page.togglePoints(event({ panel: "ledger" }));
  assert.equal(page.data.ledger, null);
  assert.equal(page.data.ready, true);
  await page.retryLedger();
  assert.equal(page.data.ledger.entries[0].reason, "内部备注");
  session.permissions = ["users.read"];
  await page.onPullDownRefresh();
  assert.equal(page.data.pointsPanel, "");
  assert.equal(page.data.ledger, null);
  assert.equal(page.data.points, null);
});

test("互动道具权限、上架计数、差异确认和价格提交", async () => {
  const cfg = { revision:2, settings:{cooldownMs:800,burstWindowSec:5,burstLimit:3},
    items:[{id:"tomato",name:"砸番茄",enabled:true,unlockPrice:0,usePrice:1,sortOrder:1}] };
  const env = harness({
    "GET /mini-admin/session":{owner:false,permissions:["props.manage"]},
    "GET /mini-admin/summary":{summary:{propsEnabledCount:7,propsTotalCount:8}},
    "GET /mini-admin/props":cfg,
    "PUT /mini-admin/props":({data})=>{
      assert.equal(data.revision,2);
      assert.equal(data.items[0].usePrice,5);
      assert.equal(data.items[0].icon,undefined);
      assert.equal(data.settings.burstLimit,4);
      return {...data,revision:3,items:[{...cfg.items[0],usePrice:5}]};
    },
  });
  const work = createPage("workbench");await work.onShow();
  assert.deepEqual(work.data.modules.map(m=>[m.id,m.badge]),[["props","7/8 已上架"]]);
  work.openModule(event({id:"props"}));assert.equal(env.navigation[0],"/packages/admin/props/index");
  const page=createPage("props");await page.onShow();
  const tap = (action, data = {}) => page.tap(event({ action, ...data }));
  assert.equal(page.data.sections[0].rows[0].icon.src, "props-icons");
  tap("view");
  tap("price", { id: "tomato", key: "usePrice" });
  tap("quick", { value: 5 });
  tap("header");
  tap("frequency");
  page.editorInput(event({key:"burstLimit"},{value:"4"}));
  tap("apply");
  assert.ok(page.data.changed);
  tap("review");
  assert.deepEqual(page.data.review.map(g => g.key), ["burstLimit", "usePrice"]);
  tap("close");
  assert.ok(!env.requests.some(r=>r.method==="PUT"));
  tap("review");
  await tap("publish");
  assert.equal(page.data.changed,false);assert.equal(page.data.revision,3);
});

async function propDirectory(items) {
  const real = ["tomato", "cappuccino", "rose", "egg", "splash", "bomb", "cheers", "chicken"];
  const { item } = require("../utils/table-props");
  const config = {
    revision: 7, settings: { cooldownMs: 800, burstWindowSec: 5, burstLimit: 3 },
    items: items || Array.from({ length: 48 }, (_, i) => ({
      id: real[i] || "test-" + i, name: real[i] ? item(real[i]).name : "样例" + (i + 1),
      number: i + 1, groupName: i < 8 ? "经典互动" : "组" + Math.floor(i / 8),
      sortOrder: i + 1, enabled: i % 4 !== 3, unlockPrice: i % 2 ? 10 : 0, usePrice: i % 3,
    })),
  };
  const env = harness({
    "GET /mini-admin/session": { permissions: ["props.manage"] },
    "GET /mini-admin/props": config,
    "PUT /mini-admin/props": ({ data }) => {
      const after = { ...data, revision: 8, items: data.items.map(p => ({
        ...config.items.find(original => original.id === p.id), ...p,
      })) };
      return { ...after, changes: [{ before: config, after, at: 1700000000000, operatorId: accountId }] };
    },
  });
  const page = createPage("props");
  await page.onShow();
  return { page, env, config, data: page.data, tap: (action, fields) => page.tap(event({ action, ...fields })),
    search: value => page.editSearch(event({}, { value })),
    input: (key, value) => page.editorInput(event({ key }, { value })) };
}

function fullPropCatalog() {
  const props = require("../utils/table-props");
  return props.ids.map(props.item).filter(p => !p.sticker).map((p, i) => ({
    id: p.id, name: p.name, number: i + 1, groupName: i < 8 ? "经典互动" : p.tag,
    sortOrder: i + 1, enabled: true, unlockPrice: 0, usePrice: p.id === "tap" ? 0 : 1,
  }));
}

test("互动道具完整目录保留固定编号，麻将组批量改价不影响牌桌和棋局", async () => {
  const items = fullPropCatalog();
  const { data, tap, search, input, env } = await propDirectory(items);
  assert.equal(data.count, 76);
  assert.ok(data.sections.every(s => s.rows.every(p => p.icon && !p.icon.sticker)));
  for (const [number, id, atlas] of [[50, "director", "atlas-e"], [59, "bricks", "atlas-e"],
    [63, "hotpot", "atlas-f"], [74, "bulb", "atlas-g"], [76, "tap", "atlas-g"]]) {
    search("#" + number);
    assert.equal(data.count, 1);
    const [row] = data.sections[0].rows;
    assert.deepEqual([row.id, row.icon.src, row.code], [id, atlas, String(number)]);
  }
  search("麻将");
  assert.equal(data.count, 9);
  tap("whole", { name: "麻将" });
  input("usePrice", "3");
  tap("apply");
  assert.equal(data.changeCount, 9);
  tap("review");
  await tap("publish");
  const sent = env.requests.find(r => r.method === "PUT").data.items;
  assert.deepEqual(ids(sent), ids(items));
  assert.deepEqual(ids(sent.filter(p => p.usePrice === 3)),
    ["clothes", "wind", "chili", "hotpot", "pig", "match", "flower", "mat", "basin"]);
  assert.equal(sent.find(p => p.id === "tap").usePrice, 0);
});

test("管理端能试看 18 组组合技，开关跟随草稿，棋局的叩指谢茶用功夫茶发起", async () => {
  const { data, tap, page, env } = await propDirectory(fullPropCatalog());
  tap("header");
  tap("combos");
  assert.equal(data.combos.length, 18);
  const tea = data.combos.find(pair => pair.first.id === "tea");
  assert.equal(tea.counter.id, "tap");
  assert.equal(tea.boardFirst, "功夫茶");
  for (const pair of data.combos) {
    tap("previewCombo", { id: pair.id });
    assert.equal(data.comboPreview.pair, pair.id);
    assert.equal(data.comboPreview.p.id, pair.first.id);
    assert.equal(data.comboPreview.trial, true);
    tap("stopCombo");
    assert.equal(data.comboPreview, null);
  }
  tap("close");
  tap("prop", { id: "gongfu" });
  assert.deepEqual(data.combos.map(pair => pair.first.id), ["gongfu"]);
  tap("previewCombo", { id: data.combos[0].id });
  assert.equal(data.comboPreview.p.id, "gongfu");
  page.onHide();
  assert.equal(data.comboPreview, null);
  await page.onShow();
  assert.equal(data.editor.single.id, "gongfu");
  tap("close");
  tap("prop", { id: "cheers" });
  assert.deepEqual(data.combos.map(pair => pair.first.id), ["cheers", "hotpot"]);
  page.switchState(event({}, { value: false }));
  assert.ok(data.combos.every(pair => !pair.enabled));
  tap("apply");
  tap("header");
  tap("combos");
  assert.equal(data.combos.filter(pair => pair.enabled).length, 16);
  assert.ok(env.requests.every(r => r.method === "GET"));
});

test("互动道具按分组展示，筛选后的整组设置只修改命中的道具", async () => {
  const { page, data, tap, input, search, config } = await propDirectory();
  assert.equal(data.sections.length, 6);
  assert.equal(data.sections[1].rows[0].icon, null);
  assert.deepEqual(data.tabs.map(t => t.count), [48, 36, 12, 0]);
  tap("groups");
  tap("collapse", { value: true });
  assert.ok(data.sections.every(s => s.closed));
  tap("fold", { name: "经典互动" });
  assert.equal(data.sections.filter(s => !s.closed).length, 1);
  tap("group", { name: "经典互动" });
  tap("fee", { value: 3 });
  tap("status", { value: 2 });
  assert.deepEqual(ids(data.sections[0].rows), ["egg", "chicken"]);
  tap("whole", { name: "经典互动" });
  assert.deepEqual(data.editor.ids, ["egg", "chicken"]);
  assert.equal(data.editor.pending, false);
  input("usePrice", "10001");
  tap("apply");
  assert.match(data.warning, /单次消耗/);
  assert.equal(data.changed, false);
  input("usePrice", "0");
  tap("editorState", { value: 1 });
  tap("apply");
  assert.equal(data.count, 0);
  assert.equal(data.changeCount, 3);
  assert.equal(data.items[7].unlockPrice, 10);
  assert.equal(data.items[7].usePrice, 0);
  assert.equal(data.items[5].usePrice, config.items[5].usePrice);
  tap("reset");
  tap("status", { value: 3 });
  assert.deepEqual(ids(data.sections[0].rows), ["egg", "chicken"]);
  tap("undo");
  assert.equal(data.changed, false);
  tap("reset");
  search("咖啡");
  assert.equal(data.sections[0].rows[0].id, "cappuccino");
  search("#01");
  assert.equal(data.count, 1);
  tap("prop", { id: "tomato" });
  page.editorFocus(event({ key: "unlockPrice" }));
  page.keyboardChange(event({}, { height: 260 }));
  assert.equal(data.formAnchor, "field-unlockPrice");
  tap("quick", { value: 20 });
  tap("apply");
  assert.equal(data.items[0].unlockPrice, 20);
  assert.equal(data.keyboard, 0);
});

test("互动道具跨组选择、移除、合并改价与分组，核对后按字段撤销并发布", async () => {
  const { page, data, tap, input, search, env } = await propDirectory();
  tap("batch");
  tap("whole", { name: "经典互动" });
  tap("group", { name: "组3" });
  search("26");
  tap("all");
  assert.equal(data.selected.length, 9);
  tap("selected");
  assert.equal(data.chosen.length, 9);
  tap("remove", { id: "chicken" });
  tap("close");
  tap("reset");
  tap("batchSet");
  assert.deepEqual(data.editor.summary, [{ name: "经典互动", count: 7 }, { name: "组3", count: 1 }]);
  page.chooseGroup(event({}, { value: String(data.editor.groups.length - 1) }));
  input("newName", "全部分组");
  tap("apply");
  assert.ok(data.warning);
  input("newName", "组3");
  tap("apply");
  assert.match(data.warning, /已存在/);
  input("newName", "礼物");
  input("usePrice", "5");
  tap("apply");
  assert.equal(data.mode, "browse");
  assert.equal(data.sections.find(s => s.name === "礼物").total, 8);
  assert.equal(data.items[3].enabled, false);
  assert.equal(data.items[7].groupName, "经典互动");
  assert.equal(data.changeCount, 16);
  tap("review");
  assert.ok(data.review.every(g => g.compact && !g.open));
  tap("expand", { key: "groupName" });
  assert.ok(data.review.find(g => g.key === "groupName").open);
  tap("revert", { id: "bomb", key: "groupName" });
  tap("revert", { key: "usePrice" });
  assert.equal(data.changeCount, 7);
  assert.equal(data.items[5].groupName, "经典互动");
  await tap("publish");
  const payload = env.requests.find(r => r.method === "PUT").data;
  assert.equal(payload.items.length, 48);
  assert.equal(payload.items.filter(p => p.groupName === "礼物").length, 7);
  assert.ok(payload.items.every(p => !("icon" in p || "number" in p || "picked" in p)));
  tap("history");
  assert.equal(data.history[0].lines.length, 7);
  assert.equal(data.history[0].lines[0].after, "礼物");
});

test("互动道具全局排序支持搜索定位、撤销与手柄拖动，编号固定", async () => {
  const { page, data, tap, search } = await propDirectory();
  tap("group", { name: "经典互动" });
  tap("sort");
  assert.equal(data.rows.length, 48);
  search("#48");
  assert.equal(data.rows[0].position, 48);
  tap("move", { id: "test-47" });
  page.typeTarget(event({}, { value: "0" }));
  tap("place");
  assert.ok(data.warning);
  tap("target", { value: 1 });
  tap("place");
  assert.equal(data.rows[0].position, 1);
  tap("finishSort");
  assert.equal(data.items[0].number, 48);
  assert.equal(data.items[0].sortOrder, 1);
  assert.equal(data.group, "经典互动");
  tap("undo");
  tap("sort");
  tap("shift", { id: "tomato", value: 1 });
  tap("cancel");
  assert.equal(data.items[0].id, "tomato");
  tap("sort");
  wx.createSelectorQuery = () => ({
    in() { return this; }, select() { return this; }, boundingClientRect() {},
    exec(done) { done([{ top: 200, bottom: 640 }, { height: 50 }]); },
  });
  page.dragStart({ ...event({ id: "tomato", index: 0 }), touches: [{ clientY: 260 }] });
  page.dragMove({ touches: [{ clientY: 361 }] });
  page.dragEnd();
  assert.equal(data.rows[2].id, "tomato");
  tap("finishSort");
  tap("reset");
  search("#01");
  assert.equal(data.count, 1);
  assert.equal(data.sections[0].rows[0].sortOrder, 3);
  tap("review");
  tap("revert", { key: "sortOrder" });
  assert.equal(data.items[0].id, "tomato");
  assert.equal(data.changed, false);
});

test("互动道具连续定价和版本冲突不会覆盖本地草稿，退出登录清空选择", async () => {
  const { page, data, tap, env, config } = await propDirectory();
  tap("view");
  tap("price", { id: "tomato", key: "usePrice" });
  page.typePrice(event({}, { value: "1.5" }));
  tap("step", { value: 1 });
  assert.equal(data.edit.id, "tomato");
  page.cancelPrice();
  assert.equal(data.changed, false);
  tap("price", { id: "tomato", key: "usePrice" });
  page.typePrice(event({}, { value: "8" }));
  page.keyboardChange(event({}, { height: 245 }));
  tap("step", { value: 1 });
  assert.equal(data.edit.id, "cappuccino");
  assert.equal(data.keyboard, 245);
  tap("quick", { value: 0 });
  assert.equal(data.keyboard, 0);
  page.switchState(event({ id: "cappuccino" }, { value: false }));
  assert.equal(data.changeCount, 3);
  config.revision++;
  await page.onShow();
  assert.equal(data.revision, 7);
  assert.equal(data.stale, true);
  assert.equal(data.rows[0].usePrice, 8);
  const first = tap("reload");
  env.confirm(false);
  await first;
  assert.equal(data.changed, true);
  const second = tap("reload");
  env.confirm();
  await second;
  assert.equal(data.changed, false);
  assert.equal(data.revision, 8);
  tap("batch");
  tap("all");
  assert.equal(data.selected.length, 48);
  env.setToken("");
  await page.onShow();
  assert.equal(data.denied, true);
  assert.deepEqual(data.selected, []);
  assert.deepEqual(data.items, []);
});

test("互动道具发布期间锁定编辑，服务端拒绝过期版本后取消刷新可继续核对", async () => {
  const { page, data, tap, env } = await propDirectory();
  tap("view");
  tap("price", { id: "rose", key: "usePrice" });
  tap("quick", { value: 10 });
  assert.equal(data.rows[2].edited.usePrice, true);
  tap("review");
  const requests = [];
  wx.request = options => requests.push(options);
  const publishing = tap("publish");
  tap("publish");
  tap("revert", { id: "rose", key: "usePrice" });
  assert.equal(requests.length, 1);
  assert.equal(data.busy, true);
  requests[0].success({ statusCode: 409, data: { error: "prop_config_changed" } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(data.stale, true);
  env.confirm(false);
  await publishing;
  assert.equal(data.busy, false);
  assert.equal(data.changed, true);
  tap("review");
  assert.equal(data.review[0].rows[0].after, "10积分");
  tap("revert", { id: "rose", key: "usePrice" });
  assert.equal(data.sheet, "");
  assert.equal(data.changed, false);
});

test("revoking the workbench cancels a pending admin request, clears the remembered view and ignores a late response", async () => {
  harness({
    "GET /mini-admin/session": { owner: true, permissions: [], userId: accountId },
    "GET /mini-admin/summary": { summary: { pendingFeedback: 3 } },
  });
  const page = createPage("workbench");
  await page.onShow();
  assert.ok(page.data.modules.length);
  page._entrySession = page.session;
  let pending, aborted = 0;
  wx.request = options => { pending = options; return { abort() { aborted++; } }; };
  const loading = page.onShow();
  const context = page.context(page.token);
  page.onAccessRevoked("hidden");
  page.onHide();
  assert.equal(aborted, 1);
  assert.equal(context.active(), false);
  assert.equal(page.session, null);
  assert.equal(page.data.ready, false);
  assert.deepEqual(page.data.modules, []);
  assert.deepEqual(page.remount().data.quickStats, []);
  pending.success({ statusCode: 200, data: { summary: { pendingFeedback: 100 } } });
  await loading;
  assert.deepEqual(page.data.quickStats, []);
  assert.equal(page.data.ready, false);
  await assert.rejects(context.api("/summary"));
});

test("workbench never restores a cache with more privileges than the new session", async () => {
  harness({
    "GET /mini-admin/session": { owner: true, permissions: [], userId: accountId },
    "GET /mini-admin/summary": { summary: { pendingFeedback: 3 } },
  });
  const page = createPage("workbench");
  await page.onShow();
  page._entrySession = { owner: false, permissions: ["feedback.manage"], userId: accountId };
  const refresh = page.onShow();
  assert.deepEqual(page.data.modules, []);
  assert.equal(page.data.ready, false);
  await refresh;
  assert.deepEqual(page.data.modules.map(item => item.id), ["feedback"]);
});

test("德州扑克只开了发现和最近使用时提示补选首页，发布入口后保留中右布局草稿", async () => {
  const homeLayout = { ids: ["three-card", "gomoku", "xiangqi", "holidays"], revision: 4 };
  const others = homeLayout.ids.map(id => entry(id, id));
  let holdem = entry("holdem", "德州扑克 · 好友对战", { visiblePlacements: ["discover", "recent"], revision: 21 });
  const env = harness({
    "GET /mini-admin/session": { userId: accountId, permissions: ["features.manage"] },
    "GET /mini-admin/features": () => ({ homeLayout, features: [...others, holdem] }),
    "PUT /mini-admin/features/holdem": ({ data }) => {
      holdem = { ...holdem, ...data, revision: 22 };
      return { feature: holdem };
    },
    "PUT /mini-admin/home-layout": ({ data }) => ({ homeLayout: { ...data, revision: 5 } }),
  });
  const layout = createPage("features", { layout: "1" });
  await layout.onShow();
  layout.changeLayout(event({ action: "slot", value: 2 }));
  layout.changeLayout(event({ action: "pick", value: "holdem" }));
  let message;
  const showModal = wx.showModal;
  wx.showModal = options => { message = options.content; showModal(options); };
  const cancel = layout.saveHomeLayout();
  env.confirm(false);
  await cancel;
  assert.match(message, /德州扑克.*已开启.*未勾选「首页」/);
  const [warning] = layout.data.layoutWarnings;
  assert.ok(message.includes(warning.message));
  assert.doesNotMatch(warning.message, /已关闭/);
  assert.ok(warning.canEdit);
  layout.openFeature(event({ id: warning.id }));
  assert.deepEqual(env.navigation, ["/packages/admin/feature/index?id=holdem&fromLayout=1"]);
  assert.ok(env.requests.every(r => r.method === "GET"));
  layout.onHide();

  const editor = createPage("feature", { id: "holdem", fromLayout: "1" });
  await editor.onShow();
  let returned = false;
  wx.navigateBack = () => { returned = true; };
  editor.togglePlacement(event({ id: "home" }));
  const cancelled = editor.publish();
  env.confirm(false);
  await cancelled;
  assert.equal(returned, false);
  assert.ok(env.requests.every(r => r.method === "GET"));
  const publish = editor.publish();
  env.confirm();
  await publish;
  assert.deepEqual(holdem.visiblePlacements, ["home", "discover", "recent"]);
  assert.ok(returned);
  await layout.onShow();
  assert.deepEqual(layout.data.layoutWarnings, []);
  assert.equal(layout.data.layoutEditor.slots[2], "holdem");
  assert.ok(layout.data.layoutDirty);
  assert.deepEqual(env.requests.filter(r => r.method === "PUT").map(r => r.route), ["PUT /mini-admin/features/holdem"]);
  const save = layout.saveHomeLayout();
  env.confirm();
  await save;
  assert.deepEqual(env.requests.at(-1).data, { ids: ["three-card", "gomoku", "holdem", "holidays"], revision: 4 });
});

test("布局提示和保存确认区分关闭、缺少发现或首页位置和受限入口", async () => {
  const homeLayout = { ids: ["holdem", "gift-ledger", "gomoku", "party"], revision: 1 };
  const features = [
    entry("holdem", "德州扑克", { enabled: false }),
    entry("gift-ledger", "人情簿", { placements: ["discover", "recent"], visiblePlacements: ["recent"] }),
    entry("gomoku", "五子棋", { audience: "signed_in", maintenance: true }),
    entry("party", "聚会决定器", { visiblePlacements: ["discover", "recent"] }),
  ];
  harness({
    "GET /mini-admin/session": { permissions: ["features.manage"] },
    "GET /mini-admin/features": { features, homeLayout },
  });
  const page = createPage("features", { layout: "1" });
  await page.onShow();
  page.changeLayout(event({ action: "pick", value: "party" }));
  let message;
  wx.showModal = options => { message = options.content; options.success({ confirm: false }); };
  await page.saveHomeLayout();
  assert.match(message, /德州扑克.*入口已关闭/);
  assert.match(message, /人情簿.*未勾选「发现」/);
  assert.match(message, /五子棋.*已登录.*维护/);
  assert.match(message, /聚会决定器.*未勾选「首页」/);
  assert.deepEqual(ids(page.data.layoutWarnings), ["party", "gift-ledger", "gomoku", "holdem"]);
  page.changeLayout(event({ action: "pick", value: "sichuan" }));
  const missing = page.data.layoutWarnings.find(item => item.id === "sichuan");
  assert.doesNotMatch(missing.message, /入口已关闭/);
  assert.equal(missing.canEdit, false);
});

test("单项调位返回时刷新开放对象提示，保留已选的目标位置", async () => {
  const homeLayout = { ids: ["gomoku", "xiangqi"], revision: 3 };
  const holdem = entry("holdem", "德州扑克", { audience: "svip" });
  harness({
    "GET /mini-admin/session": { permissions: ["features.manage"] },
    "GET /mini-admin/features": { features: [holdem], homeLayout },
  });
  const page = createPage("features", { layout: "1", focus: "holdem" });
  await page.onShow();
  assert.deepEqual(ids(page.data.layoutWarnings), ["holdem"]);
  assert.match(page.data.layoutWarnings[0].message, /仅 SVIP/);
  assert.doesNotMatch(page.data.layoutWarnings[0].message, /仅向仅/);
  page.changeLayout(event({ action: "slot", value: 2 }));
  page.onHide();
  holdem.audience = "all";
  await page.onShow();
  assert.deepEqual(page.data.layoutWarnings, []);
  assert.equal(page.data.focusSlot, 2);
});

test("可从入口管理和单项设置编辑首页，换位需确认，保存与功能开关独立", async () => {
  let homeLayout = { ids: ["three-card", "gomoku", "xiangqi", "holidays"], revision: 3 };
  const features = homeLayout.ids.map(id => entry(id, id));
  const { page, env } = await featureList(features, {
    "GET /mini-admin/features": () => ({ features, homeLayout }),
    "PUT /mini-admin/home-layout": ({ data }) => {
      assert.equal(data.revision, homeLayout.revision);
      homeLayout = { ids: data.ids, revision: data.revision + 1 };
      return { homeLayout };
    },
  });
  page.openHomeLayout(event());
  assert.equal(env.navigation[0], "/packages/admin/features/index?layout=1");
  page.openSettings(event({ id: "gomoku" }));
  assert.equal(page.data.homePosition, "中左");
  page.openHomeLayout(event({ id: "gomoku" }));
  assert.equal(env.navigation[1], "/packages/admin/features/index?layout=1&focus=gomoku");
  const single = createPage("features", { layout: "1", focus: "gomoku" });
  await single.onShow();
  assert.equal(single.data.focusSlot, 1);
  single.changeLayout(event({ action: "slot", value: 0 }));
  assert.match(single.data.focusNote, /互换/);
  single.applyHomePosition();
  assert.deepEqual(single.data.layoutEditor.ids, ["gomoku", "threeCard", "xiangqi", "holidays"]);
  const cancelled = single.saveHomeLayout();
  env.confirm(false);
  await cancelled;
  assert.equal(homeLayout.revision, 3);
  const pending = single.saveHomeLayout();
  env.confirm();
  await pending;
  assert.deepEqual(homeLayout, { ids: ["gomoku", "three-card", "xiangqi", "holidays"], revision: 4 });
  assert.equal(single.data.layoutDirty, false);
  assert.equal(env.requests.filter(r => r.method === "PUT").length, 1);
  await page.onShow();
  assert.equal(page.data.homePosition, "上方");
  const layout = createPage("features", { layout: "1" });
  await layout.onShow();
  layout.changeLayout(event({ action: "count", value: 2 }));
  homeLayout = { ids: ["zombie"], revision: 5 };
  await layout.onPullDownRefresh();
  assert.ok(layout.data.layoutConflict);
  assert.deepEqual(layout.data.layoutEditor.ids, ["threeCard", "xiangqi"]);
  layout.resetHomeLayout();
  assert.deepEqual(layout.data.layoutEditor.ids, ["zombie"]);
  assert.equal(layout.data.layoutConflict, false);
  const last = createPage("features", { layout: "1", focus: "zombie" });
  await last.onShow();
  last.changeLayout(event({ action: "slot", value: -1 }));
  assert.equal(last.data.focusDisabled, true);
});

test("主题管理与默认主题、微信收款独立授权，返回工作台刷新上架数量", async () => {
  const session = { userId: accountId, permissions: ["themes.manage"] };
  const summary = { themesEnabledCount: 35, themesTotalCount: 35 };
  const env = harness({
    "GET /mini-admin/session": session,
    "GET /mini-admin/summary": { summary },
  });
  const work = createPage("workbench");
  await work.onShow();
  assert.deepEqual(work.data.modules.map(m => [m.id, m.title, m.badge]), [["themes", "主题管理", "35/35 已上架"]]);
  work.openModule(event({ id: "theme" }));
  work.openModule(event({ id: "xpay" }));
  work.openModule(event({ id: "themes" }));
  assert.deepEqual(env.navigation, ["/packages/admin/themes/index"]);
  work.onHide();
  summary.themesEnabledCount = 0;
  await work.onShow();
  assert.equal(work.data.modules[0].badge, "0/35 已上架");
  work.onHide();
  session.permissions = ["features.manage"];
  await work.onShow();
  work.openModule(event({ id: "themes" }));
  assert.equal(env.navigation.length, 1);
  assert.equal(work.data.modules.some(m => m.id === "themes"), false);
});
