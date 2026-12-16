'use strict';
const examples = {
  "history": {
    "schemaVersion": 1,
    "pageKey": "feedback.history",
    "blocks": [
      {
        "type": "heading",
        "title": "我的反馈",
        "counter": "unreadCount"
      },
      {
        "type": "recordList",
        "source": "items",
        "density": "comfortable",
        "showTime": true,
        "emptyTitle": "暂无反馈记录",
        "emptyText": "提交后的处理进度和回复会显示在这里。",
        "onSelect": "feedback.openDetail"
      },
      {
        "type": "pager",
        "onPrev": "page.prev",
        "onNext": "page.next"
      }
    ]
  },
  "guide": {
    "schemaVersion": 1,
    "pageKey": "feedback.guide.screenshot",
    "title": "怎样提供有用的截图",
    "blocks": [
      {
        "type": "paragraph",
        "title": "保留报错提示",
        "text": "截取操作位置和完整的报错信息，在问题描述里补充操作步骤。"
      },
      {
        "type": "notice",
        "text": "上传前请遮住手机号、姓名和其他个人信息。"
      },
      {
        "type": "paragraph",
        "title": "查看处理进度",
        "text": "提交后可以在「我的反馈」查看状态和回复。",
        "onTap": "ui.toggle"
      }
    ]
  }
};

const $ = id => document.getElementById(id);
const { compile, print: toSource } = FunBoxTemplate;
const source = $('source');
const versions = FunBoxVersions;
const rows = [
  ['笔记搜索结果没有更新','已处理','resolved','12月16日 09:42',true],
  ['建议增加大字模式','处理中','processing','12月14日 15:06'],
  ['节假日卡片显示不全','待处理','pending','12月12日 18:30'],
  ['如何修改默认头像','已处理','resolved','12月10日 11:31'],
  ['希望可以调整常用工具的顺序','处理中','processing','12月09日 15:42']
];
let kind = 'history';
let view, errorAt, dirty, journal, currentKey, cover;
let saving = false;
let pageNumber = 1;
let detail = null;

function add(parent, tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text != null) element.textContent = text;
  parent.appendChild(element);
  return element;
}
function button(parent, name, callback, className = '') {
  const el = add(parent, 'button', className, name);
  el.onclick = callback;
  return el;
}

