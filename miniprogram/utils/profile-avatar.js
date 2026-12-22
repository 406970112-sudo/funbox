const { API_BASE_URL } = require("../config/index");
const { assetUrl, currentCachedAsset } = require("./online-assets");
const API_ORIGIN = API_BASE_URL.replace(/\/api\/v1\/?$/, "");

function resolveAvatarUrl(value) {
  const url = String(value || "").trim();
  // Older sessions contain the server's HTTP IP. Only rebase upload paths.
  const upload = /^(?:https?:\/\/[^/?#]+\/|\/?)(avatars\/[\w-]+\.(?:jpe?g|png)(?:[?#].*)?)$/i.exec(url);
  if (upload) return API_ORIGIN + "/" + upload[1];
  if (url === "/avatars/") return API_ORIGIN + url;
  return /^https:\/\//i.test(url) ? url : "";
}

function avatarPresetId(user) {
  if (!user) return "";
  // Recover the ID before checking access. The old file may already be gone.
  const path = user.localAvatarPath || user.presetAvatarPath || "";
  const old = /\/fb-(?:preset|avatars)-([a-z0-9-]+)(?:\.[a-f0-9]{40})?\.jpg$/.exec(path);
  const id = user.avatarPreset || old?.[1];
  return id && assetUrl("avatars/" + id + ".jpg") ? id : "";
}

function localAvatarPath(user) {
  // Older sessions stored only the preset's local path.
  const path = user && (user.localAvatarPath || user.presetAvatarPath);
  if (!path) return "";
  try {
    // A temporary photo can expire between launches.
    wx.getFileSystemManager?.().accessSync?.(path);
    return path;
  } catch {
    return "";
  }
}

function photoCachePath(url) {
  // Each successful upload gets a unique filename, including repeated uploads.
  const match = /\/avatars\/([\w-]+\.(?:jpe?g|png))(?:[?#].*)?$/i.exec(url);
  return match && wx.env?.USER_DATA_PATH ? `${wx.env.USER_DATA_PATH}/fb-photo-${match[1]}` : "";
}

function saveAvatarPhoto(filePath, url) {
  const path = photoCachePath(url);
  if (!path) return filePath;
  try {
    wx.getFileSystemManager().copyFileSync(filePath, path);
    return path;
  } catch {
    // The upload succeeded. The selected file is still usable this session.
    return filePath;
  }
}

function removeAvatarPhoto(user) {
  const path = photoCachePath(user.avatarUrl);
  // Never delete a shared preset or a file supplied by the media picker.
  if (!path || path !== user.localAvatarPath) return;
  try {
    wx.getFileSystemManager().unlink({ filePath: path, fail() {} });
  } catch {
    // Cleanup must not interrupt a completed save or logout.
  }
}

function profileAvatar(user) {
  const remote = resolveAvatarUrl(user && user.avatarUrl);
  const preset = avatarPresetId(user);
  const avatarPresetKey = preset ? "avatars/" + preset + ".jpg" : "";
  const local = localAvatarPath(user) || (avatarPresetKey && currentCachedAsset(avatarPresetKey));
  return { avatarUrl: local || remote, avatarFallbackUrl: local ? remote : "", avatarPresetKey };
}

function handleAvatarError(event) {
  if (event.currentTarget.dataset.src !== this.data.avatarUrl) return;
  this.setData({ avatarUrl: this.data.avatarFallbackUrl, avatarFallbackUrl: "" });
}

function initialOf(value) {
  const text = String(value || "").trim();
  return text ? Array.from(text)[0] : "游";
}

module.exports = { profileAvatar, handleAvatarError, initialOf, localAvatarPath, saveAvatarPhoto, removeAvatarPhoto, resolveAvatarUrl, avatarPresetId };
