const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const editor = path.resolve(__dirname, '../packages/notebook/editor');
const source = fs.readFileSync(path.join(editor, 'index.js'), 'utf8');
const template = fs.readFileSync(path.join(editor, 'index.wxml'), 'utf8');

function load(api = {}, wxPatch = {}, authPatch = {}) {
  let definition;
  const timers = new Map();
  let timerId = 0;
  const calls = [];
  const wx = { showToast() {}, showModal: options => calls.push(options), navigateBack() {}, ...wxPatch };
  vm.runInNewContext(source, {
    Page: value => { definition = value; }, wx,
    require: request => request.endsWith("/page-entry") ? require("../utils/page-entry") :
      request.endsWith("/template-share") ? require("../utils/template-share") :
      request.endsWith("/template-host") ? require("./helpers/native-controller.cjs") : ({
      '../utils/notebook-api': {
        listNotebookBooks: async () => [{ id: 'life', name: '生活' }],
        getNotebookSecurity: async () => ({ hasPassword: false }),
        notebookErrorMessage: error => error.message || error.code,
        isNotebookUnauthorized: error => error.statusCode === 401,
        isNotebookLockedError: error => error.code === 'locked',
        ...api,
      },
      '../utils/notebook-format': { bookTheme: () => ({ fill: '#e8eeff', ink: '#2455ff' }) },
      '../utils/notebook-draft': require('../packages/notebook/utils/notebook-draft'),
      '../../../utils/sheet-motion': require('../utils/sheet-motion'),
      '../../../utils/auth': { getAccessToken: () => 'token', clearSession() {}, ...authPatch },
      '../../../utils/ui-motion': { reduceMotionEnabled: () => Boolean(wx.getStorageSync?.('funboxMahjongReducedMotionV1')) },
    }[request] || {}),
    setTimeout: fn => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: id => timers.delete(id),
  });
  const page = { ...definition, data: { ...definition.data, isLoggedIn: true, loading: false },
    setData(patch) { this.data = { ...this.data, ...patch }; } };
  page._active = true;
  page.noteId = '';
  page._dirty = false;
  return { page, calls, timers };
}

function loadedNote(patch = {}) {
  return { id: 'n1', bookId: 'life', title: '周末', body: '去山里走走', checklist: [], tags: [], ...patch };
}

function device() {
  const storage = new Map(), alerts = [];
  const platform = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, JSON.parse(JSON.stringify(value))),
    removeStorageSync: key => storage.delete(key),
    enableAlertBeforeUnload: ({message}) => alerts.push(message),
    disableAlertBeforeUnload: () => alerts.push(''),
  };
  const open = async (user, api = {}, id='n1') => {
    const {page} = load({
      getNotebookNote: async () => loadedNote({updatedAt:'v1'}),
      updateNotebookNote: async (_id, payload) => loadedNote(payload),
      ...api
    }, platform, {getStoredUser: () => ({id:user})});
    await page.onLoad({id});
    return page;
  };
  return {storage, platform, open, alerts};
}

test('a new note focuses the title once, without writing a blank note', async () => {
  const { page, timers } = load();
  await page.onLoad();
  assert.match(template, /id="note-title"[^>]*focus="{{focusTitle}}"/);
  assert.equal(page.data.focusTitle, true);
  assert.equal(page.data.checklist.length, 0);
  page.onHide();
  await page.onShow();
  assert.equal(page.data.focusTitle, false);
  assert.equal(timers.size, 0);
  assert.equal(page._dirty, false);
});

