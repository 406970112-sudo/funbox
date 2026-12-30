// Run via go test -tags hotstreet_e2e ./internal/httpapi -run TestHotstreetPeers.
// Only platform APIs, media decoding and the display surface are simulated.
const { Worker, isMainThread, parentPort, workerData } = require("node:worker_threads");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const sleep = (n) => new Promise((resolve) => setTimeout(resolve, n));

if (isMainThread) {
  const peers = [];
  const start = (invite) => {
    const worker = new Worker(__filename, { workerData: { base: process.argv[2], invite } });
    peers.push(worker);
    worker.on("error", (error) => {
      console.error(error);
      process.exit(1);
    });
    worker.on("message", (m) => {
      if (m.invite) start(m.invite);
      if (m.records) {
        worker.records = m.records;
        if (peers.every((p) => p.records)) {
          assert.deepEqual(peers[0].records, peers[1].records);
          console.log("Matching settlement", JSON.stringify(m.records));
          for (const peer of peers) peer.postMessage("again");
        }
      }
      if (m.rematch) {
        worker.rematch = true;
        if (peers.every((p) => p.rematch)) peers[0].postMessage("leave");
      }
      if (m.closed) {
        console.log("Both clients reselected, then left.");
        for (const peer of peers) peer.terminate();
      }
    });
  };
  start("");
} else {
  play().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

async function play() {
  const { base, invite } = workerData;
  const side = invite ? 1 : 0;
  const root = "../../packages/hotstreet/";
  const { assetKey } = require(root + "core/media");
  const sizes = require(root + "core/cost");
  const { assetUrl } = require("../../utils/online-assets");
  const seed = require("../../config/asset-seed");
  const keys = new Map(Object.keys(sizes).map((k) => [assetUrl(assetKey(k)), k]));
  let page,
    socket,
    interrupted = false,
    ending = false;
  const ctx = new Proxy(
    {
      globalAlpha: 1,
      measureText: () => ({ width: 40 }),
      createLinearGradient: () => ctx,
      createRadialGradient: () => ctx,
      drawImage(img) {
        assert.ok(img.width);
      },
    },
    { get: (o, k) => o[k] ?? (() => {}) },
  );
  const canvas = {
    requestAnimationFrame(cb) {
      return setTimeout(() => cb(Date.now()), side ? 19 : 15);
    },
    cancelAnimationFrame: clearTimeout,
    getContext: () => ctx,
    createImage: () => ({
      set src(path) {
        const id = keys.get(path);
        assert.ok(id);
        this.width = 1024;
        this.height = sizes[id] / 4096;
        queueMicrotask(() => this.onload());
      },
    }),
  };
  global.wx = {
    env: { USER_DATA_PATH: "/mock" },
    getStorageSync() {},
    setStorageSync() {},
    showToast({ title }) {
      if (ending && side === 1 && title.includes("退出房间")) return parentPort.postMessage({ closed: true });
      console.log(side, title);
    },
    getWindowInfo: () => ({ windowWidth: 1280, windowHeight: 600, pixelRatio: 1 }),
    getMenuButtonBoundingClientRect: () => ({ top: 4 }),
    request({ url, success, fail }) {
      assert.match(url, /\/miniprogram\/(features|page-entry\/game.hotstreet)/);
      fetch(base + new URL(url).pathname + new URL(url).search)
        .then(async (r) => success({ statusCode: r.status, data: await r.json() }))
        .catch(fail);
    },
    connectSocket({ url, header }) {
      const route = new URL(url);
      assert.equal(route.pathname, "/api/v1/miniprogram/hotstreet/ws");
      assert.equal(route.search, "?from=discover");
      const ws = (socket = new WebSocket(base.replace("http", "ws") + route.pathname + route.search, {
        headers: { ...header, Origin: base },
      }));
      return {
        onOpen: (cb) => ws.on("open", cb),
        onClose: (cb) => ws.on("close", cb),
        onError: (cb) => ws.on("error", cb),
        onMessage: (cb) => ws.on("message", (data) => cb({ data: String(data) })),
        send({ data, complete, fail }) {
          ws.send(data, (err) => {
            if (err) fail?.(err);
            complete?.();
          });
        },
        close: () => ws.close(),
      };
    },
    downloadFile({ url, success }) {
      success({ statusCode: 200, tempFilePath: url });
    },
    getFileSystemManager: () => ({
      getFileInfo({ filePath, success }) {
        success({ digest: seed[assetKey(keys.get(filePath))] });
      },
      copyFileSync() {
        throw Error("no cache");
      },
    }),
  };
  global.Page = (def) => {
    page = { ...def, data: structuredClone(def.data) };
  };
  global.getCurrentPages = () => [page];
  require(root + "index");
  const rect = { width: 1280, height: 600, top: 0, left: 0 };
  page.setData = (v, cb) => {
    Object.assign(page.data, v);
    cb?.();
  };
  page.createSelectorQuery = () => ({
    select() {
      return this;
    },
    fields() {
      return this;
    },
    boundingClientRect(cb) {
      cb(rect);
      return this;
    },
    exec(cb) {
      cb?.([{ ...rect, node: canvas }]);
    },
  });
  page.onLoad({ from: "discover", duel: invite });
  await page.onShow();
  assert.ok(page.data.tplReady, page.data.tplMessage);
  const wait = async (test, ms = 6000) => {
    const start = Date.now();
    while (!test()) {
      if (Date.now() - start > ms)
        throw Error(
          JSON.stringify({
            side,
            phase: page.data.phase,
            net: page.data.net,
            wait: page.data.netWait,
            failure: page.data.failure,
            frame: page.duel?.frame,
          }),
        );
      await sleep(20);
    }
  };
  if (!invite) {
    page.createFriend();
    await wait(() => page.data.net?.phase === "pick");
    const share = new URL(page.onShareAppMessage().path, "https://example.invalid");
    assert.equal(share.searchParams.get("from"), "discover");
    assert.equal(share.searchParams.get("duel"), page.room.invite);
    assert.ok(!share.href.includes(page.room.token));
    page.onHide();
    parentPort.postMessage({ invite: share.searchParams.get("duel") });
    await sleep(550);
    await page.onShow();
    assert.ok(page.room, "host should still be in the room after sharing");
  }
  await wait(() => page.data.paired);
  const tap = (dataset) => ({ currentTarget: { dataset } });
  page.pick(tap({ i: side ? 4 : 12 }));
  if (!side) page.stage(tap({ step: 1 }));
  await wait(() => page.data.net?.players.join() === "12,4" && page.data.sky === 0);
  assert.equal(page.data.side, side);
  page.friendReady();
  await wait(() => page.data.phase === "play");
  console.log("Player", side + 1, "started", page.data.net.players);
  let round = 0,
    direction = 0,
    lastMove = -100,
    lastLog = -1,
    hidden = false;
  const pad = require(root + "ui/pad").layout(0);
  const touch = (type, id, pt) =>
    page.pad({ type: "touch" + type, changedTouches: [{ identifier: id, x: pt.x, y: pt.y }] });
  const began = Date.now();
  while (page.data.sheet !== "end") {
    await sleep(25);
    assert.ok(page.room && page.duel && Date.now() - began < 175000, "unexpected room exit or timeout");
    if (!page.data.paired) {
      direction = 0;
      lastMove = -100;
      continue;
    }
    const net = page.duel;
    if (!net.available()) continue;
    if (round !== net.serial) {
      round = net.serial;
      direction = 0;
      lastMove = -100;
      console.log("Round", round, side);
    }
    if (!side && round === 2 && !hidden && net.frame >= 48) {
      hidden = true;
      page.onHide();
      direction = 0;
      lastMove = -100;
      await sleep(320);
      await page.onShow();
      await wait(() => page.data.paired);
      assert.equal(page.duel, net);
      console.log("Foreground restored", page.duel.frame);
      continue;
    }
    if (side && !interrupted && net.frame > 33) {
      interrupted = true;
      socket.terminate();
      direction = 0;
      lastMove = -100;
      await wait(() => !!page.data.netWait);
      await wait(() => page.data.paired);
      console.log("Resumed", page.duel.frame);
    }
    const fighters = net.confirmed.fighters;
    const me = fighters[side],
      opp = fighters[1 - side],
      gap = Math.abs(me.x - opp.x);
    if (!side && lastLog !== Math.floor(net.frame / 300)) {
      lastLog = Math.floor(net.frame / 300);
      console.log("Tick", net.frame, me.hp, opp.hp);
    }
    const dir = gap > 150 && (!side || net.frame < 22) ? Math.sign(opp.x - me.x) : 0;
    if (direction !== dir) {
      const pos = { x: pad.stick.x + 70 * dir, y: pad.stick.y };
      touch(!dir ? "end" : direction ? "move" : "start", 1, pos);
      direction = dir;
    }
    if (net.frame - lastMove < 8 || me.state === "attack" || me.state === "hurt") continue;
    if (side && net.frame > 23) continue;
    if (!side && net.frame < 24) continue;
    if (gap < 210 || (net.frame - lastMove > 38 && gap < 370)) {
      lastMove = net.frame;
      const button = me.power >= 100 ? pad.super : pad.skill;
      touch("start", 3, button);
      touch("end", 3, button);
    }
  }
  assert.equal(page.data.net.phase, "end");
  assert.ok(side ? interrupted : hidden);
  assert.ok(page.data.history.length >= 2);
  assert.ok(page.data.net.records.some((r) => r.hits[0] > 0));
  assert.ok(page.data.net.records.some((r) => r.hits[1] > 0));
  ending = true;
  parentPort.on("message", async (command) => {
    if (command === "again") {
      page.friendReady();
      await wait(() => page.data.net?.phase === "pick");
      assert.equal(page.data.hotstreetActive, false);
      parentPort.postMessage({ rematch: true });
    } else page.exitFriend();
  });
  parentPort.postMessage({ records: page.data.net.records });
}
