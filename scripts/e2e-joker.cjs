// Run via go test -tags joker_e2e ./internal/httpapi -run TestJokerMiniProgram.
// Each player owns an independent wx storage, even for concurrent moves.
// The native session, room, replay and wallet clients all use the Go server.
const assert = require("node:assert/strict");
const { AsyncLocalStorage } = require("node:async_hooks");
const { readFileSync } = require("node:fs");
const [server, envVersion, mode] = process.argv.slice(2);
assert.match(server, /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+$/);
const points = mode === "--points";
const accounts = points ? JSON.parse(readFileSync(0, "utf8")) : [];
const devices = new AsyncLocalStorage();
const event = (dataset) => ({ currentTarget: { dataset } });
const input = (field, value) => ({ ...event({ field }), detail: { value } });

global.wx = {
  getAccountInfoSync: () => ({miniProgram:{envVersion}}),
  getStorageSync: (key) => devices.getStore()?.get(key) || "",
  setStorageSync: (key, value) => devices.getStore().set(key, structuredClone(value)),
  removeStorageSync: (key) => devices.getStore().delete(key),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 760 }),
  request({ url, method, header, data, success, fail }) {
    const { pathname, search } = new URL(url);
    assert.match(pathname, /^\/api\/v1\/miniprogram\/(joker|points|game-history|page-entry\/game\.joker)$/);
    fetch(server + pathname + search, {
      method,
      headers: header,
      body: JSON.stringify(data),
      redirect: "error",
    })
      .then(async (res) => success({ statusCode: res.status, data: await res.json() }))
      .catch(fail);
  },
};
const { inviteFrom, invitePath } = require("../miniprogram/utils/joker-link");
const { request } = require("../miniprogram/utils/request");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../miniprogram/config");
let controller;
global.Page = (definition) => {
  controller = definition;
};
require("../miniprogram/packages/three-card/joker/index");

async function client(account) {
  const storage = new Map();
  if (account) {
    storage.set(ACCESS_TOKEN_STORAGE_KEY, account.accessToken);
    storage.set("funboxUser", account.user);
  }
  let page;
  const run = (fn) => devices.run(storage, () => fn(page));
  async function load() {
    page = {
      ...controller,
      data: structuredClone(controller.data),
      subscribe() {}, // Pull changes explicitly to test stale-version races.
      loadInviteCode() {}, // No canvas in the shell. The test requests QR metadata directly.
      setData(patch, done) {
        for (const [path, value] of Object.entries(patch)) {
          const keys = path.split("."),
            last = keys.pop();
          keys.reduce((obj, k) => obj[k], this.data)[last] = value;
        }
        done?.();
      },
    };
    page.onLoad({ from:"home" });
    await page.onShow();
    assert.equal(page.data.tplReady, true, page.data.tplMessage);
    assert.equal(page.data.tpl.sections.controls.onTap, "play");
    page.setPreference({ motion: false, effects: false });
  }
  await run(load);
  return {
    run,
    async reload() {
      run((p) => {
        p.onHide();
        p.onUnload();
      });
      await run(load);
      await run((p) => p.roomResume());
    },
    close() {
      run((p) => {
        p.onHide();
        p.onUnload();
      });
    },
  };
}

async function enter(host, friend) {
  const { code, password, link } = await host.run(async (p) => {
    p.friends();
    p.roomLimit(event({ n: 2 }));
    p.roomEdit(event({ field: "name" }));
    p.roomSave(input("name", "小北"));
    if (points) {
      p.roomMode(event({ mode: "points" }));
      await p.loadMatchBalance();
      assert.equal(p.data.matchBalance, 20);
    }
    await p.roomCreate();
    if (points) {
      assert.equal(p.data.matchIntent?.create, true);
      await p.confirmMatch();
    }
    assert.ok(p.data.room.waiting, p.data.room.error);
    const { code, invite } = p.room;
    const link = p.onShareAppMessage().path;
    assert.equal(link, invitePath(invite, "home"));
    const qr = await p.api.send({ action: "qr", code });
    assert.deepEqual(inviteFrom(qr.inviteScene), inviteFrom(link));
    return { code, password: p.data.room.password, link };
  });
  await friend.run(async (p) => {
    p.roomOpen("join");
    if (points) {
      p.roomLink = inviteFrom(link);
      await p.roomBeginInvite();
      assert.equal(p.data.matchIntent?.create, false);
      assert.equal(p.data.matchIntent.hostName, "小北");
      await p.confirmMatch();
    } else {
      p.roomPanel(event({ panel: "manual" }));
      p.roomInput(input("code", code));
      p.roomInput(input("joinPassword", password));
      p.roomInput(input("name", "阿南"));
      await p.roomJoin();
    }
    assert.equal(p.room?.code, code, p.data.room.error);
    assert.ok(await p.roomReady(), p.data.room.error);
  });
  const hand = await host.run(async (p) => {
    await p.sync();
    assert.equal(p.data.room.canStart, true);
    assert.ok(await p.roomStart(), p.data.room.error);
    assert.equal(p.data.mode, "table", p.data.message);
    assert.equal(p.data.s.rules, 2);
    assert.equal(p.data.s.hand.length, 8);
    p.openChatQuickDock();
    await p.sendChatSticker(event({ sticker: 2, fromDock: true }));
    assert.equal(p.data.chatRows.at(-1)?.sticker, 2);
    return p.data.s.hand;
  });
  await friend.run(async (p) => {
    await p.sync();
    assert.equal(p.data.mode, "table", p.data.message);
    assert.deepEqual(p.data.s.hand, hand);
    assert.ok(p.data.chatRows.some((m) => m.sticker === 2 && m.seat === 0));
  });
  if (points)
    for (const device of [host, friend])
      await device.run(async (p) => {
        await p.loadMatchBalance();
        assert.equal(p.data.matchBalance, 0);
        assert.equal(p.data.matchHeld, 20);
      });
}

