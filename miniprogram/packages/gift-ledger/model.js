const reasons = ["婚礼", "白事", "探望", "乔迁", "满月宴", "生日宴", "寿宴", "节日", "升学宴"];
const banquetReasons = ["婚礼", "满月宴", "乔迁", "生日宴", "寿宴", "升学宴"];
const relations = ["朋友", "亲戚", "同学", "同事", "邻居", "其他"];
const giftReferences = [
  { group: "普通同事 / 邻居", range: "200 - 500 元", note: "关系日常往来，心意到位即可" },
  { group: "熟悉朋友 / 同学", range: "500 - 800 元", note: "常见选择 600 或 800 等双数金额" },
  { group: "至交好友 / 伴郎伴娘", range: "1,000 - 2,000 元", note: "视交情与当地习俗适当上浮" },
  { group: "亲戚长辈 / 直系亲属", range: "1,000 - 3,000+ 元", note: "优先参考自家以往回礼记录" },
];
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
  const netClass = netFen > 0 ? "income" : netFen < 0 ? "outgoing" : "";
  return { count: list.length, income: money(income, hidden), outgoing: money(outgoing, hidden),
    incomeFen: income, outgoingFen: outgoing, netFen, netText, netClass,
    hasIncome: income > 0, hasOutgoing: outgoing > 0 };
}

function balanceOf(inFen, outFen, count, hidden = false) {
  const netFen = inFen - outFen;
  if (!count) {
    return { status: "none", netFen: 0, badge: "", detailText: "暂无往来记录", suggestedReturn: "" };
  }
  if (netFen > 0) {
    const label = outFen === 0 ? "待回礼" : "收多";
    return {
      status: "owe",
      netFen,
      badge: hidden ? label : label + " ¥" + money(netFen),
      detailText: hidden ? "累计收礼多于送礼" : (outFen === 0 ? "曾收礼 ¥" + money(netFen) + "，尚未回礼" : "收礼比送礼多 ¥" + money(netFen)),
      suggestedReturn: fenToInput(netFen),
    };
  }
  if (netFen < 0) {
    return {
      status: "over",
      netFen,
      badge: hidden ? "多送" : "多送 ¥" + money(-netFen),
      detailText: hidden ? "累计送礼多于收礼" : "送礼比收礼多 ¥" + money(-netFen),
      suggestedReturn: "",
    };
  }
  return {
    status: "even",
    netFen: 0,
    badge: "已平账",
    detailText: "收送金额已持平",
    suggestedReturn: "",
  };
}

function decorate(contact) {
  return { ...contact, initial: Array.from(contact.name)[0], tone: (contact.id - 1) % 5,
    subtitle: [contact.relation, contact.memo].filter(Boolean).join(" · ") };
}

function matches(query, ...fields) {
  return !query || fields.some(value => value.toLowerCase().includes(query));
}

function summarizeContacts(state) {
  const stats = new Map();
  for (const r of state.records) {
    const item = stats.get(r.contactId) || { count: 0, inFen: 0, outFen: 0 };
    item.count += 1;
    if (r.direction === "in") item.inFen += r.fen;
    else item.outFen += r.fen;
    stats.set(r.contactId, item);
  }
  let oweCount = 0;
  for (const c of state.contacts) {
    const item = stats.get(c.id);
    if (item && item.inFen > item.outFen) oweCount += 1;
  }
  return { stats, oweCount };
}

function contacts(state, text, max, hidden = false, balanceFilter = "") {
  const { stats } = summarizeContacts(state);
  const query = text.trim().toLowerCase();
  const matched = state.contacts
    .filter(c => matches(query, c.name, c.memo, c.relation))
    .map(c => {
      const item = stats.get(c.id) || { count: 0, inFen: 0, outFen: 0 };
      const balance = balanceOf(item.inFen, item.outFen, item.count, hidden);
      return { ...decorate(c), count: item.count, inFen: item.inFen, outFen: item.outFen,
        netFen: balance.netFen, balanceStatus: balance.status, balanceBadge: balance.badge };
    });
  const balanceCounts = { all: matched.length, owe: 0, over: 0, even: 0 };
  for (const c of matched) {
    if (c.balanceStatus === "owe") balanceCounts.owe += 1;
    else if (c.balanceStatus === "over") balanceCounts.over += 1;
    else if (c.balanceStatus === "even") balanceCounts.even += 1;
  }
  const list = balanceFilter ? matched.filter(c => c.balanceStatus === balanceFilter) : matched;
  return { people: list.slice(0, max), count: list.length, balanceCounts, hasMore: list.length > max };
}

function recordView(r, hidden) {
  const received = r.direction === "in";
  return { id: r.id, received, directionLabel: directionName(r.direction), reason: r.reason,
    day: dateLabel(r.date, false), full: dateLabel(r.date), amount: money(r.fen, hidden),
    signed: (received ? "+" : "−") + "¥" + money(r.fen, hidden) };
}

function overview(state, options) {
  const { year, query, filters, hidden, max, contactFilter = "" } = options;
  const byYear = state.records.filter(r => !year || r.date.startsWith(year + "-"));
  const { oweCount } = summarizeContacts(state);
  const result = { totals: totals(byYear, hidden), oweCount,
    years: ["全部年份", ...Array.from(new Set([today().slice(0, 4), ...state.records.map(r => r.date.slice(0, 4))])).sort().reverse().map(y => y + "年")] };
  if (options.tab === "contacts") return { ...result, ...contacts(state, query, max, hidden, contactFilter) };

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
  const sum = totals(list, hidden);
  const balance = balanceOf(sum.incomeFen, sum.outgoingFen, sum.count, hidden);
  return { groups, totals: sum, balance, hasMore: list.length > max };
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function exportLedger(state, options = {}) {
  const { year = "", query = "", filters = emptyFilters() } = options;
  const people = new Map();
  for (const c of state.contacts) people.set(c.id, c);
  const { direction = "", reason = "", date = "", relation = "" } = filters || {};
  const text = String(query || "").trim().toLowerCase();
  const list = state.records.filter(r => {
    if (year && !r.date.startsWith(year + "-")) return false;
    const c = people.get(r.contactId);
    if (!c) return false;
    return (!direction || r.direction === direction) && (!reason || reason === r.reason) &&
      (!date || date === r.date) && (!relation || relation === c.relation) &&
      matches(text, c.name, c.relation, c.memo, r.reason, r.note);
  });
  const sum = totals(list, false);
  const scopeLabel = [year ? year + "年" : "全部年份", direction && directionName(direction), reason, relation, dateLabel(date)].filter(Boolean).join(" · ");
  const headerLines = [
    `人情簿账单汇总（${scopeLabel}）`,
    `共 ${sum.count} 笔 | 收礼 ¥${sum.income} | 送礼 ¥${sum.outgoing} | 净差额 ${sum.netText}`,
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
  const previewText = bodyLines.length > 6
    ? [...headerLines, "--------------------", ...bodyLines.slice(0, 6), `… 共 ${bodyLines.length} 笔，复制或导出查看完整账单`].join("\n")
    : summaryText;
  const csvRows = [
    ["日期", "收送方向", "联系人", "关系", "联系人备注", "事由", "金额(元)", "礼金备注"].map(csvCell).join(","),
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
    previewText,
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
  return next;
}

module.exports = { reasons, banquetReasons, relations, giftReferences, limit, emptyFilters, directionName, today, dateLabel, parseFen,
  fenToInput, money, balanceOf, decorate, contacts, recordView, overview, history, exportLedger, applyChange };
