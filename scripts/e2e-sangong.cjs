// Six guests or three signed-in players, each driving a native Page controller.
// The Go fixture starts a separate disposable server and database for each test.
// Only the WeChat shell, push channel and storage are replaced.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { setTimeout: delay } = require("node:timers/promises");
require("../miniprogram/tests/helpers/native-controller.cjs");
const { inviteFrom, invitePath } = require("../miniprogram/utils/sangong-link");
const threeCard = require("../miniprogram/utils/battle-link");
const { buildPosterModel } = require("../miniprogram/utils/score-poster");
const { dealDuration } = require("../miniprogram/packages/three-card/sangong/dealing");

const [server, mode] = process.argv.slice(2);
assert.match(server, /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+$/);
const event = (dataset) => ({ currentTarget: { dataset } });
const input = (value) => ({ detail: { value: String(value) } });
const sync = (pages, force = false) => Promise.all(pages.map((p) => p.sync(force)));
const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const storage = new Map();
global.wx = {
  getStorageSync: (key) => storage.get(key) || "",
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 760 }),
  request({ url, method, header, success, fail }) {
    // Route the shared wallet client's wx.request to this test's server only.
    assert.equal(method, "GET");
    assert.equal(new URL(url).pathname, "/api/v1/miniprogram/points");
    fetch(server + "/api/v1/miniprogram/points", { headers: header })
      .then(async (r) => success({ statusCode: r.status, data: await r.json() }))
      .catch(fail);
  },
  showToast: ({ title }) => console.log(title),
  showModal: ({ success }) => {
    const answer = { confirm: true, cancel: false };
    success?.(answer);
    return Promise.resolve(answer);
  },
  reLaunch() {},
};

async function post(data, key = "", game = "sangong", token = "") {
  const res = await fetch(server + "/api/v1/miniprogram/" + game + "?placement=home", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : { "X-Battle-Key": key }),
    },
    body: JSON.stringify(data),
  });
  const body = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(data.action + " " + body.error), {
      code: body.error,
      statusCode: res.status,
    });
  return body;
}

async function client(name, token = "") {
  const key = token ? "" : (await post({ action: "guest" })).key;
  let page;
  global.Page = (controller) => {
    page = controller;
  };
  const file = require.resolve("../miniprogram/packages/three-card/sangong/index");
  delete require.cache[file];
  require(file);
  Object.assign(page, {
    active: true,
    _tplPlacement: "home",
    _tplRuntime: { live: () => true },
    api: {
      username: token ? name : "",
      token,
      storage: name,
      current: () => true,
      send: (cmd, game) => post(cmd, key, game, token),
    },
    subscribe() {},
    loadInviteCode() {},
    setData(patch, done) {
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split("."),
          last = keys.pop();
        keys.reduce((obj, k) => obj[k], this.data)[last] = value;
      }
      done?.();
    },
  });
  page.onLoad({});
  page.setCreateField("name", name);
  return page;
}

