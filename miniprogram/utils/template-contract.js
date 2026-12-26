const defaults = require("./template-defaults");

const pages = require("./template-catalog");
const catalog = Object.fromEntries(pages.map(page => [page.key, page]));
const usesSections = key => key !== "feedback.history" && key !== "meetups.list";
const limits = { title: 24, subtitle: 48, label: 16, all: 7, hosted: 7, joined: 7,
  emptyTitle: 24, emptyText: 240, joinedEmptyTitle: 24, joinedEmptyText: 240 };
const owns = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const shareLimits = {
  shareCard: { title: 8, unit: 3, label: 6 }, rulesHeader: { title: 9 },
  shareAction: { label: 7, retry: 7, login: 7 }, inviteSuccess: { signed: 6, guest: 6 },
};

function check(ok, message, index) {
  if (ok) return;
  const error = new Error(message);
  error.block = index;
  throw error;
}

function validate(key, spec, cover = false) {
  check(owns(defaults, key) && spec && spec.pageKey === key && spec.schemaVersion === 1
    && Object.keys(spec).length === 3 && Array.isArray(spec.blocks), "页面标识或模板版本不匹配");
  const expected = defaults[key].blocks;
  const { movable = [], noCover } = catalog[key];
  check(!cover || !noCover, "此页面不支持封面");
  const seen = new Set();
  check(spec.blocks.length <= expected.length + 3, "最多插入三条提示");
  const actions = [];
  let slot = 0;
  const blocks = spec.blocks.map((b, i) => {
    check(b && typeof b === "object", "区块缺失", i);
    if (b.type === "notice") {
      check(slot > 0 && slot < expected.length && Object.keys(b).length === 2 &&
        typeof b.text === "string" && b.text.trim() && Array.from(b.text).length <= 240,
      "提示须在首尾组件之间，正文为 1 至 240 字", i);
      return { type: "notice", text: b.text };
    }
    let shape = expected[slot++];
    if (shape && movable.includes(shape.type) && movable.includes(b.type)) {
      shape = expected.find(candidate => candidate.type === b.type);
    }
    check(!seen.has(b.type), "区块不能重复", i);
    seen.add(b.type);
    check(shape && b.type === shape.type, "组件顺序不匹配，预期 " + (shape ? shape.type : "页面结束"), i);
    // Published templates from before both board games had a history link.
    if ((key === "game.gomoku" || key === "game.xiangqi") && b.type === "entry" &&
        (!owns(b, "history") || b.history === "最近牌局")) b = { ...b, history: shape.history };
    // Old published defaults predate the active theme shown in the appearance row.
    if (key === "account.preferences" && b.type === "example" &&
        (b.hint === "主题与交互偏好保存在本机。" ||
         b.hint === "主题与交互偏好自动保存在本机，游客和登录用户共用；选择「跟随系统」时将自动同步系统默认主题。")) {
      b = { ...b, hint: shape.hint };
    }
    const output = {};
    for (const field of Object.keys(shape)) {
      const value = b[field];
      check(owns(b, field), "缺少字段 " + field, i);
      if (field === "tone") {
        check(["plain", "accent"].includes(value), "tone 只能为 plain 或 accent", i);
      } else if (field === "density") {
        check(["compact", "comfortable"].includes(value), "density 只能为 compact 或 comfortable", i);
      } else if (typeof shape[field] === "boolean") {
        check(typeof value === "boolean", field + " 必须为布尔值", i);
      } else if (["type", "source", "counter"].includes(field) || /^on[A-Z]/.test(field)) {
        check(value === shape[field], field + " 只允许 " + shape[field], i);
        if (/^on[A-Z]/.test(field)) actions.push(value);
      } else {
        const short = key === "account.shareRewards" && shareLimits[b.type]?.[field];
        const max = short || (usesSections(key) ? 120 : limits[field]);
        if (short) check(!/[\r\n]/.test(value), field + " 只能占一行", i);
        check(typeof value === "string" && value.trim() && Array.from(value).length <= max,
          field + " 需要 1 至 " + max + " 字", i);
      }
      output[field] = value;
    }
    check(Object.keys(b).length === Object.keys(shape).length, "存在未注册属性", i);
    return output;
  });
  check(slot === expected.length, "缺少必需组件");
  return { spec: { schemaVersion: 1, pageKey: key, blocks }, actions: actions.sort(),
    contract: usesSections(key) ? 3 : (cover || blocks.length > expected.length ? 2 : 1) };
}

function diff(a, b) {
  const out = [];
  const fields = (left, right, prefix) => {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if (left[key] !== right[key]) out.push({ path: prefix + key,
        before: String(left[key] ?? "（无）"), after: String(right[key] ?? "（无）") });
    }
  };
  if (a.cover !== b.cover) fields({ cover: a.cover || "（无）" }, { cover: b.cover || "（无）" }, "");
  const order = spec => spec.blocks.filter(b => b.type !== "notice").map(b => b.type).join(" → ");
  fields({ order: order(a.spec) }, { order: order(b.spec) }, "");
  // Address fixed slots by type. Inserting a notice should not mark every
  // following component as a replacement.
  function bySlot(spec) {
    const map = new Map();
    let anchor = "", n = 0;
    for (const block of spec.blocks) {
      if (block.type === "notice") {
        map.set(anchor + ".notice[" + n++ + "]", { text: block.text });
      } else {
        anchor = block.type;
        n = 0;
        map.set(anchor, block);
      }
    }
    return map;
  }
  const left = bySlot(a.spec), right = bySlot(b.spec);
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    fields(left.get(key) || {}, right.get(key) || {}, key + ".");
  }
  return out;
}

module.exports = { defaults, validate, diff, pages, catalog, usesSections };
