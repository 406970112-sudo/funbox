// Each pair combines a small recurring detail with an occasional larger accent.
// The track moves across the viewport. The motif has its own local animation.
const THEMES = new Map([
  // id             count   motif, size (rpx), travel time (s), track
  ["christmas",      [20, ["snow",   17, 13, "fall"], ["bell",    22, 19, "fall"]]],
  ["qixi",           [16, ["star",   16, 19, "lift"], ["glide",   24, 14, "across"]]],
  ["lantern",        [14, ["rise",   16, 18, "lift"], ["swim",    24, 16, "across"]]],
  ["halloween",      [14, ["tumble", 16, 15, "fall"], ["flutter", 22, 13, "across"]]],
  ["children",       [16, ["bubble", 17, 13, "lift"], ["rise",    24, 17, "lift"]]],
  ["valentine",      [16, ["petal",  15, 15, "fall"], ["float",   22, 19, "fall"]]],
  ["womens-day",     [14, ["bloom",  17, 19, "lift"], ["flutter", 23, 17, "across"]]],
  ["arbor",          [16, ["dew",    14, 12, "fall"], ["grow",    21, 18, "lift"]]],
  ["mothers-day",    [14, ["pulse",  15, 18, "lift"], ["bloom",   21, 20, "fall"]]],
  ["teachers-day",   [16, ["star",   14, 17, "fall"], ["coast",   24, 14, "across"]]],
  ["double-ninth",   [16, ["tumble", 18, 16, "fall"], ["glide",   25, 17, "across"]]],
  ["new-years-day",  [18, ["tumble", 14, 13, "fall"], ["burst",   26, 16, "lift"]]],
  ["qingming",       [20, ["dew",    15, 10, "fall"], ["glide",   24, 13, "across"]]],
  ["labour",         [14, ["spark",  15, 14, "lift"], ["turn",    19, 22, "lift"]]],
  ["dragon-boat",    [18, ["petal",  20, 14, "fall"], ["splash",  21, 17, "lift"]]],
  ["mid-autumn",     [18, ["petal",  16, 16, "fall"], ["rise",    23, 21, "lift"]]],
  ["national-day",   [16, ["spark",  16, 16, "fall"], ["glide",   25, 16, "across"]]],
]);

function buildWeather(themeId, tab = -1, motion = "full") {
  const theme = THEMES.get(themeId);
  if (!theme || motion === "off") return [];

  const [fullCount, detail, accent] = theme;
  const light = motion === "light";
  const secondary = tab < 0;
  const density = (secondary ? 0.6 : 1) * (light ? 0.45 : 1);
  const count = Math.round(fullCount * density);
  return Array.from({ length: count }, (_, i) => {
    const variant = i % 7 === 2 ? 1 : 0;
    const [motif, size, period, track] = variant ? accent : detail;
    const width = size - (variant ? 0 : i % 5) - (light ? 2 : 0);
    const duration = (period + (i * 3 % 7) - 2) * (light ? 1.5 : 1);
    // Spread the starting positions across both axes before the first frame.
    // Equal-width lanes keep the center populated even in reduced density.
    const x = (i + 0.5) * 100 / count;
    const y = 16 + ((i * 31 + (tab + 1) * 17) % 65);
    const phase = 0.04 + ((i * 0.618 + (tab + 1) * 0.27) % 1) * 0.92;
    const peak = (variant ? 0.37 : 0.46) * (light ? 0.72 : 1) * (secondary ? 0.8 : 1);
    return {
      id: themeId + "-" + i,
      src: "/assets/festivals/weather/" + themeId + "-" + variant + ".png",
      style: [
        track === "across" ? "top:" + y + "%" : "left:" + x.toFixed(2) + "%",
        "--size:" + width + "rpx",
        "--peak:" + peak.toFixed(2),
        "--duration:" + duration.toFixed(2) + "s",
        "--delay:-" + (duration * phase).toFixed(2) + "s",
        "--track:fest-" + track,
        "--motif:fest-" + motif,
        "--tempo:" + ((3.8 + i % 4) * (light ? 1.5 : 1)).toFixed(1) + "s",
      ].join(";"),
    };
  });
}

module.exports = { buildWeather };
