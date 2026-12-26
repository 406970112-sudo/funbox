const { request } = require("./request");
const { assetUrl } = require("./online-assets");

function createLibrary(kind) {
  if (!["books", "movies", "shorts"].includes(kind)) throw new Error("未知内容类型");
  const base = "/miniprogram/media/" + kind;
  async function get(path, data, method = "GET") {
    try {
      return await request({ path: base + path, data, method, auth: true });
    } catch (error) {
      if (error.code === "mini_feature_restricted") throw new Error("当前账号暂时无法使用此功能");
      if (error.code === "mini_feature_maintenance") throw new Error("功能维护中，请稍后重试");
      if (error.isNetworkError) throw new Error("网络连接失败，请检查网络并重试");
      throw error;
    }
  }

  return {
    async list({ page = 1, keyword = "", category = "" } = {}) {
      const result = await get("", { page, keyword: keyword.trim(), category });
      if (!Array.isArray(result?.items)) throw new Error("列表加载失败，请重试");
      return result;
    },
    async detail(id) {
      const item = await get("/" + encodeURIComponent(id));
      if (item?.id !== String(id) || !Array.isArray(item.episodes)) throw new Error("目录加载失败，请重试");
      return item;
    },
    async play(id, episode) {
      const result = await get("/" + encodeURIComponent(id) + "/play/" + encodeURIComponent(episode), {}, "POST");
      const key = result?.key;
      const url = typeof key === "string" && key.startsWith("library/streams/") && assetUrl(key);
      if (!url) throw new Error("暂时无法播放，请重试");
      return { url };
    },
  };
}

module.exports = { createLibrary };
