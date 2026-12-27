const { getAccessToken, onSessionChange } = require("./auth");
const { request } = require("./request");

const DAY = 86400000;
const BEIJING_OFFSET = 8 * 3600000;
const MAX_AGE = 60000;

// Keep only the active account's card in memory. Never persist private titles,
// notes or reminder settings in the public calendar / recent tools caches.
let preview;
onSessionChange(() => { preview = null; });

function dayAt(now) {
  return new Date(now + BEIJING_OFFSET).toISOString().slice(0, 10);
}

function summarize(records, today) {
  // Match the server's preview when returning from a full list or an edit.
  const active = records.filter(r => r && !r.done);
  const selected = active.find(r => r.pinned) || active.reduce((first, r) => {
    if (r.type === "up" || r.date < today || (first && first.date <= r.date)) return first;
    return r;
  }, null) || active[0];
  if (!selected) return null;
  const { title, date, type } = selected;
  const days = (Date.parse(date + "T00:00:00Z") - Date.parse(today + "T00:00:00Z")) / DAY;
  if (!title || !Number.isInteger(days)) return null;
  const tail = type === "up" ? "已过" + Math.abs(days) + "天" :
    days === 0 ? "今天" : days === 1 ? "明天" : days < 0 ? "逾期" + (-days) + "天" : days + "天后";
  return { title, tail, month: Number(date.slice(5, 7)), day: date.slice(-2) };
}

function updateDaysPreview(token, records) {
  if (!token || token !== getAccessToken() || !Array.isArray(records)) return;
  const now = Date.now(), today = dayAt(now);
  preview = { token, now, today, card: summarize(records, today) };
}

// Called only after a live discover permission check. Hidden tabs and theme
// previews must not start business requests or keep a stale title on screen.
function syncDaysPreview(page, token) {
  if (page._visible === false || page.data.themePreview) token = "";
  if (page._daysPreviewToken === token && token) return;
  page._stopDaysPreview?.();
  if (!token || token !== getAccessToken()) return;

  let task, timer;
  page._daysPreviewToken = token;
  const unsubscribe = onSessionChange(stop);
  page._stopDaysPreview = stop;
  function stop() {
    unsubscribe();
    clearTimeout(timer);
    task?.abort?.();
    page._daysPreviewToken = page._stopDaysPreview = null;
    if (page.data.daysCard) page.setData({ daysCard: null });
  }

  function refresh() {
    const now = Date.now(), today = dayAt(now);
    const previous = preview;
    const cached = previous?.token === token && previous.today === today;
    const show = card => {
      const value = card || { month: Number(today.slice(5, 7)), day: today.slice(-2) };
      page.setData({ daysCard: value });
    };
    show(cached ? previous.card : null);
    timer = setTimeout(refresh, DAY - (now + BEIJING_OFFSET) % DAY);
    if (cached && now >= previous.now && now - previous.now < MAX_AGE) return;

    // Ignore responses overtaken by a save, an account change or midnight.
    const active = () => page._stopDaysPreview === stop && getAccessToken() === token &&
      preview === previous && today === dayAt(Date.now());
    request({ path: "/miniprogram/days-left?preview=1", bearerToken: token, onTask: t => { task = t; } })
      .then(result => {
        if (!active() || !Array.isArray(result?.records)) return;
        updateDaysPreview(token, result.records);
        show(preview.card);
      }, () => {
        if (!active()) return;
        preview = null;
        if (cached) show(null);
      });
  }

  refresh();
}

module.exports = { updateDaysPreview, syncDaysPreview };
