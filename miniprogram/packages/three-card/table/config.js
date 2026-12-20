// One draft per lobby. The create-room form and live snapshot stay untouched
// until the server commits. Passwords are never part of a change comparison.
const { betRules, ruleFor, betLimits } = require("./betting");
const emptyConfig = { configPage: "", configForm: null, configNotice: null };
const fields = [
  ["title", "房间名称", ""],
  ["limit", "人数上限", " 人"],
  ["betRule", "跟注规则", ""],
  ["cap", "单次封顶", " 分"],
];
const toast = title => wx.showToast({ title, icon: "none" });

function comparison(before, after, passwordChanged) {
  before = { ...before, betRule: ruleFor(before.betRule).label };
  after = { ...after, betRule: ruleFor(after.betRule).label };
  const rows = fields.filter(([key]) => before[key] !== after[key]).map(([key, label, unit]) => ({
    key, label, before: before[key] + unit, after: after[key] + unit,
    long: key === "title" && before.title.length + after.title.length > 10,
  }));
  if (passwordChanged) rows.push({ key: "password", label: "房间密码", after: "已更新" });
  return rows;
}

function formFor(room, form, password) {
  const title = form.title.trim();
  const cap = Number(form.cap);
  const passwordChanged = form.password !== password;
  const validCap = /^\d{1,3}$/.test(form.cap) && cap >= 2 && cap <= 999;
  let error = "";
  if (!title || Array.from(title).length > 12 || /[\x00-\x1f\x7f-\x9f]/.test(title)) error = "房间名称需填写 1～12 个字";
  else if (passwordChanged && !/^\d{4,6}$/.test(form.password)) error = "房间密码需填写 4～6 位数字";
  else if (form.limit < room.members.length) error = "已有 " + room.members.length + " 人入座，请调高人数上限";
  else if (!validCap) error = "封顶分数需填写 2～999 的整数";
  const rows = error ? [] : comparison(room, { title, limit: form.limit, betRule: form.betRule, cap }, passwordChanged);
  const capChanged = validCap && cap !== room.cap;
  return {
    ...form, error, rows, passwordChanged, validCap, capChanged, nextHand: room.records.length + 1,
    betsChanged: capChanged || form.betRule !== ruleFor(room.betRule).id,
    limits: validCap ? betLimits(form.betRule, cap) : null,
    hint: ruleFor(form.betRule).hint,
    recipients: room.members.length - 1 + (room.watchCount || 0),
  };
}

function noticeFor(room, patch) {
  const n = room.configNotice;
  if (!n) return null;
  const readers = (n.readers || []).map(p => ({
    ...p, initial: Array.from(p.name)[0],
    seat: patch.members.find(seat => seat.id === p.id) || patch.wait.people.find(seat => seat.id === p.id) || null,
  }));
  return {
    ...n, readers, read: readers.filter(p => p.read).length,
    rows: comparison(n.before, n.after, n.passwordChanged),
    betsChanged: n.before.cap !== n.after.cap || ruleFor(n.before.betRule).id !== ruleFor(n.after.betRule).id,
    unread: n.unread || 0,
  };
}

