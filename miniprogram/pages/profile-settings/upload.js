const { request, uploadFile } = require("../../utils/request");
const { authError, getAccessToken, getStoredUser, storeUpdatedUser } = require("../../utils/auth");
const { resolveAvatarUrl } = require("../../utils/profile-avatar");

// wx.request accepts an ArrayBuffer. Only the multipart framing is ASCII.
function avatarMultipart(data, boundary) {
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="avatar"\r\nContent-Type: application/octet-stream\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const body = new Uint8Array(head.length + data.byteLength + tail.length);
  for (let i = 0; i < head.length; i++) body[i] = head.charCodeAt(i);
  body.set(new Uint8Array(data), head.length);
  for (let i = 0; i < tail.length; i++) body[head.length + data.byteLength + i] = tail.charCodeAt(i);
  return body.buffer;
}

async function uploadAvatar(filePath, { presetId = "" } = {}) {
  const token = getAccessToken();
  const previousUrl = resolveAvatarUrl(getStoredUser()?.avatarUrl);
  const path = "/users/me/avatar";
  const response = await uploadFile({ path, filePath, name: "avatar", bearerToken: token }).catch(async error => {
    // WeChat checks uploadFile and request domains separately. Never replay an ambiguous failure.
    if (!error.isDomainBlocked || !wx.getFileSystemManager) throw error;
    const { data } = await new Promise((resolve, reject) => {
      wx.getFileSystemManager().readFile({
        filePath,
        success: resolve,
        fail: () => reject(new Error("无法读取头像，请重新选择图片。")),
      });
    });
    if (!token || getAccessToken() !== token) throw authError("session_changed");
    const boundary = "FunBoxAvatar" + Date.now() + Math.random().toString(36).slice(2);
    return request({
      path,
      method: "POST",
      bearerToken: token,
      header: { "content-type": `multipart/form-data; boundary=${boundary}` },
      data: avatarMultipart(data, boundary),
    });
  });
  // The server generates a new filename for every upload, even for the same JPEG.
  const url = resolveAvatarUrl(response?.user?.avatarUrl);
  if (!url || url === previousUrl) {
    throw new Error("未获取到新头像，请重新进入个人资料确认。");
  }
  return storeUpdatedUser(response, token, { filePath, presetId });
}

module.exports = { uploadAvatar };
