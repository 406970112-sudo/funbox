const { adminPage, openPage, resource, confirm, toast, AUDIENCES } = require("../utils/admin");
const { featurePayload } = require("../utils/feature");
const { editorData, editorMethods } = require("../utils/feature-editor");
const { getAccessToken } = require("../../../utils/auth");
const { groups, prepare, entryView, filterOptions, emptyFilter, filteredView, pinKey, readPins, pinGroups } = require("./catalog");

const { layoutData, layoutMethods } = require("./layout");
const { batchData, batchMethods, batchView, readBatches, closeBatchSheet, setEntryTitle } = require("./batch");

const closed = { ...editorData, sheet: "", pinDraft: [], picker: [], filterDraft: null, filterAction: null };

adminPage({
  templateKey: "admin.features",
  required: "features.manage",
  data: {
    ...closed, ...layoutData, ...batchData, features: [], items: [], groups, group: "", search: "", searching: false,
    filterOptions, filter: emptyFilter, tags: [], pins: [], pinIds: [], audienceOptions: AUDIENCES,
  },
  ...editorMethods,
  ...layoutMethods,
  ...batchMethods,
  onHide() {
    this.dismissBatchUndo();
  },
  async load({ api, active, session }) {
    const response = await api("/features");
    if (!active()) return;
    const features = prepare(response.features);
    this.loadHomeLayout(response.homeLayout, features);
    if (this.data.layoutMode) {
      this.setData({ features });
      wx.setNavigationBarTitle?.({ title: "首页 · 发现更多" });
      return;
    }
    const pinIds = readPins(session.userId, features);
    const state = this.pageOptions?.state;
    const initialFilter = !this.data.ready && ["maintenance", "closed"].includes(state);
    const patch = { features, pinIds, ...readBatches(session.userId, features) };
    if (initialFilter) patch.filter = { ...this.data.filter, state };
    this.updateItems(patch, initialFilter);
    const { sheet, feature, changed } = this.data;
    if (sheet === "settings") {
      const current = features.find(item => item.id === feature.id);
      if (!current) this.setData(closed);
      else if (!changed) this.applyFeature(current);
      // Keep the draft's original revision. Reset now restores the latest server version.
      else if (current.revision !== feature.revision) this.applyDraft({ feature: current });
    } else if (sheet === "filters") this.previewFilters(this.data.filterDraft);
    else if (sheet === "pins") this.previewPins(this.data.pinDraft.filter(id => features.some(t => t.id === id)));
    else if (sheet === "batchConfirm") {
      // A confirmation must never silently pick up a newer revision or more entries.
      this.setData(closeBatchSheet);
      toast("列表已刷新，请重新核对变更");
    } else if (sheet === "batchReview" && !this.data.selectedIds.length) this.setData(closeBatchSheet);
    setEntryTitle(this);
  },
  updateItems(patch, top = false) {
    const next = { ...this.data, ...patch };
    const { items, tags, searching, recovery } = filteredView(next, next.filter);
    const pins = next.pinIds.map(id => next.features.find(item => item.id === id)).filter(Boolean);
    const view = next.batchMode ? batchView(next, items) : { items };
    this.setData({ ...patch, ...view, tags, searching, recovery, pins });
    if (top && wx.pageScrollTo) wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  editSearch({ detail }) {
    this.updateItems({ search: detail.value }, true);
  },
  clearSearch() {
    this.updateItems({ search: "" }, true);
  },
  chooseGroup({ currentTarget }) {
    this.updateItems({ group: currentTarget.dataset.id }, true);
  },
  openFilters() {
    if (this.data.busy) return;
    this.dismissBatchUndo();
    this.previewFilters(this.data.filter);
  },
  previewFilters(filterDraft) {
    const { action } = filteredView(this.data, filterDraft);
    this.setData({ sheet: "filters", filterDraft, filterAction: action });
  },
  chooseLocation({ currentTarget }) {
    const { location } = currentTarget.dataset;
    if (this.data.sheet === "filters") this.previewFilters({ ...this.data.filterDraft, location });
    else this.updateItems({ filter: { ...this.data.filter, location, mode: "supported" } }, true);
  },
  chooseFilter({ currentTarget }) {
    const { key, id } = currentTarget.dataset;
    this.previewFilters({ ...this.data.filterDraft, [key]: id });
  },
  clearFilters() {
    this.previewFilters(emptyFilter);
  },
  applyFilters() {
    const { filterDraft, filterAction, group } = this.data;
    if (!filterAction?.count) return;
    const filter = filterAction.widen === "mode" ? { ...filterDraft, mode: "supported" } : filterDraft;
    this.updateItems({ ...closed, filter, group: filterAction.widen === "group" ? "" : group }, true);
  },
  removeFilter({ currentTarget }) {
    this.updateItems({ filter: { ...this.data.filter, [currentTarget.dataset.key]: "" } }, true);
  },
  recoverResults() {
    const { filter, recovery } = this.data;
    const { action } = filteredView(this.data, filter);
    if (action.widen === "group") this.updateItems({ group: "" }, true);
    else if (action.widen === "mode") this.updateItems({ filter: { ...filter, mode: "supported" } }, true);
    else if (recovery) this.updateItems({ filter: emptyFilter }, true);
    else this.clearSearch();
  },
  editPins() {
    if (this.data.busy || this.data.batchMode) return;
    this.dismissBatchUndo();
    this.previewPins(this.data.pinIds);
  },
  previewPins(pinDraft) {
    this.setData({ sheet: "pins", pinDraft, picker: pinGroups(this.data.features, pinDraft) });
  },
  pickPin({ currentTarget }) {
    const { id } = currentTarget.dataset;
    const { pinDraft, features } = this.data;
    if (!features.some(item => item.id === id)) return;
    if (pinDraft.includes(id)) this.previewPins(pinDraft.filter(key => key !== id));
    else if (pinDraft.length < 4) this.previewPins([...pinDraft, id]);
    else toast("最多选择 4 个，请先取消一个");
  },
  savePins() {
    if (!this.data.ready || this.data.sheet !== "pins" || this.token !== getAccessToken()) return;
    const pinIds = this.data.pinDraft;
    try {
      if (this.session.userId) wx.setStorageSync(pinKey(this.session.userId), pinIds);
    } catch {
      toast("常用入口保存失败，请重试");
      return;
    }
    this.updateItems({ ...closed, pinIds }, true);
  },
  openSettings({ currentTarget }) {
    if (this.data.busy || !this.data.ready) return;
    if (this.data.batchMode) return this.pickBatchItem({ currentTarget });
    this.dismissBatchUndo();
    const feature = this.data.features.find(item => item.id === currentTarget.dataset.id);
    if (feature) this.applyDraft({ sheet: "settings", feature, draft: featurePayload(feature) });
  },
  async closeSheet() {
    if (this.data.busy) return;
    if (this.data.sheet === "batchEdit" && this.data.groupDraft?.index >= 0) return this.manageBatches();
    if (this.data.sheet.startsWith("batch")) {
      this.setData({ ...closeBatchSheet, error: "" });
      return;
    }
    if (this.data.changed && !await confirm("放弃本次修改？", "入口设置还没有发布。", "放弃修改")) return;
    this.setData(closed);
  },
  stopPropagation() {},
  openFeature(event) {
    if (this.data.changed || this.data.busy || this.data.refreshing) return;
    const id = event.currentTarget.dataset.id;
    if (this.data.layoutMode) return openPage("feature", { id, fromLayout: "1" });
    this.setData(closed);
    openPage("feature", id);
  },
  onFeaturePublished(feature) {
    const updated = entryView(feature);
    const features = this.data.features.map(item => item.id === updated.id ? updated : item);
    this.updateItems({ ...closed, features });
  },
  toggleFeature(event) {
    if (this.data.batchMode) return this.pickBatchItem(event);
    this.dismissBatchUndo();
    const feature = this.data.features.find(({ id }) => id === event.currentTarget.dataset.id);
    if (!feature) return;
    if (feature.id === "rewarded-ad" && !feature.enabled) return this.openSettings(event);
    return this.action(async ({ api, active }) => {
      const enabled = !feature.enabled;
      const title = enabled ? "开启功能入口" : "关闭功能入口";
      const content = feature.id === "rewarded-ad" ? "关闭后隐藏广告任务，正在观看或待领取的广告将无法结算。已到账积分和次数保留。"
        : enabled ? "将按已配置的位置和开放对象展示" + feature.label + "。"
        : feature.id === "share-rewards" ? "将隐藏首页分享卡片和规则弹窗，旧分享链接也会暂停发放积分。已得积分保留。"
        : "将在小程序各位置隐藏" + feature.label + "的入口，业务数据会保留。";
      if (!await confirm(title, content, "发布") || !active()) return;
      const response = await api(resource("/features", feature.id), { method: "PUT", data: featurePayload(feature, { enabled }) });
      if (!active()) return;
      this.onFeaturePublished(response.feature);
      toast("入口设置已发布");
    });
  },
});
