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

test("第七天礼物复用在线积分资源和离线占位，其他现有素材仍用静态路径", () => {
  const root = path.join(__dirname, "..");
  const template = fs.readFileSync(path.join(root, "packages/points/index.wxml"), "utf8");
  const folder = "packages/points/art";
  const { packOptions } = require("../project.config.json");
  assert.ok(packOptions.include.some(rule => rule.type === "folder" && rule.value === folder));
  assert.doesNotMatch(template, /\.webp|src="[^"]*art\/\{\{/);
  assert.match(template, /class="reward-art day-gift" src="points\/gift.png" mode="aspectFit" fallback=""[\s\S]*?task-gift-box/);
  assert.ok(require("../config/asset-seed")["points/gift.png"]);
  assert.equal(fs.existsSync(path.join(root, folder, "gift.png")), false);
  for (const name of ["box", "coin", "bags", "signed", "spark"]) {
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

test("holiday purchase is optional; role prices never include money; the props tab keeps theme purchases separate", async t=>{
  const {page} = setup(t);
  page.onLoad({view:"store"});
  await page.onShow();
  assert.equal(page.data.list.length,18);
  assert.ok(page.data.list.every(x => x.price===10));
  assert.deepEqual(page.data.list.filter(x=>x.cash).map(x=>x.id),["qixi"]);
  page.filter(tap("roles"));
  assert.equal(page.data.list.length,17);
  assert.ok(page.data.list.every(x=>!x.cash && x.price===50));
  page.filter(tap("props"));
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
  wallet.history = [{ delta: 10, source: "admin" }, { delta: -10, source: "admin" }, { delta: 10 }, { delta: -3, source: "match-sichuan" }, { delta: 9, source: "match-sangong" }];
  page.onLoad({ view: "history" });
  await page.onShow();
  assert.deepEqual(page.data.history.map(h => h.label), ["管理员充值", "管理员扣除", "每日签到奖励", "四川麻将积分赛", "比三公积分赛"]);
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

function taskProgress(claimed = false) {
  return {
    day: "2026-12-23", week: "2026-12-21", days: 3, games: ["gomoku"],
    dailyClaimed: claimed ? 10 : 0, dailyLimit: 20, weekClaimed: claimed ? 30 : 0, weekLimit: 180,
    pending: claimed ? 0 : 30, batch: claimed ? [] : ["first", "week3"],
    items: ["first", "three", "variety", "week3", "week5"].map((id, i) => ({
      id, weekly: i >= 3, current: i >= 3 ? 3 : 1, target: [1,3,2,3,5][i], reward: i >= 3 ? 20 : 10,
      claimed: claimed && (i === 0 || i === 3), claimable: !claimed && (i === 0 || i === 3),
    })),
  };
}

function adHarness(t) {
  const result = setup(t, "ios");
  const { page, storage, wallet } = result;
  t.after(() => page.onUnload());
  storage.funboxUser = { id: "u" };
  wallet.tasks = taskProgress();
  wallet.rewardedAd = { adUnitId: "adunit-12345678", revision: 5, reward: 75, dailyLimit: 2, cooldownSeconds: 20,
    watched: 0, waitSeconds: 0, earned: 0 };
  const request = wx.request;
  const ads = [], starts = [], claims = [];
  wx.removeStorageSync = key => delete storage[key];
  wx.request = o => {
    if (o.url.endsWith("/ad/start")) {
      starts.push(o.data);
      o.success({ statusCode:200, data:{ ticket:"view-" + starts.length } });
    } else if (o.url.endsWith("/ad/claim")) claims.push(o);
    else request(o);
  };
  wx.createRewardedVideoAd = opts => {
    const video = { opts, onClose(fn) { this.close=fn; }, onError(fn) { this.fail=fn; },
      show() { return Promise.resolve(); }, destroy() { this.destroyed=true; } };
    ads.push(video);
    return video;
  };
  page.onLoad({view:"tasks"});
  return { ...result, ads, starts, claims };
}

test("未开放、旧后端或不支持微信广告时隐藏，广告不参与任务一键领取", async t => {
  const { page, wallet, ads } = adHarness(t);
  const sdk = wx.createRewardedVideoAd;
  delete wx.createRewardedVideoAd;
  await page.onShow();
  assert.equal(page.data.ad,null);
  wx.createRewardedVideoAd = sdk;
  delete wallet.rewardedAd;
  await page.reload();
  await page.watchRewardedAd();
  assert.equal(page.data.ad,null);
  assert.equal(ads.length,0);
  assert.deepEqual(page.data.wallet.tasks.batch,["first","week3"]);
});

test("各主题首次进入时广告播放图标不依赖下载，领满后有在线图标和离线占位", async t => {
  const { page, wallet, ads } = adHarness(t);
  const read = name => fs.readFileSync(path.join(__dirname,"..",name),"utf8");
  const task = read("packages/points/tasks.wxml");
  const icon = read("templates/video-coin.wxss");
  assert.match(task, /wx:if="{{ad}}"[\s\S]*src="points\/signed.png" fallback=""[\s\S]*task-signed">✓[\s\S]*wx:else class="video-coin"/);
  assert.ok(require("../config/asset-seed")["points/signed.png"]);
  assert.match(icon, /font-size: 48rpx/);
  assert.doesNotMatch(icon, /url\(|data:image/);
  for (const file of ["packages/points/tasks.wxss","packages/admin/rewarded-ad.wxss"]) {
    assert.match(read(file), /@import "\/templates\/video-coin.wxss"/);
  }
  assert.match(read("packages/admin/features/entry-icon.wxml"), /item.id === 'rewarded-ad'}}" class="video-coin"/);
  wallet.owned = Object.keys(theme.THEME_LABELS);
  await theme.refreshServerTheme(true);
  for (const id of [...wallet.owned,"auto"]) {
    assert.equal(theme.setUserThemeChoice(id), id);
    await page.onShow();
    assert.equal(page.data.ad.action, "去观看");
    page.onHide();
  }
  assert.equal(ads.length, 0);
});

test("广告仅完整播放并关闭才自动入账，重复点击、关闭、无填充不重复领，次数用服务器返回值", async t => {
  const { page, wallet, ads, starts, claims } = adHarness(t);
  await page.onShow();
  for (const res of [undefined,{isEnded:false},{isEnded:1},"error"]) {
    const watch=page.watchRewardedAd();
    await Promise.resolve();
    const ad=ads.at(-1);
    if (res==="error") ad.fail({errCode:1004});
    else ad.close(res);
    await watch;
    assert.equal(ad.destroyed,true);
    assert.equal(claims.length,0);
  }
  const watch=page.watchRewardedAd();
  await page.watchRewardedAd();
  const video=ads.at(-1);
  assert.equal(ads.length,5);
  assert.equal(video.opts.adUnitId,wallet.rewardedAd.adUnitId);
  assert.deepEqual(starts.at(-1),{revision:5});
  page.onHide();
  await page.onShow();
  video.close({isEnded:true});
  video.close({isEnded:true});
  await Promise.resolve();
  assert.equal(claims.length,1);
  assert.deepEqual(claims[0].data,{ticket:"view-5"});
  claims[0].success({statusCode:200,data:{wallet:{...wallet,balance:85,history:[{source:"rewarded-ad",delta:75}],
    rewardedAd:{...wallet.rewardedAd,watched:2,earned:150}},cashThemes:[],adReward:75}});
  await watch;
  assert.equal(page.data.history[0].label,"看广告领积分");
  assert.equal(page.data.ad.action,"已领满");
  assert.equal(page.data.wallet.balance,85);
  assert.equal(page.data.wallet.tasks.dailyClaimed,0);
  await page.watchRewardedAd();
  assert.equal(starts.length,5);
});

test("微信拒绝广告时保留错误码并区分原因，配置和无填充错误不自动重试", async t => {
  const { page, claims } = adHarness(t);
  const create = wx.createRewardedVideoAd;
  const messages = [];
  wx.showToast = ({title}) => messages.push(title);
  await page.onShow();
  let reloads = 0;
  for (const [code, reason] of [[1002,/无效/],[1004,/合适/],[1005,/审核中/],[1006,/未通过/],[1007,/封禁/],[1008,/关闭/]]) {
    wx.createRewardedVideoAd = options => Object.assign(create(options), {
      show() {
        const error = { errCode:code, errMsg:"private-sdk-detail" };
        if (code !== 1008) this.fail(error);
        return Promise.reject(error);
      },
      load() { reloads++; return Promise.reject(new Error("unexpected reload")); },
    });
    await page.watchRewardedAd();
    assert.match(page.data.ad.detail, reason);
    assert.ok(page.data.ad.detail.includes(String(code)));
    assert.ok(messages.at(-1).includes(String(code)));
    assert.doesNotMatch(page.data.ad.detail, /private-sdk-detail/);
    assert.equal(page.data.busy, false);
  }
  assert.equal(reloads, 0);
  assert.equal(claims.length, 0);
});

test("微信只触发错误事件时也能结束加载，重试后仍报错不重复播放", async t => {
  const { page, claims } = adHarness(t);
  const create = wx.createRewardedVideoAd;
  let reloads = 0;
  wx.createRewardedVideoAd = options => Object.assign(create(options), {
    show() { this.fail({errCode:1000}); return new Promise(() => {}); },
    load() { reloads++; return Promise.resolve(); },
  });
  await page.onShow();
  const watching = page.watchRewardedAd();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.data.busy, false);
  await watching;
  assert.equal(reloads, 1);
  assert.match(page.data.ad.detail, /1000/);
  assert.equal(claims.length, 0);
});

test("微信先报临时错误再拒绝 show 时，仅重载一次并在完整看完后用原凭证结算", async t => {
  const { page, claims, starts } = adHarness(t);
  const create = wx.createRewardedVideoAd;
  let reloads = 0, shows = 0;
  wx.createRewardedVideoAd = options => Object.assign(create(options), {
    show() {
      if (++shows === 1) {
        const error = { errCode:1003 };
        this.fail(error);
        return Promise.reject(error);
      }
      this.close({isEnded:true});
      return Promise.resolve();
    },
    load() { reloads++; return Promise.resolve(); },
  });
  await page.onShow();
  const watching = page.watchRewardedAd();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reloads, 1);
  assert.equal(shows, 2);
  assert.equal(starts.length, 1);
  assert.equal(claims.length, 1);
  assert.deepEqual(claims[0].data, {ticket:"view-1"});
  claims[0].fail({errMsg:"timeout"});
  await watching;
});

test("微信重新拉取仍失败时只展示最后的错误，不循环请求或发积分", async t => {
  const { page, claims } = adHarness(t);
  const create = wx.createRewardedVideoAd;
  let reloads = 0;
  wx.createRewardedVideoAd = options => Object.assign(create(options), {
    show() { return Promise.reject({errCode:1000}); },
    load() { reloads++; return Promise.reject({errCode:1004}); },
  });
  await page.onShow();
  await page.watchRewardedAd();
  assert.equal(reloads, 1);
  assert.match(page.data.ad.detail, /1004/);
  assert.equal(claims.length, 0);
});

test("完整观看后断网只重试原凭证，重新进页面无需再看，冷却期间禁止播放", async t => {
  t.mock.timers.enable({apis:["Date","setTimeout"],now:1000});
  const { page, wallet, ads, starts, claims } = adHarness(t);
  await page.onShow();
  const watch=page.watchRewardedAd();
  await Promise.resolve();
  ads[0].close({isEnded:true});
  await Promise.resolve();
  claims[0].fail({errMsg:"timeout"});
  await watch;
  page.onUnload();
  await page.onShow();
  assert.equal(page.data.ad.action,"重新领取");
  const retry=page.watchRewardedAd();
  assert.equal(starts.length,1);
  assert.equal(ads.length,1);
  assert.deepEqual(claims[1].data,claims[0].data);
  claims[1].success({statusCode:200,data:{wallet:{...wallet,balance:85,
    rewardedAd:{...wallet.rewardedAd,watched:1,earned:75,waitSeconds:20}},cashThemes:[],adReward:0}});
  await retry;
  assert.equal(page.data.ad.action,"20 秒");
  await page.watchRewardedAd();
  assert.equal(starts.length,1);
  page.data.wallet = structuredClone(page.data.wallet);
  t.mock.timers.tick(19000);
  assert.equal(page.data.ad.action,"1 秒");
  t.mock.timers.tick(1000);
  assert.equal(page.data.ad.action,"再看一次");
  assert.equal(page.data.ad.disabled,false);
});

test("广告开始请求失败仍可操作任务，重新领取过期只刷新余额，不擅自播放下一条", async t => {
  t.mock.timers.enable({apis:["Date","setTimeout"],now:1000});
  const { page, ads, claims, calls } = adHarness(t);
  await page.onShow();
  const request = wx.request;
  wx.request = opts => opts.fail({errMsg:"timeout"});
  await page.watchRewardedAd();
  assert.equal(page.data.ad.action,"去观看");
  assert.equal(page.data.busy,false);
  assert.ok(page.data.wallet.tasks);
  wx.request = request;
  const watch = page.watchRewardedAd();
  await Promise.resolve();
  t.mock.timers.tick(30000);
  ads[0].close({isEnded:true});
  await Promise.resolve();
  claims[0].fail({errMsg:"timeout"});
  await watch;
  assert.equal(page.data.ad.action,"重新领取");
  t.mock.timers.tick(15 * 60000 - 30000);
  await page.watchRewardedAd();
  assert.equal(ads.length,1);
  assert.equal(claims.length,1);
  assert.equal(calls.at(-1),"points");
  assert.equal(page.data.ad.action,"去观看");
});

test("离开广告页或切换账号后，旧广告回调不能给新账号领取",async t=>{
  const {page,storage,ads,claims}=adHarness(t);
  await page.onShow();
  const watch=page.watchRewardedAd();
  await Promise.resolve();
  storage.accessToken="B";
  storage.funboxUser={id:"v"};
  await page.onShow();
  ads[0].close({isEnded:true});
  await watch;
  assert.equal(claims.length,0);
  assert.equal(page.data.ad.action,"去观看");
  assert.equal(page.data.busy,false);
});

test("积分任务只提交服务端给出的日期和任务，连点不重复请求，领取后按账本展示", async t => {
  const { page, wallet, rects } = mockFlight(t);
  wallet.tasks = taskProgress();
  page.onLoad({view:"tasks"});
  await page.onShow();
  assert.deepEqual(page.data.tasks.daily.map(row => row.action), ["领取", "去对战", "去体验"]);
  assert.deepEqual(page.data.tasks.weekly.map(row => row.action), ["领取", "未完成"]);
  assert.equal(page.data.tasks.action, "一键领取 +30 积分");
  rects[".tasks"] = rects[".center"];
  rects["#task-all"] = {left:15, top:620, width:345, height:47};
  const claims = [];
  wx.request = o => { claims.push(o); };
  page.taskTap(tap("week5"));
  const request = page.taskTap(tap("all"));
  page.taskTap(tap("all"));
  page.taskTap(tap("first"));
  assert.equal(claims.length, 1);
  assert.ok(claims[0].url.endsWith("/points/tasks/claim"));
  assert.deepEqual(claims[0].data, {day:wallet.tasks.day, ids:["first", "week3"]});
  assert.equal(page.data.wallet.balance, 20);
  const history = [{source:"task",taskLabel:"每周挑战 · 对战满 3 天",delta:20},{source:"task",taskLabel:"每日任务 · 首局热身",delta:10}];
  claims[0].success({statusCode:200,data:{wallet:{ ...wallet, tasks:taskProgress(true), balance:65, history },cashThemes:[],taskReward:30}});
  await request;
  assert.equal(page.data.wallet.balance,65);
  assert.equal(page.data.signBalance,35);
  assert.equal(page.data.flight.coins.length,7);
  assert.equal(page.data.tasks.action,"暂无可领奖励");
  assert.deepEqual(page.data.recent.map(h => h.label), history.map(h => h.taskLabel));
  assert.equal(page.data.tasks.daily[0].action,"已领取");
  assert.equal(page.data.tasks.weekly[0].disabled,true);
  page.taskTap(tap("first"));
  page.taskTap(tap("all"));
  assert.equal(claims.length,1);
  t.mock.timers.tick(3000);
  assert.equal(page.data.signBalance,65);
  assert.equal(page.data.flight,null);
});

test("任务领取失败刷新进度，切换账号后旧响应不会写入新钱包", async t => {
  const { page, wallet, storage } = setup(t);
  wallet.tasks = taskProgress();
  page.onLoad({view:"tasks"});
  await page.onShow();
  const original = wx.request;
  let latest;
  wx.request = o => o.url.endsWith("/tasks/claim") ? latest = o : original(o);
  const first = page.taskTap(tap("first"));
  assert.deepEqual(latest.data.ids, ["first"]);
  wallet.tasks = {...taskProgress(true),dailyClaimed:20};
  latest.success({statusCode:409,data:{detail:"任务已刷新"}});
  await first;
  assert.equal(page.data.tasks.daily[1].action,"已达上限");
  assert.equal(page.data.wallet.balance,10);
  wallet.tasks = taskProgress();
  await page.reload();
  const second = page.taskTap(tap("first"));
  page.onHide();
  storage.accessToken = "B";
  delete wallet.tasks;
  await page.onShow();
  latest.success({statusCode:200,data:{wallet:{...wallet,balance:20,tasks:taskProgress(true)},cashThemes:[],taskReward:10}});
  await second;
  assert.equal(page.data.wallet.balance,10);
  assert.equal(page.data.tasks,null);
});

test("换个玩法只列出开放的游戏，优先今日未玩，跳转现有对战页后自动更新", async t => {
  const { page, wallet, calls } = setup(t);
  wallet.tasks = taskProgress();
  page.onLoad({view:"tasks"});
  await page.onShow();
  const original = wx.request;
  wx.request = o => {
    if (!o.url.endsWith("/miniprogram/features")) return original(o);
    o.success({statusCode:200,data:{viewerRole:"normal", features:["gomoku","xiangqi","holdem","three-card"].map(id => ({
      id, enabled:id !== "xiangqi", audience:"all", maintenance:id === "holdem", visiblePlacements:["discover"],
    }))}});
  };
  let destination;
  wx.navigateTo = o => {destination = o.url;};
  page.taskTap(tap("variety"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(page.data.gameOptions.map(g => g.id), ["gomoku","threeCard"]);
  assert.equal(page.data.selected, "threeCard");
  page.openTaskGame();
  assert.equal(destination, "/packages/three-card/table/index");
  page.onHide();
  wallet.tasks = taskProgress(true);
  await page.onShow();
  assert.equal(page.data.tasks.weekly[0].claimed,true);
  assert.deepEqual(calls,["points","points"]);
});

test("积分任务入口在全部主题和自动模式下保留固定浅底、完整在线图标和离线入口", async t => {
  const {page,wallet} = setup(t);
  const art = require("../../frontend/scripts/mini-asset-source.cjs");
  const entry = fs.readFileSync(path.join(__dirname,"../packages/points/index.wxml"),"utf8");
  const css = fs.readFileSync(path.join(__dirname,"../packages/points/tasks.wxss"),"utf8");
  const tasks = fs.readFileSync(path.join(__dirname,"../packages/points/tasks.wxml"),"utf8");
  assert.match(entry, /shop task-entry" bindtap="openTasks"/);
  assert.match(entry, /src="points\/gift.png" mode="aspectFit" fallback=""[\s\S]*?task-gift-box/);
  assert.match(css, /\.shop\.task-entry .*#fff,#edf3ff/);
  assert.match(css, /\.task-entry \.task-gift .*width:118rpx;height:110rpx/);
  assert.match(css, /\.task-gift-art .*width:96rpx;height:92rpx/);
  assert.doesNotMatch(tasks, /<image|data:image|\/art\//);
  const {data,width,height} = PNG.sync.read(fs.readFileSync(art("points/gift.png")));
  let visible = 0;
  for (let i=0; i<data.length; i+=4) {
    if (data[i+3]>210 && data[i]-data[i+1]>70 && data[i+2]<170) visible++;
  }
  assert.ok(visible > width*height*.22, "pink gift should stand out on the light gradient");
  wallet.tasks = taskProgress();
  wallet.owned = Object.keys(theme.THEME_LABELS);
  await theme.refreshServerTheme(true);
  page.onLoad({});
  await page.onShow();
  let destination;
  wx.navigateTo = o => {destination = o.url;};
  for (const id of [...wallet.owned, "auto"]) {
    assert.equal(theme.setUserThemeChoice(id), id);
    destination = "";
    page.openTasks();
    assert.equal(destination, "/packages/points/index?view=tasks");
  }
});

test("任务页按服务端剩余时间过零点刷新，离开后取消计时", async t => {
  const { page, wallet, calls } = setup(t);
  t.mock.timers.enable({ apis:["setTimeout"] });
  wallet.tasks = { ...taskProgress(), resetIn:1 };
  page.onLoad({view:"tasks"});
  await page.onShow();
  page.showTaskRules();
  wallet.tasks = { ...taskProgress(true), resetIn:86400 };
  t.mock.timers.tick(1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.data.taskDialog, "");
  assert.equal(page.data.tasks.daily[0].claimed, true);
  assert.equal(calls.length, 2);
  page.onHide();
  t.mock.timers.tick(86400000);
  assert.equal(calls.length, 2);
});

test("互动道具可预览，确认才解锁，明细独立于主题",async t=>{
  const {page,wallet}=setup(t);
  const base=wx.request, actions=[];
  const product={id:"cappuccino",name:"倒卡布奇诺",unlockPrice:10,usePrice:2};
  wallet.ownedProps=[];
  wx.request=o=>{
    if (!o.url.includes("/props/")) return base(o);
    actions.push(o.url);
    if (o.url.endsWith("/unlock")){
      assert.equal(o.data.expectedUnlockPrice,10);assert.ok(o.data.requestId);
      wallet.ownedProps.push(product.id);wallet.balance=0;
      wallet.history=[{propKind:"unlock",propId:product.id,delta:-10,source:"prop_unlock"}];
      o.success({statusCode:200,data:{wallet}});return;
    }
    o.success({statusCode:200,data:{props:[product],ownedProps:wallet.ownedProps}});
  };
  page.onLoad({view:"prop-detail",id:product.id});await page.onShow();await page.loadProps();
  assert.ok(page.data.prop.locked);
  page.previewProp();assert.equal(wallet.balance,10);
  await page.unlockProp();await page.loadProps();
  assert.equal(page.data.prop.locked,false);
  assert.equal(page.data.history[0].label,"解锁道具 · 倒卡布奇诺");
  assert.equal(actions.filter(x=>x.endsWith("/unlock")).length,1);
  assert.deepEqual(wallet.owned,[]);
  page.onHide();
});

test("切换账号不会保留上一位用户的互动道具权益",async t=>{
  const {page,wallet,storage}=setup(t);
  const request=wx.request;
  wallet.ownedProps=["bomb"];
  wx.request=o=>o.url.endsWith("/props/catalog") ? o.success({statusCode:200,data:{
    props:[{id:"bomb",name:"小炸弹",unlockPrice:20,usePrice:3}],ownedProps:["bomb"],
  }}) : request(o);
  page.onLoad({view:"owned"});await page.onShow();await page.loadProps();
  assert.equal(page.data.propList[0].id,"bomb");
  page.onHide();storage.accessToken="B";wallet.ownedProps=[];await page.onShow();
  assert.deepEqual(page.data.propList,[]);
  page.onHide();
});
