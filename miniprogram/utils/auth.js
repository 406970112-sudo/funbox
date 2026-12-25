const { loginInvite, resetShareSession } = require("./share-invite");
const { resetThemeAccess } = require("./theme");
const { request } = require("./request");
const { localAvatarPath, saveAvatarPhoto, removeAvatarPhoto, resolveAvatarUrl, avatarPresetId } = require("./profile-avatar");
const { ACCESS_TOKEN_STORAGE_KEY } = require("../config/index");

const USER_STORAGE_KEY = "funboxUser";
const WECHAT_LOGIN_GATEWAY_STATUSES = new Set([502, 503, 504]);
let sessionRevision = 0;
let profileRevision = 0;
let foregroundToken;
const sessionListeners = new Set();
const AUTH_ERROR_MESSAGES = {
  wechat_code_invalid: "微信登录凭证已失效，请点击重试。",
  wechat_unavailable: "微信登录暂不可用，请稍后重试或使用手机号密码登录。",
  wechat_gateway_unavailable: "登录服务暂时无法连接，请稍后重试或使用手机号密码登录。",
  wechat_login_timeout: "登录请求超时，请检查网络后重试。",
  wechat_login_failed: "未能获取微信登录凭证，请重试。",
  wechat_already_bound: "当前微信或账号已有绑定，请使用原账号登录；如需处理，请通过功能反馈联系维护者。",
  session_changed: "登录状态已变化，请重新操作。",
  avatar_required: "请选择一张头像图片。",
  avatar_too_large: "头像不能超过 3 MB。",
  avatar_type_invalid: "头像仅支持 JPG 或 PNG 格式。",
  birthday_invalid: "生日格式不正确。",
  display_name_invalid: "昵称需为 1～32 个字符。",
  invalid_credentials: "账号或密码不正确。",
  password_invalid: "密码不能为空，且不能超过 72 个字节。",
  rate_limited: "操作太频繁，请稍后再试。",
  security_answer_invalid: "请输入密保答案。",
  security_question_invalid: "请输入密保问题，且不能超过 64 个字符。",
  username_invalid: "请输入有效的 11 位手机号。",
  username_taken: "该手机号已注册，请直接登录。",
};

function getStoredUser() {
  return wx.getStorageSync(USER_STORAGE_KEY) || null;
}

function getAccessToken() {
  return foregroundToken ?? (wx.getStorageSync(ACCESS_TOKEN_STORAGE_KEY) || "");
}

// All token writes pass through saveSession/clearSession. Reconcile storage
// on foreground entry instead of crossing the native bridge on every live().
function syncAccessToken() {
  const token = wx.getStorageSync(ACCESS_TOKEN_STORAGE_KEY) || "";
  if (foregroundToken === undefined) foregroundToken = token;
  else updateAccessToken(token);
}

function updateAccessToken(token) {
  if (token === foregroundToken) return;
  resetShareSession();
  if (foregroundToken !== undefined) foregroundToken = token;
  for (const callback of sessionListeners) callback(token);
}

function onSessionChange(callback) {
  sessionListeners.add(callback);
  return () => sessionListeners.delete(callback);
}

function saveSession(session) {
  if (!session || !session.accessToken) {
    throw new Error("登录响应缺少访问令牌。");
  }
  const wasGuest = !getAccessToken();
  sessionRevision += 1;
  wx.setStorageSync(ACCESS_TOKEN_STORAGE_KEY, session.accessToken);
  try {
    cacheUser(session.user || null);
    if (wasGuest && session.user?.id) require("./score-session").claimBattleRooms(session.user.id);
  } finally {
    updateAccessToken(session.accessToken);
    resetThemeAccess();
  }
}

function clearSession() {
  sessionRevision += 1;
  wx.removeStorageSync(ACCESS_TOKEN_STORAGE_KEY);
  try {
    cacheUser(null);
  } finally {
    updateAccessToken("");
    resetThemeAccess();
  }
}

async function login(username, password, { isActive } = {}) {
  const commit = sessionAttempt(isActive);
  const session = await request({
    ...loginInvite(),
    path: "/auth/login",
    method: "POST",
    data: { username, password },
  });
  commit(session);
  return session;
}

async function register(input, { isActive } = {}) {
  const commit = sessionAttempt(isActive);
  const session = await request({
    ...loginInvite(),
    path: "/auth/register",
    method: "POST",
    data: input,
  });
  commit(session);
  return session;
}

function authError(code, message) {
  const error = new Error(message || AUTH_ERROR_MESSAGES[code]);
  error.code = code;
  return error;
}

