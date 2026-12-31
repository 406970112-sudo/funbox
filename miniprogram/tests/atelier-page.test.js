const test = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("../packages/atelier/catalog");
const { inventory, wardrobe } = require("../packages/atelier/inventory");
const { report } = require("../packages/atelier/reports");
const seed = require("../config/asset-seed");
const { defaults, validate } = require("../utils/template-contract");
const { acceptPageFeatures } = require("../utils/feature-entries");
const key = "points-atelier";
const tap = dataset => ({ currentTarget: { dataset } });
const now = Date.UTC(2026, 11, 31, 11);
const day = 86400000;

const product = (id, prices, days, patch) => ({ id, name: id, prices, days, ...patch });
const limited = { saleUntil: now + day };
function state(fields = {}) {
  return {
    now, balance: 2000, owned: {}, equipped: {}, saved: [], gifts: [],
    catalog: [
      product("sakura", [60, 180, 888], [7, 30, 0]),
      product("cloud", [30, 100, 500], [7, 30, 0]),
      product("flight", [80, 200, 1288], [7, 30, 0]),
      product("pass-week", [100], [7]), product("pass-month", [500], [30]),
      product("spring", [188], [0], limited), product("fortune", [588], [0], limited),
      product("lucky", [288], [0], limited), product("dragon", [888], [0], limited),
      product("set", [1500], [0], { ...limited, originalPrice: 1688 }),
      product("skin-paws", [280], [0], { slot: "skin-paws" }),
      product("skin-paws-spring", [220], [0], { slot: "skin-paws" }),
      product("tool-year", [100], [0]), product("tool-meetup", [20], [0]),
      product("room-7", [88], [0]), product("gift-boba", [10], [0]), product("gift-friend", [30], [0]),
    ], ...fields,
  };
}
function policy(blocked) {
  return { viewerRole: "normal", features: ["points-atelier", "points-extras", "points-room", "points-stats"].map(id => ({
    id, enabled: blocked !== id, maintenance: false, audience: "signed_in", visiblePlacements: ["points", "workbench", "three-card"],
  })) };
}
async function mount(t, query, blocked) {
  let controller;
  const queue = [], links = [], user = { token: "test-session" };
  global.Page = page => { controller = page; };
  global.wx = {
    getStorageSync(k) {
      if (k === "accessToken") return user.token;
      if (k === "funboxUser") return { id: "self", displayName: "测试账号" };
    },
    setStorageSync() {}, showToast() {}, setNavigationBarTitle() {},
    navigateTo({ url }) { links.push(url); }, request(o) { queue.push(o); },
  };
  delete require.cache[require.resolve("../packages/atelier/index")];
  require("../packages/atelier/index");
  const page = {
    ...controller, data: structuredClone(controller.data),
    setData(patch, done) { Object.assign(this.data, patch); done?.(); },
  };
  t.after(() => {
    page.onUnload();
    delete global.Page;
    delete global.wx;
    delete global.getCurrentPages;
  });
  const reply = async (endpoint, data, statusCode = 200) => {
    const task = queue.shift();
    assert.ok(task?.url.includes(endpoint), endpoint + " missing, got " + task?.url);
    if (statusCode) task.success({ statusCode, data });
    else task.fail({ errMsg: "request:fail timeout" });
    await new Promise(resolve => setImmediate(resolve));
    if (endpoint === "/state" && page.data.focus) page.artLoaded({ detail: { code: page.data.focus.code } });
    return task.data;
  };
  page.onLoad(query);
  const promise = page.onShow();
  await reply("/page-entry/points-atelier", {
    ...policy(blocked), access: "visible", pageKey: key, revision: 1, ...validate(key, defaults[key]),
  });
  await promise;
  return { page, queue, reply, links, user };
}

test("权益馆目录使用登记的在线封面和试听音频，商品 ID 唯一", () => {
  assert.equal(new Set(catalog.map(p => p.id)).size, catalog.length);
  assert.deepEqual(["look","games","tools","pass","themes","gifts","social"].map(group =>
    catalog.filter(p => p.group === group).length), [42,18,9,2,12,12,1]);
  for (const p of catalog) {
    assert.ok(seed[p.preview], p.preview);
    if (p.audio) assert.ok(seed[p.audio], p.audio);
  }
});

