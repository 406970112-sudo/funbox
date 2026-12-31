const test = require("node:test");
const assert = require("node:assert/strict");
const { runInNewContext } = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
const { inviteFrom, invitePath } = require("../utils/battle-link");
const { project, preview, countdown } = require("../packages/three-card/table/view");
const { seatAvatar } = require("../packages/three-card/table/avatars");
const { assetUrl } = require("../utils/online-assets");
const { avatarGroups, systemAvatarIds } = require("../utils/avatar-presets");
const { announcements, BroadcastQueue } = require("../packages/three-card/table/broadcast");
const { boardEffect } = require("../packages/three-card/table/effects");
const { buildPosterModel } = require("../utils/score-poster");
const { catalog, defaults, validate } = require("../utils/template-contract");
const { discoverPath, searchTools } = require("../utils/discover-entries");
const { resolveTemplateEntry } = require("../utils/feature-entries");
const { withTemplate } = require("../utils/template-host");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const table = "packages/three-card/table/";
const key = "game.threeCard";

function game(n, me = 0) {
  const members = Array.from({ length: n }, (_, i) => ({ id: i + 1, avatar: i, name: "牌友" + i, ready: true }));
  const players = members.map((p) => ({
    ...p,
    net: -1,
    bonus: 0,
    paid: 1,
    share: 0,
    seen: false,
    won: false,
    out: "",
    last: "",
  }));
  return {
    members,
    me,
    title: "周末局",
    code: "123456",
    limit: n,
    cap: 10,
    records: [],
    hand: { number: 1, turn: 0, level: 1, round: 1, players, pot: n, events: [], deadline: 30000 },
  };
}

test("微信消息、场景码和备用二维码保留入口来源，伪造地址不能作为邀请", () => {
  const invite = "aB_-123456789012345678";
  for (const from of ["home", "recent", "discover"]) {
    const url = invitePath(invite, from);
    assert.deepEqual(inviteFrom(url), { from, invite });
    assert.deepEqual(inviteFrom(encodeURIComponent(url.slice(1).replace("invite=", "scene="))), { from, invite });
    const host = withTemplate(key, { data: {} });
    host.onLoad({ scene: from[0] + "_" + invite, from: "profile" });
    assert.equal(host._tplPlacement, from);
    assert.equal(catalog[key].feature, "three-card");
  }
  for (const bad of ["https://example.com/?invite=h_" + invite, "h_abc", "p_" + invite, "%xx"])
    assert.equal(inviteFrom(bad), null);
  assert.equal(discoverPath("threeCard", false, "recent"), "/" + table + "index?from=recent");
  assert.equal(searchTools("炸金花", { threeCard: "hidden" }).length, 0);
  assert.equal(searchTools("炸金花", { threeCard: "visible" })[0].id, "threeCard");
});

test("入口开关、位置、维护状态和可见人群均取自实时策略", async (t) => {
  const feature = {
    id: "three-card",
    enabled: true,
    maintenance: false,
    audience: "all",
    visiblePlacements: ["home"],
  };
  global.wx = {
    getStorageSync: () => "",
    setStorageSync() {},
    request(o) {
      o.success({ statusCode: 200, data: { features: [feature], viewerRole: "" } });
    },
  };
  t.after(() => {
    delete global.wx;
  });
  const status = (placement) => resolveTemplateEntry("three-card", placement, false);
  assert.equal(await status("home"), "visible");
  assert.equal(await status("discover"), "hidden");
  feature.maintenance = true;
  assert.equal(await status("home"), "maintenance");
  feature.maintenance = false;
  feature.audience = "signed_in";
  assert.equal(await status("home"), "hidden");
  feature.audience = "all";
  feature.enabled = false;
  assert.equal(await status("home"), "hidden");
});

test("看牌和亮牌按点数升序显示，A23 的 A 在最左，保留原始发牌与花色", () => {
  const room = game(3);
  const [mine, other] = room.hand.players;
  mine.seen = true;
  const labels = p => p.cards.map(c => c.rank + c.suit).join(" ");
  for (const [dealt, expected] of [
    [[46, 48, 21], "9♦ 10♥ J♦"],
    [[25, 10, 37], "Q♠ K♣ A♥"],
    [[1, 25, 26], "A♥ 2♣ 3♠"],
    [[39, 51, 40], "A♦ 2♦ 3♦"],
    [[12, 13, 38], "2♥ A♠ A♣"],
  ]) {
    mine.cards = Object.freeze(dealt);
    assert.equal(labels(project(room).hand.mine), expected);
  }
  other.cards = [9, 33, 21];
  room.hand.turn = -1;
  room.hand.winners = [1];
  const hand = project(room).hand;
  assert.equal(labels(hand.others[0]), "9♣ 10♥ J♠");
  assert.equal(labels(hand.players[1]), "9♣ 10♥ J♠");
  assert.ok(hand.players[2].cards.every(c => !c.face));
});

test("局末亮出服务端允许查看的出局手牌，播报比牌时仍收牌，其他出局者保持隐藏", () => {
  const room = game(4, 3);
  const events = [
    { kind: "duel", seat: 2, target: 0, pot: 12 },
    { kind: "pot", seat: 2, pot: 12 },
  ];
  Object.assign(room.hand, { turn: -1, winners: [2], pot: 12, events });
  const [loser, privateLoser, winner, mine] = room.hand.players;
  Object.assign(loser, { out: "比牌出局", cards: [0, 16, 32], kind: "单张" });
  privateLoser.out = "比牌出局";
  Object.assign(winner, { won: true, cards: [12, 25, 38], kind: "豹子" });
  Object.assign(mine, { out: "弃牌", cards: [2, 15, 6], kind: "对子" });
  const hand = project(room).hand;
  const [duel, pot] = announcements(hand, events, 0);
  const verdict = boardEffect(hand, events, duel);
  assert.equal(verdict.reveal, false);
  assert.equal(verdict.seats[0].hideHand, true);
  for (const fx of [boardEffect(hand, events, pot), boardEffect(hand, events, pot, true), boardEffect(hand, events)]) {
    assert.equal(fx.reveal, true);
    assert.deepEqual(fx.seats.map(p => p.hideHand), [false, true, false, false]);
    assert.deepEqual(fx.seats.map(p => p.status), ["", "比牌出局", "", ""]);
  }
  assert.ok(hand.players[1].cards.every(c => !c.face));
  assert.equal(hand.players[0].out, "比牌出局");
});

test("金花开局收起互动栏，本人行动保留原面板并同步时钟，表决和切后台收起", t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 100000});
  const page = mountBattle(t);
  const stage = require("./helpers/three-card-props.cjs")(t, page);
  const r = { ...game(4), chatEnabled: true, version: 2, now: Date.now() + 800 };
  Object.assign(r.hand, { turn: 1, deadline: r.now + 30000 });
  page.receive({ ...r, hand: null, version: 1 });
  stage.open(1);
  assert.equal(stage.data.mode, "quick");
  page.receive(r);
  assert.equal(stage.data.mode, "");
  stage.open(1, true);
  const mine = { ...r, version: 3, hand: { ...r.hand, turn: 0 } };
  page.receive(mine);
  assert.equal(stage.data.mode, "all");
  assert.equal(stage.data.turn.left, 30);
  t.mock.timers.tick(25000);
  page.tick();
  assert.equal(stage.data.turn.left, page.data.left);
  assert.equal(stage.data.turn.left, 5);
  assert.equal(stage.data.turn.danger, "超时自动弃牌");
  assert.equal(page.data.propTurn, true);
  stage.returnTable();
  assert.equal(page.data.propTray, false);
  page.openChatReactions({ currentTarget: { dataset: { i: 1 } } });
  assert.equal(stage.data.mode, "quick");
  page.receive({ ...mine, version: 4, now: mine.now + 25000,
    hand: { ...mine.hand, vote: { id: 1, yes: [0], no: -1, deadline: mine.now + 55000 } } });
  assert.equal(page.data.sheet, "poll");
  assert.equal(stage.data.mode, "");
  page.receive({ ...mine, version: 5, now: mine.now + 25000 });
  stage.open(1);
  assert.equal(stage.data.mode, "quick");
  page._tplVisible = page._tplRunning = true;
  page._tplRuntime.hide = () => {};
  page.onHide();
  assert.equal(stage.data.mode, "");
});

test("3～8 人每个视角都只有一个行动标记，倒计时按截止时间变色", () => {
  for (let n = 3; n <= 8; n++)
    for (let i = 0; i < n; i++) {
      const r = game(n, i);
      const h = project(r).hand;
      assert.equal(h.mine.i, i);
      assert.deepEqual(
        [h.mine, ...h.others].map((p) => p.i),
        Array.from({ length: n }, (_, k) => (i + k) % n),
      );
      assert.equal(h.players.filter((p) => p.acting).length, 1);
      assert.equal(h.mine.acting, i === 0);
      assert.equal(h.canVote, false);
      assert.deepEqual(
        h.mine.cards,
        [0, 1, 2].map((i) => ({ i, face: false })),
      );
      assert.equal(h.cost, 1);
      assert.equal(h.max, 5);
      r.hand.players[i].seen = true;
      r.hand.players[i].cards = [8, 25, 39];
      r.hand.level = 5;
      assert.equal(project(r).hand.canVote, false);
      r.hand.round = 2;
      const seen = project(r).hand;
      assert.equal(seen.mine.cards.map((c) => c.rank + c.suit).join(" "), "2♦ 10♠ A♥");
      assert.equal(seen.canVote, i === 0);
      assert.equal(seen.cost, 10);
      assert.equal(seen.max, 10);
      r.hand.vote = { id: 55, yes: [0], no: -1 };
      assert.equal(project(r).hand.poll.canReply, i !== 0);
    }
  for (const [left, urgency] of [
    [30, "normal"],
    [11, "normal"],
    [10, "steady"],
    [7, "steady"],
    [6, "warn"],
    [4, "warn"],
    [3, "last"],
    [1, "last"],
    [0, "expired"],
  ]) {
    assert.equal(countdown(30000, 30000 - left * 1000).urgency, urgency);
  }
  assert.equal(countdown(30000, 30001).left, 0);
  assert.equal(countdown(30000, 0).progress, 100);
  assert.equal(countdown(30000, 29000).progress, 0);
});

test("发完牌再显示手牌上方的行动提示，发牌途中保留底部倒计时", () => {
  const markup = read(table + "index.wxml");
  const arrival = markup.match(/wx:if="{{([^"]+)}}" class="turn-arrival"/)[1];
  assert.match(arrival, /fx\.kind !== 'deal'/);
  assert.match(arrival, /hand\.mine\.acting && !propTurn && !motionClass && left > 10/);
  assert.match(markup, /wx:if="{{hand\.mine\.acting}}" class="clock-pill"/);
});

test("闹钟只在本人行动时挂载，数字独立于钟身，旁观仅在行动者手牌上显示秒数", () => {
  const markup = read(table + "index.wxml");
  const fragments = read(table + "fragments.wxml");
  const styles = read(table + "countdown.wxss");
  assert.doesNotMatch(fragments, /conic-gradient|class="ring"/);
  assert.match(markup, /wx:if="{{hand.mine.acting}}" is="turn-alarm"/);
  assert.match(fragments, /hidden="{{urgency === 'normal' \|\| urgency === 'expired'}}"/);
  assert.match(fragments, /class="alarm-shell">[^]*?<\/view>\s*<view class="alarm-digit/);
  assert.match(styles, /\.battle:not\(\.motion-reduced\) \.warn \.alarm-shell/);
  assert.match(styles, /\.battle:not\(\.motion-reduced\) \.last \.alarm-shell/);
  assert.doesNotMatch(styles, /\.(?:seconds-value|alarm-digit)[^{]*\{[^}]*animation:/);
  assert.match(markup, /wx:if="{{item.acting}}" class="tag turns/);
  assert.match(markup, /wx:if="{{left <= 5}}" class="turn-segments"/);
  const spectator = markup.split('class="current watching"')[1].split('<view wx:else class="current">')[0];
  assert.match(spectator, /hand\.players\[hand\.turn\]\.name/);
  assert.doesNotMatch(spectator, /left|clock-pill/);
});

test("牌桌顶栏可直达战绩，更多菜单单独展开，打开详情后不残留", t => {
  const page = mountBattle(t);
  page.receive({ ...game(3), version: 1 });
  const header = read(table + "index.wxml").split("region.type === 'table'")[1].split('class="board ')[0];
  const [bar, menu] = header.split('wx:if="{{moreOpen}}"');
  const actions = markup => [...markup.matchAll(/<button\b[^>]*data-sheet="(\w+)"[^>]*bindtap="open"/g)].map(m => m[1]);
  assert.deepEqual(actions(bar), ["scores"]);
  assert.match(bar, /bindtap="toggleMore"/);
  assert.deepEqual(actions(menu), ["propose", "settings", "rules", "rate"]);
  assert.deepEqual([...menu.matchAll(/data-prop="(\w+)"/g)].map(m => m[1]), ["muted"]);
  assert.doesNotMatch(menu, /toggleAudio|editProps|voiceRoom/);
  assert.match(menu, /wx:if="{{hand.canVote && left}}" class="menu-link" data-sheet="propose"/);
  assert.match(menu, /<button wx:if="{{host && !match}}"[^>]*data-sheet="rate"/);
  const open = sheet => {
    page.open({ currentTarget: { dataset: { sheet } } });
    assert.equal(page.data.sheet, sheet);
    assert.equal(page.data.moreOpen, false);
    page.dismiss();
  };
  open("scores");
  assert.equal(page.data.scoreTab, "players");
  page.toggleMore();
  assert.equal(page.data.moreOpen, true);
  assert.equal(page.data.sheet, "");
  page.toggleMore();
  assert.equal(page.data.moreOpen, false);
  for (const sheet of ["history", "settings", "rules", "rate", "scores"]) {
    page.toggleMore();
    open(sheet);
  }
  assert.equal(page.rateVersion, 1);
});

test("对局设置首项是独立于互动的搓牌开关，行动时仍能从战绩查找对局记录", () => {
  const sheets = read(table + "sheets.wxml");
  const settings = sheets.split("sheet === 'settings'")[1].split('<view wx:else class="sheet ')[0];
  const beforeChat = settings.split('wx:if="{{chatReady}}"')[0];
  assert.match(beforeChat, /看牌方式[\s\S]*搓牌[\s\S]*<switch[^>]*checked="{{peekEnabled}}"[^>]*bindchange="togglePeek"/);
  assert.doesNotMatch(read(table + "index.wxml"), /togglePeek|搓牌|重新发牌/);
  assert.match(settings, /bindtap="editProps"[\s\S]*编辑常用互动[\s\S]*propPreview[\s\S]*is="prop-icon"[\s\S]*info-chevron/);
  assert.deepEqual([...settings.matchAll(/data-prop="(\w+)"/g)].map(m => m[1]), ["receive"]);
  assert.doesNotMatch(settings, /发送后保留面板/);
  assert.deepEqual([...settings.matchAll(/data-key="(\w+)"/g)].map(m => m[1]), ["music", "effects", "speech", "speaker"]);
  assert.match(settings, /wx:if="{{audioSettings.speech}}"/);
  const scores = sheets.split("sheet === 'scores'")[1].split("sheet === 'person'")[0];
  assert.match(scores, /data-sheet="history"/);
  assert.match(scores, /previousHand && !hand.vote && !wait.viewer[^>]*data-sheet="previous"/);
});

test("玩法规则默认展开首组，切换时只保留一组，再点可收起，重新打开恢复首组", t => {
  const page = mountBattle(t);
  const open = () => page.open({ currentTarget: { dataset: { sheet: "rules" } } });
  const toggle = index => page.toggleRule({ currentTarget: { dataset: { index } } });
  const expanded = () => page.data.rules[page.data.expandedRule]?.label;

  open();
  assert.equal(expanded(), "开局与计时");
  toggle(0);
  assert.equal(expanded(), undefined);
  toggle("1");
  assert.equal(expanded(), "牌型大小");
  toggle(2);
  assert.equal(expanded(), "跟注与加注");
  toggle(3);
  assert.equal(expanded(), "比牌");
  toggle(4);
  assert.equal(expanded(), "喜钱与结算");
  page.dismiss();
  open();
  assert.equal(expanded(), "开局与计时");
});

test("等待页和牌桌共用玩法规则，同回合同步保留展开项，换人行动关闭弹窗", t => {
  const page = mountBattle(t);
  const room = game(3, 1);
  const open = () => page.open({ currentTarget: { dataset: { sheet: "rules" } } });
  page.receive({ ...room, hand: null, version: 1 });
  open();
  assert.equal(page.data.expandedRule, 0);
  page.toggleRule({ currentTarget: { dataset: { index: 2 } } });
  page.receive({ ...room, version: 2 });
  assert.equal(page.data.sheet, "");
  page.toggleMore();
  open();
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.expandedRule, 0);
  page.toggleRule({ currentTarget: { dataset: { index: 3 } } });
  page.receive({ ...room, version: 3 });
  assert.equal(page.data.sheet, "rules");
  assert.equal(page.data.expandedRule, 3);
  page.receive({ ...room, hand: { ...room.hand, turn: 1 }, version: 4 });
  assert.equal(page.data.sheet, "");
});

test("非房主不能从顶栏打开总结算", t => {
  const page = mountBattle(t);
  page.receive(game(3, 1));
  page.open({ currentTarget: { dataset: { sheet: "rate" } } });
  assert.equal(page.data.sheet, "");
  assert.equal(page.rateVersion, undefined);
});

test("换人行动或收到表决时收起更多菜单，同回合同步时保留", t => {
  const page = mountBattle(t);
  const room = game(8, 2);
  page.receive({ ...room, version: 1 });
  assert.equal(page.data.moreOpen, false);
  page.toggleMore();
  page.receive({ ...room, version: 2 });
  assert.equal(page.data.moreOpen, true);
  const hand = { ...room.hand, turn: 1 };
  page.receive({ ...room, hand, version: 3 });
  assert.equal(page.data.moreOpen, false);
  page.toggleMore();
  page.receive({ ...room, hand: { ...hand, vote: { id: 20, yes: [1], no: -1 } }, version: 4 });
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.moreOpen, false);
});

function rematchRoom(n = 3) {
  const room = game(n, 1);
  Object.assign(room.hand, { turn: -1, deadline: 0, winners: [0], reason: "比牌" });
  room.records = [room.hand];
  return { ...room, version: 10, now: 5000, rematch: { id: 10, yes: [0], no: -1, deadline: 35000 } };
}

const reply = value => ({ currentTarget: { dataset: { reply: value } } });

test("3～8 人续局始终用本局结果，同意后仍可阅读，手动关闭和重进不再自动弹窗", async t => {
  for (let n = 3; n <= 8; n++) {
    const page = mountBattle(t);
    const room = rematchRoom(n);
    page.receive(room);
    assert.equal(page.data.sheet, "result");
    assert.equal(page.data.hand.poll.people.length, n);
    assert.deepEqual(page.data.hand.players.map(p => p.status), ["已同意", ...Array(n - 1).fill("待回应")]);
    assert.equal(page.data.hand.next, "牌友" + (n - 1));
    const accepted = { ...room, version: 11, now: 6000, rematch: { ...room.rematch, yes: [0, 1] } };
    let finish;
    page.api.send = () => new Promise(resolve => { finish = resolve; });
    const sending = page.respond(reply("yes"));
    assert.equal(page.data.sheet, "result");
    finish(accepted);
    await sending;
    assert.equal(page.data.sheet, "result");
    assert.equal(page.data.hand.players[1].status, "已同意");
    assert.equal(page.data.mode, "table");
    assert.equal(page.data.hand.poll.canReply, false);
    assert.equal(page.data.hand.poll.yes, 2);
    assert.equal(page.data.left, 29);
    const restored = mountBattle(t);
    restored.receive(accepted);
    assert.equal(restored.data.sheet, "");
    page.dismiss();
    const progress = n > 3 ? { ...accepted.rematch, yes: [0, 1, 2] } : accepted.rematch;
    page.receive({ ...accepted, rematch: progress, version: 12, now: 7000 });
    assert.equal(page.data.sheet, "");
    assert.equal(page.data.hand.poll.yes, n > 3 ? 3 : 2);
    page.open({ currentTarget: { dataset: { sheet: "result" } } });
    assert.equal(page.data.sheet, "result");
    page.receive({ ...accepted, rematch: progress, version: 13, now: 8000 });
    assert.equal(page.data.sheet, "result");
    const next = game(n, 1);
    next.hand.number = 2;
    next.hand.deadline = 39000;
    page.receive({ ...next, version: 14, now: 9000 });
    assert.equal(page.data.sheet, "");
    assert.equal(page.data.left, 30);
  }
});

test("收到邀请、同意推送和迟到的回执都不收起计分、给分或战绩，保留标签和牌面", t => {
  const room = rematchRoom(4);
  Object.assign(room.hand.players[1], { cards: [0, 1, 2], kind: "顺金", out: "弃牌" });
  for (const panel of ["receipt", "history", "scores"]) {
    const page = mountBattle(t);
    page.receive({ ...room, version: 9, rematch: null });
    const cards = page.data.hand.mine.cards;
    page.toggleResult(waitEvent({ panel }));
    if (panel === "scores") page.scoreTab(waitEvent({ tab: "rounds" }));
    page.receive(room);
    assert.equal(page.data.sheet, "result");
    assert.equal(page.data.resultPanel, panel);
    assert.equal(page.data.left, 30);
    assert.deepEqual(page.data.hand.mine.cards, cards);
    assert.equal(page.data.hand.mine.status, "待回应");
    page.receive({ ...room, version: 11, now: 7000, rematch: { ...room.rematch, yes: [0, 1] } });
    page.receive(room);
    assert.equal(page.data.sheet, "result");
    assert.equal(page.data.hand.mine.status, "已同意");
    assert.equal(page.data.resultPanel, panel);
    assert.equal(page.data.left, 28);
    if (panel === "scores") {
      assert.equal(page.data.scoreTab, "rounds");
      page.detail(waitEvent({ n: 1 }));
      page.goBack();
      assert.equal(page.data.sheet, "result");
      page.scoreTab(waitEvent({ tab: "players" }));
      page.player(waitEvent({ id: 2 }));
      page.detail(waitEvent({ n: 1 }));
      page.goBack();
      assert.equal(page.data.sheet, "person");
      page.goBack();
      assert.equal(page.data.sheet, "result");
    }
    page.toggleResult(waitEvent({ panel }));
    assert.equal(page.data.resultPanel, "");
  }
});

test("房主发起后留在本局结果，区分拒绝和未回应，重邀后不能用前一轮的按钮代答", t => {
  const page = mountBattle(t);
  const room = { ...rematchRoom(), me: 0 };
  page.receive({ ...room, version: 9, rematch: null });
  page.toggleResult(waitEvent({ panel: "history" }));
  page.receive(room);
  assert.equal(page.data.sheet, "result");
  assert.equal(page.data.resultPanel, "history");
  page.receive({ ...room, version: 11, rematch: { ...room.rematch, no: 2 } });
  assert.deepEqual(page.data.hand.players.map(p => p.status), ["已同意", "未回应", "不继续"]);
  assert.equal(page.data.hand.poll.declined, "牌友2");
  assert.equal(page.data.sheet, "result");
  const guest = mountBattle(t);
  guest.receive({ ...room, me: 1, version: 12, rematch: { ...room.rematch, id: 12 } });
  guest.send = () => assert.fail("不能回应旧邀请");
  guest.respond(waitEvent({ reply: "yes", poll: 10 }));
  guest.respond(waitEvent({ reply: "no", poll: 10 }));
  assert.equal(guest.data.exitPoll, 0);
});

test("按事件逐笔展示喜钱，含半分、弃牌者和相互抵消的喜钱，净分不重复加减", () => {
  const room = rematchRoom();
  const empty = project(room).hand.result;
  assert.deepEqual(empty.awards, []);
  assert.deepEqual(empty.transfers, []);
  room.hand.players[1].out = "弃牌";
  for (const [seat, player] of room.members.entries()) {
    room.hand.events.push({ kind: "bonus", seat, bonus: "顺金", amount: 5 });
    for (const p of room.members.filter(p => p.id !== player.id)) {
      room.hand.events.push({ kind: "transfer", text: p.name + " → " + player.name + " · 顺金喜钱 2.5 分" });
    }
  }
  const { result, mine } = project(room).hand;
  assert.deepEqual(result.awards, room.members.map(p => ({ kind: "顺金", name: p.name, each: 2.5, amount: 5 })));
  assert.deepEqual(result.transfers, room.hand.events.filter(e => e.kind === "transfer"));
  assert.equal(mine.bonusText, "0");
  assert.equal(mine.net, room.hand.players[1].net);
});

test("下一局仅可回看同房间本人刚结束的可见结果，不复用邀请，轮到本人时让出操作区", t => {
  const page = mountBattle(t);
  const room = rematchRoom();
  Object.assign(room.hand.players[0], { cards: [0, 1, 2], kind: "顺金" });
  page.receive(room);
  page.toggleResult(waitEvent({ panel: "scores" }));
  const next = { ...game(3, 1), version: 11, now: 7000, records: room.records };
  next.hand.number = 2;
  page.receive(next);
  assert.equal(page.data.resultPanel, "");
  assert.equal(page.data.sheet, "");
  const previous = page.data.previousHand;
  assert.equal(previous.number, 1);
  assert.equal(previous.poll, undefined);
  assert.equal(previous.players[0].kind, "顺金");
  assert.ok(previous.players[2].cards.every(c => !c.face));
  page.open(waitEvent({ sheet: "previous" }));
  assert.equal(page.data.sheet, "previous");
  page.toggleResult(waitEvent({ panel: "receipt" }));
  page.receive({ ...next, version: 12, hand: { ...next.hand, turn: 1 } });
  assert.equal(page.data.sheet, "");
  page.receive({ ...next, code: "123457", version: 13 });
  assert.equal(page.data.previousHand, null);
  page.open(waitEvent({ sheet: "previous" }));
  assert.equal(page.data.sheet, "");
});

test("关掉续局弹窗不停止计时，同版本校时后仍按原截止时间同步退房", async t => {
  const page = mountBattle(t);
  const room = rematchRoom();
  room.rematch.deadline = 36000;
  const requests = [], messages = [];
  wx.showToast = ({ title }) => messages.push(title);
  page.api.send = async cmd => {
    requests.push(cmd.action);
    return { code: room.code, left: true, now: 36001 };
  };
  page.receive({ ...room, now: 12000 });
  assert.equal(page.data.left, 24);
  page.dismiss();
  page.receive({ code: room.code, version: 10, now: 35500 });
  assert.equal(page.data.left, 1);
  assert.equal(page.data.sheet, "");
  assert.deepEqual(requests, []);
  page.offset = 36001 - Date.now();
  page.tick();
  assert.equal(page.data.left, 0);
  await Promise.resolve();
  assert.deepEqual(requests, ["sync"]);
  assert.equal(page.room, null);
  assert.equal(page.data.mode, "entry");
  assert.match(messages[0], /超时/);
});

test("续局截止后不能用旧按钮继续或提交退出确认，房主和已同意者也同步超时结果", t => {
  for (const me of [0, 1, 2]) {
    const page = mountBattle(t);
    const room = rematchRoom();
    room.rematch = { ...room.rematch, deadline: 31000, yes: [0, 2] };
    page.receive({ ...room, me, now: 30000 });
    const actions = [];
    page.send = action => actions.push(action);
    page.sync = () => actions.push("sync");
    if (me === 1) page.respond(reply("no"));
    page.offset = 31000 - Date.now();
    page.confirmRematchExit();
    page.cancelRematchExit();
    page.respond(reply("yes"));
    page.tick();
    assert.deepEqual(actions, ["sync"]);
    if (me === 1) continue;
    page.receive({
      ...room, me: me === 0 ? 0 : 1, members: [room.members[0], room.members[2]], version: 12,
      now: 32000, hand: null, rematch: null,
    });
    assert.equal(page.data.mode, "lobby");
    // 房主仍在阅读，保留只读结果。已同意且未打开结果的玩家不弹窗。
    assert.equal(page.data.sheet, me === 0 ? "previous" : "");
    assert.equal(page.data.exitPoll, 0);
  }
});

test("同桌退出导致返回房间，仍在阅读的玩家保留只读明细，按原玩家而非新座次显示离开状态", t => {
  const page = mountBattle(t);
  const room = { ...rematchRoom(4), me: 2 };
  page.receive(room);
  page.toggleResult(waitEvent({ panel: "receipt" }));
  page.respond(reply("no"));
  page.receive({ ...room, version: 11, members: room.members.filter(p => p.id !== 2), me: 1, hand: null, rematch: null });
  assert.equal(page.data.mode, "lobby");
  assert.equal(page.data.sheet, "previous");
  assert.equal(page.data.exitPoll, 0);
  assert.equal(page.data.resultPanel, "receipt");
  const previous = page.data.previousHand;
  assert.equal(previous.interrupted, true);
  assert.equal(previous.mine.id, 3);
  assert.deepEqual(previous.players.map(p => p.status), ["已同意", "已离开", "未回应", "未回应"]);
  page.send = () => assert.fail("续局已结束");
  page.confirmRematchExit();
  page.respond(reply("yes"));
  page.dismiss();
  assert.equal(page.data.previousHand, null);
  assert.equal(page.data.sheet, "");
});

test("不继续先确认，返回邀请仍待回应，同桌同意后仍能确认且只退房一次", async t => {
  const page = mountBattle(t);
  const storage = new Map();
  const events = [];
  Object.assign(wx, {
    getStorageSync: key => storage.get(key) || "",
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    reLaunch({ url, success }) { events.push(url); success(); },
    showToast({ title }) { events.push(title); },
  });
  const room = rematchRoom();
  page.receive(room);
  let finish;
  page.api.send = cmd => {
    events.push([cmd.action, cmd.poll, cmd.code]);
    return new Promise(resolve => { finish = resolve; });
  };
  page.respond(reply("no"));
  assert.deepEqual(events, []);
  assert.equal(page.data.exitPoll, 10);
  page.cancelRematchExit();
  assert.equal(page.data.sheet, "result");
  assert.equal(page.data.hand.poll.canReply, true);
  assert.equal(page.data.exitPoll, 0);
  page.respond(reply("no"));
  page.receive({ ...room, version: 11, rematch: { ...room.rematch, yes: [0, 2] } });
  const leaving = page.confirmRematchExit();
  page.confirmRematchExit();
  assert.deepEqual(events, [["leave", 10, "123456"]]);
  assert.ok(storage.get("funboxRecentScoreRoomV1"));
  finish({ left: true, code: room.code });
  await leaving;
  assert.deepEqual(events, [["leave", 10, "123456"], "/pages/index/index", "已退出房间"]);
  assert.equal(page.room, null);
  assert.equal(storage.has("funboxRecentScoreRoomV1"), false);
  assert.deepEqual(storage.get(page.api.storage), {});
});

test("续局邀请更新或房主返回等待页后，旧确认不能退出房间", t => {
  const page = mountBattle(t);
  const room = rematchRoom();
  const sent = [];
  page.send = action => sent.push(action);
  page.receive(room);
  page.respond(reply("no"));
  page.receive({ ...room, version: 12, rematch: { ...room.rematch, id: 12 } });
  page.confirmRematchExit();
  assert.equal(page.data.exitPoll, 0);
  page.respond(reply("no"));
  page.receive({ ...room, version: 13, hand: null, rematch: null });
  page.confirmRematchExit();
  assert.equal(page.data.exitPoll, 0);
  assert.equal(page.data.mode, "lobby");
  assert.deepEqual(sent, []);
});

test("续局退房失败时重新同步，仍在房间就保留选择，已离开才返回首页", async t => {
  const page = mountBattle(t);
  const room = rematchRoom();
  page.receive(room);
  const routes = [];
  wx.reLaunch = ({ url }) => routes.push(url);
  wx.showToast = () => {};
  let left = false;
  page.api.send = async cmd => {
    if (cmd.action === "leave") throw { isNetworkError: true };
    if (left) throw { code: "score_action_forbidden" };
    return room;
  };
  page.respond(reply("no"));
  await page.confirmRematchExit();
  assert.deepEqual(routes, []);
  assert.equal(page.data.busy, false);
  assert.equal(page.data.exitPoll, 10);
  assert.equal(page.room.code, "123456");
  left = true;
  await page.confirmRematchExit();
  assert.deepEqual(routes, ["/pages/index/index"]);
  assert.equal(page.room, null);
});

test("退房回执丢失，确认前发出的同步迟到也不能阻止返回首页", async t => {
  const page = mountBattle(t);
  const room = rematchRoom();
  page.receive(room);
  const routes = [];
  wx.reLaunch = ({ url }) => routes.push(url);
  wx.showToast = () => {};
  let finishOldSync;
  page.api.send = cmd => {
    if (cmd.action === "leave") return Promise.reject({ isNetworkError: true });
    if (!finishOldSync) return new Promise(resolve => { finishOldSync = resolve; });
    return Promise.reject({ code: "score_action_forbidden" });
  };
  const oldSync = page.sync();
  page.respond(reply("no"));
  await page.confirmRematchExit();
  finishOldSync(room);
  await oldSync;
  assert.deepEqual(routes, ["/pages/index/index"]);
});

test("同意续局和拒绝全场比牌仍直接回应原表决", t => {
  const page = mountBattle(t);
  const sent = [];
  page.send = (action, fields) => sent.push([action, fields.yes, fields.poll]);
  page.receive(rematchRoom());
  page.respond(reply("yes"));
  const next = game(3, 1);
  Object.assign(next.hand, { number: 2, vote: { id: 15, yes: [0], no: -1 } });
  page.receive({ ...next, version: 15, now: 0 });
  page.respond(reply("no"));
  assert.deepEqual(sent, [["respond", true, 10], ["vote", false, 15]]);
});

test("行动栏按弃牌、比牌、加注、跟注排列，跟注显示应付分数并直接提交", () => {
  const markup = read(table + "index.wxml");
  const controls = markup.match(/<view wx:else class="turn-actions">([\s\S]*?)<\/view>/)?.[1] || "";
  const buttons = [...controls.matchAll(/<button\b[\s\S]*?<\/button>/g)].map(m => m[0]);
  assert.equal(buttons.length, 4);
  assert.match(buttons[0], /data-action="fold".*bindtap="danger"/);
  assert.match(buttons[1], /bindtap="selectOpponent".*!hand.canCompare/);
  assert.doesNotMatch(markup, /data-sheet="duels"|data-action="startDuel"/);
  assert.match(buttons[2], /data-sheet="raise".*hand.capped.*>加注</);
  assert.match(buttons[3], /data-action="call".*bindtap="action".*{{region.call}} {{hand.cost}} 分/);
  const sheets = read(table + "sheets.wxml");
  assert.doesNotMatch(sheets, /普通跟注|sheet === 'bet'/);
  assert.match(sheets, /确认加注 {{price}} 分/);
});

test("弃牌先打开底部确认，取消不提交，连续确认只发送一次", async t => {
  const page = mountBattle(t);
  const room = game(4, 2);
  room.hand.turn = room.me;
  room.hand.players[2].paid = 3.5;
  page.receive({ ...room, version: 4, now: 6000 });
  const sent = [];
  page.api.send = async cmd => {
    sent.push([cmd.action, cmd.version]);
    return { ...room, version: 5, now: 8000, hand: { ...room.hand, turn: 1 } };
  };
  wx.showModal = opts => opts.success({ confirm: false });
  const fold = () => page.danger({ currentTarget: { dataset: { action: "fold" } } });
  await fold();
  assert.equal(page.data.sheet, "fold");
  assert.equal(page.data.hand.mine.paid, 3.5);
  assert.equal(page.data.left, 24);
  page.dismiss();
  await page.confirmFold();
  assert.deepEqual(sent, []);

  await fold();
  page.receive({ ...room, version: 4, now: 8000 });
  assert.equal(page.data.sheet, "fold");
  assert.equal(page.data.left, 22);
  await Promise.all([page.confirmFold(), page.confirmFold()]);
  assert.deepEqual(sent, [["fold", 4]]);
  assert.equal(page.data.sheet, "");
});

test("牌局版本变化或行动超时后，旧的弃牌确认不能提交", async t => {
  const page = mountBattle(t);
  const room = game(3);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd.action);
    return { ...room, version: 3, now: 30000, hand: { ...room.hand, turn: 2 } };
  };
  wx.showModal = opts => opts.success({ confirm: false });
  page.receive({ ...room, version: 1, now: 0 });
  await page.confirmExit("fold");
  assert.equal(page.data.sheet, "fold");
  page.receive({ ...room, version: 2, now: 5000 });
  assert.equal(page.data.sheet, "");
  await page.confirmFold();
  await page.confirmExit("fold");
  assert.equal(page.data.sheet, "fold");
  page.receive({ ...room, version: 2, now: 30000 });
  assert.equal(page.data.left, 0);
  await page.confirmFold();
  assert.deepEqual(sent, ["sync"]);
});

