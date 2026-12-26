require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { WHEEL_PRESETS } = require("../packages/discover/utils/party-logic");

let definition;
global.Page = page => { definition = page; };
require("../packages/discover/party/index");
delete global.Page;

const legacyKey = "funbox.party.wheel.custom.v1";
const libraryKey = "funbox.party.wheels.v2";
const tap = dataset => ({ currentTarget: { dataset } });
const input = (page, index, value) => page.editWheelText({ ...tap({ index }), detail: { value } });

function mount(t, storage = {}) {
  global.wx = {
    getStorageSync: key => key === "funboxInteractionPreferencesV1"
      ? { motion: "light", haptics: false } : structuredClone(storage[key]),
    setStorageSync: (key, value) => { storage[key] = structuredClone(value); },
  };
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    setData(patch, callback) {
      for (const [key, value] of Object.entries(patch)) {
        const path = key.match(/\w+/g);
        const field = path.pop();
        path.reduce((obj, part) => obj[part], this.data)[field] = value;
      }
      if (callback) callback();
    },
  };
  t.after(() => { page.onUnload(); delete global.wx; });
  page.onLoad();
  page.onShow();
  page.switchTab(tap({ index: 1 }));
  return page;
}

test("legacy items load as a custom wheel and a rename survives the next visit", t => {
  const storage = { [legacyKey]: ["爬山", "逛展", "爬山"] };
  const page = mount(t, storage);
  assert.equal(page.data.wheelTitle, "我的转盘");
  assert.deepEqual(page.data.wheelItems, ["爬山", "逛展"]);
  page.editWheel();
  input(page, -1, " 周末活动 ");
  page.saveWheel();
  const next = mount(t, storage);
  assert.equal(next.data.wheelTitle, "周末活动");
  assert.deepEqual(next.data.wheelItems, ["爬山", "逛展"]);
  next.showPresets();
  assert.equal(next.data.wheels.length, 4);
});

test("new wheels validate names and options, keep drafts on cancelled deletion and copy independently", t => {
  const page = mount(t);
  page.showPresets();
  page.editWheel(tap({ action: "new" }));
  input(page, -1, "饮品");
  input(page, 0, "茶");
  input(page, 1, " 茶 ");
  page.saveWheel();
  assert.match(page.data.sheetError, /重复/);
  input(page, 1, "咖啡");
  input(page, -1, WHEEL_PRESETS.food.label);
  page.saveWheel();
  assert.match(page.data.sheetError, /同名/);
  input(page, -1, "饮品");
  page.saveWheel();
  assert.deepEqual(page.data.wheelItems, ["茶", "咖啡"]);
  const original = page.data.wheelIndex;
  page.editWheel();
  page.addField();
  input(page, 2, "牛奶");
  page.confirmDeleteWheel();
  assert.equal(page.data.sheet, "deleteWheel");
  page.closeSheet();
  assert.equal(page.data.sheet, "wheel");
  assert.equal(page.data.draftItems[2].value, "牛奶");
  page.saveWheel(tap({ action: "copy" }));
  assert.equal(page.data.wheelTitle, "饮品·副本");
  assert.deepEqual(page.data.wheelItems, ["茶", "咖啡", "牛奶"]);
  page.showPresets();
  page.chooseWheel(tap({ index: original }));
  assert.deepEqual(page.data.wheelItems, ["茶", "咖啡"]);
});

test("the editor caps each wheel at 12 options and the library at six custom wheels", t => {
  const page = mount(t);
  page.editWheel();
  for (let i = 0; i < 13; i++) page.addField();
  assert.equal(page.data.draftItems.length, 12);
  page.closeSheet();
  for (let i = 0; i < 6; i++) {
    page.editWheel();
    input(page, -1, "转盘" + i);
    page.saveWheel(tap({ action: "copy" }));
  }
  page.showPresets();
  assert.equal(page.data.canAddWheel, false);
  assert.equal(page.data.wheels.length, 9);
  page.closeSheet();
  page.editWheel();
  page.saveWheel(tap({ action: "copy" }));
  assert.match(page.data.sheetError, /最多/);
  page.confirmDeleteWheel();
  page.deleteWheel();
  page.showPresets();
  assert.equal(page.data.canAddWheel, true);
  assert.equal(page.data.wheels.length, 8);
});

test("restoring a preset resets both its edited title and its options when saved", t => {
  const page = mount(t);
  page.editWheel();
  input(page, -1, "晚饭");
  input(page, 0, "水饺");
  page.saveWheel();
  assert.equal(page.data.wheelItems[0], "水饺");
  page.editWheel();
  page.restorePreset();
  page.saveWheel();
  assert.equal(page.data.wheelTitle, WHEEL_PRESETS.food.label);
  assert.deepEqual(page.data.wheelItems, WHEEL_PRESETS.food.items);
});

test("reduced motion lands on the pointer and removing a hit immediately respins without persisting exclusions", t => {
  const options = ["甲", "乙", "丙"];
  const storage = { [legacyKey]: options };
  const page = mount(t, storage);
  page.editWheel();
  page.saveWheel();
  t.mock.method(Math, "random", () => 0.5);
  page.spinWheel();
  assert.equal(page.data.wheelSpinning, false);
  assert.equal(page.data.wheelResult, "乙");
  assert.equal(page.data.wheelAngle % 360, 240);
  page.removeLastHit();
  assert.deepEqual(page.data.wheelItems, ["甲", "丙"]);
  assert.equal(page.data.wheelResult, "丙");
  assert.equal(page.data.wheelAngle % 360, 180);
  page.removeLastHit();
  assert.equal(page.data.omitCount, 1);
  page.editWheel();
  assert.equal(page.data.draftItems[1].excluded, true);
  input(page, -1, "出场顺序");
  page.saveWheel();
  assert.deepEqual(storage[libraryKey].wheels[page.data.wheelIndex].items, options);
  assert.equal(page.data.omitCount, 1);
  page.resetWheel();
  assert.deepEqual(page.data.wheelItems, options);
  assert.equal(page.data.omitCount, 0);
  assert.equal(page.data.wheelResult, "");
  assert.equal(page.data.lastHitIndex, -1);
});
