const { resource, confirm, toast, AUDIENCES, AUDIENCE_LABELS } = require("./admin");
const { featureView, featurePayload, placementLabel } = require("./feature");

const SIGNED_IN_AUDIENCES = AUDIENCES.filter(({ id }) => id !== "all");

const editorData = { feature: null, draft: null, placements: [], audiences: SIGNED_IN_AUDIENCES, audienceIndex: 0, changed: false };

function changes(feature, draft) {
  const lines = ["「" + (feature.label || feature.name) + "」"];
  if (feature.enabled !== draft.enabled) lines.push(draft.enabled ? "开启入口" : "隐藏所有位置的入口，保留业务数据");
  if (feature.visiblePlacements.join() !== draft.visiblePlacements.join()) {
    lines.push("展示位置改为" + (draft.visiblePlacements.map(id => placementLabel(feature, id)).join("、") || "无"));
  }
  if (feature.audience !== draft.audience) lines.push("开放对象改为" + AUDIENCE_LABELS[draft.audience]);
  if (feature.maintenance !== draft.maintenance) lines.push(draft.maintenance ? "开启维护停用" : "结束维护");
  return lines.join("\n");
}

// The standalone editor and the list sheet submit the same versioned settings.
const editorMethods = {
  applyFeature(feature) {
    const prepared = featureView(feature);
    this.applyDraft({ feature: prepared, draft: featurePayload(prepared) });
  },
  applyDraft(patch) {
    const { feature, draft } = { ...this.data, ...patch };
    this.setData({
      ...patch,
      placements: feature.placements.map((id) => ({
        id, name: placementLabel(feature, id), checked: draft.visiblePlacements.includes(id),
      })),
      audienceIndex: Math.max(SIGNED_IN_AUDIENCES.findIndex(({ id }) => id === draft.audience), 0),
      changed: JSON.stringify(featurePayload(feature)) !== JSON.stringify(draft),
    });
  },
  editDraft(patch) {
    if (this.data.ready && this.data.draft && !this.data.busy) this.applyDraft({ draft: { ...this.data.draft, ...patch } });
  },
  resetDraft() {
    if (this.data.feature && !this.data.busy) {
      this.applyDraft({ draft: featurePayload(this.data.feature), error: "" });
      toast("已还原修改");
    }
  },
  changeEnabled({ detail }) {
    this.editDraft({ enabled: detail.value });
  },
  togglePlacement(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || !this.data.draft) return;
    const selected = new Set(this.data.draft.visiblePlacements || []);
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    this.editDraft({ visiblePlacements: this.data.feature.placements.filter((item) => selected.has(item)) });
  },
  changePlacements({ detail }) {
    const selected = new Set(detail.value);
    this.editDraft({ visiblePlacements: this.data.feature.placements.filter((id) => selected.has(id)) });
  },
  changeRequireLogin({ detail }) {
    const current = this.data.draft.audience;
    const audience = current === "all" ? "signed_in" : current;
    this.editDraft({ audience: detail.value ? audience : "all" });
  },
  changeAudience(event) {
    const datasetAudience = event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.audience;
    if (datasetAudience && AUDIENCES.some(({ id }) => id === datasetAudience)) {
      this.editDraft({ audience: datasetAudience });
      return;
    }
    const selected = SIGNED_IN_AUDIENCES[Number(event.detail && event.detail.value)];
    if (selected) this.editDraft({ audience: selected.id });
  },
  changeMaintenance({ detail }) {
    this.editDraft({ maintenance: detail.value });
  },
  publish() {
    const { feature, draft } = this.data;
    if (!this.data.changed || draft.revision !== feature.revision) return;
    return this.action(async ({ api, active }) => {
      if (!await confirm("发布入口设置", changes(feature, draft), "发布") || !active()) return;
      const response = await api(resource("/features", feature.id), { method: "PUT", data: draft });
      if (!active()) return;
      this.onFeaturePublished(response.feature);
      toast("入口设置已发布");
    });
  },
};

module.exports = { editorData, editorMethods };
