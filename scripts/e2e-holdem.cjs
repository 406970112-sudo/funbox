// Run against the local Go test fixture only. WeChat UI, push and the
// microphone are replaced here. All game transitions go through the API.
const assert = require("node:assert/strict");
require("../miniprogram/tests/helpers/native-controller.cjs");
const [server, scenario] = process.argv.slice(2);
assert.match(server, /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+$/);
const endpoint = server + "/api/v1/miniprogram/holdem";
const event = dataset => ({ currentTarget: { dataset } });
const storage = new Map();
global.wx = {
  getStorageSync: key => storage.get(key) || "",
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  showToast: ({ title }) => console.log(title),
};

async function post(data, key, voice = false) {
  const response = await fetch(endpoint + (voice ? "/voice" : "?placement=home"), {
    method: "POST", headers: { "Content-Type": "application/json", "X-Battle-Key": key },
    body: JSON.stringify(data),
  });
  const body = await response.json();
  assert.equal(response.status, 200, data.action + " " + (body.error || response.status));
  return body;
}

async function client(name) {
  const { key } = await post({ action: "guest" }, "");
  let page;
  global.Page = controller => { page = controller; };
  const file = require.resolve("../miniprogram/packages/three-card/holdem/index");
  delete require.cache[file];
  require(file);
  Object.assign(page, {
    active: true, _tplPlacement: "home",
    api: {
      username: "", storage: name, current: () => true,
      send: cmd => post(cmd.code && !cmd.roomId && cmd.action !== "join" ?
        { ...cmd, roomId: page.room.roomId } : cmd, key),
    },
    subscribe() {}, loadInviteCode() {},
    setData(patch, done) {
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split("."), last = keys.pop();
        keys.reduce((p, k) => p[k], this.data)[last] = value;
      }
      done?.();
    },
  });
  page.onLoad({});
  page.setCreateField("name", name);
  return page;
}

const voice = data => post(data, "", true);
const sync = pages => Promise.all(pages.map(p => p.sync(true)));
async function communicate(pages, table) {
  const text = "第 " + table + " 桌";
  await Promise.all(pages.map(async p => {
    p.setData({ chatOpen: true });
    await p.sendTableMessage({ text });
    p.dismissTableChat();
    if (scenario !== "voice") return;
    const { code, voiceEpoch } = p.room;
    const { ticket } = await p.api.send({ action: "voice", code, voiceEpoch });
    const { session } = await voice({ action: "open", ticket });
    p.channel = session;
    await voice({ action: "send", session, mic: true });
  }));
  await sync(pages);
  for (const p of pages) {
    assert.equal(p.data.chatRows.length, pages.length);
    assert.ok(p.data.chatRows.every(m => m.text === text));
  }
}

async function exchangeFrames(pages, table) {
  await Promise.all(pages.map(({ channel: session, room }) =>
    voice({ action: "send", session, frames: [Buffer.from([table, room.me]).toString("base64")] })));
  const replies = await Promise.all(pages.map(p => voice({ action: "poll", session: p.channel })));
  // The relay discards late frames. Check every frame we actually received.
  let received = 0;
  for (const [i, reply] of replies.entries()) {
    for (const packet of reply.frames || []) {
      const [sender, origin, claimedSeat] = Buffer.from(packet, "base64");
      assert.equal(origin, table);
      assert.equal(sender, claimedSeat);
      assert.notEqual(sender, i);
      received++;
    }
  }
  return received;
}

