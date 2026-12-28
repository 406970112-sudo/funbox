const { openPage, resource, confirm, toast, AUDIENCES, AUDIENCE_LABELS } = require("./admin");
const { featureView, featurePayload, placementLabel } = require("./feature");

const { versionOptions, configRequest, publishNotice } = require("./feature-version");
const { CARDS, positioned, serverIds } = require("../../../utils/home-layout");

const SIGNED_IN_AUDIENCES = AUDIENCES.filter(({ id }) => id !== "all");
const AD_AUDIENCES = [{ id: "mini_admin", label: AUDIENCE_LABELS.mini_admin }, ...SIGNED_IN_AUDIENCES];
const adFields = [
  { key: "reward", label: "每次奖励", unit: "积分", min: 1, max: 10000 },
  { key: "dailyLimit", label: "每日上限", unit: "次", min: 1, max: 100 },
  { key: "cooldownSeconds", label: "观看间隔", unit: "秒", min: 0, max: 86400 },
];

function validateAd(ad, enabled) {
  if (!ad) return "";
  if (enabled && !ad.adUnitId) return "请先填写微信激励广告位 ID";
  if (ad.adUnitId && !/^adunit-[a-zA-Z0-9_-]{1,100}$/.test(ad.adUnitId)) return "请填写以 adunit- 开头的广告位 ID";
  for (const { key, min, max, label } of adFields) {
    if (!Number.isInteger(ad[key]) || ad[key] < min || ad[key] > max) return label + "须为 " + min + "～" + max + " 的整数";
  }
  return "";
}

const editorData = { homePosition: "", feature: null, draft: null, placements: [], audiences: SIGNED_IN_AUDIENCES, audienceIndex: 0, changed: false,
  adFields, adError: "", previewCount: 0 };

function changes(feature, draft) {
  const lines = ["「" + (feature.label || feature.name) + "」"];
  if (feature.enabled !== draft.enabled) lines.push(draft.enabled ? "开启入口" : "隐藏所有位置的入口，保留业务数据");
  if (feature.visiblePlacements.join() !== draft.visiblePlacements.join()) {
    lines.push("展示位置改为" + (draft.visiblePlacements.map(id => placementLabel(feature, id)).join("、") || "无"));
  }
  if (feature.audience !== draft.audience) lines.push("开放对象改为" + AUDIENCE_LABELS[draft.audience]);
  if (feature.maintenance !== draft.maintenance) lines.push(draft.maintenance ? "开启维护停用" : "结束维护");
  if (draft.rewardedAd) {
    const ad = draft.rewardedAd;
    lines.push(ad.adUnitId || "未配置广告位", "每次 " + ad.reward + " 积分，每日 " + ad.dailyLimit + " 次，间隔 " + ad.cooldownSeconds + " 秒");
    if (feature.enabled && !feature.maintenance && feature.visiblePlacements.includes("points")) {
      lines.push("发布后，正在观看或待领取的旧广告将无法结算");
    }
    if (draft.enabled && !draft.maintenance && draft.visiblePlacements.includes("points")) {
      lines.push("开放给" + AUDIENCE_LABELS[draft.audience] + "，观看后发放真实积分");
    }
  }
  return lines.join("\n");
}

// The standalone editor and the list sheet submit the same versioned settings.
const editorMethods = {
  openHomeLayout({ currentTarget }) {
    if (this.data.busy || !this.data.ready) return;
    if (this.data.changed) return toast("请先发布或还原入口设置");
    const focus = currentTarget.dataset.id;
    openPage("features", versionOptions(this.data.configVersion, { layout: "1", focus }));
  },
  applyFeature(feature) {
    const prepared = featureView(feature);
    this.applyDraft({ feature: prepared, draft: featurePayload(prepared) });
  },
  applyDraft(patch) {
    const { feature, draft } = { ...this.data, ...patch };
    const eligible = CARDS.some(item => item.featureId === feature.id);
    const position = positioned(serverIds(this.data.homeLayout)).find(item => item.featureId === feature.id);
    const audiences = draft.rewardedAd ? AD_AUDIENCES : SIGNED_IN_AUDIENCES;
    this.setData({
      ...patch,
      homePosition: eligible ? position?.position || "未放置" : "",
      audiences,
      adError: validateAd(draft.rewardedAd, draft.enabled),
      previewCount: 0,
      placements: feature.placements.map((id) => ({
        id, name: placementLabel(feature, id), checked: draft.visiblePlacements.includes(id),
      })),
      audienceIndex: Math.max(audiences.findIndex(({ id }) => id === draft.audience), 0),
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
  editAd({ currentTarget, detail }) {
    const key = currentTarget.dataset.key;
    const ad = this.data.draft?.rewardedAd;
    if (!ad || (key !== "adUnitId" && !adFields.some(field => field.key === key))) return;
    const raw = detail.value.trim();
    const value = key !== "adUnitId" && /^\d+$/.test(raw) ? Number(raw) : raw;
    this.editDraft({ rewardedAd: { ...ad, [key]: value } });
  },
  async previewAd() {
    const { draft, previewCount } = this.data;
    const ad = draft?.rewardedAd;
    if (!ad || this.data.busy || validateAd(ad, false)) return;
    if (previewCount >= ad.dailyLimit) return this.setData({ previewCount: 0 });
    if (!await confirm("模拟观看广告", "仅预览完整观看后的效果，不请求微信广告，不发放真实积分。", "模拟看完")) return;
    if (this.data.draft !== draft || !this.data.ready) return;
    this.setData({ previewCount: previewCount + 1 });
    toast("模拟到账 +" + ad.reward + " 积分");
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
    const options = this.data.draft?.rewardedAd ? AD_AUDIENCES : AUDIENCES;
    if (datasetAudience && options.some(({ id }) => id === datasetAudience)) {
      this.editDraft({ audience: datasetAudience });
      return;
    }
    const selected = this.data.audiences[Number(event.detail && event.detail.value)];
    if (selected) this.editDraft({ audience: selected.id });
  },
  changeMaintenance({ detail }) {
    this.editDraft({ maintenance: detail.value });
  },
  publish() {
    const { feature, draft } = this.data;
    if (!this.data.changed || draft.revision !== feature.revision) return;
    const error = validateAd(draft.rewardedAd, draft.enabled);
    if (error) return toast(error);
    return this.action(async ({ api, active }) => {
      if (!await confirm("发布入口设置", publishNotice(this.data, changes(feature, draft)), "发布") || !active()) return;
      const response = await configRequest(api, this.data.configVersion, resource("/features", feature.id), draft);
      if (!active()) return;
      this.onFeaturePublished(response.feature);
      toast(this.data.versionLabel + " · 入口设置已发布");
    });
  },
};

module.exports = { editorData, editorMethods };
