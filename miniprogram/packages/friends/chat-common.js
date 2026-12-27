const { initialOf, resolveAvatarUrl } = require("../../utils/profile-avatar");
const { navigateTo } = require("../../utils/page-entry");
const { getAccessToken } = require("../../utils/auth");
const { api } = require("../../utils/friends");

const root = "/packages/friends/";
const toast = title => wx.showToast({ title, icon: "none" });
const query = data => Object.entries(data).filter(([, value]) => value !== undefined && value !== "")
  .map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
const go = (page, params = {}) => navigateTo(wx, { url: root + page + "/index?" + query(params) });
const target = o => o.groupId ? { groupId: o.groupId } : o.peerId ? { peerId: o.peerId } : {};
const uid = () => "wx-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
const person = p => ({
  ...p, title: p.alias || p.nickname || p.name, image: resolveAvatarUrl(p.avatar), initial: initialOf(p.nickname || p.name),
});
function time(ms) {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "";
  const clock = [d.getHours(), d.getMinutes()].map(i => String(i).padStart(2, "0")).join(":");
  return (d.toDateString() === new Date().toDateString() ? "" : (d.getMonth() + 1) + "月" + d.getDate() + "日 ") + clock;
}
function confirm(title, content, action, danger = false) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText: action, confirmColor: danger ? "#c74d38" : "#2d5bff",
    success: res => resolve(res.confirm), fail: () => resolve(false),
  }));
}
function reason(error) {
  if (error?.isNetworkError) return "网络连接中断，请稍后重试";
  if (error?.statusCode === 401) return "请重新登录";
  if (error?.statusCode === 403) return "当前没有操作权限，请刷新后重试";
  if (error?.statusCode === 404) return "内容已失效或不存在";
  return /[\u4e00-\u9fa5]/.test(error?.message) ? error.message : "操作未完成，请重试";
}
const common = {
  live(stamp = this.session) {
    return this.active && this.session === stamp && this.owner === getAccessToken() && this._tplRunning !== false;
  },
  redirectToAuth() {
    const opts = this._tplOptions || {};
    const url = "/" + this.route + "?" + query({ ...target(opts), token: opts.token, from: this._tplPlacement });
    wx.redirectTo({ url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(url) });
  },
  close() { if (!this.data.busy) this.setData({ panel: "", activity: null }); },
  noop() {},
  input(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  person(e) {
    const { id } = e.currentTarget.dataset;
    if (id !== this.data.me.id) go("person", { id });
  },
  async run(work) {
    if (this.data.busy || !this.live()) return;
    this.setData({ busy: true });
    const s = this.session;
    try { await work(s); }
    catch (err) { if (this.live(s)) toast(reason(err)); }
    finally { if (this.live(s)) this.setData({ busy: false }); }
  },
  action(action, fields) { return api("/messages/action", { ...this.to, action, ...fields }); },
};
module.exports = { root, toast, query, go, target, uid, person, time, confirm, reason, common };