test("套装以服务端已抵扣价格入账，体验卡不计入图鉴，过期后佩戴自动还原", () => {
  const snapshot = state({ owned: { spring: { until: 0 }, "pass-week": { until: now + 100 } }, equipped: { bubble: "cloud" } });
  const model = inventory(snapshot);
  assert.equal(model.set.price, 1500);
  assert.equal(model.set.discount, 188);
  assert.equal(model.set.savings, 264);
  assert.equal(model.slots.bubble.id, "cloud");
  const data = wardrobe({ view: "closet", group: "all" }, model);
  assert.equal(data.total, 1);
  assert.deepEqual(data.list.map(item => item.id), ["sakura", "cloud", "spring"]);
  assert.deepEqual(inventory(snapshot, now + 101).slots, {});
  assert.equal(inventory(snapshot, now + day).set.ended, true);
});

test("价格以服务端为准，试戴不扣分，确认防双击，超时重试保留订单号，成功后才可佩戴", async t => {
  const { page, reply, queue } = await mount(t, { view: "detail", id: "sakura" });
  const original = state();
  original.catalog[0].prices[1] = 175;
  await reply("/state", original);
  page.changeScene(tap({ scene: "1" }));
  await page.play();
  page.change(tap({ field: "period", value: 1 }));
  page.action();
  assert.equal(queue.length, 0);
  assert.equal(page.data.modal, "confirm");
  page.confirm();
  page.confirm();
  assert.equal(queue.length, 1);
  const order = await reply("/buy", null, 0);
  assert.equal(order.expectedPrice, 175);
  assert.equal(order.days, 30);
  assert.ok(order.requestId);
  assert.equal(page.data.uncertain, true);
  assert.equal(page.data.balance, 2000);
  page.confirm();
  const owned = { sakura: { until: now + 30 * day } };
  const again = await reply("/buy", state({ balance: 1825, owned }));
  assert.deepEqual(again, order);
  assert.equal(page.data.balance, 1825);
  assert.equal(page.data.modal, "success");
  page.equip();
  assert.deepEqual(await reply("/equip", state({ owned, equipped: { frame: "sakura" } })), { id: "sakura", remove: false });
  assert.equal(page.data.focus.active, true);
});

test("已拥有的装扮仍能指定好友、时长和祝福，赠送不会改写自己穿戴", async t => {
  const { page, queue, reply } = await mount(t, { view: "social", id: "cloud" });
  await reply("/friends", { friends: [{ id: "peer", displayName: "测试好友" }] });
  const original = state({ owned: { cloud: { until: 0 } }, equipped: { bubble: "cloud" } });
  await reply("/state", original);
  page.action();
  assert.equal(queue.length, 0);
  page.select(tap({ id: "peer" }));
  page.select(tap({ wish: "天天开心" }));
  page.action();
  page.confirm();
  const order = await reply("/buy", { ...original, balance: 1970 });
  assert.equal(order.recipientId, "peer");
  assert.equal(order.wish, "天天开心");
  assert.equal(order.days, 7);
  assert.equal(page.data.focus.active, true);
  assert.equal(page.data.modal, "sent");
});

test("组局只列出自己发起的场次，兑换、再次查看、分享都绑定同一组局", async t => {
  const id = "6810ce90-0011-42ac-8734-b5b6a904cd98";
  const { page, queue, reply } = await mount(t, { view: "tools", id: "tool-meetup", meetupId: id });
  const m = { id, title: "测试组局", status: "open", startsAt: new Date(Date.now() + day).toISOString(),
    selfId: "a", members: [{ id: "a", name: "甲" }], capacity: 4 };
  await reply("/meetups", { meetups: [m, { ...m, selfId: "b" }] });
  assert.deepEqual(await reply("/state", state()), { meetupId: id });
  assert.equal(page.data.rooms.length, 1);
  page.action();
  page.confirm();
  const order = await reply("/buy", state({ owned: { "tool-meetup": { until: 0 } } }));
  assert.equal(order.meetupId, id);
  assert.equal(page.data.modal, "preview");
  assert.match(page.onShareAppMessage().path, new RegExp(id));
  page.close();
  page.action();
  assert.equal(queue.length, 0);
});

