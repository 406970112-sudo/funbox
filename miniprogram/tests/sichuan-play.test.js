const test = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/native-controller.cjs");
const {
  decision,
  roomView,
  initialRules,
  statement,
  suggestedIndices,
  lastDeal,
} = require("../packages/three-card/sichuan/view");
const { choicesFor, picker, phraseAt } = require("../packages/three-card/table/chat-choices");

function page() {
  const key = require.resolve("../packages/three-card/sichuan/index");
  global.wx = {
    getStorageSync() {
      return "";
    },
    setStorageSync() {},
    showToast() {},
    getWindowInfo() {
      return { windowWidth: 390, windowHeight: 760 };
    },
  };
  let p;
  global.Page = (def) => {
    p = def;
  };
  delete require.cache[key];
  require(key);
  p.setData = function (patch, done) {
    Object.assign(this.data, patch);
    done?.();
  };
  p.onLoad({});
  p.active = true;
  p.live = () => true;
  p.api = { storage: "test" };
  return p;
}

const people = ["小满", "小林", "阿明", "花花"].map((name, i) => ({ id: i + 1, name, ready: true }));
function deal() {
  return {
    me: 1,
    members: people,
    title: "川麻",
    code: "123456",
    version: 4,
    now: 1000,
    records: [],
    rules: initialRules,
    hand: { turn: 1, number: 1, players: people },
    table: {
      players: people.map(() => ({ count: 4, lack: 0 })),
      hand: [2, 2, 13, 13],
      turn: 1,
      number: 1,
      net: [0, 0, 0, 0],
      phase: "discard",
      actions: ["discard"],
      actionId: 1010,
      deadline: 31000,
      drawn: 13,
      suggest: [2],
    },
  };
}
const evt = (data) => ({ currentTarget: { dataset: data } });

function gestureTable() {
  const p = page(), r = (p.room = deal()), sent = [];
  r.table.hand = [1, 2, 3, 4];
  r.table.drawn = 4;
  p.choose([]);
  p.send = (...args) => sent.push(args);
  return { p, sent };
}
const first = { identifier: 8, clientX: 94, clientY: 298 };
const second = { identifier: 9, clientX: 139, clientY: 400 };
const touch = (index, touches, ...changedTouches) => ({ ...evt({ index }), touches, changedTouches });

test("双指按住不同手牌，第一指上滑不得打出另一张或触发松手点按", () => {
  const { p, sent } = gestureTable();
  p.touchTile(touch(0, [first], first));
  p.touchTile(touch(2, [first, second], second));
  p.releaseTile(touch(0, [second], { ...first, clientX: 145 }));
  p.releaseTile(touch(2, [], second));
  p.tapTile(evt({ index: 2 }));
  assert.deepEqual(sent, []);
  assert.deepEqual(p.pick, []);
});

test("双指静止按住手牌后松开第二指不算上滑，紧接着的单指点按可正常选牌和出牌", () => {
  const { p, sent } = gestureTable();
  p.touchTile(touch(0, [first], first));
  p.touchTile(touch(2, [first, second], second));
  p.releaseTile(touch(2, [first], second));
  p.releaseTile(touch(0, [], first));
  assert.deepEqual(sent, []);
  const tap = () => {
    p.touchTile(touch(0, [first], first));
    p.releaseTile(touch(0, [], first));
    p.tapTile(evt({ index: 0 }));
  };
  tap();
  assert.deepEqual(p.pick, [0]);
  tap();
  assert.deepEqual(sent, [["discard", { actionId: 1010, tiles: [1] }]]);
});

test("单指滑动时混入其他触点的结束事件，不得将不同手指的坐标拼成出牌动作", () => {
  for (const end of [touch(0, [], second), touch(0, [], second, first), touch(0, [second], { ...first, clientX: 145 })]) {
    const { p, sent } = gestureTable();
    p.touchTile(touch(0, [first], first));
    p.releaseTile(end);
    p.tapTile(evt({ index: 0 }));
    assert.deepEqual(sent, []);
    assert.deepEqual(p.pick, []);
  }
});

