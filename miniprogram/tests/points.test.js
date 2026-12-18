require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const theme = require("../utils/theme");
let controller;
global.Page = value => { controller = value; };
require("../packages/points/index");
delete global.Page;

test("points artwork uses packaged PNG files with static paths on iOS", () => {
  const root = path.join(__dirname, "..");
  const template = fs.readFileSync(path.join(root, "packages/points/index.wxml"), "utf8");
  const folder = "packages/points/art";
  const { packOptions } = require("../project.config.json");
  assert.ok(packOptions.include.some(rule => rule.type === "folder" && rule.value === folder));
  assert.doesNotMatch(template, /\.webp|src="[^"]*art\/\{\{/);
  for (const name of ["box", "coin", "gift", "bags"]) {
    const file = folder + "/" + name + ".png";
    assert.ok(template.includes('src="/' + file + '"'), file);
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a", file);
  }
});

function setup(t, platform = "android") {
  const storage = {accessToken:"A"};
  const wallet = {balance:10, signed:false, days:1, reward:10, history:[], owned:[]};
  const calls = [];
  global.wx = {
    getStorageSync: key => storage[key],
    setStorageSync: (key,value) => { storage[key] = value; },
    getDeviceInfo: () => ({ platform }),
    setNavigationBarTitle() {}, showToast() {},
    showModal: o => o.success?.({confirm:true}),
    login: o => o.success({code:"new"}),
    requestVirtualPayment(o) { calls.push("cash");o.success(); },
    request(o) {
      const route = o.url.split("/miniprogram/")[1];
      calls.push(route);
      let data = {wallet, cashThemes:["qixi","role-giyu"]};
      if (route === "theme") data = {theme:{defaultTheme:"default", revision:1}, themeUserId:"u", ownedThemeIds:wallet.owned};
      if (route === "points/sign") {
        data.signReward = wallet.signed ? 0 : wallet.reward;
        wallet.signed = true;
        wallet.balance += data.signReward;
      }
      if (route === "points/pay/order") data = {outTradeNo:"unique", payData:{signData:"original"}};
      if (route === "points/pay/query") data = {status:"closed"};
      if (route === "points/redeem") {
        wallet.owned.push(o.data.theme);
        wallet.balance -= 10;
      }
      o.success({statusCode:200, data});
    },
  };
  theme.resetThemeMemoryForTest();
  t.after(()=>{ delete global.wx;theme.resetThemeMemoryForTest(); });
  const page = { ...controller, data:{...controller.data}, setData(update) { Object.assign(this.data,update); } };
  return {page,storage,calls,wallet};
}
const tap = id => ({currentTarget:{dataset:{id}}});
test("iOS can display all store and owned cards with just the points package and main package", async t => {
  const { page, wallet } = setup(t, "ios");
  page.onLoad({ view: "store" });
  await page.onShow();
  const festivals = page.data.list;
  page.filter(tap("roles"));
  const cards = [...festivals, ...page.data.list];
  assert.equal(new Set(cards.map(c => c.coverSrc)).size, 35);
  for (const card of cards) {
    assert.equal(card.coverSrc, "/packages/points/art/themes/" + card.id + ".jpg");
    assert.ok(fs.existsSync(path.join(__dirname, "..", card.coverSrc)));
    if (card.id !== "new-year") {
      assert.match(card.src, /^\/assets\/(roles|festivals)\//);
      assert.ok(fs.existsSync(path.join(__dirname, "..", card.src)));
    }
    assert.equal(card.cash, false);
  }
  wallet.owned = cards.map(c => c.id);
  page.onLoad({ view: "owned" });
  await page.onShow();
  assert.deepEqual(page.data.list.map(c => c.coverSrc), cards.map(c => c.coverSrc));
});

test("holiday purchase is optional; role prices never include money; tools are empty", async t=>{
  const {page} = setup(t);
  page.onLoad({view:"store"});
  await page.onShow();
  assert.equal(page.data.list.length,18);
  assert.ok(page.data.list.every(x => x.price===10));
  assert.deepEqual(page.data.list.filter(x=>x.cash).map(x=>x.id),["qixi"]);
  page.filter(tap("roles"));
  assert.equal(page.data.list.length,17);
  assert.ok(page.data.list.every(x=>!x.cash && x.price===50));
  page.filter(tap("tools"));
  assert.deepEqual(page.data.list,[]);
});
test("no 10-fen Apple checkout; points acquired by an account cannot transfer to the next login", async t=>{
  const {page,storage,calls} = setup(t,"ios");
  page.onLoad({view:"detail",id:"qixi"});
  await page.onShow();
  page.selectMethod(tap("cash"));
  assert.equal(page.data.method,"points");
  await page.purchase();
  assert.equal(page.data.wallet.balance,0);
  assert.equal(theme.getUserThemeChoice(),"qixi");
  assert.equal(theme.setUserThemeChoice("role-giyu"),"qixi");
  storage.accessToken = "B";
  assert.equal(theme.getUserThemeChoice(),"auto");
  assert.ok(!calls.includes("cash"));
});
test("client success cannot issue an entitlement before server verification",async t=>{
  const {page,calls} = setup(t);
  page.onLoad({view:"detail",id:"qixi"});
  await page.onShow();
  page.selectMethod(tap("cash"));
  await Promise.all([page.purchase(),page.purchase()]);
  assert.deepEqual(calls,["points","points/pay/order","cash","points/pay/query"]);
  assert.equal(page.data.item.owned,false);
  assert.equal(page.data.wallet.balance,10);
});

test("detail trial lasts exactly one minute without paying or changing the owned preference", async t => {
  const { page, wallet, storage, calls } = setup(t);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  wallet.owned.push("qixi");
  await theme.refreshServerTheme();
  theme.setUserThemeChoice("qixi");
  let home;
  wx.switchTab = ({ url }) => { home = url; };
  page.onLoad({ view: "detail", id: "role-tanjiro" });
  await page.onShow();
  const states = [];
  theme.watchTheme(state => states.push(state.effectiveTheme), { refresh: false });
  page.tryTheme();
  assert.equal(home, "/pages/index/index");
  assert.equal(page.data.trying, true);
  assert.equal(theme.getUserThemeChoice(), "qixi");
  assert.equal(theme.setUserThemeChoice("role-tanjiro"), "qixi");
  assert.equal(storage[theme.USER_THEME_KEY + ":u"], "qixi");
  assert.deepEqual(wallet.owned, ["qixi"]);
  assert.deepEqual(calls, ["theme", "points"]);
  t.mock.timers.tick(59999);
  assert.equal(theme.startThemeTrial("role-tanjiro"), false);
  assert.equal(theme.getThemeState().roleTheme.key, "tanjiro");
  t.mock.timers.tick(1);
  assert.equal(page.data.trying, false);
  assert.deepEqual(states, ["qixi", "role-tanjiro", "qixi"]);
  page.onUnload();
});

test("redeeming and applying during a trial keeps the confirmed theme past expiry", async t => {
  const { page, wallet } = setup(t);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  page.onLoad({ view: "detail", id: "qixi" });
  await page.onShow();
  theme.setUserThemeChoice("winter");
  theme.startThemeTrial("qixi");
  assert.equal(page.data.active, false);
  await page.purchase();
  assert.equal(page.data.active, true);
  assert.equal(wallet.balance, 0);
  assert.equal(theme.getThemeState().trialId, "");
  t.mock.timers.tick(61000);
  assert.equal(theme.getThemeState().effectiveTheme, "qixi");
  assert.equal(theme.startThemeTrial("qixi"), false);
  page.onUnload();
});

test("replacement, manual choice, background expiry and logout cannot leave a stale trial", t => {
  const { storage } = setup(t);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const states = [];
  theme.watchTheme(state => states.push(state.effectiveTheme), { refresh: false });
  assert.equal(theme.startThemeTrial("unknown"), false);
  assert.equal(theme.startThemeTrial("default"), false);
  theme.setUserThemeChoice("winter");
  theme.startThemeTrial("new-year");
  t.mock.timers.tick(30000);
  theme.startThemeTrial("role-giyu");
  t.mock.timers.tick(30000);
  assert.equal(states.at(-1), "role-giyu");
  t.mock.timers.tick(30000);
  assert.equal(states.at(-1), "winter");
  theme.startThemeTrial("qixi");
  theme.setUserThemeChoice("default");
  const count = states.length;
  t.mock.timers.tick(61000);
  assert.equal(states.length, count);
  assert.equal(states.at(-1), "default");
  theme.setUserThemeChoice("auto");
  theme.startThemeTrial("role-tanjiro");
  theme.setServerThemeCache({ defaultTheme: "lantern", revision: 2 });
  assert.equal(states.at(-1), "role-tanjiro");
  t.mock.timers.setTime(Date.now() + 65000);
  assert.equal(theme.getThemeState().trialId, "");
  theme.checkThemeTrial();
  assert.equal(states.at(-1), "lantern");
  theme.startThemeTrial("qixi");
  storage.accessToken = "B";
  assert.equal(theme.getThemeState().trialId, "");
  theme.resetThemeAccess();
  assert.equal(states.at(-1), "lantern");
  assert.equal(theme.getThemeChoices().includes("qixi"), false);
});

test("points history distinguishes credits, deductions and daily rewards", async t => {
  const { page, wallet } = setup(t);
  wallet.history = [{ delta: 10, source: "admin" }, { delta: -10, source: "admin" }, { delta: 10 }];
  page.onLoad({ view: "history" });
  await page.onShow();
  assert.deepEqual(page.data.history.map(h => h.label), ["管理员充值", "管理员扣除", "每日签到奖励"]);
});

test("sign-in toast excludes top-ups received since opening the wallet", async t => {
  const { page, wallet } = setup(t);
  let message;
  wx.showToast = ({ title }) => { message = title; };
  page.onLoad({});
  await page.onShow();
  page.data.wallet = { ...wallet };
  wallet.balance += 50;
  await page.sign();
  assert.equal(message, "签到成功，+10 积分");
  assert.equal(page.data.wallet.balance, 70);
});
