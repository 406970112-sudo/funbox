require("./helpers/native-controller.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { imageSize } = require("image-size");
const miniAssetSource = require("../../frontend/scripts/mini-asset-source.cjs");
const { assetUrl } = require("../utils/online-assets");

const { extractInviteScene, extractInviteToken } = require("../utils/invite");

test("invite parsing keeps JWT paths and recognizes mini program scenes", () => {
  assert.equal(extractInviteToken("/pages/score/room/index?invite=a.b.c"), "a.b.c");
  assert.equal(extractInviteToken("/pages/score/room/index?scene=scene-1"), "");
  assert.equal(extractInviteScene("/pages/score/room/index?scene=scene-1"), "scene-1");
  assert.equal(extractInviteScene("/pages/score/room/index?from=share&scene=scene-3"), "scene-3");
  assert.equal(extractInviteScene("scene=scene%2D2&from=scan"), "scene-2");
  assert.equal(extractInviteScene("/pages/score/room/index?invite=a.b.c"), "");
});

const previewCalls = [];
const joinCalls = [];
const createCalls = [];
const passwordSaves = [];
const scoreSessionSaves = [];
let scoreSessionClears = 0;
const navigateCalls = [];
const imageWriteCalls = [];
const qrDrawCalls = [];
const defaultInviteCode = async () => ({ imageBase64: "jpeg", mediaType: "image/jpeg", width: 430 });
let issueInviteCode = defaultInviteCode;
let accessToken = "";

const scoreAPI = require.resolve("../utils/score-api");
require.cache[scoreAPI] = {
  id: scoreAPI,
  filename: scoreAPI,
  loaded: true,
  exports: {
    createScoreRoom: async (token, input) => {
      createCalls.push({ token, input });
      return {
        room: { id: "room-1" },
        actor: { participantId: "participant-host" },
        ...(!token ? { guestToken: "host-guest-token" } : {}),
      };
    },
    getScoreErrorMessage: (error) => error.message,
    getScoreRoom: async () => ({ room: {} }),
    issueScoreInviteCode: (...args) => issueInviteCode(...args),
    issueScoreInviteToken: async () => "token",
    joinScoreRoom: async (input) => {
      joinCalls.push(input);
      return {
        room: {
          id: "room-1", version: 2, status: "waiting", maxPlayers: 4,
          selfParticipantId: "participant-1",
          participants: [{ id: "participant-1", role: "guest", status: "active", displayName: input.displayName, totalPoints: 0 }],
        },
        guestToken: "guest-token",
        actor: { participantId: "participant-1" },
      };
    },
    previewScoreInvite: async (inviteToken) => {
      previewCalls.push({ inviteToken });
      return { room: { id: "room-1", name: "牌局", code: "123456", centsPerPoint: 100, capPoints: 10, maxPlayers: 4 } };
    },
    previewScoreInviteScene: async (inviteScene) => {
      previewCalls.push({ inviteScene });
      return { room: { id: "room-1", name: "牌局", code: "123456", centsPerPoint: 100, capPoints: 10, maxPlayers: 4 } };
    },
    settleScoreRoom: async () => ({}),
    startScoreRoom: async () => ({}),
    submitScoreGifts: async () => ({}),
  },
};

const auth = require.resolve("../utils/auth");
require.cache[auth] = {
  id: auth,
  filename: auth,
  loaded: true,
  exports: {
    getAccessToken: () => accessToken,
    getStoredUser: () => ({ displayName: "牌友" }),
  },
};
const session = require.resolve("../utils/score-session");
require.cache[session] = {
  id: session,
  filename: session,
  loaded: true,
  exports: {
    clearHostRoomPassword: () => undefined,
    clearScoreSession: () => { scoreSessionClears += 1; },
    credentialForRoom: () => null,
    getHostRoomPassword: () => "",
    getScoreSession: () => null,
    saveHostRoomPassword: (roomId, password) => passwordSaves.push({ roomId, password }),
    saveScoreSession: (value) => scoreSessionSaves.push(value),
    saveRecentScoreRoom: () => {},
  },
};
const realtime = require.resolve("../utils/score-realtime");
require.cache[realtime] = {
  id: realtime,
  filename: realtime,
  loaded: true,
  exports: { connectScoreRealtime: () => () => undefined },
};
const pageDefinitions = [];
global.Page = (definition) => pageDefinitions.push(definition);
global.wx = {
  createCanvasContext: (canvasId) => ({
    setFillStyle() {},
    fillRect() {},
    draw() { qrDrawCalls.push(canvasId); },
  }),
  env: { USER_DATA_PATH: "/tmp" },
  getFileSystemManager: () => ({
    writeFile: (options) => {
      imageWriteCalls.push(options);
      options.success();
    },
    unlink: () => undefined,
  }),
  getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667 }),
  navigateTo: ({ url }) => navigateCalls.push(url),
  scanCode: () => undefined,
  setClipboardData: () => undefined,
  getStorageSync: () => "",
};

