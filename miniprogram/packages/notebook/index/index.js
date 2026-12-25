const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { returnToTab } = require("../../../utils/tab-navigation");
const { shareCover } = require("../../../utils/online-assets");
const {
  listNotebookBooks,
  listNotebookNotes,
  updateNotebookNote,
  getNotebookSecurity,
  setNotebookPassword,
  unlockNotebook,
  lockNotebook,
  resetNotebookEncryption,
  notebookErrorMessage,
  isNotebookUnauthorized,
} = require("../utils/notebook-api");
const { decorateNote, bookTheme } = require("../utils/notebook-format");
const { getAccessToken, clearSession } = require("../../../utils/auth");
const { motionClass } = require("../../../utils/ui-motion");
const { dismissSheet, finishSheetClose } = require("../../../utils/sheet-motion");

// A detail response can contain unlocked text. Never send that data to the list.
function homeNote(note, index) {
  if (note.encrypted || note.locked) {
    note = { ...note, encrypted: true, locked: true, title: "", body: "", tags: [], checklist: [], media: [] };
  }
  const row = decorateNote(note, index);
  // Keep full bodies, attachments and tags out of setData, including on every tap.
  return {
    id: row.id, bookId: row.bookId, bookName: row.bookName,
    bookColor: row.bookColor, bookFill: row.bookFill, bookInk: row.bookInk,
    pinned: row.pinned, favorite: row.favorite, locked: row.locked,
    displayTitle: row.displayTitle, timeLabel: row.timeLabel,
    showExcerpt: row.showExcerpt, excerpt: row.excerpt.slice(0, 120),
    checklistCount: row.checklistCount, checklistDone: row.checklistDone,
    ...(row.pinned ? { checklist: row.checklist || [] } : {}),
  };
}

