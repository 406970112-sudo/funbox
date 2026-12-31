// Accounts, expiry, prices and grants are always resolved by the service.
const { getAccessToken } = require("./auth");
const { request } = require("./request");
const { requestId } = require("./battle-api");
const messages = {
  points_insufficient: "可用积分不足", atelier_invalid: "请重新选择权益和有效期",
  atelier_price_changed: "价格已更新，请重新确认", atelier_forbidden: "当前无法使用这项权益",
  atelier_owned: "已经拥有这项权益", atelier_expired: "兑换时间已结束",
  atelier_request_reused: "本次提交已有变化，请刷新后再试", mini_feature_restricted: "该入口暂未开放",
  mini_feature_maintenance: "功能正在维护", rate_limited: "操作频繁，请稍后再试",
  unauthorized: "请重新登录",
};
async function call(action, options = {}, post = false) {
  const token = getAccessToken();
  if (!token) throw new Error(messages.unauthorized);
  const path = action === "stats" ? "/mini-admin/atelier/stats" : "/miniprogram/atelier/" + action;
  const data = {};
  for (const [k,v] of Object.entries(options)) if (v != null && v !== "") data[k] = v;
  try {
    const result = await request({ path, bearerToken: token, method: post ? "POST" : "GET", data });
    if (getAccessToken() !== token) throw new Error(messages.unauthorized);
    return result;
  } catch (error) {
    if (Object.prototype.hasOwnProperty.call(messages, error.code)) error.message = messages[error.code];
    throw error;
  }
}
module.exports = {
  requestId,
  state: options => call("state", options),
  buy: options => call("buy", options, true),
  equip: options => call("equip", options, true),
  favorite: options => call("favorite", options, true),
  room: options => call("room", options),
  looks: options => call("looks", options),
  year: options => call("year", options),
  friends: options => call("friends", options),
  stats: options => call("stats", options),
};
