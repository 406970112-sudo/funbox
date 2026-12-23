const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { getAccessToken } = require("../../../utils/auth");
const { ROOT, kinds, themedPage, api, chinaTime, errorText, toast } = require("../shared");

function initialTime() {
  const now = Date.now();
  const today = chinaTime(now).date;
  const day = chinaTime(now + 86400000).date;
  return { today, date: day, time: "19:00" };
}

Page(withTemplate("meetups.create", themedPage({
  data: {
    kinds, kind: "mahjong", title: "", place: "", note: "", waitlist: true,
    capacity: 4, max: 4, busy: false, error: "", ...initialTime(),
  },
  onLoad() { this.setData(initialTime()); },
  onShow() {
    const token = getAccessToken();
    if (this.owner && this.owner !== token) this.onAccessRevoked();
    this.owner = token;
    this.setData({ loggedIn: !!token, today: chinaTime(Date.now()).date });
  },
  onAccessRevoked(status) {
    if (["rechecking", "failed", "load-failed", "maintenance"].includes(status) && this.owner === getAccessToken()) return;
    this.lastBody = this.requestId = null;
    this.setData({ title: "", place: "", note: "", error: "", busy: false });
  },
  onHide() {
    if (this.data.busy) this.setData({ busy: false });
  },
  choose(event) {
    const item = kinds.find(k => k.key === event.currentTarget.dataset.kind);
    this.setData({ kind: item.key, capacity: item.capacity, max: item.key === "mahjong" ? 4 : 50 });
  },
  change(event) { this.setData({ [event.currentTarget.dataset.field]: event.detail.value }); },
  step(event) {
    const capacity = this.data.capacity + Number(event.currentTarget.dataset.delta);
    if (capacity >= 2 && capacity <= this.data.max) this.setData({ capacity });
  },
  async submit() {
    if (this.data.busy) return;
    if (!getAccessToken()) return navigateTo(wx, { url: "/pages/auth/index?mode=login" });
    const { title, place, date, time, capacity, kind, waitlist, note } = this.data;
    if (!title.trim()) return toast("请填写组局名称");
    if (!place.trim()) return toast("请填写集合地点");
    const startsAt = date + "T" + time + ":00+08:00";
    if (!(Date.parse(startsAt) > Date.now())) return toast("请选择未来的时间");
    const body = { title: title.trim(), place: place.trim(), kind, capacity, startsAt, waitlist, note: note.trim() };
    const key = JSON.stringify(body);
    if (key !== this.lastBody) {
      this.lastBody = key;
      this.requestId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    }
    this.setData({ busy: true, error: "" });
    const token = getAccessToken();
    const visit = this.visit;
    const current = () => this.visible && this.visit === visit && getAccessToken() === token;
    try {
      const m = await api("", { ...body, requestId: this.requestId });
      if (current()) wx.redirectTo({ url: withPlacement(ROOT + "/detail/index?id=" + m.id + "&created=1", this._tplPlacement),
        fail: () => toast("已创建，请返回列表查看") });
    } catch (err) {
      if (current()) this.setData({ error: errorText(err), loggedIn: !!getAccessToken() });
    } finally {
      if (current()) this.setData({ busy: false });
    }
  },
})));
