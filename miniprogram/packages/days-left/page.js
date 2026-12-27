const { withPlacement } = require("../../utils/template-share");
const { getAccessToken, clearSession } = require("../../utils/auth");
const { navigateTo } = require("../../utils/page-entry");
const { request } = require("../../utils/request");
const { trackTask, cancelTasks, resetView } = require("../../utils/page-access");
const { recordRecentTool } = require("../../utils/discover-entries");
const { updateDaysPreview } = require("../../utils/days-left-preview");
const D = require("./dates");
const M = require("./model");

const root = "/packages/days-left/";
const api = "/miniprogram/days-left";
const open = page => navigateTo(wx, { url: root + page });
const toast = title => wx.showToast({ title, icon: "none" });
function confirm(title, content, confirmText = "确定") {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, success: res => resolve(res.confirm), fail: () => resolve(false),
  }));
}
const errorText = e => ({
  days_left_changed: "另一台设备已更新，请重新加载再修改",
  days_left_invalid: "请检查日期、名称和提醒设置",
  mini_feature_maintenance: "还有几天维护中，请稍后再试",
  mini_feature_restricted: "当前账号暂无使用权限",
}[e.code] || "请求失败，请稍后重试");

function channelInfo(sub = {}) {
  const long = sub.mode === "longterm";
  const enabled = sub.available && sub.remaining > 0;
  return {
    enabled: !!enabled, available: !!sub.available, long,
    label: !sub.available ? "暂不可用" : long ? enabled ? "已订阅" : "未订阅" : "可用 " + sub.remaining + " 次",
    hint: !sub.available ? "当前仅提供站内提醒。微信通知需开通订阅模板，并使用微信登录。" :
      long ? "订阅后可持续接收微信提醒。取消订阅不影响站内提醒。" :
        "微信一次性订阅每次授权可接收一条通知，所有日子共用。用完后请再次订阅，站内提醒仍会自动生成。",
  };
}