test("年报绑定所选年度，真实数据经授权返回后才显示", async t => {
  const year = new Date(Date.now() + 28800000).getUTCFullYear() - 1;
  const { page, reply } = await mount(t, { view: "tools", id: "tool-year", year });
  assert.deepEqual(await reply("/state", state()), { year });
  await page.play();
  assert.equal(page.data.modal, "preview");
  page.close();
  page.action();
  page.confirm();
  assert.equal((await reply("/buy", state({ owned: { "tool-year": { until: 0 } } }))).year, year);
  const params = await reply("/year", { year, matches: 4, wins: 1, games: [{ gameType: "gomoku", matches: 4, wins: 1 }], durationMs: 6600000 });
  assert.deepEqual(params, { year, id: "tool-year" });
  assert.equal(page.data.annual.games[0].rate, "25.0");
  assert.equal(page.data.annual.duration, "1 小时 50 分钟");
});

test("牌桌商品只在场外预选，返回到真实牌桌，商城不产生扣款请求", async t => {
  const { page, queue, reply } = await mount(t, { view: "themes", id: "room-7", from: "three-card" });
  let chosen, count;
  global.getCurrentPages = () => [{ route: "packages/three-card/table/index", selectAtelierTheme(id) { chosen = id; } }, {}, page];
  wx.navigateBack = ({ delta }) => { count = delta; };
  await reply("/state", state());
  await page.play();
  page.close();
  page.action();
  assert.equal(chosen, 7);
  assert.equal(count, 2);
  assert.equal(queue.length, 0);
});

test("子功能停用后拒绝直达，实时收起页面并忽略迟到的结果", async t => {
  const { page, queue, reply, user } = await mount(t, { view: "detail", id: "skin-paws" }, "points-extras");
  assert.equal(queue.length, 0);
  assert.match(page.data.error, /未开放/);
  acceptPageFeatures(user.token, policy());
  assert.equal(queue.length, 1);
  acceptPageFeatures(user.token, policy("points-extras"));
  await reply("/state", state());
  assert.equal(page.data.ready, false);
  assert.equal(page.data.balance, null);
  assert.equal(page.data.focus, null);
});

test("运营统计按工作台权限加载，零发放不显示无效比率，钻取只包含当前服务端结果", async t => {
  assert.equal(report({ issued: 0, spent: 8, net: -8 }).rate, "—");
  const { page, reply } = await mount(t, { view: "stats", from: "workbench" });
  const row = { id: "gift-boba", name: "礼物", kind: "全桌礼物", value: 75, count: 2, log: [{ label: "12/31", value: 75, count: 2 }] };
  const request = await reply("/stats", { days: 7, issued: 100, spent: 75, net: 25, rate: 75, sales: [row], balances: [{ label: "0–99", count: 30 }] });
  assert.equal(request.days, 7);
  assert.equal(page.data.report.level, "目标内");
  assert.equal(page.data.report.total, "30");
  page.openSheet(tap({ sheet: "detail", id: row.id, group: "sales" }));
  assert.equal(page.data.breakdown.log[0].value, "75");
  page.chooseRange(tap({ days: 1 }));
  assert.equal((await reply("/stats", { issued: 0, spent: 0, net: 0 })).days, 1);
});

test("直接在普通链接中指定统计模式，不会发起管理数据请求", async t => {
  const { queue, page } = await mount(t, { view: "stats", from: "points" });
  assert.deepEqual(queue, []);
  assert.equal(page.data.ready, false);
});

