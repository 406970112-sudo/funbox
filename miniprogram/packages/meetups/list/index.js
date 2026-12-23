const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { recordRecentTool } = require("../../../utils/discover-entries");
const { ROOT, themedPage, display, loginTo, errorText } = require("../shared");
const { getAccessToken, clearSession } = require("../../../utils/auth");
const { createRuntime, initial } = require("../../../utils/template-runtime");

Page(themedPage({
  data: { ...initial, tabs: [], tab: 0, items: [], loading: true },
  onLoad(options) { this.placement = options.from || "discover"; },
  onShow() {
    if (!this.runtime) this.runtime = createRuntime(this, "meetups.list", this.placement || "discover", {
      reset: () => {
        this.items = [];
        return { items: [], tabs: [], loggedIn: false, error: "", loading: true };
      },
      load: () => this.load(),
      expired: () => { clearSession(); this.retryTemplate(); },
    });
    return this.retryTemplate();
  },
  onHide() { if (this.runtime) this.runtime.hide(); },
  retryTemplate() { return this.runtime.show(); },
  onPullDownRefresh() { return this.retryTemplate().finally(() => wx.stopPullDownRefresh()); },
  async load() {
    if (!this.runtime.live()) return;
    recordRecentTool("meetups");
    const tabs = this.data.layout.find(b => b.type === "tabs");
    const token = getAccessToken();
    if (this.owner !== token) this.setData({ tab: 0 });
    this.owner = token;
    this.setData({ tabs: [tabs.all, tabs.hosted, tabs.joined], loggedIn: !!token, loading: !!token, error: "" });
    if (!token) return;
    try {
      const result = await this.runtime.items();
      if (!result || !this.runtime.live()) return;
      this.items = (result.meetups || []).map(display).map(m => ({
        id: m.id, kind: m.kind, title: m.title, open: m.open, vacancy: m.vacancy, statusLabel: m.statusLabel,
        date: m.date, place: m.place, preview: m.preview.map(({ id, image, preset, initial }) => ({ id, image, preset, initial })), count: m.members.length, capacity: m.capacity,
        position: m.position, relation: m.relation, isHost: m.isHost,
      }));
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
    this.setData({ tab, items: this.items.filter(m => !tab || (tab === 1 ? m.isHost : !m.isHost)) });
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
