// Offline proof of concept: deliberately small, two-level markup grammar.
// Only this module knows the source language. The renderer consumes data.
const FunBoxTemplate = (() => {
  const MAX_BYTES = 16384;
  const bytes = text => new TextEncoder().encode(text).length;
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const escape = value => String(value).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function compile(source) {
    let at = 0;
    function error(message, index = at) {
      const prefix = source.slice(0, index);
      const line = prefix.split('\n').length;
      const column = index - prefix.lastIndexOf('\n');
      const issue = new Error('第 ' + line + ' 行，第 ' + column + ' 列 · ' + message);
      issue.index = index;
      throw issue;
    }
    if (bytes(source) > 32768) error('源码超过 32 KiB');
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
      const value = decode(read(/[^<]*/y), start);
      checkText(value, limit, start);
      const close = '</' + node.name + '>';
      if (!source.startsWith(close, at)) error('需要 ' + close + '，区块内只支持纯文本');
      at += close.length;
      return value;
    }
    const root = tag();
    if (root.name !== 'page' || root.closed) error('根节点应为 <page>…</page>', root.start);
    const pageKey = field(root, 'key');
    const history = pageKey === 'feedback.history';
    if (!history && !/^feedback\.guide\.[a-z][a-z0-9-]{0,39}$/.test(pageKey)) {
      error('仅支持 feedback.history 或 feedback.guide.文章标识', root.start);
    }
    const spec = { schemaVersion: 1, pageKey };
    if (!history) spec.title = field(root, 'title', null, 24);
    noExtra(root);
    spec.blocks = [];
    const slots = ['heading', 'record-list', 'pager'];
    space();
    while (!source.startsWith('</page>', at)) {
      if (at === source.length) error('缺少 </page>');
      const node = tag();
      const get = (key, options, size) => field(node, key, options, size);
      if (history && node.name !== slots[spec.blocks.length]) {
        error('列表页依次需要 heading、record-list、pager', node.start);
      }
      if (!history && !['paragraph', 'notice'].includes(node.name)) error('帮助页仅支持 paragraph 和 notice', node.start);
      if (spec.blocks.length === 12) error('最多 12 个区块', node.start);
      let block;
      switch (node.name) {
        case 'heading':
          block = { type: 'heading', title: body(node, 24), counter: get('counter', ['{{unreadCount}}']).slice(2, -2) };
          break;
        case 'record-list':
          if (!node.closed) error('record-list 需要以 /> 结束', node.start);
          block = {
            type: 'recordList', source: get('items', ['{{items}}']).slice(2, -2),
            density: get('density', ['comfortable', 'compact']),
            showTime: get('show-time', ['true', 'false']) === 'true',
            emptyTitle: get('empty-title', null, 24), emptyText: get('empty-text', null, 240),
            onSelect: get('bindselect', ['feedback.openDetail'])
          };
          break;
        case 'pager':
          if (!node.closed) error('pager 需要以 /> 结束', node.start);
          block = { type: 'pager', onPrev: get('bindprev', ['page.prev']), onNext: get('bindnext', ['page.next']) };
          break;
        case 'paragraph':
          block = { type: 'paragraph', title: get('title', null, 24), text: body(node, 240) };
          if (node.props.has('bindtap')) block.onTap = get('bindtap', ['ui.toggle']);
          break;
        case 'notice':
          block = { type: 'notice', text: body(node, 240) };
          break;
      }
      noExtra(node);
      spec.blocks.push(block);
      space();
    }
    if (history && spec.blocks.length !== 3) error('缺少 ' + slots[spec.blocks.length]);
    if (!spec.blocks.length) error('请至少添加一个区块');
    at += '</page>'.length;
    space();
    if (at !== source.length) error('页面结束后还有多余内容');
    if (bytes(JSON.stringify(spec)) > MAX_BYTES) error('编译结果超过 16 KiB', 0);
    return spec;
  }

  // The stored JSON is authoritative. Reject unknown fields and non-canonical types.
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    return Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
  }
  function print(spec) {
    if (bytes(JSON.stringify(spec)) > MAX_BYTES || !Array.isArray(spec?.blocks) || spec.blocks.length > 12) {
      throw new Error('模板结构或大小不符合要求');
    }
    const history = spec.pageKey === 'feedback.history';
    const title = history ? '' : ' title="' + escape(spec.title) + '"';
    const lines = ['<page key="' + escape(spec.pageKey) + '"' + title + '>'];
    for (const b of spec.blocks) {
      switch (b.type) {
        case 'heading':
          lines.push('  <heading counter="{{unreadCount}}">' + escape(b.title) + '</heading>');
          break;
        case 'recordList':
          lines.push('  <record-list', '    items="{{items}}"',
            '    density="' + escape(b.density) + '"', '    show-time="' + escape(b.showTime) + '"',
            '    empty-title="' + escape(b.emptyTitle) + '"', '    empty-text="' + escape(b.emptyText) + '"',
            '    bindselect="feedback.openDetail" />');
          break;
        case 'pager': lines.push('  <pager bindprev="page.prev" bindnext="page.next" />'); break;
        case 'paragraph': {
          const action = b.onTap ? ' bindtap="ui.toggle"' : '';
          lines.push('  <paragraph title="' + escape(b.title) + '"' + action + '>' + escape(b.text) + '</paragraph>');
          break;
        }
        case 'notice': lines.push('  <notice>' + escape(b.text) + '</notice>'); break;
        default: throw new Error('无法识别的组件');
      }
    }
    lines.push('</page>');
    const source = lines.join('\n');
    if (!equal(spec, compile(source))) throw new Error('模板字段、动作或版本不匹配');
    return source;
  }
  return { compile, print };
})();
if (typeof module !== 'undefined') module.exports = FunBoxTemplate;
