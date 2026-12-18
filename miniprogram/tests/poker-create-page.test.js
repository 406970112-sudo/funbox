require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");

let definition;
global.Page = (page) => { definition = page; };
require("../pages/score/poker/index");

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
