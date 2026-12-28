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
  const isTrial = configVersion === "trial";
  return {
    configVersion, isTrial, versionLabel: isTrial ? "体验版" : "正式版",
    scopeText: isTrial ? "体验版 · 独立配置" : "正式版 · 开发版跟随",
  };
}

function versionOptions(configVersion, params = {}) {
  return configVersion === "trial" ? { ...params, configVersion } : params;
}

function publishNotice({ isTrial }, message) {
  return (isTrial ? "仅体验版生效" : "正式版和开发版同步生效") + "\n\n" + message;
}

// The body guard prevents old servers that ignore the query from publishing a
// trial edit to release. Never display a release response as editable trial data.
async function configRequest(api, configVersion, path, data) {
  if (configVersion !== "release" && configVersion !== "trial") {
    throw { displayMessage: "配置版本无效，请重新进入入口管理。" };
  }
  const url = configVersion === "trial" ? path + "?configVersion=trial" : path;
  const response = await api(url, data ? { method: "PUT", data: versionOptions(configVersion, data) } : {});
  if ((response.configVersion ?? "release") !== configVersion) {
    throw { displayMessage: "服务端未确认配置版本，请更新后重试。" };
  }
  return response;
}

// Read the original unscoped value until this version saves its own preference.
// Never update that seed, even if the other version has not been opened yet.
function readPreference(key, version) {
  try {
    return wx.getStorageSync(key + "." + version) || wx.getStorageSync(key);
  } catch { return undefined; }
}

module.exports = { rememberVersion, selectedVersion, versionFields, versionOptions, publishNotice, configRequest, readPreference };
