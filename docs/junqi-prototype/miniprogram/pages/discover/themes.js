// 沿用现有主题颜色，不写入账号偏好或主题权益。
const { FESTIVALS } = require("./festivals");
const { LULU_THEMES } = require("./lulu-themes");
const { ROLE_THEMES, NARUTO_THEMES, SEA_THEMES, JUJUTSU_THEMES } = require("./role-themes");
const choices = [
  { id: "auto", name: "跟随系统" },
  { id: "default", name: "默认晴日", light: true, base: "#f5f7fa" },
  { id: "winter", name: "冬日初雪", light: true, base: "#d7e7fb" },
  { id: "new-year", name: "喜羊迎春", light: false, base: "#c62219" },
  ...FESTIVALS, ...LULU_THEMES, ...ROLE_THEMES, ...NARUTO_THEMES, ...SEA_THEMES, ...JUJUTSU_THEMES,
];
const labels = choices.map(t => t.title ? t.title + " · " + t.name : t.name);

function themeData(index) {
  const selected = choices[index] || choices[0];
  // 独立样稿中模拟的系统默认主题为「默认晴日」。
  const theme = selected.id === "auto" ? choices[1] : selected;
  const role = theme.id.startsWith("role-"), isLulu = theme.id.startsWith("lulu-");
  return {
    themeIndex: index, themeName: labels[index], themeClass: "theme-" + theme.id,
    roleStyle: role ? theme.style : "", festivalStyle: theme.colors ? theme.style : "",
    isWinter: theme.id === "winter", isLulu, isSea: !!theme.sea, isNinja: !!theme.naruto,
    tint: theme.colors ? theme.colors[0] : theme.base, light: theme.light,
    badge: theme.title || (role || isLulu ? theme.name : ""),
  };
}

module.exports = { labels, themeData };
