const test = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/native-controller.cjs");
const {
  quickStakes,
  betFields,
  roomView,
  profileFor,
  historyView,
  detailFor,
} = require("../packages/three-card/sangong/view");
const link = require("../utils/sangong-link");
const other = require("../utils/battle-link");
const { dealDuration } = require("../packages/three-card/table/effects");

let definition;
global.Page = (def) => {
  definition = def;
};
global.wx = { getStorageSync: () => "", setStorageSync() {}, removeStorageSync() {}, showToast() {} };
require("../packages/three-card/sangong/index");

const event = (dataset) => ({ currentTarget: { dataset } });
const input = (value) => ({ detail: { value } });
function controller() {
  const page = {
    ...definition,
    data: structuredClone(definition.data),
    active: true,
    _tplRuntime: { live: () => true },
    api: { current: () => true, username: "" },
    setData(fields, next) {
      for (const [path, value] of Object.entries(fields)) {
        const keys = path.split(".");
        const last = keys.pop();
        keys.reduce((obj, k) => obj[k], this.data)[last] = value;
      }
      next?.();
    },
  };
  page.onLoad({});
  return page;
}

function table(phase = "bet", me = 1) {
  const members = ["青", "岚", "雪"].map((name, i) => ({ id: 10 + i, name, ready: true }));
  const done = phase === "done";
  const hand = {
    number: 1,
    starter: 0,
    turn: done ? -1 : 0,
    deadline: done ? 0 : 32000,
    sangong: {
      phase,
      bank: "nine",
      cap: 20,
      dealAt: 1000,
      revealAt: 2000,
      nextDealer: done ? 1 : -1,
      startVersion: 4,
    },
    players: members.map((p, i) => ({
      ...p,
      paid: i && phase !== "bet" ? 6 : 0,
      seen: done,
      cards: [
        [1, 14, 27],
        [0, 3, 26],
        [9, 10, 11],
      ][i],
      kind: ["333", "9点", "混三公"][i],
      fx: ["boom", "nine", "mixed"][i],
      bonus: 0,
      net: done ? [12, -6, -6][i] : 0,
      won: done && !i,
    })),
  };
  return {
    title: "测试局",
    limit: 6,
    me,
    code: "123456",
    members,
    version: 6,
    now: 1500,
    cap: 20,
    hand,
    sangong: { bank: "nine", timed: true },
    records: done ? [hand] : [],
  };
}

test("比三公房间默认六人，独立编辑押注封顶，房间配置取消后还原", () => {
  const p = controller();
  assert.equal(p.data.draft.limit, 6);
  assert.equal(p.data.draft.cap, 20);
  p.customCap();
  p.saveCreateValue(input("0"));
  assert.ok(p.data.roomEditor.error);
  p.saveCreateValue(input("9999"));
  assert.equal(p.data.draft.cap, 9999);
  assert.equal(p.data.isCustomCap, true);
  p.chooseCap(event({ n: 20 }));
  p.room = { version: 4 };
  p.setData({ mode: "lobby", host: true });
  p.openConfigEntry();
  p.chooseBank(event({ bank: "rotate" }));
  p.setTimer(input(true));
  p.dismiss();
  assert.equal(p.data.draft.bank, "nine");
  assert.equal(p.data.draft.timed, false);
  p.openConfigEntry();
  p.chooseBank(event({ bank: "rotate" }));
  p.send = (action, payload) => ({ action, payload });
  const { action, payload } = p.saveConfig();
  assert.equal(action, "configure");
  assert.deepEqual(payload.sangong, { bank: "rotate", timed: false, xMode: "eight", xs: [2, 3, 4, 5, 5, 6] });
  assert.equal(payload.version, 4);
  assert.equal(payload.password, undefined);
});