async function step(p, operation) {
  const seq = p.run.seq;
  await operation();
  assert.equal(p.data.syncError, false);
  assert.equal(p.run.seq, seq + 1, p.data.message);
  assert.equal(p.room.joker.moves.length, p.run.seq);
  const mine = p.room.joker.players[p.room.me];
  assert.equal(mine.total, p.data.s.total);
  assert.equal(mine.round, p.data.s.round);
  assert.equal(mine.best, p.data.s.best);
  assert.equal(mine.phase, p.data.s.phase);
}

async function play(host, friend) {
  await Promise.all([
    host.run((p) => {
      p.hint();
      return step(p, () => p.play());
    }),
    friend.run((p) => {
      p.tapCard(event({ id: p.data.cards[0].id }));
      return step(p, () => p.swap());
    }),
  ]);
  await host.run(async (p) => {
    await p.sync(true);
    assert.deepEqual(
      p.room.joker.moves.map((m) => m.kind),
      ["play"],
    );
    assert.equal(p.data.standings.find((row) => !row.mine).total, 0);
  });
  const before = host.run((p) => p.data.s);
  await host.reload();
  await host.run(async (p) => {
    assert.deepEqual(p.data.s, before);
    p.inspect(event({ i: 0 }));
    await step(p, () => p.move(event({ to: 1 })));
  });
  // Use low singles for the second player's loss. Opening hands are shuffled.
  await friend.run(async (p) => {
    for (let i = 0; i < 4; i++) {
      const lowest = p.data.cards.reduce((a, b) => a.pips < b.pips ? a : b);
      p.tapCard(event({ id: lowest.id }));
      await step(p, () => p.play());
    }
    assert.equal(p.data.mode, "final");
    assert.equal(p.data.match.done, false);
    assert.equal(p.data.history.length, 0);
  });
  await host.run(async (p) => {
    while (p.data.mode !== "final") {
      assert.ok(p.run.seq < 24, "unexpected turn loop");
      if (p.data.mode === "shop") {
        if (p.data.s.round === 1) {
          const coins = p.data.s.coins;
          await step(p, () => p.openPack());
          assert.equal(p.data.sheet, "pack");
          assert.equal(p.data.s.coins, coins - p.data.s.pack.cost);
          const id = p.data.packFocus.id;
          await step(p, () => p.pickPack(event({ id })));
          assert.equal(p.data.s.pack, null);
          assert.equal(p.data.team[2].id, id);
          p.inspect(event({ i: 2 }));
          p.askSell();
          await step(p, () => p.sell());
          assert.equal(p.data.team.length, 2);
          await step(p, () => p.refreshShop());
          const offer = p.data.s.offers.find((o) => o.cost <= p.data.s.coins);
          if (offer) await step(p, () => p.buy(event({ id: offer.id })));
        }
        await step(p, () => p.nextAct());
      } else {
        p.hint();
        await step(p, () => p.play());
      }
    }
    assert.equal(p.data.match.done, true);
  });
  await friend.run((p) => p.sync());
}

async function verify(device, seat) {
  return device.run(async (p) => {
    assert.equal(p.data.mode, "final");
    assert.equal(p.room.joker.phase, "finished");
    assert.equal(p.data.match.done, true);
    const rows = p.data.report.standings;
    assert.equal(rows.length, 2);
    assert.equal(rows[seat].mine, true);
    assert.ok(rows[0].total > rows[1].total);
    assert.equal(p.data.history.length, 1);
    assert.equal(p.data.history[0].total, rows[seat].total);
    assert.ok(p.onShareAppMessage().path.includes("&seed=" + p.data.s.seed));
    assert.ok(p.onShareAppMessage().path.includes("&rules=2"));
    p.poster();
    assert.equal(p.data.posterRows.length, 2);
    assert.equal(p.data.posterRoom.total, rows[seat].total);
    p.closePoster();
    if (points) {
      const delta = seat === 0 ? 10 : -10;
      assert.equal(Number(rows[seat].delta), delta);
      await p.loadMatchBalance();
      assert.equal(p.data.matchHeld, 0);
      assert.equal(p.data.matchBalance, 20 + delta);
      const { wallet } = await request({ path: "/miniprogram/points", auth: true });
      assert.deepEqual(
        wallet.history.filter((r) => r.source === "match-joker").map((r) => r.delta),
        [delta],
      );
      const history = await request({ path: "/miniprogram/game-history?placement=profile", auth: true });
      assert.equal(history.total, 1);
      const [result] = history.matches;
      assert.equal(result.gameType, "joker");
      assert.equal(result.outcome, seat === 0 ? "win" : "loss");
      assert.equal(result.details.rows[seat].net, delta);
    }
    return rows.map((r) => [r.name, r.total, r.rank, r.delta]);
  });
}

async function main() {
  const host = await client(accounts[0]),
    friend = await client(accounts[1]);
  try {
    await enter(host, friend);
    await play(host, friend);
    assert.deepEqual(await verify(host, 0), await verify(friend, 1));
    console.log(
      "joker",
      points ? "points and wallet" : "guests",
      "online deal, chat, independent moves, reconnect and result OK",
    );
  } finally {
    host.close();
    friend.close();
  }
}
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
