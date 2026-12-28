const test = require("node:test");
const assert = require("node:assert/strict");
const { request } = require("../utils/request");
const { uploadMedia, downloadMedia } = require("../utils/friends");
const { downloadFeedbackImage } = require("../utils/feedback-api");
const { openRealtimeSocket } = require("../utils/score-realtime");
const { Room } = require("../packages/zombie/room");

const header = "X-Mini-Env-Version";

function setup(t) {
  const calls = [];
  function send(o) {
    calls.push(o);
    o.success({ statusCode: 200, data: {}, tempFilePath: "temp" });
  }
  global.wx = {
    getStorageSync: key => key === "accessToken" ? "user" : "",
    request: send,
    uploadFile: send,
    downloadFile: send,
    connectSocket(o) {
      calls.push(o);
      return { onError() {}, onClose() {}, onOpen() {}, onMessage() {}, close() {} };
    },
  };
  t.after(() => { delete global.wx; });
  return calls;
}

test("正式版、未知环境和无法读取版本时沿用正式配置", async t => {
  const calls = setup(t);
  const path = "/miniprogram/features";
  await request({ path });
  wx.getAccountInfoSync = () => { throw new Error("unavailable"); };
  await request({ path });
  for (const envVersion of ["release", "unknown", "TRIAL", "DEVELOP", "develop ", "", undefined]) {
    wx.getAccountInfoSync = () => ({ miniProgram: { envVersion } });
    await request({ path });
  }
  assert.ok(calls.every(o => !Object.hasOwn(o.header, header)));
});

for (const envVersion of ["trial", "develop"]) test(envVersion + " 普通请求、上传、鉴权下载和游戏连接携带同一版本，保留原有凭据与来源", async t => {
  const calls = setup(t);
  wx.getAccountInfoSync = () => ({ miniProgram: { envVersion } });
  await request({ path: "/miniprogram/features", auth: true, header: { "X-Test": "ok" } });
  await uploadMedia("temp", "image", {});
  await downloadMedia("image");
  await downloadFeedbackImage("id", "image");
  openRealtimeSocket("ticket");
  const room = new Room({});
  t.after(() => room.leave());
  assert.ok(room.open());
  assert.equal(calls.length, 6);
  for (const o of calls) {
    assert.equal(o.header[header], envVersion);
    assert.doesNotMatch(o.url, /envVersion|configVersion/);
    if (!o.url.includes("/realtime/ws")) assert.equal(o.header.Authorization, "Bearer user");
    if (o.url.startsWith("wss:")) assert.equal(o.header.Origin, "https://www.xwhub.cn");
  }
  assert.equal(calls[0].header["X-Test"], "ok");
});
