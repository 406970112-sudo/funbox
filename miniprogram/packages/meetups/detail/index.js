const { onFeatureSnapshot } = require("../../../utils/feature-entries");
const schedule = require("../../../utils/meetup-calendar");
const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const { ROOT, themedPage, display, api, errorText, toast } = require("../shared");
const { getAccessToken } = require("../../../utils/auth");

const editions = [
  { id: "tool-meetup", title: "雪日牌约" },
  { id: "tool-meetup-picnic", title: "草地野餐会" },
];

function canOrder(m) {
  return m.isHost && m.open && Date.parse(m.startsAt) > Date.now() - 86400000;
}

function detail(result) {
  const m = display(result);
  return { ...m, invitationOpen: canOrder(m) };
}

Page(withTemplate("meetups.detail", themedPage({
  data: { appointment: null, m: null, busy: false, error: "", panel: "", selected: [], count: 0, editions },
  onLoad(options) {
    this.id = /^[a-f\d-]{36}$/i.test(options.id || "") ? options.id : "";
    this.created = options.created === "1";
  },
  openInvitation({ currentTarget: { dataset } }) {
    const { atelierAvailable, atelierSkin, atelierInvitations, m } = this.data;
    const id = dataset.item;
    if (!atelierAvailable || !this.id || !m?.isHost || m.id !== this.id || !editions.some(e => e.id === id)) return;
    if (!this.owner || this.owner !== getAccessToken()) return;
    const owned = atelierSkin === id || atelierInvitations?.[id];
    if (!owned && !canOrder(m)) return;
    if (owned && atelierSkin !== id) this.setData({ atelierSkin: id });
    navigateTo(wx, {
      url: "/packages/atelier/index?from=points&view=detail&id=" + id + "&meetupId=" + encodeURIComponent(this.id),
    });
  },
  onShow() {
    if (this.owner !== getAccessToken()) {
      this.owner = getAccessToken();
      this.onAccessRevoked();
    }
    this.stopAccess?.();
    const updateCalendar = () => {
      if (!this.visible) return;
      const enabled = schedule.enabled(this.owner);
      if (this.calendarEnabled === enabled) return;
      this.calendarEnabled = enabled;
      if (!enabled) this.setData({ appointment: null });
      else if (this.data.m) this.refreshSchedule();
    };
    this.stopAccess = onFeatureSnapshot(updateCalendar);
    updateCalendar();
    this.load();
  },
  onAccessRevoked() {
    this.sequence = (this.sequence || 0) + 1;
    this.setData({ appointment: null, m: null, panel: "", error: "", count: 0, selected: [], busy: false });
  },
  onHide() {
    this.stopAccess?.();
    if (this.data.busy) this.setData({ busy: false });
  },
  refreshSchedule() {
    const { m } = this.data;
    const appointment = m && schedule.sync(this.owner, [m])[0];
    this.setData({ appointment: appointment || null });
  },
  editSchedule({ currentTarget }) {
    const visit = this.visit;
    const row = this.data.appointment;
    const live = () => this.visible && visit === this.visit && this.owner === getAccessToken() &&
      !this.data.busy && !this.data.error && this.data.appointment?.selfId === row.selfId;
    schedule.edit(row, currentTarget.dataset.action, live, saved => saved ? this.refreshSchedule() : this.load());
  },
  viewCalendar() {
    const { m, appointment } = this.data;
    if (!m || !appointment?.saved || !schedule.enabled(this.owner)) return;
    navigateTo(wx, { url: "/packages/days-left/calendar?from=discover&date=" + m.date.date });
  },
  schedule() {
    clearTimeout(this.timer);
    if (!this.visible || !this.data.m || !this.data.m.open) return;
    this.timer = setTimeout(() => this.load(), 15000);
  },
  async load() {
    if (this.data.busy) return;
    if (!this.id) return this.setData({ error: "邀请链接无效，请联系发起人" });
    const sequence = this.sequence = (this.sequence || 0) + 1;
    try {
      const result = await api("/" + this.id);
      if (this.sequence !== sequence) return;
      const old = this.data.m;
      const m = detail(result);
      const patch = { m, error: "" };
      if (this.created && m.isHost && m.open) patch.panel = "share";
      this.created = false;
      if (!m.open) patch.panel = "";
      if (this.data.panel === "check" && old && old.members.map(p => p.id).join() !== m.members.map(p => p.id).join()) {
        patch.panel = "";
        toast("名单有变化，请重新核对");
      }
      if (old && old.position && m.registered) toast("已递补成功，你已在报名名单中");
      this.setData(patch);
      this.refreshSchedule();
    } catch (err) {
      if (this.sequence !== sequence) return;
      if (err.statusCode === 401 && this.owner) {
        this.owner = "";
        this.setData({ m: null, panel: "" });
        return this.load();
      }
      if ([403, 404, 503].includes(err.statusCode)) this.setData({ m: null, panel: "" });
      this.setData({ error: errorText(err) });
    } finally {
      if (this.sequence === sequence) this.schedule();
    }
  },
  onShareAppMessage() {
    const m = this.data.m;
    if (!m || !m.open) {
      return {
        title: "你的功能盒 · 好友组局",
        path: withPlacement(ROOT + "/list/index", this._tplPlacement),
        imageUrl: shareCover("home"),
      };
    }
    return {
      title: m.title + " · " + m.date.label + " · " + m.statusLabel,
      path: withPlacement(ROOT + "/detail/index?id=" + m.id, this._tplPlacement),
      imageUrl: shareCover("home"),
    };
  },
  copy(event) {
    const m = this.data.m;
    const field = event.currentTarget.dataset.field;
    wx.setClipboardData({ data: field === "place" ? m.place : field === "time" ? m.date.label :
      [m.title, m.date.label, m.place, m.statusLabel, m.note].filter(Boolean).join("\n") });
  },
  list() {
    const pages = getCurrentPages();
    const prev = pages[pages.length - 2];
    if (prev && prev.route === "packages/meetups/list/index") return wx.navigateBack();
    wx.redirectTo({ url: withPlacement(ROOT + "/list/index", this._tplPlacement) });
  },
  login() { navigateTo(wx, { url: "/pages/auth/index?mode=login" }); },
  close() { if (!this.data.busy) this.setData({ panel: "" }); },
  noop() {},
  cancel() { this.ask("cancel"); },
  primary() {
    const { m, busy } = this.data;
    if (!m || !m.action || busy) return;
    if (!getAccessToken()) return this.login();
    if (m.action === "room") return this.room(m);
    if (m.action === "start") {
      if (m.members.length < 2) return toast("至少需要 2 人报名");
      return this.setData({ panel: "check", selected: m.members.map(p => ({ ...p, selected: true })), count: m.members.length });
    }
    this.ask(m.action);
  },
  ask(action) {
    const m = this.data.m;
    const owner = getAccessToken();
    const visit = this.visit;
    const question = {
      join: ["确认报名", "邀请页会显示你的昵称和头像。"],
      wait: ["确认候补", "当前已满员，你将排在第 " + (m.queue.length + 1) + " 位。有人退出时自动递补。"],
      leave: m.position ? ["取消候补", "退出后将失去当前排队位置。"] : ["退出报名", "退出后，名额将释放给其他好友。"],
      cancel: ["取消组局", "所有报名和候补都将取消，此操作无法撤回。"],
      finish: ["结束活动", "确认本次聚会已经结束？"],
    }[action];
    const consent = m.score && (action === "join" || action === "wait") ? "报名成功后，同意发起人核对到场并将你加入本次记分房。" : "";
    wx.showModal({
      title: question[0], content: question[1] + consent, confirmText: "确认", cancelText: "再想想",
      success: result => {
        if (!result.confirm || !this.visible || owner !== getAccessToken() || visit !== this.visit) return;
        if (!this.data.m || m.selfId !== this.data.m.selfId || m.action !== this.data.m.action) return toast("名单已更新，请重新确认");
        this.change({ action, memberId: m.selfId || "" });
      },
    });
  },
  toggle(event) {
    if (this.data.busy) return;
    const id = event.currentTarget.dataset.id;
    if (id === this.data.m.selfId) return toast("发起人需在场");
    const selected = this.data.selected.map(p => p.id === id ? { ...p, selected: !p.selected } : p);
    this.setData({ selected, count: selected.filter(p => p.selected).length });
  },
  start() {
    const present = this.data.selected.filter(p => p.selected).map(p => p.id);
    if (present.length < 2) return toast("请勾选至少 2 位到场成员");
    return this.change({ action: "start", present, roster: this.data.selected.map(p => p.id) });
  },
  async change(body) {
    if (this.data.busy || !this.visible) return;
    clearTimeout(this.timer);
    const sequence = this.sequence = (this.sequence || 0) + 1;
    const token = getAccessToken();
    const current = () => this.visible && this.sequence === sequence;
    this.setData({ busy: true, error: "" });
    try {
      const m = detail(await api("/" + this.id, body));
      if (!current() || token !== getAccessToken()) return;
      this.setData({ m, panel: "" });
      this.refreshSchedule();
      if (body.action === "start" && m.roomId) return this.room(m);
      toast({ join: "报名成功", wait: "已加入候补", leave: "已退出", cancel: "组局已取消", start: "活动已开始", finish: "活动已结束" }[body.action]);
    } catch (err) {
      if (!current() || (token !== getAccessToken() && (err.statusCode !== 401 || getAccessToken()))) return;
      this.setData({ error: errorText(err), panel: "" });
      if (this.visible) {
        toast(errorText(err));
        if (err.statusCode === 401) {
          this.setData({ m: null });
          return this.login();
        }
        if (err.statusCode === 409 || err.isNetworkError) {
          this.setData({ busy: false });
          return this.load();
        }
      }
    } finally {
      if (current()) {
        this.setData({ busy: false });
        this.schedule();
      }
    }
  },
  room(m) {
    navigateTo(wx, { url: "/pages/score/room/index?identity=account&roomId=" + encodeURIComponent(m.roomId),
      fail: () => toast("打开记分房失败，请重试") });
  },
})));
