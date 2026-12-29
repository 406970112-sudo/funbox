// 从仓库根目录运行 node docs/junqi-prototype/tests/media.cjs（Node.js 18+）。
// 对照样稿首启清单与两个线上域名。所有响应只在内存中核验，绝不写入小程序包。
const { readdirSync, readFileSync } = require("node:fs");
const { join, extname } = require("node:path");
const { createHash } = require("node:crypto");
const { ASSET_BASE_URL } = require("../miniprogram/config/index");
const seed = require("../miniprogram/config/asset-seed");
const { assetUrl } = require("../miniprogram/utils/online-assets");
const { ids, item } = require("../miniprogram/social/props");

function collectKeys() {
  const keys = new Set();
  // 固定键从 WXML 和 JS 提取。忽略首启大清单中其他业务的音画资源。
  function scan(dir) {
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, file.name);
      if (file.isDirectory()) scan(path);
      else if (file.name !== "asset-seed.js" && /\.(js|wxml|wxss)$/.test(file.name)) {
        const text = readFileSync(path, "utf8");
        for (const match of text.matchAll(/["']([\w-]+\/[\w.-]+\.(?:png|jpg|mp3))["']/g)) keys.add(match[1]);
        // 主题纹理在 WXSS 中直接使用带版本的线上地址。
        for (const [, url] of text.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
          const key = url.slice(ASSET_BASE_URL.length + 1).replace(/\.[a-f0-9]{40}\./, ".");
          if (!seed[key] || url !== assetUrl(key)) throw Error(path + " 样式图片地址不匹配 " + url);
          keys.add(key);
        }
      }
    }
  }
  scan(join(__dirname, "../miniprogram"));

  // 运行时按角色、标签、棋局事件、道具编号拼接的键。
  for (const name of ["panda", "fox", "cat"]) keys.add("avatars/" + name + ".jpg");
  for (const tab of ["home", "discover", "profile"]) {
    keys.add("icons/tab-" + tab + ".png");
    keys.add("icons/tab-" + tab + "-active.png");
  }
  for (const cue of ["draw", "hint", "loss", "move", "on", "pick", "start", "tick", "undo", "win"]) {
    keys.add("gomoku/" + cue + ".mp3");
  }
  for (const key of ["gomoku/maple.jpg", "xiangqi/capture.mp3", "xiangqi/check.mp3", "xiangqi/cup.png"]) {
    keys.add(key);
  }
  for (const id of ids) keys.add("table-props/" + item(id).src + ".png");
  for (const effect of ["throw", ...ids.slice(0, 8)]) keys.add("table-props/sfx-" + effect + ".mp3");
  return [...keys].sort();
}

const formats = {
  ".png": ["image/png", data => data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
    data.subarray(12, 16).toString() === "IHDR" && data.subarray(-8, -4).toString() === "IEND"],
  ".jpg": ["image/jpeg", data => data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9],
  ".mp3": ["audio/mpeg", data => data.subarray(0, 3).toString() === "ID3" ||
    (data[0] === 255 && (data[1] & 0xe0) === 0xe0)],
};

async function get(url, expected) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000), cache: "no-store" });
      const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (response.status !== 200 || type !== expected) {
        await response.body?.cancel();
        throw new Error("收到 HTTP " + response.status + " " + type + "，预期 " + expected);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (err) {
      if (attempt >= 3 || !(err.name === "TimeoutError" || err.cause?.code)) throw err;
    }
  }
}

async function verify(base, keys) {
  const manifest = await get(base + "/manifest.json?t=" + Date.now(), "application/json");
  const { files } = JSON.parse(manifest);
  const pending = keys.slice();
  const errors = [];
  let bytes = 0;
  async function worker() {
    while (pending.length) {
      const key = pending.shift();
      try {
        const hash = seed[key];
        if (!/^[a-f0-9]{40}$/.test(hash)) throw Error("首启清单缺少有效摘要");
        if (files?.[key] !== hash) throw Error("线上清单缺失或与首启摘要不符");
        const [mime, valid] = formats[extname(key)];
        const url = assetUrl(key).replace(ASSET_BASE_URL, base);
        const data = await get(url, mime);
        if (data.length < 16 || !valid(data)) throw Error("文件头或文件尾不符合格式");
        if (createHash("sha1").update(data).digest("hex") !== hash) throw Error("响应内容摘要不符");
        bytes += data.length;
      } catch (error) {
        errors.push(key + " " + error.message);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(base, "核验通过 " + (keys.length - errors.length) + "/" + keys.length + " 项，共 " + bytes + " 字节");
  if (errors.length) throw Error(errors.sort().join("\n"));
}

if (require.main === module) {
  const keys = collectKeys();
  const bases = new Set([ASSET_BASE_URL, ASSET_BASE_URL.replace("https://xwhub.cn/", "https://www.xwhub.cn/")]);
  (async () => {
    for (const base of bases) {
      try { await verify(base, keys); }
      catch (err) { console.error(base, err.message); process.exitCode = 1; }
    }
  })();
}
module.exports = { collectKeys, verify };
