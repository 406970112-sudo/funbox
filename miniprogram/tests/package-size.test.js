const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { subPackages } = require("../app.json");
const { packOptions } = require("../project.config.json");

const root = path.resolve(__dirname, "..");

test("在线牌桌素材不能放回小程序目录，即使配置了忽略规则", () => {
  assert.ok(!fs.existsSync(path.join(root, "assets/three-card")));
});

test("主包未压缩源文件合计不超过 2048 KB", t => {
  // 源文件统计只用于提前预警。上传前还要用开发者工具核对实际包内容。
  let bytes = 0;
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const name = file.split(path.sep).join("/");
    if (name.startsWith(".") || name.includes("/.") || /^project(\.private)?\.config\.json$/.test(name)) continue;
    if (subPackages.some(pkg => name.startsWith(pkg.root + "/"))) continue;
    if (packOptions.ignore.some(rule => rule.value === name ||
      (rule.type === "folder" && name.startsWith(rule.value + "/")))) continue;
    const stat = fs.statSync(path.join(root, file));
    if (stat.isFile()) bytes += stat.size;
  }
  const size = (bytes / 1024).toFixed(1) + " KB";
  t.diagnostic("主包源文件合计 " + size);
  assert.ok(bytes <= 2048 * 1024, "主包源文件超出预算，当前 " + size);
});
