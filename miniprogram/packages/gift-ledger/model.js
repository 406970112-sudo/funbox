const reasons = ["婚礼", "白事", "探望", "乔迁", "满月宴", "生日宴", "寿宴", "节日", "升学宴"];
const relations = ["朋友", "亲戚", "同学", "同事", "邻居", "其他"];
const markLabels = { pending: "待回礼", done: "已回礼", none: "" };
const markOf = c => c.mark === "pending" || c.mark === "done" ? c.mark : "none";
// Also cover common custom reasons. Keep in sync with giftledger's record validation.
const restrained = reason => /白事|丧事|奠仪|吊唁|吊孝|安葬|悼唁|丧仪|奠金|吊丧|追思|治丧|丧葬|葬礼|悼念|追悼|慰问|探望|探视|看望|看病|住院|探病|帛金|随奠|丧礼|出殡|丧宴/.test(reason || "");
const emptyFilters = () => ({ direction: "", date: "", reason: "", relation: "" });
const directionName = direction => direction === "in" ? "收到" : "送出";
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

function fenToInput(fen) {
  const abs = Math.abs(Math.trunc(Number(fen) || 0));
  if (!abs) return "";
  const yuan = Math.floor(abs / 100);
  const cents = abs % 100;
  if (!cents) return String(yuan);
  return yuan + "." + String(cents + 100).slice(1).replace(/0$/, "");
}

function totals(list, hidden) {
  let income = 0, outgoing = 0;
  for (const row of list) {
    if (row.direction === "in") income += row.fen;
    else outgoing += row.fen;
  }
  const netFen = income - outgoing;
  const netText = hidden ? "••••"
    : netFen > 0 ? "+¥" + money(netFen)
    : netFen < 0 ? "−¥" + money(-netFen)
    : "¥0";
  const netClass = hidden ? "" : netFen > 0 ? "income" : netFen < 0 ? "outgoing" : "";
  return { count: list.length, income: money(income, hidden), outgoing: money(outgoing, hidden),
    ...(hidden ? {} : { incomeFen: income, outgoingFen: outgoing, netFen }), netText, netClass,
    hasIncome: income > 0, hasOutgoing: outgoing > 0 };
}

function balanceOf(net, count, hidden) {
  if (!count) return { status: "none", detailText: "暂无往来" };
  if (!net) return { status: "even", detailText: "收送持平" };
  return { status: net > 0 ? "income" : "outgoing",
    detailText: (net > 0 ? "收多 ¥" : "送多 ¥") + money(Math.abs(net), hidden) };
}

function decorate(contact) {
  const mark = markOf(contact);
  return { ...contact, mark, markLabel: markLabels[mark], markSource: contact.markSource || 0,
    initial: Array.from(contact.name)[0], tone: (contact.id - 1) % 5,
    subtitle: [contact.relation, contact.memo].filter(Boolean).join(" · ") };
}

function matches(query, ...fields) {
  return !query || fields.some(value => value && value.toLowerCase().includes(query));
}

function contacts(state, text, max, hidden = false, contactFilter = "", netFilter = "") {
  const stats = new Map();
  for (const r of state.records) {
    const stat = stats.get(r.contactId) || { count: 0, net: 0 };
    stat.count++;
    stat.net += r.direction === "in" ? r.fen : -r.fen;
    stats.set(r.contactId, stat);
  }
  const query = text.trim().toLowerCase();
  const markCounts = { all: 0, pending: 0, done: 0, none: 0 };
  const people = [];
  let count = 0;
  for (const c of state.contacts) {
    if (!matches(query, c.name, c.memo, c.relation)) continue;
    const mark = markOf(c);
    markCounts.all++;
    markCounts[mark]++;
    if (contactFilter && mark !== contactFilter) continue;
    const stat = stats.get(c.id) || { count: 0, net: 0 };
    const balance = balanceOf(stat.net, stat.count, hidden);
    if (netFilter && balance.status !== netFilter) continue;
    if (++count <= max) people.push({ ...decorate(c), count: stat.count, balanceBadge: balance.detailText });
  }
  return { people, count, markCounts, hasMore: count > max };
}

function recordView(r, hidden) {
  return { id: r.id, received: r.direction === "in", directionLabel: directionName(r.direction),
    reason: r.reason, restrained: restrained(r.reason), day: dateLabel(r.date, false),
    full: dateLabel(r.date), amount: money(r.fen, hidden) };
}

function filterTags({ direction, reason, relation, date }) {
  return [
    { key: "direction", label: direction && directionName(direction) },
    { key: "reason", label: reason }, { key: "relation", label: relation },
    { key: "date", label: dateLabel(date) },
  ].filter(tag => tag.label);
}

// One selection for the list, draft count, export preview and final export.
function selectRecords(state, { year, query = "", filters = emptyFilters() }) {
  const people = new Map(state.contacts.map(c => [c.id, c]));
  const { direction, reason, date, relation } = filters;
  const text = query.trim().toLowerCase();
  const byYear = year ? state.records.filter(r => r.date.startsWith(year + "-")) : state.records;
  const list = byYear.filter(r => {
    const c = people.get(r.contactId);
    return c && (!direction || direction === r.direction) && (!reason || reason === r.reason) &&
      (!date || date === r.date) && (!relation || relation === c.relation) &&
      matches(text, c.name, c.relation, c.memo, r.reason, r.note);
  });
  const tags = filterTags(filters);
  const scopeLabel = [year ? year + "年" : "全部年份", ...tags.map(tag => tag.label),
    text && "搜索「" + query.trim() + "」"].filter(Boolean).join(" · ");
  return { people, list, byYear, tags, scopeLabel };
}