function sessionAttempt(isActive = () => true) {
  const revision = sessionRevision;
  const token = getAccessToken();
  const check = () => {
    if (revision !== sessionRevision || token !== getAccessToken() || !isActive()) {
      throw authError("session_changed");
    }
  };
  const commit = (session) => { check(); saveSession(session); };
  commit.check = check;
  return commit;
}

function getWeChatCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      timeout: 10000,
      success(result) {
        if (result && result.code) resolve(result.code);
        else reject(authError("wechat_login_failed"));
      },
      fail() { reject(authError("wechat_login_failed")); },
    });
  });
}

async function loginWithWeChat({ isActive } = {}) {
  const commit = sessionAttempt(isActive);
  for (let attempt = 0; ; attempt += 1) {
    commit.check();
    const code = await getWeChatCode();
    commit.check();
    try {
      const session = await request({ ...loginInvite(), path: "/auth/wechat/login", method: "POST", data: { code } });
      commit(session);
      return session;
    } catch (error) {
      const gatewayFailure = WECHAT_LOGIN_GATEWAY_STATUSES.has(error.statusCode);
      const timedOut = error.code === "request_timeout";
      // The first request may have consumed its code even if the client received an error.
      if (attempt === 0 && (gatewayFailure || timedOut)) continue;
      if (gatewayFailure && error.code !== "wechat_unavailable") error.code = "wechat_gateway_unavailable";
      if (timedOut) error.code = "wechat_login_timeout";
      throw error;
    }
  }
}

async function bindWeChat({ isActive } = {}) {
  const token = getAccessToken();
  if (!token) throw authError("unauthorized", "请先登录原账号，再绑定微信。");
  const attempt = sessionAttempt(isActive);
  const code = await getWeChatCode();
  attempt.check();
  const response = await request({ path: "/users/me/wechat", method: "POST", data: { code }, bearerToken: token });
  attempt.check();
  return storeUpdatedUser(response, token);
}

async function getCurrentUser() {
  const token = getAccessToken();
  if (!token) return null;
  const revision = profileRevision;
  const response = await request({ path: "/auth/me", bearerToken: token });
  const user = response && response.user ? response.user : null;
  if (!user || getAccessToken() !== token) return user;
  // A read started before a successful save may still contain the previous avatar.
  if (revision !== profileRevision) return getStoredUser();
  return cacheUser(user);
}

async function updateDisplayName(displayName) {
  const token = getAccessToken();
  const response = await request({
    path: "/users/me",
    method: "PATCH",
    bearerToken: token,
    data: { displayName },
  });
  return storeUpdatedUser(response, token);
}

function cacheUser(user, upload) {
  const previous = getStoredUser();
  const url = resolveAvatarUrl(user?.avatarUrl);
  let preset = avatarPresetId(user);
  let localPath;
  if (upload) {
    preset = preset || upload.presetId;
    localPath = upload.presetId ? upload.filePath : saveAvatarPhoto(upload.filePath, user.avatarUrl);
  } else if (user?.id && user.id === previous?.id && url && url === resolveAvatarUrl(previous.avatarUrl)) {
    // Keep the local copy only for the same account and the same server image.
    localPath = localAvatarPath(previous);
    preset = preset || avatarPresetId(previous);
  }
  const cached = user && { ...user };
  if (localPath) cached.localAvatarPath = localPath;
  if (preset) cached.avatarPreset = preset;
  if (cached) wx.setStorageSync(USER_STORAGE_KEY, cached);
  else wx.removeStorageSync(USER_STORAGE_KEY);
  if (previous?.localAvatarPath && previous.localAvatarPath !== localPath) removeAvatarPhoto(previous);
  return cached;
}

function storeUpdatedUser(response, token, upload) {
  if (!response || !response.user) throw new Error("未获取到更新后的个人信息，请重试。");
  // A late response must not restore an account after logout or account switching.
  if (!token || getAccessToken() !== token) return response.user;
  const user = cacheUser(response.user, upload);
  profileRevision += 1;
  return user;
}

function getAuthErrorMessage(error) {
  return (error && AUTH_ERROR_MESSAGES[error.code]) || (error && error.message) || "登录失败，请稍后重试。";
}

module.exports = {
  syncAccessToken,
  onSessionChange,
  getWeChatCode,
  bindWeChat,
  loginWithWeChat,
  clearSession,
  getAccessToken,
  getAuthErrorMessage,
  getCurrentUser,
  getStoredUser,
  login,
  register,
  saveSession,
  updateDisplayName,
  authError,
  storeUpdatedUser,
};
