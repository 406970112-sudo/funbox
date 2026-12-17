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
