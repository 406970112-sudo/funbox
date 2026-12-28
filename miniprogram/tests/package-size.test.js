const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { subPackages } = require("../app.json");
const { packOptions } = require("../project.config.json");

const root = path.resolve(__dirname, "..");

test("代码包不再包含好友分包、站内发送和同场资料组件或未读轮询", () => {
  assert.ok(!subPackages.some(pkg => pkg.root === "packages/friends"));
  const retired = /packages\/friends\/|fb-friend-send|fb-coplayers|utils\/(?:friends|friend-cards)\b|\/miniprogram\/friends\b|friendDot|friendUnread|openFriends/;
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const name = file.split(path.sep).join("/");
    if (name.startsWith("tests/") || !/\.(js|json|wxml|wxss)$/.test(name)) continue;
    assert.doesNotMatch(name, retired);
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), "utf8"), retired, name);
  }
});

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

test("管理分包源文件合计不超过 2048 KB，批量给分入口首次展示无需加载素材", t => {
  const admin = path.join(root, "packages/admin");
  let bytes = 0;
  for (const file of fs.readdirSync(admin, { recursive: true })) {
    const stat = fs.statSync(path.join(admin, file));
    if (!stat.isFile() || path.basename(file).startsWith(".")) continue;
    if (file.startsWith("points-batch/")) assert.match(file, /\.(js|json|wxml|wxss|wxs)$/);
    bytes += stat.size;
  }
  t.diagnostic("管理分包源文件合计 " + (bytes / 1024).toFixed(1) + " KB");
  assert.ok(bytes <= 2048 * 1024);
  const read = name => fs.readFileSync(path.join(admin, name), "utf8");
  assert.match(read("users/index.wxss"), /\.batch-entry\s*\{[^}]*background:\s*linear-gradient\(112deg, #fff 45%, #f0f6ff\)/);
  assert.doesNotMatch(read("points-batch/gift.wxml"), /<image|<web-view|<video/);
  assert.doesNotMatch(read("points-batch/gift.wxss"), /url\(|@import/);
});

test("Wi-Fi 预下载仅包含已登记的代码分包，首次打开仍可单独按路由加载", t => {
  const { pages, preloadRule } = require("../app.json");
  const roots = new Set();
  for (const [page, rule] of Object.entries(preloadRule)) {
    assert.ok(pages.includes(page), page);
    assert.equal(rule.network, "wifi");
    for (const name of rule.packages) {
      const pkg = subPackages.find(item => item.root === name);
      assert.ok(pkg?.pages.length, name);
      roots.add(name);
      for (const route of pkg.pages) {
        assert.ok(fs.existsSync(path.join(root, name, route + ".js")), route);
        assert.ok(fs.existsSync(path.join(root, name, route + ".wxml")), route);
      }
    }
  }
  let size = 0;
  for (const name of roots) {
    const dir = path.join(root, name);
    for (const file of fs.readdirSync(dir, { recursive: true })) {
      const stat = fs.statSync(path.join(dir, file));
      if (!stat.isFile() || path.basename(file).startsWith(".")) continue;
      assert.match(file, /\.(js|json|wxml|wxss|wxs)$/);
      size += stat.size;
    }
  }
  t.diagnostic("预下载分包源文件去重合计 " + (size / 1024).toFixed(1) + " KB");
  assert.ok(size > 0 && size <= 2048 * 1024);
});
