const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createStore } = require("./store.js");

test("首页和组合搜索同步清单进度，重新演示后恢复示例", async () => {
  const api = createStore();
  assert.deepEqual((await api.listNotebookBooks()).map(b => b.noteCount), [4, 4, 2]);
  const { notes, hasMore } = await api.listNotebookNotes({ limit: 5 });
  assert.equal(hasMore, true);
  assert.deepEqual(notes.map(n => n.id), ["camp", "meeting", "bookstore", "private", "shopping"]);
  const { checklist } = notes[0];
  assert.equal(checklist.filter(t => t.done).length, 2);
  checklist[0].done = true;
  assert.equal((await api.getNotebookNote("camp")).checklist[0].done, false);
  await api.updateNotebookNote("camp", { checklist });
  const { notes: found } = await api.listNotebookNotes({ bookId: "life", q: "帐篷", tag: "#露营" });
  assert.equal(found.length, 1);
  assert.equal(found[0].checklist.filter(t => t.done).length, 3);
  assert.equal((await createStore().getNotebookNote("camp")).checklist[0].done, false);
  assert.equal((await api.listNotebookNotes({ favorite: true, bookId: "work" })).notes[0].id, "meeting");
});

test("只有解锁后的详情能读到私密内容，会话过期或修改密码后重新上锁", async () => {
  const api = createStore();
  const locked = await api.getNotebookNote("private");
  assert.equal(locked.locked, true);
  assert.equal(locked.title + locked.body + locked.tags.join() + locked.checklist.join(), "");
  await assert.rejects(api.unlockNotebook("000000"), { code: "notebook_note_password_mismatch" });
  await api.unlockNotebook(api.demoPassword(), () => false);
  assert.equal((await api.getNotebookSecurity()).unlocked, false);
  const session = await api.unlockNotebook("123456");
  assert.equal(session.expiresInSeconds, 1800);
  assert.equal((await api.getNotebookNote("private")).title, "给妈妈的生日惊喜");
  assert.deepEqual((await api.listNotebookNotes()).notes.find(n => n.id === "private"), locked);
  for (const filter of [{ q: "生日" }, { q: "相册" }, { tag: "生日" }]) {
    assert.equal((await api.listNotebookNotes(filter)).notes.length, 0);
  }
  api.expire();
  assert.deepEqual(await api.getNotebookNote("private"), locked);
  await assert.rejects(api.updateNotebookNote("private", { encrypted: false }), { code: "notebook_note_locked" });
  await api.unlockNotebook("123456");
  await api.setNotebookPassword("change", "123456", "654321");
  assert.equal((await api.getNotebookSecurity()).unlocked, false);
  await api.unlockNotebook("654321");
  await api.updateNotebookNote("camp", { encrypted: true });
  assert.equal((await api.getNotebookSecurity()).encryptedNoteCount, 2);
  await api.resetNotebookEncryption();
  assert.equal((await api.listNotebookNotes()).notes.length, 8);
  await api.setNotebookPassword("set", "", "123456");
  await api.unlockNotebook("123456");
  const note = await api.createNotebookNote({ encrypted: true, title: "私密" });
  await api.lockNotebook();
  assert.equal((await api.getNotebookNote(note.id)).locked, true);
});

test("创建、改名、移动、删除与取消保存", async () => {
  const api = createStore();
  const { id } = await api.createNotebookBook("摘抄", "#7b61ff");
  await assert.rejects(api.updateNotebookBook(id, { name: "工作" }), { code: "notebook_book_name_exists" });
  await api.updateNotebookBook(id, { name: "读书" });
  await assert.rejects(api.createNotebookNote({ title: "取消" }, t => t.abort()));
  const n = await api.createNotebookNote({ title: "新书", tags: ["随笔", "#随笔"] });
  assert.deepEqual(n.tags, ["随笔"]);
  assert.equal((await api.updateNotebookNote(n.id, { bookId: id })).bookName, "读书");
  await assert.rejects(api.deleteNotebookBook(id), { code: "notebook_book_not_empty" });
  await api.deleteNotebookNote(n.id);
  await api.deleteNotebookBook(id);
  assert.equal((await api.listNotebookNotes()).notes.length, 10);
  assert.equal((await api.listNotebookBooks()).length, 3);
});