test("五档等距整数押注覆盖最小和最大，低封顶不重复，输入超界不发送", () => {
  assert.deepEqual(quickStakes(20), [1, 6, 11, 15, 20]);
  for (let cap = 1; cap <= 9999; cap++) {
    const options = quickStakes(cap);
    assert.equal(options.length, Math.min(cap, 5));
    assert.equal(options[0], 1);
    assert.equal(options.at(-1), cap);
    assert.ok(options.every((n, i) => Number.isInteger(n) && (!i || options[i - 1] < n)));
  }
  for (const value of ["0", "1.5", "21", "-1", "1e1", "", " 3"])
    assert.equal(betFields(value, 20).validBet, false);
  const p = controller();
  p.setData({ ...roomView(table(), 1000), sheet: "bet" });
  p.send = (action, args) => [action, args];
  p.betInput(input("21"));
  assert.equal(p.placeBet(), undefined);
  p.betInput(input("17"));
  assert.equal(p.data.customBet, true);
  assert.deepEqual(p.placeBet(), ["bet", { wager: 17 }]);
  p.chooseBet(event({ n: 11 }));
  assert.equal(p.data.customBet, false);
  assert.deepEqual(p.placeBet(), ["bet", { wager: 11 }]);
  p.setData({ needsBet: false });
  assert.equal(p.placeBet(), undefined);
});

test("庄家不押注，发牌期间与未公开手牌不能提前显示，亮牌后不再操作", () => {
  const first = roomView(table("bet", 0), 1000);
  assert.ok(!first.needsBet && !first.canReveal);
  const r = table("reveal");
  const initial = roomView(r, 1500);
  assert.ok(initial.dealing && !initial.canReveal);
  assert.ok(initial.players.every((p) => !p.kind && !p.fx && p.cards.every((c) => !c.face && !c.rank)));
  assert.equal(roomView(r, 2000, true).canReveal, false);
  assert.equal(roomView(r, 2000).canReveal, true);
  r.hand.players[1].seen = true;
  assert.equal(roomView(r, 2000).canReveal, false);
  assert.equal(roomView({ ...r, me: 2 }, 2000).players[1].fx, "nine");
});

function liveTable(t) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 5000 });
  const page = controller();
  page.subscribe = page.remember = () => {};
  return page;
}

test("分批收到押注只落一次，最后一批落桌后按剩余时间发牌，重进不重投", (t) => {
  const p = liveTable(t);
  const bet = table();
  p.receive(bet);
  assert.deepEqual(p.data.stakes, []);
  const first = structuredClone(bet);
  first.hand.players[1].paid = 15;
  p.receive(first, { action: "bet" });
  const before = p.data.stakes;
  assert.equal(before.length, 1);
  assert.equal(before[0].group.summary, "10 + 5");
  assert.ok(before[0].fly && before[0].mine);
  p.receive(structuredClone(first));
  assert.equal(p.data.stakes, before);
  t.mock.timers.tick(700);
  const next = table("reveal");
  const duration = dealDuration(3);
  next.now = next.hand.sangong.dealAt;
  next.hand.sangong.revealAt = next.now + duration;
  next.hand.players[1].paid = 15;
  let cue;
  p.audio.notice = (_, hand, timing) => (cue = timing);
  p.receive(next);
  assert.equal(p.data.stakes[0].fly, false);
  assert.ok(p.data.stakes[1].fly && p.data.dealFx.placing);
  assert.ok(cue.lag < 0 && cue.pace < 1);
  assert.equal(Math.round(p.data.dealFx.duration - cue.lag), duration);
  t.mock.timers.tick(-cue.lag);
  assert.equal(p.data.dealFx.placing, false);
  p.onHide();
  p.active = true;
  const remaining = duration + cue.lag;
  p.receive({ ...next, now: next.now + duration - remaining });
  assert.equal(p.data.dealFx.placing, false);
  assert.ok(p.data.stakes.every((s) => !s.fly));
  t.mock.timers.tick(remaining - 1);
  assert.equal(p.data.canReveal, false);
  t.mock.timers.tick(1);
  assert.equal(p.data.canReveal, true);
  assert.equal(p.data.dealFx, null);
});

test("迟到的整桌押注直接就位，不让收尾的飞筹挡住发牌或推迟亮牌", (t) => {
  const p = liveTable(t);
  p.receive(table("bet", 0));
  const next = table("reveal", 0);
  next.hand.sangong.revealAt = next.hand.sangong.dealAt + dealDuration(3);
  next.now = next.hand.sangong.revealAt - 1200;
  p.receive(next);
  assert.equal(p.data.stakes.length, 2);
  assert.ok(p.data.stakes.every((s) => !s.fly && !s.mine));
  assert.equal(p.data.dealFx.placing, false);
  t.mock.timers.tick(1199);
  assert.equal(p.data.canReveal, false);
  t.mock.timers.tick(1);
  assert.equal(p.data.canReveal, true);
});

