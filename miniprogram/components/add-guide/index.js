const { navigateTo } = require("../../utils/page-entry");
const panel = require("../../utils/tab-panel");
const { withTemplate } = require("../../utils/template-host");
const { getAccessToken, getStoredUser } = require("../../utils/auth");
const { request } = require("../../utils/request");
const { shouldCelebrate } = require("../../utils/ui-motion");

// Centres use the same px grid as the slide keyframes.
function coin(x, y, w, h, tilt, edge) {
  return `left:${(x - w / 2).toFixed(2)}px;top:${(y - h / 2).toFixed(2)}px;width:${w}px;height:${h}px;` +
    `transform:rotate(${tilt.toFixed(2)}deg);--edge:${edge.toFixed(2)}px`;
}

function stack(x, y, w, count, depth) {
  return Array.from({ length: count }, (_, i) => coin(
    x + Math.sin(i * 2 + x) * w * .025, y - depth * i, w, 15, Math.cos(i * 3.3) * 1.4, depth + .3
  ));
}

const cardCoins = [
  ...Array.from({ length: 4 }, (_, i) => coin(
    11 + Math.sin(i * 1.8 + 11) * 16.5 * .023, 12.1 - 2.7 * i, 16.5, 6.8, -4 + Math.cos(i * 3.3) * 1.6, 3.15
  )),
  coin(22.8, 10, 16.5, 15.8, 12, 1), coin(7, 15, 13, 5, 4, 1.5),
];
const receiptCoins = [
  ...stack(49, 45, 34, 6, 4.8), ...stack(78, 45, 32, 2, 4.8), coin(70, 30, 32, 15, 35, 4.8),
  ...stack(28, 46, 32, 3, 4.7), coin(32, 51, 30, 14, 9, 4), coin(55, 42, 34, 32, -13, 2.8),
];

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
  data: { stage: "", receipt: null, slideId: 0, cardCoins, receiptCoins },
  onShow() {
    if (typeof wx.checkIsAddedToMyMiniProgram !== "function") return;
    this.visit = { token: getAccessToken(), viewer: viewerKey(), lastReported: null, retries: 0 };
    this.check(this.visit);
  },
  onHide() {
    this.visit = null;
    clearTimeout(this.timer);
    if (this.data.receipt) this.finishReceipt();
    if (this.data.stage) this.setData({ stage: "" });
  },
  current(visit) {
    return visit && !this.data.paused && this.visit === visit && this._tplRuntime.live();
  },
  schedule(visit, delay) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.check(visit), delay);
  },
  async check(visit) {
    if (!this.current(visit) || visit.checking || visit.claimed) return;
    visit.checking = true;
    try {
      const added = await checkAdded();
      if (!this.current(visit)) return;
      const home = this.data.placement === "home";
      const hidden = home && dismissed.has(visit.viewer);
      // Adding or removing via the WeChat menu need not trigger onShow.
      // Until claimed, keep checking locally and report only changes.
      if (!visit.token) {
        if (!home || hidden) return this.setData({ stage: "" });
        const stage = added ? "" : "guest";
        if (stage !== this.data.stage) this.setData({ stage });
      } else if (visit.lastReported !== added) {
        const reply = await request({
          path: "/miniprogram/points/add-guide", method: "POST", bearerToken: visit.token,
          data: { placement: this.data.placement, added },
        });
        if (!this.current(visit)) return;
        const result = typeof reply === "string" ? JSON.parse(reply) : reply;
        if (typeof result?.claimed !== "boolean") throw Error("Invalid reward status");
        if (result.claimed) {
          visit.claimed = true;
          const { gain, balance } = result;
          const receipt = added && gain === 500
            ? { gain, before: balance - gain, balance, animate: shouldCelebrate() }
            : null;
          this.setData({ stage: "", receipt });
          if (receipt && home) this.triggerEvent("receiptchange", { visible: true });
          if (receipt || (added && visit.lastReported === false)) this.triggerEvent("awarded");
          return;
        }
        visit.lastReported = added;
        this.setData({ stage: added || hidden ? "" : "member" });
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
    if (this.data.paused || this.data.stage !== "guest" || getAccessToken()) return;
    navigateTo(wx, { url: "/pages/auth/index?returnTo=" + encodeURIComponent("/pages/index/index") });
  },
  showSteps() {
    if (this.data.paused || this.data.stage !== "member") return;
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
  replaySlide() {
    if (!this.data.receipt?.animate || !this.current(this.visit)) return;
    // Recreate just the moving coin. The pile and the reward stay untouched.
    this.setData({ slideId: this.data.slideId + 1 });
  },
  finishReceipt() {
    if (!this.data.receipt) return;
    this.setData({ receipt: null });
    if (this.data.placement === "home") this.triggerEvent("receiptchange", { visible: false });
  },
  viewHistory() {
    if (!this.data.receipt || !this.current(this.visit)) return;
    this.finishReceipt();
    navigateTo(wx, { url: "/packages/points/index?view=history" });
  },
  blockScroll() {},
});

Component({
  options: panel.options,
  properties: {
    active: panel.properties.active, placement: String, reduceMotion: Boolean,
    paused: {
      type: Boolean,
      observer(paused) {
        if (!this.visit) return;
        if (!paused) return this.check(this.visit);
        clearTimeout(this.timer);
        // Keep the last reported state but invalidate callbacks from the previous tab visit.
        if (this.visit.checking) this.visit = { ...this.visit, checking: false };
        if (this.data.receipt) this.finishReceipt();
      },
    },
  },
  lifetimes: panel.lifetimes,
  pageLifetimes: panel.pageLifetimes,
  data,
  methods: {
    ...host,
    onLoad() { host.onLoad.call(this, { from: this.data.placement }); },
  },
});
