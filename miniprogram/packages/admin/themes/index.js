const { adminPage, confirm, toast, formatDate } = require("../utils/admin");
const themeCatalog = require("../../../utils/theme-catalog");
const { syncThemeCatalog } = require("../../../utils/theme");
const model = require("./catalog");

const closed = {
  sheet: "", editor: null, keyboard: 0, formAnchor: "", review: [], chosen: [],
  sortRows: [], sortGroup: "", sortChanged: false, versions: [], restoreRevision: 0,
};
const browse = { batch: false, selected: [] };

adminPage({
  templateKey: "admin.themes", required: "themes.manage",
  data: {
    ...closed, ...browse, ...model.filters, revision: 0, stale: false,
    rows: [], grid: false, tabs: [], anchor: "", allSelected: false, undoText: "",
    beforeCount: 0, afterCount: 0, changeCount: 0,
    groups: model.groups, fees: model.fees, states: ["不修改", "上架", "下架"],
    presets: [0, 10, 20, 30, 50, 100],
  },

  beforeAccessReset(status, token) {
    // A network failure also closes the template gate. Keep edits off the
    // view bridge and out of storage while the admin is being reauthorized.
    if (token && (status === "failed" || status === "rechecking")) {
      if (this.pendingDraft?.token === token) return;
      const { changeCount, editor, batch, selected } = this.data;
      if (this.token === token && this.base?.userId && (changeCount || editor)) {
        const { items, focusId } = this.draft;
        // An open price editor is separate from the changes ready for review.
        const form = editor ? { sheet: "edit", editor: { ...editor, focus: false }, batch, selected } : null;
        this.pendingDraft = { token, base: this.base, draft: { items, focusId }, form };
        return;
      }
    }
    if (this.pendingDraft || this.data.changeCount) wx.disableAlertBeforeUnload?.();
    this.pendingDraft = null;
  },

  async load({ api, active, session, token }) {
    const pending = this.pendingDraft;
    if (pending && (pending.token !== token || pending.base.userId !== session.userId)) {
      this.beforeAccessReset();
    }
    const cfg = await api("/themes");
    if (!active()) return;
    // Returning from the shop or pulling down to refresh must never silently
    // replace an open form, selection, or unsaved configuration.
    if (this.data.ready && this.base?.userId === session.userId &&
        (this.data.changeCount || this.data.batch || this.data.sheet)) {
      this.setData({ stale: cfg.revision !== this.base.revision });
      this.title();
      return;
    }
    this.display(cfg);
  },

  display(cfg, focusId = "") {
    const snapshot = model.snapshot(cfg);
    if (!snapshot) {
      throw { displayMessage: "主题目录与当前版本不一致，请更新小程序后重试。" };
    }
    syncThemeCatalog(cfg);
    this.clearUndo();
    const pending = this.pendingDraft;
    this.pendingDraft = null;
    this.base = pending?.base || { ...snapshot, userId: this.session.userId, focusId };
    this.audit = cfg.changes || [];
    this.draft = pending?.draft || { items: this.base.items, focusId: "" };
    this.draw({ ...closed, ...browse, ...pending?.form, revision: this.base.revision, stale: this.base.revision !== snapshot.revision,
      status: this.data.status === 3 ? 0 : this.data.status });
  },

  onHide() {
    this.clearUndo();
  },

  title() {
    const title = this.data.batch ? "批量编辑" : this.data.tpl?.sections.current.pageTitle || "主题管理";
    wx.setNavigationBarTitle?.({ title });
  },

  draw(patch = {}, top = false) {
    const view = { ...this.data, ...patch };
    const entries = model.differences(this.base.items, this.draft.items);
    const list = model.list(this.base.items, this.draft.items, view, entries);
    if (view.sheet === "review") Object.assign(patch, entries.length ? { review: entries } : closed);
    if (Boolean(this.data.changeCount) !== Boolean(entries.length)) {
      if (entries.length) wx.enableAlertBeforeUnload?.({ message: "本次修改尚未发布，离开将丢失修改。" });
      else wx.disableAlertBeforeUnload?.();
    }
    const changeTitle = "revision" in patch || view.batch !== this.data.batch;
    this.setData({ ...patch, ...list }, () => {
      if (top) this.setData({ anchor: "" }, () => this.setData({ anchor: "catalog-top" }));
    });
    if (changeTitle) this.title();
  },

  clearUndo() {
    clearTimeout(this.undoTimer);
    this.undo = null;
    if (this.data.undoText) this.setData({ undoText: "" });
  },

  apply(items, message = "", focusId = "", patch = {}, top = false) {
    this.clearUndo();
    if (message) {
      this.undo = this.draft;
      this.undoTimer = setTimeout(() => this.clearUndo(), 4500);
    }
    const changed = new Set(model.differences(this.base.items, items).flatMap(entry => entry.ids));
    const affected = items.filter(row => changed.has(row.id));
    const target = affected.find(row => row.id === focusId) || affected.find(row => row.enabled) || affected[0];
    this.draft = { items, focusId: target?.id || "" };
    this.draw({ ...closed, ...patch, undoText: message && !changed.size ? "已还原全部修改" : message }, top);
  },

  hold() {},

  editSearch({ detail }) {
    if (this.data.ready && !this.data.busy) this.draw({ search: detail.value }, true);
  },

  select(rows) {
    const ids = new Set(this.data.selected);
    const remove = rows.every(row => ids.has(row.id));
    for (const row of rows) remove ? ids.delete(row.id) : ids.add(row.id);
    const selected = Array.from(ids);
    if (this.data.sheet !== "selected") return this.draw({ selected });
    const chosen = this.draft.items.filter(row => ids.has(row.id));
    this.draw({ selected, chosen, sheet: selected.length ? "selected" : "" });
  },

  tap({ currentTarget }) {
    if (!this.data.ready || this.data.busy) return;
    const { action, value } = currentTarget.dataset;
    const { group, grid, rows, batch, selected, editor, review, changeCount, status } = this.data;
    const { items } = this.draft;
    const row = items.find(item => item.id === value);
    switch (action) {
      case "close": return this.setData(closed);
      case "clear": return this.draw({ search: "" }, true);
      case "clear-all": return this.draw(model.filters, true);
      case "status": return this.draw({ status: Number(value) }, true);
      case "grid": return this.draw({ grid: !grid }, true);
      case "fee": case "group": return this.setData({ sheet: action });
      case "set-fee": return this.draw({ ...closed, fee: Number(value) }, true);
      case "set-group": return this.draw({ ...closed, group: value }, true);
      case "item": case "price":
        if (row) return batch ? this.select([row]) : this.openEditor(row, action === "price");
        break;
      case "toggle": {
        if (!row || batch) break;
        const enabled = !row.enabled;
        const restored = this.base.items.find(item => item.id === row.id).enabled === enabled;
        const label = restored ? "已还原上架状态" : enabled ? "待上架" : "待下架";
        return this.apply(items.map(item => item === row ? { ...row, enabled } : item), row.title + " · " + label, row.id);
      }
      case "undo":
        if (this.undo) this.apply(this.undo.items, "", this.undo.focusId);
        break;
      case "batch": case "cancel-batch":
        this.clearUndo();
        return this.draw({ batch: action === "batch", selected: [] });
      case "all": return this.select(rows);
      case "selected":
        if (selected.length) this.setData({ sheet: "selected", chosen: items.filter(item => selected.includes(item.id)) });
        break;
      case "remove":
        if (row && selected.includes(row.id)) this.select([row]);
        break;
      case "clear-selected": return this.draw({ ...closed, selected: [] });
      case "batch-set":
        if (selected.length) return this.openEditor();
        break;
      case "preset": return this.edit({ value: String(value) });
      case "editor-state": return this.edit({ state: Number(value) });
      case "editor-switch":
        if (editor) this.edit({ state: editor.state === 1 ? 2 : 1 });
        break;
      case "apply": return this.applyEditor();
      case "sort":
        this.draft.sorting = items.slice();
        return this.sortRows(group || rows[0]?.group || model.groups[0]);
      case "sort-group": return this.sortRows(value);
      case "move-top": case "move-up": case "move-down": return this.move(action, value);
      case "finish-sort": {
        const next = this.draft.sorting;
        const target = next?.find((item, i) => item.id !== items[i].id);
        if (target) this.apply(next, "已调整商城排序", target.id);
        break;
      }
      case "preview": return this.preview();
      case "review":
        this.clearUndo();
        if (changeCount) return this.draw({ sheet: "review" });
        break;
      case "revert": {
        const entry = review.find(item => item.key === value);
        if (entry) this.apply(model.revert(this.base.items, items, entry), "", "", { sheet: "review" });
        break;
      }
      case "discard": return this.setData({ sheet: "discard" });
      case "discard-now":
        this.apply(this.base.items, "", "", { status: status === 3 ? 0 : status });
        return toast("已放弃修改");
      case "publish": return this.publish();
      case "reload": return this.action(context => this.confirmReload(context));
      case "history": return this.showHistory();
      case "restore":
        if (changeCount) return this.setData({ sheet: "restore", restoreRevision: Number(value) });
        return this.restore(Number(value));
      case "restore-now": return this.restore(this.data.restoreRevision);
    }
  },

  openEditor(single = null, focus = false) {
    const ids = single ? [single.id] : this.data.selected;
    const summary = model.groups.map(group => {
      const count = this.draft.items.filter(item => item.group === group && ids.includes(item.id)).length;
      return count ? group + " " + count + " 款" : "";
    }).filter(Boolean).join("　");
    this.edit({ single, ids, summary, focus, value: single ? String(single.price) : "",
      state: !single ? 0 : single.enabled ? 1 : 2 });
  },

  edit(patch) {
    const editor = { ...this.data.editor, ...patch };
    if (!editor.ids) return;
    const { invalid, advice, changed } = model.editRows(this.draft.items, editor);
    this.setData({ sheet: "edit", editor: { ...editor, invalid, advice, canApply: changed.length > 0 } });
  },

  inputPrice({ detail }) {
    if (this.data.editor) this.edit({ value: detail.value.trim() });
  },

  keyboardChange({ detail }) {
    if (!this.data.editor) return;
    const keyboard = Math.max(0, detail.height || 0);
    this.setData({ keyboard, formAnchor: keyboard ? "price-field" : "" });
  },

  applyEditor() {
    const { editor } = this.data;
    if (!editor || !this.data.ready || this.data.busy) return;
    const { next, changed } = model.editRows(this.draft.items, editor);
    if (!changed.length) return;
    const message = editor.single ? "已修改「" + editor.single.title + "」" : "已修改 " + changed.length + " 款主题";
    this.apply(next, message, (changed.find(row => row.enabled) || changed[0]).id, browse);
  },

  sortRows(group, anchor = "") {
    const { sorting, items } = this.draft;
    const sortRows = sorting.filter(item => item.group === group);
    this.setData({ sheet: "sort", sortGroup: group, sortRows, formAnchor: "",
      sortChanged: sorting.some((item, i) => item.id !== items[i].id) }, () => {
      if (anchor) this.setData({ formAnchor: "sort-" + anchor });
    });
  },

  move(action, id) {
    const { sorting } = this.draft;
    const group = this.data.sortGroup;
    const from = sorting.findIndex(row => row.id === id && row.group === group);
    const to = action === "move-top" ? sorting.findIndex(row => row.group === group) : from + (action === "move-up" ? -1 : 1);
    if (from < 0 || sorting[to]?.group !== group || from === to) return;
    sorting.splice(to, 0, sorting.splice(from, 1)[0]);
    this.sortRows(group, action === "move-top" ? id : "");
  },

  preview() {
    const { rows, changeCount } = this.data;
    const focus = this.draft.focusId || rows.find(row => row.id === this.base.focusId)?.id || rows[0]?.id;
    return this.action(() => themeCatalog.previewThemeStore(changeCount ? model.payload(this.draft.items) : null, focus));
  },

  showHistory() {
    // Keep full snapshots in the controller and send only the visible diff to WXML.
    const saved = new Map([[this.base.revision, this.base]]);
    const changes = new Map();
    for (const record of this.audit) {
      const before = model.snapshot(record.before);
      const after = model.snapshot(record.after);
      if (!after || !before) continue;
      saved.set(after.revision, after);
      saved.set(before.revision, before);
      changes.set(after.revision, { date: formatDate(record.at), entries: model.differences(before.items, after.items) });
    }
    this.history = saved;
    const versions = Array.from(saved.values()).sort((a, b) => b.revision - a.revision).map(({ revision, items }) => ({
      revision, count: model.onSale(items), total: items.length, entries: [],
      date: revision === 1 ? "初始配置" : "历史配置", ...changes.get(revision),
    }));
    this.setData({ sheet: "history", versions });
  },

  restore(revision) {
    const saved = this.history?.get(revision);
    if (!saved || revision === this.base.revision) return;
    this.apply(saved.items, "已恢复版本 #" + revision + " 为草稿", "", { ...browse, ...model.filters }, true);
  },

  async confirmReload({ api, active }) {
    if (!await confirm("主题配置已更新", "重新加载将放弃本次未发布的修改，请核对新版本后重新编辑。", "重新加载") || !active()) return;
    const cfg = await api("/themes");
    if (active()) this.display(cfg);
  },

  publish() {
    const { changeCount, sheet, refreshing, stale } = this.data;
    if (!changeCount || sheet !== "review" || refreshing) return;
    if (stale) return this.action(context => this.confirmReload(context));
    const data = { revision: this.base.revision, items: model.payload(this.draft.items) };
    return this.action(async ({ api, active }) => {
      try {
        const cfg = await api("/themes", { method: "PUT", data });
        if (!active()) return;
        this.display(cfg, this.draft.focusId);
        toast("发布成功 · 商城已更新");
      } catch (error) {
        if (!active()) return;
        this.setData(closed);
        if (error.code !== "theme_config_changed") throw error;
        this.setData({ stale: true });
        return this.confirmReload({ api, active });
      }
    });
  },
});