function daysPage(key, definition) {
  const initial = { ready: false, busy: false, error: "", missing: false, sheet: "", ...definition.data };
  const home = key === "index";
  return {
    ...definition,
    data: initial,
    daysInitial: () => initial,
    redirectToAuth() {
      const id = this._tplOptions?.id;
      const dest = root + "index" + (id ? "?id=" + encodeURIComponent(id) : "");
      wx.redirectTo({ url: "/pages/auth/index?mode=wechat&returnTo=" + encodeURIComponent(withPlacement(dest, this._tplPlacement)) });
    },
    onLoad(params) {
      this.params = params;
      const stack = getCurrentPages();
      const shared = stack[stack.length - 2]?.days;
      const token = getAccessToken();
      this.days = shared && shared.token === token ? shared : { token, state: null };
      if (home && token) recordRecentTool("daysLeft");
    },
    onShow() {
      this.paused = false;
      if (!this.authorized()) return;
      definition.onShow?.call(this);
      if (!this.days.state || this.days.at !== D.stamp()) return this.refresh();
      this.present();
    },
    onHide() { this.pauseDays(); },
    onUnload() { this.pauseDays(); this.disposed = true; },
    pauseDays() {
      this.paused = true;
      definition.onHide?.call(this);
      this.serial = (this.serial || 0) + 1;
      if (this.data.busy || this.fetching) this.days.at = "";
      this.fetching = false;
      cancelTasks(this);
      clearTimeout(this.timer);
      if (this.data.busy) this.setData({ busy: false });
    },
    onAccessRevoked(status) {
      const temp = ["rechecking", "maintenance", "failed", "load-failed"].includes(status) &&
        this.days.token === getAccessToken();
      this.days.state = null;
      for (const p of getCurrentPages().filter(p => p.days === this.days)) {
        p.pauseDays();
        if (temp && p.draft) { p.setData({ ready: false, sheet: "" }); continue; }
        if (p.dirty) wx.disableAlertBeforeUnload?.({});
        p.draft = p.original = p.reminderDraft = p.selection = p.savedOffsets = null;
        p.initialized = false;
        p.dirty = false;
        resetView(p, p.daysInitial());
      }
    },
    authorized() {
      if (this.paused || this.disposed || !this._tplRuntime?.live()) return false;
      if (!this.days.token || this.days.token !== getAccessToken()) {
        this.onAccessRevoked("expired");
        if (!getAccessToken()) this.redirectToAuth();
        else wx.reLaunch({ url: withPlacement(root + "index", this._tplPlacement) });
        return false;
      }
      return true;
    },
    currentAction() {
      const serial = this.serial;
      return () => serial === this.serial && this.authorized();
    },
    record(id = this.params.id) {
      return this.days.state?.records.find(e => e.id === id);
    },
    call(method, data, suffix = "") {
      return trackTask(this, onTask => request({
        path: api + suffix + "?placement=" + this._tplPlacement, method, data, onTask, bearerToken: this.days.token,
      }));
    },
    receive(response) {
      const { lunarYears, ...state } = response;
      D.loadCalendar(lunarYears);
      this.days.state = state;
      this.days.at = D.stamp();
      updateDaysPreview(this.days.token, state.records);
    },
    present() {
      const { notices, subscription } = this.days.state;
      const latest = notices?.find(n => !n.read);
      if (latest && this.days.lastAnnounced !== latest.id && key !== "editor" && !this.params.id) {
        this.days.lastAnnounced = latest.id;
        const label = latest.date === D.today() ? "今天" : D.md(latest.date);
        toast(label + " · " + latest.title);
      }
      this.setData({ ready: true, error: "", channel: channelInfo(subscription), unread: (notices || []).filter(n => !n.read).length });
      if (!this.initialized) {
        this.initialized = true;
        this.init?.(this.params);
      }
      this.paint();
      if (home && this.params.id && !this.linked) {
        this.linked = true;
        if (this.record()) open("detail?id=" + this.params.id);
        else toast("日子已删除或不存在");
      }
      this.watchMinute();
    },
    watchMinute() {
      clearTimeout(this.timer);
      if (key === "editor") return;
      this.timer = setTimeout(() => {
        if (!this.authorized()) return;
        if (!this.data.sheet || this.data.sheet === "inbox") this.fetchMeetups?.();
        if (this.data.sheet || this.data.busy || this.fetching) return this.watchMinute();
        this.refresh(true);
      }, 63000 - Date.now() % 60000);
    },
    async refresh(silent) {
      if (!this.authorized() || this.fetching || this.data.busy) return;
      const valid = this.currentAction();
      this.fetching = true;
      if (silent !== true) this.setData({ ready: false, error: "" });
      try {
        const response = await this.call("GET");
        if (!valid() || this.data.busy || (silent === true && this.data.sheet)) return;
        this.receive(response);
        this.present();
      } catch (e) {
        if (!valid()) return;
        if (this.handleDenial(e)) return;
        if (silent !== true) this.setData({ ready: false, error: errorText(e) });
      } finally {
        if (valid()) { this.fetching = false; this.watchMinute(); }
      }
    },
    handleDenial(e) {
      if (e.statusCode === 401) { this.expire(); return true; }
      if (e.statusCode !== 403 && e.code !== "mini_feature_maintenance") return false;
      this.onAccessRevoked(e.statusCode === 403 ? "hidden" : "maintenance");
      this.retryTemplate();
      return true;
    },
    expire() {
      this.onAccessRevoked("expired");
      clearSession();
      this.redirectToAuth();
    },
    async saveChange(payload, success) {
      if (this.data.busy || !this.authorized() || !this.days.state) return;
      const valid = this.currentAction();
      const revision = this.editRevision ?? this.days.state.revision;
      this.setData({ busy: true });
      try {
        const result = await this.call("PUT", { revision, ...payload });
        if (!valid()) return;
        this.receive(result);
        this.setData({ busy: false, sheet: "" });
        if (success) success();
        else { this.present(); toast("已保存"); }
      } catch (e) {
        if (!valid()) return;
        this.setData({ busy: false });
        if (this.handleDenial(e)) return;
        if (e.statusCode === 409) {
          if (await confirm("记录已更新", "重新加载会放弃本次未保存的修改，是否继续？", "重新加载") && valid()) {
            if (this.dirty) wx.disableAlertBeforeUnload?.({});
            this.dirty = false;
            this.initialized = false;
            this.draft = null;
            this.setData({ sheet: "" });
            return this.refresh();
          }
        } else toast(errorText(e));
      }
    },
    async onPullDownRefresh() {
      try {
        if (!this.data.sheet && !this.dirty) await this.refresh();
      } finally { wx.stopPullDownRefresh(); }
    },
    closeSheet() { if (!this.data.busy) this.setData({ sheet: "" }); },
    noop() {},
    dates() {
      const e = this.draft || this.record();
      const yearsPreview = [];
      let date = e.date;
      for (let i = 0; i < 3; i++) {
        const lunar = D.read(date);
        yearsPreview.push({ date: D.full(date) + " " + D.week(date),
          other: "农历" + lunar.year + "年" + lunar.text, age: M.ageText({ ...e, date }) });
        date = D.nextAnnual(e, D.shift(date, 1));
      }
      this.setData({ sheet: "dates", yearsPreview, annualTitle: M.ruleTitle(e), ruleHint: D.rule(e) });
    },
    channelSettings() { this.setData({ sheet: "channel" }); },
    subscribe(e) {
      if (!this.authorized() || this.data.busy) return;
      const { templateId, available } = this.days.state.subscription || {};
      if (!templateId || !available) return toast("微信订阅暂不可用");
      if (e.currentTarget.dataset.cancel) return this.registerSubscription(templateId, false);
      if (!wx.requestSubscribeMessage) return toast("请升级微信后再试");
      const valid = this.currentAction();
      wx.requestSubscribeMessage({
        tmplIds: [templateId],
        success: res => {
          if (!valid()) return;
          if (["accept", "acceptWithAlert", "acceptWithAudio"].includes(res[templateId])) this.registerSubscription(templateId, true);
          else toast("未获得授权，请检查微信订阅设置");
        },
        fail: () => { if (valid()) toast("未能订阅，请检查微信订阅设置"); },
      });
    },
    async registerSubscription(templateId, accepted, requestId = M.uid()) {
      if (!this.authorized() || this.data.busy) return;
      const valid = this.currentAction();
      this.setData({ busy: true });
      try {
        const sub = await this.call("POST", { templateId, accepted, requestId }, "/subscription");
        if (!valid()) return;
        this.days.state.subscription = sub;
        this.setData({ channel: channelInfo(sub), busy: false });
        toast(accepted ? "已订阅微信提醒" : "已关闭微信提醒");
      } catch (err) {
        if (!valid()) return;
        this.setData({ busy: false });
        if (this.handleDenial(err)) return;
        if (await confirm("未能同步订阅状态", "请检查网络并重试，无需重复授权。", "重试") && valid()) {
          return this.registerSubscription(templateId, accepted, requestId);
        }
      }
    },
  };
}
module.exports = { daysPage, open, toast, confirm, root };