test("旧版已扣分的回合重连后恢复选人，取消比牌仍走原生确认", async t => {
  const page = mountBattle(t);
  const room = game(3);
  Object.assign(room.hand, { round: 2, level: 5, choosing: true });
  page.receive({ ...room, version: 1, now: 0 });
  page.dismiss();
  const modals = [];
  wx.showModal = opts => {
    modals.push(opts.confirmText);
    opts.success({ confirm: false });
  };
  await page.confirmExit("fold");
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.duel.target, -1);
  assert.equal(page.data.hand.canVote, false);
  await page.cancelCompare();
  assert.deepEqual(modals, ["取消比牌"]);
});

test("闷牌跟当前档位，看牌后翻倍，封顶仍可跟注且不能打开加注", async t => {
  const page = mountBattle(t);
  const room = game(4, 2);
  room.hand.turn = room.me;
  room.cap = 999;
  room.hand.level = 2.5;
  assert.equal(project(room).hand.cost, 2.5);
  room.hand.players[room.me].seen = true;
  assert.equal(project(room).hand.cost, 5);
  room.hand.level = 499.5;
  assert.equal(project(room).hand.cost, 999);
  room.hand.players[room.me].seen = false;
  page.receive({ ...room, version: 4, now: 0 });
  assert.equal(page.data.hand.cost, 499.5);
  assert.equal(page.data.hand.capped, true);
  assert.deepEqual(page.data.hand.raises, []);
  page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  assert.equal(page.data.sheet, "");
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    return { ...room, version: 5, now: 0, hand: { ...room.hand, turn: 3 } };
  };
  const call = { currentTarget: { dataset: { action: "call" } } };
  await Promise.all([page.action(call), page.action(call)]);
  assert.deepEqual(sent.map(c => [c.action, c.version, c.price]), [["call", 4, undefined]]);
});

test("加注只接受高于跟注的有效总分，切换预设和重新打开都清空自定义分数", async t => {
  const page = mountBattle(t);
  const room = game(3);
  room.cap = 101;
  room.hand.level = 2.5;
  page.receive({ ...room, version: 1, now: 0 });
  const open = () => page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  const type = value => page.customRaise({ detail: { value } });
  open();
  assert.equal(page.data.price, 3);
  assert.equal(page.data.hand.raises.at(-1), 50.5);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    return { ...room, version: 2, now: 0, hand: { ...room.hand, turn: 1 } };
  };
  for (const value of ["", "2", "2.5", "3.1", "51"]) {
    type(value);
    await page.confirmRaise();
    assert.equal(sent.length, 0);
  }
  type("15.5");
  page.pick({ currentTarget: { dataset: { n: 4 } } });
  assert.equal(page.data.customPrice, "");
  type("15.5");
  page.dismiss();
  open();
  assert.equal(page.data.price, 3);
  assert.equal(page.data.customPrice, "");
  type("15.5");
  await page.confirmRaise();
  assert.deepEqual(sent.map(c => [c.action, c.price]), [["raise", 15.5]]);
  assert.equal(page.data.sheet, "");
});

test("看牌后跟注翻倍、加注只允许整数，换人后不能提交旧面板", async t => {
  const page = mountBattle(t);
  const room = game(3);
  room.cap = 50;
  room.hand.level = 2;
  page.receive({ ...room, version: 1, now: 0 });
  assert.equal(page.data.hand.cost, 2);
  const next = structuredClone(room);
  next.hand.players[0].seen = true;
  page.receive({ ...next, version: 2, now: 0 });
  assert.equal(page.data.hand.cost, 4);
  page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  assert.equal(page.data.price, 5);
  page.customRaise({ detail: { value: "17.5" } });
  assert.equal(page.data.price, 0);
  page.customRaise({ detail: { value: "17" } });
  assert.equal(page.data.price, 17);
  page.receive({ ...next, version: 3, now: 0, hand: { ...next.hand, turn: 1 } });
  assert.equal(page.data.sheet, "");
  page.send = () => assert.fail("换人后不应发送下注请求");
  await page.confirmRaise();
  await page.action({ currentTarget: { dataset: { action: "call" } } });
});

test("跟注或加注立即换人，比牌选人不扣分，连续确认只发一次", async (t) => {
  const page = mountBattle(t);
  const r = game(3);
  page.receive({ ...r, version: 1, now: 0 });
  const sent = [];
  page.api.send = async (cmd) => {
    sent.push(cmd);
    const next = structuredClone(page.room);
    next.version = cmd.version + 1;
    next.now = 0;
    next.hand.turn = 1;
    return next;
  };
  const tap = (dataset) => ({ currentTarget: { dataset } });
  await page.action(tap({ action: "call" }));
  assert.equal(page.data.hand.turn, 1);
  const myTurn = round => page.receive({
    ...page.room, version: page.room.version + 1, hand: { ...page.room.hand, turn: 0, round },
  });
  myTurn(2);
  page.open(tap({ sheet: "raise" }));
  assert.equal(page.data.price, 2);
  page.pick(tap({ n: 4 }));
  assert.equal(sent.length, 1);
  await page.confirmRaise();
  assert.equal(sent[1].price, 4);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.hand.turn, 1);
  myTurn(3);
  page.selectOpponent(tap({}));
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.duel.target, -1);
  await page.compare();
  page.selectOpponent(tap({ n: 1 }));
  page.selectOpponent(tap({ n: 2 }));
  assert.equal(sent.length, 2);
  await Promise.all([page.compare(), page.compare()]);
  assert.equal(page.data.duel, null);
  assert.deepEqual(
    sent.map((c) => c.action),
    ["call", "raise", "compare"],
  );
  assert.equal(sent.at(-1).target, 2);
  assert.equal(sent.at(-1).price, undefined);
});

test("送礼确认中不能关闭原单，换手后不锁住重新打开的名片和关闭按钮", t => {
  const page=mountBattle(t);
  page.setData({sheet:"atelier",atTab:"confirm",atOrder:{itemId:"gift-boba"},atPending:true});
  page.dismiss();
  assert.equal(page.data.sheet,"atelier");
  page.setData({...page.clearAtelierPanel(),sheet:"atelier",atTab:"profile"});
  page.dismiss();
  assert.equal(page.data.sheet,"");
  assert.equal(page.data.atPending,true);
});

test("旧按钮的点击晚于房间或牌局清理时，弃牌和比牌不再触发", t => {
  const page = mountBattle(t);
  const room = game(5, 2);
  Object.assign(room.hand, { round:2, turn:2 });
  page.receive({ ...room, version:1, now:1000 });
  assert.ok(page.canChooseOpponent());
  assert.ok(page.canFold());
  for (const missing of [{...room, hand:null}, undefined]) {
    page.room = missing;
    page.selectOpponent({currentTarget:{dataset:{n:1}}});
    assert.ok(!page.data.duel);
    assert.ok(!page.canFold());
  }
});

test("比牌选人保留全部原座位，只有在局对手高亮，勾选跟随选择并在取消后消失", t => {
  const page = mountBattle(t);
  const room = game(5, 2);
  Object.assign(room.hand, { round: 2, turn: 2 });
  room.hand.players[4].out = "弃牌";
  room.hand.players[1].out = "比牌出局";
  page.receive({ ...room, version: 1, now: 1000 });

  // 读取实际座位循环和标记绑定，避免只检查 hand.others 而漏掉模板切换名单。
  const markup = read(table + "index.wxml");
  const board = markup.split('class="board ')[1].split('class="pot"')[0];
  const countExpr = board.match(/count-{{([^}]+)}}/)[1];
  const loop = board.match(/wx:for="{{([^}]+)}}"[^>]*class="seat /)[1];
  const highlight = board.match(/class="seat {{([^}]+)}}/)[1];
  const check = board.match(/wx:if="{{([^}]+)}}" class="compare-check"/)[1];
  const self = markup.match(/class="self {{([^}]+)}}/)[1];
  const choose = n => page.selectOpponent({ currentTarget: { dataset: { n } } });
  const positions = seats => seats.map(p => [p.i, p.x, p.y]);
  const original = positions(page.data.hand.others);
  function verify(available, selected) {
    const { hand, duel, count } = page.data;
    assert.equal(runInNewContext(countExpr, { hand, duel, count }), 5);
    assert.equal(runInNewContext(self, { hand, duel }), duel ? "" : "acting");
    const seats = runInNewContext(loop, { hand, duel });
    assert.deepEqual(positions(seats), original);
    const marked = (expr, value) => seats.filter(item => runInNewContext(expr, { hand, duel, item }) === value).map(p => p.i);
    assert.deepEqual(marked(highlight, "compare-available"), available);
    assert.deepEqual(marked(highlight, "compare-selected"), selected);
    assert.deepEqual(marked(check, true), selected);
  }
  verify([], []);
  choose();
  verify([3, 0], []);
  choose(3);
  verify([0], [3]);
  choose(4);
  verify([0], [3]);
  choose(0);
  verify([3], [0]);
  page.cancelCompare();
  verify([], []);
});

test("仅剩一位对手时自动选中原座位 0，取消后不扣分、不换人、不重置计时", t => {
  const page = mountBattle(t);
  const room = game(4, 2);
  Object.assign(room.hand, { round: 2, turn: 2 });
  room.hand.players[1].out = "弃牌";
  room.hand.players[3].out = "比牌出局";
  page.receive({ ...room, version: 1, now: 12500 });
  const sent = [];
  page.send = (action, fields) => sent.push([action, fields]);
  page.selectOpponent({ currentTarget: { dataset: {} } });
  assert.equal(page.data.hand.others.length, 3);
  assert.deepEqual(page.data.hand.targets.map(p => [p.i, p.x, p.y]), [[0, 50, 2]]);
  assert.equal(page.data.duel.target, 0);
  page.cancelCompare();
  assert.equal(page.data.duel, null);
  assert.equal(page.data.hand.turn, 2);
  assert.equal(page.data.left, 18);
  assert.deepEqual(sent, []);
  page.selectOpponent({ currentTarget: { dataset: { n: 0 } } });
  page.compare();
  assert.deepEqual(sent, [["compare", { target: 0 }]]);
});

test("八人桌按本人视角只列可比玩家，切换对手、状态同步和换人均校验选择", t => {
  const page = mountBattle(t);
  const room = game(8, 5);
  const choose = n => page.selectOpponent({ currentTarget: { dataset: { n } } });
  const sync = version => page.receive({ ...structuredClone(room), version, now: version * 1000 });
  page.send = () => assert.fail("不能提交失效的比牌");
  room.hand.turn = 5;
  sync(1);
  choose(6);
  assert.equal(page.data.duel, null);
  room.hand.round = 2;
  room.hand.players[7].out = "超时弃牌";
  room.hand.players[2].out = "比牌出局";
  sync(2);
  assert.deepEqual(page.data.hand.targets.map(p => p.i), [6, 0, 1, 3, 4]);
  for (const i of [5, 7, 2]) choose(i);
  assert.equal(page.data.duel, null);
  choose(6);
  choose(0);
  sync(3);
  assert.equal(page.data.duel.target, 0);
  room.hand.players[0].out = "弃牌";
  sync(4);
  assert.equal(page.data.duel.target, -1);
  page.compare();
  choose(1);
  page.offset = 30000 - Date.now();
  page.compare();
  room.hand.turn = 4;
  sync(5);
  assert.equal(page.data.duel, null);
  choose(1);
  page.compare();
  assert.equal(page.data.duel, null);
});

test("全场比牌仅在本人第二轮起封顶后开放，关闭确认保留选人，发起表决后清除选人", t => {
  const page = mountBattle(t);
  const room = game(5);
  room.hand.round = 2;
  const sync = version => page.receive({ ...structuredClone(room), version, now: 1000 });
  const propose = { currentTarget: { dataset: { sheet: "propose", action: "propose" } } };
  const sent = [];
  page.send = action => sent.push(action);
  sync(1);
  page.open(propose);
  assert.equal(page.data.sheet, "");
  room.hand.level = 5;
  sync(2);
  page.selectOpponent({ currentTarget: { dataset: { n: 3 } } });
  page.toggleMore();
  page.open(propose);
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.sheet, "propose");
  page.dismiss();
  assert.equal(page.data.duel.target, 3);
  assert.deepEqual(sent, []);
  page.toggleMore();
  page.open(propose);
  page.action(propose);
  assert.deepEqual(sent, ["propose"]);
  room.hand.vote = { id: 3, yes: [0], no: -1 };
  room.hand.proposed = true;
  sync(3);
  assert.equal(page.data.duel, null);
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.hand.canVote, false);
  room.hand.vote = null;
  sync(4);
  assert.equal(page.data.hand.canCompare, true);
  assert.equal(page.data.hand.canVote, false);
});

