const defaults = require("./template-defaults");

const limits = { title: 24, subtitle: 48, label: 16, all: 7, hosted: 7, joined: 7,
  emptyTitle: 24, emptyText: 240, joinedEmptyTitle: 24, joinedEmptyText: 240 };
const owns = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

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
    const shape = expected[slot++];
    check(shape && b.type === shape.type, "组件顺序不匹配，预期 " + (shape ? shape.type : "页面结束"), i);
    const output = {};
    for (const field of Object.keys(shape)) {
      const value = b[field];
      check(owns(b, field), "缺少字段 " + field, i);
      if (limits[field]) {
        check(typeof value === "string" && value.trim() && Array.from(value).length <= limits[field],
          field + " 需要 1 至 " + limits[field] + " 字", i);
      } else if (field === "density") {
        check(["compact", "comfortable"].includes(value), "density 只能为 compact 或 comfortable", i);
      } else if (typeof shape[field] === "boolean") {
        check(typeof value === "boolean", field + " 必须为布尔值", i);
      } else {
        check(value === shape[field], field + " 只允许 " + shape[field], i);
        if (field.startsWith("on")) actions.push(value);
      }
      output[field] = value;
    }
    check(Object.keys(b).length === Object.keys(shape).length, "存在未注册属性", i);
    return output;
  });
  check(slot === expected.length, "缺少必需组件");
  return { spec: { schemaVersion: 1, pageKey: key, blocks }, actions: actions.sort(),
    contract: cover || blocks.length > expected.length ? 2 : 1 };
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

module.exports = { defaults, validate, diff };