test('quick checklist opens in the requested book with one focused, unsaved row and Enter adds the next', async () => {
  const { page, timers } = load({
    listNotebookBooks: async () => [{ id: 'work', name: '工作' }, { id: 'life', name: '生活' }],
  });
  await page.onLoad({ bookId: 'life', checklist: '1' });
  assert.equal(page.data.selectedBookId, 'life');
  assert.equal(page.data.checklist.length, 1);
  assert.equal(page.data.focusChecklistId, page.data.checklist[0].id);
  assert.equal(page.data.focusTitle, false);
  assert.equal(page._dirty, false);
  assert.equal(timers.size, 0);
  const first = { currentTarget: { dataset: { index: 0 } } };
  page.onChecklistConfirm(first);
  assert.equal(page.data.checklist.length, 1);
  page.onHide();
  await page.onShow();
  assert.equal(page.data.checklist.length, 1);
  assert.equal(page.data.focusChecklistId, '');
  page.onChecklistInput({ ...first, detail: { value: '买牛奶' } });
  page.onChecklistConfirm(first);
  assert.equal(page.data.checklist.length, 2);
  assert.equal(page.data.focusChecklistId, page.data.checklist[1].id);
  assert.equal(page.data.checklist[0].text, '买牛奶');
  assert.equal(page._dirty, true);
});

test('quick entry does not append an item to an existing note or a recovered draft', async () => {
  const { platform } = device();
  const auth = { getStoredUser: () => ({ id: 'A' }) };
  const existing = load({ getNotebookNote: async () => loadedNote() }, platform, auth).page;
  await existing.onLoad({ id: 'n1', checklist: '1' });
  assert.equal(existing.data.checklist.length, 0);
  assert.equal(existing.data.focusTitle, false);
  const { draftSlot } = require('../packages/notebook/utils/notebook-draft');
  draftSlot(platform, 'A', '').write(loadedNote({ encrypted: false }), '');
  const page = load({}, platform, auth).page;
  await page.onLoad({ checklist: '1' });
  assert.equal(page.data.showDraft, true);
  assert.equal(page.data.checklist.length, 0);
  assert.equal(page.data.focusChecklistId, '');
  page.restoreDraft();
  assert.equal(page.data.title, '周末');
  assert.equal(page.data.checklist.length, 0);
  assert.equal(page.data.focusTitle, false);
  const next = load({}, platform, auth).page;
  await next.onLoad({ checklist: '1' });
  next.discardDraft();
  assert.equal(next.data.checklist.length, 1);
  assert.equal(next.data.focusChecklistId, next.data.checklist[0].id);
  assert.equal(next._dirty, false);
});

test('revoked access cannot initialize a quick checklist after loading', async () => {
  let resolveBooks;
  const { page, timers } = load({ listNotebookBooks: () => new Promise(resolve => { resolveBooks = resolve; }) });
  const loading = page.onLoad({ checklist: '1' });
  page.onAccessRevoked('hidden');
  resolveBooks([{ id: 'life', name: '生活' }]);
  await loading;
  assert.equal(page.data.checklist.length, 0);
  assert.equal(page.data.focusChecklistId, '');
  assert.equal(page.data.focusTitle, false);
  assert.equal(timers.size, 0);
});

test('unsent drafts survive unloading only under the original account, until restored and saved', async () => {
  const {storage, open} = device();
  const first = await open('A', {updateNotebookNote: async () => {throw new Error('offline');}});
  first.onBodyInput({detail:{value:'最后一句'}});
  first.onUnload();
  await first._savePromise;
  assert.equal(storage.size,1);
  const stranger = await open('B');
  assert.equal(stranger.data.showDraft,false);
  stranger.onUnload();
  const again = await open('A');
  assert.equal(again.data.showDraft,true);
  assert.equal(again.data.body,'去山里走走');
  again.restoreDraft();
  assert.equal(again.data.body,'最后一句');
  assert.equal(await again.saveNow(),true);
  assert.equal(storage.size,0);
});