test("牌桌从零累计净分，实时扣除投入，局末只计一次", () => {
  const room = game(3, 1);
  const balances = () => {
    const { mine, others } = project(room).hand;
    return [mine, ...others].map((p) => p.balance);
  };
  assert.deepEqual(balances(), [-1, -1, -1]);

  const first = room.hand;
  first.turn = -1;
  first.winners = [1];
  first.players[1].net = 2;
  first.players[1].won = true;
  room.records.push(first);
  assert.deepEqual(balances(), [2, -1, -1]);

  room.hand = { ...game(3).hand, number: 2 };
  assert.deepEqual(balances(), [1, -2, -2]);
  room.hand.players[1].net = -2;
  assert.deepEqual(balances(), [0, -2, -2]);
  room.hand.players[1].net = -2.5;
  assert.deepEqual(balances(), [-0.5, -2, -2]);
});

test("改名换座回房仍累计原来的净分，汇总沿用最近昵称，逐局保留原名", () => {
  const room = game(3, 2);
  const first = room.hand;
  first.turn = -1;
  first.winners = [1];
  first.players[1].net = 2;
  first.players[1].won = true;
  room.records = [first];
  const returning = { ...room.members[1], name: "新昵称", avatarPreset: "tulip" };
  room.members = [room.members[0], room.members[2], returning];
  room.hand = {
    ...game(3).hand, number: 2,
    players: room.members.map(m => ({ ...m, net: -1, bonus: 0, paid: 1 })),
  };
  const current = project(room);
  assert.equal(current.hand.mine.balance, 1);
  assert.equal(current.totals[0].name, "新昵称");
  assert.equal(current.totals[0].image, current.hand.mine.image);

  room.hand.players[1].net = 2;
  room.hand.players[1].won = true;
  room.records.push({ ...room.hand, turn: -1, winners: [1] });
  room.hand = null;
  room.members.pop();
  room.me = 0;
  const totals = project(room).totals;
  assert.deepEqual(totals.filter(p => p.id === returning.id).map(p => [p.name, p.count, p.net]), [["新昵称", 2, 1]]);
  assert.equal(first.players[1].name, "牌友1");
});

test("本局结果固定玩家和手牌列，长昵称在头像旁单行省略", () => {
  const result = read(table + "fragments.wxml").split('name="hand-result"')[1].split('class="receipt"')[0];
  assert.match(result, /class="result-row line" wx:for="{{hand.players}}"/);
  assert.match(result, /<text class="result-name">{{item.name}}<\/text>/);
  const styles = read(table + "index.wxss");
  assert.match(styles, /\.result-row[^{]*\{[^}]*display:\s*grid/);
  assert.match(styles, /\.result-row\s*\{[^}]*grid-template-columns:\s*\d+rpx\s+\d+rpx\s+1fr/);
  const name = styles.match(/\.result-name\s*\{([^}]+)\}/)[1];
  for (const rule of ["min-width:0", "overflow:hidden", "white-space:nowrap", "text-overflow:ellipsis"])
    assert.ok(name.includes(rule), rule);
});

test("结果与续局共用同一滚动区，只有主动切换明细才改变滚动目标，回应区在滚动区外", () => {
  const controls = read(table + "index.wxml");
  const sheets = read(table + "sheets.wxml");
  const result = read(table + "fragments.wxml").split('name="hand-result"')[1];
  assert.match(controls, /hand.rematch}}" class="primary" data-sheet="result"[^>]*>.*回应邀请/);
  assert.match(sheets, /scroll-into-view="[^"]*'result-' \+ resultPanel/);
  assert.match(result, /class="row links" id="result-{{resultPanel}}"/);
  assert.match(result, /<text class="result-name">[\s\S]*?is="reply-state" data="{{status:item.status}}"/);
  assert.match(result, /class="reward result-award" wx:for="{{hand.result.awards}}"/);
  assert.match(result, /wx:if="{{hand.result.awards.length}}">　喜钱/);
  assert.doesNotMatch(result, /本局无人满足喜钱条件|is="bonuses"/);
  const footer = sheets.split("</scroll-view>").pop();
  assert.match(footer, /sheet === 'result' && hand.rematch[\s\S]*?data-reply="yes" data-poll="{{hand.poll.id}}"/);
});

test("退出候补和拒绝续局共用退出提示图，分别保留原来的取消与确认操作", () => {
  const sheets = read(table + "sheets.wxml");
  const panels = read("packages/three-card/sangong/panels.wxml");
  for (const [source, state, cancel, confirm] of [
    [sheets, "waitExit", "cancelWaitExit", "leaveWait"],
    [sheets, "exitPoll", "cancelRematchExit", "confirmRematchExit"],
    [panels, "exitPoll", "cancelRematchExit", "confirmRematchExit"],
  ]) {
    const dialog = source.split(`wx:if="{{${state}}}" class="rematch-mask"`)[1].split('class="rematch-mask"')[0];
    assert.match(dialog, /<fb-icon name="leave" size="56px"/);
    assert.ok(dialog.includes(`bindtap="${cancel}"`));
    assert.ok(dialog.includes(`bindtap="${confirm}"`));
  }
});

test("总结算的分享战绩栏吸底时沿用主题底色，保留底部安全区", () => {
  const styles = read(table + "index.wxss");
  const bottom = styles.match(/\.bottom\s*\{([^}]+)\}/)[1];
  assert.match(bottom, /position:\s*sticky/);
  assert.match(bottom, /background:[^;]*var\(--fb-canvas\)/);
  assert.doesNotMatch(bottom, /#f6f8fc/i);
  assert.match(bottom, /env\(safe-area-inset-bottom\)/);
});

test("两局汇总、含喜钱的净分、分钱尾差和对战海报使用同一份结算", () => {
  const r = game(3);
  const players = r.hand.players.map((p, i) => ({
    ...p,
    net: [-1.5, 3, -1.5][i],
    bonus: [-5, 10, -5][i],
    won: i === 1,
  }));
  const hand = { ...r.hand, players, turn: -1, winners: [1] };
  r.hand = hand;
  r.records = [hand, { ...hand, number: 2 }];
  const data = project(r);
  assert.equal(data.hand.next, "牌友0");
  assert.deepEqual(data.hand.players.map((p) => p.balance), [-3, 6, -3]);
  assert.equal(data.totals[0].bonus, 20);
  assert.equal(data.totals[0].net, 6);
  assert.equal(data.totals[0].baseText, "-14");
  const rows = preview(
    data.totals.map((p) => ({ ...p, net: p.net / 2 })),
    1,
  );
  assert.deepEqual(
    rows.map((p) => p.amount),
    [3, -1, -2],
  );
  r.hand = null;
  r.final = {
    rows: preview(data.totals, 10),
    transfers: [{ fromParticipantId: "1", toParticipantId: "2", amountCents: 30 }],
    cents: 10,
  };
  const final = project(r).final;
  const model = buildPosterModel({
    room: final.posterRoom,
    settlementRows: final.rows,
    settlementTransfers: final.transfers,
    settlementRateText: final.rateText,
  });
  assert.equal(model.rows[0].name, "牌友1");
  assert.equal(model.rows[0].amountText, "+0.60 金币");
  assert.equal(model.battle.avatar, data.totals[0].image);
  assert.equal(model.battle.frame, assetUrl("three-card/champion.png"));
  for (const list of [data.totals, rows, final.rows]) {
    assert.deepEqual(list.filter(p => p.champion).map(p => p.id), [2]);
  }
  assert.match(final.statement, /牌友0 → 牌友1 0.30 金币/);
  assert.match(final.statement, /战绩和积分流向仅供核对/);
});

test("赌神跟随累计净分首位，同分只标一人，全平不标，换算到零金币也不改变排名", () => {
  const room = game(3);
  room.records = [{ ...room.hand, winners: [1] }];
  room.hand = null;
  for (const [points, expected] of [
    [[0, 0, 0], []],
    [[-1, 0.5, 0.5], [2]],
    [[-0.5, 0.5, 0], [2]],
    [[-2, -2, 4], [3]],
  ]) {
    room.records[0].players.forEach((p, i) => { p.net = points[i]; });
    const { totals } = project(room);
    const rows = preview(totals, 1);
    if (points[0] === -0.5) assert.equal(rows[0].amount, 0);
    const { final } = project({ ...room, final: { rows, cents: 1 } });
    for (const list of [totals, rows, final.rows]) {
      assert.deepEqual(list.filter(p => p.champion).map(p => p.id), expected);
    }
    const model = buildPosterModel({ room: final.posterRoom, settlementRows: final.rows });
    assert.equal(model.mvp?.name, expected.length ? totals[0].name : undefined);
  }
  const fragments = read(table + "fragments.wxml");
  assert.match(fragments, /wx:if="{{p.champion}}"[\s\S]*?champion-frame[\s\S]*?赌神/);
  for (const name of ["amounts", "score-list"]) {
    const list = fragments.split('name="' + name + '"')[1].split("</template>")[0];
    assert.match(list, /item.champion \? 'champion-row'[\s\S]*?is="ranked-player"/);
  }
  assert.match(read(table + "sheets.wxml"), /is="score-list"/);
  for (const file of ["index.wxml", "sheets.wxml"]) assert.match(read(table + file), /is="amounts"/);
});

test("对战榜单、结算和比牌播报的图标不带可能显示成方框的变体选择符", () => {
  for (const file of ["fragments.wxml", "sheets.wxml", "index.wxml"]) {
    const icons = read(table + file).match(/.[\uFE0E\uFE0F]/gu) || [];
    assert.deepEqual(icons, [], file);
  }
});

test("桌面加注提示使用分包内样式绘制的圆形箭头，保留加注分数", () => {
  const fragments = read(table + "fragments.wxml");
  const effects = read(table + "effects.wxss");
  const flag = fragments.match(/<view wx:elif="{{notice\.kind === 'raise'}}"[^>]*>[\s\S]*?<\/text>/)?.[0] || "";
  assert.match(flag, /class="raise-icon" aria-hidden="true"/);
  assert.match(flag, /加注 {{notice\.amount}}/);
  assert.doesNotMatch(flag, /↑|<image/);
  assert.match(effects, /\.raise-icon\s*\{[^}]*border-radius:\s*50%[^}]*linear-gradient/);
});

test("系统头像仅限动物、植物、风景，旧房间和未审核分类不能引入人物头像", () => {
  const groups = [
    { label: "新分类", items: [{ id: "unknown" }] },
    { label: "植物", items: [{ id: "first" }, { id: "girl-braids" }] },
    { label: "男生", items: [{ id: "x" }] },
    { label: "风景", items: [{ id: "second" }] },
    { label: "动物", items: [{ id: "boy-cap" }, { id: "third" }] },
    { label: "女生", items: [{ id: "y" }] },
  ];
  assert.deepEqual(systemAvatarIds(groups), ["first", "second", "third"]);
  const pool = systemAvatarIds();
  for (const avatar of [undefined, -1, ...pool.keys(), pool.length]) {
    const legacy = seatAvatar({ avatar });
    assert.equal(legacy.presetKey, "avatars/" + (pool[avatar] || pool[0]) + ".jpg");
    for (const { items, label } of avatarGroups) {
      if (!["男生", "女生"].includes(label)) continue;
      for (const { id } of items) assert.deepEqual(seatAvatar({ avatar, avatarPreset: id }), legacy);
    }
  }
  assert.deepEqual(seatAvatar({ avatar: 2, avatarPreset: "removed" }), seatAvatar({ avatar: 2 }));
  const chosen = "https://www.xwhub.cn/avatars/girl-braids.jpg";
  assert.equal(seatAvatar({ avatar: 2, avatarUrl: chosen }).image, chosen);
});

test("服务端随机名单和在线头像与个人资料分类同步", () => {
  const { execFileSync } = require("node:child_process");
  execFileSync(process.execPath, [path.join(root, "../scripts/sync-mini-avatars.cjs"), "--check"]);
});

test("等待页和牌桌用首启清单解析所有自选预设，保留账号地址作为后备", () => {
  const room = game(3);
  const avatarUrl = "/avatars/upload-123.jpg";
  for (const { items } of avatarGroups) {
    for (const { id } of items) {
      const image = assetUrl("avatars/" + id + ".jpg");
      assert.match(image, /^https:\/\/xwhub\.cn\/miniprogram\/avatars\/.+\.[a-f0-9]{40}\.jpg$/);
      for (const player of [room.members[1], room.hand.players[1]]) {
        Object.assign(player, { avatarUrl, avatarPreset: id });
      }
      const lobby = project({ ...room, hand: null });
      const table = project(room);
      for (const player of [lobby.members[1], table.hand.others[0]]) {
        assert.equal(player.presetKey, "avatars/" + id + ".jpg");
        assert.equal(player.photo, false);
        assert.equal(player.image, image);
        assert.equal(player.fallbackImage, "https://www.xwhub.cn" + avatarUrl);
      }
    }
  }
  assert.equal(seatAvatar({ avatarUrl, avatarPreset: "removed" }).image, "https://www.xwhub.cn" + avatarUrl);
});

test("同桌玩家自选的头像贯穿等待、牌桌、战绩、结算和海报，离桌后仍可查看", () => {
  const room = game(3, 2);
  const avatarUrl = "/avatars/selected.jpg";
  const image = "https://www.xwhub.cn" + avatarUrl;
  room.members[0].avatarUrl = room.hand.players[0].avatarUrl = avatarUrl;
  room.members[1].avatarPreset = room.hand.players[1].avatarPreset = "tulip";
  room.hand.players[0].net = 2;
  room.hand.turn = -1;
  room.hand.winners = [0];
  room.records = [room.hand];
  const data = project(room);
  const fallback = project(game(3)).members[0].image;
  const rows = preview(data.totals, 100);
  const { final } = project({ ...room, me: 1, members: room.members.slice(1), hand: null, final: { rows, cents: 100 } });
  for (const list of [data.members, data.hand.players, data.hand.result.players, data.totals, rows, final.rows]) {
    assert.equal(list[0].image, image);
    assert.equal(list[0].fallbackImage, fallback);
    assert.equal(list[1].image, assetUrl("avatars/tulip.jpg"));
  }
  assert.equal(final.posterRoom.battle.avatar, image);
  assert.equal(final.posterRoom.battle.fallback, fallback);
});

test("本人是赌神时优先用本机保存的头像，未设置头像时保留房间分配的图案", t => {
  const page = mountBattle(t);
  const room = game(3);
  const rows = preview(room.hand.players.map((p, i) => ({ ...p, net: [4, -2, -2][i] })), 100);
  const { final } = project({ ...room, hand: null, final: { rows, cents: 100 } });
  Object.assign(page.data, {
    final, self: room.members[1], accountInitial: "林", avatarUrl: "local.jpg", avatarFallbackUrl: "account.jpg",
  });
  let patch;
  page.setData = update => { patch = update; };
  page.poster();
  assert.deepEqual(patch, { posterOpen: true });
  assert.equal(final.posterRoom.battle.avatar, rows[0].image);
  page.data.self = room.members[0];
  page.data.avatarUrl = "";
  page.poster();
  assert.deepEqual(patch, { posterOpen: true });
  page.data.avatarUrl = "local.jpg";
  page.poster();
  assert.equal(patch["final.posterRoom.battle.avatar"], "local.jpg");
  assert.equal(patch["final.posterRoom.battle.fallback"], "account.jpg");
  assert.equal(patch["final.posterRoom.battle.initial"], "林");
  Object.assign(final.rows[0], { avatarUrl: "/avatars/new.jpg", image: "https://www.xwhub.cn/avatars/new.jpg" });
  page.poster();
  assert.deepEqual(patch, { posterOpen: true }, "旧缓存不能覆盖另一台设备上传的新头像");
});

test("对战和记分房共用滑块和建房信息卡，人数、跟注规则与封顶同卡显示", () => {
  const markup = read(table + "index.wxml");
  const styles = read(table + "index.wxss");
  for (const page of [markup, read("templates/score-entry-tabs.wxml")]) {
    assert.match(page, /<import src="\/templates\/room-mode-tabs\.wxml"/);
    assert.match(page, /<template [^>]*is="room-mode-tabs"/);
  }
  const tabs = read("templates/room-mode-tabs.wxml");
  assert.match(tabs, /class="mode-tabs-thumb"[^>]*translateX\(\{\{mode === 'join' \? '100%' : '0%'/);
  for (const css of [styles, ...["mahjong", "poker", "general"].map(name => read("pages/score/" + name + "/index.wxss"))]) {
    assert.ok(css.includes('@import "../../../templates/score-entry.wxss";'));
  }
  assert.doesNotMatch(styles, /\.tabs\b|\.mode-tabs-thumb\s*\{/);
  const form = markup.slice(markup.indexOf('class="room-create"'), markup.indexOf('class="join-stack"'));
  assert.match(form, /is="room-create-info".*battle:true, name:draft.title, nickname:draft.name, password:draft.password/);
  assert.equal(form.match(/class="create-card create-options/g).length, 1);
  assert.match(form, /人数上限.*?bindtap="chooseLimit".*?跟注规则.*?bindtap="chooseBetRule".*?单次封顶/s);
  assert.match(form, /闷牌最多.*draftBets.blindMax.*看牌最多.*draftBets.seenMax/);
  for (const control of ['bindtap="chooseCap"', 'data-field="cap"', 'data-sheet="rules"', 'bindtap="create"']) assert.ok(form.includes(control), control);
  assert.doesNotMatch(form, /class="(?:box|bottom)\b/);
});

test("对战和记分房共用扫码手机，加入页保留扫码和手动输入两种方式", () => {
  const markup = read(table + "index.wxml");
  const join = markup.slice(markup.indexOf('class="join-stack"'), markup.indexOf("region.type === 'seats'"));
  for (const page of [join, read("pages/score/poker/index.wxml")])
    assert.match(page, /<include src="\/templates\/score-scan\.wxml"/);
  assert.match(read("templates/score-scan.wxml"), /<fb-asset [^>]*src="icons\/scan\.png"/);
  assert.match(join, /<template is="cards"/);
  assert.match(join, /src="{{art\.pot}}"/);
  assert.doesNotMatch(markup, /(?:scan|keyboard)-clay\.png/);
  assert.match(join, /bindtap="scan"/);
  assert.match(join, /data-sheet="manual" bindtap="open"/);
});

test("牌桌结算、比牌和底池播报共用发牌皇冠，首启清单提供同款图", () => {
  const markup = read(table + "index.wxml");
  const fragments = read(table + "fragments.wxml");
  assert.doesNotMatch(markup + fragments, /[\u265b\u{1f451}]/u);
  assert.match(markup, /class="prize">\s*<template is="dealer-crown"/);
  assert.match(markup, /class="b-face b-left">[\s\S]*?notice.kind === 'duel'}}" is="dealer-crown"/);
  assert.match(fragments, /class="victory">\s*<template is="dealer-crown"/);
  assert.match(fragments, /class="action-flag gold-flag win-flag">\s*<template is="dealer-crown"/);
  assert.match(fragments, /<template name="dealer-crown">\s*<image [^>]*src="{{art\.dealer}}"[^>]*>\s*<fb-asset wx:else [^>]*src="three-card\/dealer-crown\.png"/);
  assert.ok(assetUrl("three-card/dealer-crown.png"));
  assert.match(read("packages/three-card/holdem/cards.wxml"), /src="three-card\/dealer-crown\.png"/);
});

test("不同屏幕上完整等比显示牌桌，加载前后的桌面比例一致", () => {
  const image = read(table + "index.wxml").match(/<image\b[^>]*\bsrc="{{art\.felt}}"[^>]*>/)?.[0];
  assert.equal(image?.match(/\bmode="([^"]+)"/)?.[1], "aspectFit", "桌沿不能拉伸或裁切");
  const fallback = read(table + "index.wxss").match(/\.felt-fallback\s*\{([^}]+)\}/)?.[1];
  const ratio = fallback?.match(/aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/);
  assert.ok(ratio, "无缓存时也应保持牌桌的宽高比");
  const bytes = fs.readFileSync(miniAssetSource("three-card/blue-table.png"));
  const { width, height, data } = require("pngjs").PNG.sync.read(bytes);
  assert.equal(width * Number(ratio[2]), height * Number(ratio[1]));
  assert.equal(data[3], 0, "桌沿外侧需要透明");
});

test("炸金花入口共用在线图标，模板和分享卡使用可解码的在线图片", (t) => {
  const { PNG } = require("pngjs");
  const cfg = require("../project.config.json").packOptions;
  const art = "three-card/";
  const icon = "points/battle-cards.png";
  assert.equal(require("../utils/home-layout").CARDS.find(item => item.id === "threeCard").icon, icon);
  for (const file of ["pages/discover/panel.wxml", "templates/discover-entry.wxml", table + "index.wxml", table + "lobby.wxml"])
    assert.ok(read(file).includes('src="' + icon + '"'), file);
  const css = read("templates/discover-entry.wxss");
  for (const theme of ["theme-winter", "theme-new-year", "role-skin", "festive"])
    assert.ok(css.includes("." + theme + " .battle-entry"));
  assert.ok(!cfg.include.some(x => x.value.startsWith("packages/three-card/")));
  const page = mountBattle(t);
  assert.equal(page.onShareAppMessage().imageUrl, assetUrl("three-card/share.png"));
  const files = new Set([icon, art + "share.png"]);
  const expected = {
    card: "card", chip: "chip", chips: "chips", felt: "blue-table", pot: "pot", champion: "champion", dealer: "dealer-crown",
    alarm: "turn-alarm", hammer: "turn-hammer", digits: "turn-digits", look: "look-eye",
  };
  for (const file of [table + "index.wxml", table + "lobby.wxml", table + "config.wxml", table + "sheets.wxml", table + "fragments.wxml", "templates/battle-avatar.wxml", "templates/score-scan.wxml"]) {
    const markup = read(file);
    for (const [, src] of markup.matchAll(/<fb-asset\b[^>]*?\bsrc="(icons\/[^"]+)"/g)) files.add(src);
    for (const [, src] of markup.matchAll(/<image\b[^>]*?\bsrc="([^"]+)"/g)) {
      assert.ok(src.startsWith("{{"), "静态图片应使用 fb-asset " + src);
      const slot = /^{{art\.(\w+)}}$/.exec(src)?.[1];
      if (slot && slot !== "icons") files.add(art + expected[slot] + ".png");
    }
    for (const [call] of markup.matchAll(/<template [^>]*is="(?:amounts|cards|turn-alarm|tableEffects|ranked-player|dealer-crown)"[^>]*>/g)) {
      assert.match(call, /data="{{art[,:]/);
    }
  }
  for (const name of Object.values(expected)) assert.ok(files.has(art + name + ".png"), name);
  const room = game(8);
  const avatars = project(room).hand.players.map(p => p.image);
  assert.deepEqual(project({ ...room, hand: null }).members.map(m => m.image), avatars);
  assert.equal(new Set(avatars).size, 8);
  const pool = avatarGroups.filter(group => ["动物", "植物", "风景"].includes(group.label)).flatMap(group => group.items.map(item => item.id));
  assert.deepEqual(systemAvatarIds(), pool);
  for (const src of avatars) assert.ok(pool.some(id => assetUrl("avatars/" + id + ".jpg") === src), src);
  for (const group of avatarGroups) {
    for (const { id } of group.items) {
      if (pool.includes(id)) assert.equal(seatAvatar({ avatar: 0, avatarPreset: id }).image, assetUrl("avatars/" + id + ".jpg"));
      files.add("avatars/" + id + ".jpg");
    }
  }
  for (const src of files) {
    assert.ok(assetUrl(src), src);
    const bytes = fs.readFileSync(miniAssetSource(src));
    if (src.endsWith(".jpg")) {
      assert.equal(bytes.readUInt16BE(), 0xffd8, src);
      assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, src);
      continue;
    }
    assert.ok(src.endsWith(".png"), src);
    const { data, width, height } = PNG.sync.read(bytes);
    if (src === art + "chips.png") {
      assert.deepEqual([width, height], [6 * 144, 8 * 108]);
      for (let y = 0; y < height; y += 108) {
        for (let x = 0; x < width; x += 144) {
          assert.equal(data[(y * width + x) * 4 + 3], 0, "筹码边角透明");
          assert.equal(data[((y + 54) * width + x + 72) * 4 + 3], 255, "筹码中心可见");
        }
      }
    }
    if (src === art + "turn-alarm.png" || src === art + "turn-hammer.png") {
      assert.equal(width, height);
      assert.equal(data[3], 0, "闹钟外侧需透明");
    }
    if (src === art + "turn-digits.png") {
      assert.equal(width, height * 10);
      for (let digit = 0; digit < 10; digit++) {
        let visible = 0;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < height; x++) {
            const i = (y * width + digit * height + x) * 4;
            if (data[i + 3] >= 128 && data[i + 2] > 200) visible++;
          }
        }
        assert.ok(visible > height * height * .08, "橙色表盘上数字 " + (digit + 1) + " 可见");
      }
    }
    if (src === art + "share.png") {
      assert.equal(width * 4, height * 5);
      assert.ok(width >= 500 && height >= 400);
    }
    const backgrounds = src.endsWith("scan-white.png") ? [[45,91,255]] :
      src === icon ? [[255,227,210], [229,239,255], [215,231,251]] :
      src.startsWith(art) && !src.endsWith("blue-table.png") ? [[35,123,230]] : [[255,255,255]];
    if (src === art + "pot.png" || src === art + "card.png") backgrounds.push([255,255,255]);
    if (src === art + "dealer-crown.png") {
      assert.equal(data[3], 0, "发牌皇冠外侧需透明");
      backgrounds.push([255,254,246], [255,228,161], [255,189,69], [255,191,72], [16,46,101]);
    }
    if (src === art + "look-eye.png") {
      assert.equal(width, height, "看牌图标须为正方形");
      assert.equal(data[3], 0, "看牌图标外侧需透明");
      backgrounds.push([255,247,223], [255,245,184], [209,250,229], [16,46,101]);
    }
    if (src === art + "champion.png") {
      assert.equal(data[(Math.floor(height / 2) * width + Math.floor(width / 2)) * 4 + 3], 0, "皇冠中间须露出头像");
      backgrounds.push([255,232,171], [255,249,230], [67,40,24], [17,24,39]);
    }
    for (const background of backgrounds) {
      let visible = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i+3] >= 128 && background.some((c,j) => Math.abs(c - data[i+j]) > 64)) visible++;
      assert.ok(visible > width * height * .1, src + " on " + background);
    }
  }
  assert.match(read(table + "index.wxml"), /<include src="\.\/lobby\.wxml"/);
  assert.match(read(table + "lobby.wxml"), /open-type="share"/);
});