test("同档九点按公牌数、最大牌及花色选主角，所有座位看到同一人", (t) => {
  const p = liveTable(t);
  for (const me of [0, 1, 2]) {
    const first = table("reveal", me);
    first.now = 2100;
    first.hand.number = me + 1;
    p.receive(first);
    const result = table("done", me);
    result.hand.number = me + 1;
    // K♣、2、7 为单公九，后两家为双公九，手持黑桃 K 的末家最大。
    const cards = [
      [37, 0, 5],
      [24, 10, 7],
      [11, 9, 20],
    ];
    result.hand.players.forEach((player, i) => {
      Object.assign(player, { cards: cards[i], fx: "nine", kind: i ? "双公九" : "单公九", net: i ? 6 : -12 });
    });
    p.receive(result);
    assert.equal(p.data.showcase.person.i, 2);
    assert.equal(p.data.showcase.score, "+6");
    assert.deepEqual(
      p.data.showcase.flare.flights.map((f) => f.seat),
      [0],
    );
    p.skipReveal();
  }
});

test("更多设置分开确认和取消，取消不带入试填的房间名或倍率", () => {
  const p = controller();
  const original = structuredClone(p.data.draft);
  p.openSetup();
  assert.equal(p.data.sheet, "setup");
  p.beginInlineEdit(event({ field: "title" }));
  p.saveCreateValue(input("自定义房间"));
  p.xChoose(event({ mode: "custom" }));
  p.xStep(event({ i: 2, n: 1 }));
  p.dismiss();
  assert.deepEqual(p.data.draft, original);
  p.openSetup();
  p.chooseBank(event({ bank: "rotate" }));
  p.setTimer(input(true));
  p.saveSetup();
  assert.equal(p.data.sheet, "");
  assert.equal(p.data.draft.timed, true);
  assert.equal(p.data.draft.bank, "rotate");
});

test("私看只翻自己的手牌，不发亮牌请求，别人的大牌不会挡住操作", (t) => {
  const p = liveTable(t);
  const start = table("reveal");
  start.now = start.hand.sangong.revealAt;
  start.hand.deadline = start.now + 5000;
  p.receive(start);
  assert.equal(p.data.left, 5);
  assert.equal(p.data.progress, 100);
  const actions = [];
  p.send = (action) => actions.push(action);
  p.peek();
  assert.ok(p.data.peeked && p.data.canReveal && !p.data.mine.seen);
  assert.ok(p.data.mine.cards.every((c) => c.face));
  assert.equal(p.data.mine.kind, "");
  assert.equal(p.data.showcase, null);
  assert.deepEqual(actions, []);
  assert.ok(p.data.players.every((row) => row.cards.every((c) => !c.face)));
  const peer = structuredClone(start);
  peer.hand.players[0].seen = true;
  peer.now += 1000;
  p.receive(peer);
  assert.equal(p.data.showcase, null);
  assert.equal(p.data.others.find((x) => x.i === 0).fx, "boom");
  assert.ok(p.data.peeked && p.data.mine.cards.every((c) => c.face));
  assert.equal(p.data.left, 4);
  p.reveal();
  assert.deepEqual(actions, ["reveal"]);
  const own = structuredClone(peer);
  own.hand.players[1].seen = true;
  p.receive(own, { action: "reveal" });
  assert.equal(p.data.showcase.fx, "nine");
  assert.equal(p.data.showcase.score, "");
  assert.equal(p.data.showcase.person.i, 1);
  assert.ok(!p.data.peeked && !p.data.canReveal);
  p.skipReveal();
  const done = table("done");
  p.receive(done);
  assert.equal(p.data.showcase.person.i, 2);
});

test("五种大牌都在自己亮牌时播放，私看和同版本同步不触发全屏", (t) => {
  const p = liveTable(t);
  for (const [number, [fx, kind, cards]] of [
    ["nine", "9点", [12, 0, 4]],
    ["mixed", "混三公", [9, 10, 11]],
    ["small", "小三公", [6, 19, 32]],
    ["big", "大三公", [11, 24, 37]],
    ["boom", "333", [1, 14, 27]],
  ].entries()) {
    const r = table("reveal");
    r.hand.number = number + 1;
    r.now = r.hand.sangong.revealAt;
    r.hand.deadline = r.now + 5000;
    Object.assign(r.hand.players[1], { fx: "", kind: "", cards });
    p.receive(r);
    p.peek();
    assert.equal(p.data.showcase, null);
    const shown = structuredClone(r);
    Object.assign(shown.hand.players[1], { fx, kind, seen: true });
    p.receive(shown, { action: "reveal" });
    assert.equal(p.data.showcase.fx, fx);
    assert.equal(p.data.showcase.score, "");
    p.skipReveal();
    p.receive(structuredClone(shown));
    assert.equal(p.data.showcase, null);
  }
});

