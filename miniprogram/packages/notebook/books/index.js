const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const {
  listNotebookBooks,
  createNotebookBook,
  updateNotebookBook,
  deleteNotebookBook,
  notebookErrorMessage,
  isNotebookUnauthorized,
} = require("../utils/notebook-api");
const { bookTheme } = require("../utils/notebook-format");
const { getAccessToken, clearSession } = require("../../../utils/auth");
const { motionClass } = require("../../../utils/ui-motion");
const { dismissSheet, finishSheetClose } = require("../../../utils/sheet-motion");

const palette = ["#2d5bff", "#20a97a", "#ff765e", "#7b61ff", "#e8a33d"];

Page(withTemplate("notes.books", {
  data: {
    isLoggedIn: false,
    motionClass: "",
    loading: false,
    busy: false,
    error: "",
    books: [],
    newBookName: "",
    nameValid: false,
    renameValid: false,
    selectedColor: palette[0],
    colors: palette,
    createOpen: false,
    keyboardHeight: 0,
    createBodyHeight: 360,
    selectedBook: null,
    renameOpen: false,
    renameName: "",
    deleteOpen: false,
  },

  onLoad() {
    this._active = true;
    this._accountToken = getAccessToken();
    this.setData({ isLoggedIn: Boolean(this._accountToken) });
    this.measureSheetViewport();
  },

  onShow() {
    this._active = true;
    const token = getAccessToken();
    if (token !== this._accountToken) this.onAccessRevoked();
    this._accountToken = token;
    const loggedIn = Boolean(token);
    this.setData({ isLoggedIn: loggedIn, motionClass: motionClass?.() || "" });
    if (loggedIn) this.loadBooks();
  },

  onAccessRevoked() {
    this._bookRevision = (this._bookRevision || 0) + 1;
    this._generation = (this._generation || 0) + 1;
    finishSheetClose(this);
    this.setData({
      books: [], selectedBook: null, newBookName: "", renameName: "", nameValid: false,
      renameValid: false, createOpen: false, renameOpen: false, deleteOpen: false,
      busy: false, loading: false, error: "",
    });
  },

  onHide() {
    this._bookRevision = (this._bookRevision || 0) + 1;
    finishSheetClose(this);
    this._active = false;
    if (this.data.busy) this.setData({ busy: false });
    this._generation = (this._generation || 0) + 1;
  },

  onUnload() {
    this.onHide();
  },

  async onPullDownRefresh() {
    try {
      if (this.data.isLoggedIn) await this.loadBooks();
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  async loadBooks() {
    const generation = (this._generation || 0) + 1;
    this._generation = generation;
    this.setData({ loading: true, error: "" });
    try {
      const books = await listNotebookBooks();
      if (!this._active || generation !== this._generation) return;
      this.setData({
        loading: false,
        books: books.map(book => ({ ...book, ...bookTheme(book.color), initial: String(book.name || "").trim().slice(0, 1) })),
      });
    } catch (error) {
      if (!this._active || generation !== this._generation) return;
      if (isNotebookUnauthorized(error)) {
        clearSession();
        this.setData({ isLoggedIn: false, loading: false });
        return;
      }
      this.setData({ loading: false, error: notebookErrorMessage(error) });
    }
  },

  onNameInput(event) {
    this.setData({ newBookName: event.detail.value || "", nameValid: Boolean((event.detail.value || "").trim()) });
  },

  selectColor(event) {
    const color = event.currentTarget.dataset.color;
    if (color) this.setData({ selectedColor: color });
  },

  bookAction() {
    const token = getAccessToken();
    const revision = this._bookRevision;
    return () => this._active && this._bookRevision === revision && token === getAccessToken();
  },

  async createBook() {
    if (this.data.busy) return;
    if (this.data.books.length >= 20) { wx.showToast({ title: "最多创建 20 本笔记本", icon: "none" }); return; }
    const name = this.data.newBookName.trim();
    if (!name) {
      wx.showToast({ title: "请输入笔记本名称", icon: "none" });
      return;
    }
    const current = this.bookAction();
    if (!current()) return;
    this.setData({ busy: true });
    try {
      await createNotebookBook(name, this.data.selectedColor);
      if (!current()) return;
      this.dismissCreateKeyboard();
      this.setData({ newBookName: "", busy: false, createOpen: false });
      wx.showToast({ title: "已创建", icon: "success" });
      await this.loadBooks();
    } catch (error) {
      if (!current()) return;
      this.setData({ busy: false });
      this.handleActionError(error);
    }
  },

  measureSheetViewport() {
    const info = typeof wx.getWindowInfo === "function" ? wx.getWindowInfo()
      : (typeof wx.getSystemInfoSync === "function" ? wx.getSystemInfoSync() : {});
    this._windowHeight = Number(info.windowHeight) || 640;
    this._windowWidth = Number(info.windowWidth) || 375;
    this._safeBottom = info.safeArea ? Math.max(0, (Number(info.screenHeight) || this._windowHeight) - info.safeArea.bottom) : 0;
    this.resizeCreateBody(this.data.keyboardHeight);
  },
  resizeCreateBody(height) {
    const keyboardHeight = Math.max(0, Number(height) || 0);
    const available = Math.max(180, (this._windowHeight || 640) - keyboardHeight);
    // The header and action row stay visible while the preview and fields scroll.
    const reserved = 268 * (this._windowWidth || 375) / 750 + (keyboardHeight ? 0 : this._safeBottom || 0);
    this.setData({ keyboardHeight, createBodyHeight: Math.max(72, Math.min(390, Math.floor(available * .94 - reserved))) });
  },
  onCreateKeyboardChange(event) { this.resizeCreateBody(event.detail && event.detail.height); },
  dismissCreateKeyboard() {
    this.resizeCreateBody(0);
    if (typeof wx.hideKeyboard === "function") wx.hideKeyboard();
  },

  openCreate() {
    if (this.data.books.length >= 20) { wx.showToast({ title: "最多创建 20 本笔记本", icon: "none" }); return; }
    this.measureSheetViewport();
    this.setData({ createOpen: true, newBookName: "", nameValid: false, selectedColor: palette[0] });
  },
  closeCreate(event) {
    if (this.data.busy) return;
    this.dismissCreateKeyboard();
    dismissSheet(this, event, "createOpen", { createOpen: false });
  },
  stopPropagation() {},
  openBookMenu(event) {
    const book = this.data.books.find(item => item.id === event.currentTarget.dataset.id);
    if (book && !this.data.busy) this.setData({ selectedBook: book });
  },
  closeBookMenu(event) {
    if (!this.data.busy) dismissSheet(this, event, "selectedBook", { selectedBook: null });
  },
  renameBook(event) {
    if (this.data.busy) return;
    const id = event && event.currentTarget.dataset.id;
    const book = id ? this.data.books.find(item => item.id === id) : this.data.selectedBook;
    if (book) this.setData({ selectedBook: book, renameOpen: true, renameName: book.name, renameValid: true });
  },
  onRenameInput(event) { this.setData({ renameName: event.detail.value || "", renameValid: Boolean((event.detail.value || "").trim()) }); },
  closeRename() { if (!this.data.busy) this.setData({ renameOpen: false }); },
  async saveRename() {
    const book = this.data.selectedBook;
    const name = this.data.renameName.trim();
    if (this.data.busy || !book || !name) return;
    if (name === book.name) { this.setData({ renameOpen: false, selectedBook: null }); return; }
    const current = this.bookAction();
    if (!current()) return;
    this.setData({ busy: true });
    try {
      await updateNotebookBook(book.id, { name });
      if (!current()) return;
      this.setData({ busy: false, renameOpen: false, selectedBook: null });
      wx.showToast({ title: "名称已更新", icon: "success" });
      await this.loadBooks();
    } catch (error) {
      if (!current()) return;
      this.setData({ busy: false });
      this.handleActionError(error);
    }
  },
  deleteBook(event) {
    if (this.data.busy) return;
    const id = event && event.currentTarget.dataset.id;
    const book = id ? this.data.books.find(item => item.id === id) : this.data.selectedBook;
    if (!book) return;
    if (book.noteCount > 0) { wx.showToast({ title: "请先清空笔记再删除", icon: "none" }); return; }
    this.setData({ selectedBook: book, deleteOpen: true });
  },
  closeDelete() { if (!this.data.busy) this.setData({ deleteOpen: false }); },
  async confirmDelete() {
    const book = this.data.selectedBook;
    if (this.data.busy || !book || book.noteCount > 0) return;
    const current = this.bookAction();
    if (!current()) return;
    this.setData({ busy: true });
    try {
      await deleteNotebookBook(book.id);
      if (!current()) return;
      this.setData({ busy: false, deleteOpen: false, selectedBook: null });
      wx.showToast({ title: "已删除", icon: "success" });
      await this.loadBooks();
    } catch (error) {
      if (!current()) return;
      this.setData({ busy: false });
      this.handleActionError(error);
    }
  },

  handleActionError(error) {
    if (isNotebookUnauthorized(error)) {
      clearSession();
      this.setData({ isLoggedIn: false });
      navigateTo(wx, { url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(withPlacement("/packages/notebook/books/index", this._tplPlacement))}` });
      return;
    }
    wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
  },

  openLogin() {
    navigateTo(wx, { url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(withPlacement("/packages/notebook/books/index", this._tplPlacement))}` });
  },

  retry() {
    this.loadBooks();
  },
}));
