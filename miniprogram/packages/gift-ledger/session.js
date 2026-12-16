const { getAccessToken, clearSession } = require("../../utils/auth");
const { request } = require("../../utils/request");
const { recordRecentTool } = require("../../utils/discover-entries");
const { getInitialPageThemeData, bindPageTheme } = require("../../utils/theme");
const { applyChange } = require("./model");

const root = "/packages/gift-ledger/";
const path = "/miniprogram/gift-ledger";
const messages = {
  duplicate_contact: "已存在相同联系人，请补充区分备注",
  ledger_changed: "其他设备已更新，请返回人情簿刷新后再试",
  ledger_not_found: "记录已变化，请返回人情簿刷新",
  ledger_invalid: "请检查输入内容",
  mini_feature_maintenance: "人情簿维护中，请稍后再试",
  mini_feature_restricted: "当前账号暂无使用权限",
  ledger_unavailable: "人情簿暂不可用，请稍后再试",
};
const toast = title => wx.showToast({ title, icon: "none" });
const open = (page, events = {}) => wx.navigateTo({ url: root + page, events });
const confirm = (title, content, confirmText) => new Promise(resolve => wx.showModal({
  title, content, confirmText, success: result => resolve(result.confirm), fail: () => resolve(false),
}));

function login() {
  const url = "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(root + "index");
  wx.redirectTo({ url });
}

// The ledger is shared only by native pages in this navigation stack.
// No names, notes or amounts are written to wx storage.
function ledgerPage(definition) {
  return {
    ...definition,
    data: { ...getInitialPageThemeData(), paused: false, ready: false, busy: false, error: "", ...definition.data },
    onLoad(options) {
      this.params = options || {};
      const pages = getCurrentPages();
      const previous = pages[pages.length - 2];
      this.ledger = previous && previous.ledger;
      if (!this.ledger) this.ledger = { token: getAccessToken(), state: null, hidden: false };
      if (definition.home && this.ledger.token) recordRecentTool("giftLedger");
    },
    onShow() {
      if (this.changed) this.guardDraft();
      if (this.binding) this.binding.show();
      else this.binding = bindPageTheme(this, { persistent: true });
      this.setData({ paused: false });
      if (!this.checkAccount()) return;
      if (!this.ledger.state || (definition.home && this.ledger.stale)) return this.refresh();
      this.present();
    },
    onHide() {
      if (this.binding) this.binding.hide();
      this.setData({ paused: true });
    },
    onUnload() {
      if (this.data.busy) this.ledger.stale = true;
      this.disposed = true;
      if (this.binding) this.binding.stop();
    },
    checkAccount() {
      if (this.disposed) return false;
      if (!this.ledger.token || this.ledger.token !== getAccessToken()) {
        this.ledger.state = null;
        this.setData({ ready: false });
        if (!getAccessToken()) login();
        else wx.reLaunch({ url: root + "index" });
        return false;
      }
      return true;
    },
    present() {
      if (!this.initialized) {
        this.initialized = true;
        if (this.init) this.init(this.params);
      }
      this.setData({ ready: true, error: "" });
      if (this.paint) this.paint();
    },
    async refresh() {
      if (this.fetching || !this.checkAccount()) return;
      this.fetching = true;
      this.setData({ error: "", ready: false });
      try {
        const state = await request({ path, bearerToken: this.ledger.token });
        if (!this.checkAccount()) return;
        this.ledger.state = state;
        this.ledger.stale = false;
        this.present();
      } catch (error) {
        if (!this.checkAccount()) return;
        if (error.statusCode === 401) { clearSession(); login(); return; }
        this.setData({ error: messages[error.code] || "读取失败，请检查网络后重试" });
      } finally {
        this.fetching = false;
        if (definition.home) wx.stopPullDownRefresh();
      }
    },
    async commit(change, done) {
      if (this.data.busy || !this.checkAccount()) return;
      this.setData({ busy: true });
      const revision = this.ledger.state.revision;
      const send = confirmed => request({ path, method: "POST", bearerToken: this.ledger.token,
        data: { ...change, revision, confirmDuplicate: confirmed } });
      try {
        let result;
        try {
          result = await send(false);
        } catch (error) {
          if (error.code !== "duplicate_record") throw error;
          if (!this.checkAccount() || !await confirm("可能重复记礼", "当天已有相同联系人、事由、方向和金额的记录。", "仍然保存")) return;
          if (!this.checkAccount()) return;
          result = await send(true);
        }
        if (!this.checkAccount()) return;
        this.ledger.state = applyChange(this.ledger.state, result);
        this.setData({ busy: false });
        done(result);
      } catch (error) {
        if (!this.checkAccount()) return;
        if (error.statusCode === 401) { clearSession(); login(); return; }
        if (error.isNetworkError || error.code === "ledger_changed" || error.code === "ledger_not_found") this.ledger.stale = true;
        toast(messages[error.code] || (error.isNetworkError ? "网络异常，请返回刷新核对保存结果" : "保存失败，请稍后重试"));
      } finally {
        if (!this.disposed && this.data.busy) this.setData({ busy: false });
      }
    },
    dirty() {
      if (this.changed) return;
      this.changed = true;
      if (!this.data.paused) this.guardDraft();
    },
    guardDraft() {
      if (wx.enableAlertBeforeUnload) wx.enableAlertBeforeUnload({ message: "尚有未保存的修改，确定离开吗？" });
    },
    saved() {
      this.changed = false;
      if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
    },
    resetSearch() { this.search({ detail: { value: "" } }); },
    showRecord(e) { open("detail?id=" + e.currentTarget.dataset.id); },
    showPerson(e) { open("person?id=" + e.currentTarget.dataset.id); },
    closeSheet() { if (!this.data.busy) this.setData({ sheet: "" }); },
    noop() {},
  };
}
module.exports = { ledgerPage, open, toast, confirm };
