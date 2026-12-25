// 仅用于原型。密码和内容只在当前页面内存中模拟，不提供真正的加密。
function createStore() {
  let password = "123456", passwordVersion = 1, expires = 0, serial = 0;
  const ttl = 30 * 60;
  const unlocked = () => expires > Date.now();
  const expire = () => { expires = 0; };
  const stamp = () => new Date().toISOString();
  const length = text => Array.from(text).length;
  const tagName = tag => tag.trim().replace(/^#+/, "").trim();
  const errors = {
    notebook_book_not_found: "没有找到这个笔记本",
    notebook_note_not_found: "这条笔记不存在或已删除",
    notebook_invalid_input: "内容不完整，请检查后再试",
    notebook_book_name_exists: "这个笔记本名称已经存在",
    notebook_book_not_empty: "笔记本里还有笔记，不能删除",
    notebook_book_limit_reached: "笔记本数量已达上限",
    notebook_note_locked: "请先解锁这条加密笔记",
    notebook_note_password_mismatch: "笔记密码不正确",
    notebook_note_password_invalid: "笔记密码需为 6–32 位",
    notebook_note_password_not_set: "请先设置笔记密码",
    notebook_note_password_already_set: "笔记密码已经设置",
  };
  function fail(code = "notebook_invalid_input", statusCode = 400) {
    throw Object.assign(new Error(errors[code]), { code, statusCode });
  }

  const today = new Date();
  function date(daysAgo, hour, minute) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, minute);
    // 早晨打开时也让新笔记排在示例前面。
    return new Date(Math.min(+d, +today - 1)).toISOString();
  }
  const books = [];
  function saveBook(existing, name, color) {
    name = name?.trim() || existing?.name;
    if (!name || length(name) > 20) fail();
    if (!existing && books.length >= 20) fail("notebook_book_limit_reached", 409);
    if (books.some(b => b !== existing && b.name === name)) fail("notebook_book_name_exists", 409);
    const book = existing || { id: "b" + ++serial, createdAt: stamp(), sortOrder: (books.at(-1)?.sortOrder || 0) + 10 };
    color = color?.trim() || book.color;
    Object.assign(book, { name, color: /^#[\da-f]{6}$/i.test(color) ? color : "#2d5bff", updatedAt: stamp() });
    if (!existing) books.push(book);
    return book;
  }
  function ensureBooks() {
    if (books.length) return;
    saveBook(null, "工作", "#2d5bff").id = "work";
    saveBook(null, "生活", "#20a97a").id = "life";
    saveBook(null, "灵感", "#ff765e").id = "ideas";
  }
  ensureBooks();
  const tasks = (...texts) => texts.map((text, i) => ({ id: "t" + i, text, done: false }));
  const camp = tasks("取预订的帐篷和折叠椅", "给相机电池充电", "订好湖边营位", "准备防潮垫和睡袋");
  camp[2].done = camp[3].done = true;
  const shopping = tasks("酸奶和麦片", "小番茄、玉米", "手冲咖啡滤纸", "无香洗衣液", "厨房用纸");
  shopping[0].done = true;
  let notes = [
    { id: "camp", bookId: "life", title: "周末露营清单", body: "周六早上 8 点出发，记得提前检查装备。",
      tags: ["露营"], pinned: true, checklist: camp, updatedAt: date(0, 9, 20) },
    { id: "meeting", bookId: "work", title: "产品周会纪要", body: "首页改版周三走查，周五前确认上线时间。",
      tags: ["会议", "改版"], favorite: true, updatedAt: date(0, 10, 32) },
    { id: "bookstore", bookId: "ideas", title: "海边书店的想法", body: "把窗边留给读书的人，傍晚放一张唱片。",
      tags: ["随想"], updatedAt: date(0, 8, 46) },
    { id: "private", bookId: "life", title: "给妈妈的生日惊喜", body: "把家里的老照片做成一本相册，最后一页留给今年的全家福。",
      tags: ["生日"], encrypted: true, checklist: tasks("收集儿时的照片", "给相册写序言"), updatedAt: date(1, 21, 16) },
    { id: "shopping", bookId: "life", title: "本周采购清单", checklist: shopping, tags: ["采购"], updatedAt: date(1, 18, 25) },
    { id: "interview", bookId: "work", title: "访谈提纲", body: "先请对方演示上一次找笔记的过程，再聊聊哪些步骤不顺手。",
      tags: ["调研", "改版"], updatedAt: date(1, 15, 20) },
    { id: "light", bookId: "ideas", title: "日落前的十分钟", body: "站在天桥上，按下快门时刚好有一辆蓝色公交车经过。",
      tags: ["摄影", "随想"], favorite: true, updatedAt: date(2, 19, 42) },
    { id: "launch", bookId: "work", title: "上线前检查", checklist: tasks("检查空白页", "核对更新说明", "邀请同事试用"),
      tags: ["改版"], updatedAt: date(3, 16, 15) },
    { id: "recipe", bookId: "life", title: "柠檬冷萃茶", body: "茶叶用冷水泡一夜，出门前放两片柠檬。带去露营时记得加冰。",
      tags: ["露营", "食谱"], updatedAt: date(5, 13, 8) },
    { id: "review", bookId: "work", title: "复盘会记录", body: "下次把评审材料提早一天发出，会上只讨论需要定下来的问题。",
      tags: ["会议"], updatedAt: date(6, 17, 45) },
  ].map(n => ({ createdAt: n.updatedAt, id: n.id, updatedAt: n.updatedAt, ...noteInput(n) }));

  const getBook = id => books.find(b => b.id === id) || fail("notebook_book_not_found", 404);
  const getNote = id => notes.find(n => n.id === id) || fail("notebook_note_not_found", 404);
  const bookView = b => ({ ...b, noteCount: notes.filter(n => n.bookId === b.id).length });

  function noteInput(n) {
    return {
      bookId: n.bookId, title: n.title || "", body: n.body || "",
      checklist: (n.checklist || []).map(t => ({ id: t.id || "", text: t.text || "", done: !!t.done })),
      tags: (n.tags || []).slice(0, 8), pinned: !!n.pinned, favorite: !!n.favorite, encrypted: !!n.encrypted,
    };
  }
  function noteView(n, detail = false) {
    const book = getBook(n.bookId);
    // 列表和搜索始终脱敏，只有详情接口可以在解锁期内返回正文。
    const locked = n.encrypted && !(detail && unlocked());
    const input = noteInput(n);
    if (locked) Object.assign(input, { title: "", body: "", checklist: [], tags: [] });
    return { ...input, id: n.id, bookName: book.name, bookColor: book.color, locked, media: [],
      createdAt: n.createdAt, updatedAt: n.updatedAt };
  }
  async function saveNote(existing, patch, onTask) {
    let aborted = false;
    onTask?.({ abort() { aborted = true; } });
    await Promise.resolve();
    if (aborted) throw new Error("已取消保存");
    if ((existing?.encrypted || patch.encrypted) && !unlocked()) fail("notebook_note_locked", 403);
    if (patch.tags?.length > 8 || patch.checklist?.length > 50) fail();
    const n = noteInput({ ...existing, ...patch });
    ensureBooks();
    if (!existing && !n.bookId) n.bookId = books[0].id;
    const book = getBook(n.bookId);
    n.title = n.title.trim();
    n.body = n.body.trim();
    const ids = new Set();
    n.checklist = n.checklist.filter(t => t.text.trim());
    for (const task of n.checklist) {
      task.text = task.text.trim();
      if (length(task.text) > 200) fail();
      if (!task.id || task.id.length > 80 || ids.has(task.id)) task.id = "task" + ++serial;
      ids.add(task.id);
    }
    const tags = new Set();
    n.tags = n.tags.map(tagName).filter(tag => {
      if (length(tag) > 20) fail();
      const key = tag.toLowerCase();
      if (!key || tags.has(key)) return false;
      tags.add(key);
      return true;
    });
    if (length(n.title) > 80 || length(n.body) > 20000 || !(n.title || n.body || n.checklist.length)) fail();
    const updatedAt = stamp();
    if (existing) getBook(existing.bookId).updatedAt = updatedAt;
    book.updatedAt = updatedAt;
    const saved = Object.assign(existing || { id: "n" + ++serial, createdAt: updatedAt }, n, { updatedAt });
    if (!existing) notes.unshift(saved);
    return noteView(saved, true);
  }
  async function listNotebookNotes({ bookId, favorite, tag = "", q = "", limit = 50, offset = 0 } = {}) {
    const needle = q.trim().toLowerCase();
    const label = tagName(tag).toLowerCase();
    const found = notes.filter(n => {
      if (bookId && bookId !== n.bookId || favorite && !n.favorite) return false;
      if (n.encrypted && (needle || label)) return false;
      if (label && !n.tags.some(t => t.toLowerCase() === label)) return false;
      return !needle || [n.title, n.body, ...n.tags, ...n.checklist.map(t => t.text)]
        .some(s => s.toLowerCase().includes(needle));
    }).sort((a, b) => b.pinned - a.pinned || b.updatedAt.localeCompare(a.updatedAt));
    const start = Math.max(0, Number(offset) || 0);
    const end = start + (limit > 0 ? Math.min(limit, 100) : 50);
    return { notes: found.slice(start, end).map(n => noteView(n)), hasMore: found.length > end };
  }
  async function getNotebookSecurity() {
    return {
      hasPassword: !!password, passwordVersion, encryptedNoteCount: notes.filter(n => n.encrypted).length,
      unlocked: unlocked(), ...(unlocked() ? { expiresAt: new Date(expires).toISOString() } : {}),
    };
  }
  function checkPassword(value) {
    if (!password) fail("notebook_note_password_not_set", 409);
    if (value !== password) fail("notebook_note_password_mismatch", 403);
  }
  return {
    noteInput, listNotebookNotes, getNotebookSecurity, demoPassword: () => password, expire,
    notebookErrorMessage: e => errors[e?.code] || e?.message || "操作失败，请稍后重试",
    isNotebookUnauthorized: e => e?.statusCode === 401 || e?.code === "unauthorized",
    isNotebookLockedError: e => ["notebook_note_locked", "notebook_note_password_mismatch", "notebook_note_unlock_expired"].includes(e?.code),
    async getNotebookNote(id) { return noteView(getNote(id), true); },
    async createNotebookNote(data, onTask) { return saveNote(null, data, onTask); },
    async updateNotebookNote(id, data, onTask) { return saveNote(getNote(id), data, onTask); },
    async deleteNotebookNote(id) {
      const note = getNote(id);
      getBook(note.bookId).updatedAt = stamp();
      notes.splice(notes.indexOf(note), 1);
      return { success: true };
    },
    async listNotebookBooks() { ensureBooks(); return books.map(bookView); },
    async createNotebookBook(name, color) { ensureBooks(); return bookView(saveBook(null, name, color)); },
    async updateNotebookBook(id, data) { return bookView(saveBook(getBook(id), data.name, data.color)); },
    async deleteNotebookBook(id) {
      const book = getBook(id);
      if (bookView(book).noteCount) fail("notebook_book_not_empty", 409);
      books.splice(books.indexOf(book), 1);
      return { success: true };
    },
    async setNotebookPassword(action, current, next) {
      if (action !== "set" && action !== "change") fail();
      if (length(next) < 6 || length(next) > 32) fail("notebook_note_password_invalid");
      if (action === "set" && password) fail("notebook_note_password_already_set", 409);
      if (action === "change") checkPassword(current);
      password = next;
      passwordVersion++;
      expire();
      return getNotebookSecurity();
    },
    async unlockNotebook(value, current = () => true) {
      checkPassword(value);
      if (current()) expires = Date.now() + ttl * 1000;
      return { unlockToken: "preview", expiresInSeconds: ttl };
    },
    async lockNotebook() { expire(); },
    async resetNotebookEncryption() {
      expire();
      password = "";
      passwordVersion = 0;
      notes = notes.filter(n => !n.encrypted);
    },
  };
}

if (typeof module !== "undefined") module.exports = { createStore };