async function createTable(pages) {
  const [host, manual, ...invited] = pages;
  const password = host.data.draft.password;
  await host.create();
  assert.equal(host.data.mode, "lobby", host.data.error);
  const { code, invite, limit, cap, sangong } = host.room;
  assert.equal(limit, 6);
  assert.equal(cap, 20);
  assert.equal(sangong.bank, "nine");
  assert.equal(sangong.xMode, "eight");
  assert.deepEqual(sangong.xs, [2, 3, 4, 5, 5, 6]);
  const link = host.onShareAppMessage();
  assert.equal(link.path, invitePath(invite, "home"));
  const qr = await host.api.send({ action: "qr", code });
  assert.equal(qr.inviteScene, "sg_h_" + invite);
  assert.equal(threeCard.inviteFrom(qr.inviteScene), null);
  assert.equal(inviteFrom(threeCard.invitePath(invite, "home")), null);
  assert.deepEqual(inviteFrom(qr.inviteScene), inviteFrom(link.path));
  await assert.rejects(host.api.send({ action: "sync", code }, "three-card"), { code: "score_not_found" });
  manual.switchMode(event({ mode: "join" }));
  manual.open(event({ sheet: "manual" }));
  assert.equal(manual.data.sheet, "manual");
  manual.joinCode(input(code));
  manual.joinPassword(input(password));
  manual.joinName(input(manual.data.draft.name));
  assert.ok(manual.data.joinValid);
  await manual.join();
  assert.equal(manual.room?.code, code, manual.data.error);
  for (const p of invited) {
    const name = p.data.draft.name;
    p.link = inviteFrom(p === invited[0] ? link.path : qr.inviteScene);
    await p.beginInvite();
    assert.equal(p.data.inviteStep, "name", p.data.error);
    p.editInviteName(input(name));
    await p.joinInvite();
    assert.equal(p.room?.code, code, p.data.error);
  }
  await sync(pages);
  // Changing the rules must invalidate an existing ready vote, but preserve the invite.
  await manual.action(event({ action: "ready" }));
  await host.sync();
  host.openConfigEntry();
  host.chooseBank(event({ bank: "rotate" }));
  host.chooseCap(event({ n: 50 }));
  host.xChoose(event({ mode: "custom" }));
  host.xStep(event({ i: 5, n: 1 }));
  assert.ok(await host.saveConfig(), host.data.error);
  await manual.sync();
  assert.equal(manual.data.self.ready, false);
  assert.equal(manual.data.cap, 50);
  assert.equal(manual.data.draft.bank, "rotate");
  assert.equal(manual.data.xMax, 7);
  assert.equal(manual.data.xTitle, "自定义倍率");
  assert.equal(host.room.invite, invite);
  host.openConfigEntry();
  host.chooseBank(event({ bank: "nine" }));
  host.chooseCap(event({ n: 20 }));
  host.xChoose(event({ mode: "eight" }));
  assert.ok(await host.saveConfig(), host.data.error);
  await sync(pages);
  await Promise.all(pages.slice(1).map((p) => p.action(event({ action: "ready" }))));
  await host.sync();
  assert.ok(host.data.canStart, host.data.error);
  await host.startRoom();
  await sync(pages);
  assert.equal(host.room.hand.starter, 0);
  const message = {
    action: "chat",
    code,
    voiceEpoch: host.room.voiceEpoch,
    chatAfter: 0,
    requestId: "sg-heart",
    chatTarget: 2,
    sticker: 2,
  };
  await assert.rejects(host.api.send(message, "three-card"), { code: "score_action_forbidden" });
  host.openChatReactions(event({ i: message.chatTarget }));
  await host.sendChatReaction(event({ sticker: message.sticker }));
  assert.equal(host.data.chatRows.at(-1)?.sticker, message.sticker);
  await invited[0].sync();
  assert.ok(invited[0].data.chatRows.some((m) => m.chatTarget === 2 && m.sticker === 2 && m.seat === 0));
  await checkVoice(host, invited[0]);
}

async function checkVoice(speaker, listener) {
  const voice = (cmd) => post(cmd, "", "sangong/voice");
  const sessions = await Promise.all(
    [speaker, listener].map(async (p) => {
      const { code, voiceEpoch } = p.room;
      const { ticket } = await p.api.send({ action: "voice", code, voiceEpoch });
      const { session } = await voice({ action: "open", ticket });
      return session;
    }),
  );
  try {
    const poll = { action: "poll", session: sessions[1] };
    await assert.rejects(post(poll, "", "three-card/voice"), { code: "voice_session_closed" });
    await voice({ action: "send", session: sessions[0], mic: true });
    const { members } = await voice(poll);
    assert.equal(members.length, 2);
    assert.ok(members.some((m) => m.seat === speaker.room.me && m.mic));
  } finally {
    await Promise.all(sessions.map((session) => voice({ action: "close", session })));
  }
}

