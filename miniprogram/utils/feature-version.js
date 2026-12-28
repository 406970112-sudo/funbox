// 只有体验版使用独立入口。开发版、旧基础库及读不到版本的客户端沿用正式版。
function featureVersion() {
  try {
    if (wx.getAccountInfoSync?.()?.miniProgram?.envVersion === "trial") return "trial";
  } catch {}
  return "release";
}

function featureHeaders() {
  return featureVersion() === "trial" ? { "X-Mini-Env-Version": "trial" } : {};
}

function featureStorageKey(key, version = featureVersion()) {
  return version === "trial" ? key + ".trial" : key;
}

module.exports = { featureVersion, featureHeaders, featureStorageKey };