test('restoring a stale draft creates a copy and never overwrites newer server edits', async () => {
  const {storage,open}=device();
  const first = await open('A', {updateNotebookNote:async()=>{throw new Error('timeout');}});
  first.onTitleInput({detail:{value:'旧草稿'}});
  await first.saveNow({silent:true});
  const writes = [];
  const next = await open('A',{
    getNotebookNote:async()=>loadedNote({updatedAt:'v2',title:'云端版本'}),
    createNotebookNote:async p=>{writes.push(p.title);return loadedNote({...p,id:'duplicate'});},
    updateNotebookNote:async()=>{writes.push('update');}
  });
  assert.equal(next.data.draftAsCopy,true);
  next.restoreDraft();
  await next.saveNow();
  assert.deepEqual(writes,['旧草稿']);
  assert.equal(storage.size,0);
});

test('an unsent new note can be discarded without creating a note', async () => {
  const {storage,open}=device();
  const first = await open('A', {createNotebookNote:async()=>{throw new Error('offline');}}, '');
  first.onBodyInput({detail:{value:'计划'}});
  first.onHide();
  await first._savePromise;
  const next = await open('A',{},'');
  assert.equal(next.data.showDraft,true);
  next.discardDraft();
  assert.equal(next.data.showDraft,false);
  assert.equal(next.data.body,'');
  assert.equal(storage.size,0);
});

test('encrypting removes any previous plaintext draft and guards a failed save before leaving', async () => {
  const {storage,open,alerts}=device();
  let offline = true;
  const page = await open('A',{updateNotebookNote:async (_id,payload)=>{
    if (offline) throw new Error('offline');
    return loadedNote(payload);
  }});
  page.onBodyInput({detail:{value:'普通便签'}});
  await page.saveNow({silent:true});
  assert.equal(storage.size,1);
  await page.applyEncryption();
  page.onBodyInput({detail:{value:'私密输入'}});
  await page.saveNow({silent:true});
  assert.equal(storage.size,0);
  assert.match(alerts.at(-1), /未保存|尚未保存/);
  offline=false;
  assert.equal(await page.saveNow(),true);
  assert.equal(alerts.at(-1),'');
  assert.equal(storage.size,0);
});

test('a failed encryption check pauses both saves until the user explicitly decides', async () => {
  const {storage, open, alerts} = device();
  const writes = [];
  let checks = 0;
  const page = await open('A', {
    getNotebookSecurity: async () => {
      if (++checks === 2) throw new Error('offline');
      return {hasPassword: false};
    },
    updateNotebookNote: async (_, payload) => { writes.push(payload); return loadedNote(payload); },
  });
  page.onBodyInput({detail: {value: '本次要加密'}});
  page.backupDraft();
  assert.equal(storage.size, 1);
  await page.toggleEncryption();
  assert.equal(page.data.encrypted, false);
  assert.equal(page.data.encryptionSetupFailed, true);
  page.onHide();
  await page.onShow();
  assert.equal(storage.size, 0);
  assert.equal(writes.length, 0);
  assert.match(alerts.at(-1), /未保存|尚未保存/);
  await page.retrySave();
  assert.equal(page.data.showPasswordModal, true);
  assert.equal(page.data.encryptionSetupFailed, false);
});

test('an unexpected unencrypted acknowledgement never downgrades the next save', async () => {
  const {storage, open} = device();
  const writes = [];
  const page = await open('A', {
    updateNotebookNote: async (_, payload) => {
      writes.push(payload.encrypted);
      return loadedNote({...payload, encrypted: false});
    },
  });
  await page.applyEncryption();
  assert.equal(page.data.encrypted, true);
  assert.equal(page.data.saveState, 'error');
  assert.deepEqual(writes, [true]);
  assert.equal(storage.size, 0);
});

test('a stale editor cannot replace or clear another draft revision', () => {
  const {platform} = device();
  const {draftSlot} = require('../packages/notebook/utils/notebook-draft');
  const [old, latest] = [1, 2].map(() => draftSlot(platform, 'A', 'n'));
  const payload = {title:'笔记',body:'第一版',tags:[],checklist:[],encrypted:false};
  assert.ok(old.write(payload, 'v1'));
  latest.read();
  assert.ok(latest.write({...payload, body:'第二版'}, 'v1'));
  assert.equal(old.write(payload, 'v1'), false);
  assert.equal(old.clear(), false);
  assert.equal(latest.read().payload.body, '第二版');
});

