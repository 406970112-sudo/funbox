const { getAccessToken, getStoredUser } = require("../../utils/auth");
const { watchFeatureEntries } = require("../../utils/feature-entries");
const { navigateTo } = require("../../utils/page-entry");
const { available, api } = require("../../utils/friends");

const toast = title => wx.showToast({ title, icon: "none" });

// A registration id is not a user id. Only the authenticated server can
// resolve this temporary seat / membership to an account.
function players({ type, roster, selfId, phase }) {
  const meetup = type === "meetup";
  if (!selfId || !Array.isArray(roster) || !(meetup ? ["started", "ended"] : ["active", "settled"]).includes(phase)) return [];
  const seated = p => meetup ? p.present === true :
    p.userId && p.status === "active" && (!p.seatStatus || p.seatStatus === "seated");
  const self = roster.find(p => p.id === selfId);
  if (!self || !seated(self) || !meetup && self.userId !== getStoredUser()?.id) return [];
  return roster.filter(p => p.id !== selfId && seated(p)).map(p => ({ id: p.id, name: meetup ? p.name : p.displayName }));
}
Component({
  properties: { type: String, roster: Array, selfId: String, phase: String, scopeId: String, disabled: Boolean },
  data: { players: [], opening: "" },
  observers: {
    "type, roster, selfId, phase, scopeId"() { if (this.active) this.refresh(); },
  },
  lifetimes: {
    attached() { this.listen(); },
    detached() { this.stop(); },
  },
  pageLifetimes: {
    show() { this.listen(); },
    hide() { this.stop(); },
  },
  methods: {
    stop() {
      this.unsubscribe?.();
      this.unsubscribe = null;
      this.active = false;
      this.request = null;
    },
    listen() {
      if (this.unsubscribe) return;
      this.active = true;
      this.setData({ opening: "" });
      this.unsubscribe = watchFeatureEntries("profile", () => this.refresh(), { useConfirmed: true });
    },
    refresh() {
      this.setData({ players: available() ? players(this.data) : [] });
    },
    async open(event) {
      const { scopeId, type, disabled } = this.data;
      const id = event.currentTarget.dataset.id;
      if (!scopeId || disabled || this.request || !this.active || !available() || !players(this.data).some(p => p.id === id)) return;
      const token = getAccessToken();
      const request = this.request = {};
      const current = () => this.active && this.request === request && token === getAccessToken() && available() &&
        scopeId === this.data.scopeId && players(this.data).some(p => p.id === id);
      this.setData({ opening: id });
      try {
        const key = type === "meetup" ? "meetupId" : "roomId";
        const result = await api("/coplayer?" + key + "=" + encodeURIComponent(scopeId) + "&memberId=" + encodeURIComponent(id));
        if (!current()) return;
        if (!result?.id) return toast("暂时无法查看该成员");
        navigateTo(wx, { url: "/packages/friends/person/index?id=" + encodeURIComponent(result.id),
          fail: () => toast("打开失败，请重试") });
      } catch (err) {
        if (current()) toast([403, 404].includes(err.statusCode) ? "暂时无法查看该成员" : "网络异常，请稍后再试");
      } finally {
        if (this.request === request) {
          this.request = null;
          this.setData({ opening: "" });
        }
      }
    },
  },
});