test("手牌按下后另一个手指轻触牌桌空白处，也应中止原手势", () => {
  const { p, sent } = gestureTable();
  p.touchTile(touch(0, [first], first));
  p.tapOutsideProps({ touches: [first, second], changedTouches: [second] });
  p.releaseTile(touch(0, [], { ...first, clientX: 145 }));
  assert.deepEqual(sent, []);
});

test("切入后台中断手势，不得在松手时补出牌", () => {
  const { p, sent } = gestureTable();
  p.touchTile(touch(0, [first], first));
  p.onHide();
  p.releaseTile(touch(0, [], { ...first, clientX: 145 }));
  assert.deepEqual(sent, []);
});

test("系统取消已选牌上的触摸后，迟到的点按不能在下一次按牌时出牌", () => {
  const { p, sent } = gestureTable();
  p.choose([0]);
  p.touchTile(touch(0, [first], first));
  p.cancelTile();
  p.touchTile(touch(2, [second], second));
  p.tapTile(evt({ index: 0 }));
  p.releaseTile(touch(2, [], second));
  p.tapTile(evt({ index: 2 }));
  assert.deepEqual(sent, []);
  assert.deepEqual(p.pick, [2]);
});

test("横竖屏切换过程中松手不出牌，旋转前后单指朝桌面上滑各只出一张", () => {
  const { p, sent } = gestureTable();
  const swipe = (point) => {
    p.touchTile(touch(0, [first], first));
    p.releaseTile(touch(0, [], { ...first, ...point }));
    p.tapTile(evt({ index: 0 }));
  };
  swipe({ clientX: 145 });
  assert.deepEqual(sent.splice(0), [["discard", { actionId: 1010, tiles: [1] }]]);
  p.touchTile(touch(0, [first], first));
  p.onResize({ size: { windowWidth: 760, windowHeight: 390 } });
  p.releaseTile(touch(0, [], { ...first, clientY: 247 }));
  assert.deepEqual(sent, []);
  swipe({ clientY: 247 });
  assert.deepEqual(sent, [["discard", { actionId: 1010, tiles: [1] }]]);
  assert.deepEqual(p.pick, []);
});

test("选中的麻将牌上首次点按或滑动只收起互动栏，下一次点击才出牌", () => {
  const p = page(), r = (p.room = deal());
  p.pick = [0];
  Object.assign(p.data, decision(r, p.pick), { propTray: true });
  p.selectComponent = () => ({ sync() {}, outside() { p.data.propTray = false; } });
  const moves = [];
  p.move = (...args) => moves.push(args);
  const tile = { ...evt({ index: 0 }), touches: [{ clientX: 0, clientY: 100 }] };
  p.tapOutsideProps(tile);
  assert.equal(p.data.propTray, false);
  p.touchTile(tile);
  p.releaseTile({ changedTouches: [{ clientX: 0, clientY: 5 }] });
  p.tapTile(tile);
  assert.deepEqual(moves, []);
  p.tapOutsideProps(tile);
  p.tapTile(tile);
  assert.deepEqual(moves, [["discard", [2]]]);
});

test("同花色换三张保留重复牌，定缺后先打缺门，过期动作不能串到下一轮", () => {
  const p = page(),
    r = (p.room = deal());
  Object.assign(p.data, decision(r, []));
  assert.deepEqual(suggestedIndices([1, 2, 2, 2, 9], [2, 2, 2]), [1, 2, 3]);
  const moves = [];
  p.pick = [];
  p.move = (op, tiles) => moves.push([op, tiles]);
  p.selectTile(3, true);
  assert.deepEqual(moves, []);
  p.selectTile(0, false);
  p.operate(evt({ op: "discard", step: 1009 }));
  assert.deepEqual(moves, []);
  p.selectTile(0, false);
  assert.deepEqual(moves, [["discard", [2]]]);
  Object.assign(r.table, { phase: "swap", actions: ["exchange"], hand: [1, 2, 3, 11, 12, 13] });
  p.choose([]);
  [0, 1, 3, 2].forEach((i) => p.selectTile(i, false));
  p.operate(evt({ op: "exchange", step: 1010 }));
  assert.deepEqual(moves[1], ["exchange", [1, 2, 3]]);
});

