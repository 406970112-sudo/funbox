const panel = require("../../utils/tab-panel");
const { getAccessToken, onSessionChange } = require("../../utils/auth");
const { navigateTo } = require("../../utils/page-entry");
const { prepareShare } = require("../../utils/share-invite");
const { shareSkin } = require("./theme");

Component({
  lifetimes: panel.lifetimes,
  pageLifetimes: panel.pageLifetimes,
  properties: {
    active: panel.properties.active,
    themeClass: String,
    motion: { type: String, value: "full" },
  },
  data: { skin: shareSkin(""), rules: false, ready: false, loading: false, failed: false, expired: false, shown: false },
  observers: {
    themeClass(theme) {
      this.setData({ skin: shareSkin(theme) });
    },
  },
  methods: {
    onLoad() {},
    onShow() {
      this.setData({ shown: true });
      this.unsubscribe = onSessionChange(() => this.refresh());
      this.refresh();
    },
    onHide() {
      this.unsubscribe?.();
      this.unsubscribe = null;
      this.visit = null;
      this.setData({ shown: false });
      this.closeRules();
    },
    async refresh() {
      const token = getAccessToken();
      const visit = this.visit = {};
      this.setData({ ready: false, loading: !!token, failed: false, expired: false });
      if (!token) return;
      try {
        await prepareShare(token);
        if (visit === this.visit && token === getAccessToken()) this.setData({ ready: true, loading: false });
      } catch (error) {
        if (visit === this.visit) this.setData({ loading: false, failed: true, expired: error.statusCode === 401 });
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
  },
});
