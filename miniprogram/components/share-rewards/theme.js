const { getLuluTheme } = require("../../utils/lulu-themes");
const { getRoleTheme } = require("../../utils/role-themes");
const { getFestival } = require("../../utils/festivals");

const baseThemes = {
  default: ["#f5f7fa", "#2d5bff", "#72bfff", "#172139"],
  winter: ["#dfebfa", "#2558f5", "#6eaeff", "#13223d"],
  "new-year": ["#fff7ec", "#c3261f", "#f4962d", "#50251e", "#fffefd"],
};
const cache = new Map();
const white = "#ffffff";
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

function mix(a, b, weight) {
  const end = channels(b);
  return "#" + channels(a).map((n, i) =>
    Math.round(n * (1 - weight) + end[i] * weight).toString(16).padStart(2, "0")
  ).join("");
}

function luminance(hex) {
  const [r, g, b] = channels(hex).map(x => x / 255)
    .map(c => c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b + .05;
}

// Use the nearest shade of the theme's own accent that's legible on
// both the illustrated strip and the rules sheet.
function contrast(source, surfaces, target, minimum) {
  const levels = surfaces.map(luminance);
  for (let i = 0; i <= 100; i++) {
    const color = mix(source, target, i / 100);
    const l = luminance(color);
    if (levels.every(bg => Math.max(l, bg) / Math.min(l, bg) >= minimum)) return color;
  }
  return target;
}

function shareSkin(themeClass) {
  let id = (themeClass || "").replace(/^theme-/, "") || "default";
  if (cache.has(id)) return cache.get(id);
  const lulu = getLuluTheme(id);
  const role = getRoleTheme(id);
  const colors = getFestival(id)?.colors;
  if (!lulu && !role && !colors && !Object.prototype.hasOwnProperty.call(baseThemes, id)) id = "default";
  const [base, accent, glow, ink, card = white] = lulu
    ? [lulu.paper, lulu.accent, lulu.base, lulu.ink, lulu.light ? white : "#303956"]
    : role
    ? [role.base, role.accent, role.glow, role.ink, role.card]
    : colors ? [colors[5], colors[2], colors[3], colors[6]] : baseThemes[id];
  const dark = lulu ? !lulu.light : role && !role.light;
  const target = dark ? white : "#050816";
  const cloud = colors ? colors[8] : mix(base, glow, dark ? .2 : .21);
  const start = mix(base, cloud, dark ? .28 : .4);
  const horizon = mix(base, cloud, dark ? .45 : .63);
  const mist = mix(card, accent, dark ? .092 : .062);
  const surfaces = [start, horizon, card, mist, base];
  const foreground = dark ? base : white;
  const action = contrast(accent, [foreground], target, 4.56);
  const vars = {
    base, card, start, horizon, mist, foreground, action,
    finish: mix(base, glow, .35),
    line: mix(card, accent, dark ? .17 : .135),
    text: contrast(ink, surfaces, target, 7),
    muted: contrast(mix(ink, base, .30), surfaces, target, 4.75),
    primary: contrast(accent, surfaces, target, 4.65),
    shine: contrast(mix(action, glow, .45), [foreground], target, 4.56),
    shadow: dark ? "#00000035" : action + "29",
  };
  const style = Object.keys(vars).map(k => "--" + k + ":" + vars[k]).join(";");
  let art = "share-rewards/" + id + ".png";
  if (role?.sea) art = "sea/" + role.key + "-share.png";
  if (role?.jujutsu || role?.naruto) {
    art = role.naruto && dark ? "share-rewards/role-rengoku.png" : "share-rewards/default.png";
  }
  const skin = lulu ? { art: lulu.backdrop, landscape: true, style } : { art, style };
  cache.set(id, skin);
  return skin;
}

module.exports = { shareSkin };
