const { getAccessToken, getStoredUser } = require("../../../utils/auth");
const { request } = require("../../../utils/request");
const { connectScoreRealtime } = require("../../../utils/score-realtime");
const messages = {
  score_not_found: "房间不存在或邀请已过期",
  score_room_full: "房间已满",
  score_room_password_invalid: "房间密码不正确",
  score_action_forbidden: "你已不在这个房间",
  score_invalid_input: "请检查填写的内容和分数",
  score_invalid_state: "当前牌局不支持此操作",
  score_nickname_conflict: "这个昵称已经有人用了",
  score_not_your_turn: "还没轮到你",
  score_version_conflict: "房间状态有变化，已重新同步",
  mini_feature_restricted: "当前入口已关闭",
  mini_feature_maintenance: "好友对战正在维护",
  unauthorized: "登录已过期，请重新进入",
  rate_limited: "操作频繁，请稍后重试",
};
const errorText = (e) => messages[e.code] || "网络异常，请稍后重试";
const guestKey = "funbox.three-card.guest.v1";
const requestId = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
let pendingKey;
function codeEnvironment() {
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion;
    if (["trial", "develop", "release"].includes(env)) return "&envVersion=" + env;
  } catch {
    // Older runtimes use the server's configured environment.
  }
  return "";
}
function session(placement) {
  const token = getAccessToken();
  const user = token && getStoredUser();
  const storage = "funbox.three-card.last." + (user ? user.id : "guest");
  const path = "/miniprogram/three-card?placement=" + placement;
  async function send(data) {
    const header = {};
    if (!token) {
      let key = wx.getStorageSync(guestKey);
      if (!key) {
        if (!pendingKey)
          pendingKey = request({ path, method: "POST", data: { action: "guest" } })
            .then((res) => {
              wx.setStorageSync(guestKey, res.key);
              return res.key;
            })
            .finally(() => {
              pendingKey = null;
            });
        key = await pendingKey;
      }
      header["X-Battle-Key"] = key;
    }
    if (token !== getAccessToken()) throw Error("session changed");
    return request({ path: data.action === "qr" ? path + codeEnvironment() : path, method: "POST", bearerToken: token, header, data });
  }
  function watch(code, onInvalidate, onStatus) {
    return connectScoreRealtime({
      roomId: code,
      eventType: "battle.updated",
      onStatus,
      onInvalidate,
      issueTicket: async () => (await send({ action: "ticket", code })).ticket,
    });
  }
  return { token, storage, send, watch, username: ((user && user.displayName) || "").trim() };
}
module.exports = { session, errorText, requestId };
