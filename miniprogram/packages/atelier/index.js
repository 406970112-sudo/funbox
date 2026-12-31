const { withTemplate } = require("../../utils/template-host");
const { navigateTo } = require("../../utils/page-entry");
const { getAccessToken, clearSession, getStoredUser } = require("../../utils/auth");
const { onFeatureSnapshot, validateConfirmedEntry } = require("../../utils/feature-entries");
const { reduceMotionEnabled } = require("../../utils/ui-motion");
const { profileAvatar, initialOf } = require("../../utils/profile-avatar");
const { request } = require("../../utils/request");
const { API, ROOT, chinaTime } = require("../../utils/meetup-entry");
const atelier = require("../../utils/atelier");
const catalog = require("./catalog");
const { groups, wishes, inventory, wardrobe, collection, detail } = require("./inventory");
const { report, ranges, drilldown } = require("./reports");
const { previewActions, usageURL, tableOrigin } = require("./preview");

const route = "/packages/atelier/index";
const titles = {
  mall: "个性装扮", closet: "我的装扮", album: "收藏图鉴", season: "新春限定", detail: "装扮详情",
  games: "游戏装扮", tools: "工具权益", themes: "房间主题", gifts: "全桌礼物", social: "好友赠礼", stats: "积分运营统计",
};
const errors = {
  points_insufficient: "积分不足，请先完成积分任务",
  atelier_price_changed: "价格已更新，请重新确认",
  atelier_invalid: "商品或使用场次不可用，请重新选择",
  atelier_forbidden: "暂时无法使用此权益", atelier_owned: "该权益已拥有，无需重复兑换",
  atelier_expired: "已过兑换期限", atelier_request_reused: "本次请求已处理，请刷新",
  mini_feature_restricted: "该入口暂未开放", mini_feature_maintenance: "功能维护中，请稍后再试",
  rate_limited: "操作频繁，请稍后再试",
};
const toast = title => wx.showToast({ title, icon: "none" });
const params = options => Object.keys(options).filter(k => options[k] !== "" && options[k] != null)
  .map(k => k + "=" + encodeURIComponent(options[k])).join("&");
const get = e => e.currentTarget.dataset;
function person(user) {
  const name = user.displayName || "功能盒用户";
  return { id: user.id, name, initial: initialOf(name), ...profileAvatar(user) };
}

function target(query) {
  let view = Object.prototype.hasOwnProperty.call(titles, query.view) ? query.view : "mall";
  const product = catalog.find(p => p.id === query.id);
  let id = "";
  if (view === "social") {
    id = product?.group === "look" && product.id !== "set" ? product.id : "gift-friend";
  } else if (view !== "stats" && product && !["mall", "closet", "album", "season"].includes(view)) {
    view = product.group === "social" ? "social" : "detail";
    id = product.id;
  } else if (view === "detail") view = "mall";
  const group = groups.some(g => g.id === query.group) ? query.group : "all";
  const year = new Date(Date.now() + 8 * 3600000).getUTCFullYear();
  return {
    view, id, group, category: query.category || "all", ownedOnly: query.owned === "1",
    years: [year, year - 1], year: Number(query.year) === year - 1 ? year - 1 : year,
    meetupId: /^[a-f\d-]{36}$/i.test(query.meetupId || "") ? query.meetupId : "",
  };
}

function access(placement, data) {
  const product = catalog.find(p => p.id === data.id);
  const type = product?.group || data.view;
  const status = (id, from) => validateConfirmedEntry(getAccessToken(), { id, placement: from, requiresLogin: true });
  const room = status("points-room", placement === "three-card" ? placement : "points");
  const extras = status("points-extras", "points");
  let gate = "visible";
  if (type === "stats") gate = placement === "workbench" ? status("points-stats", "workbench") : "hidden";
  if (["games", "tools", "pass"].includes(type)) gate = extras;
  if (["themes", "gifts", "social"].includes(type) || product?.key === "poster") gate = room === "visible" ? gate : room;
  return { gate, roomOpen: room === "visible", extrasOpen: extras === "visible" };
}

function invitations(rows) {
  return (rows || []).filter(m => m.selfId && m.selfId === m.members?.[0]?.id).map(m => ({
    id: m.id, title: m.title, time: chinaTime(m.startsAt).label, place: m.place || "地点待定", capacity: m.capacity,
    members: m.members.map(p => p.name), names: m.members.map(p => p.name).join("、"), open: m.status === "open" && Date.parse(m.startsAt) > Date.now() - 86400000, note: m.note || "",
  })).sort((a, b) => Number(b.open) - Number(a.open));
}

