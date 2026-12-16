require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const prefs = require("../utils/ui-motion");
const haptics = require("../utils/haptics");

function setup(t, storage = {}) {
  const calls = [], notices = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key,value) => { storage[key] = value; },
    vibrateShort: ({type}) => calls.push(type),
    showToast: ({title}) => notices.push(title),
  };
  t.after(() => { delete global.wx; delete global.Page; });
  return { calls, notices };
}

test("legacy device settings are respected without overwriting local poker options", t => {
  const storage = { funboxMahjongReducedMotionV1: true, funboxPokerFeedback: { potMotion: false, vibrate: false } };
  setup(t,storage);
  assert.deepEqual(prefs.getInteractionPreferences(),{motion:"light",haptics:false,turnReminder:false,celebration:true});
  assert.equal(prefs.motionClass(),"motion-reduced motion-light");
  prefs.setReduceMotionEnabled(false);
  assert.equal(prefs.shouldCelebrate(),true);
  assert.equal(storage.funboxPokerFeedback.potMotion,false);
  assert.equal(prefs.getInteractionPreferences().haptics,false);
  prefs.setInteractionPreferences({motion:"off",haptics:true});
  assert.equal(prefs.motionClass(),"motion-reduced motion-off");
  assert.equal(prefs.shouldCelebrate(),false);
  assert.equal(prefs.setInteractionPreferences({motion:"invalid",turnReminder:"yes"}).motion,"off");
});

test("operation, turn reminder and celebration choices are independent", t => {
  const { calls } = setup(t);
  prefs.setInteractionPreferences({ motion: "full", haptics:false, turnReminder:true, celebration:false });
  haptics.tapLight();
  haptics.notifySuccess();
  haptics.remindTurn();
  assert.deepEqual(calls, ["light"]);
  assert.equal(prefs.shouldCelebrate(),false);
  prefs.setInteractionPreferences({motion:"off", haptics:true, turnReminder:false});
  haptics.remindTurn();
  haptics.tapMedium();
  assert.deepEqual(calls, ["light","medium"]);
});

test("guest settings page persists changes immediately and stays truthful when storage fails", t => {
  const {notices} = setup(t);
  let page;
  global.Page = def => {page = {...def,data:{...def.data},setData(patch){Object.assign(this.data,patch);}};};
  require("../pages/interaction-settings/index");
  page.onShow();
  page.selectLevel({currentTarget:{dataset:{id:"light"}}});
  page.toggleOption({currentTarget:{dataset:{id:"haptics"}},detail:{value:false}});
  page.onShow();
  assert.equal(page.data.selected,1);
  assert.equal(page.data.prefs.haptics,false);
  wx.setStorageSync = () => { throw new Error("storage full"); };
  page.selectLevel({currentTarget:{dataset:{id:"off"}}});
  assert.equal(page.data.selected,1);
  assert.match(notices[0],/未保存/);
});
