const schedule = require("../../../utils/meetup-calendar");
const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { ROOT, themedPage, display, loginTo, errorText } = require("../shared");
const { getAccessToken, clearSession } = require("../../../utils/auth");
const { createRuntime, initial } = require("../../../utils/template-runtime");
const { defaults } = require("../../../utils/template-contract");

const defaultBanner = defaults["meetups.list"].blocks.find(b => b.type === "banner");
const emptyList = { items: [], overview: null, upcomingCount: 0 };

function listItem(raw) {
  const m = display(raw);
  const waiting = m.open && m.position > 0;
  return {
    id: m.id, kind: m.kind, title: m.title, status: m.status, open: m.open, vacancy: m.vacancy,
    date: m.date, place: m.place, availability: m.availability, count: m.members.length, capacity: m.capacity,
    preview: m.preview.map(({ id, image, preset, initial }) => ({ id, image, preset, initial })),
    isHost: m.isHost, role: m.isHost ? "owner" : waiting ? "waiting" : "joined",
    relation: m.isHost || m.open ? m.relation : "我参加的",
  };
}

function overviewFor(layout, first) {
  const banner = layout.find(b => b.type === "banner");
  if (!first || banner.title !== defaultBanner.title || banner.subtitle !== defaultBanner.subtitle) return null;
  const subtitle = first.open ? "最近一场 · " + first.date.when :
    first.status === "started" ? "进行中 · " + first.title : first.title + " · " + first.availability;
  return { id: first.id, action: layout.find(b => b.type === "meetupList").onSelect, subtitle };
}

Page(themedPage({
  data: { ...initial, ...emptyList, tabs: [], tab: 0, loading: true },
  onLoad(options) { this.placement = options.from || "discover"; },
  onShow() {
    if (!this.runtime) this.runtime = createRuntime(this, "meetups.list", this.placement || "discover", {
      reset: () => {
        clearTimeout(this.reminderTimer);
        this.items = [];
        return { ...emptyList, tabs: [], loggedIn: false, error: "", loading: true };
      },
      load: () => this.load(),
      expired: () => { clearSession(); this.retryTemplate(); },
    });
    return this.retryTemplate();
  },
  onHide() { clearTimeout(this.reminderTimer); if (this.runtime) this.runtime.hide(); },
  retryTemplate() { return this.runtime.show(); },
  onPullDownRefresh() { return this.retryTemplate().finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!this.runtime.live()) return;
    recordRecentTool("meetups");
    const tabs = this.data.layout.find(b => b.type === "tabs");
    const token = getAccessToken();
    if (this.owner !== token) this.setData({ tab: 0 });
    this.owner = token;
    this.items = [];
    this.setData({ ...emptyList, tabs: [tabs.all, tabs.hosted, tabs.joined], loggedIn: !!token, loading: !!token, error: "" });
    if (!token) return;
    try {
      const result = await this.runtime.items();
      if (!result || !this.runtime.live()) return;
      if (!Array.isArray(result.meetups)) throw new Error("Missing meetup list");
      const entries = schedule.sync(token, result.meetups, true);
      const next = Math.min(...entries.filter(e => e.minutes).map(e => e.due ? e.start : e.dueAt));
      clearTimeout(this.reminderTimer);
      if (next - Date.now() < 2147483647) this.reminderTimer = setTimeout(() => {
        if (this.runtime.live() && token === getAccessToken()) this.load();
      }, Math.max(0, next - Date.now()));
      const due = new Set(entries.filter(e => e.due).map(e => e.id));
      this.items = result.meetups.map(m => ({ ...listItem(m), due: due.has(m.id) }));
      this.filter(this.data.tab);
      this.setData({ loading: false });
    } catch (err) {
      if (this.runtime.live()) this.setData({ loading: false, error: errorText(err) });
    }
  },
  selectTab(event) {
    const { action, tab } = event.currentTarget.dataset;
    if (this.runtime.live() && action === "meetups.filter" && [0, 1, 2].includes(Number(tab))) this.filter(Number(tab));
  },
  filter(tab) {
    const upcoming = [], history = [];
    for (const item of this.items) {
      if ((tab === 1 && !item.isHost) || (tab === 2 && item.isHost)) continue;
      if (item.open || item.status === "started") upcoming.push(item);
      else history.push(item);
    }
    const items = upcoming.concat(history);
    this.setData({ tab, items, upcomingCount: upcoming.length, overview: overviewFor(this.data.layout, items[0]) });
  },
  login() { if (this.runtime?.live()) navigateTo(wx, { url: "/pages/auth/index?mode=login" }); },
  create(event) {
    if (!this.runtime.live() || event.currentTarget.dataset.action !== "meetups.create") return;
    const url = withPlacement(ROOT + "/create/index", this.placement);
    if (!getAccessToken()) return loginTo(url);
    navigateTo(wx, { url });
  },
  detail(event) {
    const { action, id } = event.currentTarget.dataset;
    if (!this.runtime.live() || action !== "meetups.openDetail" || !this.data.items.some(row => row.id === id)) return;
    navigateTo(wx, { url: withPlacement(ROOT + "/detail/index?id=" + encodeURIComponent(id), this.placement) });
  },
}, { recordOnShow: false }));