test("房主底栏与麻将共用模板，按三人全员准备开局，返回首页保留房间，取消需要确认", async t => {
  const page = mountBattle(t);
  for (const file of ["pages/score/room/index.wxml", table + "index.wxml"]) {
    assert.match(read(file), /<import src="\/templates\/lobby-host-actions.wxml"/);
    assert.match(read(file), /is="lobby-host-actions"/);
  }
  assert.ok(read(table + "index.wxss").includes('@import "../../../templates/room-lobby.wxss";'));
  const calls = [];
  page.send = action => calls.push(action);
  page.receive({ ...game(2), hand: null, limit: 6, version: 1 });
  page.startRoom();
  const room = { ...game(3), hand: null, limit: 6, version: 2 };
  room.members[2].ready = false;
  page.receive(room);
  page.startRoom();
  assert.deepEqual(calls, []);
  page.receive({ ...game(3), hand: null, limit: 6, version: 3 });
  page.startRoom();
  assert.deepEqual(calls, ["start"]);
  wx.reLaunch = ({ url }) => calls.push(url);
  page.goHome();
  assert.equal(page.room.code, "123456");
  wx.showModal = opts => opts.success({ confirm: false });
  await page.cancelRoom();
  assert.deepEqual(calls, ["start", "/pages/index/index"]);
  wx.showModal = opts => opts.success({ confirm: true });
  await page.cancelRoom();
  assert.equal(calls.at(-1), "close");
});

test("等待、牌桌、播报和战绩按本人 ID 使用本机头像，图片失效后回退到账号图片和在线预设", async t => {
  const page = mountBattle(t);
  const user = { id: "me", displayName: "阿林", presetAvatarPath: "wxfile://usr/me.jpg", avatarUrl: "/avatars/lin.jpg" };
  wx.getStorageSync = k => ({ accessToken: "signed", funboxUser: user })[k] || "";
  wx.request = opts => {
    if (opts.url.includes("/miniprogram/page-entry/game.threeCard?placement=home&contract=3")) {
      opts.success({ statusCode: 200, data: { access: "visible", pageKey: key, revision: 1,
        ...validate(key, defaults[key]), viewerRole: "normal", features: [
        { id: "three-card", enabled: true, maintenance: false, visiblePlacements: ["home"], audience: "all" }
      ] } });
    } else opts.fail({ errMsg: "offline" });
  };
  page.active = false;
  page._tplRuntime = null;
  page.onLoad({ from: "home" });
  try {
    await page.onShow();
    assert.equal(page.data.avatarUrl, user.presetAvatarPath);
    assert.equal(page.data.accountInitial, "阿");
    page.receive({ ...game(3, 2), hand: null, version: 1 });
    assert.equal(page.data.self.id, 3);
    const fallback = src => page.handleAvatarError({ currentTarget: { dataset: { src } } });
    fallback(user.presetAvatarPath);
    assert.equal(page.data.avatarUrl, "https://www.xwhub.cn/avatars/lin.jpg");
    fallback(user.presetAvatarPath);
    assert.ok(page.data.avatarUrl);
    fallback(page.data.avatarUrl);
    assert.equal(page.data.avatarUrl, "");
    assert.equal(page.data.accountInitial, "阿");
    const src = page.data.members[0].image;
    page.handleSeatAvatarError({ currentTarget: { dataset: { id: 1, src } } });
    assert.deepEqual(page.data.failedAvatars, { 1: { src, path: "" } });
    for (const file of ["index.wxml", "lobby.wxml", "sheets.wxml"]) {
      assert.match(read(table + file), /<import src="\.\/fragments\.wxml"/);
      assert.match(read(table + file), /is="battle-avatar".*avatarUrl, avatarFallbackUrl, failedAvatars/);
    }
    for (const file of ["index", "lobby", "sheets", "fragments", "voice", "chat"]) {
      assert.ok(read(table + file + ".wxml").includes('<import src="/templates/battle-avatar.wxml"'));
    }
    const fragments = read("templates/battle-avatar.wxml");
    assert.match(fragments, /p.id === self.id && avatarUrl/);
    assert.match(fragments, /data-src="{{avatarUrl}}".*binderror="handleAvatarError"/);
    assert.match(fragments, /p.photo && failedAvatars\[p.id\].src !== p.image.*src="{{p.image}}"/);
    assert.match(fragments, /src="{{failedAvatars\[p.id\].path}}"/);
    assert.match(fragments, /<fb-asset wx:else class="{{size}}" src="{{p.presetKey}}".*p.fallbackImage/);
  } finally {
    page.onUnload();
  }
});

test("房主加载相册头像失败时只补下载一次，换图后不使用迟到的旧照片", t => {
  const page = mountBattle(t);
  const requests = [];
  wx.downloadFile = options => requests.push(options);
  const room = game(3);
  const photo = version => {
    room.members[1].avatarUrl = "/avatars/photo-" + version + ".jpg";
    page.receive({ ...room, hand: null, version });
    return page.data.members[1].image;
  };
  const fail = (src, temp) => page.handleSeatAvatarError({ currentTarget: { dataset: { id: 2, src, temp } } });
  const old = photo(1);
  fail(old);
  fail(old);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, old);
  const src = photo(2);
  fail(src);
  requests[0].success({ statusCode: 200, tempFilePath: "wxfile://old" });
  assert.deepEqual(page.data.failedAvatars[2], { src, path: "" });
  requests[1].success({ statusCode: 200, tempFilePath: "wxfile://new" });
  fail(old);
  assert.deepEqual(page.data.failedAvatars[2], { src, path: "wxfile://new" });
  fail(src, "wxfile://new");
  assert.deepEqual(page.data.failedAvatars[2], { src, path: "" });
  assert.equal(requests.length, 2);
});

test("对战分享卡说明游戏、房间、免密加入方式和小程序名，满座后不转发邀请凭证", t => {
  const page = mountBattle(t);
  const invite = "aB_-123456789012345678";
  page._tplPlacement = "recent";
  const room = { ...game(3), hand: null, invite, limit: 6 };
  page.room = room;
  const card = page.onShareAppMessage();
  assert.equal(card.title, "来【你的功能盒】玩炸金花，点击免密加入「" + room.title + "」");
  assert.equal(card.imageUrl, assetUrl("three-card/share.png"));
  assert.deepEqual(inviteFrom(card.path), { from: "recent", invite });
  for (const patch of [{ me: 1 }, { limit: 3 }, { hand: {} }, { final: {} }]) {
    page.room = { ...room, ...patch };
    const generic = page.onShareAppMessage();
    assert.equal(generic.path, "/packages/three-card/table/index?from=recent");
    assert.match(generic.title, /【你的功能盒】.*炸金花/);
    assert.doesNotMatch(generic.title, /加入/);
  }
});

test("对战只在请求小程序码时传递实际微信版本", async t => {
  const { session } = require("../packages/three-card/table/api");
  const urls = [];
  global.wx = {
    getStorageSync: () => "token",
    request(opts) { urls.push(opts.url); opts.success({ statusCode: 200, data: {} }); },
  };
  t.after(() => { delete global.wx; });
  const api = session("discover");
  for (const envVersion of ["trial", "develop", "release", "unknown"]) {
    wx.getAccountInfoSync = () => ({ miniProgram: { envVersion } });
    await api.send({ action: "qr" });
    const query = new URL(urls.pop()).searchParams;
    assert.equal(query.get("placement"), "discover");
    assert.equal(query.get("envVersion"), envVersion === "unknown" ? null : envVersion);
    await api.send({ action: "sync" });
    assert.doesNotMatch(urls.pop(), /envVersion/);
  }
});

const settled = () => new Promise(resolve => setImmediate(resolve));

function qrFiles() {
  const writes = [], removed = [];
  wx.env = { USER_DATA_PATH: "wxfile://usr" };
  wx.getFileSystemManager = () => ({
    writeFile(options) { writes.push(options); options.success(); },
    unlink({ filePath }) { removed.push(filePath); },
  });
  return { writes, removed };
}

test("房主的太阳码写入本机图片，成员变化及放大不会重新请求，满座清理文件", async t => {
  const page = mountBattle(t);
  const { writes, removed } = qrFiles();
  const room = { ...game(3), hand: null, invite: "host", limit: 6, version: 1 };
  let requests = 0;
  page.api.send = async (cmd) => {
    assert.deepEqual(cmd, { action: "qr", code: room.code });
    requests++;
    return { mediaType: "image/png", imageBase64: "AA==" };
  };
  page.receive(room);
  await settled();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data, "AA==");
  assert.equal(writes[0].encoding, "base64");
  assert.equal(page.data.qrImage, writes[0].filePath);
  assert.match(page.data.qrImage, /^wxfile:.*battle-123456-.*\.png$/);
  assert.equal(page.data.formattedCode, "123 456");
  page.receive({ ...room, version: 2 });
  page.qr();
  assert.equal(page.data.sheet, "qr");
  assert.equal(requests, 1);
  page.receive({ ...room, version: 3, limit: 3 });
  assert.equal(page.data.qrImage, "");
  assert.equal(page.data.sheet, "");
  assert.deepEqual(removed, [writes[0].filePath]);
  page.receive({ ...room, code: "654321", me: 1, invite: "" });
  assert.equal(requests, 1);
});

test("微信码失败时等待页、放大和收起后的备用码都能解码，重试成功后用微信码", async t => {
  const page = mountBattle(t);
  const { writes, removed } = qrFiles();
  page._tplPlacement = "discover";
  page.api.send = async () => { throw { code: "unavailable" }; };
  const invite = "aB_-123456789012345678";
  const decoded = [];
  wx.createCanvasContext = id => {
    const size = id === "battleCode" ? 225 : 90;
    const pixels = new Uint8ClampedArray(size * size * 4);
    let shade;
    return {
      setFillStyle(color) { shade = color === "#ffffff" ? 255 : 0; },
      fillRect(x, y, w, h) {
        for (let row = y; row < y + h; row++)
          for (let col = x; col < x + w; col++)
            pixels.set([shade, shade, shade, 255], (row * size + col) * 4);
      },
      draw() { decoded.push([id, inviteFrom(require("jsqr")(pixels, size, size)?.data)]); },
    };
  };
  page.receive({ ...game(3), hand: null, invite, limit: 6 });
  await settled();
  page.qr();
  page.dismiss();
  assert.deepEqual(decoded, ["battlePreview", "battleCode", "battlePreview"].map(id => [id, { from: "discover", invite }]));
  page.api.send = async () => ({ imageBase64: "AA==", mediaType: "image/jpeg" });
  await page.loadInviteCode();
  assert.equal(page.data.qrLocal, false);
  assert.match(page.data.qrImage, /\.jpg$/);
  page.useLocalCode({ currentTarget: { dataset: { src: "old" } } });
  assert.equal(page.data.qrImage, writes[0].filePath);
  page.useLocalCode({ currentTarget: { dataset: { src: page.data.qrImage } } });
  assert.equal(page.data.qrLocal, true);
  assert.deepEqual(removed, [writes[0].filePath]);
});

test("异步返回的邀请码不能覆盖已切换的房间", async t => {
  const page = mountBattle(t);
  const old = { ...game(3), hand: null, invite: "old", limit: 6 };
  let finish;
  page.api.send = () => new Promise(resolve => { finish = resolve; });
  page.receive(old);
  assert.equal(typeof finish, "function");
  page.receive({ ...old, code: "654321", me: 1, invite: "" });
  finish({ mediaType: "image/png", imageBase64: "AA==" });
  await Promise.resolve();
  assert.equal(page.data.qrImage, "");
});

test("写入微信码图片期间房间满座，删除迟到的文件并关闭邀请", async t => {
  const page = mountBattle(t);
  const room = { ...game(3), hand: null, invite: "host", limit: 6, version: 1 };
  const { removed } = qrFiles();
  const files = wx.getFileSystemManager();
  let pending;
  wx.getFileSystemManager = () => ({ ...files, writeFile(opts) { pending = opts; } });
  page.api.send = async () => ({ imageBase64: "AA==", mediaType: "image/jpeg" });
  page.receive(room);
  page.qr();
  await settled();
  page.receive({ ...room, limit: 3, version: 2 });
  pending.success();
  await settled();
  assert.deepEqual(removed, [pending.filePath]);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.qrImage, "");
  assert.equal(page.data.canInvite, false);
});

function mountBattle(t) {
  let page;
  const file = require.resolve("../packages/three-card/table/index");
  delete require.cache[file];
  global.Page = (definition) => {
    page = definition;
  };
  global.wx = { getStorageSync: () => "", setStorageSync() {} };
  require(file);
  t.after(() => {
    page.broadcasts?.stop();
    delete require.cache[file];
    delete global.wx;
    delete global.Page;
  });
  Object.assign(page, {
    active: true,
    seq: 0,
    _tplRuntime: { live: () => true, canStartGame: () => true, finishGameSession() {} },
    setData(update, done) {
      for (const [key, value] of Object.entries(update)) {
        if (key.startsWith("draft.")) this.data.draft[key.slice(6)] = value;
        else this.data[key] = value;
      }
      done?.();
    },
    subscribe() {},
    link: { from: "home", invite: "abc" },
    api: { token: "", storage: "test", username: "" },
  });
  return page;
}

function configLobby(me = 0) {
  const room = game(4, me);
  room.hand.players[1].net = 3;
  return { ...room, limit: 6, hand: null, records: [{ ...room.hand, turn: -1, winners: [1] }], version: 8, now: 1000 };
}

test("关入口后本桌可以结束本局、总结算和看榜，拒绝续局直到返回首页", async t => {
  const page = mountBattle(t);
  const feature = { id: "three-card", enabled: true, maintenance: false, visiblePlacements: ["home"], audience: "all" };
  const routes = [], actions = [];
  wx.showToast = () => {};
  wx.switchTab = ({ url }) => routes.push(url);
  wx.request = o => {
    const snapshot = { viewerRole: "", features: [feature] };
    if (o.url.includes("/page-entry/")) o.success({ statusCode: 200, data: {
      ...snapshot, pageKey: key, access: "visible", revision: 2, ...validate(key, defaults[key]),
    } });
    else if (o.url.endsWith("/features")) o.success({ statusCode: 200, data: snapshot });
    else o.fail({ errMsg: "offline" });
  };
  page.active = false;
  page._tplRuntime = page.api = null;
  page.onLoad({ from: "home" });
  try {
    await page.onShow();
    assert.equal(page.live(), true);
    const finished = configLobby();
    finished.hand = finished.records[0];
    const final = { ...finished, hand: null, version: 9, final: { rows: finished.hand.players, cents: 100 } };
    page.api.send = async command => {
      actions.push(command.action);
      return command.action === "settle" ? final : finished;
    };
    page.receive({ ...game(4), version: 7, now: 1000 });
    feature.enabled = false;
    await page._tplRuntime.refresh();
    await page.send("fold");
    assert.equal(page.data.hand.ended, true);
    await page.send("rematch");
    await page.send("settle", { cents: 100 });
    assert.deepEqual(actions, ["fold", "settle"]);
    assert.equal(page.data.mode, "final");
    await page._tplRuntime.refresh();
    assert.equal(page.data.tplReady, true);
    assert.equal(page.data.final.rows.length, 4);
    assert.deepEqual(routes, []);
    page.clearRoom();
    assert.deepEqual(routes, ["/pages/index/index"]);
  } finally {
    page.onUnload();
  }
});

test("每局返回等待页都能改名，已准备的玩家保留战绩和当局昵称", async t => {
  const page = mountBattle(t);
  const room = configLobby(1);
  assert.equal(project({ ...room, records: [] }).canRename, true);
  assert.equal(project({ ...room, me: 0 }).canRename, true);
  assert.equal(project({ ...room, me: -1, viewer: { id: 5, name: "旁观" } }).canRename, false);
  page.receive(room);
  assert.equal(page.data.canRename, true);
  let modal;
  global.wx.showModal = options => { modal = options; };
  page.api.send = async command => {
    assert.equal(command.action, "rename");
    return { ...room, version: 9, members: room.members.map((m, i) => i === 1 ? { ...m, name: command.name } : m) };
  };
  page.rename();
  assert.equal(modal.content, "牌友1");
  await modal.success({ confirm: true, content: "  新昵称  " });
  assert.equal(page.data.self.name, "新昵称");
  assert.equal(page.data.self.ready, true);
  assert.equal(page.data.totals[0].name, "新昵称");
  assert.equal(page.data.rounds[0].winner, "牌友1");
  page.detail({ currentTarget: { dataset: { n: 1 } } });
  assert.equal(page.data.detail.players[1].name, "牌友1");
});

test("等待页改名弹窗打开后已发牌，旧确认不能再提交", t => {
  const page = mountBattle(t);
  const room = configLobby(1);
  page.receive(room);
  let modal;
  global.wx.showModal = options => { modal = options; };
  page.rename();
  page.receive({ ...room, version: 9, hand: { ...game(4, 1).hand, number: 2 } });
  page.send = () => assert.fail("开局后不能提交改名");
  modal.success({ confirm: true, content: "迟到" });
  assert.equal(page.data.canRename, false);
});

test("改名后直接离桌，结算预览与最终账单沿用离桌前的昵称", () => {
  const room = configLobby();
  room.members.splice(1, 1);
  room.departedNames = { 2: "离桌前" };
  const { totals } = project(room);
  assert.equal(preview(totals, 100)[0].name, "离桌前");
  room.final = { rows: preview(totals, 100), cents: 100, transfers: [
    { fromParticipantId: "1", toParticipantId: "2", amountCents: 100 },
  ] };
  const result = project(room);
  assert.equal(result.canRename, false);
  assert.equal(result.rounds[0].winner, "牌友1");
  assert.equal(result.final.rows[0].name, "离桌前·已离桌");
  assert.equal(result.final.transfers[0].toName, "离桌前·已离桌");
});

const configEdit = (key, n, value) => ({ currentTarget: { dataset: { key, n } }, detail: { value } });
const configUpdate = {
  id: 9, nextHand: 2, host: "牌友0", before: { title: "周末局", cap: 10, limit: 6 },
  after: { title: "周五局", cap: 25, limit: 5 }, passwordChanged: true,
};

test("返回房间编辑配置，逐项核对，取消不生效，保存后同步房名、密码缓存和原有战绩", async t => {
  const page = mountBattle(t);
  const storage = {};
  wx.showToast = () => {};
  wx.setStorageSync = (key, value) => { storage[key] = value; };
  wx.getStorageSync = key => storage[key] || "";
  const lobby = configLobby();
  const form = configEdit;
  page.localPassword = "6745";
  page.receive(lobby);
  const net = page.data.totals.map(p => p.net);
  page.openRoomConfig();
  assert.equal(page.data.configForm.password, "6745");
  page.reviewRoomConfig();
  assert.equal(page.data.configPage, "edit");
  page.editRoomConfig(form("limit", 3));
  assert.equal(page.data.configForm.limit, 6);
  page.editRoomConfig(form("cap", 50));
  page.reviewRoomConfig();
  page.cancelRoomConfig();
  assert.equal(page.data.configForm.cap, 50);
  page.cancelRoomConfig();
  assert.equal(page.data.configForm, null);
  assert.equal(page.room.cap, 10);
  page.openRoomConfig();
  page.editRoomConfig(form("title", null, " 周五局 "));
  page.editRoomConfig(form("limit", "5"));
  page.editRoomConfig(form("custom"));
  page.editRoomConfig(form("cap", undefined, "1"));
  assert.match(page.data.configForm.error, /2～999/);
  page.editRoomConfig(form("cap", undefined, "25"));
  page.editRoomConfig(form("password", null, "123"));
  assert.match(page.data.configForm.error, /密码/);
  page.editRoomConfig(form("password", null, "013579"));
  page.reviewRoomConfig();
  assert.equal(page.data.configPage, "review");
  assert.equal(page.data.configForm.rows.length, 4);
  assert.doesNotMatch(JSON.stringify(page.data.configForm.rows), /6745|013579/);
  let sent;
  const saved = {
    ...lobby, ...configUpdate.after, version: 9,
    members: lobby.members.map((m, i) => ({ ...m, ready: !i })),
    configNotice: { ...configUpdate, readers: lobby.members.slice(1).map(m => ({ id: m.id, name: m.name, read: false })) },
  };
  page.api.send = async c => {
    sent = c;
    saved.passwordVersion = c.requestId;
    page.receive(saved); // 房间同步先于保存请求的响应到达。
    return saved;
  };
  await page.saveRoomConfig();
  assert.deepEqual([sent.action, sent.title, sent.limit, sent.cap, sent.password, sent.version],
    ["configure", "周五局", 5, 25, "013579", 8]);
  assert.equal(page.data.password, "013579");
  assert.equal(page.data.configForm, null);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.readyCount, 1);
  assert.deepEqual(page.data.totals.map(p => p.net), net);
  assert.equal(page.data.rounds.length, 1);
  assert.equal(storage.funboxRecentScoreRoomV1.name, "周五局");
  page.viewRoomConfig();
  page.receive({ ...saved, version: 10, configNotice: { ...saved.configNotice, readers: saved.configNotice.readers.map((r, i) => ({ ...r, read: i === 0 })) } });
  assert.equal(page.data.configPage, "details");
  assert.equal(page.data.configNotice.read, 1);
  page.room = null;
  page.receive(saved);
  assert.equal(page.data.password, "013579");
  page.receive({ ...saved, version: 11, passwordVersion: "other-device" }, sent);
  assert.equal(page.data.password, "", "另一设备修改后不显示旧密码");
});