// The HTTP response, the public seat state and my local card faces have
// different visibility rules. Check them independently on every screen.
function checkCards(p, { dealt = false, shown = [], peeked = false } = {}) {
  const { me, hand } = p.room;
  assert.equal(!!p.data.peeked, peeked);
  assert.deepEqual(
    hand.events
      .filter((e) => e.kind === "reveal")
      .map((e) => e.seat)
      .sort(),
    [...shown].sort(),
  );
  for (const [i, seat] of hand.players.entries()) {
    const mine = i === me;
    const visible = shown.includes(i);
    const ui = mine ? p.data.mine : p.data.others.find((row) => row.i === i);
    assert.equal(seat.seen, visible);
    assert.equal(seat.cards?.length || 0, visible || (mine && dealt) ? 3 : 0);
    if (!visible) assert.ok(!seat.kind && !seat.fx);
    assert.equal(ui.seen, visible);
    assert.equal(p.data.players[i].seen, visible);
    assert.equal(ui.cards.length, 3);
    if (visible || (mine && peeked)) {
      assert.ok(ui.cards.every((c) => c.face));
      assert.deepEqual(
        ui.cards.map((c) => c.suit + c.rank),
        seat.cards.map((v) => "♠♥♣♦"[Math.floor(v / 13)] + ranks[v % 13]),
      );
    } else {
      assert.ok(ui.cards.every((c) => !c.face && !c.rank && !c.suit));
    }
  }
}

// onShow normally runs the controller's clock every 250 ms. Exercise it
// here instead of forcing a full sync and masking a missed refresh.
async function waitForTable(pages, at, ready, failure) {
  await delay(Math.max(0, at - Date.now()) + 100);
  for (const p of pages) p.tick();
  while (!ready() && Date.now() < at + 1500) await delay(25);
  assert.ok(ready(), failure);
}

async function checkPeek(pages, who, shown = []) {
  const version = who.room.version;
  assert.ok(who.data.canReveal);
  await who.peek();
  assert.equal(who.data.peeked, true);
  assert.equal(who.data.showcase, null);
  assert.equal(who.data.canReveal, true);
  checkCards(who, { dealt: true, shown, peeked: true });
  // Exercise the same touch handlers as the mini program, including a
  // snapshot between the two strokes. Neither stroke publishes the cards.
  const rub = () => {
    const touch = (clientX) => ({ identifier: 1, clientX, clientY: 460 });
    who.peekStart({ touches: [touch(80)] });
    who.peekEnd({ type: "touchend", touches: [], changedTouches: [touch(200)] });
  };
  rub();
  assert.equal(who.data.peek.hint, "再搓一张");
  // Request a full snapshot even if another seat received no push.
  await sync(pages, true);
  rub();
  assert.equal(who.data.peek.phase, "spread");
  assert.equal(who.data.canReveal, true);
  for (const p of pages) {
    assert.equal(p.room.version, version);
    checkCards(p, { dealt: true, shown, peeked: p === who });
  }
}

async function revealOne(pages, actor, shown) {
  const i = actor.room.me;
  assert.ok(actor.data.canReveal);
  await actor.reveal();
  shown.push(i);
  await sync(pages);
  for (const p of pages) {
    checkCards(p, { dealt: true, shown });
    const row = p.data.players[i];
    assert.deepEqual(p.room.hand.players[i].cards, actor.room.hand.players[i].cards);
    assert.equal(row.kind, p.room.hand.players[i].kind);
    assert.equal(row.fx, p.room.hand.players[i].fx || "");
    if (p === actor && row.fx) {
      assert.equal(p.data.showcase?.person.i, i);
      assert.equal(p.data.showcase.fx, row.fx);
      assert.equal(p.data.showcase.cards.length, 3);
      assert.equal(p.data.showcase.score, "");
      assert.deepEqual(p.data.showcase.flare.flights, []);
    } else if (!p.data.mine.seen || p === actor) {
      assert.equal(p.data.showcase, null);
    }
    if (!p.data.mine.seen) assert.ok(p.data.canReveal);
    p.skipReveal();
  }
}

