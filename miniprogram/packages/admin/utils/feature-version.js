const versions = [
  { id: "release", label: "正式版" },
  { id: "trial", label: "体验版" },
  { id: "develop", label: "开发版" },
];

// The administrator's editing target is independent of the running client.
// Keep it for the current account while navigating back to the workbench.
let selection;

function rememberVersion(userId, configVersion) {
  if (userId) selection = { userId, configVersion };
}

function selectedVersion(userId) {
  return userId && selection?.userId === userId ? selection.configVersion : "release";
}

function versionFields(configVersion) {
  const versionLabel = versions.find(item => item.id === configVersion).label;
  return { configVersion, versionLabel, scopeText: versionLabel + " · 独立配置" };
}

function versionOptions(configVersion, params = {}) {
  return configVersion === "release" ? params : { ...params, configVersion };
}

function publishNotice({ versionLabel }, message) {
  return "仅" + versionLabel + "生效\n\n" + message;
}

// Repeat non-release targets in the body. Lost query parameters or older
// servers must never redirect a trial/development edit to release.
async function configRequest(api, configVersion, path, data) {
  if (!versions.some(item => item.id === configVersion)) {
    throw { displayMessage: "配置版本无效，请重新进入入口管理。" };
  }
  const url = configVersion === "release" ? path : path + "?configVersion=" + configVersion;
  const response = await api(url, data ? { method: "PUT", data: versionOptions(configVersion, data) } : {});
  if ((response.configVersion ?? "release") !== configVersion) {
    throw { displayMessage: "服务端未确认配置版本，请更新后重试。" };
  }
  if (path !== "/features") return response;
  // 旧服务仍可能返回已下线的入口。保留其他未识别的新功能。
  const withoutRetired = config => Array.isArray(config?.features)
    ? { ...config, features: config.features.filter(item => item.id !== "friends") } : config;
  return {
    ...withoutRetired(response),
    otherConfig: withoutRetired(response.otherConfig),
    otherConfigs: Array.isArray(response.otherConfigs) ? response.otherConfigs.map(withoutRetired) : response.otherConfigs,
  };
}

// Read the original unscoped value until this version saves its own preference.
// Never update that seed, even if the other version has not been opened yet.
function readPreference(key, version) {
  try {
    return wx.getStorageSync(key + "." + version) || wx.getStorageSync(key);
  } catch { return undefined; }
}

module.exports = { versions, rememberVersion, selectedVersion, versionFields, versionOptions, publishNotice, configRequest, readPreference };