test("关键预览失败时拒绝盲兑，直到当前商品真实首帧完成", async t => {
  const { page, reply, queue } = await mount(t, { view: "detail", id: "sakura" });
  await reply("/state", state());
  page.artFailed({ detail: { code: "sakura" } });
  page.artLoaded({ detail: { code: "cloud" } });
  page.action();
  assert.equal(page.data.artError, true);
  assert.equal(page.data.modal, "");
  page.artLoaded({ detail: { code: "sakura" } });
  page.action();
  assert.equal(page.data.modal, "confirm");
  page.artFailed({ detail: { code: "sakura" } });
  page.confirm();
  assert.equal(queue.length, 0);
});

test("目标游戏未开放时仍可浏览及试玩，不能兑换及跳转，恢复后沿用服务端允许的入口", async t => {
  const { page, reply, queue, links } = await mount(t, { view: "detail", id: "skin-paws" });
  const data = state();
  const p = data.catalog.find(item => item.id === "skin-paws");
  p.unavailable = true;
  await reply("/state", data);
  assert.equal(page.data.price, 280);
  await page.play();
  assert.equal(page.data.modal, "preview");
  page.close();
  page.action();
  page.openUsage();
  assert.equal(page.data.modal, "");
  assert.equal(queue.length, 0);
  assert.equal(links.length, 0);
  Object.assign(p, { unavailable: false, targetPlacement: "home" });
  page.reload();
  await reply("/state", { ...data, owned: { [p.id]: { until: 0 } }, equipped: { [p.slot]: p.id } });
  page.openUsage();
  assert.deepEqual(links, ["/packages/paws/index?from=home"]);
});

test("棋类与四川麻将以独立棋盘演示落子、将军、翻旗和摸牌", () => {
  const board = require("../packages/atelier/boards");
  const sample = (id, active) => board(catalog.find(p => p.id === id), active);
  const gomoku = "skin-gomoku-bloom", chess = "skin-xiangqi-seal", ice = "skin-sichuan-ice";
  assert.equal(sample(gomoku, true).stones.length, sample(gomoku, false).stones.length + 1);
  assert.equal(sample(chess, true).cells[4].danger, true);
  assert.equal(sample(chess, false).cells[4].danger, false);
  assert.equal(sample(ice, false).tiles.length, 13);
  assert.equal(sample(ice, true).tiles.length, 14);
});

test("军棋试用只翻开点击的一枚，其他暗子不会泄露阵营", async t => {
  const { page, reply, queue } = await mount(t, { view: "games", id: "skin-junqi-scan" });
  const data = state();
  data.catalog.push({ id: "skin-junqi-scan", slot: "skin-junqi", name: "雷达夜袭", prices: [380], days: [0] });
  await reply("/state", data);
  await page.play();
  assert.equal(page.data.board.cells[0].side, "neutral");
  page.tapCell(tap({ point: 0 }));
  page.tapCell(tap({ point: 0 }));
  page.tapCell(tap({ point: 11 })); // Empty camp.
  page.sampleSurface(tap({}));
  assert.deepEqual(page.data.board.seen, [0]);
  assert.equal(page.data.board.cells[0].hidden, false);
  assert.equal(page.data.board.cells[1].hidden, true);
  page.close();
  assert.equal(page.data.board, null);
  assert.equal(queue.length, 0);
});

test("试用军棋横竖屏切换后，暗子状态不变，棋盘和点击坐标适配安全区", async t => {
  const { page, queue, reply } = await mount(t, { view: "games", id: "skin-junqi-scan" });
  const data = state();
  data.catalog.push(product("skin-junqi-scan", [380], [0], { slot: "skin-junqi" }));
  await reply("/state", data);
  await page.play();
  page.tapCell(tap({ point: 0 }));
  for (const [windowWidth, windowHeight, bottom] of [[320,460,0], [844,320,21], [568,260,0], [430,800,34]]) {
    wx.getWindowInfo = () => ({
      windowWidth, windowHeight, screenHeight: windowHeight, safeArea: { bottom: windowHeight - bottom },
    });
    page.onResize({ size: { windowWidth, windowHeight } });
    const { area, cells, seen } = page.data.board;
    const landscape = windowWidth > windowHeight;
    const stage = landscape ? windowHeight - 44 - bottom : windowHeight * (windowHeight <= 520 ? .48 : .55);
    assert.ok(area.height <= stage && area.height >= stage * .89);
    assert.ok(area.width <= windowWidth * .71);
    assert.ok(Math.abs(area.width * 1.35 - area.height) <= .5);
    assert.ok(Math.abs(area.dx * 5 + 14 - area.width) < .01);
    assert.equal(cells[0].hidden, false);
    assert.equal(cells[1].side, "neutral");
    assert.deepEqual(seen, [0]);
  }
  assert.equal(queue.length, 0);
});

