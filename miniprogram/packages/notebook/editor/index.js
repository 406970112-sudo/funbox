const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const {
  listNotebookBooks,
  getNotebookNote,
  createNotebookNote,
  updateNotebookNote,
  getNotebookSecurity,
  setNotebookPassword,
  unlockNotebook,
  notebookErrorMessage,
  isNotebookUnauthorized,
  isNotebookLockedError,
} = require("../utils/notebook-api");
const { bookTheme } = require("../utils/notebook-format");
const { getAccessToken, getStoredUser, clearSession } = require("../../../utils/auth");
const { reduceMotionEnabled, motionClass, shouldCelebrate } = require("../../../utils/ui-motion");
const { dismissSheet, finishSheetClose } = require("../../../utils/sheet-motion");
const { draftSlot } = require("../utils/notebook-draft");
const haptics = require("../../../utils/haptics");

function localID() {
  return `local-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function countChars(body) {
  return Array.from(String(body || "").replace(/\s+/g, "")).length;
}

const DEFAULT_TAG_SUGGESTIONS = ["工作", "生活", "灵感", "待办", "旅行", "读书"];

Page(withTemplate("notes.editor", {
  data: {
    isLoggedIn: false,
    loading: true,
    error: "",
    noteId: "",
    books: [],
    bookNames: [],
    bookIndex: 0,
    selectedBookId: "",
    selectedBookName: "选择笔记本",
    selectedBookFill: "#eaf2ff",
    selectedBookInk: "#2d5bff",
    title: "",
    body: "",
    checklist: [],
    tags: [],
    pinned: false,
    favorite: false,
    saveState: "saved",
    saveLabel: "开始输入后自动保存",
    saveConfirmed: false,
    showDraft: false,
    draftAsCopy: false,
    draftPreview: "",
    motionClass: "",
    showTagModal: false,
    tagDraft: "",
    tagError: "",
    tagSuggestions: DEFAULT_TAG_SUGGESTIONS,
    encrypted: false,
    encryptionSetupFailed: false,
    showPasswordModal: false,
    passwordMode: "setup",
    passwordValue: "",
    passwordConfirm: "",
    passwordError: "",
    passwordBusy: false,
    passwordAcknowledged: false,
    showBookSheet: false,
    keyboardHeight: 0,
    viewportHeight: 640,
    passwordPanelHeight: 590,
    modalFocus: "",
    scrollTop: 0,
    checklistDone: 0,
    focusTitle: false,
    focusChecklistId: "",
    wordCount: 0,
    checklistMotionItemId: "",
    checklistCountMotion: 0,
    reduceMotion: false,
    dateLabel: "",
  },

  onLoad(options = {}) {
    this._active = true;
    this._unloaded = false;
    this._dirty = false;
    this._saveTimer = null;
    this._savePromise = null;
    this._lastPersistedEncrypted = false;
    this._editorLoaded = false;
    this.noteId = options.id ? decodeURIComponent(options.id) : "";
    this._initialFocus = this.noteId ? "" : options.checklist === "1" ? "checklist" : "title";
    try { this.initialBookId = decodeURIComponent(options.bookId || ""); } catch { this.initialBookId = ""; }
    this._editorToken = getAccessToken();
    const loggedIn = Boolean(this._editorToken);
    this._owner = getStoredUser?.()?.id;
    if (loggedIn && this._owner) this._draftSlot = draftSlot(wx, this._owner, this.noteId);
    this.setData({ isLoggedIn: loggedIn, noteId: this.noteId, loading: loggedIn });
    this.setupViewport();
    const now = new Date();
    this.setData({ dateLabel: `${now.getMonth() + 1}月${now.getDate()}日 · 随手记录` });
    if (loggedIn) return this.loadEditor();
  },

  onAccessRevoked(status) {
    if (this._editorToken === undefined || this._sessionEnded) return;
    // Invalidate callbacks before aborting. A late acknowledgement must never
    // clear the draft or start another write for a now-closed entry.
    this._accessRevision = (this._accessRevision || 0) + 1;
    this._accessPaused = true;
    // Only a queued edit can safely resume automatically. A request already
    // sent to the server may have completed even if we abort the response.
    this._resumePendingSave = status === "rechecking" && this._dirty && !this._savePromise &&
      !this._encrypting && this.data.saveState === "pending";
    clearTimeout(this._saveTimer);
    clearTimeout(this._draftTimer);
    try { this._saveTask?.abort?.(); } catch { /* stale responses are also guarded below */ }
    this._saveTask = this._savePromise = null;
    this._closing = false;
    if (!["failed", "load-failed", "maintenance", "rechecking"].includes(status) ||
        this._editorToken !== getAccessToken() || (this._owner && this._owner !== getStoredUser?.()?.id)) {
      this.endEditorSession();
      return;
    }
    // Keep unsaved encrypted text only in this instance while offline.
    // Ordinary text uses the existing account-scoped, revision-checked slot.
    this.backupDraft({ endingSession: true });
    this.setData({
      focusTitle: false, focusChecklistId: "",
      passwordBusy: false, passwordValue: "", passwordConfirm: "", passwordError: "",
      showPasswordModal: false, passwordAcknowledged: false, encryptionSetupFailed: !!this._encrypting,
    });
    if (!this._resumePendingSave && (this._dirty || this._encrypting)) this.updateSaveIndicator("error", "尚未保存，点击重试");
  },

  onHide() {
    finishSheetClose(this);
    this._active = false;
    this._celebrateOnSave = false;
    this.setData({ focusTitle: false, focusChecklistId: "", checklistMotionItemId: "", checklistCountMotion: 0, saveConfirmed: false });
    if (this._loadInFlightGeneration) this._retryLoadOnShow = true;
    this._loadGeneration = (this._loadGeneration || 0) + 1;
    this._loadInFlightGeneration = null;
    this._bookRefreshGeneration = (this._bookRefreshGeneration || 0) + 1;
    if (this._dirty) this.flushBeforeLeaving();
  },

  onUnload() {
    finishSheetClose(this);
    this._unloaded = true;
    this._active = false;
    this._loadGeneration = (this._loadGeneration || 0) + 1;
    this._bookRefreshGeneration = (this._bookRefreshGeneration || 0) + 1;
    clearTimeout(this._saveTimer);
    clearTimeout(this._draftTimer);
    if (this._dirty && !this.protectedContent()) this.flushBeforeLeaving();
    if (this._keyboardListener && typeof wx.offKeyboardHeightChange === "function") {
      wx.offKeyboardHeightChange(this._keyboardListener);
    }
  },

  flushBeforeLeaving() {
    if (this._accessPaused) return;
    if (!this.sameEditorSession()) {
      this.endEditorSession();
      return;
    }
    // Avoid silently repeating a failed create (its response could have been lost).
    if (this.data.saveState === "error") this.backupDraft();
    else this.saveNow({ silent: true, unloading: this._unloaded });
  },

  async onShow() {
    this._accessPaused = false;
    this._active = true;
    if (!this.sameEditorSession()) {
      this.endEditorSession();
      return;
    }
    this.setData({ reduceMotion: reduceMotionEnabled(), motionClass: motionClass?.() || "" });
    this.guardUnsaved(this._dirty && (this.protectedContent() || !this._hasBackup));
    if (this._resumePendingSave) {
      this._resumePendingSave = false;
      this.scheduleSave();
    }
    if (this.data.isLoggedIn) {
      if (!this._editorLoaded && (this._retryLoadOnShow || !this._loadInFlightGeneration)) {
        this._retryLoadOnShow = false;
        await this.loadEditor();
      } else if (this._editorLoaded && this._refreshBooksOnShow) {
        await this.refreshBooks();
      }
    }
    if (this.noteId && !this._dirty && !this._encrypting && !this._savePromise && this._editorLoaded
        && !this.data.showDraft && this.data.saveState !== "error") {
      this.updateSaveIndicator("saved", this.data.encrypted ? "已加密 · 已自动保存" : "已自动保存");
    }
  },

  sameEditorSession() {
    return !this._accessPaused && !this._sessionEnded && (this._editorToken === undefined || (this._editorToken === getAccessToken()
      && (!this._owner || this._owner === getStoredUser?.()?.id)));
  },

  editorAction() {
    const revision = this._accessRevision;
    return () => revision === this._accessRevision && this.sameEditorSession();
  },

  protectedContent() {
    return this.data.encrypted || this._lastPersistedEncrypted || this._encrypting;
  },

  guardUnsaved(enabled) {
    if (!this._active || Boolean(enabled) === Boolean(this._leaveGuard)) return;
    this._leaveGuard = Boolean(enabled);
    if (enabled) {
      wx.enableAlertBeforeUnload?.({ message: "修改尚未保存，离开将丢失本次修改。建议继续编辑并重试。" });
    } else {
      wx.disableAlertBeforeUnload?.();
    }
  },

  offerDraft(note) {
    if (!this._draftSlot || !this.sameEditorSession()) return;
    this._baseUpdatedAt = note?.updatedAt || "";
    const draft = this._draftSlot.read();
    if (!draft) return;
    if (note?.encrypted || note?.locked || JSON.stringify(draft.payload) === JSON.stringify(this.buildPayload())) {
      this._draftSlot.clear();
      return;
    }
    this._recovery = draft;
    const { title, body, checklist } = draft.payload;
    this.setData({
      showDraft: true,
      draftAsCopy: !!note && (!note.updatedAt || note.updatedAt !== draft.updatedAt),
      draftPreview: (title || body || checklist[0]?.text || "未命名笔记").slice(0, 72),
    });
  },

  discardDraft() {
    if (!this._recovery || !this.sameEditorSession()) return;
    if (!this._draftSlot.clear()) {
      wx.showToast({ title: "草稿已变化，请重新打开", icon: "none" });
      return;
    }
    this._recovery = null;
    this.setData({ showDraft: false, draftPreview: "" });
    this.focusNewEntry();
  },

  restoreDraft() {
    if (!this._recovery || !this.sameEditorSession() || this.protectedContent()) return;
    const latest = this._draftSlot.read();
    if (latest?.revision !== this._recovery.revision) {
      this._recovery = null;
      this.setData({ showDraft: false, draftPreview: "" });
      return this.loadEditor();
    }
    const payload = this._recovery.payload;
    const book = this._books.find(b => b.id === payload.bookId) || this._books[0];
    // A changed server note is never replaced by a stale local snapshot.
    if (this.data.draftAsCopy) this.noteId = "";
    this.applyLoadedNote({ ...payload, id: this.noteId, bookId: book?.id || this.data.selectedBookId }, this._books);
    this._recovery = null;
    this.setData({ showDraft: false, draftPreview: "" });
    this.scheduleSave();
  },

  backupDraft({ endingSession = false } = {}) {
    clearTimeout(this._draftTimer);
    this._draftTimer = null;
    // The slot is fixed when the original owner opens this editor. On logout,
    // only that slot may receive the final unsent ordinary text.
    if (!this._dirty || (!endingSession && !this.sameEditorSession()) || this.data.showDraft) return;
    if (this.protectedContent() || !this.hasContent()) {
      this._draftSlot?.clear();
      this._hasBackup = false;
    } else {
      this._hasBackup = this._draftSlot?.write(this.buildPayload(), this._baseUpdatedAt);
    }
    if (!endingSession) this.guardUnsaved(!this._hasBackup && this.hasContent());
  },

  setupViewport() {
    const info = typeof wx.getWindowInfo === "function" ? wx.getWindowInfo()
      : (typeof wx.getSystemInfoSync === "function" ? wx.getSystemInfoSync() : {});
    this._windowHeight = Number(info.windowHeight) || 640;
    this.setData({ viewportHeight: this._windowHeight, passwordPanelHeight: Math.min(590, this._windowHeight * .92) });
    this._keyboardListener = event => this.onKeyboardHeightChange({ detail: event });
    if (typeof wx.onKeyboardHeightChange === "function") wx.onKeyboardHeightChange(this._keyboardListener);
  },

  onKeyboardHeightChange(event) {
    const height = Math.max(0, Number(event.detail && event.detail.height) || 0);
    const viewportHeight = Math.max(180, (this._windowHeight || 640) - height);
    this.setData({ keyboardHeight: height, viewportHeight, passwordPanelHeight: Math.min(590, viewportHeight * .96) });
    this.revealFocusedField();
  },

  onEditorFocus(event) {
    this._focusedField = event.currentTarget.id;
    this.onKeyboardHeightChange({ detail: { height: event.detail.height || this.data.keyboardHeight } });
  },

  onTitleBlur() {
    if (this.data.focusTitle) this.setData({ focusTitle: false });
  },

  onModalFocus(event) {
    this.setData({ modalFocus: event.currentTarget.id });
  },

  onEditorScroll(event) {
    this._scrollTop = event.detail.scrollTop;
  },

  revealFocusedField() {
    if (!this._focusedField || typeof wx.createSelectorQuery !== "function") return;
    const reveal = () => {
      if (!this._active || !this._focusedField) return;
      wx.createSelectorQuery().in(this).select(`#${this._focusedField}`).boundingClientRect()
        .select(".editor-scroll").boundingClientRect().exec(rects => {
          const field = rects && rects[0];
          const scroll = rects && rects[1];
          if (!field || !scroll) return;
          const delta = field.bottom > scroll.bottom - 16 ? field.bottom - scroll.bottom + 16
            : (field.top < scroll.top + 12 ? field.top - scroll.top - 12 : 0);
          if (delta) this.setData({ scrollTop: Math.max(0, (this._scrollTop || 0) + delta) });
        });
    };
    if (typeof wx.nextTick === "function") wx.nextTick(reveal);
    else reveal();
  },

  async loadEditor() {
    const generation = (this._loadGeneration || 0) + 1;
    this._loadGeneration = generation;
    this._loadInFlightGeneration = generation;
    this.setData({ loading: true, error: "" });
    try {
      const [books, security] = await Promise.all([listNotebookBooks(), getNotebookSecurity()]);
      if (!this._active || generation !== this._loadGeneration || !this.sameEditorSession()) return;
      this._security = security || {};
      const themed = (books || []).map(book => ({ ...book, ...bookTheme(book.color), initial: String(book.name || "").trim().slice(0, 1) }));
      this._books = themed;
      if (this.noteId) {
        const note = await getNotebookNote(this.noteId);
        if (!this._active || generation !== this._loadGeneration || !this.sameEditorSession()) return;
        if (note.locked) {
          this.offerDraft(note);
          this.setData({ loading: false, error: "这条加密笔记需要先在详情页解锁。" });
          return;
        }
        this.applyLoadedNote(note, themed);
        this.offerDraft(note);
      } else {
        const selected = themed.find(book => book.id === this.initialBookId) || themed[0];
        const selectedIndex = selected ? Math.max(0, themed.findIndex(book => book.id === selected.id)) : 0;
        this._editorLoaded = true;
        this.setData({
          loading: false,
          books: themed,
          bookNames: themed.map(book => book.name),
          bookIndex: selectedIndex,
          selectedBookId: selected ? selected.id : "",
          selectedBookName: selected ? selected.name : "选择笔记本",
          selectedBookFill: selected ? selected.fill : "#eaf2ff",
          selectedBookInk: selected ? selected.ink : "#2d5bff",
        });
        this.offerDraft();
        this.focusNewEntry();
      }
    } catch (error) {
      if (!this._active || generation !== this._loadGeneration || !this.sameEditorSession()) return;
      if (isNotebookUnauthorized(error)) {
        this.handleUnauthorized();
        return;
      }
      this.setData({ loading: false, error: notebookErrorMessage(error) });
    } finally {
      if (this._loadInFlightGeneration === generation) this._loadInFlightGeneration = null;
    }
  },

  focusNewEntry() {
    if (!this._initialFocus || this.data.showDraft || !this._active || !this.sameEditorSession()) return;
    const focus = this._initialFocus;
    this._initialFocus = "";
    if (focus === "checklist") this.addChecklistItem();
    else this.setData({ focusTitle: true });
  },

  async refreshBooks() {
    const generation = (this._bookRefreshGeneration || 0) + 1;
    this._bookRefreshGeneration = generation;
    try {
      const books = await listNotebookBooks();
      if (!this._active || generation !== this._bookRefreshGeneration || !this.sameEditorSession()) return;
      const themed = (books || []).map(book => ({ ...book, ...bookTheme(book.color) }));
      const selected = themed.find(book => book.id === this.data.selectedBookId) || themed[0];
      const previousBookId = this.data.selectedBookId;
      this._books = themed;
      this._refreshBooksOnShow = false;
      this.setData({
        books: themed,
        bookNames: themed.map(book => book.name),
        bookIndex: selected ? Math.max(0, themed.findIndex(book => book.id === selected.id)) : 0,
        selectedBookId: selected ? selected.id : "",
        selectedBookName: selected ? selected.name : "选择笔记本",
        selectedBookFill: selected ? selected.fill : "#eaf2ff",
        selectedBookInk: selected ? selected.ink : "#2d5bff",
      });
      if (this.data.selectedBookId !== previousBookId) this.scheduleSave();
    } catch (error) {
      if (!this._active || generation !== this._bookRefreshGeneration || !this.sameEditorSession()) return;
      if (isNotebookUnauthorized(error)) this.handleUnauthorized();
      else wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
    }
  },

  applyLoadedNote(note, books) {
    this._editorLoaded = true;
    this._initialFocus = "";
    const book = (books || []).find(item => item.id === note.bookId) || {
      id: note.bookId,
      name: note.bookName,
      color: note.bookColor,
      ...bookTheme(note.bookColor),
    };
    this.noteId = note.id;
    this._hydrating = true;
    this.setData({
      loading: false,
      books,
      bookNames: (books || []).map(item => item.name),
      bookIndex: Math.max(0, (books || []).findIndex(item => item.id === book.id)),
      noteId: note.id,
      selectedBookId: book.id,
      selectedBookName: book.name,
      selectedBookFill: book.fill || bookTheme(book.color).fill,
      selectedBookInk: book.ink || bookTheme(book.color).ink,
      title: note.title || "",
      body: note.body || "",
      wordCount: countChars(note.body),
      checklist: (note.checklist || []).map(item => ({ ...item, id: item.id || localID() })),
      tags: note.tags || [],
      checklistDone: (note.checklist || []).filter(item => item.done).length,
      focusTitle: false,
      focusChecklistId: "",
      checklistMotionItemId: "",
      checklistCountMotion: 0,
      pinned: Boolean(note.pinned),
      favorite: Boolean(note.favorite),
      encrypted: Boolean(note.encrypted),
      saveLabel: note.encrypted ? "已加密 · 已自动保存" : "已自动保存",
      saveState: "saved",
      saveConfirmed: false,
    });
    this._hydrating = false;
    this._lastPersistedEncrypted = Boolean(note.encrypted);
  },

  updateSaveIndicator(state, label, confirmed = false) {
    this.setData({ saveState: state, saveLabel: label, saveConfirmed: confirmed && !this.data.reduceMotion });
  },

  onTitleInput(event) {
    this.setData({ title: event.detail.value || "" });
    this.scheduleSave();
  },

  onBodyLineChange() {
    if (this._focusedField === "note-body" && this.data.keyboardHeight) this.revealFocusedField();
  },

  onBodyInput(event) {
    const body = event.detail.value || "";
    this.setData({ body, wordCount: countChars(body) });
    this.scheduleSave();
  },

  addChecklistItem() {
    const id = localID();
    this.setData({
      checklist: [...this.data.checklist, { id, text: "", done: false }],
      focusChecklistId: id,
    });
    this._focusedField = `check-${this.data.checklist.length - 1}`;
    this.revealFocusedField();
    if (this.hasContent()) this.scheduleSave();
  },

  onChecklistConfirm(event) {
    const index = Number(event.currentTarget.dataset.index);
    const list = this.data.checklist || [];
    if (!Number.isInteger(index) || !list[index]) return;
    if (String(list[index].text || "").trim()) {
      this.addChecklistItem();
    }
  },

  onChecklistInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || index < 0) return;
    const checklist = this.data.checklist.map((item, i) => i === index ? { ...item, text: event.detail.value || "" } : item);
    this.setData({ checklist, checklistDone: checklist.filter(item => item.done).length });
    this.scheduleSave();
  },

  toggleChecklist(event) {
    const index = Number(event.currentTarget.dataset.index);
    const item = this.data.checklist[index];
    if (!item) return;
    const done = !item.done;
    const checklist = this.data.checklist.map((entry, i) => i === index ? { ...entry, done } : entry);
    const nextDone = checklist.filter(entry => entry.done).length;
    const allCompleted = done && checklist.length >= 2 && nextDone === checklist.length;
    const { reduceMotion, checklistCountMotion } = this.data;
    this._celebrateOnSave = allCompleted;
    if (haptics && haptics.tapLight) haptics.tapLight();
    // A different animation name restarts the pop on consecutive taps.
    this.setData({
      checklist,
      checklistDone: nextDone,
      checklistMotionItemId: done && !reduceMotion ? item.id : "",
      checklistCountMotion: reduceMotion ? 0 : checklistCountMotion === 1 ? 2 : 1,
    });
    this.scheduleSave();
  },

  removeChecklist(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || index < 0) return;
    const checklist = this.data.checklist.filter((_, i) => i !== index);
    this.setData({ checklist, checklistDone: checklist.filter(item => item.done).length });
    this.scheduleSave();
  },

  openTagModal() {
    this.setData({ showTagModal: true, tagDraft: "", tagError: "" });
  },

  closeTagModal(event) {
    dismissSheet(this, this.protectedContent() ? null : event, "showTagModal", {
      showTagModal: false, tagDraft: "", tagError: "",
    });
    if (typeof wx.hideKeyboard === "function") wx.hideKeyboard();
  },

  onTagInput(event) {
    this.setData({ tagDraft: event.detail.value || "", tagError: "" });
  },

  pickTagSuggestion(event) {
    const tag = String((event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.tag) || "").trim();
    if (!tag) return;
    this.setData({ tagDraft: tag, tagError: "" });
    this.confirmTag();
  },

  confirmTag() {
    const tag = String(this.data.tagDraft || "").trim().replace(/^#+/, "").trim();
    if (!tag) {
      this.setData({ tagError: "请输入标签" });
      return;
    }
    if (Array.from(tag).length > 20) {
      this.setData({ tagError: "标签不能超过 20 个字符" });
      return;
    }
    if (this.data.tags.length >= 8) {
      this.setData({ tagError: "最多添加 8 个标签" });
      return;
    }
    if (this.data.tags.some(item => item.toLowerCase() === tag.toLowerCase())) {
      this.setData({ tagError: "这个标签已经添加了" });
      return;
    }
    this.setData({ tags: [...this.data.tags, tag], showTagModal: false, tagDraft: "", tagError: "" });
    this.scheduleSave();
  },

  removeTag(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || index < 0) return;
    this.setData({ tags: this.data.tags.filter((_, i) => i !== index) });
    this.scheduleSave();
  },

  openBookSheet() {
    if (typeof wx.hideKeyboard === "function") wx.hideKeyboard();
    this.setData({ showBookSheet: true });
  },

  closeBookSheet(event) {
    dismissSheet(this, event, "showBookSheet", { showBookSheet: false });
  },

  manageBooks() {
    this._refreshBooksOnShow = true;
    this.closeBookSheet();
    navigateTo(wx, { url: "/packages/notebook/books/index" });
  },

  onBookChange(event) {
    const index = Number(event.currentTarget.dataset.index);
    const book = this._books && this._books[index];
    if (!book || book.id === this.data.selectedBookId) return;
    this.setData({
      showBookSheet: false,
      bookIndex: index,
      selectedBookId: book.id,
      selectedBookName: book.name,
      selectedBookFill: book.fill,
      selectedBookInk: book.ink,
    });
    this.scheduleSave();
  },

  hasContent() {
    return Boolean(String(this.data.title || "").trim() || String(this.data.body || "").trim()
      || this.data.checklist.some(item => String(item.text || "").trim()));
  },

  buildPayload() {
    return {
      bookId: this.data.selectedBookId,
      title: this.data.title,
      body: this.data.body,
      checklist: this.data.checklist.map(item => ({ id: item.id && !item.id.startsWith("local-") ? item.id : "", text: item.text, done: Boolean(item.done) })),
      tags: this.data.tags,
      pinned: this.data.pinned,
      favorite: this.data.favorite,
      encrypted: this.data.encrypted,
    };
  },

  scheduleSave() {
    if (this._hydrating || !this.data.isLoggedIn || this.data.showDraft || !this.sameEditorSession()) return;
    this._dirty = true;
    if (!this.data.encryptionSetupFailed) this.updateSaveIndicator("pending", "等待保存…");
    clearTimeout(this._saveTimer);
    clearTimeout(this._draftTimer);
    if (this.protectedContent()) this.guardUnsaved(true);
    else this._draftTimer = setTimeout(() => this.backupDraft(), 160);
    if (this._encrypting) return;
    this._saveTimer = setTimeout(() => this.saveNow({ silent: true }), 650);
  },

  async saveNow(options = {}) {
    clearTimeout(this._saveTimer);
    if (!this.data.isLoggedIn || !this.sameEditorSession() || this.data.showDraft || this._encrypting) return false;
    if (this._dirty) this.backupDraft();
    if (this._savePromise) {
      return this._savePromise;
    }
    if (!this.hasContent()) {
      if (this.noteId) {
        this._dirty = false;
        this.updateSaveIndicator("error", "笔记不能为空");
        return false;
      }
      this._dirty = false;
      this.updateSaveIndicator("saved", "开始输入后自动保存");
      return true;
    }
    if (!this._dirty && this.noteId) return true;
    const current = this.editorAction();
    const track = task => { this._saveTask = task; };
    const saving = (async () => {
      let saved = true;
      while (true) {
        if (!current()) return false;
        const payload = this.buildPayload();
        const snapshot = JSON.stringify(payload);
        if (options.unloading !== true) this.updateSaveIndicator("saving", "正在保存…");
        try {
          const note = this.noteId
            ? await updateNotebookNote(this.noteId, payload, track)
            : await createNotebookNote(payload, track);
          if (!current()) return false;
          if (payload.encrypted && note.encrypted !== true) throw new Error("未能确认加密，请重试");
          const created = !this.noteId;
          this.noteId = note.id;
          this._baseUpdatedAt = note.updatedAt || "";
          this._lastPersistedEncrypted = Boolean(note.encrypted);
          if (options.unloading !== true && this._active) {
            this.setData({
              noteId: note.id,
              pinned: Boolean(note.pinned),
              favorite: Boolean(note.favorite),
              encrypted: Boolean(note.encrypted),
            });
          }
          this._dirty = JSON.stringify(this.buildPayload()) !== snapshot;
          if (created && this._draftSlot) {
            this._draftSlot.clear();
            this._draftSlot = draftSlot(wx, this._owner, note.id);
          }
          if (this._dirty) this.backupDraft();
        } catch (error) {
          if (!current()) return false;
          saved = false;
          this._dirty = true;
          this.backupDraft();
          if (this._unloaded) return false;
          if (isNotebookUnauthorized(error)) {
            this.handleUnauthorized();
          } else if (isNotebookLockedError(error)) {
            this.updateSaveIndicator("error", "解锁已过期，请重新输入密码");
            this._resumeSaveAfterUnlock = true;
            if (this._active) this.openPasswordModal("unlock");
          } else if (options.unloading !== true) {
            this.updateSaveIndicator("error", this._hasBackup ? "已存本机，点击重试" : notebookErrorMessage(error));
            if (!options.silent) wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
          }
          break;
        }
        if (!this._dirty) break;
      }
      if (saved) {
        this._dirty = false;
        clearTimeout(this._draftTimer);
        clearTimeout(this._saveTimer);
        this._draftSlot?.clear();
        this._hasBackup = false;
        this.guardUnsaved(false);
        if (options.unloading !== true && this._active) {
          this.updateSaveIndicator("saved", this.data.encrypted ? "已加密 · 已自动保存" : "已自动保存", true);
          const list = this.data.checklist;
          if (this._celebrateOnSave && list.length >= 2 && list.every(item => item.done && item.text.trim())) {
            this.setData({
              ...(shouldCelebrate?.() ? { confettiTrigger: Date.now() } : {}),
              toastText: "待办清单已全部完成", toastTone: "success", toastNonce: (this.data.toastNonce || 0) + 1,
            });
            haptics.notifySuccess?.();
          }
        }
        this._celebrateOnSave = false;
      }
      return saved;
    })();
    this._savePromise = saving;
    try {
      return await saving;
    } finally {
      if (this._savePromise === saving) this._saveTask = this._savePromise = null;
    }
  },

  retrySave() {
    if (this.data.encryptionSetupFailed) return this.toggleEncryption();
    return this.saveNow({ silent: false });
  },

  async saveAndClose() {
    const current = this.editorAction();
    if (!current()) return;
    if (this.data.encryptionSetupFailed) return this.toggleEncryption();
    if (this._closing || this._encrypting || this.data.showDraft) return;
    if (!this.hasContent()) {
      if (this.noteId) {
        wx.showToast({ title: "至少保留标题、正文或清单", icon: "none" });
        return;
      }
      this._draftSlot?.clear();
      this.guardUnsaved(false);
      wx.navigateBack();
      return;
    }
    this._closing = true;
    const saved = await this.saveNow();
    if (!current()) return;
    this._closing = false;
    if (!this._active) return;
    if (!saved) {
      if (this.protectedContent() && !this.data.showPasswordModal && this.data.isLoggedIn) {
        wx.showModal({
          title: "加密修改尚未保存",
          content: "不会在本机保留明文草稿。离开后，本次未保存的修改将丢失。",
          confirmText: "继续编辑", cancelText: "放弃修改",
          success: result => {
            if (result.cancel && current() && this._active && this._dirty) {
              clearTimeout(this._saveTimer);
              this._dirty = false;
              this.guardUnsaved(false);
              wx.navigateBack();
            }
          },
        });
      }
      return;
    }
    wx.navigateBack();
  },

  async toggleEncryption() {
    const current = this.editorAction();
    if (!current()) return;
    if (this.data.passwordBusy || this._savePromise || (this._encrypting && !this.data.encryptionSetupFailed)) {
      wx.showToast({ title: "正在保存，请稍后再试", icon: "none" });
      return;
    }
    if (this.data.encrypted) {
      this.disableEncryption();
      return;
    }
    // Suspend both autosave and local backups during setup or unlock.
    this._encrypting = true;
    this.setData({ encryptionSetupFailed: false });
    clearTimeout(this._saveTimer);
    clearTimeout(this._draftTimer);
    this._hasBackup = false;
    if (this._dirty) this.guardUnsaved(true);
    if (this._draftSlot?.clear() === false) {
      this.encryptionSetupError("本机草稿未能清除，请重试");
      return;
    }
    try {
      const security = await getNotebookSecurity();
      if (!current() || this._unloaded) return;
      this._security = security || {};
      if (!security.hasPassword) {
        this.openPasswordModal("setup");
        return;
      }
      if (!security.unlocked) {
        this.openPasswordModal("unlock");
        return;
      }
      this.confirmEncryption();
    } catch (error) {
      if (!current() || this._unloaded) return;
      if (isNotebookUnauthorized(error)) this.handleUnauthorized();
      else this.encryptionSetupError(notebookErrorMessage(error));
    }
  },

  encryptionSetupError(message) {
    // Keep both saves paused until the user explicitly chooses a mode.
    this.setData({ encryptionSetupFailed: true });
    this.updateSaveIndicator("error", "加密未完成，点击重试");
    if (this._active) wx.showToast({ title: message, icon: "none" });
  },

  cancelEncryptionSetup() {
    if (!this._encrypting) return;
    this._encrypting = false;
    this.setData({ encryptionSetupFailed: false });
    if (this._dirty) this.scheduleSave();
    else this.updateSaveIndicator("saved", this.noteId ? "已自动保存" : "开始输入后自动保存");
  },

  confirmEncryption() {
    const current = this.editorAction();
    wx.showModal({
      title: "开启加密笔记？",
      content: "标题、正文、清单和标签都会转为密文保存。",
      confirmText: "开启加密", cancelText: "普通保存",
      success: result => current() && (result.confirm ? this.applyEncryption() : this.cancelEncryptionSetup()),
      fail: () => current() && this.encryptionSetupError("未能开启加密，请重试"),
    });
  },

  openPasswordModal(mode) {
    this.setData({
      showPasswordModal: true,
      passwordMode: mode,
      passwordValue: "",
      passwordConfirm: "",
      passwordError: "",
      passwordAcknowledged: false,
    });
  },

  togglePasswordAcknowledged() {
    this.setData({ passwordAcknowledged: !this.data.passwordAcknowledged, passwordError: "" });
  },

  closePasswordModal(event) {
    if (this.data.passwordBusy) return;
    // A cancelled decrypt attempt remains encrypted. A failed encrypt attempt
    // retains its encryption intent so a later autosave cannot persist plaintext.
    const restoreEncrypted = this._resumeSaveAfterUnlock && !this.data.encrypted && this._lastPersistedEncrypted
      ? true
      : null;
    this._resumeSaveAfterUnlock = false;
    const update = { showPasswordModal: false, passwordValue: "", passwordConfirm: "", passwordError: "" };
    if (restoreEncrypted !== null) update.encrypted = restoreEncrypted;
    const immediate = this.data.passwordValue || this.data.passwordConfirm || restoreEncrypted;
    dismissSheet(this, immediate ? null : event, "showPasswordModal", update);
    this.cancelEncryptionSetup();
    if (typeof wx.hideKeyboard === "function") wx.hideKeyboard();
  },

  onPasswordInput(event) {
    this.setData({ passwordValue: event.detail.value || "", passwordError: "" });
  },

  onPasswordConfirmInput(event) {
    this.setData({ passwordConfirm: event.detail.value || "", passwordError: "" });
  },

  async submitPasswordModal() {
    const current = this.editorAction();
    if (this.data.passwordBusy || !current()) return;
    const password = String(this.data.passwordValue || "");
    if (!password) {
      this.setData({ passwordError: "请输入笔记密码" });
      return;
    }
    if (this.data.passwordMode === "setup") {
      const length = Array.from(password).length;
      if (length < 6 || length > 32) {
        this.setData({ passwordError: "笔记密码需为 6–32 位" });
        return;
      }
      if (!this.data.passwordAcknowledged) {
        this.setData({ passwordError: "请先确认已了解并记住密码" });
        return;
      }
      if (password !== this.data.passwordConfirm) {
        this.setData({ passwordError: "两次输入的密码不一致" });
        return;
      }
    }
    this.setData({ passwordBusy: true, passwordError: "" });
    try {
      if (this.data.passwordMode === "setup") {
        await setNotebookPassword("set", "", password);
        if (!current() || this._unloaded) return;
        this.setData({ passwordMode: "unlock", passwordConfirm: "" });
      }
      await unlockNotebook(password, () => current() && !this._unloaded);
      if (!current() || this._unloaded) return;
      this.setData({ passwordBusy: false, showPasswordModal: false, passwordValue: "", passwordConfirm: "" });
      if (this._resumeSaveAfterUnlock) {
        this._resumeSaveAfterUnlock = false;
        this._saveTimer = setTimeout(() => current() && this.saveNow({ silent: false }), 0);
      } else if (!this.data.encrypted) {
        this.confirmEncryption();
      }
    } catch (error) {
      if (!current() || this._unloaded) return;
      if (isNotebookUnauthorized(error)) {
        this.handleUnauthorized();
        return;
      }
      if (error && error.code === "notebook_note_password_already_set") {
        this.setData({ passwordMode: "unlock", passwordConfirm: "" });
      }
      this.setData({ passwordBusy: false, passwordError: notebookErrorMessage(error) });
    }
  },

  async applyEncryption() {
    const current = this.editorAction();
    if (this.data.passwordBusy || !current() || this._unloaded) return;
    clearTimeout(this._draftTimer);
    if (this._draftSlot?.clear() === false) {
      this._encrypting = true;
      this.encryptionSetupError("本机草稿未能清除，请重试");
      return;
    }
    this._encrypting = false;
    this._hasBackup = false;
    if (!this.hasContent()) {
      this.setData({ encrypted: true });
      wx.showToast({ title: "加密已开启", icon: "none" });
      return;
    }
    this.setData({ encrypted: true });
    this._dirty = true;
    const saved = await this.saveNow({ silent: false });
    if (!current()) return;
    if (!saved && this._active) {
      this.updateSaveIndicator("error", "加密保存失败，点击重试");
      return;
    }
    if (saved && this._active) wx.showToast({ title: "已加密保存", icon: "success" });
  },

  disableEncryption() {
    const current = this.editorAction();
    wx.showModal({
      title: "取消这条笔记的加密？",
      content: "取消后标题、正文、清单和标签会恢复为普通笔记，并重新参与搜索。",
      confirmText: "取消加密",
      confirmColor: "#c74d38",
      success: async result => {
        if (!result.confirm || !current() || this._unloaded) return;
        if (!this.noteId) {
          this.setData({ encrypted: false, saveState: "saved", saveLabel: "已取消加密" });
          return;
        }
        this.setData({ encrypted: false });
        this._dirty = true;
        const saved = await this.saveNow({ silent: false });
        if (!current()) return;
        if (!saved && this._active) {
          if (!this._resumeSaveAfterUnlock) this.setData({ encrypted: true });
          return;
        }
        if (saved && this._active) wx.showToast({ title: "已取消加密", icon: "none" });
      },
    });
  },

  handleUnauthorized() {
    if (!this.sameEditorSession()) return;
    this.endEditorSession();
    clearSession();
  },

  endEditorSession() {
    this.guardUnsaved(false);
    if (this._sessionEnded) return;
    clearTimeout(this._saveTimer);
    finishSheetClose(this);
    this.backupDraft({ endingSession: true });
    this._sessionEnded = true;
    this._dirty = false;
    this._editorLoaded = false;
    this._draftSlot = null;
    this._recovery = null;
    this._books = [];
    this._security = null;
    this._editorToken = "";
    this._owner = null;
    this.noteId = "";
    if (this._unloaded) return;
    if (this._active) wx.hideKeyboard?.();
    this.setData({
      isLoggedIn: false, loading: false, error: "", noteId: "",
      focusTitle: false, focusChecklistId: "",
      title: "", body: "", checklist: [], tags: [], wordCount: 0, checklistDone: 0,
      showDraft: false, draftAsCopy: false, draftPreview: "",
      showBookSheet: false, books: [], bookNames: [], selectedBookName: "", selectedBookId: "",
      showTagModal: false, tagDraft: "", tagError: "",
      showPasswordModal: false, passwordValue: "", passwordConfirm: "", passwordError: "",
      passwordBusy: false, passwordAcknowledged: false, encryptionSetupFailed: false,
    });
  },

  openLogin() {
    navigateTo(wx, { url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(withPlacement("/packages/notebook/index/index", this._tplPlacement))}` });
  },

  retry() {
    if (this.data.isLoggedIn) this.loadEditor();
  },

  noop() {},
}));
