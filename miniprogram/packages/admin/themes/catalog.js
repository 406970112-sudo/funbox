const { themeCard } = require("../../../utils/theme-card");
const { THEME_STORE_IDS } = require("../../../utils/theme-catalog");

const groups = ["节日主题", "鬼灭之刃"];
const fees = ["不限积分", "免费", "积分兑换"];
const tabs = ["全部", "已上架", "已下架", "已修改"];
const filters = { search: "", group: "", status: 0, fee: 0 };
const onSale = items => items.filter(row => row.enabled).length;
const cost = value => value ? value + " 积分" : "免费";
const metadata = new Map(THEME_STORE_IDS.map(id => {
  const { title, caption, isRole } = themeCard(id);
  const zoom = !isRole && !["new-year", "dragon-boat", "national-day"].includes(id);
  return [id, { id, title, caption, zoom, group: groups[isRole ? 1 : 0], cover: "theme-covers/" + id + ".jpg" }];
}));

// A publish replaces the whole catalog. Never drop an unrecognized theme or
// infer a missing price, even when restoring an older revision.
function snapshot(config) {
  if (!Number.isSafeInteger(config?.revision) || config.revision < 1 ||
      !Array.isArray(config.items) || config.items.length !== metadata.size) return null;
  const seen = new Set();
  let group = 0;
  const items = [];
  for (const row of config.items) {
    const info = metadata.get(row?.id);
    if (!info || seen.has(row.id) || typeof row.enabled !== "boolean" ||
        !Number.isInteger(row.price) || row.price < 0 || row.price > 100000) return null;
    const order = groups.indexOf(info.group);
    if (order < group) return null;
    group = order;
    seen.add(row.id);
    items.push({ ...info, enabled: row.enabled, price: row.price });
  }
  return { revision: config.revision, items };
}

const payload = items => items.map(({ id, price, enabled }) => ({ id, price, enabled }));

function differences(before, after) {
  const original = new Map(before.map(row => [row.id, row]));
  const entries = [];
  for (const row of after) {
    const old = original.get(row.id);
    const lines = [];
    if (row.enabled !== old.enabled) {
      lines.push({ from: old.enabled ? "上架" : "下架", to: row.enabled ? "上架" : "下架" });
    }
    if (row.price !== old.price) lines.push({ from: cost(old.price), to: cost(row.price) });
    if (lines.length) entries.push({ key: row.id, ids: [row.id], title: row.title, cover: row.cover, lines });
  }
  // Restore an entire group order together so each position stays unique.
  for (const group of groups) {
    const previous = before.filter(row => row.group === group);
    const next = after.filter(row => row.group === group);
    const moved = next.filter((row, index) => row.id !== previous[index].id);
    if (!moved.length) continue;
    const lines = moved.map(row => ({
      from: row.title + " · 第 " + (previous.findIndex(old => row.id === old.id) + 1) + " 位",
      to: "第 " + (next.indexOf(row) + 1) + " 位",
    }));
    entries.push({ key: group, ids: moved.map(row => row.id), group, title: group + "排序", lines });
  }
  return entries;
}

function revert(base, draft, entry) {
  if (entry.group) {
    const rows = new Map(draft.map(row => [row.id, row]));
    return draft.map((row, i) => row.group === entry.group ? rows.get(base[i].id) : row);
  }
  return draft.map(row => row.id === entry.key ? base.find(old => old.id === row.id) : row);
}

function list(base, draft, view, entries) {
  const changes = new Set(entries.flatMap(entry => entry.ids));
  const query = view.search.trim().toLowerCase();
  const scoped = draft.filter(row => (!view.group || row.group === view.group)
    && (!view.fee || (view.fee === 1 ? row.price === 0 : row.price > 0))
    && (!query || [row.title, row.caption, row.group, row.id].some(text => text.includes(query))));
  const sets = [scoped, scoped.filter(row => row.enabled), scoped.filter(row => !row.enabled),
    scoped.filter(row => changes.has(row.id))];
  const oldPrices = new Map(base.map(row => [row.id, row.price]));
  const rows = sets[view.status].map(row => ({
    ...row, marked: changes.has(row.id), dirty: oldPrices.get(row.id) !== row.price,
    picked: view.selected.includes(row.id), cost: cost(row.price),
  }));
  return {
    rows, allSelected: rows.length > 0 && rows.every(row => row.picked),
    tabs: tabs.map((title, index) => ({ title, count: sets[index].length })),
    changeCount: entries.length, beforeCount: onSale(base), afterCount: onSale(draft),
  };
}

// State 0 is only used by the batch editor. An empty batch price leaves
// existing prices intact, whereas the literal 0 makes a theme free to claim.
function editRows(items, editor) {
  const { ids, single, state, value } = editor;
  const keep = !single && value === "";
  const invalid = !keep && (!/^\d+$/.test(value) || Number(value) > 100000);
  const changed = [];
  const next = items.map(row => {
    if (invalid || !ids.includes(row.id)) return row;
    const price = keep ? row.price : Number(value);
    const enabled = state === 0 ? row.enabled : state === 1;
    if (row.price === price && row.enabled === enabled) return row;
    const updated = { ...row, price, enabled };
    changed.push(updated);
    return updated;
  });
  const advice = invalid ? "请输入 0 至 100000 之间的整数" :
    state === 2 ? "下架后商城不再展示，已解锁的用户仍可使用。" :
    !keep && !Number(value) ? "发布后可免费领取，不扣积分。" :
    single ? "发布后新价格生效，已解锁的用户无需再次兑换。" : "价格留空时保留原价。仅更新所选主题。";
  return { next, changed, advice, invalid };
}

module.exports = { groups, fees, filters, onSale, cost, snapshot, payload, differences, revert, list, editRows };
