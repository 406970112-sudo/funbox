const { item, recipes, recipeFor } = require("../../../utils/table-props");

const DEFAULT_GROUP = "经典互动";
const limits = [
  { key: "cooldownMs", label: "最小间隔", min: 500, max: 10000, unit: "毫秒" },
  { key: "burstWindowSec", label: "时间窗", min: 3, max: 60, unit: "秒" },
  { key: "burstLimit", label: "窗内发送上限", min: 1, max: 10, unit: "次" },
];
const prices = [
  { key: "unlockPrice", label: "永久解锁", min: 0, max: 100000, unit: "积分", hint: "首次解锁时扣除" },
  { key: "usePrice", label: "单次消耗", min: 0, max: 10000, unit: "积分", hint: "每次发送时扣除" },
];
const order = { key: "sortOrder", label: "排序值", min: 0, max: 100000, unit: "", hint: "数字越小越靠前" };
const fields = [{ key: "enabled", label: "上架状态" }, ...prices, { key: "groupName", label: "所属分组" }, order];
const feeFilters = ["不限积分", "完全免费", "使用扣分", "解锁付费"];
const tabs = ["全部", "已上架", "已下架", "已修改"];
const filters = { search: "", group: "", status: 0, fee: 0 };
const dialogFields = {
  frequency: limits.map(f => ({ ...f, hint: `${f.min} – ${f.max} ${f.unit}` })),
  single: [...prices, order], batch: prices,
};

function numberValue(field, value) {
  if (!/^\d+$/.test(String(value))) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= field.min && n <= field.max ? n : null;
}

function prepare(config) {
  return {
    revision: config.revision,
    settings: { ...config.settings },
    items: config.items.map((p, index) => {
      const icon = item(p.id);
      const num = p.number || (icon.n >= 12 ? icon.n - 3 : icon.n >= 0 ? icon.n + 1 : index + 1);
      const name = p.name || icon.name || p.id;
      return {
        ...p, name, groupName: p.groupName || DEFAULT_GROUP, number: num, code: String(num).padStart(2, "0"),
        icon: icon.n >= 0 ? icon : null, brief: icon.brief || name.slice(-2),
      };
    }),
  };
}

// 组合技沿用对战配方。未上架的道具仍可试看，免费贴纸没有独立配置项。
function combos(items, editingId, enabled) {
  const states = new Map(items.map(p => [p.id, p.enabled]));
  if (editingId) states.set(editingId, enabled);
  return recipes.flatMap(r => {
    const board = recipeFor(r, true);
    if (editingId && ![r.from, board.from, r.to].includes(editingId)) return [];
    // 叩指谢茶在棋局里由功夫茶发起。编辑功夫茶时只显示对应的棋局效果。
    const first = item(editingId === board.from ? board.from : r.from), counter = item(r.to);
    if (![first, counter].every(p => p.sticker || states.has(p.id))) return [];
    const active = id => states.get(id) !== false && states.get(r.to) !== false;
    const boardFirst = first.id !== board.from && states.has(board.from) ? item(board.from).name : "";
    return [{ id: r.id, name: r.name, line: r.line, first, counter, enabled: active(first.id),
      boardFirst, boardEnabled: active(board.from) }];
  });
}

function payload(base, draft) {
  const originals = new Map(base.items.map(p => [p.id, p]));
  return {
    revision: base.revision, settings: { ...draft.settings },
    items: draft.items.map(({ id, enabled, unlockPrice, usePrice, sortOrder, groupName }) => {
      const row = { id, enabled, unlockPrice, usePrice, sortOrder };
      // Clients talking to an older server can still submit ordinary price changes.
      if (groupName !== originals.get(id).groupName) row.groupName = groupName;
      return row;
    }),
  };
}

function label(field, value) {
  if (field.key === "enabled") return value ? "上架" : "下架";
  if (field.unit === "积分" && value === 0) return "免费";
  return String(value) + (field.unit || "");
}

// Changes are keyed by id, never by the position in a filtered or reordered view.
function diff(base, draft) {
  const byId = new Map(base.items.map(p => [p.id, p]));
  const result = [];
  function compare(prev, next, list, name, id) {
    for (const f of list) {
      const before = prev[f.key], after = next[f.key];
      if (before === after) continue;
      result.push({ id, key: f.key, title: f.label, name, uid: id + ":" + f.key,
        before: label(f, before), after: label(f, after) });
    }
  }
  compare(base.settings, draft.settings, limits, "发送频率", "");
  for (const p of draft.items) {
    const prev = byId.get(p.id);
    if (prev) compare(prev, p, fields, p.name, p.id);
  }
  return result;
}

