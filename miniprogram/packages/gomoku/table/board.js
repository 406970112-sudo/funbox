const { size, color, winningLine } = require("../match");

// Both grid lines and touch targets use the centres of 15 equal cells.
const axis = Array.from({ length: size }, (_, i) => (i + 0.5) * 100 / size);
const stars = [48, 56, 112, 168, 176];
const cells = Array.from({ length: size * size }, (_, i) => ({
  id: i, star: stars.includes(i), label: String.fromCharCode(65 + i % size) + (Math.floor(i / size) + 1),
}));

function diagram(game, step) {
  const stones = {};
  const moves = game.moves.slice(0, step);
  moves.forEach((point, i) => { stones[point] = { color: color(i), order: i + 1 }; });
  const line = step === game.moves.length && game.reason === "五连" ? winningLine(game) : [];
  let stroke = "";
  if (line.length) {
    const start = line[0], end = line[line.length - 1];
    const x = start % size, y = Math.floor(start / size);
    const dx = end % size - x, dy = Math.floor(end / size) - y;
    const length = Math.sqrt(dx * dx + dy * dy) * 100 / size;
    stroke = "left:" + axis[x] + "%;top:" + axis[y] + "%;width:" + length +
      "%;transform:rotate(" + Math.atan2(dy, dx) + "rad)";
  }
  return { stones, stroke, last: moves.length ? moves[moves.length - 1] : -1, step };
}

function area(info, zoom, result) {
  const width = info.windowWidth - 8;
  const safe = info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0;
  const available = Math.max(160, info.windowHeight - Math.max(10, safe) - (result ? 185 : 136));
  const full = Math.min(width, available);
  return zoom ? { width, height: available, board: Math.max(available, Math.round(width * 1.8)) }
    : { width: full, height: full, board: full };
}

function focus(area, moves, selected, pan) {
  const cells = selected >= 0 ? [selected] : moves.length ? moves : [112];
  function offset(view, at, previous) {
    const step = area.board / size;
    const values = cells.map(p => at(p) * step);
    const last = values[values.length - 1];
    if (previous != null && previous + last >= 0 && previous + last + step <= view) return previous;
    const start = Math.min(...values), end = Math.max(...values) + step;
    const center = !pan && end - start <= view ? (start + end) / 2 : last + step / 2;
    return Math.max(view - area.board, Math.min(0, Math.round(view / 2 - center)));
  }
  return { x: offset(area.width, p => p % size, pan && pan.x), y: offset(area.height, p => Math.floor(p / size), pan && pan.y) };
}
module.exports = { axis, cells, diagram, area, focus };
