// Positions are relative to .xq-grid. Its height and width have different
// insets, so use the on-screen aspect ratio when rotating a diagonal move.
function trace(from, to, flip, width) {
  const valid = id => Number.isInteger(id) && id >= 0 && id < 90;
  if (!valid(from) || !valid(to) || from === to) return "";
  const start = flip ? 89 - from : from;
  const end = flip ? 89 - to : to;
  const x = start % 9 / 8, y = Math.floor(start / 9) / 9;
  const aspect = width > 0 ? Math.round(width * 1.065) / width : 1.065;
  const dx = end % 9 / 8 - x;
  const dy = (Math.floor(end / 9) / 9 - y) * aspect * 0.876 / 0.86;
  const pct = value => Number((value * 100).toFixed(5)) + "%";
  const angle = Number((Math.atan2(dy, dx) * 180 / Math.PI).toFixed(5));
  return `left:${pct(x)};top:${pct(y)};width:${pct(Math.hypot(dx, dy))};--xq-angle:${angle}deg`;
}

function tracePatch(g, step, width) {
  const point = g.moves[step - 1];
  const lastTrace = Number.isInteger(point)
    ? trace(Math.floor(point / 100), point % 100, g.me === g.black, width) : "";
  return { lastTrace };
}

module.exports = { trace, tracePatch };