test('account switching during editing clears private overlays and backs up only to the original account', async () => {
  const {storage, platform, open} = device();
  let user = 'A';
  const {page} = load({getNotebookNote:async()=>loadedNote({updatedAt:'v1'})}, platform, {
    getAccessToken: () => user, getStoredUser: () => ({id:user}),
    clearSession() {assert.fail('the new login must survive');},
  });
  await page.onLoad({id:'n1'});
  page.onBodyInput({detail:{value:'未保存的普通笔记'}});
  page.setData({showTagModal:true, showBookSheet:true, tagDraft:'私有标签', tags:['当前标签']});
  user = 'B';
  await page.onShow();
  assert.equal(page.data.isLoggedIn, false);
  assert.equal(page.data.tagDraft, '');
  assert.equal(page.data.showTagModal || page.data.showBookSheet, false);
  assert.equal(page.data.books.length + page.data.tags.length, 0);
  assert.equal(storage.size, 1);
  assert.equal((await open('B')).data.showDraft, false);
  const original = await open('A');
  original.restoreDraft();
  assert.equal(original.data.body, '未保存的普通笔记');
});

test('401 clears all editor sheets, saved fields and passwords without making a plaintext backup for encrypted notes', async () => {
  const {storage,open} = device();
  const page = await open('A', {
    getNotebookNote:async()=>loadedNote({encrypted:true, tags:['私有标签']}),
    updateNotebookNote:async()=>{ throw {statusCode:401}; },
  });
  page.onTitleInput({detail:{value:'私有笔记'}});
  page.setData({showPasswordModal:true, passwordValue:'abc123', passwordConfirm:'abc123', showTagModal:true, tagDraft:'私有标签',showBookSheet:true});
  await page.saveNow({silent:true});
  assert.equal(storage.size, 0);
  assert.equal(page.data.isLoggedIn, false);
  assert.equal(page.data.showTagModal || page.data.showBookSheet || page.data.showPasswordModal, false);
  assert.equal(page.data.books.length + page.data.tags.length, 0);
  assert.equal(page.data.title + page.data.body + page.data.tagDraft + page.data.passwordValue + page.data.passwordConfirm, '');
  for (const field of ['showTagModal','showBookSheet','showPasswordModal']) {
    assert.ok(template.includes('wx:if="{{isLoggedIn && ' + field + '}}"'));
  }
});

test('clearing all contents of an existing note leaves the validation error visible on return', async () => {
  const {open} = device();
  const page = await open('A');
  page.onTitleInput({detail:{value:''}});
  page.onBodyInput({detail:{value:''}});
  assert.equal(await page.saveNow(), false);
  page.onHide();
  await page.onShow();
  assert.equal(page.data.saveState, 'error');
  assert.equal(page.data.saveLabel, '笔记不能为空');
  page.onBodyInput({detail:{value:'有效正文'}});
  assert.equal(await page.saveNow(), true);
  assert.equal(page.data.saveState, 'saved');
});

test('editor ignores legacy media without download or destructive API calls', async () => {
  let mediaCalls = 0;
  const { page } = load({
    getNotebookNote: async () => loadedNote({ media: [{ id: 'old-image', kind: 'image' }, { id: 'old-audio', kind: 'audio' }] }),
    downloadNotebookMedia: async () => { mediaCalls++; },
    deleteNotebookMedia: async () => { mediaCalls++; },
    updateNotebookNote: async (_id, payload) => { assert.equal('media' in payload, false); return loadedNote(payload); },
  });
  page.noteId = 'n1';
  await page.loadEditor();
  assert.equal(mediaCalls, 0);
  assert.equal(page.data.body, '去山里走走');
  assert.equal('images' in page.data, false);
  assert.equal('audio' in page.data, false);
  page.onBodyInput({ detail: { value: '更新正文' } });
  await page.saveNow();
  assert.equal(mediaCalls, 0);
});

