// Editors only. The user-facing renderer receives typed JSON, never source text.
const { defaults, validate } = require("../../../utils/template-contract");
const tags = { heading: "heading", recordList: "record-list", pager: "pager",
  banner: "banner", tabs: "tabs", meetupList: "meetup-list", primary: "primary" };
const bodyField = { heading: "title", primary: "label", notice: "text" };
function attr(name) {
  if (name === "source") return "items";
  if (name.startsWith("on")) return "bind" + name.slice(2).toLowerCase();
  return name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
}
function binding(name) { return name === "source" || name === "counter"; }
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const escape = value => String(value).replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function compile(source, expectedKey) {
  let at = 0;
  function error(message, index = at) {
    const prefix = source.slice(0, index);
    const line = prefix.split('\n').length;
    const column = index - prefix.lastIndexOf('\n');
    const issue = new Error('第 ' + line + ' 行，第 ' + column + ' 列 · ' + message);
    issue.index = index;
    throw issue;
  }
  if (source.length > 32768) error('源码超过 32768 个字符');
  function read(pattern) {
    pattern.lastIndex = at;
    const match = pattern.exec(source);
    if (!match) return null;
    at = pattern.lastIndex;
    return match[0];
  }
  function decode(value, start) {
    const bad = value.search(/&(?!(?:amp|lt|gt|quot|apos);)/);
    if (bad >= 0) error('请把 & 写作 &amp;', start + bad);
    return value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => entities[name]);
  }
  const space = () => read(/\s*/y);
  function tag() {
    space();
    const start = at;
    if (!read(/</y)) error('需要一个开始标签');
    const name = read(/[a-z][a-z0-9-]*/y);
    if (!name) error('需要小写标签名');
    const props = new Map();
    while (at < source.length) {
      const gap = space();
      const end = read(/\/?>/y);
      if (end) return { start, name, props, closed: end === '/>' };
      if (!gap) error('属性之间需要空格');
      const index = at;
      const key = read(/[a-z][a-z0-9-]*/y);
      if (!key) error('属性名无效或标签缺少 >');
      if (props.has(key)) error('重复属性 ' + key, index);
      if (!read(/\s*=\s*/y)) error('属性后缺少等号');
      const quote = read(/["']/y);
      if (!quote) error('属性值需要加引号');
      const stop = source.indexOf(quote, at);
      if (stop < 0 || source.slice(at, stop).includes('<')) error('属性引号未闭合或包含 <');
      props.set(key, { value: decode(source.slice(at, stop), at), index });
      at = stop + 1;
    }
    error('标签未闭合', start);
  }
  function field(node, key, allowed, limit) {
    const item = node.props.get(key);
    if (!item) error(node.name + ' 缺少 ' + key, node.start);
    node.props.delete(key);
    if (allowed && !allowed.includes(item.value)) error(key + ' 可用值为 ' + allowed.join(' / '), item.index);
    if (limit) checkText(item.value, limit, item.index);
    return item.value;
  }
  function checkText(text, limit, index) {
    if (!text.trim() || Array.from(text).length > limit) error('请填写 1 至 ' + limit + ' 个字符', index);
  }
  function noExtra(node) {
    if (node.props.size) {
      const [key, item] = node.props.entries().next().value;
      error(node.name + ' 不支持属性 ' + key, item.index);
    }
  }
  function body(node, limit) {
    if (node.closed) error(node.name + ' 需要正文', node.start);
    const start = at;
    const value = decode(read(/[^<]*/y), start).trim();
    checkText(value, limit, start);
    const close = '</' + node.name + '>';
    if (!source.startsWith(close, at)) error('需要 ' + close + '，区块内只支持纯文本');
    at += close.length;
    return value;
  }
  const root = tag();
  if (root.name !== 'page' || root.closed) error('根节点应为 <page>…</page>', root.start);
  const pageKey = field(root, 'key');
  noExtra(root);
  if (!Object.prototype.hasOwnProperty.call(defaults, pageKey) || (expectedKey && pageKey !== expectedKey)) {
    error("请保持当前页面的 key 不变", root.start);
  }
  const locations = [];
  const blocks = [];
  space();
  while (!source.startsWith("</page>", at)) {
    if (at === source.length) error("缺少 </page>");
    const node = tag();
    locations.push(node.start);
    if (node.name === "notice") {
      noExtra(node);
      blocks.push({ type: "notice", text: body(node, 240) });
    } else {
      const shape = defaults[pageKey].blocks.find(b => tags[b.type] === node.name);
      if (!shape) error("未注册组件 " + node.name, node.start);
      const content = bodyField[shape.type];
      if (!content && !node.closed) error(node.name + " 应使用 /> 结束", node.start);
      const block = { type: shape.type };
      for (const name of Object.keys(shape)) {
        if (name === "type") continue;
        if (content === name) block[name] = body(node, 24);
        else if (binding(name)) block[name] = field(node, attr(name), ["{{" + shape[name] + "}}"]).slice(2, -2);
        else if (typeof shape[name] === "boolean") block[name] = field(node, attr(name), ["true", "false"]) === "true";
        else block[name] = field(node, attr(name));
      }
      noExtra(node);
      blocks.push(block);
    }
    space();
  }
  at += 7;
  space();
  if (at !== source.length) error("页面结束后还有多余内容");
  try { return validate(pageKey, { schemaVersion: 1, pageKey, blocks }).spec; }
  catch (e) { error(e.message, locations[e.block] ?? at); }
}

function print(input) {
  const spec = validate(input.pageKey, input).spec;
  const lines = ['<page key="' + spec.pageKey + '">'];
  for (const b of spec.blocks) {
    const name = tags[b.type] || "notice";
    const content = bodyField[b.type];
    const attrs = Object.keys(b).filter(k => k !== "type" && k !== content).map(k =>
      attr(k) + '="' + (binding(k) ? "{{" + b[k] + "}}" : escape(b[k])) + '"');
    const gap = attrs.length > 2 ? "\n    " : " ";
    const open = "  <" + name + (attrs.length ? gap + attrs.join(gap) : "");
    lines.push(open + (content ? ">" + escape(b[content]) + "</" + name + ">" : " />"));
  }
  return lines.concat("</page>").join("\n");
}
module.exports = { compile, print };
