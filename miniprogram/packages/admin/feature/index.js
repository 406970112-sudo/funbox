const { adminPage } = require("../utils/admin");
const { editorData, editorMethods } = require("../utils/feature-editor");

adminPage({
  templateKey: "admin.feature",
  required: "features.manage",
  data: editorData,
  ...editorMethods,
  async load({ api, active }) {
    const { features, homeLayout } = await api("/features");
    if (!active()) return;
    const feature = features.find(({ id }) => id === this.pageOptions.id);
    if (!feature) throw { code: "feature_not_found" };
    this.setData({ homeLayout: homeLayout || null, fromLayout: this.pageOptions.fromLayout === "1" });
    this.applyFeature(feature);
  },
  onFeaturePublished(feature) {
    this.applyFeature(feature);
    if (this.data.fromLayout) wx.navigateBack({ delta: 1 });
  },
});