async function playHand(pages, number, dealer, automatic = false) {
  const [host] = pages,
    banker = pages[dealer];
  const players = pages.filter((p) => p !== banker);
  const wagers = [1, 5, 13, 15, 20];
  for (const p of pages) {
    assert.equal(p.data.mode, "table");
    assert.equal(p.room.hand.number, number);
    assert.equal(p.room.hand.starter, dealer);
    assert.equal(p.data.needsBet, p !== banker);
    assert.equal(p.data.sheet, p === banker ? "" : "bet");
    assert.equal(p.data.canReveal, false);
    assert.deepEqual(p.data.stakes, []);
    checkCards(p);
  }
  const cmd = { code: host.room.code, handNo: number, version: host.room.version };
  const invalid = { ...cmd, action: "bet", requestId: "too-high-" + number, wager: 21 };
  await assert.rejects(players[0].api.send(invalid), { code: "score_invalid_input" });
  await Promise.all(
    players.map(async (p, i) => {
      assert.deepEqual(p.data.betOptions, [1, 6, 11, 15, 20]);
      p.betInput(input("1.5"));
      assert.equal(p.data.validBet, false);
      if (p.data.betOptions.includes(wagers[i])) p.chooseBet(event({ n: wagers[i] }));
      else p.betInput(input(wagers[i]));
      assert.equal(p.data.validBet, true);
      assert.equal(p.data.betValue, wagers[i]);
      await p.placeBet();
    }),
  );
  await sync(pages);
  const { dealAt, revealAt, phase } = host.room.hand.sangong;
  const deadline = revealAt + 6000;
  assert.equal(phase, "reveal", host.data.error);
  assert.equal(revealAt - dealAt, dealDuration(pages.length));
  for (const p of pages) {
    assert.equal(p.data.timed, false);
    assert.equal(p.room.hand.deadline, deadline);
    await p.peek();
    checkCards(p);
    assert.equal(p.data.canReveal, false);
    assert.equal(p.data.mine.wager, p === banker ? 0 : wagers[players.indexOf(p)]);
    assert.equal(p.data.stakes.length, players.length);
    for (const [index, player] of players.entries()) {
      const stake = p.data.stakes.find((s) => s.seat === player.room.me);
      assert.equal(stake.mine, p === player);
      assert.equal(stake.amount, wagers[index]);
      assert.equal(
        stake.group.pieces.reduce((sum, c) => sum + c.value * c.count, 0),
        stake.amount,
      );
      if (stake.amount === 15)
        assert.deepEqual(
          stake.group.pieces.map((c) => c.value),
          [10, 5],
        );
    }
    assert.ok(p.data.dealFx);
    assert.equal(p.data.dealFx.cards[0].seat, dealer);
  }
  await assert.rejects(banker.api.send({ ...cmd, action: "reveal", requestId: "too-early-" + number }), {
    code: "score_invalid_state",
  });
  await assert.rejects(players[0].api.send({ ...invalid, requestId: "again-" + number, wager: 4 }), {
    code: "score_invalid_state",
  });
  // Reconnect with the same guest proof during dealing. Even the requester
  // receives no private cards and the server must preserve the reveal time.
  const guest = players[1];
  guest.onHide();
  assert.equal(guest.data.dealFx, null);
  guest.active = true;
  await guest.sync(true);
  assert.ok(guest.data.dealFx);
  assert.equal(guest.data.stakes.length, players.length);
  assert.ok(guest.data.stakes.every((s) => !s.fly));
  assert.equal(guest.data.dealFx.placing, false);
  checkCards(guest);
  assert.equal(guest.room.hand.sangong.revealAt, revealAt);
  await waitForTable(
    pages,
    revealAt,
    () => pages.every((p) => p.room.hand.players[p.room.me].cards?.length === 3 && !p.syncing),
    "deal finished without automatically fetching private cards",
  );
  for (const p of pages) checkCards(p, { dealt: true });
  assert.ok(pages.every((p) => p.data.canReveal && !p.data.dealFx));
  const hands = pages.map((p) => p.room.hand.players[p.room.me].cards.slice());
  assert.equal(new Set(hands.flat()).size, pages.length * 3);
  if (automatic) {
    await checkPeek(pages, banker);
    // No client calls reveal. A late sync must neither reveal early nor
    // restart the six-second clock, even when betting was untimed.
    await delay(Math.max(0, deadline - Date.now() - 900));
    await sync(pages, true);
    for (const p of pages) {
      checkCards(p, { dealt: true, peeked: p === banker });
      assert.equal(p.room.hand.deadline, deadline);
    }
    await waitForTable(pages, deadline, () => pages.every((p) => p.data.done), "missed automatic showdown");
  } else {
    const shown = [];
    await checkPeek(pages, guest);
    await revealOne(pages, guest, shown);
    await checkPeek(pages, banker, shown);
    await revealOne(pages, banker, shown);
    const rest = players.filter((p) => p !== guest);
    // Other players may go straight from three backs to a public reveal.
    for (const p of rest.slice(0, -2)) await revealOne(pages, p, shown);
    await Promise.all(rest.slice(-2).map((p) => p.reveal()));
    await sync(pages);
  }
  for (const p of pages) {
    if (p.data.showcase) assert.ok(p.data.showcase.fx, "ordinary hand triggered a full-screen reveal");
    p.skipReveal();
    if (p.data.showcase) p.skipReveal(); // A later batch of public hands can follow the player's own reveal.
    assert.equal(p.data.done, true, p.data.error);
    assert.deepEqual(p.data.stakes, []);
    assert.equal(p.data.completed, number);
    assert.ok(p.data.players.every((row) => row.seen && row.cards.every((c) => c.face)));
    const rows = p.room.hand.players;
    assert.deepEqual(
      rows.map((row) => row.cards),
      hands,
    );
    const reveals = p.room.hand.events.filter((e) => e.kind === "reveal");
    assert.equal(reveals.length, pages.length);
    assert.ok(reveals.every((e) => (automatic ? e.at === deadline : e.at >= revealAt && e.at < deadline)));
    assert.equal(
      rows.reduce((sum, row) => sum + row.net, 0),
      0,
    );
    players.forEach((q, i) => {
      const row = rows[q.room.me];
      const winner = row.net > 0 ? row : rows[dealer];
      const multiplier =
        { boom: 6, big: 5, small: 5, mixed: 4, nine: 3 }[winner.fx] ||
        (/八$|^8点$/.test(winner.kind) ? 2 : 1);
      assert.equal(row.paid, wagers[i]);
      assert.equal(Math.abs(row.net), wagers[i] * multiplier);
      assert.equal(p.data.detail.rows[q.room.me].mult, multiplier);
    });
    const next = p.room.hand.sangong.nextDealer;
    const nines = rows.map((row, i) => (row.fx === "nine" ? i : -1)).filter((i) => i >= 0);
    if (nines.length) assert.ok(nines.includes(next));
    else assert.equal(next, dealer);
    assert.equal(p.data.detail.next.name, pages[next].data.self.name);
  }
  // Results stay on the table. A player can skip comparison or open the detail sheet.
  await delay(450);
  assert.ok(pages.every((p) => !p.data.sheet && p.data.summary));
  for (const p of pages) p.skipCompare();
  host.openSheet("result");
  assert.equal(host.data.sheet, "result");
  const special = host.data.players.find((p) => p.fx);
  if (special) {
    host.replayHand(event({ i: special.i }));
    assert.ok(host.data.showcase?.replay);
    assert.equal(host.data.showcase.person.i, special.i);
    host.skipReveal();
    assert.equal(host.data.sheet, "result");
  }
}