test('editor has only checklist and tag tools with no media lifecycle', () => {
  const { page } = load();
  for (const name of ['chooseImages', 'removeImage', 'setupRecorder', 'toggleRecording', 'playAudio', 'deleteAudio', 'hydrateImages', 'prepareAudio']) assert.equal(page[name], undefined);
  assert.doesNotMatch(source, /NotebookMedia|createInnerAudioContext|getRecorderManager|chooseMedia/);
  assert.doesNotMatch(template, /图片|语音|录音|chooseImages|toggleRecording|<image/);
  assert.match(template, /class="writing-sheet"/);
  assert.match(template, /name="checklist"/);
  assert.match(template, /name="tag"/);
  assert.doesNotMatch(template, /<picker/);
});

test('failed autosave preserves text, checklist, tags and retry dirty state', async () => {
  const { page } = load({ updateNotebookNote: async () => { throw new Error('网络不可用'); } });
  page.applyLoadedNote(loadedNote({ checklist: [{ id: 'c1', text: '带水', done: false }], tags: ['旅行'] }), []);
  page.onBodyInput({ detail: { value: '这些输入要保留' } });
  assert.equal(await page.saveNow({ silent: true }), false);
  assert.equal(page.data.body, '这些输入要保留');
  assert.equal(page.data.checklist[0].text, '带水');
  assert.equal(page.data.tags[0], '旅行');
  assert.equal(page._dirty, true);
  assert.equal(page.data.saveState, 'error');
  assert.equal(Boolean(page.data.saveConfirmed), false);
});

test('edits during an in-flight save are saved without replacing newer input', async () => {
  const releases = [];
  const payloads = [];
  let startSecond;
  const secondStarted = new Promise(resolve => { startSecond = resolve; });
  const { page } = load({ updateNotebookNote: async (_id, payload) => {
    payloads.push(payload);
    if (payloads.length === 2) startSecond();
    await new Promise(resolve => { releases.push(resolve); });
    return loadedNote(payload);
  } });
  page.applyLoadedNote(loadedNote(), []);
  assert.equal(Boolean(page.data.saveConfirmed), false);
  page.onBodyInput({ detail: { value: '第一版' } });
  const saved = page.saveNow();
  page.onBodyInput({ detail: { value: '第二版' } });
  releases[0]();
  await secondStarted;
  assert.equal(page.data.saveState, 'saving');
  assert.equal(Boolean(page.data.saveConfirmed), false);
  releases[1]();
  assert.equal(await saved, true);
  assert.equal(payloads.length, 2);
  assert.equal(payloads[1].body, '第二版');
  assert.equal(page.data.body, '第二版');
  assert.equal(page.data.saveConfirmed, true);
});

test('checklist motion targets only an explicit check and respects the preference on return', async () => {
  let reduced = false;
  const { page } = load({}, { getStorageSync: () => reduced });
  page.applyLoadedNote(loadedNote({ checklist: [{ id: 'c1', text: '带水', done: true }, { id: 'c2', text: '带钥匙', done: false }] }), []);
  const first = { currentTarget: { dataset: { index: '0' } } };
  const second = { currentTarget: { dataset: { index: '1' } } };
  assert.equal(Boolean(page.data.checklistMotionItemId), false);
  page.toggleChecklist(second);
  assert.equal(page.data.checklistMotionItemId, 'c2');
  assert.equal(page.data.checklistDone, 2);
  const firstPop = page.data.checklistCountMotion;
  assert.ok(firstPop);
  page.toggleChecklist(first);
  assert.equal(Boolean(page.data.checklistMotionItemId), false);
  assert.notEqual(page.data.checklistCountMotion, firstPop);
  page._dirty = false;
  page.onHide();
  reduced = true;
  await page.onShow();
  page.toggleChecklist(first);
  assert.equal(page.data.checklistDone, 2);
  assert.equal(Boolean(page.data.checklistMotionItemId), false);
  assert.equal(Boolean(page.data.checklistCountMotion), false);
});

