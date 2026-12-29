const { getAccessToken } = require("../../../utils/auth");
const { navigateTo } = require("../../../utils/page-entry");
const { request } = require("../../../utils/request");
const { taskView, taskActions } = require("../tasks");
const { startSignEffect, stopSignEffect } = require("../sign-effect");
const { syncAd, watchAd, stopAd } = require("../rewarded-ad");
const { shouldCelebrate } = require("../../../utils/ui-motion");

const toast = title => wx.showToast({ title, icon: "none" });
function call(token, suffix = "", data = {}) {
  if (!token || getAccessToken() !== token) throw Error("请重新登录");
  return request({path: "/miniprogram/points" + suffix, method: suffix ? "POST" : "GET", bearerToken: token, data});
}

Component({
  properties: { intent: Object, holdem: Boolean, sichuan: Boolean, sangong: Boolean, joker: Boolean, sending: Boolean },
  data: {
    panel: "loading", view: "tasks", busy: false, wallet: null, tasks: null, ad: null,
    weekly: false, taskDialog: "", signGain: 0, signBalance: 0, flight: null,
  },
  lifetimes: {
    attached() { this.attachedPage = true; this.triggerEvent("mounted"); this.refresh(); },
    detached() {
      this.attachedPage = false;
      this.visit = null;
      clearTimeout(this.resetTimer);
      this.stopGames?.();
      stopSignEffect(this);
      stopAd(this);
    },
  },
  pageLifetimes: {
    show() { this.refresh(); },
    hide() {
      this.visit = null;
      clearTimeout(this.adTimer);
      clearTimeout(this.resetTimer);
      this.closeTaskDialog();
      stopSignEffect(this);
    },
  },
  methods: {
    ...taskActions,
    live(token) { return this.attachedPage && token && token === this.token && token === getAccessToken(); },
    refresh() {
      this.visit = {};
      const token = getAccessToken();
      if (token !== this.token) {
        this.token = token;
        stopAd(this);
        this.setData({ wallet: null, busy: false, panel: token ? "loading" : "login" });
      }
      if (!token) return this.setData({panel:"login"});
      if (!this.data.busy) return this.run(() => this.reload());
    },
    async run(fn) {
      const token = this.token;
      if (!this.live(token) || this.data.busy || this.data.signGain) return;
      this.setData({busy:true});
      try { await fn(token); }
      catch (e) {
        if (!this.live(token)) return;
        const expired = e.statusCode === 401;
        this.setData({ panel: expired ? "login" : "retry" });
        toast(expired ? "请重新登录" : "暂未确认积分，请刷新重试");
      } finally {
        if (this.live(token)) this.setData({busy:false});
      }
    },
    async reload() {
      const token = this.token;
      const { wallet } = await call(token);
      if (!this.live(token)) return;
      const panel = this.data.intent.wallet ? "tasks" : wallet.held ? "held" : wallet.balance >= 10 ? "join" :
        this.data.panel === "tasks" ? "tasks" : "low";
      this.display(wallet, panel);
    },
    display(wallet, panel, signGain = 0) {
      const tasks = taskView(wallet.tasks);
      const ad = syncAd(this, wallet, tasks);
      this.setData({ wallet, panel, tasks, ad, signGain, signBalance: wallet.balance - signGain });
      this.triggerEvent("balance", {balance:wallet.balance, held:wallet.held || 0});
      clearTimeout(this.resetTimer);
      if (this.visit && wallet.tasks?.resetIn > 0) {
        this.resetTimer = setTimeout(() => this.refresh(), wallet.tasks.resetIn * 1000 + 500);
      }
    },
    showTaskGain(data, gain, id, token, visit) {
      if (!this.live(token)) return;
      const wallet = data.wallet;
      const end = () => {
        if (!this.live(token)) return;
        if (!this.data.intent.wallet && gain > 0 && wallet.balance >= 10) this.setData({panel:"credited", credit:gain});
        else toast(gain > 0 ? "+" + gain + " 积分已到账" : "积分已更新");
      };
      const animate = visit && visit === this.visit && gain > 0 && wx.createSelectorQuery && wx.nextTick && shouldCelebrate();
      this.display(wallet, "tasks", animate ? gain : 0);
      if (animate) startSignEffect(this, token, end, "#task-" + id, end);
      else end();
    },
    sign() {
      if (this.data.wallet.signed) return;
      const visit = this.visit;
      return this.run(async token => {
        const data = await call(token, "/sign");
        this.showTaskGain(data, data.signReward, "sign", token, visit);
      });
    },
    taskTap(e) {
      const {wallet, signGain, busy} = this.data;
      if (signGain || busy) return;
      const id = e.currentTarget.dataset.id;
      const task = wallet.tasks.items.find(t => t.id === id);
      if (!task || task.claimed || (!task.weekly && wallet.tasks.dailySlots >= 2)) return;
      if (!task.claimable) return this.pickTaskGame(id === "variety");
      const visit = this.visit;
      return this.run(async token => {
        const data = await call(token, "/tasks/claim", {day:wallet.tasks.day, ids:[id]});
        this.showTaskGain(data, data.taskReward, id, token, visit);
      });
    },
    watchRewardedAd() { return watchAd(this, call); },
    tab(e) { if (!this.data.signGain) this.setData({weekly:!!e.currentTarget.dataset.week}); },
    ledger() { navigateTo(wx, {url:"/packages/points/index?view=history"}); },
    earn() { this.setData({panel:"tasks"}); },
    login() { this.triggerEvent("login"); },
    close() { if (!this.data.sending && !this.cancelVideo) this.triggerEvent("dismiss"); },
    enter() {
      if (this.live(this.token) && !this.data.busy && !this.data.signGain && this.data.wallet.balance >= 10 && !this.data.wallet.held) {
        this.triggerEvent("enter");
      }
    },
  },
});
