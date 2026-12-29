// 仅模拟本机入口权限。对局、搜索、回桌和直达都读取这份配置。
const defaults = {
  enabled: true, home: true, discover: true, recent: true,
  audience: 0, maintenance: false, position: 0,
};
const placements = ["home", "discover", "recent"];

function read(key, fallback) {
  try {
    const saved = wx.getStorageSync("jq." + key);
    return saved === "" || saved == null ? fallback : saved;
  } catch (_) {
    return fallback;
  }
}

function write(key, value) {
  try {
    wx.setStorageSync("jq." + key, value);
    return true;
  } catch (_) {
    wx.showToast({ title: "未保存，请重试", icon: "none" });
    return false;
  }
}

function config() {
  return { ...defaults, ...read("entry", {}) };
}

function status(placement = "discover") {
  const item = config();
  if (!placements.includes(placement) || !item.enabled || !item[placement] ||
    read("identity", 1) < item.audience) return "hidden";
  return item.maintenance ? "maintenance" : "visible";
}

module.exports = { read, write, config, status, placements, defaults };