function rowMapper(people, hidden, fullDate) {
  const names = new Set(), duplicate = new Set();
  for (const c of people.values()) {
    if (names.has(c.name)) duplicate.add(c.name);
    names.add(c.name);
  }
  return r => {
    const c = decorate(people.get(r.contactId));
    const name = c.name + (duplicate.has(c.name) ? " · " + (c.memo || c.relation) : "");
    return { ...recordView(r, hidden), name, initial: c.initial, tone: c.tone,
      subtitle: r.reason + " · " + dateLabel(r.date, fullDate) };
  };
}

// Paginate the rendered rows only. Each subtotal includes the rest of that month or year.
function groupRecords(list, size, max, hidden, mapRow) {
  const groups = [];
  for (let i = 0; i < list.length && i < max;) {
    const start = i, key = list[i].date.slice(0, size);
    while (i < list.length && list[i].date.startsWith(key)) i++;
    groups.push({ key, totals: totals(list.slice(start, i), hidden),
      rows: list.slice(start, Math.min(i, max)).map(mapRow) });
  }
  return groups;
}

function overview(state, options) {
  const { year, query, hidden, max, contactFilter, netFilter } = options;
  const pendingCount = state.contacts.filter(c => c.mark === "pending").length;
  if (options.tab === "contacts") {
    return { pendingCount, totals: totals(state.records, hidden), months: [], subtotal: null,
      ...contacts(state, query, max, hidden, contactFilter, netFilter) };
  }
  const { byYear, list, people, tags } = selectRecords(state, options);
  const years = Array.from(new Set([today().slice(0, 4), ...state.records.map(r => r.date.slice(0, 4))]));
  const months = groupRecords(list, 7, max, hidden, rowMapper(people, hidden, false));
  for (const m of months) m.title = (year ? "" : m.key.slice(0, 4) + "年") + Number(m.key.slice(5)) + "月";
  return { pendingCount, totals: totals(byYear, hidden), people: [], tags, months,
    years: ["全部年份", ...years.sort().reverse().map(y => y + "年")],
    searching: !!(query.trim() || tags.length), subtotal: totals(list, hidden), hasMore: max < list.length };
}

function history(state, contactId, hidden, max) {
  const list = state.records.filter(r => r.contactId === contactId);
  const groups = groupRecords(list, 4, max, hidden, r => recordView(r, hidden));
  for (const group of groups) group.year = group.key;
  const sum = totals(list, hidden);
  const net = list.reduce((n, r) => n + (r.direction === "in" ? r.fen : -r.fen), 0);
  return { groups, totals: sum, balance: balanceOf(net, sum.count, hidden), hasMore: list.length > max };
}

function exportPreview(state, options, max) {
  const { people, list, scopeLabel } = selectRecords(state, options);
  return { count: list.length, scopeLabel, totals: totals(list, options.hidden),
    rows: list.slice(0, max).map(rowMapper(people, options.hidden, true)), hasMore: list.length > max };
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function exportLedger(state, options = {}) {
  const { year } = options;
  const { people, list, scopeLabel } = selectRecords(state, options);
  const sum = totals(list, false);
  const headerLines = [
    `人情簿账单汇总（${scopeLabel}）`,
    `共 ${sum.count} 笔 | 收到 ¥${sum.income} | 送出 ¥${sum.outgoing} | 净差额 ${sum.netText}`,
  ];
  const bodyLines = list.map(r => {
    const c = people.get(r.contactId);
    const sign = r.direction === "in" ? "+" : "−";
    const note = r.note ? `（${r.note}）` : "";
    return `${r.date} ${directionName(r.direction)} ${c.name}（${c.relation}）${r.reason} ${sign}¥${money(r.fen)}${note}`;
  });
  const summaryText = bodyLines.length
    ? [...headerLines, "--------------------", ...bodyLines].join("\n")
    : headerLines.join("\n") + "\n暂无往来记录";
  const csvRows = [
    ["日期", "收送方向", "联系人", "关系", "联系人备注", "事由", "金额(元)", "记录备注"].map(csvCell).join(","),
    ...list.map(r => {
      const c = people.get(r.contactId);
      return [r.date, directionName(r.direction), c.name, c.relation, c.memo || "", r.reason, (r.fen / 100).toFixed(2), r.note || ""].map(csvCell).join(",");
    }),
  ];
  const fileSuffix = year || "all";
  return {
    count: list.length,
    scopeLabel,
    summaryText,
    csv: "\uFEFF" + csvRows.join("\r\n"),
    fileName: `人情簿-${fileSuffix}-${today()}.csv`,
  };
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
  if (change.marks && change.marks.length) {
    const marks = new Map(change.marks.map(m => [m.contactId, m]));
    next.contacts = next.contacts.map(c => {
      const update = marks.get(c.id);
      return update ? { ...c, mark: markOf(update), markSource: update.markSource || 0 } : c;
    });
  }
  return next;
}

module.exports = { reasons, relations, restrained, limit, emptyFilters, directionName, today, dateLabel, parseFen,
  fenToInput, money, totals, matches, decorate, contacts, recordView, selectRecords, overview, history,
  exportPreview, exportLedger, applyChange };
