// Run against the local Go test fixture only. WeChat UI, push and the
// microphone are replaced here. All game transitions go through the API.
const assert = require("node:assert/strict");
require("../miniprogram/tests/helpers/native-controller.cjs");
const [server] = process.argv.slice(2);
assert.match(server, /^http:\/\/(127\.0\.0\.1|\[::1\]):\d+$/);
const endpoint = server + "/api/v1/miniprogram/sichuan";
const event = (dataset) => ({ currentTarget: { dataset } });
const storage = new Map();
global.wx = {
  getStorageSync: (key) => storage.get(key) || "",
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: (key) => storage.delete(key),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 760 }),
  reLaunch: () => {},
  showToast: ({ title }) => console.log(title),
};

async function post(data, key, voice = false) {
  const response = await fetch(endpoint + (voice ? "/voice" : "?placement=home"), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Battle-Key": key },
    body: JSON.stringify(data),
  });
  const body = await response.json();
  if (response.status !== 200) {
    if (data.action !== "sync" || !data.invite) console.error(data.action, body);
    throw Object.assign(new Error(data.action), { code: body.error, statusCode: response.status });
  }
  return body;
}

async function client(name) {
  const { key } = await post({ action: "guest" }, "");
  let page;
  global.Page = (controller) => {
    page = controller;
  };
  const file = require.resolve("../miniprogram/packages/three-card/sichuan/index");
  delete require.cache[file];
  require(file);
  Object.assign(page, {
    active: true,
    _tplRuntime: { live: () => true },
    _tplPlacement: "home",
    api: {
      username: "",
      storage: name,
      current: () => true,
      send: (cmd) => post(cmd, key),
    },
    subscribe() {},
    loadInviteCode() {},
    setData(patch, done) {
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split("."),
          last = keys.pop();
        keys.reduce((p, k) => p[k], this.data)[last] = value;
      }
      done?.();
    },
  });
  page.onLoad({});
  page.setCreateField("name", name);
  return page;
}

const voice = (data) => post(data, "", true);
const sync = (pages) => Promise.all(pages.map((p) => p.sync(true)));
async function communicate(pages, table) {
  const text = "第 " + table + " 桌";
  await Promise.all(
    pages.map(async (p) => {
      p.setData({ chatOpen: true });
      await p.sendTableMessage(p === pages[0] ? { phraseId: 201 } : { text });
      p.dismissTableChat();
      assert.equal(p.data.chatReady, true);
      const { code, voiceEpoch } = p.room;
      const { ticket } = await p.api.send({ action: "voice", code, voiceEpoch });
      const { session } = await voice({ action: "open", ticket });
      p.channel = session;
      await voice({ action: "send", session, mic: true });
    }),
  );
  await sync(pages);
  for (const p of pages) {
    assert.equal(p.data.chatRows.length, pages.length);
    assert.equal(p.data.chatRows.filter((m) => m.text === text).length, 3);
    assert.ok(p.data.chatRows.some((m) => m.text === "巴适得板！"));
  }
}

async function exchangeFrames(pages, table) {
  await Promise.all(
    pages.map(({ channel: session, room }) =>
      voice({ action: "send", session, frames: [Buffer.from([table, room.me]).toString("base64")] }),
    ),
  );
  const replies = await Promise.all(pages.map((p) => voice({ action: "poll", session: p.channel })));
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

async function play() {
  const pages = [];
  const must = async (p, action) => assert.equal(await action, true, p.data.error || p.data.head);
  try {
    for (const name of ["小林", "小满", "知秋", "花花"]) pages.push(await client(name));
    const [host, b, c, d] = pages;
    await must(host, host.create());
    const qr = await host.api.send({ action: "qr", code: host.room.code });
    assert.equal(qr.inviteScene, "sc_h_" + host.room.invite);
    for (const p of [b, c, d]) {
      p.link = { invite: host.room.invite, from: "home" };
      await p.beginInvite();
      assert.equal(p.data.inviteStep, "name");
      p.editInviteName({ detail: { value: p.data.draft.name } });
      await must(p, p.joinInvite());
      await must(p, p.action(event({ action: "ready" })));
    }
    await host.sync();
    assert.ok(host.data.canStart);
    host.openConfigEntry();
    host.rule(event({ key: "base", value: 2 }));
    await must(host, host.saveRules());
    assert.equal(host.data.canStart, false);
    await sync(pages);
    for (const p of [b, c, d]) {
      assert.equal(p.data.rules.base, 2);
      await must(p, p.action(event({ action: "ready" })));
    }
    await host.sync();
    await must(host, host.startRoom());
    await sync(pages);
    assert.ok(pages.every((p) => p.data.mode === "table" && p.data.offer));
    const guest = b.room;
    b.resuming = true;
    await b.sync();
    assert.equal(guest.me, b.room.me);
    assert.deepEqual(guest.table.hand, b.room.table.hand);
    await communicate(pages, 1);
    assert.ok((await exchangeFrames(pages, 1)) > 0);
    for (const p of pages) await voice({ action: "close", session: p.channel });
    for (let step = 0; step < 200 && !host.room.table.done; step++) {
      const actors = pages.filter((p) => p.room.table.actions.length);
      assert.ok(actors.length, "no one can play");
      await Promise.all(
        actors.map(async (p) => {
          const t = p.room.table;
          assert.ok(t.players.every((seat) => !seat.hand));
          const op = ["exchange", "lack", "win", "dark", "add", "kong", "pung", "discard", "pass"].find((a) =>
            t.actions.includes(a),
          );
          if (op === "exchange" || op === "discard") p.suggest();
          const n = op === "lack" ? t.suggest[0] : t.kongs?.find((k) => k.kind === op)?.n;
          await must(p, p.operate(event({ op, step: t.actionId, n })));
        }),
      );
      await sync(pages);
    }
    for (const p of pages) {
      assert.equal(p.data.summary, "scores");
      assert.equal(p.data.mode, "table");
      assert.equal(
        p.data.seats.reduce((sum, s) => sum + s.net, 0),
        0,
      );
      assert.equal(p.data.rounds.length, 1);
    }
    await must(host, host.action(event({ action: "rematch" })));
    await sync(pages);
    for (const p of [b, c]) {
      await must(p, p.action(event({ action: "respond", poll: p.data.vote.id })));
      await sync(pages);
      assert.equal(p.data.vote.ask, false);
      assert.equal(p.data.summary, "vote");
    }
    assert.equal(b.data.vote.count, 3);
    await must(d, d.action(event({ action: "exit", poll: d.data.vote.id })));
    assert.equal(d.data.mode, "entry");
    await host.sync();
    assert.equal(host.data.mode, "lobby");
    assert.equal(host.data.count, 3);
    await must(host, host.action(event({ action: "settle" })));
    assert.equal(host.data.mode, "final");
    assert.equal(host.data.final.rows.length, 4);
    assert.ok(host.data.final.statement.includes("雀神"));
  } finally {
    pages.forEach((p) => p.onUnload());
  }
}
play()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
