const { request } = require("./request");
const { getAccessToken } = require("./auth");

const API = "/miniprogram/meetups";
const ROOT = "/packages/meetups";
const pad = n => String(n).padStart(2, "0");

// All invitation dates are China Standard Time, including on phones abroad.
function chinaTime(value) {
  const d = new Date(new Date(value).getTime() + 8 * 3600000);
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const week = "周" + "日一二三四五六"[d.getUTCDay()];
  const time = pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  return {
    date: d.getUTCFullYear() + "-" + pad(month) + "-" + pad(day),
    day, week, time, label: month + "月" + day + "日 " + week + " " + time,
  };
}

function meetupCard(m, now = Date.now()) {
  if (!m || !["open", "started"].includes(m.status)) return null;
  const date = chinaTime(m.startsAt);
  const remaining = Math.ceil((Date.parse(m.startsAt) - now) / 60000);
  const vacancy = m.capacity - m.members.length;
  const queue = m.queue.findIndex(p => p.id === m.selfId);
  const host = m.members[0].id === m.selfId;
  let tone = vacancy ? "orange" : "green";
  let label = vacancy ? "还差 " + vacancy + " 人" : "已成局";
  if (m.status === "started") {
    label = m.roomId ? "进入记分" : "进行中";
    tone = "blue";
  } else if (queue >= 0) {
    label = "候补第 " + (queue + 1) + " 位";
    tone = "orange";
  } else if (remaining <= 0) {
    label = host && m.members.length >= 2 ? "立即开局" : "查看详情";
    tone = "blue";
  } else if (date.date === chinaTime(now).date) {
    label = "还有 " + (remaining < 60 ? remaining + " 分钟" : Math.floor(remaining / 60) + " 小时");
    tone = "blue";
  }
  return { ...date, id: m.id, title: m.title, place: m.place, count: m.members.length + "/" + m.capacity, label, tone };
}

function watchNextMeetup(update) {
  const token = getAccessToken();
  if (!token) return () => {};
  let stopped = false;
  let timer;
  async function refresh() {
    try {
      const result = await request({ path: API + "?next=1", bearerToken: token });
      if (!stopped && token === getAccessToken()) update(meetupCard(result.meetups[0]));
    } catch (error) {
      if (!stopped && error.statusCode === 401) update(null);
    } finally {
      if (!stopped && token === getAccessToken()) timer = setTimeout(refresh, 60000);
    }
  }
  refresh();
  return () => { stopped = true; clearTimeout(timer); };
}

module.exports = { API, ROOT, meetupCard, chinaTime, watchNextMeetup };