test("大额统计和年度报告切换宽行，保留千位和正负号", () => {
  const { annual } = require("../packages/atelier/reports");
  const large = report({ issued: 1234567890, spent: 1350000000, net: -115432110, rate: 109.35 });
  assert.equal(large.wide, true);
  assert.equal(large.issued, "1,234,567,890");
  assert.equal(large.net, "-115,432,110");
  assert.equal(report({ issued: 100, spent: 30, net: 70, rate: 30 }).wide, false);
  assert.equal(annual({ matches: 2500000, days: 300, meetups: 13, durationMs: 0 }).wide, true);
  assert.equal(annual({ matches: 24, days: 10, meetups: 4, durationMs: 0 }).wide, false);
});

test("收礼人的头像加载失败只回退对应头像，并同步列表、搜索和选中预览", async t => {
  const { page, reply } = await mount(t, { view: "social" });
  await reply("/friends", { friends: [
    { id: "a", displayName: "名字较长的好友甲", avatarUrl: "https://xwhub.cn/avatars/a.jpg" },
    { id: "b", displayName: "好友乙", avatarUrl: "https://xwhub.cn/avatars/b.jpg" },
  ] });
  await reply("/state", state());
  page.select(tap({ id: "a" }));
  page.search({ detail: { value: "甲" } });
  const src = page.data.selected.avatarUrl;
  assert.ok(src);
  page.avatarError(tap({ src }));
  assert.equal(page.data.selected.avatarUrl, "");
  assert.equal(page.data.selected.initial, "名");
  assert.equal(page.data.choices[0].avatarUrl, "");
  assert.equal(page.data.people[0].avatarUrl, "");
  assert.ok(page.data.people[1].avatarUrl);
  assert.equal(page.data.recipient, "a");
  page.search({ detail: { value: "乙" } });
  page.select(tap({ id: "a" })); // A late click on the filtered-out row.
  assert.equal(page.data.selected, null);
  assert.equal(page.data.recipient, "");
  page.action();
  assert.equal(page.data.modal, "");
});

test("交易确认将长内容放在独立滚动区，姓名和祝福完整展示，按钮留在滚动区外", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const file = name => fs.readFileSync(path.join(__dirname, "../packages/atelier", name), "utf8");
  const sheet = file("sheets.wxml");
  const lines = sheet.match(/<scroll-view[^>]*class="order-lines"[^>]*>([\s\S]+?)<\/scroll-view>/)[1];
  assert.match(lines, /{{selected.name}}<\/text>/);
  assert.match(lines, /{{wish}}<\/text>/);
  assert.match(lines, /{{meetup.title}}<\/text>/);
  // After resuming, the freshly loaded balance might already include this debit.
  assert.match(lines, /wx:if="{{!uncertain}}"[^\n]+兑换后余额/);
  assert.doesNotMatch(lines, /bindtap="confirm"|class="[^"]*clip/);
  assert.ok(sheet.indexOf('bindtap="confirm"') > sheet.indexOf(lines) + lines.length);
  assert.match(file("responsive.wxss"), /@media\s*\(orientation:\s*landscape\)/);
  assert.match(file("store.wxss"), /\.order-lines\{[^}]*safe-area-inset-bottom/);
});