test('failed encryption retains encryption intent for all subsequent retries', async () => {
  const payloads = [];
  const { page } = load({ updateNotebookNote: async (_id, payload) => { payloads.push(payload); throw new Error('网络不可用'); } });
  page.applyLoadedNote(loadedNote(), []);
  await page.applyEncryption();
  assert.equal(page.data.encrypted, true);
  assert.equal(page._dirty, true);
  page.onBodyInput({ detail: { value: '私密草稿' } });
  await page.retrySave();
  assert.equal(payloads.length, 2);
  assert.equal(payloads.every(payload => payload.encrypted), true);
});

test('password setup requires valid matching password and explicit acknowledgment', async () => {
  let setups = 0;
  let unlocks = 0;
  const { page, calls } = load({ setNotebookPassword: async () => { setups++; }, unlockNotebook: async () => { unlocks++; } });
  page.openPasswordModal('setup');
  page.setData({ passwordValue: 'abc123', passwordConfirm: 'abc123' });
  await page.submitPasswordModal();
  assert.equal(setups, 0);
  assert.match(page.data.passwordError, /确认/);
  page.togglePasswordAcknowledged();
  page.setData({ passwordConfirm: 'wrong' });
  await page.submitPasswordModal();
  assert.equal(setups, 0);
  page.setData({ passwordConfirm: 'abc123' });
  await page.submitPasswordModal();
  assert.equal(setups, 1);
  assert.equal(unlocks, 1);
  assert.equal(page.data.passwordValue, '');
  assert.equal(calls.length, 1);
  assert.equal(page.data.encrypted, false);
});

test('expired encryption session opens password panel and keeps draft', async () => {
  const { page } = load({ updateNotebookNote: async () => { throw { code: 'locked' }; } });
  page.applyLoadedNote(loadedNote({ encrypted: true }), []);
  page.onBodyInput({ detail: { value: '未丢失的私密输入' } });
  assert.equal(await page.saveNow(), false);
  assert.equal(page.data.showPasswordModal, true);
  assert.equal(page.data.passwordMode, 'unlock');
  assert.equal(page.data.body, '未丢失的私密输入');
  page.closePasswordModal();
  assert.equal(page.data.encrypted, true);
  assert.equal(page._dirty, true);
});

test('keyboard height reduces writing viewport, reveals focus, and removes listener on unload', () => {
  let listener;
  let removed;
  const { page } = load({}, { getWindowInfo: () => ({ windowHeight: 700 }), onKeyboardHeightChange: fn => { listener = fn; }, offKeyboardHeightChange: fn => { removed = fn; } });
  page.setupViewport();
  listener({ height: 310 });
  assert.equal(page.data.keyboardHeight, 310);
  assert.equal(page.data.viewportHeight, 390);
  listener({ height: 0 });
  assert.equal(page.data.viewportHeight, 700);
  page.onUnload();
  assert.equal(removed, listener);
  assert.match(template, /bindkeyboardheightchange="onKeyboardHeightChange"/);
  assert.match(template, /adjust-position="\{\{false\}\}"/);
});

test('custom book selection persists selected book and preserves editor text', async () => {
  const { page } = load();
  page._books = [{ id: 'work', name: '工作', fill: '#eee', ink: '#333' }];
  page.setData({ title: '已有标题', body: '已有正文' });
  page.openBookSheet();
  assert.equal(page.data.showBookSheet, true);
  page.onBookChange({ currentTarget: { dataset: { index: '0' } } });
  assert.equal(page.data.selectedBookId, 'work');
  assert.equal(page.data.title, '已有标题');
  assert.equal(page.data.body, '已有正文');
  assert.equal(page._dirty, true);
});


