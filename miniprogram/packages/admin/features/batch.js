const { getAccessToken } = require("../../../utils/auth");
const { readPreference, configRequest } = require("../utils/feature-version");
const { confirm, toast } = require("../utils/admin");
const { entryView, emptyFilter, pinGroups } = require("./catalog");

const storageKey = userId => "funbox.admin.entry-batches.v1." + userId;
const undoDuration = 6500;
const defaults = [
  { name: "对战与记分", ids: ["zombie", "gomoku", "xiangqi", "junqi", "three-card", "holdem", "sichuan", "sangong", "joker", "mahjong", "poker", "general", "room-join", "room-resume", "game-history"] },
  { name: "积分活动", ids: ["add-guide", "share-rewards", "rewarded-ad"] },
];
const allEntries = { group: "", search: "", filter: emptyFilter };
const endBatch = { batchMode: false, selectedIds: [], batch: null, batchOrigin: null };
const closeBatchSheet = { sheet: "", batchPlan: null, groupDraft: null, picker: [] };
const batchData = { ...endBatch, ...closeBatchSheet, savedGroups: [], lastBatch: null, batchUndo: null };
const verb = enabled => enabled ? "开启" : "关闭";
const target = ({ id, revision }) => ({ id, revision });
const toggle = (ids, id) => ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id];

function validIds(ids, features) {
  const available = new Set(features.map(item => item.id));
  return [...new Set(Array.isArray(ids) ? ids : [])].filter(id => available.has(id));
}

function readBatches(userId, features, version = "release") {
  const saved = userId && readPreference(storageKey(userId), version);
  const groups = Array.isArray(saved?.groups) ? saved.groups : defaults;
  const savedGroups = groups.filter(g => typeof g?.name === "string" && g.name.trim())
    .map(g => ({ name: g.name, ids: validIds(g.ids, features) })).filter(g => g.ids.length);
  const ids = validIds(saved?.last?.ids, features);
  const lastBatch = ids.length && typeof saved.last.enabled === "boolean" ? { ids, enabled: saved.last.enabled } : null;
  return { savedGroups, lastBatch };
}

function persist(page, groups, last) {
  if (!page.session?.userId || page.token !== getAccessToken()) return false;
  try {
    wx.setStorageSync(storageKey(page.session.userId) + "." + page.data.configVersion, { groups, last });
    return true;
  } catch { return false; }
}

function batchView({ features, savedGroups, lastBatch, selectedIds }, items) {
  const byId = new Map(features.map(item => [item.id, item]));
  const selected = selectedIds.map(id => byId.get(id)).filter(Boolean);
  const checked = new Set(selected.map(item => item.id));
  const count = items.filter(item => checked.has(item.id)).length;
  const groups = savedGroups.map((g, index) => ({ ...g, index }));
  if (lastBatch) groups.unshift({ name: "上次" + verb(lastBatch.enabled), ids: lastBatch.ids, index: -1 });
  const presets = groups.map(g => ({
    ...g, active: g.ids.length === checked.size && g.ids.every(id => checked.has(id)),
    enabledCount: g.ids.filter(id => byId.get(id)?.enabled).length,
  }));
  const closeCount = selected.filter(item => item.enabled).length;
  const skipAd = selected.some(item => item.id === "rewarded-ad" && !item.enabled);
  return {
    items: items.map(item => ({ ...item, checked: checked.has(item.id) })),
    selectedIds: [...checked],
    batch: {
      selected, presets, quick: presets.filter(g => g.index < 2),
      all: !!items.length && count === items.length, partial: count > 0 && count < items.length,
      enabledCount: items.filter(item => item.enabled).length,
      closeCount, openCount: selected.length - closeCount - Number(skipAd), skipAd,
    },
  };
}

function planChange(selected, enabled) {
  const changes = [], unchanged = [], warnings = [];
  let skipAd = false;
  for (const item of selected) {
    if (item.enabled === enabled) { unchanged.push(item.label); continue; }
    if (enabled && item.id === "rewarded-ad") { skipAd = true; continue; }
    const next = entryView({ ...item, enabled });
    changes.push({
      ...item, nextState: next.state, nextLabel: next.statusLabel,
      note: !enabled ? "" : next.maintenance ? "仍处于维护状态" : !next.visibleCount ? "未勾选位置，开启后仍不展示"
        : next.audienceRestricted ? next.audienceLabel : "",
    });
    if (item.id === "share-rewards") warnings.push(enabled ? "分享领积分将沿用原规则。" : "旧分享链接也会暂停发分，已得积分保留。");
    if (item.id === "add-guide") warnings.push(enabled ? "添加引导将沿用原奖励规则。" : "添加引导将暂停发放奖励，已领记录保留。");
    if (item.id === "rewarded-ad") warnings.push("正在观看或待领取的广告将无法结算，已到账积分保留。");
  }
  return {
    enabled, changes, verb: verb(enabled), skipped: selected.length - changes.length,
    reason: (unchanged.length ? unchanged.join("、") + "已" + verb(enabled) + "。" : "") +
      (skipAd ? "看广告领积分需在单项设置中开启。" : ""),
    warning: warnings.join(""),
  };
}