test("不看牌也能直接亮牌，最后一个主动亮牌者立即看到自己的大牌", (t) => {
  const p = liveTable(t);
  const start = table("reveal");
  start.now = 2100;
  p.receive(start);
  assert.ok(!p.data.peeked);
  p.receive(table("done"), { action: "reveal" });
  assert.equal(p.data.showcase.person.i, 1);
  assert.equal(p.data.showcase.fx, "nine");
  assert.equal(p.data.showcase.score, "-6");
});

test("发牌结束后 5 秒到点主动同步，重复同步不重置时限，截止后不能再手动操作", (t) => {
  const p = liveTable(t);
  const r = table("reveal");
  r.now = r.hand.sangong.revealAt;
  r.hand.deadline = r.now + 5000;
  const syncs = [];
  p.sync = (force) => syncs.push(force);
  p.receive(r);
  t.mock.timers.tick(3100);
  p.receive({ ...r, now: r.now + 3100 });
  assert.equal(p.data.left, 2);
  t.mock.timers.tick(1899);
  assert.deepEqual(syncs, []);
  t.mock.timers.tick(1);
  assert.deepEqual(syncs, [true]);
  p.send = () => assert.fail("不能在过期后再提交");
  p.peek();
  p.reveal();
  assert.equal(p.data.peeked, false);
});

test("已亮牌后观看同桌大牌，同一舞台补齐净分与同桌大牌，回放不多算筹码", (t) => {
  const p = liveTable(t);
  const start = table("reveal");
  start.now = 2100;
  start.hand.players[1].seen = true;
  p.receive(start);
  const shown = structuredClone(start);
  shown.hand.players[0].seen = true;
  p.receive(shown);
  assert.equal(p.data.showcase.fx, "boom");
  assert.equal(p.data.showcase.score, "");
  assert.equal(p.data.showcase.mine.kind, "9点");
  assert.equal(p.data.showcase.mine.netText, "");
  assert.deepEqual(p.data.showcase.flare.flights, []);
  t.mock.timers.tick(780);
  p.receive(table("done"));
  const fx = p.data.showcase;
  assert.deepEqual(p.data.stakes, []);
  assert.equal(fx.score, "+12");
  assert.ok(fx.flare.receipt);
  assert.equal(fx.mine.netText, "-6");
  assert.deepEqual(
    fx.peers.map((p) => p.i),
    [2],
  );
  assert.deepEqual(
    fx.flare.flights.map((f) => f.group.summary),
    ["5 + 1", "5 + 1"],
  );
  p.skipReveal();
  assert.equal(p.data.showcase, null);
  t.mock.timers.tick(400);
  assert.equal(p.data.sheet, "result");
  p.replayHand(event({ i: 0 }));
  assert.deepEqual(
    p.data.showcase.flare.flights.map((f) => f.value),
    [6, 6],
  );
  assert.deepEqual(
    p.data.showcase.peers.map((p) => p.i),
    [2],
  );
  p.skipReveal();
  assert.equal(p.data.sheet, "result");
});

test("积分赛按预留额显示可用积分和可押上限，提前收官无下局庄家也能看明细", () => {
  const r = table();
  r.matchId = 11;
  r.match = { players: Object.fromEntries(r.members.map((p) => [p.id, { ...p, balance: 10 }])) };
  r.hand.players[0].reserved = 10;
  Object.assign(r.hand.players[1], { maxBet: 5, reserved: 5 });
  const d = roomView(r, 500);
  assert.deepEqual(d.betOptions, [1, 2, 3, 4, 5]);
  assert.equal(d.mine.totalText, "5");
  const p = controller();
  p.applyMatch(r, d);
  assert.equal(d.matchLeft[10], 0);
  assert.equal(d.matchLeft[11], 5);
  const h = table("done").hand;
  h.sangong.nextDealer = -1;
  const detail = detailFor(h, 11);
  assert.equal(detail.next, null);
  assert.equal(detail.personal.net, -6);
  assert.equal(detail.canNext, false);
});

