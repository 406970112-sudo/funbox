const LULU_THEMES = [
  ["citrus", "橘子温泉", "一起泡个汤", "#ffe5bc", "#fff6e7", "#b74603", "#361e12"],
  ["sakura", "樱花野餐", "去春天走走", "#ffdfeb", "#fff2f4", "#b63761", "#472034"],
  ["dream", "星夜好梦", "枕着星星睡", "#252946", "#222940", "#ffcf7c", "#fff9ef"],
  ["surf", "噜噜冲浪", "一起去赶海", "#c6f3f6", "#eefafa", "#007881", "#103645"],
  ["sweet", "噜妹甜铺", "草莓下午茶", "#ffd8d2", "#fff5ec", "#c4344a", "#54272c"],
].map(([scene, name, sub, base, paper, accent, ink]) => ({
  id: "lulu-" + scene, name, sub, scene, base, paper, accent, ink,
  light: scene !== "dream",
  solo: scene === "surf" || scene === "sweet",
  icon: "lulu/icon-" + scene + ".png",
  cover: "lulu/cover-" + scene + ".png",
  backdrop: "lulu/bg-" + scene + ".jpg",
}));

function getLuluTheme(id) {
  return LULU_THEMES.find(theme => theme.id === id);
}

module.exports = { LULU_THEMES, getLuluTheme };
