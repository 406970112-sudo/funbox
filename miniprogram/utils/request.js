const {
  API_BASE_URL,
  REQUEST_TIMEOUT,
  ACCESS_TOKEN_STORAGE_KEY,
} = require("../config/index");
const { featureHeaders } = require("./feature-version");

function buildUrl(path) {
  return `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function getErrorMessage(response) {
  const body = response && response.data;
  if (body && (body.detail || body.error || body.message)) {
    return body.detail || body.error || body.message;
  }
  return `请求失败（HTTP ${response.statusCode}）`;
}

function parseResponseData(data) {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch (error) {
    return data;
  }
}

function responseError(response) {
  const body = parseResponseData(response.data);
  const parsed = { ...response, data: body };
  const error = new Error(getErrorMessage(parsed));
  error.statusCode = parsed.statusCode;
  error.response = parsed;
  error.code = body && body.error ? body.error : "";
  return error;
}

function networkError(error, fallback) {
  const message = error && error.errMsg;
  if (!/url not in domain list|domain not configured/i.test(message)) return new Error(message || fallback);
  const blocked = new Error("微信未允许访问服务域名，请联系管理员检查小程序域名配置。");
  blocked.isDomainBlocked = true;
  return blocked;
}

function request({ path, method = "GET", data, auth = false, bearerToken = "", header = {}, onTask }) {
  return new Promise((resolve, reject) => {
    const token = bearerToken || (auth ? wx.getStorageSync(ACCESS_TOKEN_STORAGE_KEY) : "");
    const requestHeader = {
      "content-type": "application/json",
      ...header,
      ...featureHeaders(),
    };

    if (token) {
      requestHeader.Authorization = `Bearer ${token}`;
    }

    const task = wx.request({
      url: buildUrl(path),
      method,
      data,
      header: requestHeader,
      timeout: REQUEST_TIMEOUT,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data);
          return;
        }

        reject(responseError(response));
      },
      fail(error) {
        const requestError = networkError(error, "网络请求失败，请稍后重试");
        requestError.isNetworkError = true;
        requestError.code = /timed?[\s_-]*out/i.test(requestError.message) ? "request_timeout" : "request_network_failed";
        reject(requestError);
      },
    });
    if (onTask) onTask(task);
  });
}

function uploadFile({
  path,
  filePath,
  name = "file",
  formData = {},
  auth = false,
  bearerToken = "",
  header = {},
}) {
  return new Promise((resolve, reject) => {
    const token = bearerToken || (auth ? wx.getStorageSync(ACCESS_TOKEN_STORAGE_KEY) : "");
    const requestHeader = { ...header, ...featureHeaders() };
    if (token) requestHeader.Authorization = `Bearer ${token}`;

    wx.uploadFile({
      url: buildUrl(path),
      filePath,
      name,
      formData,
      header: requestHeader,
      timeout: REQUEST_TIMEOUT,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(parseResponseData(response.data));
          return;
        }

        reject(responseError(response));
      },
      fail(error) {
        reject(networkError(error, "文件上传失败，请稍后重试"));
      },
    });
  });
}

module.exports = {
  request,
  uploadFile,
};
