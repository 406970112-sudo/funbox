const { api, available } = require("../../utils/friends");
const { submitFeedback, getFeedbackErrorMessage } = require("../../utils/feedback-api");
const { getAccessToken } = require("../../utils/auth");
const { getFeatureEntriesSnapshot } = require("../../utils/feature-entries");
const { navigateTo } = require("../../utils/page-entry");
const { person, go, confirm, toast, query } = require("./chat-common");

const hints = {
  cannot_add_yourself: "这是你自己的好友码", already_friends: "你们已经是好友",
  friend_request_exists: "申请状态已更新，请到新的朋友查看", message_invalid: "请检查输入内容",
  forbidden: "当前无法操作，请刷新后重试", not_found: "未找到或已经失效",
  mini_feature_maintenance: "好友与消息正在维护", mini_feature_restricted: "当前无法使用好友与消息",
};
const reason = err => hints[err.code] || (err.statusCode === 401 ? "登录已失效，请重新登录" :
  err.statusCode === 429 ? "操作频繁，请稍后再试" : err.isNetworkError ? "网络连接失败，请重试" : "暂时无法加载，请稍后再试");
const entry = (id, position = "discover") => getFeatureEntriesSnapshot(position).entries[id] === "visible";
function link(url) { navigateTo(wx, { url, fail: () => toast("暂时无法打开，请重试") }); }
function scan() {
  wx.scanCode({
    success({ result, path }) {
      const text = String(path || result || "").trim();
      const group = /^(?:\/?packages\/friends\/group\/index\?token=|funbox:group:)([A-Za-z0-9_-]{8,128})(?:&from=profile)?$/.exec(text);
      if (group) return go("group", { token: group[1] });
      const code = /^(?:\/?packages\/friends\/person\/index\?code=|funbox:friend:)?(\d{6})(?:&from=profile)?$/.exec(text);
      if (code) return go("person", { code: code[1] });
      toast("请扫描功能盒好友码或群二维码");
    },
    fail(e) { if (!/cancel/.test(e.errMsg || "")) toast("无法扫码，请检查相机权限"); },
  });
}

// Submit only the selected target and the reporter's own description. Never attach chat history.
function report({ peerId, groupId }) {
  const token = getAccessToken();
  const active = () => token === getAccessToken() && available() && entry("feedback", "profile");
  if (!active()) return toast("反馈入口暂不可用");
  const target = groupId || peerId;
  if (!target) return toast("请重新选择举报对象");
  const kind = groupId ? "群聊" : "用户";
  const itemList = ["骚扰或辱骂","垃圾广告","冒充他人","疑似诈骗","其他"];
  wx.showActionSheet({ itemList, success({ tapIndex }) {
    if (!active() || !itemList[tapIndex]) return;
    const reason = itemList[tapIndex];
    wx.showModal({
      title: "举报" + kind + " · " + reason, editable: true,
      placeholderText: "补充说明（选填），请勿填写个人隐私", confirmText: "提交举报",
      async success(res) {
        if (!res.confirm || !active()) return;
        const note = Array.from((res.content || "").trim()).slice(0, 200).join("");
        try {
          await submitFeedback({ description: ["举报" + kind + " · " + reason, kind + " ID " + target, note].join("\n").trim() });
          if (!active()) return;
          wx.showModal({ title: "举报已提交", content: "可在「我的反馈」查看处理进度。", confirmText: "查看反馈", cancelText: "知道了",
            success: value => { if (value.confirm && active()) link("/pages/feedback/history/index?from=profile"); } });
        } catch (err) { if (active()) toast(getFeedbackErrorMessage(err)); }
      },
    });
  } });
}

const contacts = {
  redirectToAuth() {
    const opts = this._tplOptions || {};
    const url = "/packages/friends/" + (this._tplKey === "friends.person" ? "person" : "index") + "/index?" +
      query({ from: "profile", id: opts.id, code: opts.code, tab: opts.tab });
    wx.redirectTo({ url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(url) });
  },
  live(n) { return this._tplRunning && this.ticket === n && this.owner === getAccessToken(); },
  onHide() {
    this.ticket++;
    clearTimeout(this.timer);
    clearTimeout(this.searchTimer);
    this.lock = null;
    this.setData({ busy: false });
  },
  onAccessRevoked() {
    contacts.onHide.call(this);
    this.owner = null;
    this.resetView();
  },
  close() { if (!this.data.busy) this.setData({ panel: "" }); },
  noop() {},
  input(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  inspect(e) { go("person", { id: e.currentTarget.dataset.id }); },
  chat(e) { go("chat", { peerId: e.currentTarget.dataset.id || this.data.info.id }); },
  async change(body, success, callback) {
    const stamp = this.ticket;
    if (this.lock || !this.live(stamp)) return;
    this.lock = body;
    this.setData({ busy: true });
    try {
      await api("/contacts", body);
      if (!this.live(stamp)) return;
      if (success) toast(success);
      if (callback) callback();
      await this.reload();
    } catch (e) {
      if (this.live(stamp)) {
        toast(reason(e));
        if ([403,404,409].includes(e.statusCode)) await this.reload();
      }
    } finally {
      if (this.lock === body) {
        this.lock = null;
        this.setData({ busy: false });
      }
    }
  },
  async respond(event) {
    const { action, rid, id } = event.currentTarget.dataset;
    const stamp = this.ticket;
    if (action !== "accept" && !await confirm(action === "reject" ? "忽略这条好友申请？" : "撤回好友申请？",
      "之后仍可以重新申请。", action === "reject" ? "忽略" : "撤回", true)) return;
    if (!this.live(stamp)) return;
    this.change({ action, requestId: rid }, { accept:"你们已经是好友了", reject:"已忽略", cancel:"已撤回" }[action],
      () => { if (action === "accept" && this._tplKey === "friends.index") this.setData({ connected: id }); });
  },
};
module.exports = { contacts, report, reason, entry, link, person, go, toast, confirm, query, scan };