test('cancelling unlock after a failed encryption attempt cannot allow a plaintext autosave', async () => {
  const payloads = [];
  const { page } = load({ updateNotebookNote: async (_id, payload) => { payloads.push(payload); throw { code: 'locked' }; } });
  page.applyLoadedNote(loadedNote(), []);
  await page.applyEncryption();
  assert.equal(page.data.showPasswordModal, true);
  page.closePasswordModal();
  assert.equal(page.data.encrypted, true);
  page.onBodyInput({ detail: { value: '继续输入的隐私内容' } });
  await page.saveNow();
  assert.equal(payloads.every(payload => payload.encrypted), true);
});

test('returning from book management refreshes choices without reloading or overwriting the draft', async () => {
  let bookReads = 0;
  let noteReads = 0;
  const { page } = load({
    listNotebookBooks: async () => { bookReads++; return [{ id: 'life', name: '生活改名' }, { id: 'new', name: '新主题' }]; },
    getNotebookNote: async () => { noteReads++; return loadedNote(); },
    updateNotebookNote: async () => { throw new Error('offline'); },
  }, { navigateTo() {} });
  page.applyLoadedNote(loadedNote({ tags: ['旅行'], checklist: [{ id: 'c', text: '带水', done: false }] }), [{ id: 'life', name: '生活' }]);
  page.setData({ body: '未保存的正文', title: '未保存标题' });
  page._dirty = true;
  page.manageBooks();
  page.onHide();
  await page._savePromise;
  await page.onShow();
  assert.equal(page._dirty, true);
  assert.equal(bookReads, 1);
  assert.equal(noteReads, 0);
  assert.equal(page.data.books.length, 2);
  assert.equal(page.data.selectedBookId, 'life');
  assert.equal(page.data.selectedBookName, '生活改名');
  assert.equal(page.data.body, '未保存的正文');
  assert.equal(page.data.title, '未保存标题');
  assert.equal(page.data.tags[0], '旅行');
  assert.equal(page.data.checklist[0].text, '带水');
});

test('hidden initial load retries on return and rejects its stale response after a newer load', async () => {
  let firstResolve;
  let bookReads = 0;
  const { page } = load({ listNotebookBooks: async () => {
    bookReads++;
    if (bookReads === 1) return new Promise(resolve => { firstResolve = resolve; });
    return [{ id: 'fresh', name: '新数据' }];
  } });
  const initial = page.loadEditor();
  page.onHide();
  await page.onShow();
  firstResolve([{ id: 'stale', name: '过期数据' }]);
  await initial;
  assert.equal(bookReads, 2);
  assert.equal(page.data.loading, false);
  assert.equal(page.data.selectedBookId, 'fresh');
  assert.equal(page.data.books[0].name, '新数据');
});


test('initial data arriving while hidden is retried after returning', async () => {
  let resolveHidden;
  let calls = 0;
  const { page } = load({ listNotebookBooks: async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { resolveHidden = resolve; });
    return [{ id: 'life', name: '生活' }];
  } });
  const loading = page.loadEditor();
  page.onHide();
  resolveHidden([{ id: 'discarded', name: '隐藏时的数据' }]);
  await loading;
  assert.equal(page.data.loading, true);
  await page.onShow();
  assert.equal(calls, 2);
  assert.equal(page.data.loading, false);
  assert.equal(page.data.selectedBookId, 'life');
});