require("../pages/score/room/index");
const roomPage = pageDefinitions[0];
require("../pages/score/mahjong/index");
const mahjongPage = pageDefinitions[1];
require("../pages/score/poker-room/index");
const pokerPage = pageDefinitions[2];

function createPage(definition, data) {
  return {
    ...definition,
    data: { ...definition.data, ...data },
    setData(patch, callback) {
      this.data = { ...this.data, ...patch };
      if (callback) callback();
    },
  };
}

test("三种记分邀请首次分享时使用对应的线上封面，标题包含小程序名、记分类型和房间名", () => {
  assert.ok(!fs.existsSync(path.join(__dirname, "../assets/score-invites")));
  const covers = new Set();
  for (const [definition, gameType, label, file] of [
    [roomPage, "mahjong", "麻将记分", "mahjong"],
    [roomPage, "generic", "通用记分", "general"],
    [pokerPage, "zhajinhua", "炸金花记分", "poker"],
  ]) {
    const page = createPage(definition, {
      room: { gameType, name: "老友局", status: "waiting" },
      inviteToken: "invite+token",
    });
    const share = page.onShareAppMessage();
    const image = fs.readFileSync(miniAssetSource(`score-invites/${file}.jpg`));
    const digest = createHash("sha1").update(image).digest("hex");
    assert.deepEqual(share, {
      title: `【你的功能盒】${label}\n邀请你加入「老友局」`,
      path: "/pages/score/room/index?invite=invite%2Btoken",
      imageUrl: `https://xwhub.cn/miniprogram/score-invites/${file}.${digest}.jpg`,
    });
    const { type, width, height } = imageSize(image);
    assert.equal(type, "jpg");
    assert.equal(image.readUInt16BE(image.length - 2), 0xffd9);
    assert.equal(width * 4, height * 5);
    assert.ok(width >= 500);
    covers.add(digest);

    page.data.inviteToken = "";
    assert.deepEqual(page.onShareAppMessage(), {
      title: `【你的功能盒】${label}`,
      path: gameType === "zhajinhua" ? "/pages/score/poker/index" : "/pages/index/index",
      imageUrl: share.imageUrl,
    });
  }
  assert.equal(covers.size, 3);
});

test("进房只预热当前类型的邀请封面，下载期间能分享，校验完成后优先使用缓存", async t => {
  const original = global.wx;
  t.after(() => { global.wx = original; });
  const downloads = [];
  let saved;
  global.wx = {
    ...original,
    downloadFile(options) { downloads.push(options); },
    setStorageSync() {},
    getFileSystemManager: () => ({
      getFileInfo({ success }) { success({ digest: downloads[0].url.split(".").at(-2) }); },
      copyFileSync(_, dest) { saved = dest; },
      accessSync(file) { assert.equal(file, saved); },
    }),
  };
  const page = createPage(roomPage, { inviteToken: "token" });
  page.startPolling = page.startRealtime = () => {};
  await page.applyRoom({
    id: "room-1", gameType: "generic", status: "waiting", participants: [
      { id: "p1", role: "guest", status: "active", displayName: "访客", totalPoints: 0 },
    ],
  });
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].url, assetUrl("score-invites/general.jpg"));
  assert.equal(page.onShareAppMessage().imageUrl, downloads[0].url);
  downloads[0].success({ statusCode: 200, tempFilePath: "/tmp/download.jpg" });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(saved);
  assert.equal(page.onShareAppMessage().imageUrl, saved);
});

