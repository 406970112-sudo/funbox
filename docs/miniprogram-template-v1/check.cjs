// Run from any directory with the repository dependencies installed.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Ajv = require('ajv');
const app = require('../../miniprogram/app.json');

const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const routes = app.pages.concat(app.subPackages.flatMap(pkg => pkg.pages.map(page => pkg.root + '/' + page)));
const templates = require('../../miniprogram/utils/template-catalog');
const registry = new Map(templates.map(page => [page.route, page.key]));
const tabs = new Set(app.tabBar.list.map(tab => tab.pagePath));
const rows = [...read('migration.md').matchAll(/^\| `([^`]+)` \| (?:原生 Tab|\[`([^`]+)`\]\([^)]+\)) \|/gm)];
assert.deepEqual(rows.map(row => row[1]).sort(), routes.sort(), '请同步更新逐页清单');
for (const [, route, key] of rows) {
  assert.equal(tabs.has(route), !key, route);
  assert.equal(registry.get(route), key, route);
}
console.log('Routes:', routes.length, 'Templates:', registry.size, 'Native tabs:', tabs.size);

const valid = new Ajv({ allErrors: true }).compile(require('./template.schema.json'));
for (const file of fs.readdirSync(path.join(__dirname, 'examples')).filter(name => name.endsWith('.json'))) {
  const raw = read('examples/' + file);
  const page = JSON.parse(raw);
  assert.equal(page.pageKey + '.json', file);
  assert.ok(Buffer.byteLength(raw) <= 16384);
  assert.ok(valid(page), JSON.stringify(valid.errors));
  console.log('OK', file);
}

const history = require('./examples/feedback.history.json');
const guide = require('./examples/feedback.guide.screenshot.json');
for (const change of [
  page => { page.schemaVersion = 2; },
  page => { page.blocks[1].source = 'accessToken'; },
  page => { page.blocks[1].onSelect = 'admin.grant'; },
  page => { page.blocks[0].title = ' '; },
  page => { page.blocks[1].url = '/api/v1/feedback'; },
  page => { page.blocks.pop(); },
]) {
  const copy = JSON.parse(JSON.stringify(history));
  change(copy);
  assert.equal(valid(copy), false);
}
assert.equal(valid({ ...guide, blocks: [...guide.blocks, history.blocks[2]] }), false);
assert.equal(valid({ ...guide, pageKey: 'feedback.guide../other' }), false);
console.log('Rejected all 8 invalid templates');

const {compile, print: toSource} = require('./editor/compiler.js');
for (const spec of [history, guide]) {
  const source = read('examples/' + spec.pageKey + '.fbml').trim();
  assert.deepEqual(compile(source), spec);
  assert.equal(toSource(JSON.parse(JSON.stringify(spec))), source);
  assert.deepEqual(compile(toSource(spec)), spec);
}
const markup = toSource(history);
const edited = compile(markup.replace('comfortable', 'compact').replace('"true"', '"false"'));
assert.equal(edited.blocks[1].density, 'compact');
assert.equal(edited.blocks[1].showTime, false);
assert.ok(valid(edited));
assert.throws(() => compile(markup.replace('comfortable', 'big')), /第 5 行/);
assert.throws(() => compile(markup.replace('items=', 'items="x" items=')), /重复属性/);
assert.throws(() => compile(markup.replace('{{items}}', '{{session.token}}')), /items 可用值/);
assert.throws(() => compile(markup.replace('feedback.openDetail', 'admin.grant')), /bindselect 可用值/);
assert.throws(() => compile(markup.replace('</page>', '')), /缺少/);
assert.throws(() => compile(toSource(guide).replace('<notice>', '<script>')), /仅支持/);
assert.throws(() => toSource({...history, url: '/api/v1'}));
assert.throws(() => toSource({...history, schemaVersion: 2}));
const escaped = compile(toSource(guide).replace('</page>', '<notice>2 &lt; 3 &amp; 4 &gt; 1</notice></page>'));
assert.equal(escaped.blocks.at(-1).text, '2 < 3 & 4 > 1');
assert.deepEqual(compile(toSource(escaped)), escaped);
console.log('Source, JSON, round-trip and rejection checks passed');

const documentText = read('README.md');
for (const match of documentText.matchAll(/\]\(([^)]+)\)/g)) {
  assert.ok(fs.existsSync(path.resolve(__dirname, match[1])), match[1]);
}
assert.deepEqual(compile(documentText.split('```xml')[1].split('```')[0]), history);
assert.deepEqual(JSON.parse(documentText.split('```json')[1].split('```')[0]), history);
const seeds = JSON.parse(read('editor/editor.js').split('const examples = ')[1].split(';\n')[0]);
assert.deepEqual(seeds, {history, guide});
console.log('Documentation and offline editor examples match');

const versions = require('./editor/versions.js');
const data = new Map([['funbox.template.demo.v1.guide', JSON.stringify(guide)]]);
const store = {getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v)};
versions.migrate(store);
const first = versions.read(store, guide.pageKey);
assert.equal(first.revisions.length, 1);
assert.deepEqual(first.revisions[0].actions, ['ui.toggle']);
assert.equal(first.revisions[0].contract, 2);
assert.throws(() => compile(toSource(guide).replace('ui.toggle', 'admin.grant')), /bindtap 可用值/);
assert.equal(valid({ ...guide, blocks: [{type:'paragraph', title:'test', text:'test', onTap:'wx.login'}] }), false);
const noAction = compile(toSource(guide).replace(' bindtap="ui.toggle"', ''));
const pic = {digest: '1'.repeat(64), data: 'mock-image'};
const v2 = versions.append(first, 1, guide, pic, '仅换图');
const v3 = versions.append(v2, 2, noAction, pic, '移除点击事件');
assert.equal(Object.keys(v3.images).length, 1);
assert.deepEqual(versions.diff(v2.revisions[0], v2.revisions[1]).map(x=>x.path), ['配图 SHA-256']);
assert.deepEqual(versions.diff(v3.revisions[1], v3.revisions[2]).map(x=>x.path), ['blocks[2].onTap']);
assert.equal(versions.append(v3, 3, noAction, pic, '重复'), v3);
assert.throws(() => versions.append(v3, 2, noAction, null, '过期'), /已有更新/);
assert.throws(() => versions.append(v3, 3, history, null, '跨页面'), /不匹配/);
assert.throws(() => versions.append(v3, 3, noAction, null, '错误恢复', 1), /恢复内容/);
assert.throws(() => versions.checkRevision({...v3,images:{}},v3.revisions[1]), /缺少/);
assert.throws(() => versions.checkRevision(v3,{...v3.revisions[1],actions:[]}), /不兼容/);
const v4 = versions.append(v3, 3, guide, null, '恢复', 1);
assert.deepEqual(v4.revisions.slice(0,3), v3.revisions);
assert.equal(v4.revisions[3].restoredFrom, 1);
assert.deepEqual(versions.diff(v4.revisions[0],v4.revisions[3]), []);
store.setItem(versions.prefix + guide.pageKey, JSON.stringify(v4));
versions.migrate(store);
assert.deepEqual(versions.read(store, guide.pageKey), v4);
console.log('Revision migration, comparison, asset pinning, actions, conflict and restore checks passed');