test('body flows to its content and growing paragraphs stay visible above the dock', () => {
  const { page } = load();
  assert.match(template, /id="note-body"[^>]*auto-height/);
  assert.doesNotMatch(template, /bodyHeight/);
  const styles = fs.readFileSync(path.join(editor, 'index.wxss'), 'utf8');
  assert.match(styles, /\.body-input\s*\{[^}]*min-height:\s*120rpx/);
  let reveals = 0;
  page.revealFocusedField = () => { reveals++; };
  page._focusedField = 'note-body';
  page.setData({ keyboardHeight: 300 });
  page.onBodyLineChange();
  assert.equal(reveals, 1);
});

test('revocation cancels editor timers before hide/unload and stores an ordinary draft only for its owner', async () => {
  const {storage, open} = device();
  const page = await open('A', {updateNotebookNote() { assert.fail('closed editor must not autosave'); }});
  page.onBodyInput({detail:{value:'未同步的正文'}});
  page.onAccessRevoked('hidden');
  page.onHide();
  page.onUnload();
  assert.equal(page.data.body, '');
  assert.equal(page.data.title, '');
  assert.equal(page._savePromise, null);
  assert.equal(storage.size, 1);
  assert.equal((await open('B')).data.showDraft, false);
  const restored = await open('A');
  restored.restoreDraft();
  assert.equal(restored.data.body, '未同步的正文');
});

test('an aborted save cannot clear a newer draft or submit another write after reauthorization', async () => {
  const {storage, open} = device();
  let resolve, aborted = 0, writes = 0;
  const page = await open('A', {updateNotebookNote(id, payload, onTask) {
    writes++;
    onTask({abort() { aborted++; }});
    return new Promise(done => { resolve = () => done(loadedNote(payload)); });
  }});
  page.onBodyInput({detail:{value:'第一行'}});
  const pending = page.saveNow();
  page.onBodyInput({detail:{value:'第一行和第二行'}});
  page.onAccessRevoked('rechecking');
  page.onHide();
  assert.equal(aborted, 1);
  assert.equal(await page.saveNow(), false);
  await page.onShow();
  resolve();
  assert.equal(await pending, false);
  assert.equal(writes, 1);
  assert.equal(page.data.saveState, 'error');
  assert.equal(page.data.body, '第一行和第二行');
  assert.equal([...storage.values()][0].payload.body, page.data.body);
  const retry = page.retrySave();
  resolve();
  assert.equal(await retry, true);
  assert.equal(writes, 2);
  assert.equal(storage.size, 0);
});

test('encrypted edits survive a failed check only in memory and are scrubbed on a denied visit', async () => {
  const {storage, open} = device();
  let writes = 0;
  const page = await open('A', {
    getNotebookNote: async () => loadedNote({encrypted:true}),
    updateNotebookNote() { writes++; },
  });
  page.onBodyInput({detail:{value:'不应落盘'}});
  page.openPasswordModal('unlock');
  page.onPasswordInput({detail:{value:'隐私密码'}});
  page.onAccessRevoked('failed');
  page.onHide();
  assert.equal(page.data.passwordValue, '');
  assert.equal(storage.size, 0);
  await page.onShow();
  assert.equal(page.data.body, '不应落盘');
  page.onAccessRevoked('hidden');
  page.onHide();
  page.onUnload();
  assert.equal(page.data.body, '');
  assert.equal(storage.size, 0);
  assert.equal(writes, 0);
});

test('a queued but unsent edit resumes autosave only after the access check passes', async () => {
  let writes = 0;
  const {page, timers} = load({createNotebookNote: async payload => { writes++; return loadedNote(payload); }});
  await page.onLoad({});
  page.onBodyInput({detail:{value:'未发送的修改'}});
  assert.ok(timers.has(page._saveTimer));
  page.onAccessRevoked('rechecking');
  page.onHide();
  assert.equal(timers.has(page._saveTimer), false);
  assert.equal(writes, 0);
  await page.onShow();
  assert.equal(page.data.saveState, 'pending');
  await timers.get(page._saveTimer)();
  assert.equal(writes, 1);
  assert.equal(page.data.saveState, 'saved');
});
