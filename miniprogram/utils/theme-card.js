const { buildThemeChoices, THEME_LABELS } = require("./theme");
const { getFestival } = require("./festivals");
const { getRoleTheme } = require("./role-themes");

const palettes = {
  auto: ["#e8eeff", "#cadbff", "#284991"],
  default: ["#fff4c9", "#ffdfad", "#76420e"],
  winter: ["#dff4ff", "#b8d8ff", "#134d90"],
  "new-year": ["#a8141f", "#ff7042", "#972526"],
};

// The same artwork and short name appear in the preferences row and picker.
function themeCard(id) {
  const [choice] = buildThemeChoices([id]);
  const role = getRoleTheme(id);
  if (role) return {
    ...choice, key: role.key, title: role.name, caption: role.sub,
    light: false, ink: role.light ? role.accent : role.base,
  };
  const festival = getFestival(id);
  const spring = id === "new-year";
  const light = festival ? festival.light : !spring;
  const [start, end, accent] = festival ? festival.colors : palettes[id];
  const name = spring ? "春节" : choice.name;
  const sub = spring ? THEME_LABELS[id] : choice.sub;
  return {
    id, name, sub, src: choice.src || "", light,
    title: festival || spring ? sub : name,
    caption: festival || spring ? name : sub,
    background: `linear-gradient(125deg, ${start}, ${end})`,
    ink: light && festival ? festival.colors[6] : accent,
  };
}

module.exports = { themeCard };