test("收到合并推送和断线补发时逐条通知，最后一条才允许一键准备，读后可回看", async t => {
  const page = mountBattle(t);
  const lobby = configLobby(1);
  page.receive(lobby);
  page.openRoomConfig();
  assert.equal(page.data.sheet, "");
  const updated = { ...lobby, ...configUpdate.after, version: 10, configNotice: { ...configUpdate, unread: 2 },
    members: lobby.members.map((m, i) => ({ ...m, ready: !i })) };
  const last = { ...configUpdate, id: 10, before: configUpdate.after, after: { ...configUpdate.after, cap: 50 }, passwordChanged: false, unread: 1 };
  const replies = [
    updated, { ...updated, version: 11, cap: 50, configNotice: last },
    { ...updated, version: 12, cap: 50, configNotice: { ...last, unread: 0 }, members: lobby.members },
  ];
  const calls = [];
  page.api.send = async c => { calls.push(c); return replies.shift(); };
  await page.sync();
  assert.equal(page.data.configPage, "notice");
  assert.equal(page.data.configNotice.rows.at(-1).after, "已更新");
  page.cancelRoomConfig();
  assert.equal(page.data.sheet, "config");
  const yes = { currentTarget: { dataset: { ready: "yes" } } };
  await page.readRoomConfig(yes);
  assert.equal(calls.length, 1);
  await page.readRoomConfig(configEdit());
  assert.equal(page.data.configNotice.unread, 1);
  assert.equal(page.data.configPage, "notice");
  await page.readRoomConfig(yes);
  assert.deepEqual(calls.slice(1).map(c => [c.action, c.changeId, c.yes]), [["configRead", 9, false], ["configRead", 10, true]]);
  assert.equal(page.data.sheet, "");
  assert.ok(page.data.self.ready);
  page.receive(updated);
  assert.equal(page.data.sheet, "");
  page.viewRoomConfig();
  assert.equal(page.data.configPage, "details");
  assert.equal(page.data.configNotice.rows[0].after, "50 分");
  page.room = null;
  page.receive(updated);
  assert.equal(page.data.configPage, "notice");
});

test("房主修改名称后立即开局，补到的通知可从更多查看，不遮挡回合或重复准备", async t => {
  const page = mountBattle(t);
  const tips = [];
  wx.showToast = ({ title }) => tips.push(title);
  const lobby = configLobby(1);
  page.receive(lobby);
  const notice = { ...configUpdate, after: { ...configUpdate.before, title: "周五局" }, passwordChanged: false, unread: 1 };
  const next = { ...lobby, title: "周五局", version: 10, configNotice: notice,
    hand: { ...game(4, 1).hand, number: 2, deadline: 31000 } };
  page.receive(next);
  assert.equal(page.data.sheet, "");
  assert.ok(tips.some(text => text.includes("更多")));
  page.viewRoomConfig();
  assert.equal(page.data.configPage, "notice");
  assert.equal(page.data.configNotice.rows.length, 1);
  const sent = [];
  page.api.send = async c => { sent.push(c); return { ...next, version: 11, waitBase: 10, configNotice: null }; };
  await page.readRoomConfig({ currentTarget: { dataset: { ready: "yes" } } });
  assert.equal(sent.length, 0);
  await page.readRoomConfig(configEdit());
  assert.deepEqual(sent.map(c => [c.action, c.changeId, c.yes]), [["configRead", 9, false]]);
  assert.equal(page.data.sheet, "");
  assert.equal(page.room.hand.deadline, next.hand.deadline);
});

test("旁观者收到变更只能已读，正在编辑时人数变化需要重新核对，开局自动收起", async t => {
  const page = mountBattle(t);
  const lobby = configLobby();
  page.receive({ ...lobby, watchCount: 1 });
  page.openRoomConfig();
  assert.equal(page.data.configForm.recipients, 4);
  page.editRoomConfig(configEdit("limit", 4));
  page.reviewRoomConfig();
  page.receive({ ...lobby, version: 9, members: game(5).members });
  assert.equal(page.data.configPage, "edit");
  assert.match(page.data.configForm.error, /5 人/);
  page.receive({ ...game(5), version: 10 });
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.configForm, null);
  page.openRoomConfig();
  assert.equal(page.data.sheet, "");
  const viewer = { ...lobby, version: 11, me: -1, viewer: { id: 6, name: "观众", avatar: 5 }, configNotice: { ...configUpdate, unread: 1 } };
  page.receive(viewer);
  assert.equal(page.data.configPage, "notice");
  const sent = [];
  page.send = (action, cmd) => sent.push({ action, ...cmd });
  page.readRoomConfig({ currentTarget: { dataset: { ready: "yes" } } });
  page.readRoomConfig(configEdit());
  assert.deepEqual(sent, [{ action: "configRead", changeId: 9, yes: false }]);
});

test("建房默认六人档位跟注封顶十分，切换规则不修改自定义封顶，提交所选规则", async t => {
  const page = mountBattle(t);
  const event = dataset => ({ currentTarget: { dataset } });
  const choose = rule => page.chooseBetRule(event({ rule }));
  const limits = () => [page.data.draft.cap, page.data.draftBets.blindMax, page.data.draftBets.seenMax];
  assert.deepEqual([page.data.draft.limit, page.data.draft.betRule, ...limits()], [6, "tiered", 10, 4, 10]);
  page.beginInlineEdit(event({ field: "cap" }));
  page.saveCreateValue({ detail: { value: "16" } });
  assert.deepEqual(limits(), [16, 6, 15]);
  choose("classic");
  assert.deepEqual(limits(), [16, 8, 16]);
  page.open(event({ sheet: "rules" }));
  assert.equal(page.data.activeRule.label, "经典双倍");
  assert.match(page.data.betRules[1].description, /闷 18 分，看牌跟 45 分/);
  page.dismiss();
  choose("tiered");
  choose("unknown");
  assert.equal(page.data.customCap, true);
  assert.deepEqual(limits(), [16, 6, 15]);
  Object.assign(page.data.draft, { name: "房主", password: "1234" });
  let cmd;
  page.api.send = async c => { cmd = c; return { ...game(3), hand: null, betRule: c.betRule }; };
  const creating = page.create();
  choose("classic");
  await creating;
  assert.deepEqual([cmd.betRule, cmd.limit, cmd.cap, page.data.draft.betRule], ["tiered", 6, 16, "tiered"]);
});

test("档位跟注只可加到对应的整数档，达到最高档后可申请全场比牌", async t => {
  const page = mountBattle(t);
  const room = { ...game(3), betRule: "tiered", cap: 16, now: 0, version: 1 };
  Object.assign(room.hand, { level: 2, round: 2 });
  const event = dataset => ({ currentTarget: { dataset } });
  const open = () => page.open(event({ sheet: "raise" }));
  page.receive(room);
  assert.deepEqual(page.data.hand.raises, [3, 4, 5, 6]);
  assert.equal(page.data.hand.cost, 2);
  assert.equal(page.data.hand.seenCost, 5);
  open();
  page.pick(event({ n: 4.5 }));
  assert.equal(page.data.price, 0);
  const seen = structuredClone(room);
  seen.version++;
  seen.hand.players[0].seen = true;
  page.receive(seen);
  assert.equal(page.data.sheet, "", "同回合在其他设备看牌后关闭旧的闷牌加注面板");
  open();
  assert.deepEqual(page.data.raiseButtons, [8, 10, 12, 15]);
  assert.equal(page.data.hand.cost, 5);
  assert.equal(page.data.hand.canVote, false);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    return { ...seen, version: 3, hand: { ...seen.hand, turn: 2, level: 6 } };
  };
  for (const n of [5, 6, 7, 13, 15.5, 16, 18]) {
    page.pick(event({ n }));
    await page.confirmRaise();
  }
  assert.equal(sent.length, 0);
  page.pick(event({ n: 15 }));
  assert.deepEqual([page.data.nextBlind, page.data.nextSeen], [6, 15]);
  await page.confirmRaise();
  assert.equal(sent[0].price, 15);
  page.receive({ ...seen, version: 4, hand: { ...seen.hand, level: 6 } });
  assert.deepEqual(page.data.hand.raises, []);
  assert.ok(page.data.hand.capped && page.data.hand.canVote);
  assert.deepEqual([page.data.cap, page.data.hand.cost, page.data.hand.max], [16, 15, 15]);
  open();
  assert.notEqual(page.data.sheet, "raise");
});

test("大封顶保留全部合法档位，选看 45 对应闷 18；封顶动效按加注者身份判断", t => {
  const page = mountBattle(t);
  const room = { ...game(3), betRule: "tiered", cap: 999, now: 0, version: 1 };
  room.hand.players[0].seen = true;
  page.receive(room);
  page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  assert.equal(page.data.hand.raises.length, 398);
  assert.equal(page.data.raiseButtons.length, 12);
  assert.equal(page.data.raiseButtons.at(-1), 998);
  page.pick({ type: "change", detail: { value: "16" } });
  assert.deepEqual([page.data.price, page.data.nextBlind, page.data.nextSeen], [45, 18, 45]);
  const events = [{ kind: "raise", seat: 1, amount: 399, pot: 402 }];
  const h = page.data.hand;
  assert.equal(boardEffect(h, events, announcements(h, events, 0)[0]).hitCap, true);
  room.hand.level = 18;
  assert.equal(project(room).hand.cost, 45);
  assert.equal(project({ ...room, me: 1 }).hand.cost, 18);
});

test("所有整数封顶都取不超过该值的最高档，经典双倍保留半分", () => {
  const { betLimits } = require("../packages/three-card/table/betting");
  const price = n => Math.floor(n / 4) * 10 + [0, 2, 5, 8][n % 4];
  for (let cap = 2; cap <= 999; cap++) {
    const { blindMax, seenMax } = betLimits("tiered", cap);
    assert.deepEqual(betLimits("classic", cap), { blindMax: cap / 2, seenMax: cap });
    assert.equal(price(blindMax), seenMax);
    assert.ok(seenMax <= cap && price(blindMax + 1) > cap);
  }
});

test("等待页仅修改跟注规则也要核对、通知和重新准备，旧房间按经典双倍显示", async t => {
  const page = mountBattle(t);
  wx.showToast = () => {};
  const room = { ...configLobby(), cap: 16 };
  page.receive(room);
  page.open({ currentTarget: { dataset: { sheet: "rules" } } });
  assert.equal(page.data.activeRule.id, "classic");
  page.dismiss();
  page.openRoomConfig();
  assert.deepEqual(page.data.configForm.rows, []);
  page.editRoomConfig({ currentTarget: { dataset: { key: "betRule", rule: "tiered" } } });
  const form = page.data.configForm;
  assert.equal(form.betsChanged, true);
  assert.equal(form.capChanged, false);
  assert.equal(form.nextHand, 2);
  assert.deepEqual(form.limits, { blindMax: 6, seenMax: 15 });
  assert.deepEqual(form.rows.map(r => [r.label, r.before, r.after]), [["跟注规则", "经典双倍", "档位跟注"]]);
  page.reviewRoomConfig();
  const before = { title: room.title, limit: 6, cap: 16, betRule: "classic" };
  const after = { ...before, betRule: "tiered" };
  let cmd;
  page.api.send = async c => {
    cmd = c;
    return { ...room, ...after, version: 9, configNotice: { id: 9, before, after } };
  };
  await page.saveRoomConfig();
  assert.deepEqual([cmd.betRule, cmd.cap], ["tiered", 16]);
  assert.equal(page.data.betRuleLabel, "档位跟注");
  assert.ok(page.data.configNotice.betsChanged);
  assert.deepEqual(page.data.configNotice.rows, form.rows);
});

test("对战封顶支持预设和自定义，取消不写入，提交中锁定选项", t => {
  const page = mountBattle(t);
  const cap = { currentTarget: { dataset: { field: "cap" } } };
  const choose = n => page.chooseCap({ currentTarget: { dataset: { n } } });
  assert.equal(page.data.draft.cap, 10);
  assert.deepEqual(page.data.capOptions, [10, 20, 50, 100]);
  choose(50);
  assert.equal(page.data.draft.cap, 50);
  page.beginInlineEdit(cap);
  page.saveCreateValue({ detail: { value: "1" } });
  assert.equal(page.data.editingField, "cap");
  assert.equal(page.data.draft.cap, 50);
  page.endInlineEdit(cap);
  assert.equal(page.data.roomEditor, null);
  page.beginInlineEdit(cap);
  page.saveCreateValue({ detail: { value: "35" } });
  assert.equal(page.data.draft.cap, 35);
  assert.equal(page.data.customCap, true);
  assert.equal(page.data.editingField, "");
  choose(100);
  assert.equal(page.data.customCap, false);
  page.data.busy = true;
  choose(20);
  page.beginInlineEdit(cap);
  assert.equal(page.data.draft.cap, 100);
  assert.equal(page.data.editingField, "");
});

test("建房和加入来回切换保留编辑值，旧输入框失焦不影响当前焦点，提交中锁定表单", async (t) => {
  const page = mountBattle(t);
  const event = (dataset, value) => ({ currentTarget: { dataset }, detail: { value } });
  const title = event({ key: "title" }, "今晚牌局");
  const password = event({ key: "password" }, "012345");
  page.beginInlineEdit(title);
  page.edit(title);
  page.beginInlineEdit(password);
  page.endInlineEdit(title);
  assert.equal(page.data.editingField, "password");
  page.edit(password);
  page.edit(event({ key: "name" }, "阿哲"));
  page.edit(event({ key: "cap" }, "15"));
  page.chooseLimit(event({ n: 5 }));
  page.switchMode(event({ mode: "join" }));
  assert.equal(page.data.editingField, "");
  assert.equal(page.data.tab, "join");
  page.switchMode(event({ mode: "create" }));
  assert.equal(page.data.tab, "create");
  let command;
  page.api.send = async cmd => { command = cmd; return { ...game(3), hand: null }; };
  const pending = page.create();
  page.switchMode(event({ mode: "join" }));
  page.chooseLimit(event({ n: 8 }));
  page.edit(event({ key: "title" }, "其他牌局"));
  assert.equal(page.data.tab, "create");
  assert.equal(page.data.draft.limit, 5);
  assert.equal(page.data.draft.title, "今晚牌局");
  await pending;
  assert.deepEqual([command.title, command.name, command.password, command.limit, command.cap],
    ["今晚牌局", "阿哲", "012345", 5, 15]);
});

for (const action of ["create", "join"]) {
  test(`登录后不改预填昵称，${action === "create" ? "直接建房" : "输入房间码和密码加入"}也要提交该昵称`, async (t) => {
    const page = mountBattle(t);
    global.wx.getStorageSync = (key) => (key === "accessToken" ? "signed" : "");
    page.api.token = "signed";
    page.api.username = "小满";
    page.data.draft.name = page.api.username;
    let sent;
    page.api.send = async (cmd) => {
      sent = cmd;
      const room = game(3, action === "create" ? 0 : 1);
      room.hand = null;
      room.members[room.me].name = cmd.name;
      return room;
    };
    if (action === "create") {
      page.data.draft.password = "123456";
      await page.create();
      assert.equal(sent.cap, 10);
    } else {
      Object.assign(page.data.draft, { code: "123456", joinPassword: "4321" });
      await page.manual();
    }
    assert.equal(sent.action, action);
    assert.equal(sent.name, "小满");
    assert.equal(page.data.mode, "lobby");
  });
}

test("邀请不会替游客起名，空白或重名不入座，改名后沿用原邀请", async (t) => {
  const page = mountBattle(t);
  const sent = [];
  page.api.send = async (cmd) => {
    sent.push(cmd);
    if (cmd.action === "sync") throw { code:"score_action_forbidden" };
    if (cmd.name === "小满") throw { code: "score_nickname_conflict" };
    const r = game(3, 1);
    r.hand = null;
    r.members[1].name = cmd.name;
    return r;
  };
  page.data.draft.name = "旧房间昵称";
  await page.beginInvite();
  assert.equal(sent.shift().action, "sync");
  assert.equal(page.data.inviteName, "");
  assert.equal(page.data.inviteStep, "name");
  page.editInviteName({ detail: { value: "   " } });
  await page.joinInvite();
  assert.equal(sent.length, 0);
  page.editInviteName({ detail: { value: "小满" } });
  await page.joinInvite();
  assert.match(page.data.error, /同名/);
  assert.equal(page.data.mode, "entry");
  page.editInviteName({ detail: { value: "  阿哲 " } });
  await page.joinInvite();
  assert.deepEqual(
    sent.map((c) => [c.name, c.invite]),
    [
      ["小满", "abc"],
      ["阿哲", "abc"],
    ],
  );
  assert.equal(page.data.mode, "lobby");
  assert.equal(page.data.self.name, "阿哲");
});

test("游客打开邀请时恰好续局超时，可以沿用邀请回房接着计分", async t => {
  const page = mountBattle(t);
  page.data.resumeCode = "123456";
  const room = game(3, 1);
  room.hand.players[1].net = 2;
  room.records = [{ ...room.hand, turn: -1, winners: [1] }];
  room.hand = null;
  page.api.send = async cmd => {
    if (cmd.action === "sync") return { code: room.code, left: true };
    if (cmd.action !== "join" || cmd.invite !== "abc") throw { code: "score_action_forbidden" };
    room.members[1].name = cmd.name;
    return room;
  };
  await page.beginInvite();
  assert.equal(page.data.inviteStep, "name");
  page.editInviteName({ detail: { value: "小满" } });
  await page.joinInvite();
  assert.equal(page.data.mode, "lobby");
  assert.equal(page.data.totals[0].name, "小满");
  assert.equal(page.data.totals[0].net, 2);
});

test("主动打开炸金花房间时自动入座，首页查询最近房间不占座", async t => {
  const page = mountBattle(t);
  const { session: tableSession } = require("../packages/three-card/table/api");
  const { session, guestKey } = require("../utils/battle-api");
  const viewer = { id: 7, name: "小满", avatar: 3, ready: false };
  const lobby = { ...game(3, -1), hand: null, limit: 6, version: 8, viewer };
  const sent = [];
  wx.getStorageSync = key => key === guestKey ? "guest-key" : "";
  wx.request = ({ data, success }) => {
    sent.push(data);
    const seated = { ...lobby, version: 9, viewer: null, me: 3, members: [...lobby.members, viewer] };
    success({ statusCode: 200, data: data.autoSeat ? seated : lobby });
  };
  const home = session("home", "threeCard");
  await home.send({ action: "sync", code: lobby.code });
  assert.ok(!sent[0].autoSeat);
  await home.send({ action: "join", code: lobby.code, name: "小满", password: "1234" });
  assert.ok(sent[1].autoSeat && sent[1].waitlist);
  page.api = tableSession("home");
  page.data.resumeCode = lobby.code;
  await page.beginInvite();
  assert.equal(sent[2].invite, "abc");
  assert.equal(page.data.me, 3);
  assert.equal(page.data.self.ready, false);
  page.room = null;
  await page.resume();
  assert.equal(page.data.me, 3);
  assert.equal(page.data.wait.viewer, false);
  assert.equal(page.data.members[3].id, 7);
});

test("游客重进只查原座位，登录邀请由服务端读取当前账号昵称", async (t) => {
  const page = mountBattle(t);
  const sent = [];
  page.api.send = async (cmd) => {
    sent.push(cmd);
    throw { code: cmd.action === "sync" ? "score_action_forbidden" : "score_nickname_conflict" };
  };
  page.data.resumeCode = "123456";
  await page.beginInvite();
  assert.equal(sent[0].action, "sync");
  assert.equal(page.data.inviteStep, "name");
  page.api.token = "signed";
  global.wx.getStorageSync = (key) => (key === "accessToken" ? "signed" : "");
  page.api.username = "缓存中的旧昵称";
  await page.beginInvite();
  assert.equal(sent[1].action, "join");
  assert.equal(sent[1].name, undefined);
  assert.equal(page.data.inviteStep, "name");
  assert.match(page.data.error, /同名/);
  assert.equal(page.link.invite, "abc");
});

test("封顶计轮独立于总轮数，末轮仍可跟注和比牌，禁止重复申请提前开牌", t => {
  const page = mountBattle(t);
  const room = { ...game(4), version: 1, now: 1000 };
  Object.assign(room.hand, { level: 5, round: 17, capRound: 9 });
  page.receive(room);
  assert.equal(page.data.hand.canVote, true);
  page.open({ currentTarget: { dataset: { sheet: "rules", cap: true } } });
  const rule = page.data.rules[page.data.expandedRule];
  assert.equal(rule.betting, true);
  assert.match(rule.paragraphs.join(""), /第 10 轮走完/);
  const last = structuredClone(room);
  last.version++;
  Object.assign(last.hand, { round: 18, capRound: 10, capDue: 2 });
  page.receive(last);
  const hand = page.data.hand;
  assert.equal(hand.round, 18);
  assert.equal(hand.capRound, 10);
  assert.equal(hand.capDue, 2);
  assert.equal(hand.canCompare, true);
  assert.equal(hand.canVote, false);
  assert.equal(hand.canLook, true);
  assert.equal(hand.cost, 5);
  assert.deepEqual(hand.raises, []);
  assert.equal(hand.autoShow, false);
  page.open({ currentTarget: { dataset: { sheet: "propose" } } });
  assert.equal(page.data.sheet, "");
});

function cappedShowdown() {
  const room = { ...game(4, 3), version: 1, now: 1000 };
  Object.assign(room.hand, { level: 5, round: 13, capRound: 10 });
  Object.assign(room.hand.players[1], { out: "比牌出局", cards: [0, 3, 22], kind: "单张" });
  const next = structuredClone(room);
  next.version++;
  const h = next.hand;
  Object.assign(h, {
    turn: -1, deadline: 0, pot: 9, winners: [3], reason: "封顶后已满 10 轮，全场开牌",
    events: [
      { at: 1000, seat: 0, kind: "call", amount: 5, pot: 9 },
      { at: 1000, kind: "autoShow", pot: 9 },
      { at: 1000, kind: "pot", pot: 9 },
    ],
  });
  Object.assign(h.players[0], { paid: 6, net: -6, cards: [1, 8, 17], kind: "单张" });
  Object.assign(h.players[2], { cards: [2, 15, 18], kind: "对子" });
  Object.assign(h.players[3], { net: 8, share: 9, won: true, cards: [4, 6, 12], kind: "金花" });
  next.records = [h];
  return { room, next };
}

for (const motion of ["", "motion-reduced motion-off"]) {
  test("封顶后先提示再同时亮牌，分池前保留原余额，重复推送不重播" + (motion ? "（减弱动效）" : ""), t => {
    const page = mountBattle(t);
    page.data.motionClass = motion;
    const { room, next } = cappedShowdown();
    page.receive(room);
    page.receive(next);
    assert.equal(page.data.hand.activeCount, 3);
    assert.equal(page.data.hand.autoShow, true);
    assert.equal(page.data.fx.reveal, false);
    assert.equal(page.broadcasts.current.kind, "call");
    for (const [kind, duration] of [["autoShow", 2250], ["reveal", 1680], ["pot", 1870]]) {
      page.broadcasts.skip();
      page.receive(next);
      const { fx, banners: [notice], sheet } = page.data;
      assert.equal(sheet, "");
      assert.equal(notice.kind, kind);
      assert.equal(notice.duration, duration);
      assert.equal(notice.pace, 1);
      assert.equal(notice.elapsed, 0);
      assert.equal(fx.kind, motion ? "" : kind);
      assert.equal(fx.opening, kind === "autoShow");
      assert.equal(fx.comparing, kind === "reveal");
      assert.equal(fx.reveal, kind !== "autoShow");
      assert.deepEqual(fx.seats.map(s => s.hideHand), [false, true, false, false]);
      if (kind !== "pot") {
        assert.equal(fx.seats[3].balance, -1);
        assert.deepEqual(fx.winnerSeats, {});
        assert.equal(fx.winner, "");
      }
    }
    page.broadcasts.skip();
    assert.deepEqual(page.data.banners, []);
    assert.equal(page.data.fx.seats[3].balance, 8);
    assert.equal(page.data.sheet, "result");
    assert.equal(page.data.hand.result.reason, next.hand.reason);
  });
}

test("回到前台时已错过自动开牌，直接显示本局结果", t => {
  const page = mountBattle(t);
  const { room, next } = cappedShowdown();
  page.receive(room);
  page.resuming = true;
  page.receive(next);
  assert.deepEqual(page.data.banners, []);
  assert.equal(page.data.sheet, "result");
  assert.equal(page.data.fx.finished, true);
  assert.equal(page.data.fx.reveal, true);
  assert.equal(page.data.fx.seats[1].hideHand, true);
});