// No XML parser, source evaluation, HTML insertion or arbitrary requests in the view.
function render(spec, page = $('page'), image = cover) {
  const preview = page !== $('page');
  page.replaceChildren();
  const history = spec.pageKey === 'feedback.history';
  if (image) {
    const art = add(page, 'img', 'cover');
    art.alt = '模板配图';
    art.src = image.data;
  }
  if (!preview) $('screenName').textContent = history ? '反馈记录' : '反馈帮助';
  if (!preview) $('scenario').hidden = !history;
  if (!preview) $('mock').textContent = history ? '模拟数据' : '文章预览';
  if (!history) {
    add(page, 'h2', '', spec.title);
    for (const b of spec.blocks) {
      const box = add(page, 'div', b.type === 'notice' ? 'record note' : 'record');
      if (b.onTap === 'ui.toggle') {
        const control = button(box, b.title, () => {
          body.hidden = !body.hidden;
          control.setAttribute('aria-expanded', String(!body.hidden));
          label.textContent = body.hidden ? '展开' : '收起';
        }, 'fold');
        const label = add(control, 'span', '', '收起');
        control.setAttribute('aria-expanded', 'true');
        const body = add(box, 'p', '', b.text);
      } else {
        if (b.type === 'paragraph') add(box, 'h3', '', b.title);
        add(box, 'p', '', b.text);
      }
    }
    return;
  }
  if (!preview && detail) {
    button(page, '返回列表', () => { detail = null; render(view); }, 'back');
    const card = add(page, 'div', 'record');
    add(card, 'h3', '', detail[0]);
    add(card, 'p', '', detail[1] + ' · ' + detail[3]);
    add(card, 'p', 'time', '模拟详情 · ' + spec.blocks[1].onSelect);
    return;
  }
  const [heading, list, pager] = spec.blocks;
  const title = add(page, 'h2', 'row', heading.title);
  const scenario = preview ? 'list' : $('scenario').value;
  const num = preview ? 1 : pageNumber;
  if (scenario !== 'list') {
    const blank = add(page, 'div', 'record blank');
    if (scenario === 'empty') {
      add(blank, 'h3', '', list.emptyTitle);
      add(blank, 'p', '', list.emptyText);
    } else if (scenario === 'loading') {
      add(blank, 'p', '', '正在加载反馈…');
    } else {
      add(blank, 'p', '', '反馈记录加载失败');
      button(blank, '重试', () => { $('scenario').value = 'list'; render(view); });
    }
    return;
  }
  const model = { unreadCount: rows.filter(r => r[4]).length, items: rows.slice((num-1)*3,num*3) };
  if (model[heading.counter]) add(title, 'span', 'pill', model[heading.counter] + ' 条新回复');
  function dispatch(action, row) {
    switch (action) {
      case 'feedback.openDetail': detail = row; break;
      case 'page.prev': pageNumber = 1; break;
      case 'page.next': pageNumber = 2; break;
      default: return;
    }
    render(view);
  }
  for (const row of model[list.source]) {
    const card = button(page, '', () => dispatch(list.onSelect, row), 'record ' + list.density);
    const top = add(card, 'span', 'row');
    add(top, 'b', '', row[0]);
    add(top, 'span', 'pill ' + row[2], row[1]);
    const bottom = add(card, 'span', 'row time');
    if (list.showTime) add(bottom, 'span', '', row[3]);
    if (row[4]) add(bottom, 'strong', '', '新回复');
  }
  const nav = add(page, 'div', 'paging');
  button(nav, '上一页', () => dispatch(pager.onPrev)).disabled = num === 1;
  add(nav, 'span', '', num + ' / 2');
  button(nav, '下一页', () => dispatch(pager.onNext)).disabled = num === 2;
}
function highlight() {
  const layer = $('highlight');
  layer.replaceChildren();
  if (source.value.length > 32768) {
    layer.textContent = source.value;
    syncScroll();
    return;
  }
  const tokens = /<\/?[a-z-]+|\/?>|(?<![a-z-])[a-z-]+(?=\s*=)|"[^"]*"|'[^']*'/g;
  let pos = 0;
  for (const hit of source.value.matchAll(tokens)) {
    layer.append(source.value.slice(pos, hit.index));
    const t = hit[0];
    add(layer, 'span', /^["']/.test(t) ? 'string' : /^[a-z]/.test(t) ? 'key' : 'tag', t);
    pos = hit.index + t.length;
  }
  layer.append(source.value.slice(pos) + '\n');
  syncScroll();
}
function syncScroll() {
  $('highlight').scrollTop = source.scrollTop;
  $('highlight').scrollLeft = source.scrollLeft;
}
function showSource(on) {
  $('edit').setAttribute('aria-pressed', String(on));
  $('inspect').setAttribute('aria-pressed', String(!on));
  $('inputArea').hidden = !on;
  $('json').hidden = on;
  if (on) syncScroll();
}
function accept(spec) {
  view = spec;
  $('json').textContent = JSON.stringify(spec, null, 2);
  $('size').textContent = new TextEncoder().encode(JSON.stringify(spec)).length + ' B';
  $('status').textContent = '编译通过 · 预览已更新';
  $('status').className = '';
  $('locate').hidden = true;
  $('tryEntry').disabled = $('export').disabled = $('save').disabled = false;
  showRevision();
  render(spec);
}
function update() {
  $('message').textContent = '';
  highlight();
  detail = null;
  try {
    const spec = compile(source.value);
    if ((spec.pageKey === 'feedback.history') !== (kind === 'history')) {
      throw new Error('请从顶部选择对应的页面类型');
    }
    accept(JSON.parse(JSON.stringify(spec)));
  } catch (e) {
    errorAt = e.index ?? 0;
    $('status').textContent = e.message + '。保留上次有效预览。';
    $('status').className = 'bad';
    dirty = true;
    $('dirty').textContent = '未保存';
    $('locate').hidden = false;
    $('tryEntry').disabled = $('export').disabled = $('save').disabled = true;
  }
}
function load(spec) {
  source.value = toSource(spec);
  source.scrollTop = source.scrollLeft = 0;
  pageNumber = 1;
  detail = null;
  $('scenario').value = 'list';
  showSource(true);
  highlight();
  accept(spec);
  $('tip').textContent = kind === 'history'
    ? '试试把 comfortable 改成 compact，或把 show-time 改成 false。'
    : '点击「查看处理进度」展开或收起。试试移除 bindtap="ui.toggle"。';
}
function refreshOptions() {
  const select = $('example');
  while (select.options.length > 2) select.remove(2);
  for (const key of versions.keys(localStorage)) {
    if (key !== examples.guide.pageKey) select.add(new Option(key.slice('feedback.guide.'.length) + ' · 帮助', key));
  }
}
function selectKey(key) {
  currentKey = key;
  kind = key === examples.history.pageKey ? 'history' : 'guide';
  const value = key === examples[kind].pageKey ? kind : key;
  $('example').value = value;
  if (location.hash || value !== 'history') location.replace('#' + value);
}
function showRevision() {
  const head = journal.revisions.at(-1);
  const current = view.pageKey === currentKey;
  dirty = !current || (head
    ? JSON.stringify(view) !== JSON.stringify(head.spec) || (cover?.digest || null) !== head.cover
    : !!cover || JSON.stringify(view) !== JSON.stringify(examples[kind]));
  $('dirty').textContent = (current ? head ? 'v' + head.revision : '示例' : '另存为新页面') + (dirty ? ' · 未保存' : '');
  $('history').disabled = $('reload').disabled = !head;
  $('history').textContent = head ? '版本历史 (' + head.revision + ')' : '版本历史';
  $('pickCover').textContent = cover ? '更换配图' : '添加配图';
  $('removeCover').hidden = !cover;
  $('digest').textContent = cover ? cover.digest.slice(0, 10) : '';
}
function openPage(key) {
  $('message').textContent = '';
  let next;
  try {
    next = versions.read(localStorage, key);
    const head = next.revisions.at(-1);
    if (head) versions.checkRevision(next, head);
    if (!head && !Object.values(examples).some(s => s.pageKey === key)) throw new Error('没有找到该模板');
  } catch (e) {
    $('message').textContent = '无法打开模板 · ' + e.message;
    if (view) { selectKey(currentKey); return; }
    key = examples.history.pageKey;
    next = versions.newJournal(key);
  }
  selectKey(key);
  journal = next;
  const head = journal.revisions.at(-1);
  cover = head ? versions.imageOf(journal, head) : null;
  $('note').value = '';
  load(head?.spec || examples[kind]);
}
function canReplace() {
  return !dirty || confirm('当前修改还未保存，确定替换吗？');
}
function notifyError(e) {
  const message = e.name === 'QuotaExceededError' ? '本机存储空间不足，历史未删除。请先导出 JSON 备份。' : e.message;
  if ($('journal').open) $('restoreInfo').textContent = message;
  else $('message').textContent = message;
}
async function saveRevision(target = null) {
  if (saving || (!target && $('save').disabled)) return;
  const spec = target?.spec || view;
  const image = target ? versions.imageOf(journal, target) : cover;
  const base = spec.pageKey === currentKey ? journal.revisions.length : 0;
  const note = target ? '恢复自 v' + target.revision : $('note').value;
  const editing = view;
  const currentCover = cover;
  const activeJournal = journal;
  saving = true;
  try {
    await versions.verify(image);
    const commit = () => {
      if (view !== editing || currentCover !== cover || journal !== activeJournal || (!target && $('save').disabled)) {
        throw new Error('编辑内容已变化，请重新保存');
      }
      const stored = versions.read(localStorage, spec.pageKey);
      if (!base && stored.revisions.length) throw new Error('该页面已有版本，请先从页面列表中打开再编辑');
      const next = versions.append(stored, base, spec, image, note, target?.revision);
      if (next === stored) throw new Error('模板和配图没有变化，未重复生成版本');
      localStorage.setItem(versions.prefix + spec.pageKey, JSON.stringify(next));
      refreshOptions();
      openPage(spec.pageKey);
      if ($('journal').open) $('journal').close();
      $('message').textContent = (target ? '已恢复 v' + target.revision + '，生成 ' : '已保存为 ') +
        'v' + next.revisions.length + '，已从本机 JSON 重新渲染。';
    };
    if (navigator.locks) await navigator.locks.request(versions.prefix + spec.pageKey, commit);
    else commit();
  } catch (e) { notifyError(e); }
  finally { saving = false; }
}
$('save').onclick = () => saveRevision();
$('reload').onclick = () => { if (canReplace()) openPage(currentKey); };
$('reset').onclick = () => {
  if (canReplace()) {
    cover = null;
    const spec = { ...examples[kind], pageKey: currentKey };
    load(spec);
    $('message').textContent = '已恢复示例内容，原有版本仍可在版本历史中查看。';
  }
};
$('example').onchange = () => {
  if (!canReplace()) { selectKey(currentKey); return; }
  openPage(examples[$('example').value]?.pageKey || $('example').value);
};
$('pickCover').onclick = () => $('coverFile').click();
$('coverFile').onchange = async () => {
  const file = $('coverFile').files[0];
  $('coverFile').value = '';
  if (!file) return;
  const current = journal;
  try {
    if (file.size > 256 * 1024) throw new Error('配图超过 256 KiB');
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const img = await versions.digestImage(data);
    if (current !== journal) return;
    cover = img;
    update();
  } catch (e) { notifyError(e); }
};
$('removeCover').onclick = () => { cover = null; update(); };

function displayChange(value) {
  if (value == null) return '（无）';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
function selectedVersion(id) {
  return journal.revisions[Number($(id).value) - 1];
}
function compareVersions() {
  const a = selectedVersion('fromVersion');
  const b = selectedVersion('toVersion');
  const head = journal.revisions.at(-1);
  const list = $('changes');
  const snapshot = $('snapshot');
  list.replaceChildren();
  snapshot.replaceChildren();
  const changes = versions.diff(a, b);
  if (!changes.length) add(list, 'p', '', '两个版本的内容一致');
  for (const change of changes) {
    const part = add(list, 'section', '');
    add(part, 'code', '', change.path);
    add(part, 'div', 'old', 'v' + a.revision + '　' + displayChange(change.left));
    add(part, 'div', 'new', 'v' + b.revision + '　' + displayChange(change.right));
  }
  $('versionInfo').textContent = 'v' + a.revision + ' · ' + (a.note || '无版本说明') +
    ' · 契约 ' + a.contract + ' · 动作 ' + (a.actions.join('、') || '无') +
    ' · 配图 ' + (a.cover?.slice(0, 10) || '无');
  $('restore').disabled = !versions.diff(a, head).length;
  $('restoreInfo').textContent = $('restore').disabled ? '与当前版本内容一致' :
    '将 v' + a.revision + ' 恢复为 v' + (head.revision + 1) + '，保留所有历史';
  try {
    const image = versions.imageOf(journal, a);
    const screen = add(snapshot, 'div', 'screen');
    render(a.spec, screen, image);
    screen.inert = true;
    const details = add(snapshot, 'details', '');
    add(details, 'summary', '', '查看源码');
    add(details, 'pre', '', toSource(a.spec));
  } catch (e) {
    $('restore').disabled = true;
    $('restoreInfo').textContent = e.message;
  }
}
function toggleSnapshot(on) {
  $('showDiff').setAttribute('aria-pressed', String(!on));
  $('showSnapshot').setAttribute('aria-pressed', String(on));
  $('changes').hidden = on;
  $('snapshot').hidden = !on;
}
$('history').onclick = () => {
  $('journalKey').textContent = currentKey + ' · 已保存 ' + journal.revisions.length + ' 个本机版本';
  for (const id of ['fromVersion','toVersion']) {
    const select = $(id);
    select.replaceChildren();
    for (const r of [...journal.revisions].reverse()) {
      const label = 'v' + r.revision + (r === journal.revisions.at(-1) ? '（当前）' : '') +
        ' · ' + new Date(r.savedAt).toLocaleString('zh-CN', { hour12: false }) + (r.note ? ' · ' + r.note : '');
      select.add(new Option(label, r.revision));
    }
  }
  $('fromVersion').selectedIndex = journal.revisions.length > 1 ? 1 : 0;
  toggleSnapshot(journal.revisions.length === 1);
  compareVersions();
  $('journal').showModal();
};
$('closeJournal').onclick = () => $('journal').close();
$('showDiff').onclick = () => toggleSnapshot(false);
$('showSnapshot').onclick = () => toggleSnapshot(true);
$('fromVersion').onchange = $('toVersion').onchange = compareVersions;
$('restore').onclick = () => {
  if (canReplace()) saveRevision(selectedVersion('fromVersion'));
};
$('scenario').onchange = () => { detail = null; pageNumber = 1; render(view); };
$('edit').onclick = () => showSource(true);
$('inspect').onclick = () => showSource(false);
$('locate').onclick = () => {
  showSource(true);
  source.focus();
  source.setSelectionRange(errorAt, Math.min(source.value.length, errorAt+1));
  const layer = $('highlight');
  const saved = source.value;
  layer.textContent = saved.slice(0, errorAt);
  const marker = add(layer, 'span', '', '·');
  source.scrollTop = marker.offsetTop - source.clientHeight / 3;
  highlight();
};
$('export').onclick = () => {
  const link = document.createElement('a');
  const payload = cover ? { format: 'funbox.page/1', spec: view, cover } : view;
  link.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  link.download = view.pageKey + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  if (!file) return;
  $('file').value = '';
  try {
    if (file.size > 420000) throw new Error('模板文件过大');
    const payload = JSON.parse(await file.text());
    const bundle = payload?.format === 'funbox.page/1';
    const spec = versions.canonical(bundle ? payload.spec : payload);
    const image = bundle ? { data: payload.cover.data, digest: payload.cover.digest } : null;
    await versions.verify(image);
    if (!canReplace()) return;
    const parent = spec.pageKey === examples.history.pageKey ? examples.history.pageKey : examples.guide.pageKey;
    const saved = versions.read(localStorage, spec.pageKey);
    openPage(saved.revisions.length ? spec.pageKey : parent);
    cover = image;
    load(spec);
    $('message').textContent = '导入成功，保存后才会写入版本历史。';
  } catch (e) { $('message').textContent = '导入失败 · ' + e.message; }
};
source.oninput = () => { showSource(true); update(); };
source.onscroll = syncScroll;
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    $('save').click();
  }
});
window.addEventListener('beforeunload', e => {
  if (dirty) { e.preventDefault(); e.returnValue = true; }
});
try {
  versions.migrate(localStorage);
  refreshOptions();
} catch (e) {
  console.warn('本机存档无法迁移', e.message);
}
const start = location.hash.slice(1);
openPage(start === 'guide' || start === 'history' ? examples[start].pageKey :
  /^feedback[.]guide[.][a-z][a-z0-9-]{0,39}$/.test(start) ? start : examples.history.pageKey);
