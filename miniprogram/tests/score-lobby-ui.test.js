require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("waiting lobby templates use boarding-pass ticket and sculpted two-tier fixed dock across all three games", () => {
  const dock = fs.readFileSync(path.join(root, "templates/lobby-host-actions.wxml"), "utf8");
  const roomWxml = fs.readFileSync(path.join(root, "pages/score/room/index.wxml"), "utf8")
    .replace(/<template is="lobby-host-actions"[^>]*\/>/, dock);
  const controls = require("../utils/template-defaults")["score.pokerRoom"].blocks.find(b => b.type === "controls");
  const pokerWxml = fs.readFileSync(path.join(root, "pages/score/poker-room/index.wxml"), "utf8")
    .replaceAll("{{region.share}}", controls.share).replaceAll("{{region.home}}", controls.home);
  const lobbyWxss = fs.readFileSync(path.join(root, "templates/room-lobby.wxss"), "utf8");
  const roomWxss = fs.readFileSync(path.join(root, "pages/score/room/index.wxss"), "utf8");

  assert.ok(roomWxss.includes('@import "../../../templates/room-lobby.wxss";'));

  for (const [label, markup] of [["room", roomWxml], ["poker-room", pokerWxml]]) {
    assert.match(markup, /class="lobby-header(?:{{region.skin}})?"/, `${label} missing lobby-header`);
    assert.match(markup, /class="lobby-ticket(?:{{region.skin}})?"/, `${label} missing lobby-ticket`);
    assert.match(markup, /class="lobby-pwd-bar"[\s\S]*?bindtap="copyRoomPassword"/, `${label} missing tappable single-line password bar`);
    assert.match(markup, /class="lobby-qr-stage"/, `${label} missing corner-bracket QR stage`);
    assert.match(markup, /class="lobby-dock(?:{{region.skin}})?"/, `${label} missing fixed lobby-dock`);
    assert.match(markup, /class="lobby-hero-row"[\s\S]*?open-type="share"[\s\S]*?分享邀请/, `${label} missing Tier-1 Share hero button`);
    assert.match(markup, /class="lobby-secondary-rail\b[\s\S]*?bindtap="goHome"[\s\S]*?返回首页[\s\S]*?bindtap="cancelRoom"[\s\S]*?取消房间/, `${label} missing Tier-2 Return Home + Cancel Room rail`);
  }

  // Mahjong & General share unified brand blue theme and start CTA
  assert.match(roomWxml, /lobby-theme-mahjong/);
  assert.match(roomWxml, /lobby-theme-general/);
  assert.doesNotMatch(roomWxml, /lobby-icon-(copy|expand|send)-jade/);
  assert.match(lobbyWxss, /\.room-waiting-page\.lobby-theme-mahjong,\s*\.room-waiting-page\.lobby-theme-general\s*\{[^}]*--lb-accent:\s*#2d5bff;/s);
  assert.match(roomWxml, /class="lobby-hero-btn[\s\S]*?bindtap="startRoom"/);

  // Poker rule strip and clean waiting vs between-hands separation
  assert.match(pokerWxml, /lobby-theme-poker/);
  assert.match(pokerWxml, /class="poker-rule-strip"/);
  assert.match(pokerWxml, /poker\.seats\.length >= 2[\s\S]*?开始第 1 场/);
  assert.match(pokerWxml, /room\.status === 'waiting' && canCancelRoom[\s\S]*?取消房间[\s\S]*?room\.status !== 'waiting'[\s\S]*?散场 · 整桌账本/);

  // Zero-wrap password bar & zero top-edge radial-gradient seam
  assert.match(lobbyWxss, /\.lobby-pwd-bar\s*\{[^}]*white-space:\s*nowrap;/s);
  assert.match(lobbyWxss, /\.lobby-pwd-label\s*\{[^}]*white-space:\s*nowrap;/s);
  assert.match(lobbyWxss, /\.lobby-dock\s*\{[^}]*position:\s*fixed;[^}]*env\(safe-area-inset-bottom\)/s);
  assert.doesNotMatch(lobbyWxss, /radial-gradient\([^)]*at\s+\d+%\s+[0-9]%/);
});

test("score-room-base formats 6-char room codes and supports password copying with feedback reset", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clipboard = [];
  const storage = {};
  global.wx = {
    getStorageSync: (k) => storage[k] || "",
    setStorageSync: (k, v) => { storage[k] = v; },
    removeStorageSync: (k) => { delete storage[k]; },
    setNavigationBarTitle: () => {},
    setClipboardData: (opts) => {
      clipboard.push(opts.data);
      if (opts.success) opts.success();
    },
  };

  let definition;
  global.Page = (def) => { definition = def; };
  delete require.cache[require.resolve("../pages/score/room/index")];
  delete require.cache[require.resolve("../utils/score-room-base")];
  require("../pages/score/room/index");

  const page = {
    ...definition,
    data: { ...structuredClone(definition.data) },
    setData(patch, cb) {
      Object.assign(this.data, patch);
      if (cb) cb();
    },
    startRealtime() {},
    startPolling() {},
    ensureInviteToken: async () => {},
    ensureInviteCode() {},
    maybeBindParticipantAccount() {},
  };

  await page.applyRoom({
    id: "room-lobby-1",
    code: "847291",
    name: "周五血战局",
    version: 1,
    gameType: "generic",
    maxPlayers: 0,
    centsPerPoint: 100,
    status: "waiting",
    selfParticipantId: "p1",
    participants: [{ id: "p1", displayName: "陈老板", role: "host", status: "active", totalPoints: 0, joinedAt: "2026-12-15T10:00:00Z" }],
    giftBatches: [],
  });

  assert.equal(page.data.formattedRoomCode, "847 291");
  assert.equal(page.data.qrSize, 78);

  page.copyRoomCode();
  assert.equal(clipboard[0], "847291");
  assert.equal(page.data.roomCodeCopied, true);

  page.data.hostRoomPassword = "6688";
  page.copyRoomPassword();
  assert.equal(clipboard[1], "6688");
  assert.equal(page.data.roomPasswordCopied, true);
  assert.equal(page.data.toastText, "房间密码已复制");

  t.mock.timers.tick(1300);
  assert.equal(page.data.roomCodeCopied, false);
  assert.equal(page.data.roomPasswordCopied, false);
});
