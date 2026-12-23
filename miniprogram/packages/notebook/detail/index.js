const { navigateTo } = require("../../../utils/page-entry");
const { withPlacement } = require("../../../utils/template-share");
const { withTemplate } = require("../../../utils/template-host");
const { shareCover } = require("../../../utils/online-assets");
const {
  getNotebookNote,
  updateNotebookNote,
  deleteNotebookNote,
  unlockNotebook,
  notebookErrorMessage,
  isNotebookUnauthorized,
  isNotebookLockedError,
} = require("../utils/notebook-api");
const { decorateNote, formatNoteTime, bookTheme } = require("../utils/notebook-format");
const { getAccessToken, clearSession } = require("../../../utils/auth");
const haptics = require("../../../utils/haptics");
const { motionClass, shouldCelebrate } = require("../../../utils/ui-motion");
const { dismissSheet, finishSheetClose } = require("../../../utils/sheet-motion");

function noteSummary(body, checklist) {
  const characterCount = Array.from(String(body || "").replace(/\s+/g, "")).length;
  const doneCount = checklist.filter(item => item.done).length;
  const parts = [];
  if (characterCount) parts.push(`${characterCount} 字`);
  if (checklist.length) parts.push(`清单 ${doneCount}/${checklist.length}`);
  return parts.join(" · ");
}