test("可胡时过牌必须再确认一次，防止误触", () => {
  const p = page(),
    r = (p.room = deal());
  Object.assign(r.table, { phase: "hu", actions: ["win", "pass"], win: { gain: 4, fan: 2, text: "门清" } });
  p.choose([]);
  let sent = false;
  p.move = (op) => {
    sent = op;
  };
  const e = evt({ op: "pass", step: 1010 });
  p.operate(e);
  assert.equal(sent, false);
  assert.equal(p.data.sheet, "skip");
  p.operate(e);
  assert.equal(sent, "pass");
});

test("未选牌点出牌只预选，切换牌河不清除选牌，确认后只提交原动作", (t) => {
  const p = page(), r = deal();
  t.after(() => p.onUnload());
  const sent = [];
  p.send = (...args) => sent.push(args);
  r.table.players[1].lack = -1;
  r.table.players[0].river = [2, 1];
  r.table.players[2].river = [2];
  r.table.last = { i: 2, n: 2 };
  p.receive(r);
  const before = JSON.stringify(r.table);
  p.previewDiscard(evt({ step: 1009 }));
  assert.equal(p.data.selected, 0);
  const discard = evt({ step: 1010, op: "discard" });
  p.previewDiscard(discard);
  assert.deepEqual(p.pick, [0]);
  assert.equal(p.data.pickedTile.n, 2);
  assert.match(p.data.hint, /牌河已见 2 张/);
  assert.equal(p.data.seats[p.data.last.i].positionName, "下家");
  p.showRiver(evt({ i: 2 }));
  assert.equal(p.data.sheet, "river");
  p.showRiver(evt({ i: 0 }));
  assert.equal(p.data.seats[p.data.riverSeat].lastDiscard, "一万");
  p.dismiss();
  assert.deepEqual(p.pick, [0]);
  assert.equal(JSON.stringify(r.table), before);
  assert.deepEqual(sent, []);
  p.operate(discard);
  assert.deepEqual(sent, [["discard", { actionId: 1010, tiles: [2] }]]);
});

test("牌河随其他人出牌刷新，轮到自己时收起，过期手势不能出牌", (t) => {
  const p = page(), r = deal();
  t.after(() => p.onUnload());
  Object.assign(r.table, { actions: [], turn: 0 });
  p.receive(r);
  p.showRiver(evt({ i: 0 }));
  assert.equal(p.data.turnPos, 3);
  const next = structuredClone(r);
  next.version++;
  next.table.actionId++;
  next.table.turn = 2;
  next.table.players[0].river = [9];
  p.receive(next);
  assert.equal(p.data.sheet, "river");
  assert.equal(p.data.seats[p.data.riverSeat].lastDiscard, "九万");
  p.touchTile({ ...evt({ index: 0 }), touches: [{ clientX: 120, clientY: 90 }] });
  const mine = structuredClone(next);
  mine.version++;
  Object.assign(mine.table, { actionId: 1012, turn: 1, actions: ["discard"] });
  p.receive(mine);
  assert.equal(p.data.sheet, "");
  assert.equal(p.data.turnPos, 0);
  p.move = () => assert.fail("过期手势不应触发出牌");
  p.releaseTile({ changedTouches: [{ clientX: 210, clientY: 10 }] });
  assert.equal(p.data.selected, 0);
});

test("定缺数量按当前手牌统计，不改变服务器的推荐或可用操作", () => {
  const r = deal();
  Object.assign(r.table, { turn: -1, actions: ["lack"], phase: "lack", suggest: [2], gained: [2, 2, 13] });
  const before = JSON.stringify(r.table);
  const d = decision(r, []);
  assert.deepEqual(d.lackCounts, [2, 2, 0]);
  assert.equal(d.rack.filter((tile) => tile.gained).length, 3);
  assert.equal(d.turnPos, -1);
  assert.equal(JSON.stringify(r.table), before);
});