test("多条联机事件按顺序播报，重复快照不重播，喜钱先于局末结果，离开后停止", (t) => {
  const page = mountBattle(t);
  const timers = new Map();
  let id = 0;
  t.mock.method(global, "setTimeout", (fn, ms) => {
    timers.set(++id, { fn, ms });
    return id;
  });
  t.mock.method(global, "clearTimeout", (key) => timers.delete(key));
  const r = game(3, 1);
  r.version = 1;
  r.now = 0;
  page.receive(r);
  assert.deepEqual(page.data.banners, []);
  const next = structuredClone(r);
  next.version = 5;
  next.hand.events = [
    { kind: "look", seat: 0 },
    { kind: "raise", seat: 0, amount: 8 },
    { kind: "call", seat: 1, amount: 4 },
    { kind: "startDuel", seat: 2, amount: 4 },
    { kind: "challenge", seat: 2, target: 1 },
    { kind: "duel", seat: 1, target: 2 },
    { kind: "timeout", seat: 0 },
    { kind: "bonus", seat: 1, amount: 40, bonus: "AAA" },
    { kind: "transfer", seat: 0 },
  ];
  next.hand.turn = -1;
  next.hand.winners = [1];
  next.records = [next.hand];
  page.receive(next);
  page.receive(next);
  page.receive(r);
  page.toggleMore();
  assert.equal(page.data.moreOpen, true);
  assert.equal(page.data.lookFlash, null, "局末不补播看牌，也不推迟下注和结算");
  for (const [kind, ms, seat] of [
    ["raise", 1500, 0],
    ["call", 1200, 1],
    ["startDuel", 1200, 2],
    ["challenge", 1500, 2],
    ["duel", 2000, 1],
    ["timeout", 1500, 0],
    ["bonus", 3500, 1],
  ]) {
    const [b] = page.data.banners;
    assert.equal(b.kind, kind);
    assert.equal(b.name, next.members[seat].name);
    assert.equal(page.data.sheet, "");
    if (kind === "challenge") assert.equal(b.label, "向你发起比牌");
    if (kind === "duel") assert.equal(b.targetName, next.members[2].name);
    if (kind === "bonus") {
      assert.equal(b.value, "+40 分");
      assert.equal(b.flare.tier, "aces");
      assert.equal(b.duration, ms);
      page.onBonusEnd(bonusEnd(b.key));
      continue;
    }
    if (kind === "call") assert.equal(b.value, "4 分");
    assert.equal(timers.size, 1);
    const [key, timer] = timers.entries().next().value;
    assert.equal(timer.ms, ms);
    timers.delete(key);
    timer.fn();
  }
  assert.equal(page.data.sheet, "result");
  assert.equal(page.data.moreOpen, false);
  assert.equal(page.data.confetti, 0, "全屏特效自带金色礼花，不重复覆盖原来的彩纸");
  assert.deepEqual(page.data.banners, []);
  assert.equal(timers.size, 0);
  page.broadcasts.enqueue([
    { kind: "fold", duration: 1200 },
    { kind: "look", duration: 1200 },
  ]);
  page.broadcasts.stop();
  assert.equal(timers.size, 0);
});

test("结算喜钱明细的换行和字号不影响全屏喜钱的滚动分数", () => {
  const styles = read(table + "index.wxss");
  assert.match(read(table + "bonus.wxml"), /class="bonus-counter">\s*<view class="bonus-strip">/);
  assert.doesNotMatch(styles, /^\.bonus-strip\s*\{/m, "滚动分数不能套用结算明细的布局");
  assert.match(styles, /\.result-award\s*\{[^}]*flex-wrap:\s*wrap/);
});

test("三档喜钱使用单笔流水和有权查看的牌，半分、非标准筹码和八人桌都按开局人数展示", () => {
  for (const [n, bonus, tier, duration, each, cards] of [
    [6, "顺金", "run", 2400, 7.5, [18, 19, 20]],
    [3, "豹子", "trips", 2850, 10, [6, 19, 32]],
    [8, "AAA", "aces", 3500, 1998, [12, 25, 38]],
  ]) {
    const r = game(n, 1);
    const event = { kind: "bonus", seat: 1, bonus, amount: each * (n - 1) };
    assert.deepEqual(announcements(project(r).hand, [event], 0), []);
    Object.assign(r.hand, { turn: -1, winners: [0], events: [event] });
    Object.assign(r.hand.players[1], { kind: bonus === "AAA" ? "豹子" : bonus, out: "弃牌", bonus: -1, cards });
    const hand = project(r).hand;
    const [notice] = announcements(hand, [event], 0);
    const { flare } = notice;
    assert.equal(notice.animated, true);
    assert.equal(notice.duration, duration);
    assert.equal(flare.tier, tier);
    assert.deepEqual(flare.cards, hand.mine.cards);
    assert.equal(flare.each, each);
    assert.equal(flare.scores.at(-1), event.amount);
    assert.deepEqual(flare.flights.map(f => f.seat), hand.others.map(p => p.i).sort((a, b) => a - b));
    assert.ok(flare.flights.every(f => f.value === each && !!f.face === (each === 10)));
    const [compact] = announcements(hand, [event], 0, false);
    assert.equal(compact.flare, null);
    assert.equal(compact.animated, false);
    assert.equal(compact.value, "+" + event.amount + " 分");

    delete r.hand.players[1].cards;
    delete r.hand.players[1].kind;
    const watcher = project({ ...r, me: -1, viewer: { id: 42, name: "候补" } }).hand;
    const [hidden] = announcements(watcher, [event], 0);
    assert.equal(hidden.flare.count, n - 1);
    assert.ok(hidden.flare.cards.every(c => !c.face && !c.rank && !c.suit));
  }
});

function bonusEnd(key, animationName = "bonus-show") {
  return { currentTarget: { dataset: { key } }, detail: { animationName } };
}

function delayRender(page, ms) {
  const setData = page.setData.bind(page);
  page.setData = (patch, done) => {
    setData(patch);
    if (done) setTimeout(done, ms);
  };
}

test("喜钱首帧渲染慢时，等全屏动画结束才弹出本局结果", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const page = mountBattle(t);
  const room = { ...game(3), now: Date.now(), version: 1 };
  page.receive(room);
  delayRender(page, 1300);
  const events = [{ kind: "bonus", seat: 1, bonus: "顺金", amount: 10 }];
  const hand = { ...room.hand, turn: -1, winners: [0], events };
  page.receive({ ...room, version: 2, hand, records: [hand] });
  const [run] = page.data.banners;
  t.mock.timers.tick(1300);
  t.mock.timers.tick(2399);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.banners[0].key, run.key);
  page.onBonusEnd(bonusEnd(run.key, "bonus-collect"));
  assert.equal(page.data.sheet, "");
  t.mock.timers.tick(1);
  page.onBonusEnd(bonusEnd(run.key));
  assert.equal(page.data.sheet, "result");
  assert.deepEqual(page.data.banners, []);
});

test("喜钱动画结束事件丢失时，保留完整播放时间后仍能查看结果", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const page = mountBattle(t);
  const room = { ...game(3), now: Date.now(), version: 1 };
  page.receive(room);
  const events = [{ kind: "pot" }, { kind: "bonus", seat: 1, bonus: "AAA", amount: 40 }];
  const hand = { ...room.hand, turn: -1, winners: [0], events };
  page.receive({ ...room, version: 2, hand, records: [hand] });
  t.mock.timers.tick(1870);
  t.mock.timers.tick(3500);
  assert.equal(page.data.sheet, "");
  t.mock.timers.tick(2000);
  assert.equal(page.data.sheet, "result");
  assert.deepEqual(page.data.banners, []);
});

test("跳过顺金后才收到它的渲染回调，不会提前收起下一笔 AAA", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const page = mountBattle(t);
  const room = { ...game(3), now: Date.now(), version: 1 };
  page.receive(room);
  const events = [
    { kind: "bonus", seat: 1, bonus: "顺金", amount: 10 },
    { kind: "bonus", seat: 2, bonus: "AAA", amount: 40 },
  ];
  const hand = { ...room.hand, turn: -1, winners: [2], events };
  delayRender(page, 100);
  page.receive({ ...room, version: 2, hand, records: [hand] });
  const [run] = page.data.banners;
  page.skipBonus({ currentTarget: { dataset: { key: run.key } } });
  t.mock.timers.tick(100);
  t.mock.timers.tick(3499);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.banners[0].bonus, "AAA");
});

test("同一时间写入的多笔喜钱依次完整播放，跳过只作用于当前一笔，重复推送和总结算不重播", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const page = mountBattle(t);
  const r = { ...game(3), now: Date.now(), version: 1 };
  page.receive(r);
  const events = [
    { kind: "pot" },
    { kind: "bonus", seat: 1, bonus: "顺金", amount: 10 },
    { kind: "transfer" },
    { kind: "bonus", seat: 2, bonus: "豹子", amount: 20 },
  ].map(e => ({ ...e, at: r.now }));
  const hand = { ...r.hand, turn: -1, winners: [0], events };
  const end = { ...r, version: 2, hand, records: [hand] };
  page.receive(end);
  assert.equal(page.data.banners[0].kind, "pot");
  t.mock.timers.tick(1870);
  const [run] = page.data.banners;
  assert.equal(run.flare.tier, "run");
  assert.equal(run.pace, 1);
  t.mock.timers.tick(1000);
  page.receive(end);
  page.receive({ ...end, version: 3, now: Date.now() });
  assert.equal(page.data.banners[0].key, run.key);
  const tap = { currentTarget: { dataset: { key: run.key } } };
  page.skipBonus(tap);
  page.skipBonus(tap);
  page.onBonusEnd(bonusEnd(run.key));
  const [trips] = page.data.banners;
  assert.equal(trips.flare.tier, "trips");
  t.mock.timers.tick(2849);
  assert.equal(page.data.sheet, "");
  t.mock.timers.tick(1);
  page.onBonusEnd(bonusEnd(trips.key));
  assert.equal(page.data.sheet, "result");
  assert.deepEqual(page.data.banners, []);
  const final = { rows: hand.players, cents: 10 };
  page.receive({ ...end, version: 4, hand: null, final });
  assert.equal(page.data.mode, "final");
  assert.equal(page.data.sheet, "");
  assert.deepEqual(page.data.banners, []);
  assert.equal(page.broadcasts.timer, null);
});

test("回看已结束的局不补播，下一局有喜正常报，总结算立即撤掉动画和待弹出的结果", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 10000 });
  const page = mountBattle(t);
  const r = { ...game(3), version: 1, now: Date.now() };
  const events = [{ kind: "bonus", seat: 0, bonus: "AAA", amount: 40 }];
  const first = { ...r.hand, turn: -1, winners: [0], events };
  page.receive({ ...r, hand: first, records: [first] });
  assert.equal(page.data.sheet, "result");
  assert.deepEqual(page.data.banners, []);
  const next = { ...r.hand, number: 2 };
  page.receive({ ...r, version: 2, hand: next, records: [first] });
  const second = { ...first, number: 2 };
  page.receive({ ...r, version: 3, hand: second, records: [first, second] });
  assert.equal(page.data.banners[0].flare.tier, "aces");
  assert.equal(page.data.sheet, "");
  page.receive({ ...r, version: 4, hand: null, records: [first, second], final: { rows: first.players, cents: 10 } });
  assert.equal(page.data.mode, "final");
  assert.deepEqual(page.data.banners, []);
  t.mock.timers.tick(5000);
  assert.equal(page.data.sheet, "");
  assert.equal(page.broadcasts.timer, null);
});

test("局末移出玩家直接回等待页时，先按原座位报喜再看明细，重进等待页不补播", t => {
  const page = mountBattle(t);
  const r = { ...game(4), version: 1, now: 1000 };
  page.receive(r);
  const events = [{ kind: "pot" }, { kind: "bonus", seat: 3, bonus: "AAA", amount: 60 }];
  const record = { ...r.hand, winners: [0], turn: -1, events };
  const lobby = { ...r, version: 2, members: r.members.slice(0, 3), hand: null, records: [record] };
  page.receive(lobby);
  const [b] = page.data.banners;
  assert.equal(b.name, "牌友3");
  assert.equal(b.flare.count, 3);
  assert.ok(b.flare.cards.every(c => !c.face));
  assert.equal(page.data.sheet, "");
  page.receive({ ...lobby, version: 3 });
  page.skipBonus({ currentTarget: { dataset: { key: b.key } } });
  assert.equal(page.data.sheet, "detail");
  assert.deepEqual(page.data.banners, []);
  page.dismiss();
  page.receive({ ...lobby, version: 4 });
  assert.equal(page.data.sheet, "");
  assert.deepEqual(page.data.banners, []);
});

test("八人桌比牌只在播报卡显示双方，整桌保留原座次且胜负播报前不收牌", (t) => {
  const page = mountBattle(t);
  const callbacks = [];
  t.mock.method(global, "setTimeout", (fn) => callbacks.push(fn));
  t.mock.method(global, "clearTimeout", () => {});
  const room = game(8, 4);
  room.version = 1;
  room.now = 0;
  room.hand.round = 2;
  page.receive(room);
  const seats = () => page.data.hand.others.map(({ id, x, y }) => [id, x, y]);
  const positions = seats();
  assert.equal(positions.length, 7);
  const after = structuredClone(room);
  after.version++;
  after.hand.turn = 2;
  after.hand.players[0].last = "比牌胜";
  after.hand.players[1].out = "比牌出局";
  after.hand.events = [
    { kind: "challenge", seat: 0, target: 1 },
    { kind: "duel", seat: 0, target: 1 },
  ];
  page.receive(after);
  assert.equal(page.data.banners[0].kind, "challenge");
  assert.equal(page.data.banners[0].targetName, room.members[1].name);
  assert.equal(page.data.pendingDuels[1], true);
  assert.deepEqual(seats(), positions);
  assert.equal(page.data.hand.turn, 2);
  assert.ok(!page.data.hand.targets.some(p => p.i === 1));
  callbacks.shift()();
  assert.equal(page.data.banners[0].kind, "duel");
  assert.deepEqual(page.data.pendingDuels, {});
  assert.deepEqual(seats(), positions);
  callbacks.shift()();
  assert.deepEqual(page.data.banners, []);
  assert.deepEqual(seats(), positions);
});

test("三到八人从每个座位都看到从上局第一位赢家的下家开始逆时针发三圈", () => {
  for (let n = 3; n <= 8; n++) {
    for (let me = 0; me < n; me++) {
      const room = game(n, me);
      assert.equal(project(room).hand.dealer, 0);
      const previous = structuredClone(room.hand);
      previous.winners = [0, 2];
      previous.players.unshift(previous.players.pop());
      room.records = [previous];
      room.hand.number++;
      room.hand.turn = n - 2;
      room.hand.events = [{ kind: "deal", seat: room.hand.turn, pot: n, at: 1234 }];
      const hand = project(room).hand;
      const [notice] = announcements(hand, room.hand.events, 0);
      const fx = boardEffect(hand, room.hand.events, notice);
      assert.equal(hand.dealer, n - 1);
      assert.equal(notice.seat, n - 1);
      assert.equal(fx.dealerName, room.members[n - 1].name);
      assert.equal(fx.chips.length, n);
      const order = Array.from({ length: n - 1 }, (_, i) => n - 2 - i).concat(n - 1);
      assert.deepEqual(fx.cards.map(c => c.seat), [...order, ...order, ...order]);
      assert.ok(hand.others.find(p => p.i === (me + n - 1) % n).x > 50);
      assert.deepEqual(fx.cards.filter(c => c.seat === me).map(c => c.slot), [-1, 0, 1]);
      assert.equal(fx.cards.filter(c => c.style.includes("--end:var(--hero)")).length, 3);
      previous.players[0].id = 99;
      assert.equal(project(room).hand.dealer, 0);
    }
  }
});

test("分池播报扣除赢家投入，喜钱另播，结算净分仍含喜钱", () => {
  const room = game(3);
  const events = [{ kind: "pot", pot: 120 }, { kind: "bonus", seat: 1, bonus: "豹子", amount: 20 }];
  Object.assign(room.hand, { turn: -1, winners: [1], pot: 120, events });
  for (const p of room.hand.players) Object.assign(p, { paid: 40, bonus: -10, net: -50 });
  Object.assign(room.hand.players[1], { won: true, share: 120, bonus: 20, net: 100 });
  room.records = [room.hand];
  const { hand } = project(room);
  const [pot, bonus] = announcements(hand, events, 0);
  assert.deepEqual(pot.payouts, [{ seat: 1, name: "牌友1", text: "净赢 80 分" }]);
  assert.equal(boardEffect(hand, events, pot).total, 120);
  assert.equal(bonus.value, "+20 分");
  assert.equal(hand.players[1].netText, "+100");
});

test("旁观分池时按各赢家实际投入播报，持平和净输不报成净赢", () => {
  const room = game(4);
  const events = [{ kind: "pot", pot: 15 }];
  Object.assign(room.hand, { turn: -1, winners: [0, 2, 3], pot: 15, events });
  Object.assign(room.hand.players[0], { won: true, paid: 3, share: 5, net: 2 });
  Object.assign(room.hand.players[2], { won: true, paid: 5, share: 5, net: 0 });
  Object.assign(room.hand.players[3], { won: true, paid: 6, share: 5, net: -1 });
  const { hand } = project({ ...room, me: -1, viewer: { id: 42, name: "候补" } });
  const [pot] = announcements(hand, events, 0, false);
  assert.deepEqual(pot.payouts, [
    { seat: 0, name: "牌友0", text: "净赢 2 分" },
    { seat: 2, name: "牌友2", text: "持平" },
    { seat: 3, name: "牌友3", text: "净输 1 分" },
  ]);
});

test("多笔投入按各自底池落筹，半分、比牌扣分、并列分池和减少动效保持一致", () => {
  const room = game(4, 3);
  const events = [
    { kind: "deal", seat: 0, pot: 4 },
    { kind: "raise", seat: 0, amount: 3.5, pot: 7.5 },
    { kind: "call", seat: 1, amount: 3.5, pot: 11 },
    { kind: "startDuel", seat: 2, amount: 3.5, pot: 14.5 },
    { kind: "challenge", seat: 2, target: 1, pot: 14.5 },
    { kind: "duel", seat: 1, target: 2, pot: 14.5 },
    { kind: "pot", seat: 2, pot: 14.5 },
  ];
  const h = room.hand;
  Object.assign(h, { turn: -1, winners: [0, 1], pot: 14.5, events });
  for (let i = 0; i < 3; i++) {
    const share = [7.5, 7, 0][i];
    Object.assign(h.players[i], { paid: 4.5, share, net: share - 4.5, won: share > 0, last: "跟注 3.5" });
  }
  room.records = [h];
  const hand = project(room).hand;
  const list = announcements(hand, events, 0);
  const frames = list.map(n => boardEffect(hand, events, n));
  assert.deepEqual(frames.map(f => f.total), events.map(e => e.pot));
  assert.deepEqual(frames.map(f => f.chips.length), [4, 7, 10, 13, 13, 13, 13]);
  assert.deepEqual(frames.slice(1, 4).map(f => f.before), [4, 7.5, 11]);
  assert.deepEqual(frames.map(f => f.chips.filter(c => c.value === 0.5).length), [0, 1, 2, 3, 3, 3, 3]);
  for (const frame of frames) assert.equal(frame.chips.reduce((sum, c) => sum + c.value, 0), frame.total);
  for (const frame of frames.slice(1, 4)) {
    assert.deepEqual(frame.flights.map(c => c.value), [2, 1, 0.5]);
    assert.deepEqual(frame.flights.map(c => c.face), frame.chips.filter(c => c.arrive).map(c => c.face));
  }
  assert.deepEqual(frames.slice(3, 6).map(f => f.chips.map(c => c.face)), Array(3).fill(frames[3].chips.map(c => c.face)));
  assert.equal(frames[4].flights.length + frames[5].flights.length, 0);
  assert.equal(list[5].reversed, true);
  assert.equal(frames[5].foldSeat, 2);
  assert.equal(frames[5].reveal, false);
  assert.equal(frames[6].reveal, true);
  assert.equal(frames[6].seats[0].status, "");
  assert.deepEqual(frames[5].cards.map(c => c.seat), [2, 2, 2]);
  assert.deepEqual(frames[1].seats.map(p => p.balance), [-4.5, -1, -1, -1]);
  assert.deepEqual(frames[5].seats.map(p => p.balance), [-4.5, -4.5, -4.5, -1]);
  assert.deepEqual([...new Set(frames[6].flights.map(c => c.seat))], [0, 1]);
  assert.equal(list[6].seat, 0);
  assert.deepEqual(list[6].payouts, [
    { seat: 0, name: "牌友0", text: "净赢 3 分" },
    { seat: 1, name: "牌友1", text: "净赢 2.5 分" },
  ]);
  const done = boardEffect(hand, events);
  assert.deepEqual(done.seats.map(p => p.balance), [3, 2.5, -4.5, -1]);
  assert.equal(done.finished, true);
  assert.equal(done.chips.length, 0);
  const reduced = boardEffect(hand, events, list[1], true);
  assert.equal(reduced.total, 7.5);
  assert.equal(reduced.flights.length + reduced.cards.length, 0);
  assert.deepEqual(reduced.chips.map(c => c.face), frames[1].chips.map(c => c.face));
});

test("每种面值从图集取对应一行，飞行终点和落桌位置一致", () => {
  const room = game(3);
  const { events } = room.hand;
  events.push({ kind: "deal", seat: 0, pot: 3 });
  const rows = [100, 50, 20, 10, 5, 2, 1, 0.5];
  for (const [row, amount] of rows.entries()) {
    room.hand.pot += amount;
    events.push({ kind: "call", seat: row % 3, pot: room.hand.pot, amount });
    const hand = project(room).hand;
    const [notice] = announcements(hand, events, events.length - 1);
    const fx = boardEffect(hand, events, notice);
    const chip = fx.chips.find(c => c.arrive);
    assert.equal(chip.value, amount);
    assert.ok(chip.face.endsWith("top:" + (-100 * row) + "%;"));
    assert.deepEqual(fx.flights.map(f => f.face), [chip.face]);
    const path = fx.flights[0].style;
    assert.ok(path.includes("--tx:calc(50% + var(--u) * " + chip.x.toFixed(3) + ");"));
    assert.ok(path.includes("--ty:calc(var(--pool-y) + var(--u) * " + chip.y.toFixed(3) + ");"));
    assert.ok(path.includes("--diameter:" + chip.size + ";"));
  }
});

test("连续跟注只增加对应面值，等待和轮到自己时已落桌筹码不移位", () => {
  const css = read(table + "countdown.wxss");
  for (const target of [".pot", ".flying-chip", ".splash"]) {
    assert.ok(css.includes(".board " + target), "换人和比牌时固定底池坐标 " + target);
  }
  const room = game(3);
  const { events } = room.hand;
  events.push({ kind: "deal", seat: 0, pot: 3 });
  function pay(amount, kind) {
    room.hand.pot += amount;
    events.push({ kind, seat: (events.length - 1) % 3, amount, pot: room.hand.pot });
    room.hand.turn = (events.length - 1) % 3;
  }
  for (const amount of [5, 5, 5, 5, 10, 10, 10, 15, 15, 20, 25, 50]) pay(amount, "raise");
  assert.equal(room.hand.pot, 178);
  let previous = boardEffect(project(room).hand, events).chips;
  for (const amount of [25, 25, 50]) {
    pay(amount, "call");
    const hand = project(room).hand;
    const [notice] = announcements(hand, events, events.length - 1);
    const fx = boardEffect(hand, events, notice);
    assert.deepEqual(fx.flights.map(c => c.value), amount === 25 ? [20, 5] : [50]);
    assert.deepEqual(fx.flights.map(c => c.face), fx.chips.filter(c => c.arrive).map(c => c.face));
    assert.deepEqual(fx.chips.filter(c => !c.arrive), previous);
    previous = boardEffect(hand, events).chips;
    assert.deepEqual(previous.map(c => c.face), fx.chips.map(c => c.face));
    assert.equal(previous.reduce((sum, c) => sum + c.value, 0), room.hand.pot);
  }
  assert.equal(room.hand.turn, 0);
  assert.equal(room.hand.pot, 278);
});

test("高封顶长局限制动画节点，数字与半分仍按服务端原值显示", () => {
  const room = game(8);
  const events = [{ kind: "raise", pot: 50000.5, amount: 999, seat: 0 }];
  Object.assign(room.hand, { events, pot: 50000.5 });
  const hand = project(room).hand;
  const fx = boardEffect(hand, events, announcements(hand, events, 0)[0]);
  assert.equal(fx.total, 50000.5);
  assert.equal(fx.before, 49001.5);
  assert.equal(fx.chips.filter(c => c.value === 100).length, 18);
  assert.equal(fx.chips.filter(c => c.value === 0.5).length, 1);
  assert.deepEqual(fx.flights.map(c => c.value), [...Array(9).fill(100), 50, 20, 20, 5, 2, 2]);
  assert.deepEqual(fx.flights.map(c => c.face), fx.chips.filter(c => c.arrive).map(c => c.face));
  assert.ok(fx.chips.every(c => !c.style.includes("NaN")));
});