async function play() {
  const pages = [];
  try {
    for (const name of ["小北", "阿南", "小满", "可乐", "西柚", "木木"]) pages.push(await client(name));
    const [host, ...guests] = pages;
    await createTable(pages);
    await playHand(pages, 1, 0);
    const next = host.room.hand.sangong.nextDealer;
    await host.again();
    await sync(pages);
    assert.ok(guests.every((p) => p.data.poll && !p.data.poll.answered));
    await Promise.all(guests.map((p) => p.accept()));
    await sync(pages);
    await playHand(pages, 2, next, true);
    await host.again();
    await sync(pages);
    const departing = guests.at(-1);
    departing.decline();
    await departing.confirmRematchExit();
    assert.equal(departing.data.mode, "entry");
    await host.sync();
    assert.equal(host.data.mode, "lobby");
    assert.equal(host.data.count, 5);
    host.open(event({ sheet: "rate" }));
    assert.equal(host.data.rateValue, 1);
    host.presetRate(event({ rate: 0.1 }));
    assert.ok(host.data.estimate.every((r) => r.amount === r.net * 10));
    host.presetRate(event({ rate: 0.5 }));
    await host.settleRoom();
    assert.equal(host.data.mode, "final", host.data.error);
    assert.equal(host.room.final.cents, 50);
    const { posterRoom, rows, transfers, rateText } = host.data.final;
    assert.equal(rows.length, 6);
    assert.ok(rows.every((p) => p.amountCents === p.totalPoints * 50));
    assert.ok(rows.some((r) => r.name.includes("已离桌")));
    host.poster();
    assert.ok(host.data.posterOpen);
    const model = buildPosterModel({
      room: posterRoom,
      settlementRows: rows,
      settlementTransfers: transfers,
      settlementRateText: rateText,
    });
    assert.equal(model.championTitle, "赌神");
    assert.equal(model.gameTag, "比三公 · 已结算");
    assert.equal(model.rows.length, 6);
    assert.equal(model.rows[0].name, rows[0].name);
    await sync(guests.slice(0, -1));
    for (const guest of guests.slice(0, -1)) {
      assert.equal(guest.data.mode, "final");
      assert.deepEqual(guest.data.final.rows, rows);
    }
    console.log(
      "sangong: six seats, private peek, manual and 6s auto reveal, chat, voice, rematch, exit and poster OK",
    );
  } finally {
    pages.forEach((p) => p.onUnload());
  }
}

