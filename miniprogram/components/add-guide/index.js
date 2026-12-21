const panel = require("../../utils/tab-panel");
const { withTemplate } = require("../../utils/template-host");
const { getAccessToken, getStoredUser } = require("../../utils/auth");
const { request } = require("../../utils/request");

// Closing the home strip only affects this account in this app session.
const dismissed = new Set();
function viewerKey() {
  return getAccessToken() ? "user:" + getStoredUser()?.id : "guest";
}

function checkAdded() {
  return new Promise((resolve, reject) => wx.checkIsAddedToMyMiniProgram({
    success: result => typeof result?.added === "boolean" ? resolve(result.added) : reject(),
    fail: reject,
  }));
}

const { data, ...host } = withTemplate("account.addGuide", {
  data: { stage: "" },
  onShow() {
    if (typeof wx.checkIsAddedToMyMiniProgram !== "function") return;
    this.visit = { token: getAccessToken(), viewer: viewerKey(), prepared: false, retries: 0 };
    this.check(this.visit);
  },
  onHide() {
    this.visit = null;
    clearTimeout(this.timer);
    if (this.data.stage) this.setData({ stage: "" });
  },
  current(visit) {
    return visit && this.visit === visit && this._tplRuntime.live();
  },
  schedule(visit, delay) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(visit), delay);
  },
  async check(visit) {
    if (!this.current(visit) || visit.checking) return;
    visit.checking = true;
    try {
      const added = await checkAdded();
      if (!this.current(visit)) return;
      const home = this.data.placement === "home";
      const hidden = home && dismissed.has(visit.viewer);
      if (!visit.token) {
        if (!home || hidden || added) return this.setData({ stage: "" });
        if (!this.data.stage) this.setData({ stage: "guest" });
        return this.schedule(visit, 5000);
      }
      // The native menu can close without a page show event. Recheck locally
      // while visible, sending only the first observation and a change to added.
      if (!visit.prepared || added) {
        const reply = await request({
          path: "/miniprogram/points/add-guide", method: "POST", bearerToken: visit.token,
          data: { placement: this.data.placement, added },
        });
        if (!this.current(visit)) return;
        const result = typeof reply === "string" ? JSON.parse(reply) : reply;
        if (typeof result?.claimed !== "boolean") throw Error("Invalid reward status");
        if (result.claimed || added) {
          this.setData({ stage: "" });
          if (result.claimed && added) {
            if (result.gain === 500 || visit.prepared) this.triggerEvent("awarded");
            if (result.gain === 500) this.receipt(visit, result);
          }
          return;
        }
        visit.prepared = true;
        if (!hidden) this.setData({ stage: "member" });
      }
      visit.retries = 0;
      const followingSteps = this.data.stage === "steps" && Date.now() < visit.fastUntil;
      this.schedule(visit, followingSteps ? 1500 : 5000);
    } catch (error) {
      if (!this.current(visit)) return;
      if (!error?.statusCode || error.statusCode >= 500 || error.statusCode === 429) {
        if (++visit.retries <= 3) return this.schedule(visit, 2000 * visit.retries);
      }
      this.setData({ stage: "" });
    } finally {
      visit.checking = false;
    }
  },
  openLogin() {
    if (this.data.stage !== "guest" || getAccessToken()) return;
    wx.navigateTo({ url: "/pages/auth/index?returnTo=" + encodeURIComponent("/pages/index/index") });
  },
  showSteps() {
    if (this.data.stage !== "member") return;
    this.visit.fastUntil = Date.now() + 60000;
    this.setData({ stage: "steps" });
    this.schedule(this.visit, 1500);
  },
  close() {
    if (this.data.stage === "steps") return this.setData({ stage: "member" });
    if (!this.current(this.visit)) return;
    dismissed.add(this.visit.viewer);
    if (!this.visit.token) clearTimeout(this.timer);
    this.setData({ stage: "" });
  },
  receipt(visit, { balance, gain }) {
    wx.showModal({
      title: "+500 积分已到账",
      content: "可用积分  " + (balance - gain) + " → " + balance,
      confirmText: "查看明细", cancelText: "完成", confirmColor: "#2d5bff",
      success: res => {
        if (res.confirm && this.current(visit)) wx.navigateTo({ url: "/packages/points/index?view=history" });
      },
    });
  },
});

Component({
  properties: { active: panel.properties.active, placement: String },
  lifetimes: panel.lifetimes,
  pageLifetimes: panel.pageLifetimes,
  data,
  methods: {
    ...host,
    onLoad() { host.onLoad.call(this, { from: this.data.placement }); },
  },
});
