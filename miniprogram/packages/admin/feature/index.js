const { adminPage } = require("../utils/admin");
const { editorData, editorMethods } = require("../utils/feature-editor");

adminPage({
  templateKey: "admin.feature",
  required: "features.manage",
  data: editorData,
  ...editorMethods,
  async load({ api, active }) {
    const { features } = await api("/features");
    if (!active()) return;
    const feature = features.find(({ id }) => id === this.pageOptions.id);
    if (!feature) throw { code: "feature_not_found" };
    this.applyFeature(feature);
  },
  onFeaturePublished(feature) {
    this.applyFeature(feature);
  },
});