async function verifyPointsResult(page, left) {
  page.skipReveal();
  if (page.data.compare) {
    assert.equal(page.data.canNext, false);
    assert.ok(page.data.summary.title);
    page.skipCompare();
  }
  assert.equal(page.data.mode, "matchResult", page.data.error);
  const { matchResult: result } = page.data;
  assert.equal(result.game, "比三公");
  assert.equal(result.completed, 1);
  assert.equal(result.exited, left);
  if (!left) {
    assert.equal(result.done, true);
    assert.equal(result.endedByCount, true);
  }
  assert.equal(result.rows.length, 3);
  assert.equal(
    result.rows.reduce((sum, row) => sum + row.balance, 0),
    60,
  );
  assert.equal(result.rows.filter((row) => row.exit === "leave").length, 1);
  assert.equal(result.mine.settled, true);

  page.showMatchRecords();
  assert.equal(page.data.sheet, "scores");
  assert.equal(page.data.scoreTab, "rounds");
  assert.equal(page.data.rounds.length, 1);
  page.detail(event({ n: page.data.rounds[0].n }));
  assert.equal(page.data.sheet, "record");
  const { detail } = page.data;
  assert.equal(detail.n, 1);
  assert.equal(detail.next, null);
  assert.equal(detail.canNext, false);
  assert.equal(detail.personal.net, result.mine.totalNet);
  assert.deepEqual(
    detail.rows.map((r) => r.wager),
    [0, 1, 1],
  );
  for (const row of detail.rows) {
    assert.equal(row.net, result.rows.find((p) => p.id === row.id).totalNet);
    if (!row.banker) assert.equal(Math.abs(row.net), row.wager * row.mult);
    assert.ok(row.cards.every((c) => c.face));
  }
  page.dismiss();
  page.dismiss();
  page.showMatchPoster();
  const { room, rows } = page.data.matchPoster;
  assert.equal(room.gameType, "sangong");
  assert.ok(room.pointsMatch);
  const model = buildPosterModel({ room, settlementRows: rows });
  assert.equal(model.gameTag, "比三公 · 积分赛");
  assert.equal(model.championTitle, "赌神");
  assert.equal(model.rows.length, 3);
  assert.ok(rows.every((row) => !("balance" in row || "id" in row || "charges" in row)));
  page.setMatchAnonymous({ detail: { value: true } });
  assert.deepEqual(
    page.data.matchPoster.rows.map((r) => r.name),
    ["玩家 1", "玩家 2", "玩家 3"],
  );
  page.closeMatchPoster();

  await page.loadMatchBalance();
  assert.equal(page.data.matchHeld, 0);
  assert.equal(page.data.matchBalance, 20 + result.mine.totalNet);
  const { wallet } = await require("../miniprogram/utils/request").request({
    path: "/miniprogram/points",
    bearerToken: page.api.token,
  });
  const entries = wallet.history.filter((row) => row.source?.startsWith("match-"));
  // The banker can split the two wagers. A zero net releases the hold
  // without writing any points transaction.
  assert.deepEqual(
    entries.map((row) => [row.source, row.delta]),
    result.mine.totalNet === 0 ? [] : [["match-sangong", result.mine.totalNet]],
  );
}