test("积分赛自动结束后仍能原桌亮牌、看明细，点总结算无需再发请求", () => {
  const p = page(),
    r = (p.room = deal());
  const net = [6, -2, -2, -2];
  const players = people.map((a, i) => ({ ...a, net: net[i], won: !i }));
  const result = {
    ...r.table,
    hand: [],
    phase: "done",
    done: true,
    net,
    actions: [],
    turn: -1,
    reason: "牌墙已空",
    players: r.table.players.map((a, i) => ({ ...a, hand: [i + 1, 13, 14, 15] })),
    log: [{ kind: "hu", from: 1, to: 0, n: 3, amount: 2 }],
  };
  const match = {
    done: true,
    completed: 1,
    players: Object.fromEntries(players.map((a) => [a.id, { ...a, balance: 10 + a.net }])),
  };
  const finished = {
    ...r,
    match,
    matchId: 2,
    version: 5,
    members: null,
    me: -1,
    hand: null,
    table: null,
    records: [{ number: 1, players, result }],
  };
  assert.equal(lastDeal(finished, result), null);
  assert.equal(roomView(finished).mode, "final");
  p.receive(finished);
  assert.equal(p.data.mode, "table");
  assert.equal(p.data.summary, "scores");
  assert.equal(p.data.lastDeal, true);
  assert.deepEqual(
    p.data.rack.map((a) => a.n),
    [2, 13, 14, 15],
  );
  assert.equal(p.data.seats[1].score, "8");
  assert.equal(p.data.log[0].score, 2);
  p.showLedger(evt({ i: 1 }));
  assert.equal(p.data.sheet, "ledger");
  assert.equal(p.data.ledger.total, -2);
  assert.equal(p.data.ledger.rows[0].amount, -2);
  p.dismiss();
  p.showTotal();
  assert.equal(p.data.mode, "final");
  assert.equal(p.data.final.mine.netText, "-2");
  assert.match(p.data.final.statement, /雀神　小满　\+6/);
  const anonymous = statement("成都茶馆", p.data.final.rows, 1, true);
  assert.doesNotMatch(anonymous, /成都茶馆|小满|小林/);
  assert.match(anonymous, /牌友1　\+6/);
});

test("同意后等待名单随其他玩家的回应更新，自己的座位保持不变", () => {
  const r = deal();
  Object.assign(r.table, { done: true, actions: [], turn: -1, phase: "done" });
  r.rematch = { id: 12, yes: [0], deadline: 31000 };
  assert.equal(roomView(r).vote.ask, true);
  r.rematch.yes.push(1, 3);
  const v = roomView(r);
  assert.equal(v.vote.ask, false);
  assert.equal(v.vote.count, 3);
  assert.equal(v.mine.pos, 0);
  assert.equal(v.seats[2].yes, false);
  assert.equal(v.seats[3].yes, true);
});

test("麻将速发和长按预览使用川麻语句，其他游戏仍显示本游戏专属内容", () => {
  const p = page();
  const choices = choicesFor(p, "normal");
  const tab = picker(choices, "quick", "川麻专属");
  const words = tab.chatPages.flatMap((g) => g.items);
  assert.equal(words.length, 9);
  assert.equal(phraseAt(p, words[0].index).phraseId, words[0].phraseId);
  assert.ok(words.some((w) => w.text === "自摸安逸"));
  assert.ok(choices.quick.every((w) => !w.game || w.game === "sichuan"));
  assert.ok(
    choicesFor({ data: { chatPulse: {}, holdem: true } }, "normal").quick.every(
      (w) => !w.game || w.game === "holdem",
    ),
  );
});