test("同一事件按服务端时间对齐，单条推送与合并快照按相同步速衔接", (t) => {
  let timer;
  t.mock.method(global, "setTimeout", (fn, ms) => timer = { fn, ms });
  const run = (lag, batch) => {
    let now = 5000 + lag;
    const log = [];
    const q = new BroadcastQueue(n => { if (n) log.push([n.at, n.pace, n.elapsed, now + timer.ms]); }, () => now);
    const items = [5000, 5300, 5450].map(at => ({ at, duration: 1200 }));
    if (batch) q.enqueue(items);
    else for (const item of items) q.enqueue([item]);
    while (q.timer) {
      now += timer.ms;
      timer.fn();
    }
    return log;
  };
  const actor = run(0, false);
  const remote = run(160, true);
  assert.deepEqual(remote[0], [5000, 1, 160, 6200]);
  assert.equal(actor[0][3], remote[0][3]);
  assert.deepEqual(actor.slice(1), remote.slice(1));
  assert.ok(remote[1][1] < 1);
});

test("操作响应和推送重复抵达只落筹一次，切回前台不补播过时动作", t => {
  // 直接调用牌桌生命周期，跳过页面模板的远程入口检查。
  t.mock.method(require("../utils/template-host"), "withTemplate", (_, controller) => controller);
  const page = mountBattle(t);
  const room = { ...game(3, 1), version: 1, now: 1000 };
  page.receive(room);
  const next = structuredClone(room);
  next.version++;
  next.hand.pot++;
  next.hand.events.push({ kind: "call", seat: 0, amount: 1, pot: 4, at: 1000 });
  page.receive(next);
  page.receive(next);
  assert.equal(page.data.fx.total, 4);
  assert.equal(page.data.fx.flights.length, 1);
  assert.equal(page.broadcasts.items.length, 0);
  page.onHide();
  assert.equal(page.data.fx.flights.length, 0);
  const later = structuredClone(next);
  later.version++;
  later.now = 10000;
  later.hand.pot = 7;
  later.hand.events.push({ kind: "raise", seat: 1, amount: 3, pot: 7, at: 2100 });
  page.receive(later);
  assert.deepEqual(page.data.fx.chips.map(c => c.value), [1, 1, 1, 1, 2, 1]);
  assert.deepEqual(page.data.banners, []);
  assert.equal(page.data.fx.flights.length, 0);
});

test("牌桌交互特效：行动光环、按钮按压态、牌型分级、封顶判定与赢家庆祝均遵循减弱动效", () => {
  for (const [kind, tier] of [["豹子", "gold"], ["顺金", "gold"], ["金花", "jade"], ["顺子", ""], ["对子", ""], ["单张", ""]]) {
    const room = game(3);
    room.hand.players[0].kind = kind;
    assert.equal(project(room).hand.mine.tier, tier, kind);
  }
  const room = game(3);
  room.cap = 10;
  room.hand.players[0].seen = true;
  room.hand.players[1].seen = false;
  const events = [
    { kind: "raise", seat: 0, amount: 10, pot: 13 },
    { kind: "raise", seat: 1, amount: 3, pot: 16 },
    { kind: "raise", seat: 1, amount: 5, pot: 21 },
    { kind: "pot", seat: 0, pot: 21 },
  ];
  Object.assign(room.hand, { turn: -1, winners: [0, 2], pot: 21, events });
  room.hand.players[0].share = 11;
  room.hand.players[2].share = 10;
  room.records = [room.hand];
  const hand = project(room).hand;
  const notices = announcements(hand, events, 0);
  const capSeen = boardEffect(hand, events, notices[0]);
  const normalRaise = boardEffect(hand, events, notices[1]);
  const capBlind = boardEffect(hand, events, notices[2]);
  const potFrame = boardEffect(hand, events, notices[3]);
  const reducedPot = boardEffect(hand, events, notices[3], true);
  assert.equal(capSeen.hitCap, true);
  assert.match(capSeen.flights[0].style, /--lift:17;/);
  assert.equal(normalRaise.hitCap, false);
  assert.match(normalRaise.flights[0].style, /--lift:13;/);
  assert.equal(capBlind.hitCap, true);
  assert.deepEqual(potFrame.winnerSeats, { 0: true, 2: true });
  assert.deepEqual(reducedPot.winnerSeats, {});

  const wxml = fs.readFileSync(path.join(root, table, "index.wxml"), "utf8");
  const fragments = fs.readFileSync(path.join(root, table, "fragments.wxml"), "utf8");
  const wxss = fs.readFileSync(path.join(root, table, "index.wxss"), "utf8");
  const countdownWxss = fs.readFileSync(path.join(root, table, "countdown.wxss"), "utf8");
  const effectsWxss = fs.readFileSync(path.join(root, table, "effects.wxss"), "utf8");
  assert.match(wxml, /class="look"[^>]*hover-class="table-pressed"[^>]*><image wx:if="{{art\.look}}" class="look-eye" src="{{art\.look}}"[^>]*\/><view wx:else class="eye-mark"[^>]*\/>看牌<\/button>/);
  assert.match(wxml, /class="primary" data-action="call"[^>]*hover-class="table-pressed"/);
  assert.match(wxml, /现在看牌将放弃喜钱/);
  assert.match(wxml, /is-my-turn/);
  assert.match(fragments, /card-back-ghost/);
  assert.match(fragments, /card-sheen/);
  assert.match(wxss, /\.acting \.portrait::before/);
  assert.match(wxss, /\.battle:not\(\.motion-reduced\) \.acting \.portrait::before/);
  assert.match(countdownWxss, /\.battle:not\(\.motion-reduced\) \.board \.pot/);
  assert.match(countdownWxss, /\.battle:not\(\.motion-reduced\) \.dock\.is-my-turn::before/);
  assert.match(countdownWxss, /\.battle:not\(\.motion-reduced\) \.dock\.last \.clock-pill::after/);
  assert.match(wxml, /hand\.mine\.acting && left <= 5 \? 'last'/);
  assert.match(effectsWxss, /\.battle:not\(\.motion-reduced\) \.flipping \.card-back-ghost/);
  assert.match(effectsWxss, /\.showdown:not\(\.verdict\) \.strike/);
  assert.match(effectsWxss, /\.verdict \.victory/);
  assert.match(effectsWxss, /\.winner-halo/);
});

const waitingGuests = [
  { id: 11, name: "阿森", avatarPreset: "panda" },
  { id: 18, name: "团子", avatarPreset: "fox" },
  { id: 24, name: "小雨", avatarPreset: "cat" },
];
const waitEvent = dataset => ({ currentTarget: { dataset } });

test("炸金花各人数牌桌收到新候补都能从短提示直达成员管理", t => {
  const page = mountBattle(t);
  for (let n = 3; n <= 8; n++) {
    const room = { ...game(n), code: String(100000 + n), limit: 8, now: 1000, version: 1 };
    room.hand.turn = 1;
    page.receive(room);
    page.receive({ ...room, version: 2, waitBase: 1, waiting: [waitingGuests[0]] });
    assert.deepEqual(page.data.waitFlash?.ids, [11], n + " 人桌");
    page.open(waitEvent({ sheet: "roomMembers" }));
    assert.equal(page.data.sheet, "roomMembers");
    assert.equal(page.data.waitFlash, null);
    assert.equal(page.data.waitUnread, 0);
    page.closeMemberPanel();
  }
});

test("房主只在查看候补时消红点，名单打开期间的新成员直接标注，退出后重排重新提醒", t => {
  const page = mountBattle(t);
  const room = { ...game(4), limit: 6, now: 1000, version: 1 };
  room.hand.turn = 1;
  const [a, b, c] = waitingGuests;
  const sync = (version, waiting) => page.receive({ ...room, version, waitBase: 1, waiting });
  sync(1, []);
  sync(2, [a]);
  assert.equal(page.data.waitUnread, 1);
  assert.equal(page.data.waitFlash.name, a.name);
  sync(3, [a, b]);
  assert.deepEqual(page.data.waitFlash.ids, [a.id, b.id]);
  page.toggleMore();
  assert.equal(page.data.waitFlash, null);
  assert.equal(page.data.waitUnread, 2);
  page.openMemberPanel();
  assert.equal(page.data.sheet, "roomMembers");
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 11: true, 18: true });
  sync(4, [a, c]);
  assert.deepEqual(page.data.waitNew, { 11: true, 24: true });
  assert.equal(page.data.waitUnread, 0);
  page.closeMemberPanel();
  page.openMemberPanel();
  assert.deepEqual(page.data.waitNew, {});
  page.closeMemberPanel();
  sync(5, [c, b]);
  assert.equal(page.data.waitUnread, 1);
  assert.equal(page.data.waitFlash.name, b.name);
  sync(6, [c]);
  assert.equal(page.data.waitUnread, 0);
  assert.equal(page.data.waitFlash, null);
  sync(7, [c, a]);
  assert.equal(page.data.waitUnread, 1);
  page.open(waitEvent({ sheet: "roomMembers" }));
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 11: true });
  page.chooseRoomMember(waitEvent({ id: 2, action: "remove" }));
  sync(8, [c, a, b]);
  assert.equal(page.data.waitUnread, 1);
  page.closeMemberPanel();
  assert.equal(page.data.sheet, "roomMembers");
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 11: true, 18: true });
});

test("回到牌桌只提示未看过的候补，不打扰轮到自己的操作，不向其他玩家提示", t => {
  const page = mountBattle(t);
  const store = new Map();
  wx.getStorageSync = key => store.get(key);
  wx.setStorageSync = (key, value) => store.set(key, value);
  wx.removeStorageSync = key => store.delete(key);
  const r = { ...game(4), chatId: "room-a", limit: 6, now: 1000, version: 1 };
  const [a, b] = waitingGuests;
  page.receive({ ...r, waiting: [a] });
  assert.equal(page.data.waitUnread, 1);
  assert.equal(page.data.waitFlash, null);
  page.openMemberPanel();
  page.clearRoom();
  page.receive({ ...r, waiting: [a] });
  assert.equal(page.data.waitUnread, 0);
  page.receive({ ...r, version: 2, waiting: [a, b] });
  assert.equal(page.data.waitUnread, 1);
  assert.equal(page.data.waitFlash, null);
  page.clearRoom();
  page.receive({ ...r, chatId: "room-b", waiting: [a] });
  assert.equal(page.data.waitUnread, 1);
  page.clearRoom();
  page.receive({ ...r, me: 1, waiting: [a, b] });
  assert.equal(page.data.waitUnread, 0);
  assert.equal(page.data.waitFlash, null);
});

test("局中回房自动取得下一局座位，可提前准备或取消，回到等待页保留准备状态", async t => {
  const page = mountBattle(t);
  const guest = { ...waitingGuests[0], ready: false };
  const room = { ...game(3, -1), viewer: guest, nextSeats: [guest], limit: 4, now: 1000, version: 8 };
  const notices = [], commands = [];
  wx.showToast = ({ title }) => notices.push(title);
  page.api.send = async cmd => {
    commands.push(cmd);
    const viewer = { ...guest, ready: cmd.yes };
    return { ...room, version: cmd.version + 1, viewer, nextSeats: [viewer] };
  };
  page.receive(room);
  assert.equal(page.data.wait.nextSeat, true);
  assert.equal(page.data.wait.open, 0);
  assert.equal(page.data.hand.others.length, 3);
  assert.equal(page.data.hand.mine.acting, false);
  assert.equal(page.data.chatReady, false);
  await page.joinWait();
  const first = page.readyNext();
  await page.readyNext();
  await first;
  assert.equal(page.data.self.ready, true);
  assert.match(page.data.wait.tip, /已准备/);
  await page.readyNext();
  assert.equal(page.data.self.ready, false);
  await page.readyNext();
  assert.deepEqual(commands.map(c => [c.action, c.handNo, c.yes]), [
    ["readyNext", 1, true], ["readyNext", 1, false], ["readyNext", 1, true],
  ]);
  const seated = { ...game(4, 3), hand: null, version: 12, now: 2000 };
  seated.members[3] = { ...guest, ready: true };
  page.receive(seated);
  assert.equal(page.data.mode, "lobby");
  assert.equal(page.data.self.ready, true);
  assert.equal(page.data.wait.viewer, false);
  assert.equal(page.data.readyCount, 4);
  assert.ok(!notices.some(text => text.includes("牌桌已满")));
  await page.readyNext();
  assert.equal(commands.length, 3);
});

test("房主能看到回房玩家，预留座位不重复邀请，已准备者计入续局名单", t => {
  const page = mountBattle(t);
  const back = { ...waitingGuests[0], ready: true };
  const nextSeats = [back, { ...waitingGuests[1], ready: false }];
  const end = { ...rematchRoom(), me: 0, limit: 5, nextSeats, invite: "aB_-123456789012345678" };
  page.receive(end);
  const { hand, wait } = page.data;
  assert.equal(wait.open, 0);
  assert.deepEqual(wait.nextSeats.map(p => [p.name, p.ready]), [["阿森", true], ["团子", false]]);
  assert.equal(hand.players.length, 3);
  assert.equal(hand.poll.people.length, 4);
  assert.equal(hand.poll.people[3].id, back.id);
  assert.deepEqual(hand.poll.guests.map(p => [p.id, p.status]), [[back.id, "已准备"]]);
  assert.equal(hand.poll.yes, 2);
  assert.equal(inviteFrom(page.onShareAppMessage().path), null);
});

test("旁观不占座，好友能加入、取消退出、退出并在满桌后继续查看所有座位", async t => {
  const page = mountBattle(t);
  const viewer = waitingGuests[2];
  const start = { ...game(4, -1), version: 2, now: 1000, limit: 6, viewer };
  const calls = [];
  page.api.send = async command => {
    calls.push(command.action);
    const waiting = command.action === "queue" ? [viewer] : [];
    return { ...start, waiting, version: command.version + 1, waitBase: 2 };
  };
  page.receive(start);
  assert.equal(page.data.self.id, viewer.id);
  assert.equal(page.data.wait.open, 2);
  assert.equal(page.data.hand.others.length, 4);
  assert.equal(page.data.hand.mine.acting, false);
  assert.equal(page.data.chatReady, false);
  assert.equal(page.data.hand.canCompare, false);
  page.open(waitEvent({ sheet: "waitList" }));
  await page.joinWait();
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.wait.queued, true);
  page.confirmWaitExit();
  assert.equal(page.data.waitExit, true);
  page.cancelWaitExit();
  await page.leaveWait();
  page.confirmWaitExit();
  await page.leaveWait();
  assert.deepEqual(calls, ["queue", "unqueue"]);
  assert.equal(page.data.wait.queued, false);
  for (let n = 3; n <= 8; n++) {
    const { hand, wait } = project({ ...game(n, -1), viewer, limit: 8 });
    assert.equal(hand.others.length, n);
    assert.equal(new Set(hand.others.map(p => p.i)).size, n);
    assert.equal(wait.open, 8 - n);
  }
});

test("候补名单变更不打断原桌弃牌确认，房主只能在空位范围内邀请目前仍在排队的好友", async t => {
  const page = mountBattle(t);
  const notices = [];
  wx.showToast = o => notices.push(o.title);
  const playing = { ...game(4), version: 3, limit: 6, now: 1000 };
  page.receive(playing);
  await page.confirmExit("fold");
  page.receive({ ...playing, waiting: waitingGuests, waitBase: 3, version: 4 });
  assert.equal(page.data.sheet, "fold");
  assert.equal(page.data.waitUnread, 3);
  assert.equal(page.data.waitFlash, null);
  const end = { ...rematchRoom(4), me: 0, rematch: null, limit: 6, waiting: waitingGuests };
  page.receive(end);
  assert.equal(page.data.sheet, "result");
  page.action(waitEvent({ action: "rematch" }));
  assert.equal(page.data.sheet, "waitPick");
  assert.equal(page.data.waitUnread, 0);
  assert.deepEqual(page.data.waitNew, { 11: true, 18: true, 24: true });
  for (const { id } of waitingGuests) page.pickWaiting(waitEvent({ id }));
  assert.equal(page.data.pickedCount, 2);
  assert.equal(notices.at(-1), "最多可邀请 2 人");
  page.receive({ ...end, waiting: waitingGuests.slice(1), version: 11, waitBase: 10 });
  assert.equal(page.data.pickedCount, 1);
  const commands = [];
  page.send = (action, fields) => commands.push({ action, ...fields });
  await page.inviteWaiting(waitEvent({}));
  assert.deepEqual(commands, [{ action: "rematch", ids: [18] }]);
  wx.showModal = ({ success }) => success({ confirm: true });
  await page.inviteWaiting(waitEvent({ original: "yes" }));
  assert.deepEqual(commands[1], { action: "rematch", ids: [] });
  page.receive({ ...end, version: 12, waiting: [] });
  assert.equal(page.data.sheet, "result");
  page.action(waitEvent({ action: "rematch" }));
  assert.deepEqual(commands[2], { action: "rematch" });
});

test("选候补时有玩家自动回座，超过剩余名额必须重新选择", async t => {
  const page = mountBattle(t);
  const notices = [];
  wx.showToast = o => notices.push(o.title);
  const end = { ...rematchRoom(), me: 0, rematch: null, limit: 5, waiting: waitingGuests.slice(0, 2) };
  page.receive(end);
  page.openWaiting();
  for (const { id } of end.waiting) page.pickWaiting(waitEvent({ id }));
  assert.equal(page.data.pickedCount, 2);
  page.receive({ ...end, nextSeats: [waitingGuests[2]], version: 11 });
  assert.equal(page.data.wait.open, 1);
  assert.equal(page.data.pickedCount, 0);
  assert.match(notices.at(-1), /重新选择/);
  const sent = [];
  page.send = (action, fields) => sent.push(fields.ids);
  await page.inviteWaiting(waitEvent({}));
  assert.equal(sent.length, 0);
  page.pickWaiting(waitEvent({ id: 18 }));
  await page.inviteWaiting(waitEvent({}));
  assert.deepEqual(sent, [[18]]);
});

test("续局只弹给受邀候补，重连保持确认状态，确认后发牌才取得座位", async t => {
  const page = mountBattle(t);
  const viewer = waitingGuests[2];
  const end = { ...rematchRoom(4), me: -1, limit: 6, waiting: waitingGuests, viewer };
  const poll = { ...end.rematch, invited: [11, 24], accepted: [11] };
  const notices = [];
  wx.showToast = o => notices.push(o.title);
  page.receive(end);
  assert.equal(page.data.sheet, "");
  page.open(waitEvent({ sheet: "result" }));
  assert.equal(page.data.sheet, "");
  page.confirmWaitExit();
  page.receive({ ...end, rematch: { ...poll, id: 11 }, version: 11 });
  assert.equal(page.data.waitExit, false);
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.hand.poll.people.length, 6);
  assert.deepEqual(page.data.hand.poll.guests.map(p => [p.id, p.status]), [[11, "已同意"], [24, "待回应"]]);
  assert.equal(page.data.hand.poll.yes, 2);
  page.dismiss();
  page.open(waitEvent({ sheet: "poll" }));
  const accepted = { ...end, rematch: { ...poll, id: 11, accepted: [11, 24] }, version: 12, now: 6000 };
  page.api.send = async cmd => {
    assert.equal(cmd.action, "waitReply");
    assert.equal(cmd.poll, 11);
    assert.equal(cmd.yes, true);
    return accepted;
  };
  await page.respond(reply("yes"));
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.wait.ready, true);
  assert.equal(page.data.me, -1);
  assert.equal(page.data.hand.poll.canReply, false);
  page.room = null;
  page.receive(accepted);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.left, 29);
  const dealt = game(6, 5);
  dealt.hand.number = 2;
  dealt.members[5] = viewer;
  Object.assign(dealt.hand.players[5], viewer);
  page.receive({ ...dealt, now: 7000, version: 13, records: end.records, chatEnabled: true });
  assert.equal(page.data.me, 5);
  assert.equal(page.data.previousHand, null);
  assert.equal(page.data.chatReady, true);
  assert.equal(page.data.hand.mine.balance, -1);
  assert.equal(page.data.wait.viewer, false);
  assert.match(notices.at(-1), /已入座/);
});

test("候补明确选择跳过本局不会退出房间，也不会显示回应超时", async t => {
  const page = mountBattle(t);
  const end = rematchRoom(3), viewer = waitingGuests[1];
  const notices = [];
  wx.showToast = o => notices.push(o.title);
  page.receive({ ...end, me: -1, limit: 4, viewer, waiting: [viewer], rematch: { ...end.rematch, invited: [viewer.id] } });
  const next = game(3, -1);
  next.hand.number = 2;
  page.api.send = async cmd => {
    assert.equal(cmd.action, "waitReply");
    assert.equal(cmd.yes, false);
    return { ...next, limit: 4, viewer, waiting: [viewer], records: end.records, now: 6000, version: 11 };
  };
  await page.respond(reply("no"));
  assert.equal(page.data.exitPoll, 0);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.wait.queued, true);
  assert.doesNotMatch(notices.join(""), /超时|退出房间/);
});

test("开局后仅未满桌房主可继续分享候补入口，普通邀请仍使用现有路径", t => {
  const page = mountBattle(t);
  const invite = "aB_-123456789012345678";
  page._tplPlacement = "home";
  page.room = { ...game(3), invite, limit: 4 };
  const card = page.onShareAppMessage();
  assert.match(card.title, /候补/);
  assert.deepEqual(inviteFrom(card.path), { from: "home", invite });
  page.room.me = 1;
  assert.equal(inviteFrom(page.onShareAppMessage().path), null);
  page.room.me = 0;
  page.room.limit = 3;
  assert.equal(inviteFrom(page.onShareAppMessage().path), null);
});

test("候补先拿到编号、后入座时，战绩同分和半分补齐按首次上桌顺序展示", () => {
  const r = game(5);
  const players = r.hand.players.map((p, i) => ({
    ...p, id: [1, 2, 3, 22, 18][i], net: [-1, 0, 0, 0.5, 0.5][i],
  }));
  r.records = [{ ...r.hand, players, winners: [3, 4] }];
  r.hand = null;
  const totals = project(r).totals;
  assert.deepEqual(totals.slice(0, 2).map(p => p.id), [22, 18]);
  assert.deepEqual(preview(totals, 1).slice(0, 2).map(p => p.amount), [1, 0]);
});

const lookTap = (handNo = 1) => ({ currentTarget: { dataset: { action: "look", handNo } } });
function withLook(room, ...seats) {
  const next = structuredClone(room);
  next.waitBase = room.version;
  for (const seat of seats) {
    next.version++;
    next.now += 100;
    const p = next.hand.players[seat];
    p.seen = true;
    if (seat === next.me) Object.assign(p, { cards: [1, 14, 25], kind: "对子" });
    next.hand.events.push({ seat, kind: "look", at: next.now, pot: next.hand.pot, text: p.name + " 已看牌" });
  }
  return next;
}

const finger = (clientX, clientY = 480) => ({ touches: [{ identifier: 2, clientX, clientY }] });
const releasePeek = { type: "touchend", touches: [] };

function setPeek(page, value) {
  page.open({ currentTarget: { dataset: { sheet: "settings" } } });
  page.togglePeek({ detail: { value } });
  page.dismiss();
}

test("默认看牌只请求一次，收到确认直接展开三张牌，开启搓牌不收回已看的牌", async t => {
  const page = mountBattle(t);
  const room = { ...game(3), now: 1000, version: 4 };
  room.hand.round = 2;
  page.receive(room);
  const sent = [];
  page.api.send = async cmd => { sent.push(cmd.action); return withLook(room, 0); };
  const result = page.action(lookTap());
  assert.ok(!page.peekSession);
  assert.ok(page.data.hand.mine.cards.every(c => !c.face));
  await result;
  assert.equal(page.data.peekEnabled, false);
  assert.equal(page.data.peek, null);
  assert.deepEqual(page.data.hand.mine.cards.map(c => c.rank + c.suit), ["3♠", "3♥", "A♥"]);
  assert.equal(page.data.hand.cost, 2);
  assert.equal(page.room.hand.deadline, room.hand.deadline);
  setPeek(page, true);
  page.receive(withLook(page.room, 1));
  assert.equal(page.data.peek, null);
  assert.deepEqual(sent, ["look"]);
});

test("搓牌偏好在本机跨房间保存，中途关闭立即展开，旧动效不会再出现", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  t.mock.method(require("../utils/template-host"), "withTemplate", (_, controller) => controller);
  const store = new Map();
  function enter(code) {
    const page = mountBattle(t);
    wx.getStorageSync = key => store.get(key);
    wx.setStorageSync = (key, value) => store.set(key, value);
    page.onLoad({});
    const room = { ...game(3, 1), code, now: 1000, version: 4 };
    room.hand.round = 2;
    page.receive(room);
    page.api.send = async () => withLook(room, 1);
    return page;
  }
  const first = enter("123456");
  assert.equal(first.data.peekEnabled, false);
  setPeek(first, true);
  const second = enter("654321");
  await second.action(lookTap());
  assert.equal(second.data.peek.phase, "gather");
  setPeek(second, false);
  assert.equal(second.data.peek, null);
  assert.equal(second.peekSession, null);
  assert.equal(second.data.hand.mine.kind, "对子");
  assert.ok(!second.data.lookFlash?.mine);
  t.mock.timers.tick(1000);
  assert.equal(second.data.peek, null);
  const third = enter("123456");
  await third.action(lookTap());
  assert.equal(third.data.peek, null);
});