async function playPoints() {
  const accounts = JSON.parse(readFileSync(0, "utf8"));
  assert.equal(accounts.length, 3);
  const pages = [];
  try {
    for (const { name, token } of accounts) pages.push(await client(name, token));
    const [host, player, retiring] = pages;
    host.chooseLimit(event({ n: 3 }));
    host.chooseBank(event({ bank: "rotate" }));
    host.selectMatch(event({ mode: "points" }));
    await host.loadMatchBalance();
    assert.equal(host.data.matchBalance, 20);
    await host.create();
    assert.equal(host.data.mode, "lobby", host.data.error);
    const invitation = inviteFrom(host.onShareAppMessage().path);
    for (const p of [player, retiring]) {
      p.link = invitation;
      await p.beginInvite();
      assert.ok(p.data.matchIntent, p.data.error);
      await p.confirmMatch();
      assert.equal(p.data.mode, "lobby", p.data.error);
    }
    await sync(pages);
    for (const p of pages) {
      assert.equal(p.data.matchMine.initial, 20);
      await p.loadMatchBalance();
      assert.equal(p.data.matchBalance, 0);
      assert.equal(p.data.matchHeld, 20);
    }
    await Promise.all([player, retiring].map((p) => p.action(event({ action: "ready" }))));
    await host.sync();
    await host.startRoom();
    await sync(pages);
    assert.equal(host.room.hand.starter, 0);
    assert.equal(host.room.sangong.bank, "rotate");
    assert.equal(host.data.timed, true);
    // 20 points cover two opponents at the maximum multiplier of six.
    assert.equal(player.data.maxBet, 1);
    assert.equal(retiring.data.maxBet, 1);
    player.betInput(input(2));
    assert.equal(player.data.validBet, false);
    retiring.betInput(input(1));
    await retiring.placeBet();
    await retiring.leaveMatch();
    assert.equal(retiring.data.matchMine.leaving, true, retiring.data.error);
    player.betInput(input(1));
    await player.placeBet();
    await sync(pages);
    assert.equal(host.data.matchLeft[host.data.self.id], 8);
    const { revealAt } = host.room.hand.sangong;
    assert.equal(revealAt - host.room.hand.sangong.dealAt, dealDuration(3));
    const deadline = revealAt + 6000;
    for (const p of pages) {
      assert.equal(p.room.hand.deadline, deadline);
      checkCards(p);
    }
    await delay(Math.max(0, revealAt - Date.now()) + 100);
    await sync(pages, true);
    const shown = [retiring.room.me];
    for (const p of pages) {
      checkCards(p, { dealt: true, shown });
      assert.equal(p.room.hand.events.find((e) => e.kind === "reveal").at, revealAt);
      if (p !== retiring) assert.equal(p.data.showcase, null);
      p.skipReveal();
      assert.equal(p.data.canReveal, p !== retiring);
    }
    await checkPeek(pages, host, shown);
    await revealOne(pages, host, shown);
    await checkPeek(pages, player, shown);
    await delay(Math.max(0, deadline - Date.now()) + 100);
    await sync(pages);
    for (const p of pages) {
      await verifyPointsResult(p, p === retiring);
      const reveals = p.matchRecords[0].events.filter((e) => e.kind === "reveal");
      assert.deepEqual(
        reveals.map((e) => e.seat),
        [2, 0, 1],
      );
      assert.equal(reveals[0].at, revealAt);
      assert.ok(reveals[1].at >= revealAt && reveals[1].at < deadline);
      assert.equal(reveals[2].at, deadline);
    }
    console.log("sangong points: sign-in, caps, exit, timed auto reveal, standings, ledger and posters OK");
  } finally {
    pages.forEach((p) => p.onUnload());
  }
}

(mode === "--points" ? playPoints() : play())
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
