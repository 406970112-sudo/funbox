const { navigateTo } = require("../../utils/page-entry");
const { withTemplate } = require("../../utils/template-host");
const { getAccessToken, getWeChatCode, clearSession } = require("../../utils/auth");
const { request } = require("../../utils/request");
const { themeCard } = require("../../utils/theme-card");
const { FESTIVALS } = require("../../utils/festivals");
const { ROLE_THEMES } = require("../../utils/role-themes");
const { getThemeState, setUserThemeChoice, refreshServerTheme, watchTheme } = require("../../utils/theme");
const { supportsPay, tryOnHome } = require("../../utils/theme-store");
const { shouldCelebrate } = require("../../utils/ui-motion");
const { startSignEffect, stopSignEffect } = require("./sign-effect");
const { taskView, taskActions } = require("./tasks");
const { syncAd, stopAd, watchAd } = require("./rewarded-ad");

const path = "/miniprogram/points";
const page = "/packages/points/index";
const ids = ["new-year", ...FESTIVALS.map(f => f.id), ...ROLE_THEMES.map(r => r.id)];
const props = require("../../utils/table-props");
const names = { "prop-detail":"道具详情", center: "积分中心", tasks: "积分任务", store: "权益商城", detail: "主题详情", owned: "我的权益", history: "积分明细" };
const toast = title => wx.showToast({ title, icon: "none" });
const open = view => navigateTo(wx, { url: page + "?view=" + view });
function prompt(title, content, confirmText) {
  return new Promise(resolve => wx.showModal({
    title, content, confirmText, confirmColor: "#2d5bff",
    success: res => resolve(res.confirm), fail: () => resolve(false),
  }));
}
function call(token, suffix = "", data = {}) {
  if (!token || getAccessToken() !== token) throw Error("请重新登录");
  return request({ path: path + suffix, bearerToken: token, method: suffix ? "POST" : "GET", data });
}
Page(withTemplate("account.points", {
  ...taskActions,
  data: { view: "center", category: "festival", wallet: null, busy: false, error: "", method: "points",
    signGain: 0, signBalance: 0, stamped: false, flight: null, tasks: null, taskDialog: "", ad: null },
  onLoad({ view, id }) {
    this.propId = view === "prop-detail" && props.ids.includes(id) && !props.item(id).sticker ? id : "";
    if (view === "prop-detail" && !this.propId) view = "store";
    this.id = ids.includes(id) ? id : "";
    this.setData({ view: Object.prototype.hasOwnProperty.call(names, view) && (view !== "detail" || this.id) ? view : "center" });
  },
  onShow() {
    this.visit = {};
    wx.setNavigationBarTitle({ title: names[this.data.view] });
    const token = getAccessToken();
    if (this.token !== token) {
      stopAd(this);
      this.token = token;
      this.refreshAfterAction = false;
      this.loadSeq = (this.loadSeq || 0) + 1;
      this.setData({ wallet: null, tasks: null, ad: null, busy: false, method: "points",
        prop: null, propList: [], propLoaded: false, propError: "" });
    }
    if (this.data.view === "detail") {
      if (this.stopTheme) this.stopTheme();
      this.stopTheme = watchTheme(state => this.syncTheme(state), { refresh: false });
    }
    if (!this.data.busy) return this.reload();
  },
  onHide() {
    clearTimeout(this.adTimer);
    clearTimeout(this.previewTimer);
    this.propAudio?.destroy();
    this.setData({ showingProp:false });
    this.visit = null;
    clearTimeout(this.taskReset);
    this.closeTaskDialog();
    stopSignEffect(this);
    if (this.stopTheme) this.stopTheme();
    this.stopTheme = null;
  },
  onResize() { stopSignEffect(this); },
  onUnload() { this.onHide(); stopAd(this); this.token = ""; },
  syncTheme({ trialId, userChoice, canChooseFestivals }) {
    this.setData({ trying: trialId === this.id, admin: canChooseFestivals,
      active: !trialId && userChoice === this.id });
  },
  async onPullDownRefresh() {
    try { if (!this.data.busy) await this.reload(); } finally { wx.stopPullDownRefresh(); }
  },
  redirectToAuth() {
    const id = this.propId || this.id;
    const dest = page + "?view=" + this.data.view + (id ? "&id=" + id : "");
    wx.redirectTo({ url: "/pages/auth/index?returnTo=" + encodeURIComponent(dest) });
  },
  live(token) { return !!token && token === this.token && token === getAccessToken(); },
  onGuideAwarded() {
    if (!this.live(this.token)) return;
    if (this.data.busy) this.refreshAfterAction = true;
    else this.reload();
  },
  async reload() {
    stopSignEffect(this);
    const token = this.token;
    const seq = this.sequence = (this.sequence || 0) + 1;
    try {
      const result = await call(token);
      if (this.live(token) && seq === this.sequence) this.display(result);
    } catch (e) {
      if (!this.live(token) || seq !== this.sequence) return;
      if (e.statusCode === 401) { clearSession(); this.redirectToAuth(); return; }
      this.setData({ error: "积分加载失败，点此重试", wallet: null });
    }
  },
  display({ wallet, cashThemes }, signGain = 0) {
    clearTimeout(this.taskReset);
    if (this.visit && ["tasks", "center"].includes(this.data.view) && wallet.tasks?.resetIn > 0) {
      // Use the server's remaining seconds even if the device clock is wrong.
      this.taskReset = setTimeout(() => {
        if (!this.visit || !this.live(this.token)) return;
        this.closeTaskDialog();
        if (this.data.busy) this.refreshAfterAction = true;
        else this.reload();
      }, wallet.tasks.resetIn * 1000);
    }
    const pay = supportsPay();
    const days = [20,20,20,20,20,20,60].map((value, i) => ({
      value, done: i < wallet.days, today: i === wallet.days - Number(wallet.signed),
    }));
    const history = wallet.history.map(h => ({
      ...h,
      label: h.propKind ? props.ledger(h) : h.source === "admin" ? (h.delta < 0 ? "管理员扣除" : "管理员充值")
        : h.source === "match-three-card" ? "炸金花积分赛" : h.source === "match-holdem" ? "德州扑克积分赛"
        : h.source === "match-sichuan" ? "四川麻将积分赛"
        : h.source === "match-sangong" ? "比三公积分赛"
        : h.source === "task" ? h.taskLabel || "积分任务"
        : h.source === "share-new" ? "邀请新用户"
        : h.source === "share-existing" ? "邀请老用户"
        : h.source === "rewarded-ad" ? "看广告领积分"
        : h.source === "add-guide" ? "添加到「我的小程序」"
        : h.theme ? "兑换 · " + (ids.includes(h.theme) ? themeCard(h.theme).title : "外观主题") : "每日签到奖励",
    }));
    const state = getThemeState();
    this.items = ids.map(id => {
      const t = themeCard(id);
      return { ...t, coverSrc: "/packages/points/art/themes/" + id + ".jpg", price: t.isRole ? 50 : 10, cash: !t.isRole && pay && cashThemes.includes(id),
        owned: wallet.owned.includes(id), active: !state.trialId && state.userChoice === id };
    });
    const item = this.items.find(t => t.id === this.id) || null;
    if (item) this.syncTheme(state);
    const tasks = ["tasks", "center"].includes(this.data.view) ? taskView(wallet.tasks) : null;
    const ad = syncAd(this, wallet, tasks);
    this.setData({ error: "", days, history, recent: history.slice(0,2), wallet, item, tasks, ad,
      signGain, signBalance: wallet.balance - signGain,
      method: item && item.cash ? this.data.method : "points" });
    this.filter();
  },
  filter(event) {
    const category = event ? event.currentTarget.dataset.id : this.data.category;
    const list = this.items.filter(t => this.data.view === "owned" ? t.owned :
      category === "roles" ? t.isRole : category === "festival" && !t.isRole);
    this.setData({ list, category });
    if (this.data.view === "owned" && !this.data.wallet.ownedProps?.length) {
      this.setData({ propList:[], propError:"" });
    } else if (category === "props" || this.propId || this.data.view === "owned") this.loadProps();
  },
  async loadProps() {
    const token = this.token, seq = this.loadSeq = (this.loadSeq || 0)+1;
    try {
      const cat = await props.catalog();
      if (!this.live(token) || seq !== this.loadSeq) return;
      const list = props.choices(cat,true);
      const selected = list.find(p=>p.id===this.propId);
      const owned = (this.data.wallet.ownedProps || []).map(id=>list.find(p=>p.id===id) ||
        { ...props.item(id), owned:true, disabled:true }).filter(p=>p.name);
      this.setData({ propList:this.data.view === "owned" ? owned : list, prop:selected ? {...selected,labelText:props.caption(selected.id,"对方")} : null,
        propError:selected || !this.propId ? "" : "道具已下架", propLoaded:true });
    } catch (_) {
      if (this.live(token) && seq === this.loadSeq) this.setData({ propError:"加载失败，点此重试" });
    }
  },
  openProp(e) { if (!e.currentTarget.dataset.disabled) open("prop-detail&id="+e.currentTarget.dataset.id); },
  previewProp() {
    if (this.data.showingProp || !this.data.prop) return;
    const sound = this.propAudio || (this.propAudio = new props.PropAudio());
    this.setData({ showingProp:{
      started:Date.now(),trial:true,full:props.getInteractionPreferences().motion==="full",
      people:[{name:"我",presetKey:"avatars/boy-glasses.jpg"},{name:"好友",presetKey:"avatars/girl-beret.jpg"}],
      p:this.data.prop,
    } });
    sound.play(this.data.prop.id,()=>this.visit ? .75 : 0);
    this.previewTimer = setTimeout(()=>this.setData({ showingProp:false }),2310);
  },
  unlockProp() {
    const {prop:p,wallet} = this.data;
    if (!p?.locked) return;
    if (wallet.balance < p.unlockPrice) return wallet.signed ? this.showRules() : this.sign();
    return this.run(async token=>{
      if (!await prompt("永久解锁「"+p.name+"」","花费 "+p.unlockPrice+" 积分，解锁后每次使用 "+p.usePrice+" 积分。","确认解锁") || !this.live(token)) return;
      try {
        const result = await props.unlock(p);
        if (this.live(token)) { this.display(result); toast("已永久解锁"); }
      } catch(e) {
        if (this.live(token)) {
          toast(props.errorText(e,e.response?.data?.catalog?.balance ?? wallet.balance));
          await this.reload();
        }
      }
    });
  },
  openStore() { open("store"); },
  openTasks() { if (this.data.wallet?.tasks) open("tasks"); },
  watchRewardedAd() {
    if (!this.data.busy) stopSignEffect(this);
    return watchAd(this, call);
  },
  taskTap(e) {
    const { wallet, busy, view } = this.data;
    if (view !== "tasks" || !wallet?.tasks || busy || !this.live(this.token)) return;
    const id = e.currentTarget.dataset.id;
    const { day, items, batch } = wallet.tasks;
    const task = items.find(t => t.id === id);
    if (id !== "all" && !task?.claimable) {
      if (task && !task.weekly && !task.claimed && !(wallet.tasks.dailySlots >= 2) && wallet.tasks.dailyClaimed < wallet.tasks.dailyLimit) {
        this.pickTaskGame(id === "variety");
      }
      return;
    }
    const ids = id === "all" ? batch : [id];
    if (!ids.length) return;
    const visit = this.visit;
    stopSignEffect(this);
    return this.run(async token => {
      const data = await call(token, "/tasks/claim", { day, ids });
      if (!this.live(token)) return;
      this.showTaskGain(data, data.taskReward, id, token, visit);
    });
  },
  showTaskGain(data, gain, id, token, visit) {
    const visible = visit && visit === this.visit;
    const animate = visible && gain > 0 && wx.createSelectorQuery && wx.nextTick && shouldCelebrate();
    this.display(data, animate ? gain : 0);
    const notify = () => toast(gain > 0 ? "领取成功，+" + gain + " 积分" : "奖励已领取");
    if (animate) startSignEffect(this, token, notify, "#task-" + id);
    else if (visible) notify();
  },
  openHistory() { open("history"); },
  openOwned() { open("owned"); },
  openItem(e) { open("detail&id=" + e.currentTarget.dataset.id); },
  showRules() {
    wx.showModal({ title: "签到规则", showCancel: false,
      content: "每天北京时间 0 点刷新。每轮前 6 天各领 20 积分，第 7 天领 60 积分，漏签保留进度。积分长期有效，可参加好友积分赛。每款主题单独永久解锁。" });
  },
  preview() {
    this.setData({ zoomed: !this.data.zoomed });
  },
  tryTheme() {
    const { busy, item, trying, admin } = this.data;
    if (!this.live(this.token) || busy || !item || item.owned) return;
    if (admin) return this.run(token => this.apply(token));
    if (trying) return;
    tryOnHome(item.id);
  },
  selectMethod(e) {
    if (this.data.busy) return;
    const method = e.currentTarget.dataset.id;
    if (method === "points" || (method === "cash" && this.data.item.cash)) this.setData({ method });
  },
  async run(work) {
    const token = this.token;
    if (!this.live(token) || this.data.busy) return;
    this.sequence++;
    this.setData({ busy: true });
    try { await work(token); }
    catch (e) {
      if (!this.live(token)) return;
      toast(e.message || "操作失败，请稍后再试");
      await this.reload();
    } finally {
      if (this.live(token)) {
        this.setData({ busy: false });
        if (this.refreshAfterAction) {
          this.refreshAfterAction = false;
          this.reload();
        }
      }
    }
  },
  sign() {
    const { signed, reward } = this.data.wallet;
    if (signed) return;
    const visit = this.visit;
    return this.run(async token => {
      const data = await call(token, "/sign");
      if (!this.live(token)) return;
      const gain = data.signReward ?? reward;
      const visible = visit && visit === this.visit;
      const animate = visible && gain > 0 && data.wallet.signed && this.data.view === "center" &&
        wx.createSelectorQuery && wx.nextTick && shouldCelebrate();
      this.display(data, animate ? gain : 0);
      const notify = () => toast(gain > 0 ? "签到成功，+" + gain + " 积分" : "今日已签到");
      if (animate) startSignEffect(this, token, notify);
      else if (visible) notify();
    });
  },
  purchase() {
    const { item, wallet, method } = this.data;
    if (item.owned) return this.run(token => this.apply(token));
    const cash = method === "cash";
    if (cash && (!item.cash || item.isRole || !supportsPay())) return;
    if (!cash && wallet.balance < item.price) return wallet.signed ? this.showRules() : this.sign();
    return this.run(async token => {
      const cost = cash ? "微信支付 ¥0.10" : "使用 " + item.price + " 积分，剩余 " + (wallet.balance - item.price) + " 积分";
      if (!await prompt(cash ? "确认购买" : "确认兑换", cost + "。永久解锁「" + item.title + "」。", cash ? "去支付" : "确认兑换") || !this.live(token)) return;
      if (cash) {
        if (!await this.pay(token, item.id)) return;
        await this.reload();
      } else {
        const result = await call(token, "/redeem", { theme: item.id });
        if (this.live(token)) this.display(result);
      }
      if (!this.live(token) || !this.data.wallet || !this.data.item.owned) return;
      await refreshServerTheme();
      if (this.live(token) && await prompt("已永久解锁", "已加入我的权益，立即使用「" + item.title + "」？", "立即使用")) await this.apply(token);
    });
  },
  async pay(token, theme) {
    const code = await getWeChatCode();
    const { outTradeNo, payData } = await call(token, "/pay/order", { theme, code });
    if (!this.live(token)) return false;
    const outcome = await new Promise(resolve => wx.requestVirtualPayment({
      ...payData, success: () => resolve("ok"),
      fail: e => resolve(/cancel/i.test(e.errMsg || "") || e.errCode === -2 ? "cancel" : "failed"),
    }));
    if (!this.live(token)) return false;
    if (outcome === "cancel") { toast("已取消，未扣积分"); return false; }
    // Client callback is only a hint. Entitlements are granted by the server.
    for (let i=0; i<3 && this.live(token); i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, 1500));
      if (!this.live(token)) return false;
      const res = await call(token, "/pay/query", { outTradeNo }).catch(() => ({status:"pending"}));
      if (res.status === "delivered") return true;
      if (res.status !== "pending" || outcome === "failed") break;
    }
    if (this.live(token)) wx.showModal({ title: "尚未确认付款", content: "如已扣款请勿重复购买，稍后在「我的权益」查看。订单号 " + outTradeNo, showCancel: false });
    return false;
  },
  async apply(token) {
    if (!this.live(token)) return;
    await refreshServerTheme();
    if (!this.live(token)) return;
    if (setUserThemeChoice(this.id) !== this.id) { toast("暂时无法切换，请刷新权益"); await this.reload(); return; }
    this.syncTheme(getThemeState());
    toast("主题已使用");
  },
}));
