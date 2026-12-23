require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { acceptPageFeatures, invalidateFeatureEntries } = require("../utils/feature-entries");
const { assetUrl } = require("../utils/online-assets");

let definition;
global.Page = (page) => { definition = page; };
require("../pages/score/poker/index");

test("记分页首屏说明线下发牌，创建和加入共用在线对战入口", () => {
  const intro = require("../utils/template-defaults")["score.poker"].blocks.find(block => block.type === "intro");
  assert.equal(intro.title, "线下炸金花记分");
  assert.equal(intro.subtitle, "自己发牌，手机记分，散场自动结算。");
  const wxml = fs.readFileSync(path.resolve(__dirname, "../pages/score/poker/index.wxml"), "utf8");
  const header = wxml.split('src="/templates/score-entry-tabs.wxml"')[0];
  const link = header.match(/<button [^>]*bindtap="openBattle"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert.ok(link?.includes('wx:if="{{showBattleEntry}}"'));
  assert.match(link, /想直接在手机上玩？[\s\S]*去在线对战 ›/);
  const key = link.match(/<fb-asset [^>]*src="([^"]+)"/)?.[1];
  assert.equal(key, "points/battle-cards.png");
  assert.ok(assetUrl(key).startsWith("https://xwhub.cn/miniprogram/points/battle-cards."));
});

test("记分页跟随首页对战权限，维护、隐藏、权限撤回和离页后不能跳转", t => {
  const routes = [];
  global.wx = {
    getStorageSync: () => "",
    setStorageSync() {},
    navigateTo: ({ url }) => routes.push(url),
  };
  const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  t.after(() => {
    page.onUnload();
    invalidateFeatureEntries(null, false);
    delete global.wx;
  });
  function update(patch = {}) {
    const base = { enabled: true, maintenance: false, audience: "all", visiblePlacements: ["home"] };
    acceptPageFeatures("", { viewerRole: "", features: [
      { ...base, id: "poker" }, { ...base, id: "three-card", ...patch },
      { ...base, id: "room-join", visiblePlacements: ["score"] },
    ] });
  }
  assert.equal(page.data.showBattleEntry, false);
  update();
  page.onShow();
  assert.equal(page.data.showBattleEntry, true);
  for (const patch of [{ maintenance: true }, { enabled: false }, { visiblePlacements: ["discover"] }, { audience: "signed_in" }]) {
    update(patch);
    assert.equal(page.data.showBattleEntry, false);
    page.openBattle();
    update();
    assert.equal(page.data.showBattleEntry, true);
  }
  invalidateFeatureEntries("three-card", false);
  assert.equal(page.data.showBattleEntry, false);
  page.openBattle();
  assert.equal(page.data.roomJoinEntry, "visible");
  page.onHide();
  update();
  page.openBattle();
  assert.deepEqual(routes, []);
  page.onShow();
  page.openBattle();
  assert.deepEqual(routes, ["/packages/three-card/table/index?from=home"]);
});

test("poker create page uses the agreed defaults and has no player cap field", () => {
  assert.equal(definition.data.maxPlayers, undefined);
  assert.equal(definition.data.rate, undefined);
  assert.equal(definition.data.antePoints, "1");
  assert.equal(definition.data.maxBetPoints, "10");
  assert.equal(definition.data.compareThreshold, undefined);
  assert.equal(definition.data.baoziBonusPoints, "10");
  assert.equal(definition.data.shunjinBonusPoints, "5");
});

test("poker preset follows confirmed rules and stays selected on invalid or cancelled edits", () => {
  const page = { ...definition, data: { ...definition.data }, setData(patch) { Object.assign(this.data, patch); } };
  const open = field => page.beginInlineEdit({ currentTarget: { dataset: { field } } });
  const confirm = value => page.saveCreateValue({ detail: { value } });
  page.applyRulePreset({ currentTarget: { dataset: { preset: "high" } } });
  open("maxBetPoints");
  confirm("1");
  assert.equal(page.data.editingField, "maxBetPoints");
  assert.equal(page.data.maxBetPoints, "20");
  page.endInlineEdit({ currentTarget: { dataset: {} } });
  assert.equal(page.data.activePreset, "high");
  open("antePoints");
  confirm("3");
  assert.equal(page.data.activePreset, "");
  assert.equal(page.buildCreateInput().zhaJinHuaSettings.antePoints, 3);
  open("antePoints");
  confirm("2");
  assert.equal(page.data.activePreset, "high");
  open("baoziBonusPoints");
  confirm("0");
  assert.equal(page.data.activePreset, "");
  assert.equal(page.buildCreateInput().zhaJinHuaSettings.baoziBonusPoints, 0);
});

test("poker create page submits an unlimited-player V2 room", () => {
  const page = { data: { ...definition.data, roomName: "老友局", hostNickname: "甲" } };
  const input = definition.buildCreateInput.call(page);
  assert.equal(input.maxPlayers, 0);
  assert.equal(input.centsPerPoint, undefined);
  assert.deepEqual(input.zhaJinHuaSettings, {
    rulesVersion: 2,
    antePoints: 1,
    maxBetPoints: 10,
    baoziBonusPoints: 10,
    shunjinBonusPoints: 5,
  });
});
