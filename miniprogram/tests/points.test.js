require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");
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
  for (const name of ["box", "coin", "gift", "bags", "signed", "spark"]) {
    const file = folder + "/" + name + ".png";
    assert.ok(template.includes('src="/' + file + '"'), file);
    assert.ok(!packOptions.ignore.some(rule => rule.value === file || file.startsWith(rule.value + "/")));
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a", file);
  }
});

test("signed tiles have a blue medal, visible white check and golden highlights on the pale background", () => {
  function pixels(name, matches) {
    const { data, width, height } = PNG.sync.read(fs.readFileSync(path.join(__dirname, "../packages/points/art", name + ".png")));
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (matches(data[i], data[i+1], data[i+2], data[i+3])) count++;
    }
    return count / (width * height);
  }
  assert.ok(pixels("signed", (r,g,b,a) => a > 240 && b - r > 100 && b > g) > .35);
  assert.ok(pixels("signed", (r,g,b,a) => a > 240 && Math.min(r,g,b) > 225) > .06);
  assert.ok(pixels("signed", (r,g,b,a) => a < 10) > .2);
  assert.ok(pixels("spark", (r,g,b,a) => a > 240 && r > 235 && g > 135 && b < 120) > .15);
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
        if (!wallet.signed) wallet.days++;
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

test("automatic add rewards refresh balance and recent history, including during another action", async t => {
  const { page, wallet, calls } = setup(t);
  page.onLoad({});
  await page.onShow();
  wallet.balance += 500;
  wallet.history = [{ delta: 500, source: "add-guide" }];
  await page.run(async () => {
    page.onGuideAwarded();
    assert.equal(calls.filter(route => route === "points").length, 1);
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.filter(route => route === "points").length, 2);
  assert.equal(page.data.wallet.balance, 510);
  assert.equal(page.data.recent[0].label, "添加到「我的小程序」");
  assert.equal(page.data.signGain, 0);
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

function mockFlight(t, day = 3) {
  const ctx = setup(t, "ios");
  const { wallet, page } = ctx;
  Object.assign(wallet, { balance:(day-1)*10, days:day-1, reward:day === 7 ? 30 : 10 });
  t.mock.timers.enable({ apis:["setTimeout"] });
  const messages = [];
  wx.showToast = ({ title }) => messages.push(title);
  wx.nextTick = cb => cb();
  const rects = {
    ".center": {left:0, top:-50, width:375, height:800},
    ".today .reward-art": {left:day === 7 ? 320 : 128, top:200, width:26, height:26},
    ".balance-slot": {left:90, top:30, width:36, height:36},
  };
  wx.createSelectorQuery = () => {
    const list = [];
    return {
      in(owner) { assert.equal(owner, page); return this; },
      select(selector) { list.push(rects[selector]); return this; },
      boundingClientRect() { return this; },
      exec(cb) { cb(list); },
    };
  };
  return { ...ctx, messages, rects };
}

test("a confirmed sign sends coins from today's tile to the balance and counts just the reward on arrival", async t => {
  const { page, wallet, calls, messages } = mockFlight(t);
  page.onLoad({});
  await page.onShow();
  page.data.wallet = { ...wallet };
  wallet.balance += 50;
  const request = page.sign();
  assert.equal(page.data.busy, true);
  assert.equal(page.data.flight, null);
  await Promise.all([request, page.sign()]);
  const { flight } = page.data;
  assert.deepEqual(calls, ["points", "points/sign"]);
  assert.deepEqual(messages, []);
  assert.equal(page.data.wallet.balance, 80);
  assert.equal(page.data.signGain, 10);
  assert.equal(page.data.signBalance, 70);
  assert.equal(page.data.stamped, false);
  assert.ok(page.data.days[2].done && page.data.days[2].today);
  assert.equal(flight.origin, "left:141px;top:263px;");
  assert.equal(flight.coins.length, 5);
  for (const style of flight.coins) assert.match(style, /--p5:-33\.00px,-165\.00px;/);
  t.mock.timers.tick(850);
  assert.equal(page.data.stamped, true);
  assert.equal(page.data.signBalance, 70);
  t.mock.timers.tick(160);
  assert.ok(page.data.signBalance > 70 && page.data.signBalance < 80);
  t.mock.timers.tick(400);
  assert.equal(page.data.signBalance, 80);
  await page.sign();
  assert.equal(calls.length, 2);
  t.mock.timers.tick(700);
  assert.equal(page.data.flight, null);
  assert.equal(page.data.signGain, 0);
  assert.equal(page.data.wallet.balance, 80);
});

test("day seven sends seven coins from the gift, with a +30 credit and no pending work after leaving", async t => {
  const { page, wallet } = mockFlight(t, 7);
  page.onLoad({});
  await page.onShow();
  await page.sign();
  assert.equal(page.data.flight.coins.length, 7);
  assert.equal(page.data.flight.origin, "left:333px;top:263px;");
  assert.ok(page.data.days[6].done && page.data.days[6].today);
  assert.equal(page.data.signGain, 30);
  assert.equal(page.data.wallet.balance, 90);
  t.mock.timers.tick(1120);
  assert.ok(page.data.signBalance > 60 && page.data.signBalance < 90);
  page.onHide();
  assert.equal(page.data.signBalance, 90);
  assert.equal(page.data.flight, null);
  wallet.balance = 58;
  await page.onShow();
  t.mock.timers.tick(3000);
  assert.equal(page.data.signBalance, 58);
  assert.equal(page.data.signGain, 0);
});

test("missing tile geometry settles the wallet and never loses the sign-in confirmation", async t => {
  const { page, messages, rects } = mockFlight(t);
  rects[".today .reward-art"] = null;
  page.onLoad({});
  await page.onShow();
  await page.sign();
  assert.deepEqual(messages, ["签到成功，+10 积分"]);
  assert.equal(page.data.flight, null);
  assert.equal(page.data.signGain, 0);
  assert.equal(page.data.wallet.balance, 30);
});

test("late sign layout callbacks after timeout cannot start a flight", async t => {
  const { page, messages } = mockFlight(t);
  let measure;
  wx.nextTick = cb => { measure = cb; };
  page.onLoad({});
  await page.onShow();
  await page.sign();
  t.mock.timers.tick(501);
  measure();
  assert.equal(page.data.signBalance, 30);
  assert.equal(page.data.flight, null);
  assert.deepEqual(messages, ["签到成功，+10 积分"]);
});

test("if sign-in fails, restore the wallet without awarding points or playing a flight", async t => {
  const { page, messages } = mockFlight(t);
  page.onLoad({});
  await page.onShow();
  const request = wx.request;
  wx.request = o => o.url.endsWith("/points/sign")
    ? o.success({statusCode:503, data:{message:"签到失败"}})
    : request(o);
  await page.sign();
  assert.deepEqual(messages, ["签到失败"]);
  assert.equal(page.data.wallet.balance, 20);
  assert.equal(page.data.wallet.signed, false);
  assert.equal(page.data.busy, false);
  assert.equal(page.data.flight, null);
  assert.equal(page.data.signGain, 0);
});

test("a sign response received while hidden does not start a celebration on another page", async t => {
  const { page, messages } = mockFlight(t);
  page.onLoad({});
  await page.onShow();
  const signing = page.sign();
  page.onHide();
  await signing;
  assert.equal(page.data.flight, null);
  assert.equal(page.data.wallet.balance, 30);
  assert.deepEqual(messages, []);
});

for (const scenario of ["already signed elsewhere", "reduced motion", "celebrations disabled", "theme detail"]) {
  test("sign without a flight: " + scenario, async t => {
    const { page, storage, wallet, messages } = mockFlight(t);
    page.onLoad(scenario === "theme detail" ? {view:"detail",id:"qixi"} : {});
    await page.onShow();
    page.data.wallet = { ...wallet };
    if (scenario === "already signed elsewhere") Object.assign(wallet, {signed:true, balance:30, days:3});
    if (scenario === "reduced motion") storage.funboxInteractionPreferencesV1 = {motion:"light"};
    if (scenario === "celebrations disabled") storage.funboxInteractionPreferencesV1 = {celebration:false};
    await page.sign();
    assert.equal(page.data.wallet.balance, 30);
    assert.equal(page.data.flight, null);
    assert.equal(page.data.signGain, 0);
    assert.deepEqual(messages, [scenario === "already signed elsewhere" ? "今日已签到" : "签到成功，+10 积分"]);
    page.onUnload();
  });
}
