const { ASSET_BASE_URL } = require("../config/index");
const seed = require("../config/asset-seed");

const MANIFEST_KEY = "fbAssetManifestV1";
const CACHE_KEY = "fbAssetCacheV1";
const REFRESH_MS = 10 * 60 * 1000;
const inflight = new Map();
const listeners = new Set();
const waiting = [];
let active = 0;
let refreshTask;
let lastRefresh = 0;

function readVersions(key) {
  let data;
  try { data = wx.getStorageSync(key); } catch { return {}; }
  return validVersions(data);
}

function validVersions(data) {
  const result = {};
  for (const key of Object.keys(seed)) {
    if (data && typeof data[key] === "string" && /^[a-f0-9]{40}$/.test(data[key])) result[key] = data[key];
  }
  return result;
}

const versions = { ...seed, ...readVersions(MANIFEST_KEY) };
const saved = readVersions(CACHE_KEY);

function assetUrl(key) {
  if (!Object.prototype.hasOwnProperty.call(seed, key)) return "";
  return ASSET_BASE_URL + "/" + key.replace(".", "." + versions[key] + ".");
}

function localPath(key, digest) {
  return wx.env.USER_DATA_PATH + "/fb-" + key.replace("/", "-").replace(".", "." + digest + ".");
}

function cachedAsset(key) {
  if (!saved[key] || !assetUrl(key)) return "";
  try {
    const path = localPath(key, saved[key]);
    wx.getFileSystemManager().accessSync(path);
    return path;
  } catch {
    delete saved[key];
    return "";
  }
}

function currentCachedAsset(key) {
  return saved[key] === versions[key] ? cachedAsset(key) : "";
}

function shareCover(name) {
  const key = "share/share-" + name + ".jpg";
  return cachedAsset(key) || assetUrl(key);
}

// Earlier releases already use www.xwhub.cn for the API and media downloads.
function fetchAsset(method, url, timeout) {
  return new Promise((resolve, reject) => {
    wx[method]({
      url, timeout, success: resolve,
      fail(error) {
        if (!/url not in domain list|domain not configured/i.test(error && error.errMsg)) {
          reject(error);
          return;
        }
        wx[method]({ url: url.replace("https://xwhub.cn/", "https://www.xwhub.cn/"),
          timeout, success: resolve, fail: reject });
      },
    });
  });
}

// Keep the last verified copy until its replacement has been completely written.
async function download(key, digest, url) {
  const { statusCode, tempFilePath } = await fetchAsset("downloadFile", url, 10000);
  if (statusCode !== 200 || !tempFilePath) throw new Error("资源下载失败");
  const fs = wx.getFileSystemManager();
  const info = await new Promise((resolve, reject) => {
    fs.getFileInfo({ filePath: tempFilePath, digestAlgorithm: "sha1", success: resolve, fail: reject });
  });
  if (info.digest !== digest) throw new Error("资源校验失败");
  if (versions[key] !== digest) return "";
  const previous = cachedAsset(key);
  const path = localPath(key, digest);
  try {
    fs.copyFileSync(tempFilePath, path);
    wx.setStorageSync(CACHE_KEY, { ...saved, [key]: digest });
  } catch {
    // Storage full or not writable. The verified temp file is usable this session.
    return tempFilePath;
  }
  saved[key] = digest;
  if (previous && previous !== path) fs.unlink({ filePath: previous, fail() {} });
  return path;
}

// Limit concurrent downloads to leave slots for business requests.
async function runDownload(key, digest, url) {
  if (active >= 4) await new Promise(resolve => waiting.push(resolve));
  else active++;
  try {
    if (versions[key] !== digest) return "";
    return await download(key, digest, url);
  } catch {
    return cachedAsset(key);
  } finally {
    inflight.delete(url);
    if (waiting.length) waiting.shift()();
    else active--;
  }
}

function loadAsset(key) {
  const url = assetUrl(key);
  if (!url) return Promise.resolve("");
  const path = currentCachedAsset(key);
  if (path) return Promise.resolve(path);
  if (!inflight.has(url)) inflight.set(url, runDownload(key, versions[key], url));
  return inflight.get(url);
}

function subscribeAssets(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function refreshAssets(force = false) {
  if (refreshTask) return refreshTask;
  if (!wx.request || (!force && Date.now() - lastRefresh < REFRESH_MS)) return;
  refreshTask = fetchAsset("request", ASSET_BASE_URL + "/manifest.json?t=" + Date.now(), 5000)
    .then(({ statusCode, data }) => {
      if (statusCode !== 200 || !data || !data.files) return;
      const updates = validVersions(data.files);
      if (!Object.keys(updates).length) return;
      lastRefresh = Date.now();
      Object.assign(versions, updates);
      try { wx.setStorageSync(MANIFEST_KEY, versions); } catch { /* Memory still works. */ }
      listeners.forEach(refresh => refresh());
      // Score invitations use bundled covers, even before the first download.
      ["share/share-home.jpg", "share/share-tools.jpg"].forEach(loadAsset);
    }).catch(() => {}).finally(() => { refreshTask = null; });
  return refreshTask;
}

module.exports = { assetUrl, cachedAsset, currentCachedAsset, loadAsset, refreshAssets, shareCover, subscribeAssets };