const configMethods = {
  openConfigEntry(e) {
    if (!this.data.host) return this.open(e);
    this.openRoomConfig();
  },
  openRoomConfig() {
    const r = this.room;
    if (!r || this.data.busy || this.data.sheet || r.me !== 0 || r.hand || r.final) return;
    const { title, limit, cap } = r;
    const password = this.data.password || "";
    const form = { title, limit, cap, betRule: ruleFor(r.betRule).id, password, reveal: false, custom: !this.data.capOptions.includes(cap) };
    this.setData({ sheet: "config", configPage: "edit", configForm: formFor(r, form, password) });
  },
  editRoomConfig(e) {
    const { configForm: form, configPage, busy, sizes, capOptions, password } = this.data;
    if (busy || configPage !== "edit" || !form) return;
    const { key, rule } = e.currentTarget.dataset;
    const n = Number(e.currentTarget.dataset.n);
    const next = { ...form };
    if (key === "limit" && sizes.includes(n) && n >= this.room.members.length) next.limit = n;
    else if (key === "betRule" && betRules.some(item => item.id === rule)) next.betRule = rule;
    else if (key === "cap" && capOptions.includes(n)) Object.assign(next, { cap: n, custom: false });
    else if (key === "custom" && !form.custom) Object.assign(next, { cap: "", custom: true });
    else if (key === "reveal") next.reveal = !form.reveal;
    else if (key === "title" || key === "password" || (key === "cap" && form.custom)) next[key] = e.detail.value;
    else return;
    this.setData({ configForm: formFor(this.room, next, password || "") });
  },
  reviewRoomConfig() {
    const { busy, configPage, configForm } = this.data;
    if (busy || configPage !== "edit" || !configForm?.rows.length) return;
    wx.hideKeyboard?.();
    this.setData({ configPage: "review" });
  },
  cancelRoomConfig() {
    if (this.data.busy || this.data.sheet !== "config") return;
    if (this.pending?.action === "configure") this.pending = null;
    if (this.data.configPage === "review") return this.setData({ configPage: "edit" });
    if (this.data.configPage === "notice" && !this.room?.hand) return;
    this.setData({ configForm: null, configPage: "" });
    this.dismiss();
  },
  async saveRoomConfig() {
    const r = this.room;
    const { busy, configForm: form, configPage } = this.data;
    if (!r || r.me !== 0 || r.hand || r.final || busy || configPage !== "review" || !form?.rows.length) return;
    const ok = await this.send("configure", {
      title: form.title.trim(), limit: form.limit, betRule: form.betRule, cap: Number(form.cap),
      ...(form.passwordChanged ? { password: form.password } : {}),
    });
    if (ok) toast(form.recipients ? "已保存，已通知 " + form.recipients + " 位牌友" : "房间配置已保存");
  },
  viewRoomConfig() {
    const { configNotice, busy } = this.data;
    if (busy || !configNotice) return;
    this.setData({ sheet: "config", configPage: configNotice.unread ? "notice" : "details", moreOpen: false });
  },
  readRoomConfig(e) {
    const { configNotice: notice, configPage, busy, self, wait, mode } = this.data;
    if (busy || configPage !== "notice" || !notice?.unread) return;
    const yes = e.currentTarget.dataset.ready === "yes";
    if (yes && (notice.unread > 1 || mode !== "lobby" || wait.viewer || self.ready)) return;
    return this.send("configRead", { changeId: notice.id, yes });
  },
  syncRoomConfig(room, old, patch, sheet, command) {
    const notice = noticeFor(room, patch);
    patch.configNotice = notice;
    let page = this.data.configPage;
    if (sheet === "config" && this.data.configForm) {
      if (command?.action === "configure" || room.configNotice?.id !== old?.configNotice?.id) {
        sheet = "";
        if (command?.action !== "configure") toast("房间配置已更新，请重新编辑");
      } else {
        const form = formFor(room, this.data.configForm, this.data.password || "");
        patch.configForm = form;
        if (form.error || form.recipients !== this.data.configForm.recipients) page = "edit";
      }
    }
    if (notice?.unread && !room.hand) {
      // The full snapshot survives reconnects, skipped socket versions and
      // simultaneous acknowledgements. Never leave a stale ready button live.
      sheet = "config";
      page = "notice";
      patch.waitExit = false;
    } else if (notice?.unread && room.hand) {
      // A metadata-only edit can be followed immediately by a deal. Keep the
      // timed controls available and offer the unread notice under More.
      if (old?.configNotice?.id !== notice.id && sheet !== "config") toast("房主已修改配置，可在「更多」查看");
    } else if (sheet === "config" && (page === "notice" || (page === "details" && !notice))) {
      sheet = "";
    }
    patch.configPage = sheet === "config" ? page : "";
    if (!patch.configPage) patch.configForm = null;
    return sheet;
  },
};

module.exports = { configMethods, emptyConfig };
