const { adminPage } = require("../utils/admin");
const { configRequest, versionFields } = require("../utils/feature-version");
const { editorData, editorMethods } = require("../utils/feature-editor");

adminPage({
  templateKey: "admin.feature",
  required: "features.manage",
  data: { ...editorData, configVersion: "", isTrial: false, versionLabel: "", scopeText: "" },
  ...editorMethods,
  async load({ api, active }) {
    const version = this.pageOptions.configVersion || "release";
    const { features, homeLayout } = await configRequest(api, version, "/features");
    if (!active()) return;
    const feature = features.find(({ id }) => id === this.pageOptions.id);
    if (!feature) throw { code: "feature_not_found" };
    this.setData({ ...versionFields(version), homeLayout: homeLayout || null, fromLayout: this.pageOptions.fromLayout === "1" });
    this.applyFeature(feature);
  },
  onFeaturePublished(feature) {
    this.applyFeature(feature);
    if (this.data.fromLayout) wx.navigateBack({ delta: 1 });
  },
});
