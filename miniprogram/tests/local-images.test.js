const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { packOptions } = require("../project.config.json");
const { ASSET_BASE_URL } = require("../config");
const seed = require("../config/asset-seed");

const root = path.resolve(__dirname, "..");
// Deliberately scan ignored folders and tests too. The whitelist also catches
// assets with unfamiliar extensions, archives and symlinks to outside media.
const files = fs.readdirSync(root, { recursive: true })
  .map(file => file.split(path.sep).join("/"))
  .filter(file => !fs.lstatSync(path.join(root, file)).isDirectory() && path.basename(file) !== ".DS_Store");

test("主包、分包、测试及打包忽略目录只保存源码、配置、文档和许可证", () => {
  assert.deepEqual(packOptions.include, []);
  const invalid = files.filter(file => {
    const location = path.join(root, file);
    if (fs.lstatSync(location).isSymbolicLink()) return true;
    if (!/\.(?:[cm]?js|ts|json|wxml|wxss|wxs|md)$|(?:^|\/)LICENSE(?:\.txt)?$/i.test(file)) return true;
    return fs.readFileSync(location).includes(0);
  });
  assert.deepEqual(invalid, [], "请将原始素材移至 frontend/assets 并接入网站构建");
});

function embeddedMedia(text) {
  // Allow the upload protocol to construct a data URL from user-supplied
  // bytes at runtime. Only a literal payload constitutes embedded media.
  return /data:\s*(?:image|audio|video|font|application)\/[\w.+-]+(?:;[^,"'\s)]*)?,\s*[^"'\s)\x60]/i.test(text)
    || /(?:<|%3c)svg(?:\s|%20|>)/i.test(text)
    || /(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|PHN2Zy|SUQz)[\w+/]{48,}/.test(text)
    || /(?:Uint8(?:Clamped)?Array\s*\(|Buffer\.from\s*\()\s*\[\s*(?:0x[\da-f]+|\d+)\s*[,\]]/i.test(text)
    || /\[\s*(?:0x89|137)\s*,\s*(?:0x50|80)\s*,\s*(?:0x4e|78)\s*,\s*(?:0x47|71)\s*,|\[\s*(?:0xff|255)\s*,\s*(?:0xd8|216)\s*,\s*(?:0xff|255)\s*,/i.test(text);
}

test("禁止内联媒体、包内素材路径和未登记的图片键或背景网址", () => {
  for (const file of files) {
    const code = fs.readFileSync(path.join(root, file), "utf8");
    assert.equal(embeddedMedia(code), false, file);
    if (file.startsWith("tests/") || file.endsWith(".md")) continue;
    assert.doesNotMatch(code, /(?:["'\x60]|\/)assets\/|["'\x60](?:\.{1,2}\/|\/packages\/)[^"'\x60\s]*\.(?:png|jpe?g|svg|webp|gif|mp3|wav|mp4|woff2?|ttf)\b/i, file);
    if (file.endsWith(".wxss")) {
      for (const [, url] of code.matchAll(/\burl\(\s*["']?([^"'\s)]+)["']?\s*\)/gi)) {
        assert.ok(url.startsWith(ASSET_BASE_URL + "/"), file + " " + url);
        const [, name, digest, ext] = /^([\w-]+\/[\w-]+)\.([a-f0-9]{40})\.(png|jpg)$/.exec(url.slice(ASSET_BASE_URL.length + 1)) || [];
        assert.ok(digest && seed[name + "." + ext] === digest, file + " " + url);
      }
    }
    if (!file.endsWith(".wxml")) continue;
    for (const [, tag, attr, value] of code.matchAll(/<(fb-asset|image|audio|video|cover-image)\b[^>]*?\s(src|poster)=["']([^"']+)["']/g)) {
      if (value.includes("{{")) continue;
      assert.ok(tag === "fb-asset" && seed[value], file + " " + attr + "=" + value);
    }
    for (const [, key] of code.matchAll(/\bfallback="([^"{}]+)"/g)) assert.ok(seed[key], file + " " + key);
  }
});

test("系统默认图和失败替代图不能写死人物头像，也不能通过旧图标引用同一图片", () => {
  const { avatarGroups, systemAvatarIds } = require("../utils/avatar-presets");
  const portraits = new Set(avatarGroups.filter(g => ["男生", "女生"].includes(g.label))
    .flatMap(g => g.items.map(item => seed["avatars/" + item.id + ".jpg"])));
  const keys = new Set(systemAvatarIds().map(id => "avatars/" + id + ".jpg"));
  for (const key of keys) assert.ok(seed[key] && !portraits.has(seed[key]), key);
  for (const file of files) {
    if (file.startsWith("tests/") || file === "config/asset-seed.js" || !/\.(?:js|wxs|wxml|wxss)$/.test(file)) continue;
    const code = fs.readFileSync(path.join(root, file), "utf8");
    for (const [key] of code.matchAll(/[\w-]+\/[\w-]+\.jpg/g)) {
      assert.ok(!portraits.has(seed[key]), file + " " + key);
      if (key.startsWith("avatars/")) assert.ok(keys.has(key), file + " " + key);
    }
  }
});

test("拦截不同编码的内联素材，允许处理运行时用户上传", () => {
  for (const kind of ["image/svg+xml,", "audio/mpeg;base64,", "image/png;base64,", "font/woff2;base64,"]) {
    assert.ok(embeddedMedia("data:" + kind + "payload"));
  }
  assert.ok(embeddedMedia("new Uint8Array(" + "[137,80,78,71])"));
  assert.ok(embeddedMedia("<" + "svg viewBox="));
  assert.ok(!embeddedMedia('"data:image/" + mime + ";base64," + data'));
});
