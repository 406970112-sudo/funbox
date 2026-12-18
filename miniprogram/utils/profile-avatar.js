const { API_BASE_URL } = require("../config/index");
const API_ORIGIN = API_BASE_URL.replace(/\/api\/v1\/?$/, "");

function resolveAvatarUrl(value) {
  const url = String(value || "").trim();
  if (!url || /^https?:\/\//i.test(url)) return url;
  return `${API_ORIGIN}${url.startsWith("/") ? "" : "/"}${url}`;
}

function profileAvatar(user) {
  const remote = resolveAvatarUrl(user && user.avatarUrl);
  const local = user && user.presetAvatarPath;
  return { avatarUrl: local || remote, avatarFallbackUrl: local ? remote : "" };
}

function handleAvatarError(event) {
  if (event.currentTarget.dataset.src !== this.data.avatarUrl) return;
  this.setData({ avatarUrl: this.data.avatarFallbackUrl, avatarFallbackUrl: "" });
}

function initialOf(value) {
  const text = String(value || "").trim();
  return text ? Array.from(text)[0] : "游";
}

module.exports = { profileAvatar, handleAvatarError, initialOf };