test("麻将接手邀请保留风位和专用链接，过期后不转发接手凭证", () => {
  const handoverCodePath = "/pages/score/room/index?scene=h_abcdefghijklmnopqrstuv";
  const page = createPage(roomPage, {
    room: { gameType: "mahjong", name: "周五牌局", status: "active" },
    inviteToken: "old-token",
    handoverPending: { status: "open", wind: "西", expired: false },
    handoverCodePath,
  });
  const event = { target: { dataset: { handoverShare: true } } };
  assert.deepEqual(page.onShareAppMessage(event), {
    title: "【你的功能盒】麻将记分\n邀请你接手「周五牌局」的西位",
    path: handoverCodePath,
    imageUrl: assetUrl("score-invites/mahjong.jpg"),
  });
  page.data.handoverPending.expired = true;
  assert.equal(page.onShareAppMessage(event).path, "/pages/index/index");
});

test("room creation omits settlement pricing and saves the host password locally", async () => {
  accessToken = "host-token";
  createCalls.length = 0;
  passwordSaves.length = 0;
  scoreSessionClears = 0;
  const page = createPage(mahjongPage, {
    isLoggedIn: true,
    creating: false,
    roomName: "周五牌局",
    hostNickname: "本局房主",
    roomPassword: "2468",
    errorMessage: "",
  });

  await page.createRoom();

  assert.deepEqual(createCalls, [{
    token: "host-token",
    input: {
      name: "周五牌局",
      maxPlayers: 4,
      password: "2468",
      scene: "generic",
      gameType: "mahjong",
      displayName: "本局房主",
    },
  }]);
  assert.deepEqual(passwordSaves, [{ roomId: "room-1", password: "2468" }]);
  assert.equal(scoreSessionClears, 1);
  accessToken = "";
});

test("anonymous room creation submits the guest host nickname and stores the participant session", async () => {
  accessToken = "";
  createCalls.length = 0;
  passwordSaves.length = 0;
  scoreSessionSaves.length = 0;
  scoreSessionClears = 0;
  navigateCalls.length = 0;
  const page = createPage(mahjongPage, {
    isLoggedIn: false,
    creating: false,
    roomName: "游客牌局",
    hostNickname: "游客房主",
    roomPassword: "2468",
    errorMessage: "",
  });

  await page.createRoom();

  assert.deepEqual(createCalls, [{
    token: "",
    input: {
      name: "游客牌局",
      maxPlayers: 4,
      password: "2468",
      scene: "generic",
      gameType: "mahjong",
      displayName: "游客房主",
    },
  }]);
  assert.deepEqual(scoreSessionSaves, [{
    roomId: "room-1",
    guestToken: "host-guest-token",
    participantId: "participant-host",
  }]);
  assert.equal(scoreSessionClears, 0);
  assert.deepEqual(navigateCalls, ["/pages/score/room/index?roomId=room-1&created=1"]);
});

test("logged-in host nickname prefills the account name while preserving manual edits", () => {
  accessToken = "host-token";
  const page = createPage(mahjongPage, {
    isLoggedIn: false,
    hostNickname: "",
    authNickname: "",
  });

  page.syncAuth();
  assert.equal(page.data.isLoggedIn, true);
  assert.equal(page.data.hostNickname, "牌友");

  page.data.hostNickname = "本局房主";
  page.syncAuth();
  assert.equal(page.data.hostNickname, "本局房主");
  accessToken = "";
});

test("anonymous host nickname remains an editable empty input", () => {
  accessToken = "";
  const page = createPage(mahjongPage, {
    isLoggedIn: false,
    hostNickname: "",
    authNickname: "",
  });

  page.syncAuth();
  assert.equal(page.data.isLoggedIn, false);
  assert.equal(page.data.hostNickname, "");
});

