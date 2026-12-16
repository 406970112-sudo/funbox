const reasons = ["婚礼", "白事", "探望", "乔迁", "满月宴", "生日宴", "寿宴", "节日", "升学宴"];
const relations = ["朋友", "亲戚", "同学", "同事", "邻居", "其他"];
const emptyFilters = () => ({ direction: "", date: "", reason: "", relation: "" });
const directionName = direction => direction === "in" ? "收礼" : "送礼";
const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const limit = 40;

function dateLabel(date, showYear = true) {
  if (!date) return "";
  const [year, month, day] = date.split("-");
  return (showYear ? year + "年" : "") + Number(month) + "月" + Number(day) + "日";
}

function parseFen(text) {
  const value = String(text).trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return 0;
  const [integer, fraction = ""] = value.split(".");
  return Number(integer) * 100 + Number((fraction + "00").slice(0, 2));
}

function money(fen, hidden = false) {
  if (hidden) return "••••";
  const yuan = Math.floor(fen / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return yuan + (fen % 100 ? "." + String(fen % 100 + 100).slice(1) : "");
}

function totals(list, hidden) {
  let income = 0, outgoing = 0;
  for (const row of list) {
    if (row.direction === "in") income += row.fen;
    else outgoing += row.fen;
  }
  return { count: list.length, income: money(income, hidden), outgoing: money(outgoing, hidden),
    hasIncome: income > 0, hasOutgoing: outgoing > 0 };
}

function decorate(contact) {
  return { ...contact, initial: Array.from(contact.name)[0], tone: (contact.id - 1) % 5,
    subtitle: [contact.relation, contact.memo].filter(Boolean).join(" · ") };
}

function matches(query, ...fields) {
  return !query || fields.some(value => value.toLowerCase().includes(query));
}

function contacts(state, text, max) {
  const counts = new Map();
  for (const r of state.records) counts.set(r.contactId, (counts.get(r.contactId) || 0) + 1);
  const query = text.trim().toLowerCase();
  const list = state.contacts.filter(c => matches(query, c.name, c.memo, c.relation));
  return { people: list.slice(0, max).map(c => ({ ...decorate(c), count: counts.get(c.id) || 0 })),
    count: list.length, hasMore: list.length > max };
}

function recordView(r, hidden) {
  const received = r.direction === "in";
  return { id: r.id, received, directionLabel: directionName(r.direction), reason: r.reason,
    day: dateLabel(r.date, false), full: dateLabel(r.date), amount: money(r.fen, hidden),
    signed: (received ? "+" : "−") + "¥" + money(r.fen, hidden) };
}

function overview(state, options) {
  const { year, query, filters, hidden, max } = options;
  const byYear = state.records.filter(r => !year || r.date.startsWith(year + "-"));
  const result = { totals: totals(byYear, hidden),
    years: ["全部年份", ...Array.from(new Set([today().slice(0, 4), ...state.records.map(r => r.date.slice(0, 4))])).sort().reverse().map(y => y + "年")] };
  if (options.tab === "contacts") return { ...result, ...contacts(state, query, max) };

  const names = new Set(), duplicate = new Set(), people = new Map();
  for (const c of state.contacts) {
    if (names.has(c.name)) duplicate.add(c.name);
    names.add(c.name);
    people.set(c.id, c);
  }
  const { direction, reason, date, relation } = filters;
  const text = query.trim().toLowerCase();
  const list = byYear.filter(r => {
    const c = people.get(r.contactId);
    return (!direction || r.direction === direction) && (!reason || reason === r.reason) &&
      (!date || date === r.date) && (!relation || relation === c.relation) &&
      matches(text, c.name, c.relation, c.memo, r.reason, r.note);
  });
  const filterLabel = [direction && directionName(direction), reason, relation, dateLabel(date)].filter(Boolean).join(" · ");
  const searching = !!(text || filterLabel);
  const single = searching && list.length > 0 && list[0].date.slice(0, 7) === list[list.length - 1].date.slice(0, 7);
  // Paginate the rendered rows only. Subtotals always cover every matching record.
  const months = [];
  for (let i = 0; i < list.length && i < max;) {
    const start = i, key = list[i].date.slice(0, 7);
    while (i < list.length && list[i].date.startsWith(key)) i++;
    const rows = list.slice(start, Math.min(i, max)).map(r => {
      const c = people.get(r.contactId);
      const name = c.name + (duplicate.has(c.name) ? " · " + (c.memo || c.relation) : "");
      return { ...recordView(r, hidden), ...decorate(c), id: r.id, name, subtitle: r.reason + " · " + dateLabel(r.date, single) };
    });
    months.push({ key, title: (year ? "" : key.slice(0, 4) + "年") + Number(key.slice(5)) + "月",
      totals: totals(list.slice(start, i), hidden), rows });
  }
  return { ...result, months, single, searching, filterLabel, subtotal: totals(list, hidden), hasMore: max < list.length };
}

function history(state, contactId, hidden, max) {
  const list = state.records.filter(r => r.contactId === contactId);
  const groups = [];
  for (const r of list.slice(0, max)) {
    const year = r.date.slice(0, 4);
    if (!groups.length || groups[groups.length - 1].year !== year) groups.push({ year, rows: [] });
    groups[groups.length - 1].rows.push(recordView(r, hidden));
  }
  return { groups, totals: totals(list, hidden), hasMore: list.length > max };
}

function applyChange(state, change) {
  const next = { ...state, revision: change.revision };
  if (change.action === "contact") {
    const c = change.contact;
    next.contacts = [c, ...state.contacts.filter(item => item.id !== c.id)];
  } else if (change.action === "reason") {
    next.reasons = [change.reason, ...state.reasons.filter(reason => reason !== change.reason)];
  } else if (change.action === "delete") {
    next.records = state.records.filter(r => r.id !== change.deleteId);
  } else if (change.action === "record") {
    const r = change.record;
    next.records = [r, ...state.records.filter(item => item.id !== r.id)]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  }
  return next;
}

module.exports = { reasons, relations, limit, emptyFilters, directionName, today, dateLabel, parseFen,
  money, decorate, contacts, recordView, overview, history, applyChange };