test("赠礼成功后的动画失败只重载动画，不再提交交易，关掉弹层后忽略过期错误", async t => {
  const { page, reply, queue } = await mount(t, { view: "social" });
  await reply("/friends", { friends: [{ id: "recipient", displayName: "甲" }] });
  await reply("/state", state());
  page.select(tap({ id: "recipient" }));
  page.action();
  page.confirm();
  await reply("/buy", state({ balance: 1970 }));
  assert.equal(page.data.modal, "sent");
  page.previewFailed();
  assert.equal(page.data.previewError, true);
  page.retryPreview();
  assert.equal(page.data.previewError, false);
  assert.equal(page.data.modal, "sent");
  assert.equal(page.data.balance, 1970);
  page.close();
  page.previewFailed();
  assert.equal(page.data.previewError, false);
  assert.equal(queue.length, 0);
});

test("赠送气泡只展示一个右下角按钮，图鉴与礼物区分，断图保留金币和礼盒", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const file = name => fs.readFileSync(path.join(__dirname, "../packages/atelier", name), "utf8");
  const art = file("art.wxml"), store = file("store.wxml");
  assert.match(file("social.wxml"), /is="look"[^>]*gifting:true/);
  assert.match(art, /wx:if="{{!gifting}}"[^>]*catchtap="nextChat">换一句/);
  assert.match(art, /class="dialogue [^>]*catchtap="nextChat"/);
  assert.match(store, /src="points\/box.png"[^\n]*收藏图鉴/);
  assert.match(store, /is="gift-mark"[^\n]*好友赠礼/);
  assert.match(art, /src="points\/coin.png"[^>]*>\s*<view class="coin-star">★/);
  assert.match(art, /src="points\/gift.png"[^>]*>\s*<view class="gift-fallback">/);
  assert.match(art, /<template is="coin" \/>{{item.price}}/);
  assert.ok(seed["points/box.png"] && seed["points/gift.png"] && seed["points/coin.png"]);
});

test("赠送确认期间冻结联系人、祝福与价格，连点预览或关闭不会替换订单", async t => {
  const { page, queue, reply } = await mount(t, { view: "social", id: "cloud" });
  await reply("/friends", { friends: [{ id: "a", displayName: "甲" }, { id: "b", displayName: "乙" }] });
  await reply("/state", state());
  page.select(tap({ id: "a" }));
  page.select(tap({ wish: "友谊长存" }));
  page.change(tap({ field: "period", value: 1 }));
  page.action();
  page.select(tap({ id: "b" }));
  page.select(tap({ wish: "新年快乐" }));
  page.change(tap({ field: "period", value: 2 }));
  page.search({ detail: { value: "乙" } });
  await page.play();
  assert.equal(page.data.modal, "confirm");
  assert.equal(page.data.selected.id, "a");
  assert.equal(page.data.wish, "友谊长存");
  assert.equal(page.data.price, 100);
  page.confirm();
  page.confirm();
  page.close();
  assert.equal(page.data.modal, "confirm");
  assert.equal(queue.length, 1);
  const order = await reply("/buy", state({ balance: 1900 }));
  assert.equal(order.recipientId, "a");
  assert.equal(order.wish, "友谊长存");
  assert.equal(order.days, 30);
  assert.equal(order.expectedPrice, 100);
  page.action();
  await page.play();
  assert.equal(page.data.modal, "sent");
  assert.equal(queue.length, 0);
});

test("收礼列表连点只打开第一项，关掉重开后旧错误和旧点击不改变新礼盒", async t => {
  const { page, reply, queue } = await mount(t, { view: "social" });
  await reply("/friends", { friends: [{ id: "a", displayName: "甲" }] });
  await reply("/state", state({ gifts: [
    { seq: 2, id: "cloud", senderName: "甲", createdAt: now, days: 7 },
    { seq: 1, id: "gift-friend", senderName: "乙", createdAt: now - 1 },
  ] }));
  page.select(tap({ id: "a" }));
  page.change(tap({ field: "inboxOnly", value: "1" }));
  page.action();
  assert.equal(page.data.modal, "");
  page.viewReceived(tap({ index: 0 }));
  const first = page.data.step;
  page.viewReceived(tap({ index: 1 }));
  assert.equal(page.data.received.seq, 2);
  page.close();
  page.advance();
  assert.equal(page.data.step, first);
  page.viewReceived(tap({ index: 1 }));
  assert.equal(page.data.received.seq, 1);
  page.previewFailed(tap({ step: first }));
  assert.equal(page.data.previewError, false);
  page.previewFailed(tap({ step: page.data.step }));
  assert.equal(page.data.previewError, true);
  page.close();
  page.change(tap({ field: "inboxOnly", value: "0" }));
  page.viewReceived(tap({ index: 1 }));
  assert.equal(page.data.modal, "");
  assert.equal(page.data.artReady, false);
  page.action();
  assert.equal(page.data.modal, "");
  page.artLoaded({ detail: { code: "friend" } });
  page.action();
  assert.equal(page.data.modal, "confirm");
  page.close();
  page.confirm();
  assert.equal(queue.length, 0);
});

