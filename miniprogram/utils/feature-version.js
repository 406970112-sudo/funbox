// 旧基础库及读不到版本的客户端沿用正式版的请求和缓存键。
function featureVersion() {
  try {
    const version = wx.getAccountInfoSync?.()?.miniProgram?.envVersion;
    if (version === "trial" || version === "develop") return version;
  } catch {}
  return "release";
}

function featureHeaders() {
  const version = featureVersion();
  return version === "release" ? {} : { "X-Mini-Env-Version": version };
}

function featureStorageKey(key, version = featureVersion()) {
  return version === "release" ? key : key + "." + version;
}

module.exports = { featureVersion, featureHeaders, featureStorageKey };
