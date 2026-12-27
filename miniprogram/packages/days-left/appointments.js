const { onFeatureSnapshot } = require("../../utils/feature-entries");
const { API } = require("../../utils/meetup-entry");
const schedule = require("../../utils/meetup-calendar");
const { navigateTo } = require("../../utils/page-entry");
const { request } = require("../../utils/request");
const { trackTask } = require("../../utils/page-access");

const empty = { appointments: [], meetingError: false, meetingNotices: [], meetingUnread: 0 };
module.exports = {
  onShow() {
    this.stopMeetups?.();
    this.stopMeetups = onFeatureSnapshot(() => this.fetchMeetups());
    this.fetchMeetups();
  },
  onHide() {
    this.stopMeetups?.();
    this.stopMeetups = null;
    this.meetings = [];
    this.setData(empty);
  },
  async fetchMeetups() {
    if (!this.authorized()) return;
    const token = this.days.token;
    const seq = this.meetingSeq = (this.meetingSeq || 0) + 1;
    const current = this.currentAction();
    const live = () => this.meetingSeq === seq && current();
    const update = (rows, meetingError) => {
      if (!live()) return;
      this.meetings = rows;
      const meetingNotices = rows.filter(m => m.minutes).sort((a,b) => a.dueAt - b.dueAt);
      this.setData({ meetingError, meetingNotices, meetingUnread: meetingNotices.filter(m => m.unread).length });
      if (this.data.sheet === "inbox") this.readMeetups();
      if (this.data.ready && this.initialized && this.days.state) this.paint();
    };
    if (!schedule.enabled(token) || !schedule.hasEntries(token)) return update([], false);
    try {
      const raw = await trackTask(this, onTask => request({ path: API, bearerToken: token, onTask }));
      if (!live()) return;
      if (!schedule.enabled(token)) return update([], false);
      const result = typeof raw === "string" ? JSON.parse(raw) : raw;
      update(schedule.sync(token, result.meetups, true).sort((a,b) => a.start - b.start), false);
    } catch (err) {
      update([], err.statusCode !== 403);
    }
  },
  readMeetups() {
    if (this.data.meetingUnread && schedule.markRead(this.days.token, this.data.meetingNotices)) {
      this.setData({ meetingUnread: 0 });
    }
  },
  openMeetup({ currentTarget }) {
    const id = currentTarget.dataset.id;
    if (!this.authorized() || !schedule.enabled(this.days.token) || !this.meetings?.some(m => m.id === id)) return;
    this.closeSheet();
    navigateTo(wx, { url: "/packages/meetups/detail/index?from=discover&id=" + encodeURIComponent(id) });
  },
  editMeetup({ currentTarget }) {
    const { id, action } = currentTarget.dataset;
    const row = this.meetings?.find(m => m.id === id);
    if (!row || !this.authorized()) return;
    const current = this.currentAction();
    schedule.edit(row, action, () => current() && this.meetings?.some(m => m.id === id && m.selfId === row.selfId),
      () => this.fetchMeetups());
  },
};