test("年报连点只请求一次，关闭重开忽略旧响应，失败可重试", async t => {
  const { page, queue, reply } = await mount(t, { view: "tools", id: "tool-year" });
  await reply("/state", state({ owned: { "tool-year": { until: 0 } } }));
  page.play();
  page.play();
  assert.equal(queue.length, 1);
  page.close();
  page.play();
  await reply("/year", null, 0);
  assert.equal(page.data.annualError, false);
  await reply("/year", null, 0);
  assert.equal(page.data.annualError, true);
  page.play();
  await reply("/year", { matches: 42, durationMs: 0 });
  assert.equal(page.data.annual.matches, 42);
  page.close();
  page.play();
  page.close();
  await reply("/year", { matches: 99, durationMs: 0 });
  assert.equal(page.data.annual, null);
});

test("棋盘试玩连点不重置，关闭后延迟到达的落子和试听无效", async t => {
  const { page, reply, queue } = await mount(t, { view: "games", id: "skin-sichuan-ice" });
  const data = state();
  data.catalog.push(product("skin-sichuan-ice", [280], [0], { slot: "skin-sichuan" }));
  await reply("/state", data);
  await page.play();
  page.sampleSurface(tap({}));
  await page.play();
  assert.equal(page.data.board.tiles.length, 14);
  page.close();
  page.sampleSurface(tap({}));
  page.voice();
  assert.equal(page.data.board, null);
  assert.equal(page.data.voicing, false);
  assert.equal(queue.length, 0);
});

test("临时装扮续期切到永久档，确认单时长、价格与实际订单一致", async t => {
  const { page, reply } = await mount(t, { view: "detail", id: "cloud" });
  await reply("/state", state({ owned: { cloud: { until: now + day } } }));
  page.change(tap({ field: "renew" }));
  page.change(tap({ field: "period", value: 2 }));
  page.action();
  assert.equal(page.data.modal, "confirm");
  assert.equal(page.data.until, "永久有效");
  page.confirm();
  const order = await reply("/buy", state({ balance: 1500, owned: { cloud: { until: 0 } } }));
  assert.equal(order.days, 0);
  assert.equal(order.expectedPrice, 500);
  assert.equal(page.data.focus.until, 0);
  assert.equal(page.data.showOwned, true);
});

test("赠礼已提交时切后台，未确认结果的同一笔赠礼使用原订单号，明确成功后可再次送", async t => {
  const { page, reply, queue } = await mount(t, { view: "social" });
  const roster = { friends: [{ id: "a", displayName: "甲" }, { id: "b", displayName: "乙" }] };
  await reply("/friends", roster);
  await reply("/state", state());
  page.select(tap({ id: "a" }));
  page.action();
  page.confirm();
  page.onHide();
  const original = await reply("/buy", null, 0);
  assert.equal(page.data.selected, null);
  assert.equal(page.data.modal, "");
  const returning = page.onShow();
  await reply("/page-entry/points-atelier", {
    ...policy(), access: "visible", pageKey: key, revision: 1, ...validate(key, defaults[key]),
  });
  await returning;
  await reply("/friends", roster);
  await reply("/state", state({ balance: 1970 }));
  assert.equal(queue.length, 0);
  page.select(tap({ id: "b" }));
  page.action();
  assert.equal(page.data.uncertain, false);
  page.close();
  page.select(tap({ id: "a" }));
  page.action();
  assert.equal(page.data.uncertain, true);
  page.confirm();
  const retry = await reply("/buy", state({ balance: 1970 }));
  assert.deepEqual(retry, original);
  page.close();
  page.action();
  assert.equal(page.data.uncertain, false);
  page.confirm();
  const next = await reply("/buy", state({ balance: 1940 }));
  assert.notEqual(next.requestId, original.requestId);
});