function canEdit(page) {
  return page.data.ready && page.data.batchMode && !page.data.busy && page.token === getAccessToken();
}

function setEntryTitle(page) {
  wx.setNavigationBarTitle?.({ title: page.data.batchMode ? "批量开关" : page.data.tpl?.sections?.search?.pageTitle || "入口管理" });
}

function updateGroupDraft(page, index, name, ids) {
  const trimmed = name.trim();
  const duplicate = page.data.savedGroups.some((g, i) => i !== index && g.name === trimmed);
  const error = !ids.length ? "至少保留一个入口" : duplicate ? "已有同名分组，请换个名称" : "";
  const labels = page.data.features.filter(f => ids.includes(f.id)).map(f => f.label).join("、");
  page.setData({
    sheet: "batchEdit", groupDraft: { index, name, ids, labels, error, valid: !!trimmed && !error },
    ...(page.data.groupDraft?.ids === ids ? {} : { picker: index < 0 ? [] : pinGroups(page.data.features, ids) }),
  });
}

const batchMethods = {
  toggleBatch() {
    if (!this.data.ready || this.data.busy || this.data.sheet || this.data.refreshing) return;
    this.dismissBatchUndo();
    const { batchMode, group, search, filter, batchOrigin } = this.data;
    this.updateItems(batchMode ? { ...batchOrigin, ...endBatch }
      : { batchOrigin: { group, search, filter }, batchMode: true, selectedIds: [] }, true);
    setEntryTitle(this);
  },
  pickBatchItem({ currentTarget }) {
    if (!canEdit(this)) return;
    const { id } = currentTarget.dataset;
    const { selectedIds, items, sheet } = this.data;
    if (sheet && sheet !== "batchReview") return;
    if (sheet ? !selectedIds.includes(id) : !items.some(item => item.id === id)) return;
    const next = toggle(selectedIds, id);
    this.updateItems({ selectedIds: next, sheet: next.length ? sheet : "" });
  },
  selectBatchScope() {
    if (!canEdit(this) || this.data.sheet) return;
    const { batch, items, selectedIds } = this.data;
    const scope = new Set(items.map(item => item.id));
    this.updateItems({ selectedIds: batch.all ? selectedIds.filter(id => !scope.has(id)) : [...new Set([...selectedIds, ...scope])] });
  },
  clearBatch() {
    if (canEdit(this)) this.updateItems({ ...closeBatchSheet, selectedIds: [] });
  },
  reviewBatch() {
    if (canEdit(this) && this.data.selectedIds.length) this.setData({ sheet: "batchReview" });
  },
  manageBatches() {
    if (canEdit(this)) this.setData({ ...closeBatchSheet, sheet: "batchGroups" });
  },
  useBatchGroup({ currentTarget }) {
    if (!canEdit(this)) return;
    const group = this.data.batch.presets.find(g => g.index === Number(currentTarget.dataset.index));
    if (!group) return;
    const selectedIds = group.active && !this.data.sheet ? [] : group.ids;
    this.updateItems({ ...allEntries, ...closeBatchSheet, selectedIds }, true);
  },
  editBatchGroup({ currentTarget }) {
    if (!canEdit(this)) return;
    const index = Number(currentTarget.dataset.index);
    const group = index < 0 ? { name: "", ids: this.data.selectedIds } : this.data.savedGroups[index];
    if (group?.ids.length) updateGroupDraft(this, index, group.name, group.ids);
  },
  nameBatchGroup({ detail }) {
    const draft = this.data.groupDraft;
    if (draft) updateGroupDraft(this, draft.index, detail.value, draft.ids);
  },
  pickBatchMember({ currentTarget }) {
    const draft = this.data.groupDraft;
    if (!draft || draft.index < 0) return;
    updateGroupDraft(this, draft.index, draft.name, toggle(draft.ids, currentTarget.dataset.id));
  },
  saveBatchGroup() {
    const { groupDraft: draft, savedGroups, lastBatch } = this.data;
    if (!canEdit(this) || !draft?.valid) return;
    const groups = savedGroups.slice();
    const group = { name: draft.name.trim(), ids: draft.ids };
    const editing = draft.index >= 0;
    if (editing) groups[draft.index] = group;
    else groups.unshift(group);
    if (!persist(this, groups, lastBatch)) return toast("分组保存失败，请重试");
    this.updateItems({ ...closeBatchSheet, ...(editing ? { sheet: "batchGroups" } : allEntries), savedGroups: groups }, true);
    toast(editing ? "分组已更新" : "已保存「" + group.name + "」");
  },
  async deleteBatchGroup({ currentTarget }) {
    const index = Number(currentTarget.dataset.index);
    const { savedGroups, lastBatch } = this.data;
    const group = savedGroups[index];
    if (!canEdit(this) || !group || this.data.sheet !== "batchGroups") return;
    if (!await confirm("删除「" + group.name + "」？", "只删除分组，入口的开关和配置不受影响。", "删除", "#c74d38")) return;
    if (!canEdit(this) || savedGroups !== this.data.savedGroups || this.data.sheet !== "batchGroups") return;
    const groups = savedGroups.filter((_, i) => i !== index);
    if (!persist(this, groups, lastBatch)) return toast("分组删除失败，请重试");
    this.updateItems({ savedGroups: groups });
  },
  previewBatch({ currentTarget }) {
    if (!canEdit(this) || this.data.sheet || this.data.refreshing) return;
    const { action } = currentTarget.dataset;
    if (action !== "open" && action !== "close") return;
    const batchPlan = planChange(this.data.batch.selected, action === "open");
    if (batchPlan.changes.length) this.setData({ sheet: "batchConfirm", batchPlan, error: "" });
  },
  dismissBatchUndo() {
    clearTimeout(this.batchUndoTimer);
    if (this.data.batchUndo) this.setData({ batchUndo: null });
  },
  publishBatch() {
    const { batchPlan, sheet } = this.data;
    if (!canEdit(this) || sheet !== "batchConfirm" || !batchPlan?.changes.length) return;
    return this.submitSwitches(batchPlan, false);
  },
  undoBatch() {
    const { batchUndo, sheet, batchMode } = this.data;
    if (!batchUndo || sheet || batchMode || this.data.busy || this.data.refreshing) return;
    if (Date.now() > batchUndo.until) return this.dismissBatchUndo();
    return this.submitSwitches(batchUndo, true);
  },
  async submitSwitches(plan, undo) {
    if (this.data.refreshing || this.data.busy) return;
    let reconcile = false;
    await this.action(async ({ api, active }) => {
      const items = plan.changes.map(target);
      const enabled = plan.enabled;
      let response;
      try {
        response = await configRequest(api, this.data.configVersion, "/features/batch", { enabled, items, undo });
      } catch (error) {
        if (!active()) return;
        if (error.statusCode === 409 || error.isNetworkError) {
          this.dismissBatchUndo();
          this.setData(closeBatchSheet);
          reconcile = true;
          toast(error.isNetworkError ? "结果未确认，正在刷新入口" : "入口已变更，本次未生效，请重新核对");
          return;
        }
        if ([400, 404, 405].includes(error.statusCode)) error.displayMessage = "批量开关不可用，请刷新或检查后端版本";
        throw error;
      }
      if (!active()) return;
      const updated = new Map(response.features.map(item => [item.id, entryView(item)]));
      const features = this.data.features.map(item => updated.get(item.id) || item);
      const ids = [...updated.keys()];
      const lastBatch = undo ? plan.previous : ids.length ? { enabled, ids } : this.data.lastBatch;
      const skipped = plan.skipped + items.length - ids.length;
      const message = "已" + verb(enabled) + " " + ids.length + " 个入口" + (skipped ? "，跳过 " + skipped + " 个" : "");
      const batchUndo = !undo && ids.length ? {
        changes: response.features.map(target), enabled: !enabled, previous: this.data.lastBatch,
        message, until: Date.now() + undoDuration, skipped: 0,
      } : null;
      this.dismissBatchUndo();
      this.updateItems({ ...endBatch, ...closeBatchSheet, ...allEntries, features, lastBatch, batchUndo }, true);
      setEntryTitle(this);
      if (!persist(this, this.data.savedGroups, lastBatch)) toast("已发布，未能保存本机记录");
      else if (undo) toast("已恢复 " + ids.length + " 个入口的原有开关");
      else if (!ids.length) toast("开关没有变化");
      if (batchUndo) {
        this.batchUndoTimer = setTimeout(() => this.dismissBatchUndo(), undoDuration);
        this.batchUndoTimer?.unref?.();
      }
    });
    if (reconcile && this.data.ready && this.token === getAccessToken()) await this.reload();
  },
};

module.exports = { batchData, batchMethods, batchView, readBatches, closeBatchSheet, setEntryTitle };
