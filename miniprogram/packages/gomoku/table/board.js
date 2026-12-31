const { boardHeight } = require("../../../utils/board-view");
const { size, color, winningLine } = require("../match");

// Both grid lines and touch targets use the centres of 15 equal cells.
const axis = Array.from({ length: size }, (_, i) => (i + 0.5) * 100 / size);
const stars = [48, 56, 112, 168, 176];
const cells = Array.from({ length: size * size }, (_, i) => ({
  id: i, file: String.fromCharCode(65 + i % size), star: stars.includes(i), label: String.fromCharCode(65 + i % size) + (Math.floor(i / size) + 1),
}));

function diagram(game, step) {
  const stones = {};
  const moves = game.moves.slice(0, step);
  moves.forEach((point, i) => { stones[point] = { color: color(i), order: i + 1 }; });
  const line = step === game.moves.length && game.reason === "五连" ? winningLine(game) : [];
  let stroke = "";
  if (line.length) {
    // Follow the actual stroke, including a long run completed in the middle.
    line.forEach((point, i) => {
      stones[point].winning = true;
      stones[point].bloomDelay = Math.round(460 * i / (line.length - 1));
    });
    const start = line[0], end = line[line.length - 1];
    const x = start % size, y = Math.floor(start / size);
    const dx = end % size - x, dy = Math.floor(end / size) - y;
    const length = Math.sqrt(dx * dx + dy * dy) * 100 / size;
    stroke = "left:" + axis[x] + "%;top:" + axis[y] + "%;width:" + length +
      "%;transform:rotate(" + Math.atan2(dy, dx) + "rad)";
  }
  return { stones, stroke, last: moves.length ? moves[moves.length - 1] : -1, step };
}

function advance(game, step) {
  const last = game.moves[step - 1];
  return { ["stones." + last]: { color: color(step - 1), order: step }, last, step };
}

function replayStep(game, before, step) {
  if (game.reason === "五连" && Math.max(before, step) === game.moves.length) return diagram(game, step);
  if (before < step) return advance(game, step);
  return { ["stones." + game.moves[step]]: null, last: step ? game.moves[step - 1] : -1, step };
}

function area(info, zoom, game, coords) {
  const width = info.windowWidth - 8;
  const available = boardHeight(info, game, false, { zoom });
  const full = Math.min(width, available);
  const dims = zoom ? { width, height: available, board: Math.max(available, Math.round(width * 1.8)) }
    : { width: full, height: full, board: full };
  // Keep two-digit ranks outside the first column, even on a compact board.
  return { ...dims, inset: coords ? Math.max(18, Math.round(dims.board * 0.034)) : 0 };
}

function focus(area, moves, selected, pan) {
  const cells = selected >= 0 ? [selected] : moves.length ? moves : [112];
  function offset(view, at, previous) {
    const pad = area.inset || 0;
    const step = (area.board - pad * 2) / size;
    const values = cells.map(p => pad + at(p) * step);
    const last = values[values.length - 1];
    if (previous != null && previous + last >= 0 && previous + last + step <= view) {
      // An incoming request can disappear while the board is panned to the edge.
      return Math.max(view - area.board, Math.min(0, previous));
    }
    const start = Math.min(...values), end = Math.max(...values) + step;
    const center = !pan && end - start <= view ? (start + end) / 2 : last + step / 2;
    return Math.max(view - area.board, Math.min(0, Math.round(view / 2 - center)));
  }
  return { x: offset(area.width, p => p % size, pan && pan.x), y: offset(area.height, p => Math.floor(p / size), pan && pan.y) };
}
module.exports = { axis, cells, diagram, advance, replayStep, area, focus };
