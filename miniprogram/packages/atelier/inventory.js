const metadata = require("./catalog");
const { chinaTime } = require("../../utils/meetup-entry");

const groups = [
  ["all", "全部"], ["frame", "头像框"], ["bubble", "气泡"], ["nick", "昵称"],
  ["entry", "入场"], ["card", "名片"], ["win", "获胜"],
].map(([id, name]) => ({ id, name }));
const wishes = ["谢谢陪伴", "好运连连", "新年快乐", "友谊长存", "天天开心", "恭喜获胜"];
const termsOf = product => (product.prices || []).map((price, i) => {
  const days = product.days?.[i] || 0;
  return { price, days, label: days ? days + " 天" : "永久" };
}).filter(t => Number.isSafeInteger(t.price) && t.price >= 0 && Number.isSafeInteger(t.days) && t.days >= 0);
function duration(until) {
  if (!until) return "永久有效";
  const date = chinaTime(until);
  return date.date + " " + date.time + " 到期";
}

// Rebuild after every response. Only individually owned items count towards the set or album.
function inventory(snapshot, now = snapshot.now) {
  const { owned = {}, equipped = {}, saved = [] } = snapshot;
  const owns = id => !!owned[id] && (!owned[id].until || owned[id].until > now);
  const week = owns("pass-week") ? owned["pass-week"].until : 0;
  const month = owns("pass-month") ? owned["pass-month"].until : 0;
  const catalog = new Map(snapshot.catalog.map(p => [p.id, p]));
  const all = [];
  for (const local of metadata) {
    const p = catalog.get(local.id);
    if (!p) continue;
    const terms = termsOf(p);
    if (!terms.length) continue;
    const slot = local.slot || p.slot;
    const purchased = owns(p.id);
    const temporary = local.group === "look" && !local.limited
      ? Math.max(month, ["frame", "bubble", "nick"].includes(slot) ? week : 0) : 0;
    const pass = !purchased && temporary > now;
    const until = purchased ? owned[p.id].until : temporary;
    const valid = purchased || pass;
    const active = valid && (local.group === "pass" || !!local.unit || equipped[slot] === p.id);
    const ended = !!p.saleUntil && p.saleUntil <= now;
    const status = active ? (local.unit ? "已生成" : "使用中") :
      pass ? "体验卡可用" : purchased ? "已拥有" : ended ? "已结束" : "";
    all.push({
      ...local, name: p.name, slot: slot || "", price: terms[0].price, terms, saved: saved?.includes(p.id),
      unavailable: !!p.unavailable,
      targetPlacement: ["home","discover","profile","recent"].includes(p.targetPlacement) ? p.targetPlacement : "discover",
      saleUntil: p.saleUntil || 0, ended, owned: purchased, pass, valid, active, status, until,
      duration: duration(until), term: local.unit ? "每" + local.unit + "一次" : terms[0].days ? terms[0].label : "永久有效",
    });
  }
  const set = all.find(p => p.id === "set");
  const pieces = all.filter(p => p.group === "look" && p.id !== "set");
  const members = pieces.filter(p => p.limited);
  if (set) {
    // The service has already applied all credits to set.price.
    const credits = members.reduce((sum, p) => sum + (p.owned ? p.price : 0), 0);
    const full = catalog.get("set").originalPrice || set.price + credits;
    const standalone = members.reduce((sum, p) => sum + p.price, 0);
    const discount = Math.min(full, credits);
    const complete = members.length === metadata.filter(p => p.limited && p.id !== "set").length;
    set.owned = set.valid = complete && members.every(p => p.owned);
    set.active = set.owned && members.every(p => p.active);
    set.ended = set.ended || !complete || members.some(p => p.ended);
    set.status = set.active ? "使用中" : set.owned ? "已拥有" : set.ended ? "已结束" : "";
    Object.assign(set, { full, discount, standalone, savings: Math.max(0, standalone - full) });
  }
  const slots = {};
  for (const p of pieces) if (p.active) slots[p.slot] = p;
  const nextExpiry = [...Object.values(owned).map(p => p.until), ...all.map(p => p.saleUntil)]
    .filter(t => t > now).sort((a, b) => a - b)[0];
  return { all, pieces, set, members, slots, nextExpiry, pass: month ? "全套装扮体验卡" : week ? "高级装扮体验卡" : "" };
}

function wardrobe(data, model) {
  const { pieces, members, set, slots, pass } = model;
  const regular = pieces.filter(p => !p.limited);
  const saved = pieces.filter(p => p.saved);
  const usable = pieces.filter(p => p.valid);
  const pool = data.view === "closet" ? usable : data.savedOnly ? saved : regular;
  const album = data.view !== "album" ? [] : [{ id: "limited", title: "新春限定", list: members },
    ...groups.slice(1).map(g => ({ id: g.id, title: g.name, list: regular.filter(p => p.slot === g.id) })),
  ].map(g => ({
    ...g, count: g.list.filter(p => p.owned).length, total: g.list.length,
    list: g.list.filter(p => !data.collectedOnly || p.owned),
  })).filter(g => g.list.length);
  return {
    set: set || null, members, album, slots, pass, usableCount: usable.length, wearingCount: Object.keys(slots).length,
    total: pieces.filter(p => p.owned).length, limitedCount: members.filter(p => p.owned).length,
    seriesCount: pieces.length, normalCount: regular.length, saveCount: saved.length,
    list: pool.filter(p => data.group === "all" || p.slot === data.group),
    closing: set?.saleUntil ? chinaTime(set.saleUntil - 1).date : "",
  };
}

function collection(data, model, roomOpen) {
  const { view, ownedOnly } = data;
  const extra = view === "tools" || view === "games";
  const items = model.all.filter(p => (p.group === view || (view === "tools" && p.group === "pass")) &&
    (!extra || !ownedOnly || p.owned) && (roomOpen || p.key !== "poster"));
  const categories = [{ id: "all", label: "全部" }];
  if (extra) {
    if (items.some(p => p.group === "pass")) categories.push({ id: "pass", label: "体验卡" });
    for (const p of items) if (p.group === view && !categories.some(c => c.id === p.key)) {
      categories.push({ id: p.key, label: p.app });
    }
  }
  const category = categories.some(c => c.id === data.category) ? data.category : "all";
  return {
    category, categories, list: items.filter(p => p.group === view && (category === "all" || p.key === category)),
    passes: items.filter(p => p.group === "pass" && (category === "all" || category === "pass")),
  };
}

function detail(data, model, now) {
  const p = model.all.find(item => item.id === data.id);
  if (!p) return null;
  const period = p.terms[data.period] ? data.period : 0;
  const term = p.terms[period];
  const start = p.owned && p.until ? p.until : now;
  const until = term.days ? duration(start + term.days * 86400000) : p.unit ? p.term : duration(0);
  const siblings = p.key ? model.all.filter(q => q.key === p.key) : [];
  const other = p.group === "pass" && model.all.find(q => q.group === "pass" && p.id !== q.id && q.owned);
  const overlap = other ? other.name + " " + other.duration + "。两张卡分别计时，重叠天数不会顺延。" : "";
  const showOwned = p.valid && (!data.renew || !p.until);
  const canGive = p.group === "look" && !p.ended && p.id !== "set";
  return {
    focus: p, period, term, price: term.price, until, siblings, overlap, showOwned, canGive,
    slots: model.slots, members: p.id === "set" ? model.members : [],
    closing: p.saleUntil ? chinaTime(p.saleUntil - 1).date : "",
  };
}

module.exports = { groups, wishes, inventory, wardrobe, collection, detail };