async function play(table, size) {
  const pages = [];
  try {
    const host = await client("房主" + table);
    pages.push(host);
    host.setCreateField("limit", size);
    assert.ok(await host.create(), host.data.error);
    const { roomId, invite } = host.room;
    for (let seat = 1; seat < size; seat++) {
      const p = await client("玩家" + table + "-" + seat);
      pages.push(p);
      const join = async () => {
        p.link = { invite, from: "home" };
        await p.checkInvite();
        assert.equal(p.data.inviteStep, "name");
        p.editInviteName({ detail: { value: p.data.draft.name } });
        assert.ok(await p.joinInvite(), p.data.error);
      };
      await join();
      if (size === 2) {
        const member = p.room.memberId;
        assert.ok(await p.send("leave"), p.data.error);
        await join();
        assert.equal(p.room.memberId, member);
      }
      assert.ok(await p.action(event({ action: "ready" })), p.data.error);
    }
    await host.sync(true);
    assert.ok(host.data.canStart);
    assert.ok(await host.startRoom(), host.data.error);
    await sync(pages);
    // Reopen the original invitation mid-hand. No second join or redeal.
    const guest = pages[1];
    const { memberId, hand } = guest.room;
    guest.resetRoom();
    guest.link = { invite, from: "home" };
    await guest.checkInvite();
    assert.equal(guest.room?.memberId, memberId);
    assert.deepEqual(guest.room.hand.mine.hole, hand.mine.hole);
    assert.equal(guest.room.hand.deadline, hand.deadline);
    if (scenario === "chat" || scenario === "voice") await communicate(pages, table);

    let received = 0;
    const streets = new Set();
    for (let i = 0; i < 5 * size; i++) {
      await sync(pages);
      if (host.room.phase === "handEnd") break;
      assert.equal(host.room.phase, "playing");
      streets.add(host.room.hand.street);
      for (const p of pages) {
        assert.equal(p.data.hand.mine.hole.length, 2);
        assert.equal(p.data.hand.players.filter(s => s.hole.length).length, 1);
        assert.equal(p.data.hand.mine.total, "0");
      }
      if (scenario === "voice" && i % size === 0) received += await exchangeFrames(pages, table);
      const p = pages[host.room.hand.turn];
      if (i === 0) {
        p.openSheet("raise");
        p.customRaise({ detail: { value: "20" } });
        assert.ok(await p.confirmRaise(), p.data.error);
      } else {
        const action = p.data.hand.legal.callBy ? "call" : "check";
        assert.ok(await p.action(event({ action })), p.data.error);
      }
    }
    if (scenario === "voice") assert.ok(received > 0);
    assert.equal(streets.size, 4);
    assert.equal(host.room.phase, "handEnd");
    assert.equal(host.data.hand.pot, 20 * size);
    await host.scores();
    assert.equal(host.data.statement.rows.length, size);
    await host.records();
    assert.equal(host.data.history.length, 1);
    await host.openDetail(event({ n: 1 }));
    assert.equal(host.data.detail.rows.length, size);

    assert.ok(await host.send("rematch"), host.data.error);
    for (const p of pages.slice(1)) {
      await p.sync(true);
      assert.ok(p.data.vote.canReply);
      assert.ok(await p.respond(event({ yes: true })), p.data.error);
    }
    for (let i = 1; i < size; i++) {
      await sync(pages);
      const p = pages[host.room.hand.turn];
      assert.equal(p.data.hand.number, 2);
      assert.ok(await p.action(event({ action: "fold" })), p.data.error);
    }
    await sync(pages);
    assert.ok(await host.send("settle"), host.data.error);
    assert.equal(host.data.final.completed, 2);
    assert.equal(host.data.final.rows.reduce((sum, p) => sum + p.totalNet, 0), 0);
    host.poster();
    assert.equal(host.data.posterRows.length, size);
    await pages[1].sync(true);
    assert.equal(pages[1].data.mode, "final");
    await pages[1].records();
    assert.equal(pages[1].data.history.length, 2);
    host.again();
    assert.ok(await host.create(), host.data.error);
    assert.equal(host.room.completed, 0);
    assert.notEqual(host.room.roomId, roomId);
  } finally {
    for (const page of pages) page.onUnload();
  }
}
const headsUp = scenario === "heads-up";
Promise.all(Array.from({ length: headsUp ? 1 : 10 }, (_, i) => play(i, headsUp ? 2 : 6)))
  .catch(error => { console.error(error); process.exitCode = 1; });
