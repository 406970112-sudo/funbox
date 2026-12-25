const test = require("node:test");
const assert = require("node:assert/strict");
const { matchData, matchMethods, standings } = require("../packages/three-card/shared/points-match");
const { buildPosterModel } = require("../utils/score-poster");

function result(holdem = false) {
  return {
    title: "悠悠周末局", roomId: "r1", code: "654321", version: 2, now: 123456, matchId: 12,
    limit: 6, cap: 20, betRule: "tiered", rules: { cap: 50, bigBlind: 4, turnSeconds: 60 },
    match: { completed: 3, done: true, players: {
      12: { id: 12, name: "悠悠", initial: 68, balance: 554, spent: 4, reward: 500,
        charges: [{ number: 0, name: "拖鞋", cost: 4, target: "明明" }],
        bonus: holdem ? 0 : -3, lastPaid: 7, lastAward: 0, lastBonus: holdem ? 0 : -3, settled: true },
      14: { id: 14, name: "明明", initial: 552, balance: 554, settled: true },
      19: { id: 19, name: "同同", initial: 33, balance: 41, exit: "timeout", exitHand: 2, settled: true },
    } },
  };
}

function pageFor(t, holdem) {
  const page = {
    ...matchMethods,
    data: { ...matchData, holdem, art: {}, draft: { name: "悠悠" }, failedAvatars: {} },
    setData(patch) { Object.assign(this.data, patch); },
    clearRoom() { this.room = null; },
    resetRoom() { this.room = null; },
    finishGameSession() {},
    stopMatchGuide() { this.stopped = true; },
    loadMatchBalance() {},
  };
  global.wx = { setClipboardData: ({ data }) => { page.copied = data; } };
  t.after(() => { delete global.wx; });
  return page;
}

test("积分榜按剩余积分排名，牌局净分含喜钱，不含入场、收藏与道具", () => {
  const rows = standings(result().match, 12);
  assert.deepEqual(rows.map(p => [p.rank, p.net, p.champion]), [[1, "-10", true], [1, "+2", true], [3, "+8", false]]);
  assert.deepEqual(rows.map(p => p.mine), [true, false, false]);
  assert.equal(rows[0].bonusText, "-3");
  assert.equal(rows[0].baseText, "-7");
  assert.equal(rows[0].spentText, "-4");
  assert.equal(rows[0].deltaText, "+486");
  assert.equal(rows[2].count, 2);
  assert.equal(rows[2].spentText, "0");
  assert.equal(rows[2].reward, 0);
});

for (const holdem of [false, true]) {
  const game = holdem ? "德州扑克" : "炸金花", unit = holdem ? "手" : "局";
  test(game + "总结算分享和复制仅传名次、净分，匿名时隐藏身份和房间名", t => {
    const page = pageFor(t, holdem);
    assert.equal(page.finishMatch(result(holdem)), true);
    assert.equal(page.stopped, true);
    const final = page.data.matchResult;
    assert.equal(final.exited, false);
    assert.equal(final.exitSummary, "同同（第 2 " + unit + "后）");
    assert.equal(final.endedByCount, false);
    page.showMatchLedger();
    assert.equal(page.data.matchLedgerOpen, true);
    assert.equal(final.mine.charges[0].name, "拖鞋");
    page.hideMatchLedger();
    page.copyMatchStatement();
    assert.match(page.copied, /悠悠周末局.*积分赛/);
    assert.match(page.copied, /第 1 名.*悠悠.*净分 -10/);
    assert.doesNotMatch(page.copied, /554|500|拖鞋|余额|收藏|道具|喜钱/);
    page.showMatchPoster();
    const poster = () => {
      const { room, rows } = page.data.matchPoster;
      assert.deepEqual(rows.map(p => p.rank), [1, 1, 3]);
      assert.ok(rows.every(p => Object.keys(p).every(k => ["rank", "name", "totalPoints", "scoreText"].includes(k))));
      const model = buildPosterModel({ room, settlementRows: rows, options: { showMoney: true, showTransfers: true } });
      assert.equal(model.gameTag, game + " · 积分赛");
      assert.match(model.metaLine, new RegExp("共 3 " + unit));
      assert.equal(model.mvp.name, "并列第一");
      assert.equal(model.mvp.primaryValue, "2 人");
      assert.deepEqual(model.rows.map(p => [p.rank, p.valueText]), [[1, "-10 分"], [1, "+2 分"], [3, "+8 分"]]);
      assert.equal(model.showTransfersBox, false);
      assert.doesNotMatch(JSON.stringify(model), /金币|amountCents|amountText/);
      assert.doesNotMatch(JSON.stringify(page.data.matchPoster), /554|500|拖鞋|balance|initial|spent|reward|charges/);
      return model;
    };
    assert.equal(poster().roomTitle, final.title);
    page.setMatchAnonymous({ detail: { value: true } });
    assert.equal(page.data.matchAnonymous, true);
    assert.doesNotMatch(JSON.stringify(poster()), /悠悠|明明|同同|头像|周末局/);
    page.copyMatchStatement();
    assert.doesNotMatch(page.copied, /悠悠|明明|同同|周末局/);
    assert.match(page.copied, /玩家 3.*净分 \+8/);
    page.closeMatchPoster();
    assert.equal(page.data.matchPoster, null);
    page.closeMatchResult();
    assert.equal(page.data.mode, "entry");
    assert.equal(page.data.matchResult, null);
  });
  test(game + "超时离场保留本人成绩，确认不足时提示整桌结束", t => {
    const page = pageFor(t, holdem);
    const r = result(holdem);
    Object.assign(r.match.players[12], { exit: "timeout", exitHand: 3, exitRank: 1 });
    page.finishMatch(r);
    const final = page.data.matchResult;
    assert.equal(final.mine.exit, "timeout");
    assert.equal(final.mine.count, 3);
    assert.equal(final.endedByCount, true);
    assert.equal(final.exited, true);
    assert.equal(final.rows.some(p => p.champion), false);
    page.copyMatchStatement();
    assert.match(page.copied, /离场时排名/);
    page.showMatchPoster();
    assert.equal(page.data.matchPoster.room.name, "离场战绩");
    r.match.done = false;
    r.match.players[19].exit = "";
    page.finishMatch(r);
    assert.equal(page.data.matchResult.endedByCount, false);
    assert.equal(page.data.matchResult.exited, true);
  });
  test(game + "第一名可为负净分，切换匿名同时移除头像", t => {
    const page = pageFor(t, holdem);
    const r = result(holdem);
    r.match.players[14].balance = 550;
    page.finishMatch(r);
    page.showMatchPoster();
    const { room, rows } = page.data.matchPoster;
    assert.ok(room.battle.avatar);
    const model = buildPosterModel({ room, settlementRows: rows });
    assert.equal(model.mvp.name, "悠悠");
    assert.equal(model.mvp.primaryValue, "-10 分");
    assert.equal(model.mvp.secondaryValue, "本场净分");
    page.setMatchAnonymous({ detail: { value: true } });
    assert.equal(page.data.matchPoster.room.battle, undefined);
    assert.doesNotMatch(JSON.stringify(page.data.matchPoster), /avatars|悠悠|同同|明明/);
  });
}

