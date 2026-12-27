const { onFeatureSnapshot } = require("../../utils/feature-entries");
const { getAccessToken } = require("../../utils/auth");
const { navigateTo } = require("../../utils/page-entry");
const schedule = require("../../utils/meetup-calendar");
const cards = require("../../utils/friend-cards");
const friends = require("../../utils/friends");
const { toast } = require("./shared");

function followAccess(page) {
  page.stopAccess?.();
  function render() {
    if (!page.visible) return;
    const social = friends.available();
    const calendar = schedule.enabled(getAccessToken());
    if (page.data.social === social && page.data.calendar === calendar) return;
    page.setData({ social, calendar, group: null, groupError: "", groupBusy: false });
    if (social && page.data.m) page.refreshGroup();
    if (!calendar) page.setData({ appointment: null });
    else if (page.data.m) page.refreshSchedule();
  }
  page.stopAccess = onFeatureSnapshot(render);
  render();
}

function createGroup(meetupId, clientId) {
  return friends.api("/groups", { action: "create", meetupId, clientId });
}

function groupSummary(group) {
  return {
    id: group.id, name: group.name, count: group.memberCount, archived: group.archived,
    active: ["owner", "admin", "member"].includes(group.role), pending: group.role === "pending",
  };
}

const companionActions = {
  async refreshGroup() {
    const { m, groupBusy } = this.data;
    if (groupBusy) return;
    const id = this.groupRead = (this.groupRead || 0) + 1;
    if (!this.visible || !friends.available() || !m?.registered) {
      this.setData({ group: null, groupError: "" });
      return;
    }
    const visit = this.visit;
    const live = () => this.visible && visit === this.visit && id === this.groupRead &&
      friends.available() && this.owner === getAccessToken() && this.data.m?.registered;
    try {
      const group = await friends.api("/groups?meetupId=" + encodeURIComponent(m.id));
      if (live()) this.setData({ group: groupSummary(group), groupError: "" });
    } catch (err) {
      if (!live()) return;
      const groupError = err.statusCode === 404 ? "" : err.statusCode === 403 ? "暂无入群权限" : "群信息加载失败，点此重试";
      this.setData({ group: null, groupError });
    }
  },
  openGroup() {
    const { m, group, busy, groupBusy } = this.data;
    if (!m?.registered || !friends.available() || groupBusy || busy) return;
    if (group?.active) return this.chat(group.id);
    const create = !group && m.isHost;
    if (!["open", "started"].includes(m.status) || group?.pending || group?.archived || (!create && !group)) return;
    const visit = this.visit;
    wx.showModal({
      title: create ? "创建组局群？" : "加入组局群？",
      content: create ? "向已报名成员发出邀请。成员自主确认入群，候补递补后才可加入。" :
        "入群后会显示你的昵称和头像。退出报名后将失去临时组局群的访问权限。",
      confirmText: create ? "创建" : "加入",
      success: result => {
        if (!result.confirm || !this.visible || this.visit !== visit || this.owner !== getAccessToken() ||
          this.data.group?.id !== group?.id || !this.data.m?.registered || !friends.available()) return;
        this.changeGroup(create, group?.id);
      },
    });
  },
  async changeGroup(create, groupId) {
    if (this.data.groupBusy || !friends.available()) return;
    const visit = this.visit;
    const current = () => this.visible && this.visit === visit && this.owner === getAccessToken() && friends.available();
    this.groupRead = (this.groupRead || 0) + 1;
    this.setData({ groupBusy: true });
    try {
      const result = create ? await createGroup(this.id, this.groupClient || (this.groupClient = cards.clientId())) :
        await friends.api("/groups", { action: "join", groupId, meetupId: this.id });
      if (!current()) return;
      const group = groupSummary(result);
      this.groupClient = null;
      this.setData({ group, groupBusy: false, groupError: "" });
      if (group.active) this.chat(group.id);
      else toast("入群申请已提交");
    } catch (err) {
      if (!current()) return;
      this.setData({ groupBusy: false });
      toast(err.statusCode === 403 ? "请先确认报名与入群资格" : "操作未完成，请重试");
      this.refreshGroup();
    }
  },
  chat(groupId) {
    this.setData({ panel: "" });
    navigateTo(wx, { url: "/packages/friends/chat/index?groupId=" + encodeURIComponent(groupId) });
  },
  shareMeetup() {
    const { m, busy } = this.data;
    if (!m?.registered || !friends.available() || busy) return;
    const recap = m.status === "ended";
    if (!recap && (!m.open || !m.vacancy && !m.waitlist)) return toast("报名已关闭");
    cards.share(this, { kind: recap ? "recap" : "meetup", meetupId: m.id, text: m.title });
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
};
module.exports = { followAccess, createGroup, companionActions };
