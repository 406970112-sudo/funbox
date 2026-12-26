const { navigateTo } = require("../../utils/page-entry");
const { API, ROOT, chinaTime } = require("../../utils/meetup-entry");
const { getAccessToken, clearSession } = require("../../utils/auth");
const { API_BASE_URL } = require("../../config/index");
const { request } = require("../../utils/request");
const { getInitialPageThemeData, bindPageTheme } = require("../../utils/theme");
const { recordRecentTool } = require("../../utils/discover-entries");

const kinds = [
  { key: "mahjong", title: "麻将", capacity: 4 },
  { key: "meal", title: "聚餐", capacity: 6 },
  { key: "sport", title: "运动", capacity: 4 },
  { key: "board", title: "桌游", capacity: 6 },
  { key: "other", title: "其他", capacity: 4 },
];
const origin = API_BASE_URL.replace(/\/api\/v1\/?$/, "");
const messages = {
  mini_feature_restricted: "当前账号暂无使用权限",
  mini_feature_maintenance: "该功能正在维护，请稍后再试",
  meetup_not_found: "邀请链接无效，请联系发起人",
  score_action_forbidden: "只有发起人可操作",
  score_invalid_input: "请核对时间、人数和填写内容",
  score_room_full: "人数已满，未开启候补",
  meetup_roster_changed: "名单已更新，请重新确认",
  score_invalid_state: "组局状态已变化，请重新查看",
  rate_limited: "操作频繁，请稍后再试",
  unauthorized: "登录已过期，请重新登录",
};
function errorText(err) {
  return messages[err.code] || (err.statusCode === 401 ? messages.unauthorized : "暂时无法连接，请稍后重试");
}
function toast(title) { wx.showToast({ title, icon: "none" }); }

async function api(path = "", data) {
  const token = getAccessToken();
  try {
    const result = await request({ path: API + path, bearerToken: token, method: data ? "POST" : "GET", data });
    if (token !== getAccessToken()) throw new Error("account changed");
    return typeof result === "string" ? JSON.parse(result) : result;
  } catch (err) {
    if (err.statusCode === 401 && token && token === getAccessToken()) clearSession();
    throw err;
  }
}

const fallbackAvatars = ["cat", "panda", "bunny", "tulip", "sunflower", "cactus"];

function member(p, used) {
  // Stable preset illustration for accounts that have never uploaded a photo.
  let slot = Array.from(p.name).reduce((sum, ch) => sum + ch.codePointAt(0), 0) % fallbackAvatars.length;
  if (!p.avatar && used.size < fallbackAvatars.length) {
    while (used.has(slot)) slot = (slot + 1) % fallbackAvatars.length;
    used.add(slot);
  }
  const image = p.avatar ? origin + p.avatar : "";
  return { ...p, initial: Array.from(p.name)[0], image, preset: fallbackAvatars[slot] };
}

// Compare Beijing calendar days, including on devices set to another timezone.
// Keep date.label absolute for the clipboard and WeChat invitations.
function displayTime(startsAt, now) {
  const date = chinaTime(startsAt);
  const today = chinaTime(now).date;
  const days = (Date.parse(date.date) - Date.parse(today)) / 86400000;
  const relative = { "-1": "昨天", 0: "今天", 1: "明天", 2: "后天" }[days];
  const monthDay = date.label.split(" ")[0];
  const year = date.date.slice(0, 4);
  const absolute = (year === today.slice(0, 4) ? "" : year + "年") + monthDay;
  return {
    ...date,
    when: (relative || absolute) + " " + date.time,
    dayLabel: (relative ? monthDay + " " : "") + date.week,
  };
}

function display(m) {
  const now = Date.now();
  const used = new Set();
  const members = m.members.map(p => member(p, used));
  const queue = m.queue.map(p => member(p, used));
  const host = members[0];
  const isHost = m.selfId === host.id;
  const registered = members.some(p => p.id === m.selfId);
  const position = queue.findIndex(p => p.id === m.selfId) + 1;
  const vacancy = m.capacity - members.length;
  const open = m.status === "open";
  const score = ["mahjong", "sport", "board"].includes(m.kind);
  const status = { ended: "已结束", cancelled: "已取消", started: "进行中" }[m.status] ||
    (vacancy ? "还差 " + vacancy + " 人" : "已成局");
  const action = m.roomId ? "room" : !open ? (isHost && !score && m.status === "started" ? "finish" : "")
    : isHost ? "start" : registered || position ? "leave" : vacancy ? "join" : m.waitlist ? "wait" : "";
  const label = {
    room: m.status === "ended" ? "查看结算" : "进入记分房", start: score ? "到场开局" : "确认到场",
    finish: "结束活动", leave: position ? "取消候补" : "退出报名", join: "我要报名", wait: "加入候补",
  }[action] || (open ? "已满员" : status);
  const relation = isHost ? "我发起的" : position ? "候补第 " + position + " 位" : "已报名";
  const availability = !open ? status : vacancy ? "余 " + vacancy + " 位" : "已满员";
  // Only the order and emphasis of the host's buttons depend on the time.
  const checkFirst = !vacancy || Date.parse(m.startsAt) - now <= 30 * 60000;
  return { ...m, members, queue, position, host, isHost, registered, vacancy, open, score, statusLabel: status,
    action, label, relation, availability, checkFirst, progress: Math.round(members.length * 100 / m.capacity),
    date: displayTime(m.startsAt, now), preview: members.slice(0, 5) };
}

function loginTo(path) {
  navigateTo(wx, { url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(path) });
}

function themedPage(definition, { recordOnShow = true } = {}) {
  return {
    ...definition,
    data: { ...getInitialPageThemeData(), snowPaused: false, ...definition.data },
    onShow() {
      this.visible = true;
      this.visit = (this.visit || 0) + 1;
      this.setData({ snowPaused: false });
      this.stopTheme = bindPageTheme(this);
      if (recordOnShow) recordRecentTool("meetups");
      if (definition.onShow) return definition.onShow.call(this);
    },
    onHide() {
      if (definition.onHide) definition.onHide.call(this);
      this.visible = false;
      this.sequence = (this.sequence || 0) + 1;
      clearTimeout(this.timer);
      if (this.stopTheme) this.stopTheme();
      this.stopTheme = null;
      if (this.data.isWinter) this.setData({ snowPaused: true });
    },
    onUnload() { this.onHide(); },
    onPullDownRefresh() {
      if (definition.onPullDownRefresh) return definition.onPullDownRefresh.call(this);
      if (this.load) this.load().finally(() => wx.stopPullDownRefresh());
      else wx.stopPullDownRefresh();
    },
  };
}
module.exports = { ROOT, kinds, themedPage, api, display, errorText, toast, loginTo, chinaTime };