test("两款积分赛收到新邀请时自动收起规则与明细，避免挡住倒计时", t => {
  for (const holdem of [false, true]) {
    const page = pageFor(t, holdem);
    const r = result(holdem);
    r.members = [{ id: 14 }, { id: 12 }];
    r.match.done = false;
    r.match.players[12].settled = false;
    r.hand = { turn: -1, players: r.members };
    r.rematch = { id: 9, deadline: Date.now() + 30000 };
    const patch = { hand: { ended: true, rematch: !holdem, poll: { id: 9 } }, vote: holdem ? { id: 9 } : null };
    page.setData({ matchRules: true, matchLedgerOpen: true });
    page.applyMatch(r, patch);
    page.setData(patch);
    assert.equal(page.data.matchRules, false);
    assert.equal(page.data.matchLedgerOpen, false);
    page.openMatchRules();
    const update = { hand: patch.hand, vote: patch.vote };
    page.applyMatch(r, update);
    page.setData(update);
    assert.equal(page.data.matchRules, true);
  }
});

test("牌桌积分明细实时更新奖励和道具费用，已投入分仅从当前可用扣除", t => {
  const page = pageFor(t, false);
  const r = result();
  r.match.done = false;
  r.members = [{ id: 14 }, { id: 12 }];
  r.hand = { turn: 0, players: [{ id: 14, paid: 7 }, { id: 12, paid: 5 }] };
  const mine = r.match.players[12];
  Object.assign(mine, { settled: false, balance: 54, reward: 0 });
  const apply = (extra = {}) => {
    const patch = { hand: { mine: { acting: false } }, ...extra };
    page.applyMatch(r, patch);
    page.setData(patch);
  };
  apply();
  page.showMatchLedger();
  let ledger = page.data.matchLedger;
  assert.equal(ledger.available, 49);
  assert.equal(ledger.paid, 5);
  assert.equal(ledger.net, "-10");
  assert.equal(ledger.bonusText, "-3");
  assert.equal(ledger.deltaText, "-14");
  assert.equal(ledger.partial, false);
  r.match.players[12] = { ...mine, reward: 500, balance: 553, spent: 5 };
  apply();
  ledger = page.data.matchLedger;
  assert.equal(ledger.available, 548);
  assert.equal(ledger.net, "-10");
  assert.equal(ledger.deltaText, "+485");
  assert.equal(ledger.partial, true);
  r.hand.turn = -1;
  apply();
  assert.equal(page.data.matchLedger.paid, 0);
  r.rematch = { id: 1 };
  apply();
  assert.equal(page.data.matchLedgerOpen, false);
  assert.equal(page.data.matchLedger, null);
});

test("四川麻将积分赛退赛提示说明四人结算和局中托管", t => {
  const page = pageFor(t, false);
  page.setData({ sichuan: true });
  page.room = { code: "654321", match: {}, hand: { turn: 0, number: 1 } };
  let modal, command;
  wx.showModal = options => { modal = options; };
  page.live = () => true;
  page.send = action => { command = action; };
  page.leaveMatch();
  assert.match(modal.content, /托管至本局结束/);
  assert.doesNotMatch(modal.content, /弃牌/);
  modal.success({ confirm: false });
  assert.equal(command, undefined);
  page.room.hand.turn = -1;
  page.leaveMatch();
  assert.match(modal.content, /不足 4 人，全桌/);
  modal.success({ confirm: true });
  assert.equal(command, "leave");
});