const cleared = {
  ready: false, busy: false, focus: null, modal: "", sheet: "", report: null, order: null, me: null,
  board: null, previewError: false, received: null, recipient: "", search: "", artReady: false, artError: false, uncertain: false,
  list: [], inbox: [], people: [], choices: [], rooms: [], selected: null, meetup: null, annual: null,
  slots: {}, album: [], passes: [], members: [], siblings: [], set: null, balance: null, breakdown: null,
};
Page(withTemplate("points-atelier", {
  ...previewActions,
  data: {
    ...cleared, view: "mall", error: "", groups, group: "all", savedOnly: false, collectedOnly: false,
    period: 0, renew: false, scene: false, step: 0, chat: 0, motion: false, voicing: false,
    editions: ["荣誉殿堂", "千里江山", "上元灯火", "星河天马"],
    wishes, wish: wishes[0], inboxOnly: false, ranges, days: 7, channel: "outgoing",
    expanded: false, chats: ["好牌！", "今晚一起玩吧！", "谢谢大家陪我玩，下一局还一起吗？"],
  },
  onLoad(query) {
    this.setData(target(query));
  },
  onShow() {
    this.visit = { token: getAccessToken() };
    if (!this.visit.token) return this.redirectToAuth();
    // A submitted gift may be charged even if the page was hidden before its response.
    if (this.orderSession !== this.visit.token) {
      this.orderSession = this.visit.token;
      this.unresolvedOrders = new Map();
    }
    this.stopWatch?.();
    this.stopWatch = onFeatureSnapshot(() => {
      if (!this.live(this.visit)) return;
      const policy = access(this._tplPlacement, this.data);
      if (policy.gate !== "visible") this.blocked(policy.gate);
      else if (this.denied || policy.roomOpen !== this.data.roomOpen || policy.extrasOpen !== this.data.extrasOpen) {
        this.reload();
      }
    });
    return this.reload();
  },
  onAccessRevoked() {
    this.stopWatch?.();
    this.stopVoice();
    clearTimeout(this.expiry);
    this.visit = null;
    this.snapshot = this.stats = this.pendingOrder = null;
    this.setData(cleared);
  },
  onHide() {
    this.visit = null;
    this.stopWatch?.();
    clearTimeout(this.expiry);
    this.stopVoice();
    this.snapshot = this.stats = this.pendingOrder = null;
    this.setData(cleared);
  },
  async onPullDownRefresh() {
    try { await this.reload(); } finally { wx.stopPullDownRefresh(); }
  },
  live(visit) {
    return !!visit && visit === this.visit && visit.token === getAccessToken() && this.data.tplReady;
  },
  redirectToAuth() {
    const options = this._tplOptions || {};
    const path = route + "?" + params({ view: options.view, id: options.id, from: this._tplPlacement, meetupId: options.meetupId });
    wx.redirectTo({ url: "/pages/auth/index?mode=login&returnTo=" + encodeURIComponent(path) });
  },
  blocked(gate) {
    this.denied = true;
    this.sequence++;
    this.stopVoice();
    this.snapshot = this.stats = this.pendingOrder = null;
    this.setData({ ...cleared, error: gate === "maintenance" ? errors.mini_feature_maintenance :
      gate === "hidden" ? errors.mini_feature_restricted : "暂时无法确认权限，请重试" });
  },
  failed(error, fallback) {
    if (error.statusCode === 401) {
      this.onAccessRevoked();
      clearSession();
      return this.redirectToAuth();
    }
    this.setData({ ...cleared, error: errors[error.code] || fallback });
  },
  async reload() {
    const visit = this.visit;
    if (!this.live(visit) || this.data.busy) return;
    const sequence = this.sequence = (this.sequence || 0) + 1;
    const current = () => this.live(visit) && sequence === this.sequence;
    const policy = access(this._tplPlacement, this.data);
    if (policy.gate !== "visible") return this.blocked(policy.gate);
    this.denied = false;
    this.stopVoice();
    this.pendingOrder = null;
    clearTimeout(this.expiry);
    const { view, id, year, days } = this.data;
    const product = catalog.find(p => p.id === id);
    wx.setNavigationBarTitle({ title: view === "mall" ? this.data.tpl.sections.heading.title : titles[view] });
    this.setData({ ...policy, error: "", artReady: false, artError: false, previewError: false, ready: false,
      modal: "", sheet: "", order: null, uncertain: false, annual: null, received: null, board: null });
    try {
      if (view === "stats") {
        const stats = await atelier.stats({ days });
        if (!current()) return;
        this.stats = stats;
        return this.setData({ report: report(stats), ready: true, expanded: false });
      }
      const scope = {};
      const context = { motion: !reduceMotionEnabled(), me: person(getStoredUser() || {}), tableReturn: !!tableOrigin() };
      if (product?.key === "meetup") {
        const result = await request({ path: API, bearerToken: visit.token }).catch(err => {
          if (err.statusCode === 403 || err.code === "mini_feature_maintenance") return { meetups: [] };
          throw err;
        });
        if (!current()) return;
        const rooms = invitations(result.meetups);
        const meetup = rooms.find(m => m.id === this.data.meetupId) || (!this.data.meetupId && rooms.find(m => m.open));
        Object.assign(context, { rooms, meetup: meetup || null, meetupId: meetup?.id || "" });
        if (meetup) scope.meetupId = meetup.id;
      }
      if (product?.key === "year" || view === "tools") scope.year = year;
      if (view === "social") {
        const roster = await atelier.friends().catch(err => {
          if (err.statusCode === 401) throw err;
          return null;
        });
        if (!current()) return;
        const people = (roster?.friends || []).map(f => person(f.user || f)).filter(u => u.id && u.id !== context.me.id);
        const selected = people.find(p => p.id === this.data.recipient) || null;
        Object.assign(context, { people, choices: people, search: "", selected, recipient: selected?.id || "", peopleError: !roster });
      }
      const state = await atelier.state(scope);
      if (!current()) return;
      this.scope = scope;
      this.setData(context);
      this.update(state);
    } catch (err) {
      if (current()) this.failed(err, "暂时无法获取数据，请稍后重试");
    }
  },
  update(state) {
    if (state) {
      this.snapshot = state;
      this.offset = (state.now || Date.now()) - Date.now();
    }
    if (!this.snapshot) return;
    const now = Date.now() + this.offset;
    const model = inventory(this.snapshot, now);
    const { view } = this.data;
    const table = model.all.find(p => p.group === "themes" || p.group === "gifts");
    const patch = { ready: true, balance: this.snapshot.balance, tableUnavailable: !!table?.unavailable,
      tableTarget: table?.targetPlacement || "discover" };
    if (view === "detail" || view === "social") {
      const selection = detail(this.data, model, now);
      if (!selection) return this.failed({}, "该商品暂未上架");
      Object.assign(patch, selection);
      if (view === "detail") wx.setNavigationBarTitle({ title: selection.focus.name });
      else {
        patch.inbox = (this.snapshot.gifts || []).map((g, index) => ({
          ...g, index, item: model.all.find(p => p.id === g.id) || null, date: chinaTime(g.createdAt).label,
        }));
      }
    } else if (["closet", "mall", "season", "album"].includes(view)) {
      Object.assign(patch, wardrobe(this.data, model));
    } else {
      Object.assign(patch, collection(this.data, model, this.data.roomOpen));
    }
    this.setData(patch);
    clearTimeout(this.expiry);
    if (model.nextExpiry) this.expiry = setTimeout(() => {
      if (!this.data.busy && this.live(this.visit)) {
        this.close();
        this.update();
      }
    }, Math.min(model.nextExpiry - now + 100, 2147483647));
    this.expiry?.unref?.();
  },
  change(e) {
    if (this.data.busy || !this.data.ready || this.data.modal) return;
    const { field, value } = get(e);
    if (field === "period" && this.data.focus?.terms[value]) this.setData({ period: Number(value) });
    else if (field === "group" && groups.some(g => g.id === value)) this.setData({ group: value });
    else if (field === "category") this.setData({ category: value });
    else if (field === "inboxOnly") {
      const inboxOnly = String(value) === "1";
      if (inboxOnly === this.data.inboxOnly) return;
      // Switching tabs destroys the sending canvas. Wait for the new one before allowing a gift.
      this.setData({ inboxOnly, artReady: false, artError: false });
    } else if (["savedOnly", "collectedOnly", "ownedOnly", "renew"].includes(field)) {
      this.setData({ [field]: value == null ? !this.data[field] : value === "1", group: "all", category: "all" });
    } else if (field === "view" && ["games", "tools", "themes", "gifts"].includes(value)) {
      this.setData({ view: value, category: "all" });
      return this.reload();
    } else if (field === "id" && this.data.siblings.some(p => p.id === value)) {
      // Keep stage numbers unique for callbacks from the previous preview.
      this.setData({ id: value, renew: false, period: 0 });
      return this.reload();
    } else if (field === "meetupId" && this.data.rooms.some(m => m.id === value)) {
      this.setData({ meetupId: value });
      return this.reload();
    } else if (field === "year" && this.data.years.includes(+value)) {
      this.setData({ year: +value });
      return this.reload();
    } else return;
    this.update();
  },
  open(url) {
    const visit = this.visit;
    if (!url || !this.data.ready || this.data.busy || !this.live(visit) || visit.opening) return;
    visit.opening = true;
    const options = { url, fail: () => { visit.opening = false; } };
    if (typeof getCurrentPages === "function" && getCurrentPages().length >= 9) return wx.redirectTo(options);
    return navigateTo(wx, options);
  },
  nav(e) {
    const { view, id, group, category } = get(e);
    if (this.data.modal && !["success", "received"].includes(this.data.modal)) return;
    if (!Object.prototype.hasOwnProperty.call(titles, view)) return;
    const { meetupId, year } = this.data;
    this.open(route + "?" + params({ view, id, group, category, from: this._tplPlacement, meetupId, year }));
  },
  tasks() { this.open("/packages/points/index?view=tasks"); },
  openUsage() { if (this.data.focus) this.open(usageURL(this.data.focus)); },
  createMeetup() {
    const { focus } = this.data;
    if (focus && !focus.unavailable) this.open(ROOT + "/create/index?from=" + focus.targetPlacement);
  },
  openTable() {
    const { focus } = this.data;
    const origin = tableOrigin();
    const choose = focus?.group === "themes" ? "selectAtelierTheme" : focus?.group === "gifts" ? "selectAtelierGift" : "";
    if (choose && focus.unavailable) return toast("对应功能暂未开放");
    if (origin) {
      if (choose && origin.page[choose]) origin.page[choose](focus.group === "themes" ? +focus.code : focus.id);
      return wx.navigateBack({ delta: origin.delta });
    }
    const query = choose === "selectAtelierTheme" ? "&themeId=" + focus.code :
      choose === "selectAtelierGift" ? "&giftId=" + focus.id : "";
    if (this.data.tableUnavailable || focus?.unavailable) return toast("对应功能暂未开放");
    this.open("/packages/three-card/table/index?from=" + this.data.tableTarget + query);
  },
  search(e) {
    if (!this.canSelectGift()) return;
    const search = e.detail.value;
    const query = search.trim().toLowerCase();
    const choices = this.data.people.filter(p => p.name.toLowerCase().includes(query));
    const selected = choices.find(p => p.id === this.data.recipient) || null;
    this.setData({ search, choices, selected, recipient: selected?.id || "" });
  },
  canSelectGift() {
    const { ready, busy, view, inboxOnly, modal } = this.data;
    return ready && !busy && view === "social" && !inboxOnly && !modal;
  },
  select(e) {
    if (!this.canSelectGift()) return;
    const { id, wish } = get(e);
    const friend = this.data.choices.find(p => p.id === id);
    if (friend) this.setData({ recipient: id, selected: friend });
    if (wishes.includes(wish)) this.setData({ wish });
  },
  async mutate(method, payload, success) {
    const visit = this.visit;
    if (!this.live(visit) || this.data.busy || !this.data.ready) return;
    const { gate } = access(this._tplPlacement, this.data);
    if (gate !== "visible") return this.blocked(gate);
    const sequence = ++this.sequence;
    const current = () => this.live(visit) && sequence === this.sequence;
    const key = method === "buy" && JSON.stringify(this.data.order);
    if (key) this.unresolvedOrders.set(key, payload.requestId);
    this.setData({ busy: true });
    try {
      const result = await atelier[method](payload);
      if (!current()) return;
      if (key) this.unresolvedOrders.delete(key);
      this.pendingOrder = null;
      this.setData({ busy: false, renew: false, uncertain: false, order: null, modal: "" });
      this.update(result);
      if (this.data.ready) success();
    } catch (err) {
      if (!current()) return;
      this.setData({ busy: false });
      if (err.statusCode === 401) return this.failed(err);
      // A timeout can arrive after the debit. Retrying the same order must reuse its request ID.
      if (method === "buy" && !errors[err.code] && (!err.statusCode || err.statusCode >= 500)) {
        this.setData({ uncertain: true });
        return;
      }
      if (key) this.unresolvedOrders.delete(key);
      toast(errors[err.code] || "未完成操作，请刷新重试");
      return this.reload();
    }
  },
  save() {
    const { focus } = this.data;
    if (!focus || this.data.modal) return;
    return this.mutate("favorite", { id: focus.id, saved: !focus.saved },
      () => toast(focus.saved ? "已取消收藏" : "已加入我的收藏"));
  },
  equip() {
    const { focus } = this.data;
    if (this.data.modal && this.data.modal !== "success") return;
    if (!focus?.valid || (focus.unavailable && !focus.active)) return;
    return this.mutate("equip", { id: focus.id, remove: focus.active }, () => toast(focus.active ? "已恢复默认" : "已使用"));
  },
  clear() {
    const visit = this.visit;
    if (!this.live(visit) || visit.clearing || this.data.busy || !this.data.ready || !this.data.wearingCount) return;
    visit.clearing = true;
    wx.showModal({ title: "恢复默认装扮？", content: "将卸下当前个人装扮，已兑换的权益仍保留。", confirmText: "全部卸下",
      confirmColor: "#2459ed", fail: () => { visit.clearing = false; }, success: result => {
        visit.clearing = false;
        if (result.confirm && this.live(visit)) this.mutate("equip", { id: "all", remove: true }, () => toast("已恢复默认"));
      } });
  },
  action() {
    const { focus: p, showOwned, view, balance, price, term, selected, wish, meetup, busy, ready } = this.data;
    if (!p || busy || !ready || this.data.modal || this.data.inboxOnly) return;
    const giving = view === "social";
    if (p.unavailable) return toast("对应功能暂未开放，可免费预览");
    if (["themes", "gifts"].includes(p.group) || p.key === "poster") return this.openTable();
    if (!giving && showOwned) {
      if (p.group === "pass") return this.open(route + "?view=mall&from=" + this._tplPlacement);
      if (p.unit) return this.play();
      return this.equip();
    }
    if (giving && !selected) return toast("请先选择收礼好友");
    if (p.key === "meetup" && !meetup?.open) return this.createMeetup();
    if (p.ended) return toast("本期兑换已结束");
    if (price > balance) return this.tasks();
    if (!this.data.artReady) return toast(this.data.artError ? "预览加载失败，请重试" : "正在加载预览，请稍候");
    const order = { id: p.id, expectedPrice: price, days: term.days, ...this.scope };
    if (giving) Object.assign(order, { recipientId: selected.id, wish });
    const retry = this.unresolvedOrders.get(JSON.stringify(order));
    this.pendingOrder = { ...order, requestId: retry || atelier.requestId() };
    this.setData({ modal: "confirm", uncertain: !!retry, order });
  },
  confirm() {
    if (this.data.modal !== "confirm" || !this.pendingOrder) return;
    if ((!this.data.artReady || this.data.focus?.unavailable) && !this.data.uncertain) {
      this.close();
      return toast("请先加载预览，再确认兑换");
    }
    const { view, focus } = this.data;
    return this.mutate("buy", this.pendingOrder, () => {
      if (view === "social") return this.setData({ modal: "sent", step: this.data.step + 1 });
      if (focus.unit) return this.play();
      this.setData({ modal: "success" });
    });
  },
  close() {
    if (this.data.busy) return;
    const refresh = this.data.uncertain && this.data.modal === "confirm";
    this.stopVoice();
    this.pendingOrder = null;
    this.setData({ modal: "", order: null, uncertain: false, annual: null, received: null, board: null, previewError: false, sheet: "", breakdown: null });
    if (refresh) return this.reload();
  },
  chooseRange(e) {
    const days = Number(get(e).days);
    if (!ranges.some(range => range.days === days) || days === this.data.days) return;
    this.setData({ days });
    return this.reload();
  },
  chooseChannel(e) { this.setData({ channel: get(e).id }); },
  moreSales() { this.setData({ expanded: !this.data.expanded }); },
  openSheet(e) {
    const { sheet, id, group } = get(e);
    if (sheet !== "detail") return this.setData({ sheet });
    const breakdown = drilldown(this.stats, group, id);
    if (breakdown) this.setData({ sheet, breakdown });
  },
  onShareAppMessage() {
    const { meetup, focus } = this.data;
    if (focus?.key === "meetup" && focus.owned && meetup?.open) {
      return { title: meetup.title + " · " + meetup.time, path: ROOT + "/detail/index?id=" + meetup.id + "&from=discover" };
    }
    return { title: "你的功能盒", path: "/pages/index/index" };
  },
  noop() {},
}));