test("总战绩按玩家身份跨座位统计，保留离桌人和当局庄家", () => {
  const r = table("done");
  const { hand, members } = r;
  const second = {
    ...hand,
    number: 2,
    players: [hand.players[2], hand.players[0], hand.players[1]],
    starter: 1,
  };
  const active = members.slice(1);
  const { ranking, rounds } = historyView([hand, second], active, 11);
  assert.equal(rounds[0].bank, "青");
  assert.equal(ranking[0].wins, 2);
  assert.equal(ranking[0].net, 24);
  const profile = profileFor(10, [hand, second], ranking, active);
  assert.equal(profile.history.length, 2);
  assert.ok(profile.history.every((row) => row.banker));
  assert.equal(detailFor(hand, 42).personal, null);
  assert.equal(detailFor(hand, 11, true).next.name, "岚");
});

test("加入校验及场景隔离，不能拿炸金花二维码进入比三公", () => {
  const p = controller();
  p.setCreateField("name", "访客");
  p.open(event({ sheet: "manual" }));
  p.joinCode(input("100001"));
  p.joinPassword(input("123"));
  assert.equal(p.data.joinValid, false);
  p.joinPassword(input("0123"));
  assert.equal(p.data.joinValid, true);
  const token = "A".repeat(22);
  for (const from of ["home", "recent", "discover"]) {
    const path = link.invitePath(token, from);
    assert.deepEqual(link.inviteFrom(encodeURIComponent(path)), { invite: token, from });
    assert.equal(other.inviteFrom(path), null);
    assert.equal(link.inviteFrom(other.invitePath(token, from)), null);
  }
});

test("过期续局弹窗不能替新一局作答或离桌", () => {
  const p = controller();
  const poll = { id: 8, deadline: Date.now() + 30000, answered: false };
  p.setData({ poll });
  p.decline();
  p.setData({ poll: { ...poll, id: 9 } });
  p.send = () => assert.fail("旧邀请不得提交");
  p.sync = () => "refresh";
  assert.equal(p.confirmRematchExit(), "refresh");
  assert.equal(p.data.exitPoll, 0);
});

test("游客登录恢复积分赛邀请的确认页，换号后不保留上一个账户的入场请求", () => {
  const p = controller();
  const invite = "B".repeat(22);
  p.previewMatch({ title: "积分赛", limit: 6 }, { invite, name: "访客" });
  p.pending = { action: "join", invite };
  p.resetIdentity({ token: "user1" });
  assert.equal(p.pending, null);
  assert.equal(p.data.matchIntent.title, "积分赛");
  assert.equal(p.matchFields.invite, invite);
  assert.ok(!JSON.stringify(p.data).includes(invite));
  p.api.token = "user1";
  p.resetIdentity({ token: "user2" });
  assert.equal(p.data.matchIntent, null);
  assert.equal(p.matchFields, null);
});

test("互动道具沿用牌桌组件，点击头像选实际座位，优先完成押注和发牌", () => {
  const p = controller();
  const r = (p.room = table("bet"));
  p.setData({ ...roomView(r, r.now), chatReady: true });
  p.now = () => 1500;
  p.updateProps();
  assert.equal(p.pendingProps.g, r);
  const stage = {
    sync(page, game, board, status) {
      assert.equal(board, false);
      assert.equal(game, r);
      this.page = page;
      this.status = status;
    },
    open(i) {
      this.target = i;
    },
  };
  p.selectComponent = (id) => (id === "#propStage" ? stage : null);
  p.propStageReady();
  assert.ok(stage.status.blocked);
  r.hand.players[1].paid = 4;
  p.updateProps();
  assert.ok(!stage.status.blocked);
  p.openChatReactions(event({ i: 2 }));
  assert.equal(stage.target, 2);
  p.playingDeal = true;
  p.updateProps();
  assert.ok(stage.status.blocked);
  p.playingDeal = false;
  p.now = () => 29000;
  r.hand.sangong.phase = "reveal";
  p.updateProps();
  assert.ok(stage.status.urgent);
});
