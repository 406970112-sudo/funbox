// 更新原型目录与地址快照，无需启动小程序或访问用户账号。
const fs = require("node:fs");
const path = require("node:path");
const { themeCard } = require("../../miniprogram/utils/theme-card");
const { FESTIVALS } = require("../../miniprogram/utils/festivals");
const { ROLE_THEMES } = require("../../miniprogram/utils/role-themes");
const { assetUrl } = require("../../miniprogram/utils/online-assets");
const ids = ["new-year", ...[...FESTIVALS, ...ROLE_THEMES].map(item => item.id)];
const items = ids.map(id => {
  const { title, caption, price, isRole } = themeCard(id);
  return { id, title, caption, group: isRole ? "鬼灭之刃" : "节日主题", price };
});
const keys = [
  "brand/funbox-logo.png", "avatars/cat.jpg", "illustrations/feedback-entry.png",
  "workbench/feedback.png", "workbench/users.png", "table-props/admin-icon.png",
  "points/bags.png", "workbench/features.png", "workbench/theme.png",
  "workbench/templates.png", "icons/wechat.png", "points/coin.png",
  ...ids.map(id => "theme-covers/" + id + ".jpg"),
  ...ROLE_THEMES.map(item => "role-covers/" + item.id + ".jpg")
];
const urls = Object.fromEntries(keys.map(key => {
  const url = assetUrl(key);
  if (!url.startsWith("https://xwhub.cn/miniprogram/")) throw new Error(key);
  return [key, url];
}));
const source = "// 由 sync.cjs 生成。仅含主题信息和线上地址。\n" +
  "window.themeCatalog = [\n  " + items.map(item => JSON.stringify(item)).join(",\n  ") + "\n];\n" +
  "window.mediaUrls = " + JSON.stringify(urls, null, 2) + ";\n";
fs.writeFileSync(path.join(__dirname, "catalog.js"), source);
