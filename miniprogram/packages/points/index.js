const { defaultAvatarKey } = require("../../utils/avatar-presets");
const { navigateTo } = require("../../utils/page-entry");
const { withTemplate } = require("../../utils/template-host");
const { getAccessToken, getWeChatCode, clearSession } = require("../../utils/auth");
const { request } = require("../../utils/request");
const { themeCard } = require("../../utils/theme-card");
const { THEME_STORE_IDS: ids, normalizedThemeItems, takeThemePreview, previewThemeStore } = require("../../utils/theme-catalog");
const { getThemeState, setUserThemeChoice, refreshServerTheme, syncThemeCatalog, watchTheme, watchTrialSeconds } = require("../../utils/theme");
const { supportsPay, tryOnHome } = require("../../utils/theme-store");
const { returnToTab } = require("../../utils/tab-navigation");
const { shouldCelebrate } = require("../../utils/ui-motion");
const { startSignEffect, stopSignEffect } = require("./sign-effect");
const { taskView, taskActions, canClaimAll } = require("./tasks");
const { syncAd, stopAd, watchAd } = require("./rewarded-ad");

const path = "/miniprogram/points";
const page = "/packages/points/index";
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
function historyRows(rows, filter) {
  if (filter === "income") return rows.filter(row => row.delta > 0);
  if (filter === "expense") return rows.filter(row => row.delta < 0);
  return rows;
}
function earnLabel(wallet) {
  if (canClaimAll(wallet.tasks)) return "领取 " + wallet.tasks.pending + " 积分";
  if (!wallet.signed) return "立即签到 +" + wallet.reward + " 积分";
  return wallet.tasks ? "去做任务" : "查看签到规则";
}
// An unlock commits before the catalog refresh, which can fail or return stale data.
function ownedProp(prop, wallet) {
  return prop?.locked && wallet.ownedProps?.includes(prop.id) ? { ...prop, locked: false, owned: true } : prop;
}
Page(withTemplate("account.points", {
  ...taskActions,
  data: { view: "center", category: "festival", wallet: null, busy: false, error: "", method: "points",
    themePreview: false, previewExpired: false, focusId: "", previewSeconds: 0,
    expanded: false, historyFilter: "all", claiming: false, taskGainId: "",
    signGain: 0, signBalance: 0, stamped: false, flight: null, tasks: null, taskDialog: "", ad: null },
  onLoad({ view, id, category, focusId, themePreview }) {
    const preview = themePreview != null;
    this.draft = preview ? takeThemePreview(themePreview) : null;
    if (preview) {
      if (!["store", "owned", "detail"].includes(view)) view = "store";
      focusId = this.draft?.focusId;
      if (view === "detail") id = focusId;
    }
    this.focus = view === "store" && ids.includes(focusId) ? focusId : "";
    if (this.focus) category = themeCard(this.focus).isRole ? "roles" : "festival";
    this.propId = view === "prop-detail" && props.ids.includes(id) && !props.item(id).sticker ? id : "";
    if (view === "prop-detail" && !this.propId) view = "store";
    this.id = ids.includes(id) ? id : "";
    this.setData({
      themePreview: preview, previewExpired: false, focusId: "",
      view: Object.prototype.hasOwnProperty.call(names, view) ? view : "center",
      category: view === "store" && (category === "roles" || (!preview && category === "props")) ? category : "festival",
    });
  },
  exitPreview() {
    const stack = typeof getCurrentPages === "function" ? getCurrentPages() : [];
    let delta = 1;
    while (stack[stack.length - 1 - delta]?.data?.themePreview) delta++;
    if (stack.length > delta) return wx.navigateBack({ delta });
    return returnToTab("/pages/profile/index");
  },
  expirePreview() {
    this.stopDraftTrial?.();
    this.draft = null;
    this.token = "";
    this.items = [];
    this.setData({ themePreview: true, previewExpired: true, wallet: null, list: [], item: null, zoomed: false, previewSeconds: 0 });
    toast("草稿预览已失效，请重新打开");
    this.exitPreview();
  },
  onShow() {
    this.visit = {};
    this.stopAtelier?.();
    if (!this.data.themePreview && getAccessToken() && ["center", "store", "owned"].includes(this.data.view)) {
      const { watchFeatureEntries } = require("../../utils/feature-entries");
      this.stopAtelier = watchFeatureEntries("points", entries => {
        this.setData({ atelierEntry: entries.pointsAtelier, extrasEntry: entries.pointsExtras });
      }, { useConfirmed: true });
    }
    wx.setNavigationBarTitle({ title: names[this.data.view] });
    const token = getAccessToken();
    if (this.data.themePreview && (!token || token !== this.draft?.token)) return this.expirePreview();
    if (this.token !== token) {
      stopAd(this);
      this.token = token;
      this.refreshAfterAction = false;
      this.loadSeq = (this.loadSeq || 0) + 1;
      this.history = [];
      this.items = [];
      this.setData({ wallet: null, tasks: null, ad: null, busy: false, method: "points", list: [], item: null, zoomed: false,
        expanded: false, historyFilter: "all", history: [], claiming: false,
        prop: null, propList: [], propLoaded: false, propError: "" });
    }
    if (this.data.view === "detail") {
      if (this.stopTheme) this.stopTheme();
      this.stopTheme = watchTheme(state => this.syncTheme(state), { refresh: false });
    }
    if (!this.data.busy) return this.reload();
  },
  onHide() {
    this.stopAtelier?.();
    this.stopAtelier = null;
    clearTimeout(this.adTimer);
    clearTimeout(this.previewTimer);
    if (this.data.previewSeconds) this.preview();
    clearTimeout(this.propSoundTimer);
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
    const preview = this.data.themePreview;
    this.setData({ trying: !preview && trialId === this.id, admin: !preview && canChooseFestivals,
      active: !trialId && userChoice === this.id });
  },
  async onPullDownRefresh() {
    try { if (!this.data.busy) await this.reload(); } finally { wx.stopPullDownRefresh(); }
  },
  redirectToAuth() {
    if (this.data.themePreview || this._tplOptions?.themePreview != null) return this.expirePreview();
    const id = this.propId || this.id;
    const propsTab = this.data.view === "store" && this.data.category === "props";
    const dest = page + "?view=" + this.data.view + (id ? "&id=" + id : "") + (propsTab ? "&category=props" : "");
    wx.redirectTo({ url: "/pages/auth/index?returnTo=" + encodeURIComponent(dest) });
  },
  live(token) { return !!token && token === this.token && token === getAccessToken(); },
  onGuideAwarded() {
    if (!this.live(this.token)) return;
    if (this.data.busy) this.refreshAfterAction = true;
    else this.reload();
  },
  async reload() {
    if (this.data.previewExpired) return;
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
  display({ wallet, cashThemes = [], themeCatalog }, signGain = 0, taskGainId = "") {
    clearTimeout(this.taskReset);
    const { view, historyFilter } = this.data;
    if (this.visit && ["tasks", "center", "detail", "prop-detail"].includes(view) && wallet.tasks?.resetIn > 0) {
      // Use the server's remaining seconds even if the device clock is wrong.
      this.taskReset = setTimeout(() => {
        if (!this.visit || !this.live(this.token)) return;
        this.closeTaskDialog();
        if (this.data.busy) this.refreshAfterAction = true;
        else this.reload();
      }, wallet.tasks.resetIn * 1000);
    }
    const pay = !this.data.themePreview && supportsPay();
    const days = [20,20,20,20,20,20,60].map((value, i) => ({
      value, done: i < wallet.days, today: i === wallet.days - Number(wallet.signed),
    }));
    const history = wallet.history.map(h => ({
      ...h,
      label: h.propKind ? props.ledger(h) : h.source === "admin" ? (h.delta < 0 ? "管理员扣除" : "管理员充值")
        : h.source === "match-three-card" ? "炸金花积分赛" : h.source === "match-holdem" ? "德州扑克积分赛"
        : h.source === "match-sichuan" ? "四川麻将积分赛"
        : h.source === "match-sangong" ? "比三公积分赛"
        : h.source === "match-joker" ? "小丑牌积分赛"
        : h.source === "task" ? h.taskLabel || "积分任务"
        : h.source === "share-new" ? "邀请新用户"
        : h.source === "share-existing" ? "邀请老用户"
        : h.source === "rewarded-ad" ? "看广告领积分"
        : h.source === "add-guide" ? "添加到「我的小程序」"
        : h.theme ? "兑换 · " + (ids.includes(h.theme) ? themeCard(h.theme).title : "外观主题") : "每日签到奖励",
    }));
    this.hasThemeCatalog = themeCatalog != null;
    if (!this.data.themePreview && this.hasThemeCatalog) syncThemeCatalog(themeCatalog);
    const state = getThemeState();
    const offers = this.draft?.items || normalizedThemeItems(themeCatalog);
    this.items = offers.map(({ id, enabled, price }) => {
      const t = themeCard(id);
      return { ...t, enabled, price, coverSrc: "theme-covers/" + id + ".jpg",
        cash: enabled && price > 0 && !t.isRole && pay && cashThemes.includes(id),
        owned: wallet.owned.includes(id), active: !state.trialId && state.userChoice === id };
    });
    const item = this.items.find(t => t.id === this.id && (t.enabled || t.owned)) || null;
    if (item) this.syncTheme(state);
    const tasks = ["tasks", "center"].includes(view) ? taskView(wallet.tasks) : null;
    const ad = syncAd(this, wallet, tasks);
    if (view === "history") this.history = history;
    this.setData({ error: "", days, history: historyRows(history, historyFilter), recent: history.slice(0,2),
      wallet, item, tasks, ad, earnLabel: earnLabel(wallet),
      prop: ownedProp(this.data.prop, wallet),
      expanded: wallet.signed && !signGain && this.data.expanded,
      signGain, taskGainId, signBalance: wallet.balance - signGain,
      method: item && item.cash ? this.data.method : "points" });
    this.filter();
  },
  toggleDays() {
    if (this.data.wallet?.signed && !this.data.signGain) this.setData({ expanded: !this.data.expanded });
  },
  filterHistory(e) {
    const historyFilter = e.currentTarget.dataset.id;
    if (!this.history || !["all", "income", "expense"].includes(historyFilter)) return;
    this.setData({ historyFilter, history: historyRows(this.history, historyFilter) });
  },
  filter(event) {
    const category = event ? event.currentTarget.dataset.id : this.data.category;
    if (this.data.themePreview && category === "props") return toast("本次仅预览主题，互动道具保持原样");
    // 道具页的分类栏吸顶。从长列表切回主题时让分类栏仍可见。
    if (this.data.category === "props" && category !== "props") wx.pageScrollTo?.({ scrollTop:0, duration:0 });
    const list = this.items.filter(t => this.data.view === "owned" ? t.owned :
      t.enabled && (category === "roles" ? t.isRole : category === "festival" && !t.isRole));
    const focusId = this.focus || "";
    this.focus = "";
    if (focusId && !list.some(t => t.id === focusId)) toast("「" + themeCard(focusId).title + "」已下架，商城不再展示");
    this.setData({ list, category, focusId }, () => {
      if (!focusId || !wx.createSelectorQuery || !wx.getWindowInfo) return;
      const height = wx.getWindowInfo().windowHeight;
      wx.createSelectorQuery().in(this).select("#theme-" + focusId).boundingClientRect(rect => {
        if (!rect || !this.visit || this.data.focusId !== focusId || rect.bottom <= height - 24) return;
        wx.pageScrollTo({ scrollTop: Math.max(0, rect.top - (height - rect.height) / 2), duration: 0 });
      }).exec();
    });
    if (this.data.themePreview) return;
    if (this.data.view === "owned" && !this.data.wallet.ownedProps?.length) {
      this.setData({ propList:[], propError:"", propLoaded:true });
    } else if (category === "props" || this.propId || this.data.view === "owned") this.loadProps();
  },
  async loadProps() {
    const token = this.token, seq = this.loadSeq = (this.loadSeq || 0)+1;
    try {
      const cat = await props.catalog();
      if (!this.live(token) || seq !== this.loadSeq) return;
      const list = props.choices(cat,true).map(p => ownedProp(p, this.data.wallet));
      const selected = list.find(p => p.id === this.propId);
      const owned = (this.data.wallet.ownedProps || []).map(id=>list.find(p=>p.id===id) ||
        { ...props.item(id), owned:true, disabled:true }).filter(p=>p.name);
      this.setData({ propList:this.data.view === "owned" ? owned : list, prop:selected || null,
        propError:selected || !this.propId ? "" : "道具已下架", propLoaded:true });
    } catch (_) {
      if (this.live(token) && seq === this.loadSeq) this.setData({ propError:"加载失败，点此重试" });
    }
  },
  openProp(e) { if (!this.data.themePreview && !e.currentTarget.dataset.disabled) open("prop-detail&id="+e.currentTarget.dataset.id); },
  previewProp() {
    if (this.data.showingProp || !this.data.prop) return;
    const sound = this.propAudio || (this.propAudio = new props.PropAudio());
    this.setData({ showingProp:{
      started:Date.now(),trial:true,full:props.getInteractionPreferences().motion==="full",
      people:[{name:"我",presetKey:defaultAvatarKey(0)},{name:"好友",presetKey:defaultAvatarKey(1)}],
      p:this.data.prop,
    } });
    const p = this.data.prop;
    const play = () => sound.play(props.soundFor(p),()=>this.visit && this.data.showingProp ? .75 : 0);
    if (p.art < 60) play();
    else if (this.data.showingProp.full) this.propSoundTimer = setTimeout(play,655);
    this.previewTimer = setTimeout(()=>this.setData({ showingProp:false }),2310);
  },
  unlockProp() {
    const {prop:p,wallet} = this.data;
    if (!p?.locked) return;
    if (wallet.balance < p.unlockPrice) return this.earnPoints();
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
  openAtelier({ currentTarget: { dataset: { view } } }) {
    const { canOpenFeatureEntry } = require("../../utils/feature-entries");
    if (!canOpenFeatureEntry(this.data.atelierEntry) || this.data.themePreview) return;
    if (!["mall", "tools", "closet", "games"].includes(view)) return;
    if (["games", "tools"].includes(view) && !canOpenFeatureEntry(this.data.extrasEntry)) return;
    navigateTo(wx, { url: "/packages/atelier/index?from=points&view=" + view });
  },
  openStore() { if (!this.data.themePreview) open("store"); },
  openPropStore() {
    if (this.data.themePreview) return;
    const stack = getCurrentPages();
    const prev = stack[stack.length - 2];
    if (prev?.route === page.slice(1) && prev.data.view === "store" && prev.data.category === "props") {
      return wx.navigateBack();
    }
    open("store&category=props");
  },
  openTasks() { if (this.data.wallet?.tasks) open("tasks"); },
  earnPoints() {
    const { wallet, busy } = this.data;
    if (this.data.themePreview || !wallet || busy || !this.live(this.token)) return;
    if (canClaimAll(wallet.tasks)) return this.quickClaim();
    if (!wallet.signed) return this.sign();
    return wallet.tasks ? this.openTasks() : this.showRules();
  },
  quickClaim() {
    const { wallet, signGain } = this.data;
    if (signGain || !canClaimAll(wallet?.tasks)) return;
    return this.claimTasks("all");
  },
  watchRewardedAd() {
    if (!this.data.busy) stopSignEffect(this);
    return watchAd(this, call);
  },
  taskTap(e) {
    const { wallet, busy, view } = this.data;
    if (view !== "tasks" || !wallet?.tasks || busy || !this.live(this.token)) return;
    const id = e.currentTarget.dataset.id;
    const task = wallet.tasks.items.find(t => t.id === id);
    if (id !== "all" && !task?.claimable) {
      if (task && !task.weekly && !task.claimed && this.data.tasks.remaining) {
        this.pickTaskGame(id === "variety");
      }
      return;
    }
    return this.claimTasks(id);
  },
  claimTasks(id) {
    const { day, batch } = this.data.wallet.tasks;
    const ids = id === "all" ? batch : [id];
    if (!ids?.length || this.data.busy || !this.live(this.token)) return;
    const visit = this.visit;
    stopSignEffect(this);
    return this.run(async token => {
      const data = await call(token, "/tasks/claim", { day, ids });
      if (!this.live(token)) return;
      this.showTaskGain(data, data.taskReward, id, token, visit);
    }, "claim");
  },
  showTaskGain(data, gain, id, token, visit) {
    const visible = visit && visit === this.visit;
    // Only the tasks page has a task flight origin. A quick claim must not stamp today's tile.
    const animate = visible && this.data.view === "tasks" && gain > 0 && wx.createSelectorQuery && wx.nextTick && shouldCelebrate();
    this.display(data, animate ? gain : 0, animate ? id : "");
    const notify = () => toast(gain > 0 ? "领取成功，+" + gain + " 积分" : "奖励已领取");
    if (animate) startSignEffect(this, token, notify, "#task-" + id);
    else if (visible) notify();
  },
  openHistory() { open("history"); },
  openOwned() {
    if (!this.data.themePreview) return open("owned");
    if (this.live(this.token)) previewThemeStore(this.draft.items, "", "owned");
  },
  openItem(e) {
    const id = e.currentTarget.dataset.id;
    if (!this.data.list.some(t => t.id === id)) return;
    if (!this.data.themePreview) return open("detail&id=" + id);
    if (this.live(this.token)) previewThemeStore(this.draft.items, id, "detail");
  },
  showHeld() {
    const held = this.data.wallet?.held;
    if (!held) return;
    wx.showModal({ title: "积分赛锁定", showCancel: false, confirmText: "知道了",
      content: "进行中的积分赛已锁定 " + held + " 积分，暂时不能用于兑换。请返回原房间完成比赛，结算后按净输赢更新可用积分。" });
  },
  showRules() {
    wx.showModal({ title: "签到规则", showCancel: false,
      content: "每天北京时间 0 点刷新。每轮前 6 天各领 20 积分，第 7 天领 60 积分，漏签保留进度。积分长期有效，可参加好友积分赛。每款主题单独永久解锁。" });
  },
  preview() {
    this.stopDraftTrial?.();
    this.stopDraftTrial = null;
    this.setData({ zoomed: !this.data.zoomed, previewSeconds: 0 });
  },
  tryTheme() {
    const { busy, item, trying, admin } = this.data;
    if (!this.live(this.token) || busy || !item?.enabled || item.owned) return;
    // 草稿只在大图里倒计时，不能改变管理员自己的主题或当前试用。
    if (this.data.themePreview) {
      this.stopDraftTrial?.();
      this.stopDraftTrial = watchTrialSeconds(Date.now() + 60000, previewSeconds => {
        this.setData({ zoomed: previewSeconds > 0, previewSeconds });
      });
      return;
    }
    if (admin) return this.run(token => this.apply(token));
    if (trying) return;
    tryOnHome(item.id);
  },
  selectMethod(e) {
    if (this.data.busy) return;
    const method = e.currentTarget.dataset.id;
    if (method === "points" || (method === "cash" && this.data.item?.cash)) this.setData({ method });
  },
  async run(work, action) {
    const token = this.token;
    if (this.data.themePreview || !this.live(token) || this.data.busy) return;
    this.sequence++;
    this.setData({ busy: true, claiming: action === "claim" });
    try { await work(token); }
    catch (e) {
      if (!this.live(token)) return;
      toast(e.code === "theme_price_changed" ? "主题价格已变化，请重新确认" :
        e.code === "theme_disabled" ? "该主题已下架" : e.message || "操作失败，请稍后再试");
      await this.reload();
    } finally {
      if (this.live(token)) {
        this.setData({ busy: false, claiming: false });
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
    if (this.data.themePreview || !item || !wallet) return;
    if (item.owned) return this.run(token => this.apply(token));
    if (!item.enabled) return;
    const cash = method === "cash";
    if (cash && (!item.cash || item.isRole || !supportsPay())) return;
    if (!cash && wallet.balance < item.price) return this.earnPoints();
    return this.run(async token => {
      const title = cash ? "确认购买" : item.price ? "确认兑换" : "免费领取";
      const cost = cash ? "微信支付 ¥0.10" : !item.price ? "不扣积分" :
        "使用 " + item.price + " 积分，剩余 " + (wallet.balance - item.price) + " 积分";
      if (!await prompt(title, cost + "。永久解锁「" + item.title + "」。", cash ? "去支付" : title) || !this.live(token)) return;
      if (cash) {
        if (!await this.pay(token, item.id)) return;
        await this.reload();
      } else {
        const data = { theme: item.id };
        if (this.hasThemeCatalog) data.expectedPrice = item.price;
        const result = await call(token, "/redeem", data);
        if (this.live(token)) this.display(result);
      }
      if (!this.live(token) || !this.data.wallet || !this.data.item?.owned) return;
      await refreshServerTheme();
      if (this.live(token) && await prompt("已永久解锁", "已加入我的权益，立即使用「" + item.title + "」？", "立即使用")) await this.apply(token);
    });
  },
  async pay(token, theme) {
    if (this.data.themePreview) return false;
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
    if (this.data.themePreview || !this.live(token)) return;
    await refreshServerTheme();
    if (!this.live(token)) return;
    if (setUserThemeChoice(this.id) !== this.id) { toast("暂时无法切换，请刷新权益"); await this.reload(); return; }
    this.syncTheme(getThemeState());
    toast("主题已使用");
  },
}));
