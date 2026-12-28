const { adminPage, openPage, resource, confirm, toast, AUDIENCES } = require("../utils/admin");
const { featurePayload } = require("../utils/feature");
const { editorData, editorMethods } = require("../utils/feature-editor");
const { getAccessToken } = require("../../../utils/auth");
const { groups, prepare, entryView, filterOptions, emptyFilter, filteredView, pinKey, readPins, pinGroups } = require("./catalog");

const { versions, rememberVersion, selectedVersion, versionFields, versionOptions, configRequest, publishNotice } = require("../utils/feature-version");
const { comparisonConfigs, configDiffs } = require("./compare");
const { layoutData, layoutMethods } = require("./layout");
const { batchData, batchMethods, batchView, readBatches, closeBatchSheet, setEntryTitle } = require("./batch");

const closed = { ...editorData, sheet: "", pinDraft: [], picker: [], filterDraft: null, filterAction: null };

adminPage({
  templateKey: "admin.features",
  required: "features.manage",
  data: {
    versions, configVersion: "", versionLabel: "", scopeText: "",
    comparing: false, diffTargets: [], diffs: [],
    ...closed, ...layoutData, ...batchData, features: [], items: [], groups, group: "", search: "", searching: false,
    filterOptions, filter: emptyFilter, tags: [], pins: [], pinIds: [], audienceOptions: AUDIENCES,
  },
  ...editorMethods,
  ...layoutMethods,
  ...batchMethods,
  onHide() {
    this.dismissBatchUndo();
  },
  beforeAccessReset() {
    this.otherConfigs = [];
    if (this.session && !this.pageOptions?.layout) this.pageOptions = {};
    this.dismissBatchUndo();
  },
  async load({ api, active, session }) {
    const version = this.data.configVersion || this.pageOptions?.configVersion
      || (this.pageOptions?.layout ? "release" : selectedVersion(session.userId));
    const response = await configRequest(api, version, "/features");
    if (active()) this.applyConfig(response, version);
  },
  applyConfig(response, version, switching = false) {
    const { userId } = this.session;
    const fields = versionFields(version);
    const features = prepare(response.features);
    this.loadHomeLayout(response.homeLayout, features);
    if (this.data.layoutMode) {
      this.setData({ ...fields, features });
      wx.setNavigationBarTitle?.({ title: "首页 · 发现更多" });
      return;
    }
    rememberVersion(userId, version);
    this.otherConfigs = comparisonConfigs(response, version);
    const diffTargets = this.otherConfigs.map(({ id, label }) => ({ id, label }));
    const pinIds = readPins(userId, features, version);
    const state = this.pageOptions?.state;
    const initialFilter = !this.data.ready && ["maintenance", "closed"].includes(state);
    const patch = { ...fields, diffTargets, features, pinIds, ...readBatches(userId, features, version) };
    if (!diffTargets.length) patch.comparing = false;
    if (switching) patch.selectedIds = [];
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
  switchVersion({ currentTarget }) {
    const version = currentTarget.dataset.version;
    const { configVersion, busy, sheet, refreshing, layoutMode, selectedIds } = this.data;
    if (!versions.some(item => item.id === version) || version === configVersion || busy || sheet || refreshing || layoutMode) return;
    this.closeDiff();
    return this.action(async ({ api, active }) => {
      if (selectedIds.length && !await confirm("切换到" + versionFields(version).versionLabel + "？",
        "切换后将清空已勾选的 " + selectedIds.length + " 个入口，已发布的配置保持不变。", "切换")) return;
      if (!active()) return;
      const response = await configRequest(api, version, "/features");
      if (!active()) return;
      // Do not relabel the previous data while the new settings are in flight.
      this.dismissBatchUndo();
      this.applyConfig(response, version, true);
    });
  },
  openDiff() {
    if (this.data.busy || this.data.sheet || this.data.refreshing) return;
    if (!this.data.diffTargets.length) return toast("暂时无法对比版本，请刷新后重试");
    this.dismissBatchUndo();
    this.setData({ comparing: true });
  },
  closeDiff() {
    this.setData({ comparing: false });
  },
  diffEdit({ currentTarget }) {
    if (this.data.batchMode || !this.data.comparing) return;
    this.closeDiff();
    if (currentTarget.dataset.id === "_layout") return this.openHomeLayout({ currentTarget: { dataset: {} } });
    this.openSettings({ currentTarget });
  },
  updateItems(patch, top = false) {
    const next = { ...this.data, ...patch };
    if (patch.features) patch.diffs = configDiffs(next, this.otherConfigs);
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
      if (this.session.userId) wx.setStorageSync(pinKey(this.session.userId) + "." + this.data.configVersion, pinIds);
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
    const params = this.data.layoutMode ? { id, fromLayout: "1" } : { id };
    if (!this.data.layoutMode) this.setData(closed);
    openPage("feature", versionOptions(this.data.configVersion, params));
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
      if (!await confirm(title, publishNotice(this.data, content), "发布") || !active()) return;
      const response = await configRequest(api, this.data.configVersion, resource("/features", feature.id), featurePayload(feature, { enabled }));
      if (!active()) return;
      this.onFeaturePublished(response.feature);
      toast(this.data.versionLabel + " · 入口设置已发布");
    });
  },
});