function review(changes, expanded) {
  const groups = new Map();
  for (const row of changes) {
    if (!groups.has(row.key)) groups.set(row.key, []);
    groups.get(row.key).push(row);
  }
  return Array.from(groups, ([key, rows]) => {
    const same = rows.every(r => r.after === rows[0].after);
    return {
      key, title: rows[0].title + (same ? " → " + rows[0].after : ""),
      rows, compact: rows.length >= 4, open: expanded.includes(key),
    };
  });
}

function match(p, q) {
  if (/^#?\d+$/.test(q)) return Number(q.replace(/^#/, "")) === p.number;
  return !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) ||
    p.brief.toLowerCase().includes(q) || p.groupName.toLowerCase().includes(q);
}

function cost(p) {
  if (!p.enabled) return "已下架";
  if (p.usePrice) return p.usePrice + " 分/次";
  return p.unlockPrice ? "解锁后免费" : "免费";
}

function catalog(data, changes) {
  const { items, group, status, fee, search, selected, collapsed, mode, view } = data;
  const picked = new Set(selected);
  const dirty = new Map();
  for (const { id, key } of changes) {
    if (!dirty.has(id)) dirty.set(id, {});
    dirty.get(id)[key] = true;
  }
  const q = search.trim().toLowerCase();
  const all = new Map();
  const counts = [0, 0, 0, 0], rows = [];
  for (const p of items) {
    if (!all.has(p.groupName)) {
      all.set(p.groupName, { name: p.groupName, icon: p.icon, brief: p.brief, total: 0, enabled: 0, picked: 0,
        closed: collapsed.includes(p.groupName), rows: [] });
    }
    const section = all.get(p.groupName);
    section.total++;
    if (group && group !== p.groupName || !match(p, q)) continue;
    if (fee === 1 && (p.unlockPrice || p.usePrice) || fee === 2 && !p.usePrice || fee === 3 && !p.unlockPrice) continue;
    const modified = dirty.has(p.id);
    const tests = [true, p.enabled, !p.enabled, modified];
    tests.forEach((yes, i) => { if (yes) counts[i]++; });
    if (!tests[status]) continue;
    const row = { ...p, picked: picked.has(p.id), modified, cost: cost(p) };
    if (modified && view === "list") row.edited = dirty.get(p.id);
    rows.push(row);
    section.rows.push(row);
    if (row.picked) section.picked++;
    if (row.enabled) section.enabled++;
  }
  const sections = Array.from(all.values());
  const visible = mode === "sort" ? data.sortItems.map((p, i) => ({ ...p, position: i + 1 })).filter(p => match(p, q)) : rows;
  const grid = mode !== "sort" && view === "grid";
  const selectedCount = rows.filter(p => p.picked).length;
  return {
    grid, count: visible.length, groupNames: sections.map(s => s.name),
    options: sections.map(({ name, total, icon, brief }) => ({ name, total, icon, brief })),
    tabs: tabs.map((title, index) => ({ title, count: counts[index] })),
    sections: grid ? sections.filter(s => s.rows.length) : [], rows: grid ? [] : visible,
    allSelected: !!rows.length && selectedCount === rows.length, partial: selectedCount > 0 && selectedCount < rows.length,
    changed: changes.length > 0, changeCount: changes.length, frequencyChanged: dirty.has(""),
  };
}

function move(items, id, to) {
  const from = items.findIndex(p => p.id === id);
  if (from < 0 || from === to || to < 0 || to >= items.length || !Number.isInteger(to)) return items;
  const next = items.slice();
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

function editPatch(editor, groupNames) {
  const { type, values, state, groupChoice, newName } = editor;
  const patch = {};
  for (const f of dialogFields[type]) {
    const raw = values[f.key];
    if (type === "batch" && raw === "") continue;
    const value = numberValue(f, raw);
    if (value === null) return { error: `${f.label}须为 ${f.min} 至 ${f.max} 的整数` };
    patch[f.key] = value;
  }
  if (type !== "frequency") {
    if (state !== 0) patch.enabled = state === 1;
    if (groupChoice === "新建分组…") {
      const name = newName.trim();
      if (!/^[a-zA-Z0-9一-龥]{1,6}$/.test(name) || name === "全部分组" || name === "不修改") {
        return { error: "分组名可填 1 至 6 个汉字、字母或数字" };
      }
      if (groupNames.includes(name)) return { error: "分组已存在，请直接选择" };
      patch.groupName = name;
    } else if (groupChoice && groupChoice !== "不修改") patch.groupName = groupChoice;
  }
  return { patch };
}

module.exports = { limits, prices, order, feeFilters, filters, dialogFields, numberValue, prepare, combos, payload, diff,
  review, catalog, move, editPatch };
