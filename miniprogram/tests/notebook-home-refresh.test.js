const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  let definition, token = 'account-a', response = { notes: [{ id: 'n1', bookId: 'life', title: '原笔记', pinned: false }] };
  let defer, fail;
  const urls=[], writes=[], toasts=[];
  const format = require('../packages/notebook/utils/notebook-format');
  const api = {
    listNotebookBooks: async () => [{ id: 'life', name: '生活', noteCount: response.notes.length, color: '#2d5bff' }],
    listNotebookNotes: async () => { if (defer) await defer; if (fail) throw fail; return response; },
    getNotebookSecurity: async () => response.security || {},
    unlockNotebook: async () => { if (fail) throw fail; },
    updateNotebookNote: (id, patch) => new Promise((resolve, reject) => {
      writes.push({id, patch, reject, finish:()=>resolve({...pinned(id),...patch})});
    }),
    notebookErrorMessage: e => e.message,
    isNotebookUnauthorized: e => e.statusCode === 401,
  };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../packages/notebook/index/index.js'), 'utf8'), {
    require(id) {
      if (id.endsWith("/page-entry")) return require("../utils/page-entry");
      if (id.endsWith("/template-share")) return require("../utils/template-share");
      if (id.endsWith("/template-host")) return require("./helpers/native-controller.cjs");
      if (id === '../utils/notebook-api') return api;
      if (id === '../utils/notebook-format') return format;
      if (id.endsWith('/sheet-motion')) return require('../utils/sheet-motion');
      return { getAccessToken: () => token, getStoredUser: () => null, clearSession() {} };
    },
    Page: value => { definition = value; }, setTimeout, clearTimeout,
    wx: { showShareMenu() {}, stopPullDownRefresh() {}, navigateTo:({url})=>urls.push(url), showToast:({title})=>toasts.push(title) },
  });
  const patches = [];
  const page = { ...definition, data: { ...definition.data, isLoggedIn: true }, setData(patch) { patches.push(patch); Object.assign(this.data, patch); } };
  page.onLoad();
  return { page, patches, urls, writes, toasts, response: value => { response = value; }, token: value => { token = value; }, fail: value => { fail = value; }, defer() { let resolve; defer = new Promise(done => { resolve = done; }); return resolve; } };
}

test('first load shows loading but return keeps current rows while refreshing', async () => {
  const s=setup(); await s.page.loadNotes();
  assert.equal(s.patches[0].loading, true);
  s.page.onHide(); s.page._active=true;
  const rows=s.page.data.recentNotes, resolve=s.defer();
  s.patches.length=0;
  const pending=s.page.loadNotes();
  assert.equal(s.page.data.loading, false);
  assert.equal(s.page.data.recentNotes, rows);
  resolve(); await pending;
  assert.ok(s.patches.every(p=>p.loading!==true));
});

test('unchanged background response never replaces list arrays', async () => {
  const s=setup(); await s.page.loadNotes(); s.patches.length=0;
  await s.page.loadNotes();
  assert.ok(s.patches.every(p=>!Object.hasOwn(p,'recentNotes') && !Object.hasOwn(p,'pinnedNotes')));
});

test('background refresh applies edits, pin and deletion without full loading', async () => {
  const s=setup(); await s.page.loadNotes();
  s.response({notes:[{id:'n1',bookId:'life',title:'修改后',pinned:true}]});
  await s.page.loadNotes(); assert.equal(s.page.data.pinnedNotes[0].displayTitle,'修改后'); assert.equal(s.page.data.recentNotes.length,0);
  s.response({notes:[]}); await s.page.loadNotes();
  assert.equal(s.page.data.pinnedNotes.length,0); assert.equal(s.page.data.hasNotes,false);
  assert.equal(s.patches.filter(p=>p.loading===true).length,1);
});

test('empty loaded list also refreshes silently, transient failure keeps content', async () => {
  const s=setup(); s.response({notes:[]}); await s.page.loadNotes(); s.patches.length=0;
  s.fail(new Error('网络不可用')); await s.page.loadNotes();
  assert.equal(s.page.data.error,''); assert.equal(s.page.data.loading,false);
  assert.ok(s.patches.every(p=>p.loading!==true));
});

test('initial failure remains visible and stale hidden responses are ignored', async () => {
  const s=setup(); s.fail(new Error('网络不可用')); await s.page.loadNotes(); assert.equal(s.page.data.error,'网络不可用');
  s.fail(null); const resolve=s.defer(); const pending=s.page.loadNotes(); s.page.onHide(); resolve(); await pending;
  assert.equal(s.page.data.recentNotes.length,0);
});

test('account change clears previous account rows before first fetch', async () => {
  const s=setup(); s.page.onShow(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.page.data.recentNotes.length,1);
  s.page.onHide(); s.token('account-b'); const resolve=s.defer();
  s.page.onShow(); assert.equal(s.page.data.recentNotes.length,0); assert.equal(s.page.data.loading,true);
  resolve(); await new Promise(done=>setImmediate(done));
});