test("搓牌只发一次看牌，先按已看计分，拖动、回推和心跳不改变手牌或截止时间", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const page = mountBattle(t);
  const room = { ...game(3), now: 1000, version: 4 };
  room.hand.round = 2;
  page.receive(room);
  setPeek(page, true);
  const seen = withLook(room, 0);
  const requests = [];
  page.api.send = async cmd => { requests.push(cmd.action); return seen; };
  await page.action(lookTap());
  assert.equal(page.data.peek.phase, "gather");
  assert.equal(page.data.hand.mine.seen, true);
  assert.equal(page.data.hand.cost, 2);
  t.mock.timers.tick(900);
  assert.equal(page.data.peek.hint, "向右搓开");
  page.peekStart(finger(130));
  page.peekMove(finger(250));
  page.peekEnd(releasePeek);
  assert.equal(page.peekSession.step, 1, "一次大幅拖动最多多看一张");
  page.peekStart(finger(130));
  page.peekMove(finger(162));
  const corner = page.peekSession.step;
  assert.ok(corner > 1 && corner < 1.55);
  page.peekEnd(releasePeek);
  const before = page.data.peek;
  const left = page.data.left;
  t.mock.timers.tick(2000);
  page.tick();
  assert.ok(page.data.left < left);
  page.receive(withLook(seen, 1));
  assert.strictEqual(page.data.peek, before);
  page.peekStart(finger(210));
  page.peekMove(finger(130));
  assert.ok(page.peekSession.step < 1);
  page.peekEnd({ ...releasePeek, type:"touchcancel" });
  page.peekStart(finger(150));
  page.peekEnd(releasePeek);
  t.mock.timers.tick(360);
  assert.equal(page.peekSession.step, 1);
  page.peekStart(finger(150));
  page.peekMove(finger(242));
  assert.equal(page.data.peek.hint, "松手亮牌");
  page.peekEnd(releasePeek);
  assert.equal(page.data.peek.phase, "spread");
  t.mock.timers.tick(240);
  assert.equal(page.data.peek.phase, "return");
  t.mock.timers.tick(300);
  assert.equal(page.data.peek, null);
  assert.equal(page.data.hand.mine.kind, "对子");
  assert.equal(page.room.hand.deadline, room.hand.deadline);
  assert.deepEqual(requests, ["look"]);
});

test("互动与看牌确认同时到达，分包迟到也不会从聊天区打断搓牌或重复接收", async t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const page = mountBattle(t);
  const room = { ...game(3, 1), now:1000, version:5, chatEnabled:true };
  room.hand.round = 2;
  page.receive(room);
  setPeek(page, true);
  const seen = withLook(room, 1);
  seen.messages = [{id:1,seat:0,chatTarget:1,propId:"egg",at:seen.now}];
  page.api.send = async () => seen;
  await page.action(lookTap());
  assert.equal(page.data.chatLast, 1);
  assert.deepEqual(page.data.chatBubbles, {});
  assert.deepEqual(page.data.chatDanmaku, []);
  t.mock.timers.tick(900);
  page.peekStart(finger(130));
  page.peekMove(finger(170));
  const corner = page.data.peek;
  const received = [];
  const stage = {
    sync(p, g, board, status) { this.protected = !!status.peeking; },
    events(rows) { for (const m of rows) received.push([m.id, this.protected]); },
  };
  page.selectComponent = () => stage;
  page.propStageReady();
  const pulse = { ...seen, messages:seen.messages.concat({ ...seen.messages[0], id:2 }) };
  page.receive(pulse);
  page.receive(pulse);
  assert.deepEqual(received, [[1,true],[2,true]]);
  assert.equal(page.data.peek, corner);
  page.openPeek();
  t.mock.timers.tick(240);
  t.mock.timers.tick(300);
  assert.equal(stage.protected, false);
});

test("提前看牌可跨回合，轮到本人最后五秒自动展开，重入已看手牌不重新搓", async t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const page = mountBattle(t);
  const room = { ...game(3, 1), now:1000, version:5 };
  room.hand.round = 2;
  room.hand.deadline = 4000;
  page.receive(room);
  setPeek(page, true);
  const seen = withLook(room, 1);
  page.api.send = async () => seen;
  await page.action(lookTap());
  t.mock.timers.tick(900);
  page.tick();
  assert.equal(page.data.peek.phase, "hold", "别人的最后五秒不强开");
  const next = structuredClone(seen);
  next.version++;
  Object.assign(next.hand, {turn:1, deadline:next.now+6000});
  page.receive(next);
  assert.equal(page.data.peek.phase, "hold");
  page.peekStart(finger(140));
  t.mock.timers.tick(1050);
  page.tick();
  assert.equal(page.data.left, 5);
  assert.equal(page.data.peek, null);
  page.peekMove(finger(240));
  page.peekEnd(releasePeek);
  page.receive(withLook(next, 2));
  assert.equal(page.data.peek, null);
  assert.ok(page.data.hand.mine.seen);
});

test("看牌回执与推送乱序、全开、换局及切后台均不会让旧搓牌动效重现", async t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  t.mock.method(require("../utils/template-host"), "withTemplate", (_, controller) => controller);
  const page = mountBattle(t);
  const room = { ...game(3, 1), now:1000, version:5 };
  room.hand.round = 2;
  page.receive(room);
  setPeek(page, true);
  const seen = withLook(room, 1);
  let reply;
  page.api.send = () => new Promise(resolve => { reply = resolve; });
  const result = page.action(lookTap());
  assert.ok(page.peekSession);
  assert.equal(page.data.peek, null);
  page.receive(seen);
  const session = page.peekSession;
  reply(seen);
  await result;
  assert.strictEqual(page.peekSession, session);
  page.openPeek();
  t.mock.timers.tick(240);
  const next = { ...game(3, 1), now:1500, version:7 };
  next.hand.number = 2;
  next.hand.round = 2;
  page.receive(next);
  assert.equal(page.data.peek, null);
  page.api.send = async () => withLook(next, 1);
  await page.action(lookTap(2));
  t.mock.timers.tick(350);
  assert.equal(page.data.peek.phase, "gather");
  page.onHide();
  t.mock.timers.tick(1000);
  assert.equal(page.data.peek, null);
  assert.equal(page.peekSession, null);
});

test("跨设备看牌不重播，关闭动效时可轻点逐张看或直接全开", async t => {
  const page = mountBattle(t);
  const room = { ...game(3), now:1000, version:5 };
  room.hand.round = 2;
  page.receive(room);
  setPeek(page, true);
  page.receive(withLook(room, 0));
  assert.equal(page.data.peek, null);
  const next = structuredClone(room);
  next.hand.number++;
  next.version = 7;
  page.data.motionClass = "motion-reduced motion-off";
  page.receive(next);
  page.api.send = async () => withLook(next, 0);
  await page.action(lookTap(2));
  assert.equal(page.data.peek.phase, "hold");
  page.peekStart(finger(130));
  page.peekEnd(releasePeek);
  assert.equal(page.data.peek.hint, "再搓一张");
  assert.equal(page.data.peek.phase, "hold");
  page.openPeek();
  assert.equal(page.data.peek, null);
  assert.ok(!page.data.lookFlash?.mine);
  const wxml = read(table+"index.wxml");
  assert.match(wxml, /catchtouchmove="peekMove".*catchtouchcancel="peekEnd"/);
  assert.doesNotMatch(wxml, /模拟扔鸡蛋|模拟砸番茄|模拟收到互动|播放演示/);
});

test("首轮等待可看牌，取消不提交，确认后以服务端手牌与实际档位为准", async t => {
  const page = mountBattle(t);
  const room = { ...game(4, 2), now: 1000, version: 5, betRule: "tiered" };
  room.hand.level = 2;
  page.receive(room);
  const sent = [];
  let finish;
  page.api.send = cmd => new Promise(resolve => { sent.push(cmd); finish = resolve; });
  assert.equal(page.data.hand.mine.acting, false);
  assert.equal(page.data.hand.canLook, true);
  assert.equal(page.data.hand.warnLook, true);
  page.action(lookTap(2));
  assert.equal(page.data.sheet, "");
  page.action(lookTap());
  assert.equal(page.data.sheet, "look");
  page.dismiss();
  page.confirmLook(lookTap());
  assert.equal(sent.length, 0);
  page.action(lookTap());
  const result = page.confirmLook(lookTap());
  page.confirmLook(lookTap());
  page.action(lookTap());
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].action, sent[0].version, sent[0].handNo], ["look", 5, 1]);
  assert.equal(page.data.hand.mine.seen, false);
  finish(withLook(room, 2));
  await result;
  const { hand, lookFlash } = page.data;
  assert.equal(hand.cost, 5);
  assert.equal(hand.turn, 0);
  assert.equal(hand.pot, 4);
  assert.equal(hand.mine.kind, "对子");
  assert.equal(hand.mine.cards.length, 3);
  assert.equal(page.data.peek, null);
  assert.equal(hand.canLook, false);
  assert.equal(lookFlash.mine, true);
  assert.equal(lookFlash.message, "");
  page.action(lookTap());
  assert.equal(sent.length, 1);
});

test("首轮已闷跟、第二轮直接看牌，发牌、选人、弃牌、旁观、表决、局末均拦截", t => {
  const page = mountBattle(t);
  const room = { ...game(4), version: 1, now: 1000 };
  room.hand.players[0].eligible = true;
  page.receive(room);
  let sends = 0;
  page.send = action => { assert.equal(action, "look"); sends++; };
  assert.equal(page.data.hand.warnLook, false);
  page.action(lookTap());
  assert.equal(sends, 1);
  page.data.fx.kind = "deal";
  page.action(lookTap());
  const second = structuredClone(room);
  second.hand.round = 2;
  second.hand.players[0].eligible = false;
  second.version++;
  page.receive(second);
  page.selectOpponent({ currentTarget: { dataset: { n: 1 } } });
  assert.equal(page.data.duel.target, 1);
  page.action(lookTap());
  assert.equal(sends, 1);
  page.cancelCompare();
  page.action(lookTap());
  assert.equal(sends, 2);
  const blocked = changes => project({ ...room, hand: { ...room.hand, ...changes } }).hand.canLook;
  assert.equal(blocked({ choosing: true }), false);
  assert.equal(blocked({ choosing: true, turn: 1 }), true);
  assert.equal(blocked({ vote: { id: 3, yes: [0], no: -1 } }), false);
  assert.equal(blocked({ turn: -1, winners: [2] }), false);
  assert.equal(project({ ...room, viewer: { id: 5, name: "旁观" }, me: -1 }).hand.canLook, false);
  room.hand.players[0].out = "弃牌";
  assert.equal(project(room).hand.canLook, false);
});

test("旁家看牌保留加注、弃牌和比牌目标，合并通知单独过期，不挤占播报", t => {
  const page = mountBattle(t);
  const room = { ...game(4), now: 1000, version: 10 };
  room.hand.round = 2;
  room.hand.players[1].last = "跟注 2";
  page.receive(room);
  page.open({ currentTarget: { dataset: { sheet: "raise" } } });
  const price = page.data.price;
  const a = withLook(room, 1);
  page.receive(a);
  assert.equal(page.data.sheet, "raise");
  assert.equal(page.data.price, price);
  assert.equal(page.data.lookFlash.seat, 1);
  assert.equal(page.data.lookFlash.message, "牌友1已看牌");
  assert.equal(page.data.fx.seats[1].status, "跟注 2");
  assert.equal(page.data.hand.cost, 1);
  assert.equal(page.data.hand.players[1].seen, true);
  page.dismiss();
  page.confirmExit("fold");
  const b = withLook(a, 3);
  page.receive(b);
  assert.equal(page.data.sheet, "fold");
  page.dismiss();
  page.selectOpponent({ currentTarget: { dataset: { n: 2 } } });
  const c = withLook(b, 2);
  page.receive(c);
  page.receive(c);
  assert.equal(page.data.duel.target, 2);
  assert.equal(page.data.lookFlash.message, "牌友1、牌友3、牌友2已看牌");
  assert.equal(page.data.lookFlash.seat, -1);
  assert.deepEqual(page.data.banners, []);
  page.offset = 3250 - Date.now();
  page.tick();
  assert.equal(page.data.lookFlash.message, "牌友3、牌友2已看牌");
  page.offset = 4000 - Date.now();
  page.tick();
  assert.equal(page.data.lookFlash, null);
  assert.equal(page.data.hand.players[1].seen, true);
  page.receive(withLook(c, 0));
  assert.equal(page.data.duel, null, "本人跨端看牌，必须按新价格重选对手");
});

test("断网回执不明必须重新同步，看牌只确认一次，恢复前台不补播", async t => {
  const page = mountBattle(t);
  global.wx.showToast = () => {};
  const room = { ...game(4), now: 1000, version: 2 };
  room.hand.round = 2;
  page.receive(room);
  setPeek(page, true);
  const sent = [];
  page.api.send = async cmd => {
    sent.push(cmd.action);
    throw Object.assign(Error("offline"), { isNetworkError: true });
  };
  await page.action(lookTap());
  assert.equal(page.data.lookChecking, true);
  page.action(lookTap());
  await page.send("call");
  assert.deepEqual(sent, ["look", "sync"]);
  const state = withLook(room, 0, 3);
  page.api.send = async () => state;
  page.resuming = true;
  await page.sync();
  assert.equal(page.data.lookChecking, false);
  assert.equal(page.data.hand.mine.seen, true);
  assert.equal(page.data.hand.cost, 2);
  assert.equal(page.data.lookFlash, null);
  assert.equal(page.data.peek, null);
  assert.equal(page.peekSession, null);
  const stale = withLook(state, 1);
  stale.now += 3000;
  page.receive(stale);
  assert.equal(page.data.lookFlash, null);
});

test("全场比牌只显示在局头像，关闭后推送不强开，旧票和过期操作无效", t => {
  const page = mountBattle(t);
  const sent = [];
  page.send = (action, fields) => sent.push([action, fields]);
  const room = { ...game(8, 2), now: 1000, version: 10 };
  room.hand.players[7].out = "弃牌";
  page.receive(room);
  page.action(lookTap());
  assert.equal(page.data.sheet, "look");
  const vote = structuredClone(room);
  vote.version++;
  vote.hand.vote = { id: 11, yes: [0], no: -1 };
  page.receive(vote);
  assert.equal(page.data.sheet, "poll");
  assert.equal(page.data.hand.poll.people.length, 7);
  assert.equal(page.data.hand.poll.total, 7);
  page.confirmLook(lookTap());
  page.dismiss();
  const more = structuredClone(vote);
  more.version++;
  more.hand.vote.yes.push(3, 4);
  page.receive(more);
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.hand.poll.yes, 3);
  page.open({ currentTarget: { dataset: { sheet: "poll" } } });
  page.respond({ currentTarget: { dataset: { poll: 10, reply: "yes" } } });
  assert.equal(sent.length, 0);
  page.respond({ currentTarget: { dataset: { poll: 11, reply: "yes" } } });
  assert.deepEqual(sent, [["vote", { poll: 11, yes: true }]]);
  page.data.left = 0;
  page.respond(reply("no"));
  assert.equal(sent.length, 1);
  page.receive({ ...room, version: 14 });
  assert.equal(page.data.sheet, "");
  assert.equal(page.data.hand.canLook, true);
  const template = read(table + "sheets.wxml");
  const grid = template.split('<block wx:elif="{{sheet === \'poll\'}}">')[1].split('<block wx:elif=')[0];
  assert.match(grid, /rematch-grid.*three-cols/);
  assert.match(grid, /rematch-pending/);
  assert.match(grid, /me-label/);
  assert.doesNotMatch(grid, /class="row line"/);
});

test("积分赛预览不占座，游客登录后确认仍带原邀请，服务端决定余额", async t => {
  const page = mountBattle(t), sent = [];
  page.api.send = async cmd => {
    sent.push(cmd);
    if (cmd.action === "sync") return {matchPreview:true, title:"周末局", hostName:"小满", limit:3};
    return {...game(3,1), hand:null, now:1000, version:3, matchId:2,
      match:{players:{1:{id:1,balance:20},2:{id:2,balance:68},3:{id:3,balance:10}},completed:0}};
  };
  await page.beginInvite();
  assert.equal(page.data.matchIntent.title,"周末局");
  assert.equal(page.data.inviteStep,"");
  await page.confirmMatch();
  assert.equal(sent.length,1);
  page.api.token = "account";
  page.api.username = "阿哲";
  wx.getStorageSync = key => key === "accessToken" ? "account" : "";
  await page.confirmMatch();
  assert.equal(sent[1].action,"join");
  assert.equal(sent[1].invite,"abc");
  assert.equal(sent[1].pointsMatch,true);
  assert.equal(sent[1].balance,undefined);
  assert.equal(page.data.matchMine.balance,68);
  assert.equal(page.data.matchIntent,null);
  assert.equal(page.data.mode,"lobby");
});

test("金花道具扣分回执先收紧下注、看牌和比牌权限，保留原快照和服务器校时", async t => {
  t.mock.timers.enable({apis: ["Date", "setTimeout"], now: 100000});
  const page = mountBattle(t);
  const stage = require("./helpers/three-card-props.cjs")(t, page);
  page.api.token = "signed-in";
  wx.getStorageSync = key => key === "accessToken" ? page.api.token : "";
  const r = { ...game(3), version: 1, matchId: 1, now: 1000, chatEnabled: true,
    match: {players: {1: {id:1, balance:5}, 2: {id:2, balance:10}, 3: {id:3, balance:20}}} };
  Object.assign(r.hand, { level: 3, round: 2 });
  page.receive(r);
  const offset = page.offset;
  assert.equal(page.data.hand.canCompare, true);
  await stage.refresh();
  stage.open(1);
  page.sync = () => {};
  let count = 0;
  page.api.send = async () => ({ balance: 4 - ++count, roomVersion: 1 + count, messages: [] });
  const send = () => stage.choose({currentTarget: {dataset: {id: "tomato"}}});
  await send();
  assert.equal(page.data.hand.exact, true);
  assert.equal(page.data.hand.canLook, false);
  assert.equal(page.data.hand.canCompare, false);
  assert.deepEqual(page.data.hand.raises, []);
  let dialog;
  wx.showModal = opts => { dialog = opts; };
  t.mock.timers.tick(1000);
  send();
  assert.match(dialog.title, /跟注/);
  dialog.success({confirm: false});
  assert.equal(count, 1);
  send();
  dialog.success({confirm: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stage.data.mode, "quick");
  stage.returnTable();
  assert.equal(page.data.hand.shortBy, 1);
  assert.equal(page.data.matchLeft[1], 2);
  page.send = () => assert.fail("积分不足仍提交跟注");
  page.action({currentTarget: {dataset: {action: "call"}}});
  assert.equal(r.match.players[1].balance, 5);
  assert.equal(page.offset, offset);
});

test("积分赛跟注刚好、差一分和普通场的可操作范围独立", () => {
  const r = game(3);
  r.hand.level = 5;
  r.hand.round = 2;
  r.match = {players:{1:{id:1,balance:6},2:{id:2,balance:10},3:{id:3,balance:21}}};
  const exact = project(r).hand;
  assert.equal(exact.cost,5);
  assert.equal(exact.shortBy,0);
  assert.equal(exact.canCompare,false);
  assert.equal(exact.canLook,false);
  assert.deepEqual(exact.raises,[]);
  r.match.players[1].balance--;
  assert.equal(project(r).hand.shortBy,1);
  r.match.players[1].balance=20;
  r.hand.players[0].seen=true;
  r.hand.level=1;
  assert.deepEqual(project(r).hand.raises,[4,6,8,10]);
  delete r.match;
  assert.ok(project(r).hand.raises.includes(3));
});

test("积分赛首轮直接看牌先提醒，已闷跟保留喜钱，不影响普通场", () => {
  const r = game(3);
  r.match = {players:{1:{id:1,balance:20},2:{id:2,balance:20},3:{id:3,balance:20}}};
  assert.equal(project(r).hand.warnLook,true);
  r.hand.players[0].eligible=true;
  assert.equal(project(r).hand.warnLook,false);
  r.hand.players[0].eligible=false;
  r.hand.round=2;
  assert.equal(project(r).hand.warnLook,false);
  r.hand.round=1;
  delete r.match;
  assert.equal(project(r).hand.warnLook,true);
});

test("低余额时喜钱按各座实付展示，不能将不足部分平摊",()=>{
  const r=game(3);
  r.hand.turn=-1;
  r.hand.winners=[0];
  const e={kind:"bonus",seat:0,bonus:"顺金",amount:9,payments:[0,2,7]};
  r.hand.events=[e];
  const h=project(r).hand;
  const {bonusEffect}=require("../packages/three-card/table/bonus");
  assert.deepEqual(bonusEffect(h,e).flights.map(f=>f.value),[2,7]);
  assert.ok(h.result.awards[0].varied);
});

test("积分赛换房主后按在场玩家确认续局，未确认者退出用本次邀请号",async t=>{
  const page=mountBattle(t);
  const r=rematchRoom(4);
  r.matchId=2;
  r.match={completed:1,players:Object.fromEntries(r.members.map(p=>[p.id,{...p,initial:20,balance:p.id===1?0:20,exit:p.id===1?"out":""}]))};
  r.rematch.yes=[1];
  page.receive(r);
  assert.equal(page.data.host,true);
  assert.equal(page.data.hand.poll.total,3);
  assert.equal(page.data.hand.players[0].status,"已离开");
  assert.equal(page.data.canSettle,false);
  const guest=mountBattle(t);
  guest.receive({...r,me:2,matchId:3});
  let sent;
  guest.api.send=async cmd=>{sent=cmd;return {...r,me:2,matchId:3}};
  guest.respond(reply("no"));
  await guest.confirmRematchExit();
  assert.equal(sent.action,"respond");
  assert.equal(sent.yes,false);
  assert.equal(sent.handNo,1);
  assert.equal(sent.poll,10);
  page.receive({...r,version:11,rematch:null});
  assert.equal(page.data.canSettle,true);
  page.api.send=async cmd=>{sent=cmd;return {...r,version:12}};
  await page.action({currentTarget:{dataset:{action:"rematch"}}});
  assert.equal(sent.action,"rematch");
  assert.equal(sent.handNo,1);
});

test("炸金花积分赛离场后仍可按玩家和局次查喜钱，重新开桌保留上桌规则", t => {
  const page = mountBattle(t);
  const r = configLobby(1);
  r.matchId = 2;
  r.betRule = "classic";
  r.cap = 50;
  const h = r.records[0];
  const players = {};
  for (const p of h.players) {
    p.bonus = p.id === 2 ? 9 : -3;
    p.net += p.bonus;
    players[p.id] = { id: p.id, name: p.name, initial: 40, balance: 40 + p.net, bonus: p.bonus };
  }
  Object.assign(players[2], {
    exit: "timeout", exitHand: 1, settled: true, lastPaid: 1, lastAward: 4, lastBonus: 9,
    reward: 500, spent: 1, balance: 551,
  });
  h.events = [{ kind: "bonus", text: "顺金喜钱" }];
  r.match = { completed: 1, players };
  page.receive(r);
  assert.equal(page.room, null);
  assert.equal(page.data.mode, "matchResult");
  assert.equal(page.data.matchResult.mine.net, "+12");
  page.showMatchRecords();
  assert.equal(page.data.sheet, "scores");
  assert.deepEqual(page.data.rounds.map(r => r.number), [1]);
  assert.equal(page.data.totals[0].bonusText, "+9");
  page.player({ currentTarget: { dataset: { id: 2 } } });
  assert.equal(page.data.details[0].netText, "+12");
  page.detail({ currentTarget: { dataset: { n: 1 } } });
  assert.equal(page.data.detail.bonuses[0].text, "顺金喜钱");
  assert.equal(page.data.detail.events.length, 1);
  let modal;
  wx.showModal = v => { modal = v; };
  page.showLastMatchHand();
  assert.match(modal.content, /喜钱 \+9 分，本轮净分 \+12 分/);
  page.dismiss();
  page.againMatch();
  assert.equal(page.data.mode, "entry");
  assert.equal(page.data.matchMode, true);
  assert.equal(page.data.draft.cap, 50);
  assert.equal(page.data.draft.betRule, "classic");
  assert.equal(page.data.draft.title, r.title);
  assert.equal(page.data.draft.limit, r.limit);
  assert.equal(page.matchRecords, null);
});
