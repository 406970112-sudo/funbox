const { ROOT, themedPage, display, api, loginTo, errorText } = require("../shared");
const { getAccessToken } = require("../../../utils/auth");

Page(themedPage({
  data: { tabs: ["全部", "我发起的", "我参加的"], tab: 0, items: [], loading: true },
  onShow() { this.load(); },
  async load() {
    const sequence = this.sequence = (this.sequence || 0) + 1;
    const token = getAccessToken();
    if (this.owner !== token) {
      this.owner = token;
      this.items = [];
      this.setData({ items: [], loading: !!token, error: "", loggedIn: !!token });
    }
    if (!token) return;
    try {
      const result = await api();
      if (this.sequence !== sequence) return;
      this.items = result.meetups.map(display);
      this.filter(this.data.tab);
      this.setData({ loading: false, error: "" });
    } catch (err) {
      if (this.sequence === sequence) this.setData({ loading: false, error: errorText(err), loggedIn: !!getAccessToken() });
    }
  },
  selectTab(event) { this.filter(Number(event.currentTarget.dataset.tab)); },
  filter(tab) {
    this.setData({ tab, items: (this.items || []).filter(m => !tab || (tab === 1 ? m.isHost : !m.isHost)) });
  },
  login() { wx.navigateTo({ url: "/pages/auth/index?mode=login" }); },
  create() {
    const url = ROOT + "/create/index";
    if (!getAccessToken()) return loginTo(url);
    wx.navigateTo({ url });
  },
  detail(event) { wx.navigateTo({ url: ROOT + "/detail/index?id=" + event.currentTarget.dataset.id }); },
}));