test('return through onShow keeps the selected notebook and unchanged rows', async () => {
  const s=setup(); await s.page.onShow();
  s.page.changeFilter({currentTarget:{dataset:{id:'life'}}});
  const rows=s.page.data.recentNotes;
  s.page.onHide(); const resolve=s.defer(); s.patches.length=0;
  const pending=s.page.onShow();
  assert.equal(s.page.data.activeBookId,'life');
  assert.equal(s.page.data.recentNotes,rows);
  assert.equal(s.page.data.loading,false);
  resolve(); await pending;
  assert.equal(s.page.data.recentNotes,rows);
  assert.ok(s.patches.every(p=>p.loading!==true));
});

test('background network failure retains existing notes; unauthorized clears them', async () => {
  const s=setup(); await s.page.loadNotes();
  const rows=s.page.data.recentNotes;
  s.fail(new Error('网络不可用')); await s.page.loadNotes();
  assert.equal(s.page.data.recentNotes,rows); assert.equal(s.page.data.error,'');
  s.fail(Object.assign(new Error('登录失效'),{statusCode:401})); await s.page.loadNotes();
  assert.equal(s.page.data.isLoggedIn,false); assert.equal(s.page.data.recentNotes.length,0);
});

const tap = dataset => ({currentTarget:{dataset}});
const pinned = (id = 'camp') => ({
  id, bookId: 'life', title: '周末露营清单', pinned: true,
  checklist: ['帐篷', '折叠椅', '相机', '电池', '睡袋'].map((text, i) => ({id: 't' + i, text, done: i === 0})),
});
const task = (i, id = 'camp') => tap({id, taskId: 't' + i, index: i});

async function start(notes = [pinned()]) {
  const s = setup();
  s.response({notes});
  await s.page.onShow();
  return s;
}

test('首页沿用当前分类，新建清单、笔记和搜索都传递相同的分类', async () => {
  const {page, urls} = await start();
  page.createChecklist();
  page.changeFilter(tap({id:'life'}));
  assert.equal(page.data.activeBookName, '生活');
  page.openSearch(); page.createNote(); page.createChecklist();
  const [first, search, note, list] = urls.map(url => new URL(url, 'https://example.test'));
  assert.equal(first.searchParams.has('bookId'),false);
  assert.equal(first.searchParams.get('checklist'),'1');
  assert.equal(search.pathname,'/packages/notebook/search/index');
  for (const url of [search,note,list]) assert.equal(url.searchParams.get('bookId'),'life');
  assert.equal(note.searchParams.has('checklist'),false);
  assert.equal(list.searchParams.get('checklist'),'1');
  assert.equal(list.pathname,'/packages/notebook/editor/index');
});

test('首页按原清单 ID 操作，最多预览三项，支持展开与撤销', async () => {
  const {page, writes} = await start();
  const card = () => page.data.pinnedNotes[0];
  assert.equal(card().pending.map(t => t.id).join(), 't1,t2,t3');
  page.toggleCompleted(tap({id:'camp'}));
  assert.equal(card().expanded, true);
  const saving = page.toggleQuickTask(task(2));
  assert.equal(card().checklistDone,2);
  assert.equal(card().pending.map(t => t.id).join(), 't1,t3,t4');
  assert.deepEqual(Object.keys(writes[0].patch),['checklist']);
  assert.equal(writes[0].patch.checklist[2].done,true);
  assert.ok(page.data.quickFeedback);
  page.undoQuickTask();
  assert.equal(card().checklistDone,1);
  assert.equal(writes.length,1);
  writes[0].finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes.length,2);
  assert.equal(writes[1].patch.checklist[2].done,false);
  writes[1].finish();
  await saving;
  assert.equal(card().checklistDone,1);
  assert.equal(page.data.quickFeedback,'');
  assert.equal(card().expanded,true);
});

test('同一篇连续修改串行提交，不同清单独立保存，失败只回滚未确认项', async () => {
  const {page,writes,toasts} = await start([pinned(),pinned('another')]);
  const first = page.toggleQuickTask(task(1));
  page.toggleQuickTask(task(2));
  const other = page.toggleQuickTask(task(1,'another'));
  assert.equal(writes.length,2);
  writes[1].finish(); await other;
  writes[0].finish();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(writes[2].patch.checklist[1].done,true);
  assert.equal(writes[2].patch.checklist[2].done,true);
  writes[2].reject(new Error('网络异常'));
  await first;
  assert.equal(page.data.pinnedNotes.find(n=>n.id==='camp').checklistDone,2);
  assert.equal(page.data.pinnedNotes.find(n=>n.id==='another').checklistDone,2);
  assert.ok(toasts.length);
  page.onHide();
  assert.equal(page.data.quickFeedback,'');
});

