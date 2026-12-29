const { defaultAvatarKey } = require("../../../utils/avatar-presets");
const { adminPage, confirm, toast, formatDate } = require("../utils/admin");
const model = require("./catalog");
const sorting = require("./sorting");
const { getInteractionPreferences } = require("../../../utils/ui-motion");

const closed = { sheet: "", editor: null, warning: "", quickField: "", keyboard: 0, formAnchor: "",
  moving: null, target: "", expanded: [], review: [], chosen: [], history: [], combos: [], comboPreview: null };
const idle = { mode: "browse", sortItems: [], selected: [], drag: null, edit: null, anchor: "" };
const initial = {
  ...closed, ...idle, ...model.filters, items: [], settings: {}, view: "grid", collapsed: [],
  revision: 0, changed: false, stale: false, undoText: "", changeCount: 0, sections: [], rows: [], options: [], groupNames: [],
  tabs: [], feeFilters: model.feeFilters, presets: [0, 1, 2, 5, 10, 20], states: ["不修改", "上架", "下架"],
  priceFields: model.prices,
};
const toggle = (list, value) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];

adminPage({
  templateKey: "admin.props", required: "props.manage", data: initial,
  ...sorting,
  onHide() {
    sorting.onHide.call(this);
    if (this.data.comboPreview) this.setData({ comboPreview: null });
  },
  async load({ api, active }) {
    const cfg = await api("/props");
    if (!active()) return;
    // The admin host refreshes on every show. Never replace an open editor or a local draft.
    if (this.data.ready && (this.data.changed || this.data.sheet || this.data.edit || this.data.mode !== "browse")) {
      this.setData({ stale: cfg.revision !== this.data.revision });
      return;
    }
    this.display(cfg);
  },

  display(cfg) {
    const base = model.prepare(cfg);
    this.base = base;
    this.audit = cfg.changes || [];
    this.undo = null;
    this.paint({ ...closed, ...idle, ...base, stale: false, undoText: "",
      status: this.data.status === 3 ? 0 : this.data.status });
    this.title();
  },

  title() {
    const titles = { batch: "批量编辑", sort: "道具排序" };
    wx.setNavigationBarTitle?.({ title: titles[this.data.mode] || this.data.tpl?.sections.current.pageTitle || "互动道具" });
  },

  paint(patch = {}, top = false) {
    const next = { ...this.data, ...patch };
    if (next.group && !next.items.some(p => p.groupName === next.group)) {
      next.group = patch.group = "";
    }
    const changes = model.diff(this.base, next);
    const rendered = model.catalog(next, changes);
    const renderingReview = next.sheet === "review";
    if (renderingReview) {
      patch.review = model.review(changes, next.expanded);
      if (!changes.length) Object.assign(patch, closed);
    }
    if (rendered.changed !== this.data.changed) {
      if (rendered.changed) wx.enableAlertBeforeUnload?.({ message: "本次修改尚未发布，离开将丢失修改。" });
      else wx.disableAlertBeforeUnload?.();
    }
    this.setData({ ...patch, ...rendered }, () => {
      if (top) this.jumpTo("catalog-top");
    });
  },

  jumpTo(anchor) {
    this.setData({ anchor: "" }, () => this.setData({ anchor }));
  },

  clearUndo() {
    this.undo = null;
    if (this.data.undoText) this.setData({ undoText: "" });
  },

  commit(patch, message) {
    const { items, settings } = this.data;
    this.clearUndo();
    if (message) this.undo = { items, settings };
    this.paint({ ...patch, undoText: message || "" });
  },

  editSearch({ detail }) {
    if (!this.canAct() || !this.finishPrice()) return;
    this.paint({ search: detail.value, collapsed: [] }, true);
  },

  canAct() {
    return this.data.ready && !this.data.busy;
  },

  hold() {},

  // Keep selection by immutable prop ids. A group button is scoped to the visible subset.
  selectRows(rows) {
    const ids = new Set(this.data.selected);
    const remove = rows.every(p => ids.has(p.id));
    for (const p of rows) {
      if (remove) ids.delete(p.id);
      else ids.add(p.id);
    }
    this.paint({ selected: Array.from(ids) });
  },

  tap({ currentTarget }) {
    if (!this.canAct()) return;
    const { action, id, key, name, value } = currentTarget.dataset;
    if (action === "quick") return this.quickPrice(Number(value));
    if (action === "step") return this.stepPrice(Number(value));
    const keyboard = this.data.keyboard;
    if (!this.finishPrice()) return;
    const { mode, sections, selected, items, collapsed, groupNames, view } = this.data;
    switch (action) {
      case "status": return this.paint({ status: Number(value), collapsed: [] }, true);
      case "fee": return this.paint({ fee: Number(value), ...closed, collapsed: [] }, true);
      case "group": return this.paint({ group: name || "", ...closed, collapsed: [] }, true);
      case "clear": return this.paint({ search: "", collapsed: [] }, true);
      case "reset": return this.paint({ ...model.filters, collapsed: [] }, true);
      case "collapse": return this.paint({ ...closed, group: "", collapsed: value ? groupNames : [] }, true);
      case "fold": return this.paint({ collapsed: toggle(collapsed, name) });
      case "view": return this.paint({ view: view === "grid" ? "list" : "grid", collapsed: [] }, true);
      case "batch":
        this.clearUndo();
        this.paint({ mode: "batch", selected: [] });
        return this.title();
      case "cancel":
        if (mode === "sort") return this.finishSort(false);
        this.paint({ ...idle });
        return this.title();
      case "all": return this.selectRows(this.data.grid ? sections.flatMap(s => s.rows) : this.data.rows);
      case "whole": {
        const section = sections.find(s => s.name === name);
        if (!section) return;
        if (mode === "batch") return this.selectRows(section.rows);
        return this.openEditor("batch", section.rows.map(p => p.id));
      }
      case "prop":
        if (mode === "batch") return this.paint({ selected: toggle(selected, id) });
        return this.openEditor("single", [id]);
      case "selected":
        if (selected.length) this.setData({ sheet: "selected", chosen: items.filter(p => selected.includes(p.id)) });
        return;
      case "remove": {
        const next = id ? selected.filter(v => v !== id) : [];
        return this.paint({ selected: next, sheet: next.length ? "selected" : "", chosen: items.filter(p => next.includes(p.id)) });
      }
      case "batchSet": return this.openEditor("batch", selected);
      case "frequency": return this.openEditor("frequency");
      case "header":
        this.clearUndo();
        return this.setData({ sheet: action, combos: model.combos(items) });
      case "combos": case "groups": case "filter":
        this.clearUndo();
        return this.setData({ sheet: action });
      case "previewCombo": {
        const pair = this.data.combos.find(r => r.id === Number(id));
        if (!pair) return;
        return this.setData({ comboPreview: {
          p: pair.first, pair: pair.id, title: pair.name, line: pair.line,
          started: Date.now(), trial: true, full: getInteractionPreferences().motion === "full",
          people: [{ name: "发起", presetKey: defaultAvatarKey(0) }, { name: "回敬", presetKey: defaultAvatarKey(1) }],
        } });
      }
      case "stopCombo": return this.setData({ comboPreview: null });
      case "history":
        return this.setData({ sheet: "history", history: this.audit.map(c => ({
          operator: c.operatorId, at: formatDate(c.at), revision: c.after.revision,
          lines: model.diff(model.prepare(c.before), model.prepare(c.after)),
        })) });
      case "close": return this.setData(closed);
      case "editorState": return this.updateEditor({ state: Number(value) });
      case "apply": return this.applyEditor();
      case "price": return this.startPrice(id, key, keyboard);
      case "done": return;
      case "sort": return this.startSort();
      case "shift": return this.shift(id, Number(value));
      case "move": return this.openMove(id);
      case "target": return this.setData({ target: value, warning: "" });
      case "place": return this.place();
      case "finishSort": return this.finishSort();
      case "undo": {
        if (!this.undo) return;
        const before = this.undo;
        this.clearUndo();
        return this.paint(before);
      }
      case "review":
        if (!this.data.changed) return;
        this.clearUndo();
        return this.paint({ sheet: "review", expanded: [] });
      case "expand": return this.paint({ expanded: toggle(this.data.expanded, key) });
      case "revert": return this.revert(id, key);
      case "discard": return this.discard();
      case "reload": return this.reloadDraft();
      case "publish": return this.save();
    }
  },

  openEditor(type, ids = []) {
    if (type !== "frequency" && !ids.length) return;
    this.clearUndo();
    const { items, settings, groupNames } = this.data;
    const rows = items.filter(p => ids.includes(p.id));
    const single = type === "single" ? rows[0] : null;
    const bulk = type === "batch";
    const fields = model.dialogFields[type];
    const values = {};
    for (const f of fields) values[f.key] = bulk ? "" : (single || settings)[f.key];
    const groups = [...(bulk ? ["不修改"] : []), ...groupNames, "新建分组…"];
    const groupChoice = single ? single.groupName : groups[0];
    const summary = groupNames.map(name => ({ name, count: rows.filter(p => p.groupName === name).length })).filter(s => s.count);
    this.setData({ ...closed, sheet: "edit", combos: single ? model.combos(items, single.id, single.enabled) : [], editor: {
      type, ids, single, fields, values, summary, groups, groupChoice, groupIndex: groups.indexOf(groupChoice),
      state: single ? (single.enabled ? 1 : 2) : 0, newName: "", pending: !bulk,
    } });
  },

  updateEditor(patch) {
    const editor = { ...this.data.editor, ...patch };
    editor.pending = editor.type !== "batch" || editor.state !== 0 || editor.groupIndex > 0 ||
      editor.fields.some(f => editor.values[f.key] !== "");
    const update = { editor, warning: "" };
    if (editor.single && patch.state !== undefined) {
      update.combos = model.combos(this.data.items, editor.single.id, editor.state === 1);
    }
    this.setData(update);
  },

  chooseGroup({ detail }) {
    const groupIndex = Number(detail.value);
    this.updateEditor({ groupIndex, groupChoice: this.data.editor.groups[groupIndex], newName: "" });
  },

  editorInput({ currentTarget, detail }) {
    const { key } = currentTarget.dataset;
    const { editor } = this.data;
    if (!editor || !this.canAct()) return;
    if (key === "newName") return this.updateEditor({ newName: detail.value });
    this.updateEditor({ values: { ...editor.values, [key]: detail.value } });
  },

  editorFocus({ currentTarget }) {
    const { key } = currentTarget.dataset;
    this.focusedField = "field-" + key;
    this.setData({ quickField: model.prices.some(f => f.key === key) ? key : "",
      formAnchor: this.data.keyboard ? this.focusedField : "" });
  },

  switchState({ currentTarget, detail }) {
    if (!this.canAct() || !this.finishPrice()) return;
    const { id } = currentTarget.dataset;
    if (!id) return this.updateEditor({ state: detail.value ? 1 : 2 });
    this.commit({ items: this.data.items.map(p => p.id === id ? { ...p, enabled: detail.value } : p) });
  },

  applyEditor() {
    const { editor, items, groupNames } = this.data;
    if (!editor) return;
    const { patch, error } = model.editPatch(editor, groupNames);
    if (error) return this.setData({ warning: error });
    if (editor.type === "frequency") return this.commit({ ...closed, settings: patch });
    if (!editor.pending) return;
    const ids = new Set(editor.ids);
    let count = 0;
    const updated = items.map(p => {
      if (!ids.has(p.id) || !Object.keys(patch).some(k => patch[k] !== p[k])) return p;
      count++;
      return { ...p, ...patch };
    });
    updated.sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
    const bulk = editor.type === "batch";
    this.commit({ ...closed, ...idle, items: updated }, bulk && count ? `已修改 ${count} 个道具` : "");
    this.title();
    if (bulk && !count) toast("所选道具的配置未变化");
  },

  startPrice(id, key, keyboard) {
    const { rows } = this.data;
    const index = rows.findIndex(p => p.id === id);
    const field = model.prices.find(f => f.key === key);
    if (!field || index < 0) return;
    const row = rows[index];
    this.clearUndo();
    this.setData({ keyboard, edit: { id, key, row, label: field.label, index, max: field.max, value: row[key] } });
  },

  typePrice({ detail }) {
    const { edit } = this.data;
    if (edit) this.setData({ "edit.value": detail.value,
      "edit.invalid": model.numberValue({ min: 0, max: edit.max }, detail.value) === null });
  },

  cancelPrice() {
    this.setData({ edit: null, keyboard: 0 });
  },

  finishPrice() {
    const { edit, items } = this.data;
    if (!edit) return true;
    const value = model.numberValue({ min: 0, max: edit.max }, edit.value);
    if (value === null) {
      toast(`${edit.label}须为 0 至 ${edit.max} 的整数`);
      return false;
    }
    this.commit({ edit: null, keyboard: 0, items: items.map(p => p.id === edit.id ? { ...p, [edit.key]: value } : p) });
    return true;
  },

  quickPrice(value) {
    const { edit, editor, quickField } = this.data;
    if (edit) {
      this.setData({ "edit.value": value });
      this.finishPrice();
    } else if (editor && quickField) {
      this.updateEditor({ values: { ...editor.values, [quickField]: value } });
    }
  },

  stepPrice(step) {
    const { edit, rows, keyboard } = this.data;
    const target = edit && rows[edit.index + step];
    if (target && this.finishPrice()) {
      this.startPrice(target.id, edit.key, keyboard);
      this.jumpTo("price-" + target.number);
    }
  },

  keyboardChange({ detail }) {
    if (!this.data.edit && !this.data.sheet) return;
    const keyboard = Math.max(0, detail.height || 0);
    this.setData({ keyboard, formAnchor: keyboard && this.data.editor ? this.focusedField || "" : "" }, () => {
      if (keyboard && this.data.edit) this.jumpTo("price-" + this.data.edit.row.number);
    });
  },

  revert(id, key) {
    if (!id && model.limits.some(f => f.key === key)) {
      return this.paint({ settings: { ...this.data.settings, [key]: this.base.settings[key] } });
    }
    const originals = new Map(this.base.items.map(p => [p.id, p]));
    const updated = this.data.items.map(p =>
      !id || id === p.id ? { ...p, [key]: originals.get(p.id)[key] } : p);
    if (key === "sortOrder") updated.sort((a, b) => a.sortOrder - b.sortOrder || a.number - b.number);
    this.paint({ items: updated });
  },

  async discard() {
    const base = this.base;
    if (await confirm("放弃修改？", "恢复到版本 #" + base.revision + " 的配置。", "放弃修改", "#c74d38") &&
        this.canAct() && this.base === base) {
      this.clearUndo();
      this.paint({ ...closed, ...idle, ...base, status: 0 });
    }
  },

  reloadDraft() {
    return this.action(context => this.confirmReload(context));
  },

  async confirmReload({ api, active }) {
    if (!await confirm("配置已被更新", "刷新后将放弃本次未保存的修改，请核对新配置后重试。", "刷新") || !active()) return;
    const cfg = await api("/props");
    if (active()) this.display(cfg);
  },

  save() {
    if (!this.canAct() || !this.data.changed || this.data.sheet !== "review") return;
    const data = model.payload(this.base, this.data);
    return this.action(async ({ api, active }) => {
      try {
        const cfg = await api("/props", { method: "PUT", data });
        if (active()) { this.display(cfg); toast("互动道具已更新"); }
      } catch (error) {
        if (!active()) return;
        this.setData(closed);
        if (error.code === "prop_config_changed") {
          this.setData({ stale: true });
          return this.confirmReload({ api, active });
        } else throw error;
      }
    });
  },
});