Page(withTemplate("notes.detail", {
  data: {
    isLoggedIn: false,
    loading: true,
    error: "",
    note: null,
    title: "",
    body: "",
    checklist: [],
    tags: [],


    bookName: "",
    bookFill: "#eaf2ff",
    bookInk: "#2d5bff",
    updatedLabel: "",
    summaryLabel: "",
    checklistDone: 0,
    favorite: false,
    pinned: false,
    favoriteBusy: false,
    checklistBusy: false,
    checklistError: "",
    checklistMotionItemId: "",
    motionClass: "",

    encrypted: false,
    locked: false,
    showUnlockSheet: false,
    unlockPassword: "",
    unlockError: "",
    unlockBusy: false,
    showMoreSheet: false,
    passwordVisible: false,
    toastText: "",
    toastTone: "success",
    toastNonce: 0,
  },

  showPillToast(text, tone = "success") {
    this.setData({ toastText: text, toastTone: tone, toastNonce: (this.data.toastNonce || 0) + 1 });
  },

  onLoad(options = {}) {
    this._active = true;
    this.noteId = options.id ? decodeURIComponent(options.id) : "";
    this._detailToken = getAccessToken();
    this.setData({ isLoggedIn: Boolean(this._detailToken) });
    if (typeof wx.showShareMenu === "function") wx.showShareMenu({ menus: ["shareAppMessage"] });
  },

  onShow() {
    this._active = true;
    const token = getAccessToken();
    const loggedIn = Boolean(token);
    if ((this._detailToken !== undefined && this._detailToken !== token)
        || (this._checklistQueue && this._checklistQueue.token !== token)) {
      this.resetDetail();
    }
    this._detailToken = token;
    this.setData({ isLoggedIn: loggedIn, motionClass: motionClass?.() || "" });
    this.guardChecklist();
    if (!this.noteId) {
      this.setData({ loading: false, error: "没有找到这条笔记" });
      return;
    }
    if (loggedIn) this.loadNote();
  },

  onAccessRevoked(status) {
    const queue = this._checklistQueue;
    this.resetDetail();
    if (queue && queue.token === getAccessToken?.() &&
        ["rechecking", "failed", "load-failed", "maintenance"].includes(status)) {
      // Restore only edits by ID. Refetch the text under the next authorization.
      this._checklistQueue = { ...queue, task: null };
    }
  },

  detailAction() {
    const token = getAccessToken?.();
    const revision = this._detailRevision;
    return () => this._active && this._detailRevision === revision && token === getAccessToken?.();
  },

  resetDetail() {
    this._detailRevision = (this._detailRevision || 0) + 1;
    try { this._checklistQueue?.task?.abort?.(); } catch { /* queue identity also guards callbacks */ }
    finishSheetClose(this);
    this._generation = (this._generation || 0) + 1;
    this._checklistQueue = null;
    this._note = null;
    this.setData({
      loading: false, error: "", note: null, body: "", title: "", tags: [], bookName: "",
      checklistBusy: false, checklistError: "", checklist: [], checklistDone: 0, summaryLabel: "",
      showMoreSheet: false, showUnlockSheet: false, passwordVisible: false,
      unlockBusy: false, unlockError: "", unlockPassword: "",
      favorite: false, favoriteBusy: false, pinned: false, encrypted: false, locked: false,
    });
    this.guardChecklist();
  },

  onHide() {
    this._detailRevision = (this._detailRevision || 0) + 1;
    if (this.data.unlockBusy || this.data.favoriteBusy) this.setData({
      unlockBusy: false, favoriteBusy: false, unlockPassword: "", passwordVisible: false,
    });
    finishSheetClose(this);
    this._active = false;
    if (this.data.checklistMotionItemId) this.setData({ checklistMotionItemId: "" });
    if (this._vaultTimer) clearTimeout(this._vaultTimer);
    if (this.data.vaultJustUnlocked) this.setData({ vaultJustUnlocked: false });
    this._generation = (this._generation || 0) + 1;
  },

  onUnload() {
    this._unloaded = true;
    this.onHide();
  },

  guardChecklist() {
    if (!this._active) return;
    const unsynced = Boolean(this.data.checklistError);
    if (unsynced === Boolean(this._checklistGuard)) return;
    this._checklistGuard = unsynced;
    if (unsynced) wx.enableAlertBeforeUnload?.({ message: "清单尚未同步，离开将丢失未保存的勾选。" });
    else wx.disableAlertBeforeUnload?.();
  },

  async onPullDownRefresh() {
    try {
      if (this.data.isLoggedIn) await this.loadNote();
    } finally {
      wx.stopPullDownRefresh();
    }
  },

  async loadNote() {
    if (!this.noteId || this.data.checklistBusy || (this.data.checklistError && !this.data.encrypted)) return;
    const generation = (this._generation || 0) + 1;
    this._generation = generation;
    const token = getAccessToken?.();
    this.setData({ loading: true, error: "", checklistMotionItemId: "" });
    try {
      const note = await getNotebookNote(this.noteId);
      if (!this._active || generation !== this._generation || token !== getAccessToken?.()) return;
      const theme = bookTheme(note.bookColor);
      const encrypted = Boolean(note.encrypted);
      const locked = Boolean(note.locked);
      this._note = note;
      if (encrypted && typeof wx.hideShareMenu === "function") wx.hideShareMenu();
      else if (!encrypted && typeof wx.showShareMenu === "function") wx.showShareMenu({ menus: ["shareAppMessage"] });
      if (locked) {
        this.setData({
          loading: false,
          note,
          title: "",
          body: "",
          checklist: [],
          checklistDone: 0,
          summaryLabel: "",
          tags: [],


          bookName: note.bookName,
          bookFill: theme.fill,
          bookInk: theme.ink,
          updatedLabel: formatNoteTime(note.updatedAt),
          favorite: Boolean(note.favorite),
          pinned: Boolean(note.pinned),
          encrypted: true,
          locked: true,
          unlockError: "",
        });
        return;
      }
      const decorated = decorateNote(note);
      // Reapply pending checks by stable ID only after the server grants access.
      const edits = this._checklistQueue?.edits;
      const checklist = (note.checklist || []).map(item => ({
        ...item, done: edits?.has(item.id) ? edits.get(item.id) : Boolean(item.done),
      }));
      const checklistDone = checklist.filter(item => item.done).length;
      this.setData({
        loading: false,
        note: decorated,
        title: decorated.displayTitle,
        body: note.body || "",
        checklist,
        checklistDone,
        checklistError: edits?.size ? "勾选尚未同步，已保留本次修改" : "",
        summaryLabel: noteSummary(note.body, checklist),
        tags: note.tags || [],
        bookName: note.bookName,
        bookFill: theme.fill,
        bookInk: theme.ink,
        updatedLabel: formatNoteTime(note.updatedAt),
        favorite: Boolean(note.favorite),
        pinned: Boolean(note.pinned),
        encrypted,
        locked: false,
        unlockError: "",
      });
      this.guardChecklist();
    } catch (error) {
      if (!this._active || generation !== this._generation || token !== getAccessToken?.()) return;
      if (isNotebookUnauthorized(error)) {
        this.handleError(error);
        return;
      }
      this.setData({ loading: false, error: notebookErrorMessage(error) });
    }
  },

  async toggleFavorite() {
    if (this.data.locked) {
      this.openUnlockSheet();
      return;
    }
    if (this.data.favoriteBusy || !this._note) return;
    const current = this.detailAction();
    const next = !this.data.favorite;
    this.setData({ favoriteBusy: true, favorite: next });
    try {
      const note = await updateNotebookNote(this.noteId, { favorite: next });
      if (!current()) return;
      this._note = note;
      this.setData({ favoriteBusy: false, favorite: Boolean(note.favorite), pinned: Boolean(note.pinned) });
      if (haptics && haptics.tapMedium) haptics.tapMedium();
      this.showPillToast(next ? "已收藏笔记" : "已取消收藏", next ? "success" : "info");
    } catch (error) {
      if (!current()) return;
      this.setData({ favoriteBusy: false, favorite: !next });
      this.handleError(error);
    } finally {
      if (!this._active && this.data.favoriteBusy) this.setData({ favoriteBusy: false });
    }
  },

  toggleChecklistItem(event) {
    if (this.data.locked) {
      this.openUnlockSheet();
      return;
    }
    if (!this._note) return;
    const index = Number(event.currentTarget.dataset.index);
    const prevList = this.data.checklist || [];
    if (!Number.isInteger(index) || !prevList[index]) return;
    const nextList = prevList.map((item, i) => i === index ? { ...item, done: !item.done } : item);
    const nextDone = nextList.filter(item => item.done).length;
    const queue = this._checklistQueue || {
      token: getAccessToken?.(), noteId: this.noteId, edits: new Map(), revision: 0,
    };
    this._checklistQueue = queue;
    queue.edits.set(nextList[index].id, nextList[index].done);
    queue.revision++;
    if (haptics && haptics.tapLight) haptics.tapLight();
    this.setData({
      checklist: nextList,
      checklistDone: nextDone,
      checklistMotionItemId: nextList[index].done && !this.data.motionClass ? nextList[index].id : "",
      summaryLabel: noteSummary(this.data.body, nextList),
    });
    if (!this.data.checklistError) return this.retryChecklist();
  },

  async retryChecklist() {
    const queue = this._checklistQueue;
    const current = () => this._checklistQueue === queue && queue.noteId === this.noteId && queue.token === getAccessToken?.();
    if (!queue || !current() || this.data.locked || this.data.checklistBusy) return;
    this.setData({ checklistBusy: true, checklistError: "" });
    try {
      // One request at a time. An older response never replaces newer local taps.
      while (current()) {
        const revision = queue.revision;
        const checklist = this.data.checklist.map(({id, text, done}) => ({id, text, done}));
        const note = await updateNotebookNote(queue.noteId, { checklist }, task => { queue.task = task; });
        if (!current()) return;
        if (queue.revision !== revision) continue;
        this._checklistQueue = null;
        if (this._unloaded) return;
        this._note = note;
        const saved = note.checklist || checklist;
        const done = saved.filter(item => item.done).length;
        this.setData({
          checklistBusy: false, checklist: saved, checklistDone: done,
          summaryLabel: noteSummary(this.data.body, saved),
        });
        if (!this._active) return;
        this.guardChecklist();
        if (saved.length >= 2 && done === saved.length) {
          if (!shouldCelebrate || shouldCelebrate()) this.setData({ confettiTrigger: Date.now() });
          if (haptics && haptics.notifySuccess) haptics.notifySuccess();
          this.showPillToast("待办清单已全部完成");
        }
        return;
      }
    } catch (error) {
      if (!current() || this._unloaded) return;
      this.setData({
        checklistBusy: false, checklistError: "勾选尚未同步，已保留本次修改",
      });
      this.guardChecklist();
      if (isNotebookUnauthorized(error) || isNotebookLockedError(error)) this.handleError(error);
    }
  },

  copyNoteText() {
    this.closeMore();
    if (this.data.locked) {
      this.openUnlockSheet();
      return;
    }
    const parts = [];
    if (this.data.title) parts.push(this.data.title);
    if (this.data.body) parts.push(this.data.body);
    if (this.data.checklist && this.data.checklist.length) {
      parts.push(this.data.checklist.map(item => `${item.done ? "[已完成]" : "[待办]"} ${item.text}`).join("\n"));
    }
    const text = parts.join("\n\n").trim();
    if (!text) {
      wx.showToast({ title: "没有可复制的内容", icon: "none" });
      return;
    }
    wx.setClipboardData({
      data: text,
      success() {
        wx.showToast({ title: "已复制笔记内容", icon: "none" });
      },
    });
  },

  openMore() {
    if (this._note) this.setData({ showMoreSheet: true });
  },

  closeMore(event) {
    dismissSheet(this, event, "showMoreSheet", { showMoreSheet: false });
  },

  editEncryption() {
    this.closeMore();
    this.editNote();
  },

  deleteFromSheet() {
    this.closeMore();
    this.confirmDelete();
  },

  async togglePinned() {
    if (this.data.locked) {
      this.openUnlockSheet();
      return;
    }
    this.closeMore();
    const next = !this.data.pinned;
    const current = this.detailAction();
    try {
      const note = await updateNotebookNote(this.noteId, { pinned: next });
      if (!current()) return;
      this._note = note;
      this.setData({ pinned: Boolean(note.pinned), favorite: Boolean(note.favorite) });
      wx.showToast({ title: next ? "已置顶" : "已取消置顶", icon: "none" });
    } catch (error) {
      if (current()) this.handleError(error);
    }
  },

  confirmDelete() {
    const current = this.detailAction();
    wx.showModal({
      title: this.data.encrypted ? "删除这条加密笔记？" : "删除这条笔记？",
      content: "删除后将无法在列表中找到它。",
      confirmText: "删除",
      confirmColor: "#c74d38",
      success: async result => {
        if (!result.confirm || !current()) return;
        try {
          await deleteNotebookNote(this.noteId);
          if (!current()) return;
          wx.showToast({ title: "已删除", icon: "success" });
          setTimeout(() => {
            if (current()) wx.navigateBack();
          }, 300);
        } catch (error) {
          if (current()) this.handleError(error);
        }
      },
    });
  },

  editNote() {
    if (!this._note) return;
    if (this.data.locked) {
      this.openUnlockSheet();
      return;
    }
    if (this._checklistQueue) {
      this.showPillToast(this.data.checklistBusy ? "正在同步清单，请稍候" : "请先重试同步清单", "info");
      return;
    }
    navigateTo(wx, { url: `/packages/notebook/editor/index?id=${encodeURIComponent(this.noteId)}` });
  },

  handleError(error) {
    if (isNotebookUnauthorized(error)) {
      clearSession();
      this.resetDetail();
      this._detailToken = "";
      this.setData({ isLoggedIn: false });
      return;
    }
    if (isNotebookLockedError(error)) {
      this._note = null;
      this.setData({
        note: null,
        encrypted: true,
        locked: true,
        title: "",
        body: "",
        checklist: [],
        checklistDone: 0,
        summaryLabel: "",
        tags: [],


        showUnlockSheet: true,
        unlockError: notebookErrorMessage(error),
      });
      return;
    }
    wx.showToast({ title: notebookErrorMessage(error), icon: "none" });
  },

  openUnlockSheet() {
    this.setData({ showUnlockSheet: true, unlockPassword: "", unlockError: "", passwordVisible: false });
  },

  closeUnlockSheet(event) {
    if (this.data.unlockBusy) return;
    dismissSheet(this, this.data.unlockPassword ? null : event, "showUnlockSheet", {
      showUnlockSheet: false, unlockPassword: "", unlockError: "", passwordVisible: false,
    });
  },

  togglePasswordVisible() { this.setData({ passwordVisible: !this.data.passwordVisible }); },

  onUnlockInput(event) {
    this.setData({ unlockPassword: event.detail.value || "", unlockError: "" });
  },

  async submitUnlock() {
    if (this.data.unlockBusy) return;
    const current = this.detailAction();
    const password = String(this.data.unlockPassword || "");
    if (!password) {
      this.setData({ unlockError: "请输入笔记密码" });
      return;
    }
    this.setData({ unlockBusy: true, unlockError: "" });
    try {
      await unlockNotebook(password, current);
      if (!current()) return;
      this.setData({ unlockBusy: false, showUnlockSheet: false, unlockPassword: "" });
      await this.loadNote();
      if (this._active && !this.data.locked && current()) {
        if (haptics && haptics.notifySuccess) haptics.notifySuccess();
        this.showPillToast("已安全解锁私密笔记", "success");
        if (this.data.motionClass) return;
        this.setData({ vaultJustUnlocked: true });
        this._vaultTimer = setTimeout(() => {
          if (this._active) this.setData({ vaultJustUnlocked: false });
        }, 720);
      }
    } catch (error) {
      if (!current()) return;
      if (isNotebookUnauthorized(error)) {
        this.handleError(error);
        return;
      }
      this.setData({ unlockBusy: false, unlockError: notebookErrorMessage(error) });
    }
  },

  forgotPassword() {
    const current = this.detailAction();
    wx.showModal({
      title: "无法找回密码",
      content: "密码不会以明文保存，无法找回。可删除这条笔记；如果还有其它加密笔记，请回首页使用「清空加密笔记」。",
      confirmText: "删除笔记",
      confirmColor: "#c74d38",
      success: result => {
        if (result.confirm && current()) this.confirmDelete();
      },
    });
  },

  openLogin() {
    navigateTo(wx, {
      url: `/pages/auth/index?mode=login&returnTo=${encodeURIComponent(withPlacement(`/packages/notebook/detail/index?id=${encodeURIComponent(this.noteId)}`, this._tplPlacement))}`,
    });
  },

  retry() {
    if (this.data.isLoggedIn) this.loadNote();
  },

  noop() {},

  onShareAppMessage() {
    if (this.data.encrypted) {
      return {
        title: "你的功能盒 · 加密笔记",
        path: withPlacement("/packages/notebook/index/index", this._tplPlacement),
        imageUrl: shareCover("home"),
      };
    }
    return {
      title: this.data.title || "你的功能盒 · 笔记",
      path: withPlacement(`/packages/notebook/detail/index?id=${encodeURIComponent(this.noteId || "")}`, this._tplPlacement),
      imageUrl: shareCover("home"),
    };
  },
}));
