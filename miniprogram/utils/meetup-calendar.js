// Local preferences only. Names, venues, times and attendance always come from
// the current account's live roster. Rejoining issues a new membership id.
const { getAccessToken, getStoredUser } = require("./auth");
const { validateConfirmedEntry } = require("./feature-entries");
const { API, chinaTime } = require("./meetup-entry");
const { request } = require("./request");

const labels = { 0: "不提醒", 10: "提前 10 分钟", 30: "提前 30 分钟", 60: "提前 1 小时", 1440: "提前 1 天" };
const toast = title => wx.showToast({ title, icon: "none" });

function enabled(token) {
  return !!token && ["days-left", "meetups"].every(id =>
    validateConfirmedEntry(token, { id, placement: "discover" }) === "visible");
}
function preferences(token) {
  if (!token || token !== getAccessToken()) return;
  try {
    const user = getStoredUser()?.id;
    if (!user) return;
    const key = "meetupCalendar.v1." + user;
    const values = { ...(wx.getStorageSync(key) || {}) };
    return { values, save() {
      if (token !== getAccessToken() || user !== getStoredUser()?.id) return false;
      try { wx.setStorageSync(key, values); return true; } catch (_) { return false; }
    } };
  } catch (_) { return; }
}
function hasEntries(token) {
  return !!Object.keys(preferences(token)?.values || {}).length;
}
function registered(m) {
  return m.selfId && m.status !== "cancelled" && m.members.some(p => p.id === m.selfId);
}
function project(m, v, now) {
  const { date, label } = chinaTime(m.startsAt);
  const start = Date.parse(m.startsAt);
  const upcoming = m.status === "open" && start > now;
  const minutes = upcoming && labels[v?.minutes] ? v.minutes : 0;
  const dueAt = minutes ? start - minutes * 60000 : 0;
  const due = !!dueAt && dueAt <= now;
  const status = { started: "进行中", ended: "已结束" }[m.status] ||
    (!upcoming ? "已到时间" : m.members[0].id === m.selfId ? "我发起的" : "已报名");
  return { id: m.id, selfId: m.selfId, title: m.title, place: m.place, date, label, start, status,
    saved: !!v?.saved, upcoming, minutes, dueAt, due, unread: due && v.read !== dueAt,
    reminder: due ? "已提醒 · " + labels[minutes] : minutes ? labels[minutes] : "设置提醒" };
}

// Only the complete, unpaginated /meetups response can remove absent entries.
function sync(token, roster, complete = false) {
  const prefs = preferences(token);
  if (!prefs) return [];
  const { values } = prefs;
  const rows = [];
  const now = Date.now();
  let changed = false;
  let first;
  if (complete) {
    const ids = new Set(roster.map(m => m.id));
    for (const id of Object.keys(values)) if (!ids.has(id)) { delete values[id]; changed = true; }
  }
  const visible = enabled(token);
  for (const m of roster) {
    let v = values[m.id];
    if (v && (!registered(m) || m.selfId !== v.member)) {
      delete values[m.id];
      v = null;
      changed = true;
    }
    if (!registered(m) || !visible) continue;
    const row = project(m, v, now);
    if (v && v.minutes && !row.minutes) {
      if (row.saved) values[m.id] = { member: m.selfId, saved: true };
      else delete values[m.id];
      changed = true;
    }
    if (row.unread && v.announced !== row.dueAt) {
      v.announced = row.dueAt;
      changed = true;
      if (!first) first = row;
    }
    if (!complete || row.minutes || row.saved) rows.push(row);
  }
  if (changed) prefs.save();
  if (first) toast(first.title + " · " + chinaTime(first.start).time + " 开始");
  return rows;
}

function markRead(token, rows) {
  const prefs = preferences(token);
  if (!prefs || !enabled(token)) return false;
  for (const row of rows) {
    const v = prefs.values[row.id];
    if (row.unread && v?.member === row.selfId && row.minutes === v.minutes) v.read = row.dueAt;
  }
  return prefs.save();
}

function edit(row, action, live, refresh) {
  const token = getAccessToken();
  const current = () => enabled(token) && live();
  if (!row || !current()) return;
  async function apply(minutes) {
    if (!current()) return;
    let m;
    try {
      const raw = await request({ path: API + "/" + encodeURIComponent(row.id), bearerToken: token });
      m = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (_) {
      if (current()) toast("无法确认报名状态，请重试");
      return;
    }
    if (!current()) return;
    const prefs = preferences(token);
    if (!prefs) return toast("无法读取本机日历");
    const start = Date.parse(m.startsAt);
    const adding = action === "add" || minutes > 0;
    if (m?.id !== row.id || !registered(m) || m.selfId !== row.selfId ||
        (adding && (m.status !== "open" || start !== row.start || start <= Date.now() + (minutes || 0) * 60000))) {
      toast("组局状态或时间已变化，请重新确认");
      return refresh();
    }
    const v = prefs.values[row.id];
    const next = v?.member === m.selfId ? { ...v } : { member: m.selfId };
    if (action === "remind") {
      next.minutes = minutes;
      delete next.read;
      delete next.announced;
    } else next.saved = action === "add";
    if (next.saved || next.minutes) prefs.values[row.id] = next;
    else delete prefs.values[row.id];
    if (!prefs.save()) return toast("本机保存失败，请重试");
    toast(action === "remind" ? minutes ? "已设置站内提醒" : "已关闭提醒" :
      next.saved ? "已添加到我的日历" : "已移出日历");
    refresh(true);
  }
  if (action === "remind" && row.upcoming) {
    const choices = [0, 10, 30, 60, 1440].filter(v => !v || row.start - v * 60000 > Date.now());
    if (choices.length === 1 && !row.minutes) return toast("距开始不足 10 分钟");
    return wx.showActionSheet({
      alertText: "本机站内提醒 · 打开组局或「还有几天」时显示",
      itemList: choices.map(v => labels[v] + (v === row.minutes ? "（当前）" : "")),
      success: ({ tapIndex }) => {
        const v = choices[tapIndex];
        if (v !== undefined && v !== row.minutes) return apply(v);
      },
    });
  }
  const add = action === "add";
  if (add ? row.saved || !row.upcoming : action !== "remove" || !row.saved) return;
  wx.showModal({
    title: add ? "添加到「还有几天」？" : "移出日历？",
    content: row.title + " · " + row.label + "\n" + (add ? "仅保存到本机当前账号，时间和地点随组局更新。" : "保留报名和单独设置的组局提醒。"),
    confirmText: add ? "添加" : "移出",
    success: ({ confirm }) => { if (confirm) return apply(); },
  });
}
module.exports = { enabled, hasEntries, sync, edit, markRead };