test("external scene preview and join use inviteScene", async () => {
  previewCalls.length = 0;
  joinCalls.length = 0;
  const page = createPage(roomPage, { loading: true });
  page.credential = null;
  page.startRealtime = () => undefined;
  page.startPolling = () => undefined;

  await page.prepareInviteScene("scene-1");
  assert.deepEqual(previewCalls, [{ inviteScene: "scene-1" }]);
  assert.equal(page.data.inviteScene, "scene-1");
  assert.equal(page.data.joinNeeded, true);

  page.data.joinNickname = "受邀牌友";
  await page.joinFromInvite();
  assert.deepEqual(joinCalls, [{ inviteScene: "scene-1", displayName: "受邀牌友" }]);
  assert.equal(page.data.room.id, "room-1");
  assert.equal(page.data.errorMessage, "");
});

test("QR image toggles between compact and expanded states", () => {
  const page = createPage(roomPage, { inviteToken: "token", qrImageSrc: "/tmp/qr.png", qrExpanded: false });
  page.toggleQrExpanded();
  assert.equal(page.data.qrExpanded, true);
  assert.ok(page.data.qrLargeSize > page.data.qrSize);
  page.toggleQrExpanded();
  assert.equal(page.data.qrExpanded, false);
});

test("WeChat invite image is stored with its JPEG media extension", async () => {
  imageWriteCalls.length = 0;
  const page = createPage(roomPage, {
    inviteToken: "token",
    isHost: true,
    room: { id: "room-1", status: "waiting" },
  });
  page.credential = { token: "host-token" };
  await page.ensureInviteCode();
  assert.equal(page.data.qrCodeLoading, false);
  assert.match(page.data.qrImageSrc, /\.jpg$/);
  assert.equal(imageWriteCalls[0].encoding, "base64");
});

test("pending WeChat invite code never draws a square QR, including expanded preview", async (t) => {
  qrDrawCalls.length = 0;
  let resolveCode;
  issueInviteCode = () => new Promise((resolve) => { resolveCode = resolve; });
  t.after(() => { issueInviteCode = defaultInviteCode; });
  const page = createPage(roomPage, {
    isHost: true,
    room: { id: "room-1", status: "waiting" },
  });
  page.credential = { token: "host-token" };
  t.after(() => clearTimeout(page.qrRenderTimer));

  await page.ensureInviteToken();
  const request = page.ensureInviteCode();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(page.data.qrCodeLoading, true);
  assert.deepEqual(qrDrawCalls, []);
  page.toggleQrExpanded();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(qrDrawCalls, []);

  resolveCode(await defaultInviteCode());
  await request;
  assert.equal(page.data.qrCodeLoading, false);
  assert.ok(page.data.qrImageSrc);
  assert.deepEqual(qrDrawCalls, []);
});

test("failed WeChat invite code draws fallback QR and suppresses it during retry", async (t) => {
  qrDrawCalls.length = 0;
  issueInviteCode = async () => { throw new Error("邀请码获取失败"); };
  t.after(() => { issueInviteCode = defaultInviteCode; });
  const page = createPage(roomPage, {
    inviteToken: "token",
    isHost: true,
    room: { id: "room-1", status: "waiting" },
  });
  page.credential = { token: "host-token" };
  t.after(() => clearTimeout(page.qrRenderTimer));
  await page.ensureInviteCode();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(page.data.qrCodeFailed, true);
  assert.deepEqual(qrDrawCalls, ["roomQr"]);
  page.toggleQrExpanded();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(qrDrawCalls, ["roomQr", "roomQrLarge"]);

  let resolveCode;
  issueInviteCode = () => new Promise((resolve) => { resolveCode = resolve; });
  const request = page.ensureInviteCode();
  assert.equal(page.data.qrCodeFailed, false);
  page.closeQrExpanded();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(qrDrawCalls, ["roomQr", "roomQrLarge"]);
  resolveCode(await defaultInviteCode());
  await request;
  assert.ok(page.data.qrImageSrc);
});

test("internal scanner routes mini program code paths by scene", () => {
  navigateCalls.length = 0;
  const page = createPage(mahjongPage, { roomJoinEntry: "visible" });
  let scanOptions;
  global.wx.scanCode = (options) => {
    scanOptions = options;
    options.success({ scanType: "WX_CODE", path: "pages/score/room/index?scene=scene-2" });
  };
  page.scanToJoin();
  assert.deepEqual(scanOptions.scanType, ["qrCode", "wxCode"]);
  assert.deepEqual(navigateCalls, ["/pages/score/room/index?scene=scene-2"]);
});