test('隐藏置顶区时仍能找到笔记，加密笔记绝不在首页暴露内容或提交勾选', async () => {
  const {page,writes} = await start([{...pinned(), encrypted:true, locked:false, body:'私密正文',tags:['隐私']}]);
  assert.equal(page.data.pinnedNotes[0].locked,true);
  assert.doesNotMatch(JSON.stringify(page.data.pinnedNotes),/露营|私密正文|帐篷|隐私/);
  await page.toggleQuickTask(task(1));
  assert.equal(writes.length,0);
  page.data.tpl={sections:{notebooks:{showPinned:false}}};
  page.applyFilter();
  assert.equal(page.data.pinnedNotes.length,0);
  assert.equal(page.data.recentNotes[0].id,'camp');
});

test('撤权或切号后不再发送后续修改，迟到的失败不能影响新账号', async () => {
  for (const change of ['revoke','switch','unload']) {
    const {page,writes,token,toasts} = await start();
    const saving = page.toggleQuickTask(task(1));
    page.toggleQuickTask(task(2));
    if (change === 'switch') token('account-b');
    if (change === 'revoke') page.onAccessRevoked('hidden');
    if (change === 'unload') page.onUnload();
    writes[0].finish();
    await saving;
    assert.equal(writes.length,1);
    assert.equal(toasts.length,0);
    if (change === 'revoke') {
      assert.equal(page.data.pinnedNotes.length,0);
      assert.equal(page.data.quickFeedback,'');
    }
    page.onHide();
  }
});

test('勾选期间的旧刷新结果不能覆盖确认后的清单，401 会清空账号数据', async () => {
  const {page,writes,defer,response} = await start();
  const release = defer();
  const refresh = page.loadNotes();
  const saving = page.toggleQuickTask(task(1));
  release();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(page.data.pinnedNotes[0].checklistDone,2);
  const saved = {...pinned(), checklist:writes[0].patch.checklist};
  response({notes:[saved]});
  writes[0].finish(); await saving; await refresh;
  assert.equal(page.data.pinnedNotes[0].checklistDone,2);
  const losingAccess = page.toggleQuickTask(task(3));
  writes[1].reject({statusCode:401});
  await losingAccess;
  assert.equal(page.data.pinnedNotes.length,0);
  assert.equal(page.data.isLoggedIn,false);
  assert.equal(page.data.quickFeedback,'');
});

test('勾选后点标题等保存完成再打开一次，避免读到旧的清单', async () => {
  const {page, writes, urls} = await start();
  page.toggleQuickTask(task(2));
  const open = page.openNote(tap({id:'camp'}));
  await page.openNote(tap({id:'camp'}));
  assert.equal(urls.length, 0);
  writes[0].finish();
  await open;
  assert.deepEqual(urls, ['/packages/notebook/detail/index?id=camp']);
  page.onHide();
});

test('离开首页期间勾选保存失败，离线返回时也要还原上次成功保存的进度', async () => {
  const {page, writes, fail} = await start();
  const saving = page.toggleQuickTask(task(1));
  page.onHide();
  const offline = new Error('网络异常');
  writes[0].reject(offline);
  await saving;
  fail(offline);
  await page.onShow();
  assert.equal(page.data.pinnedNotes[0].checklistDone, 1);
  assert.equal(page.data.quickFeedback, '');
});

test('登录失效后清空解锁表单及笔记缓存', async () => {
  const {page, fail} = await start();
  page.openSecurity();
  page.beginSecurityUnlock();
  page.onSecurityPasswordInput({detail:{value:'example'}});
  fail({statusCode:401});
  await page.submitSecurityUnlock();
  assert.equal(page.data.isLoggedIn,false);
  assert.equal(page.data.securityPassword,'');
  assert.equal(page.data.showSecuritySheet,false);
  assert.equal(page.data.pinnedNotes.length,0);
  assert.equal(page._notes.length,0);
});

test('已过期的解锁不再显示，离开首页清除输入中的密码', async () => {
  const {page, response} = await start();
  response({notes:[],security:{hasPassword:true,unlocked:true,expiresAt:new Date(Date.now()+60000).toISOString()}});
  await page.loadNotes();
  assert.equal(page.data.securityUnlocked,true);
  page.openSecurity();
  page.beginPasswordChange();
  page.onSecurityPasswordInput({detail:{value:'current'}});
  page.onSecurityNewPasswordInput({detail:{value:'new'}});
  page.onHide();
  assert.equal(page.data.securityPassword,'');
  assert.equal(page.data.securityNewPassword,'');
  assert.equal(page.data.securityUnlocked,false);
  response({notes:[],security:{hasPassword:true,unlocked:true,expiresAt:new Date(Date.now()-1000).toISOString()}});
  await page.onShow();
  assert.equal(page.data.securityUnlocked,false);
});