test("重试订单明确失败只刷新一次，关闭未确认单再打开仍可按原订单重试", async t => {
  const { page, reply, queue } = await mount(t, { view: "detail", id: "sakura" });
  await reply("/state", state());
  page.action();
  page.confirm();
  const first = await reply("/buy", null, 0);
  page.confirm();
  const rejected = await reply("/buy", { error: "atelier_price_changed" }, 409);
  assert.deepEqual(rejected, first);
  assert.equal(queue.length, 1);
  await reply("/state", state());
  page.action();
  page.confirm();
  const second = await reply("/buy", null, 0);
  assert.notEqual(second.requestId, first.requestId);
  page.close();
  await reply("/state", state());
  page.action();
  assert.equal(page.data.uncertain, true);
  page.confirm();
  const retry = await reply("/buy", state({ balance: 1940, owned: { sakura: { until: now + 7 * day } } }));
  assert.deepEqual(retry, second);
});

test("连续点击全部卸下只弹一次，取消后可以再点，确认后更新当前衣橱", async t => {
  const { page, reply, queue } = await mount(t, { view: "closet" });
  const dialogs = [];
  wx.showModal = o => dialogs.push(o);
  const owned = { sakura: { until: 0 } };
  await reply("/state", state({ owned, equipped: { frame: "sakura" } }));
  page.clear();
  page.clear();
  assert.equal(dialogs.length, 1);
  dialogs[0].success({ confirm: false });
  assert.equal(queue.length, 0);
  page.clear();
  assert.equal(dialogs.length, 2);
  dialogs[1].success({ confirm: true });
  page.clear();
  assert.equal(dialogs.length, 2);
  assert.equal(queue.length, 1);
  assert.deepEqual(await reply("/equip", state({ owned })), { id: "all", remove: true });
  assert.equal(page.data.wearingCount, 0);
  assert.equal(page.data.list.length, 1);
});

test("收礼后连点查看装扮只跳一次，导航失败允许重试", async t => {
  const { page, reply } = await mount(t, { view: "social" });
  await reply("/friends", { friends: [] });
  await reply("/state", state({ gifts: [{ id: "sakura", senderName: "甲", seq: 5, createdAt: now }] }));
  page.change(tap({ field: "inboxOnly", value: 1 }));
  page.viewReceived(tap({ index: 0 }));
  const jumps = [];
  wx.navigateTo = options => jumps.push(options);
  const open = () => page.nav(tap({ view: "detail", id: page.data.received.item.id }));
  open();
  open();
  assert.equal(jumps.length, 1);
  assert.match(jumps[0].url, /view=detail&id=sakura/);
  jumps[0].fail({});
  open();
  assert.equal(jumps.length, 2);
});

test("关闭后切到同组另一款装扮，旧预览的失败回调不覆盖新预览", async t => {
  const { page, reply } = await mount(t, { view: "games", id: "skin-paws" });
  await reply("/state", state());
  await page.play();
  const failed = { ...tap({ step: page.data.step }), detail: { code: page.data.focus.code } };
  page.close();
  page.change(tap({ field: "id", value: "skin-paws-spring" }));
  await reply("/state", state());
  await page.play();
  page.previewFailed(failed);
  assert.equal(page.data.previewError, false);
  assert.equal(page.data.focus.id, "skin-paws-spring");
});

test("切后台后迟到的使用入口点击既不报错也不再打开新页面", async t => {
  const { page, links, reply } = await mount(t, { view: "games", id: "skin-paws" });
  await reply("/state", state({ owned: { "skin-paws": { until: 0 } }, equipped: { "skin-paws": "skin-paws" } }));
  page.onHide();
  page.openUsage();
  page.createMeetup();
  assert.equal(links.length, 0);
});