Page(withTemplate("notes.home", {
  data: {
    isLoggedIn: false,
    motionClass: "",
    loading: false,
    error: "",
    books: [],
    filters: [{ id: "all", name: "全部", count: 0 }],
    activeBookId: "all",
    activeBookName: "",
    sortMode: "updated",
    showSortSheet: false,
    quickFeedback: "",
    pinnedNotes: [],
    recentNotes: [],
    noteCount: 0,
    hasNotes: false,
    hasSecurityPassword: false,
    encryptedNoteCount: 0,
    securityUnlocked: false,
    showSecuritySheet: false,
    securityMode: "summary",
    securityPassword: "",
    securityNewPassword: "",
    securityConfirmPassword: "",
    securityError: "",
    securityBusy: false,
  },

  onLoad() {
    this._active = true;
    this._quickWrites = new Map();
    this._expanded = new Set();
    wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
  },

  onShow() {
    this._active = true;
    const token = getAccessToken();
    if (token !== this._accountToken) {
      this._accountToken = token;
      this.resetNotes();
    } else if (token && this._hasLoadedNotes) {
      // A save may have failed offscreen. Restore confirmed rows even if refresh fails.
      this.applyFilter();
    }
    this.updateView({ isLoggedIn: Boolean(token), motionClass: motionClass?.() || "" });
    if (token) return this.loadNotes();
  },

  onAccessRevoked() {
    this.resetNotes();
    this.updateView({ isLoggedIn: false });
  },

  expireSession() {
    clearSession();
    this.onAccessRevoked();
  },

  securityAction() {
    const token = getAccessToken();
    const revision = this._securityRevision;
    return () => this._active && this._securityRevision === revision && token === getAccessToken();
  },

  onHide() {
    this.clearQuickFeedback();
    this.clearExpiry();
    this._securityRevision = (this._securityRevision || 0) + 1;
    this.updateView({
      securityUnlocked: false, securityBusy: false, securityPassword: "",
      securityConfirmPassword: "", securityNewPassword: "", securityError: "",
    });
    finishSheetClose(this);
    this._active = false;
    this._generation = (this._generation || 0) + 1;
  },

  onUnload() {
    this.onHide();
    this.cancelQuickWrites();
  },

  async onPullDownRefresh() {
    try {
      if (this.data.isLoggedIn) await this.loadNotes({ manual: true });
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  // Cache is scoped to this page instance and the current login session.
  resetNotes() {
    this.cancelQuickWrites();
    this.clearQuickFeedback();
    this.clearExpiry();
    this._expanded?.clear();
    this._securityRevision = (this._securityRevision || 0) + 1;
    this._hasLoadedNotes = false;
    this._notes = [];
    this._generation = (this._generation || 0) + 1;
    this.updateView({
      books: [], filters: [{ id: "all", name: "全部", count: 0 }],
      activeBookId: "all", activeBookName: "", sortMode: "updated", showSortSheet: false, pinnedNotes: [], recentNotes: [],
      noteCount: 0, hasNotes: false, loading: false, error: "",
      hasSecurityPassword: false, encryptedNoteCount: 0, securityUnlocked: false,
      showSecuritySheet: false, securityBusy: false, securityMode: "summary",
      securityPassword: "", securityNewPassword: "", securityConfirmPassword: "", securityError: "",
    });
  },

  updateView(next) {
    const patch = {};
    Object.keys(next).forEach(key => {
      if (JSON.stringify(this.data[key]) !== JSON.stringify(next[key])) patch[key] = next[key];
    });
    if (Object.keys(patch).length) this.setData(patch);
  },

  filteredState(notes, activeBookId, books = this.data.books) {
    const filtered = activeBookId === "all" ? notes : notes.filter(note => note.bookId === activeBookId);
    const showPinned = this.data.tpl?.sections?.notebooks?.showPinned !== false;
    const sortMode = this.data.sortMode || "updated";
    const sortList = list => (
      sortMode === "title"
        ? [...list].sort((a, b) => String(a.displayTitle || a.title || "").localeCompare(String(b.displayTitle || b.title || ""), "zh-CN"))
        : list
    );
    return {
      activeBookName: books.find(book => book.id === activeBookId)?.name || "",
      pinnedNotes: showPinned ? sortList(filtered.filter(note => note.pinned)).map(({ checklist, ...note }) => {
        const list = this._quickWrites?.get(note.id)?.checklist || checklist || [];
        const expanded = !!this._expanded?.has(note.id);
        const completed = list.filter(task => task.done);
        return {
          ...note,
          expanded,
          checklistDone: completed.length,
          completed: expanded ? completed : [],
          pending: list.filter(task => !task.done).slice(0, 3),
        };
      }) : [],
      recentNotes: sortList(showPinned ? filtered.filter(note => !note.pinned) :
        filtered.map(({ checklist, ...row }) => row)),
      noteCount: filtered.length,
      hasNotes: filtered.length > 0,
    };
  },

  async loadNotes(options = {}) {
    if (!this.data.isLoggedIn) return;
    const token = getAccessToken();
    const generation = (this._generation || 0) + 1;
    this._generation = generation;
    const current = () => this._active && generation === this._generation && token === getAccessToken();
    this.updateView({ loading: !this._hasLoadedNotes, error: "" });
    try {
      // A returning page or pull-to-refresh must not race the last checklist save.
      while (this._quickWrites?.size) {
        await Promise.all(Array.from(this._quickWrites.values(), write => write.saving));
        if (!current()) return;
      }
      const revision = this._quickRevision;
      const [books, result, security] = await Promise.all([
        listNotebookBooks(),
        listNotebookNotes({ limit: 100 }),
        getNotebookSecurity(),
      ]);
      if (!current()) return;
      if (revision !== this._quickRevision) return this.loadNotes(options);
      const themedBooks = books.map(book => ({ ...book, ...bookTheme(book.color) }));
      const notes = (result.notes || []).map(homeNote);
      this._notes = notes;
      this._hasLoadedNotes = true;
      const activeBookId = this.data.activeBookId === "all" || themedBooks.some(book => book.id === this.data.activeBookId)
        ? this.data.activeBookId : "all";
      this.updateView({
        activeBookId,
        ...this.filteredState(notes, activeBookId, themedBooks),
        books: themedBooks,
        hasSecurityPassword: Boolean(security.hasPassword),
        encryptedNoteCount: Number(security.encryptedNoteCount) || 0,
        securityUnlocked: this.trackExpiry(security),
        filters: [
          { id: "all", name: "全部", count: notes.length },
          ...themedBooks.map(book => ({ id: book.id, name: book.name, count: book.noteCount, fill: book.fill, ink: book.ink })),
        ],
        loading: false,
      });
    } catch (error) {
      if (!current()) return;
      if (isNotebookUnauthorized(error)) return this.expireSession();
      // A failed background refresh must not replace a usable list with an error screen.
      this.updateView({ loading: false, error: this._hasLoadedNotes ? "" : notebookErrorMessage(error) });
      if (this._hasLoadedNotes && options.manual && typeof wx.showToast === "function") {
        wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
      }
    }
  },

  applyFilter() {
    this.updateView(this.filteredState(this._notes || [], this.data.activeBookId));
  },

  changeFilter(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.activeBookId) return;
    this.clearQuickFeedback();
    this.updateView({ activeBookId: id, ...this.filteredState(this._notes, id) });
  },

  toggleSortMode() {
    this.clearQuickFeedback();
    this.setData({ showSortSheet: true });
  },

  closeSortSheet(event) {
    dismissSheet(this, event, "showSortSheet", { showSortSheet: false });
  },

  selectSortMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (mode !== "title" && mode !== "updated") return;
    this.setData({ sortMode: mode, showSortSheet: false });
    this.applyFilter();
  },

  toggleCompleted(event) {
    const { id } = event.currentTarget.dataset;
    if (!this.data.pinnedNotes.some(row => row.id === id && row.checklistDone)) return;
    if (this._expanded.has(id)) this._expanded.delete(id);
    else this._expanded.add(id);
    this.applyFilter();
  },

  clearQuickFeedback() {
    if (this._undoTimer) clearTimeout(this._undoTimer);
    this._undoTimer = null;
    this._undo = null;
    if (this.data.quickFeedback) this.setData({ quickFeedback: "" });
  },

  cancelQuickWrites() {
    if (!this._quickWrites) return;
    for (const write of this._quickWrites.values()) {
      try { write.task?.abort?.(); } catch { /* Late callbacks also check queue identity. */ }
    }
    this._quickWrites.clear();
  },

  toggleQuickTask(event) {
    const { id, taskId } = event.currentTarget.dataset;
    return this.changeQuickTask(id, taskId);
  },

  undoQuickTask() {
    const undo = this._undo;
    this.clearQuickFeedback();
    if (undo) return this.changeQuickTask(undo.id, undo.taskId, undo.done);
  },

  changeQuickTask(id, taskId, restore) {
    if (!this._active || !this.data.isLoggedIn || this._accountToken !== getAccessToken()) return;
    if (!taskId || !this.data.pinnedNotes.some(row => row.id === id && !row.locked)) return;
    const note = this._notes.find(row => row.id === id);
    if (!note?.pinned || note.locked) return;
    const write = this._quickWrites.get(id) || { token: this._accountToken };
    const list = write.checklist || note.checklist;
    const task = list.find(item => item.id === taskId);
    if (!task || restore === task.done) return;
    const done = restore === undefined ? !task.done : restore;
    write.checklist = list.map(item => item === task ? { ...item, done } : item);
    this._quickWrites.set(id, write);
    this._quickRevision = (this._quickRevision || 0) + 1;
    this.applyFilter();
    if (restore === undefined) {
      this.clearQuickFeedback();
      this._undo = { id, taskId, done: task.done };
      this._undoTimer = setTimeout(() => this.clearQuickFeedback(), 3200);
      const complete = write.checklist.every(item => item.done);
      this.setData({ quickFeedback: complete ? "清单已全部完成" : done ? "已完成一项" : "已恢复待办" });
    }
    if (!write.saving) write.saving = this.saveQuickTasks(id, write);
    return write.saving;
  },

  async saveQuickTasks(id, write) {
    const current = () => this._quickWrites.get(id) === write && write.token === getAccessToken();
    try {
      // _notes holds the last confirmed version. Each new tap replaces write.checklist.
      while (current()) {
        const checklist = write.checklist;
        const saved = await updateNotebookNote(id, { checklist }, task => { write.task = task; });
        if (!current()) return;
        const index = this._notes.findIndex(note => note.id === id);
        if (index < 0) return;
        this._notes[index] = homeNote(saved, index);
        if (saved.encrypted || saved.locked || !saved.pinned) {
          if (this._undo?.id === id) this.clearQuickFeedback();
          return;
        }
        if (checklist === write.checklist) return;
      }
    } catch (error) {
      if (!current()) return;
      if (isNotebookUnauthorized(error)) return this.expireSession();
      if (this._undo?.id === id) this.clearQuickFeedback();
      if (this._active) wx.showToast({ title: "清单未同步，已恢复上次记录", icon: "none" });
    } finally {
      if (this._quickWrites.get(id) === write) {
        this._quickWrites.delete(id);
        if (this._active && write.token === getAccessToken()) this.applyFilter();
      }
    }
  },

  clearExpiry() {
    if (this._expiryTimer) clearTimeout(this._expiryTimer);
    this._expiryTimer = null;
  },

  trackExpiry(security) {
    this.clearExpiry();
    if (!security.unlocked) return false;
    const remaining = Date.parse(security.expiresAt) - Date.now();
    if (remaining <= 0) return false;
    if (Number.isFinite(remaining)) {
      this._expiryTimer = setTimeout(() => this.updateView({ securityUnlocked: false }), remaining);
    }
    return true;
  },

  openLogin() {
    navigateTo(wx, {
      url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(withPlacement("/packages/notebook/index/index", this._tplPlacement))}`,
    });
  },

  manageBooks() {
    navigateTo(wx, { url: "/packages/notebook/books/index" });
  },

  openSearch() {
    const book = this.data.activeBookId;
    navigateTo(wx, { url: "/packages/notebook/search/index" + (book === "all" ? "" : "?bookId=" + encodeURIComponent(book)) });
  },

  openSecurity() {
    this.clearQuickFeedback();
    if (!this.data.isLoggedIn) {
      this.openLogin();
      return;
    }
    this.setData({
      showSecuritySheet: true,
      securityMode: "summary",
      securityPassword: "",
      securityNewPassword: "",
      securityConfirmPassword: "",
      securityError: "",
    });
  },

  closeSecuritySheet(event) {
    if (this.data.securityBusy) return;
    // Password forms must clear their values immediately.
    dismissSheet(this, this.data.securityMode === "summary" ? event : null, "showSecuritySheet", {
      showSecuritySheet: false,
      securityMode: "summary",
      securityPassword: "",
      securityNewPassword: "",
      securityConfirmPassword: "",
      securityError: "",
    });
  },

  beginSecurityUnlock() {
    this.setData({ securityMode: "unlock", securityPassword: "", securityError: "" });
  },

  beginPasswordChange() {
    this.setData({
      securityMode: "change",
      securityPassword: "",
      securityNewPassword: "",
      securityConfirmPassword: "",
      securityError: "",
    });
  },

  backToSecuritySummary() {
    if (this.data.securityBusy) return;
    this.setData({ securityMode: "summary", securityPassword: "", securityNewPassword: "", securityConfirmPassword: "", securityError: "" });
  },

  onSecurityPasswordInput(event) {
    this.setData({ securityPassword: event.detail.value || "", securityError: "" });
  },

  onSecurityNewPasswordInput(event) {
    this.setData({ securityNewPassword: event.detail.value || "", securityError: "" });
  },

  onSecurityConfirmPasswordInput(event) {
    this.setData({ securityConfirmPassword: event.detail.value || "", securityError: "" });
  },

  async submitSecurityUnlock() {
    const current = this.securityAction();
    if (this.data.securityBusy || !current()) return;
    if (!this.data.securityPassword) {
      this.setData({ securityError: "请输入笔记密码" });
      return;
    }
    this.setData({ securityBusy: true, securityError: "" });
    try {
      await unlockNotebook(this.data.securityPassword, current);
      if (!current()) return;
      await this.loadNotes();
      if (current()) this.setData({ securityBusy: false, showSecuritySheet: false, securityMode: "summary", securityPassword: "" });
    } catch (error) {
      if (!current()) return;
      if (isNotebookUnauthorized(error)) return this.expireSession();
      this.setData({ securityBusy: false, securityError: notebookErrorMessage(error) });
    }
  },

  async submitPasswordChange() {
    const current = this.securityAction();
    if (this.data.securityBusy || !current()) return;
    const next = this.data.securityNewPassword;
    if (!this.data.securityPassword) {
      this.setData({ securityError: "请输入当前密码" });
      return;
    }
    if (Array.from(next || "").length < 6 || Array.from(next || "").length > 32) {
      this.setData({ securityError: "新密码需为 6–32 位" });
      return;
    }
    if (next !== this.data.securityConfirmPassword) {
      this.setData({ securityError: "两次输入的新密码不一致" });
      return;
    }
    this.setData({ securityBusy: true, securityError: "" });
    try {
      await setNotebookPassword("change", this.data.securityPassword, next);
      if (!current()) return;
      await unlockNotebook(next, current);
      if (!current()) return;
      await this.loadNotes();
      if (current()) {
        this.setData({
          securityBusy: false,
          showSecuritySheet: false,
          securityMode: "summary",
          securityPassword: "",
          securityNewPassword: "",
          securityConfirmPassword: "",
        });
        wx.showToast({ title: "密码已更新", icon: "success" });
      }
    } catch (error) {
      if (!current()) return;
      if (isNotebookUnauthorized(error)) return this.expireSession();
      this.setData({ securityBusy: false, securityError: notebookErrorMessage(error) });
    }
  },

  async lockSecurity() {
    const current = this.securityAction();
    if (this.data.securityBusy || !current()) return;
    this.setData({ securityBusy: true });
    try {
      await lockNotebook();
      if (!current()) return;
      this.clearExpiry();
      this.setData({ securityUnlocked: false, securityBusy: false });
      wx.showToast({ title: "已上锁", icon: "none" });
    } catch (error) {
      if (!current()) return;
      this.clearExpiry();
      this.setData({ securityBusy: false, securityUnlocked: false });
      if (isNotebookUnauthorized(error)) return this.expireSession();
      wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
    }
  },

  resetEncryption() {
    const current = this.securityAction();
    wx.showModal({
      title: "清空所有加密笔记？",
      content: "此操作会永久删除全部加密笔记和附件，普通笔记不受影响。忘记密码时使用。",
      confirmText: "永久删除",
      confirmColor: "#c74d38",
      success: async result => {
        if (!result.confirm || !current()) return;
        this.setData({ securityBusy: true, securityError: "" });
        try {
          await resetNotebookEncryption();
          if (!current()) return;
          await this.loadNotes();
          if (!current()) return;
          this.setData({ securityBusy: false, showSecuritySheet: false, securityMode: "summary" });
          wx.showToast({ title: "已清空加密笔记", icon: "none" });
        } catch (error) {
          if (!current()) return;
          if (isNotebookUnauthorized(error)) return this.expireSession();
          this.setData({ securityBusy: false, securityError: notebookErrorMessage(error) });
        }
      },
    });
  },

  createNote() {
    this.openEditor(false);
  },

  createChecklist() {
    this.openEditor(true);
  },

  openEditor(checklist) {
    if (!this.data.isLoggedIn) {
      this.openLogin();
      return;
    }
    const params = [];
    if (this.data.activeBookId !== "all") params.push("bookId=" + encodeURIComponent(this.data.activeBookId));
    if (checklist) params.push("checklist=1");
    navigateTo(wx, { url: "/packages/notebook/editor/index" + (params.length ? "?" + params.join("&") : "") });
  },

  async openNote(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const write = this._quickWrites?.get(id);
    if (write) {
      if (write.opening) return;
      write.opening = true;
      await write.saving;
      if (!this._active || !this.data.isLoggedIn || write.token !== getAccessToken()) return;
    }
    navigateTo(wx, { url: `/packages/notebook/detail/index?id=${encodeURIComponent(id)}` });
  },

  openProfile() {
    returnToTab("/pages/profile/index");
  },

  retry() {
    this.loadNotes();
  },

  noop() {},

  onShareAppMessage() {
    return {
      title: "你的功能盒 · 轻便笔记本，清单与灵感随手记",
      path: withPlacement("/packages/notebook/index/index", this._tplPlacement),
      imageUrl: shareCover("home"),
    };
  },

  onShareTimeline() {
    return {
      title: "你的功能盒 · 轻便笔记本，清单与灵感随手记",
      query: withPlacement("", this._tplPlacement),
      imageUrl: shareCover("home"),
    };
  },
}));
