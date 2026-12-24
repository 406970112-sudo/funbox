const { getAccessToken, getStoredUser } = require("./auth");
const { request } = require("./request");
const messages = {
  match_low: "至少需要 10 积分才能入场",
  match_busy: "积分已锁定，请先完成当前积分赛",
  match_started: "积分赛已开赛，不能再入场",
  score_not_found: "房间不存在或邀请已过期",
  score_room_full: "房间已满",
  score_rejoin_approval: "请先联系房主，在「成员管理」中允许你回房",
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
const endpoint = game => ["gomoku", "xiangqi", "holdem"].includes(game) ? game : "three-card";
const battleStorage = (userId, game) => "funbox." + endpoint(game) + ".last." + (userId || "guest");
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
function session(placement, game) {
  const token = getAccessToken();
  const user = token && getStoredUser();
  const storage = battleStorage(user?.id, game);
  let guest = token ? "" : wx.getStorageSync(guestKey);
  let wallet = "";
  // A mid-game login pays for props only. Voice, gameplay and room history
  // continue using the same bearer or guest key that originally took the seat.
  function pinWallet() { if (!token && guest) wallet = getAccessToken(); }
  function current() {
    return (token || wallet) === getAccessToken() && (token ? user?.id === getStoredUser()?.id : guest === wx.getStorageSync(guestKey));
  }
  const path = "/miniprogram/" + endpoint(game) + "?placement=" + placement;
  async function send(data) {
    const header = {};
    if (!token) {
      if (!guest) {
        if (!pendingKey)
          pendingKey = request({ path, method: "POST", data: { action: "guest" } })
            .then((res) => {
              wx.setStorageSync(guestKey, res.key);
              return res.key;
            })
            .finally(() => {
              pendingKey = null;
            });
        guest = await pendingKey;
      }
      header["X-Battle-Key"] = guest;
    }
    if (!current()) throw Error("session changed");
    // Only clients with the spectator UI can display a room without a playing seat.
    if (data.action === "join") {
      if (endpoint(game) === "three-card") data = { ...data, waitlist: true, autoSeat: true };
      if (endpoint(game) === "holdem") data = { ...data, waitlist: true };
    }
    const paidGuest = data.action === "prop" && !token && wallet;
    if (paidGuest) header["X-Battle-Seat"] = "guest";
    return request({ path: data.action === "qr" ? path + codeEnvironment() : path, method: "POST", bearerToken: paidGuest || token, header, data });
  }
  return { pinWallet, walletPinned: () => !!wallet && current(), token, storage, userId: user?.id || "guest", send, current, username: ((user && user.displayName) || "").trim() };
}
module.exports = { session, errorText, requestId, guestKey, battleStorage };
