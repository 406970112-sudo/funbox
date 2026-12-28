const { request, uploadFile } = require("./request");
const { featureHeaders } = require("./feature-version");
const { API_BASE_URL } = require("../config/index");
const { getAccessToken, onSessionChange } = require("./auth");
const { validateConfirmedEntry, onFeatureSnapshot } = require("./feature-entries");

const ROOT = "/miniprogram/friends";
function available() {
  const token = getAccessToken();
  return Boolean(token && validateConfirmedEntry(token, { id: "friends", placement: "profile", requiresLogin: true }) === "visible");
}

async function authenticated(run) {
  const token = getAccessToken();
  if (!token) throw Error("请先登录");
  const data = await run(token);
  if (token !== getAccessToken()) throw Error("账号已切换");
  return data;
}
function api(path, data) {
  return authenticated(bearerToken => request({ path: ROOT + path, method: data === undefined ? "GET" : "POST", data, bearerToken }));
}
function uploadMedia(filePath, kind, target) {
  return authenticated(bearerToken => uploadFile({
    path: ROOT + "/media", filePath, bearerToken, formData: { kind, ...target },
  }));
}
function downloadMedia(id) {
  return authenticated(token => new Promise((resolve, reject) => {
    wx.downloadFile({
      url: API_BASE_URL + ROOT + "/media/" + encodeURIComponent(id),
      header: { Authorization: "Bearer " + token, ...featureHeaders() },
      success: res => res.statusCode === 200 && res.tempFilePath ? resolve(res.tempFilePath) : reject(Error("文件已失效或无法访问")),
      fail: () => reject(Error("下载失败，请重试")),
    });
  }));
}

// The tab bar and profile share one read. Never carry a count across accounts or an access change.
const observers = new Set();
let cached, owner, flight, timer, unwatch, unsubscribe;
function publish(snapshot) {
  cached = snapshot;
  for (const notify of observers) notify(snapshot);
}
function refreshSummary(force = false) {
  const token = getAccessToken();
  if (!observers.size || !available() || owner !== token || force) {
    clearTimeout(timer);
    flight = null;
    owner = token;
    publish(null);
  }
  if (!observers.size || !available() || flight) return;
  clearTimeout(timer);
  const current = flight = api("/summary");
  current.then(value => {
    if (current === flight && available()) publish(value);
  }).catch(() => {
    if (current === flight) publish(null);
  }).finally(() => {
    if (current !== flight) return;
    flight = null;
    if (observers.size) timer = setTimeout(refreshSummary, 20000);
  });
}
function watchSummary(callback) {
  observers.add(callback);
  if (observers.size === 1) {
    unwatch = onFeatureSnapshot(() => refreshSummary());
    unsubscribe = onSessionChange?.(() => refreshSummary(true));
  }
  callback(owner === getAccessToken() && available() ? cached : null);
  refreshSummary();
  return () => {
    observers.delete(callback);
    if (!observers.size) {
      unwatch();
      unsubscribe?.();
      refreshSummary(true);
    }
  };
}
module.exports = { api, available, uploadMedia, downloadMedia, watchSummary };
