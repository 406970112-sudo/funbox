const panel = require("../../utils/tab-panel");
const { getAccessToken } = require("../../utils/auth");
const { navigateTo } = require("../../utils/page-entry");
const { prepareShare } = require("../../utils/share-invite");
const { shareSkin } = require("./theme");
const { withTemplate } = require("../../utils/template-host");

const { data, ...host } = withTemplate("account.shareRewards", {
  data: { skin: shareSkin(""), rules: false, ready: false, loading: false, failed: false, expired: false },
  onShow() {
    this.refresh();
  },
  onHide() {
    this.visit = null;
    this.setData({ ready: false, loading: false });
    this.closeRules();
  },
  async refresh() {
    const token = getAccessToken();
    const visit = this.visit = {};
    this.setData({ ready: false, loading: !!token, failed: false, expired: false });
    if (!token) return;
    try {
      await prepareShare(token);
      if (visit === this.visit && this._tplRuntime.live()) this.setData({ ready: true, loading: false });
    } catch (error) {
      if (visit !== this.visit || !this._tplRuntime.live()) return;
      this.setData({ loading: false, failed: true, expired: error.statusCode === 401 });
      if (error.code === "mini_feature_restricted" || error.code === "mini_feature_maintenance") {
        // Recheck access without restarting the same rejected code request.
        return this._tplRuntime.refresh();
      }
    }
  },
  onShareTap() {
    if (this.data.ready || this.data.loading) return;
    if (getAccessToken() && !this.data.expired) return this.refresh();
    navigateTo(wx, { url: "/pages/auth/index?returnTo=" + encodeURIComponent("/pages/index/index") });
  },
  openRules() {
    this.setData({ rules: true });
    this.triggerEvent("ruleschange", { visible: true });
  },
  closeRules() {
    if (!this.data.rules) return;
    this.setData({ rules: false });
    this.triggerEvent("ruleschange", { visible: false });
  },
  noop() {},
});

Component({
  lifetimes: panel.lifetimes,
  pageLifetimes: panel.pageLifetimes,
  properties: {
    active: panel.properties.active,
    themeClass: String,
    motion: { type: String, value: "full" },
  },
  data,
  observers: {
    themeClass(theme) {
      this.setData({ skin: shareSkin(theme) });
    },
  },
  methods: {
    ...host,
    onLoad() { host.onLoad.call(this, { from: "home" }); },
  },
});