test("牌桌给底部手势条和横屏刘海留空，尺寸变化后不复用旧方向的安全区", () => {
  const p = page();
  wx.getWindowInfo = () => ({
    windowWidth: 390, windowHeight: 760, screenHeight: 844, screenWidth: 390,
    safeArea: { width: 390, left: 0, bottom: 810 },
  });
  p.resizeDesk();
  assert.equal(p.data.rotated, true);
  assert.match(p.data.deskStyle, /left:195px;top:363px;.*width:726px;/);
  p.onResize({ size: { windowWidth: 844, windowHeight: 348 } });
  assert.equal(p.data.rotated, false);
  assert.match(p.data.deskStyle, /left:422px;top:174px;/);
  wx.getWindowInfo = () => ({
    windowWidth: 844, windowHeight: 348, screenHeight: 390, screenWidth: 844,
    safeArea: { width: 750, left: 47, bottom: 369 },
  });
  p.resizeDesk();
  assert.match(p.data.deskStyle, /left:422px;top:163.5px;.*height:327px;/);
});

test("自定义底分封顶和布尔选项按保存结果回显，关闭弹窗放弃未保存的选项", () => {
  const p = page();
  p.setData({ error: "上次操作失败" });
  p.openConfigEntry();
  assert.equal(p.data.error, "");
  p.rule({ ...evt({ key: "base" }), detail: { value: "99" } });
  p.rule(evt({ key: "cap", value: 8 }));
  p.rule(evt({ key: "pointFlower", value: true }));
  p.saveRules();
  assert.equal(p.data.sheet, "");
  assert.deepEqual(p.data.rules, { ...initialRules, base: 99, cap: 8, pointFlower: true });
  assert.match(p.data.ruleSummary, /点杠花算点炮/);
  p.openConfigEntry();
  p.rule(evt({ key: "pointFlower", value: false }));
  assert.equal(p.data.options.pointFlower, false);
  p.rule(evt({ key: "cap", value: 21 }));
  p.saveRules();
  assert.equal(p.data.sheet, "config");
  p.dismiss();
  p.openConfigEntry();
  assert.deepEqual(p.data.options, p.data.rules);
});

test("加入房间逐项提示，扫码取消不报错，错误二维码可以切回手动输入", () => {
  const p = page();
  const sent = [];
  p.send = (action, fields) => sent.push({ action, fields });
  wx.scanCode = ({ fail }) => fail({ errMsg: "scanCode:fail cancel" });
  p.scan();
  assert.equal(p.data.error, "");
  wx.scanCode = ({ fail }) => fail({ errMsg: "scanCode:fail auth deny" });
  p.scan();
  assert.match(p.data.error, /相机权限/);
  wx.scanCode = ({ success }) => success({ result: "123456" });
  p.scan();
  assert.match(p.data.error, /四川麻将/);
  p.open(evt({ sheet: "manual" }));
  assert.equal(p.data.error, "");
  p.manual();
  assert.match(p.data.error, /房间码/);
  p.data.draft.code = "012345";
  p.manual();
  assert.match(p.data.error, /密码/);
  p.data.draft.joinPassword = "0123";
  p.manual();
  assert.match(p.data.error, /昵称/);
  p.data.draft.name = "  阿明 ";
  p.manual();
  assert.deepEqual(sent, [{ action: "join", fields: { code: "012345", password: "0123", name: "阿明" } }]);
});

test("战绩展示同分并列，普通场按净分、积分场按剩余积分排名", () => {
  const r = deal();
  r.records = [{ players: people.map((p, i) => ({ ...p, net: [20, 20, -10, -30][i] })) }];
  const normal = roomView(r).totals;
  assert.deepEqual(normal.map((p) => p.rank), [1, 1, 3, 4]);
  assert.equal(statement(r.title, normal, 1).match(/雀神/g).length, 2);
  r.matchId = 2;
  r.match = { players: Object.fromEntries(people.map((p, i) => [p.id, { balance: [120, 70, 120, 90][i] }])) };
  assert.deepEqual(roomView(r).totals.map((p) => [p.id, p.rank]), [[1, 1], [3, 1], [4, 3], [2, 4]]);
});
