const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { packOptions } = require("../project.config.json");

test("小程序包内不再引入未经 iOS 验收的本地 WebP 插画", () => {
  const root = path.join(__dirname, "..");
  const webp = fs.readdirSync(root, { recursive: true }).filter((file) => {
    if (!/\.webp$/i.test(file)) return false;
    const src = file.split(path.sep).join("/");
    return !packOptions.ignore.some(({ value, type }) =>
      src === value || (type === "folder" && src.startsWith(value + "/")));
  });
  assert.deepEqual(webp, [], "请使用 PNG 或 JPEG，并按 docs/miniprogram-ios-images.md 检查首屏");
});
