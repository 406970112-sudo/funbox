const rules = require("./xiangqi-rules");
const { square, XIANGQI_LABELS: names } = rules;
const color = step => step % 2 ? "black" : "red";
const encode = move => square(move.from) * 100 + square(move);
const coord = point => ({ col: point % 9, row: Math.floor(point / 9) });
const glyph = piece => piece ? names[piece.color][piece.type] : "";
const value = { R: 9, C: 4.5, H: 4, E: 2, A: 2, P: 1, K: 0 };

// The page owns the moves array. Keep read-only frames off page data and
// reuse the common prefix on takeback, replay and same-length variations.
const cache = new WeakMap();
function replay(moves, step) {
  let frames = cache.get(moves);
  if (!frames) {
    frames = [{
      board: rules.createInitialXiangqiBoard(), notation: "初始局面",
      capturedGlyph: "", eaten: ["", ""], balance: 0,
    }];
    cache.set(moves, frames);
  }
  let i = 0;
  while (i < moves.length && i + 1 < frames.length && frames[i + 1].point === moves[i]) i++;
  frames.length = i + 1;
  for (; i < step; i++) {
    const previous = frames[i], point = moves[i];
    const from = Math.floor(point / 100), to = point % 100;
    if (!Number.isInteger(point) || !previous.board[from] || to < 0 || to >= 90) break;
    const move = { from: coord(from), ...coord(to) };
    const captured = previous.board[to];
    const eaten = previous.eaten.slice();
    eaten[i % 2] += glyph(captured);
    const balance = previous.balance + (captured ? value[captured.type] * (i % 2 ? -1 : 1) : 0);
    frames.push({
      point, board: rules.applyXiangqiMove(previous.board, move),
      notation: rules.getXiangqiMoveNotation(previous.board, move),
      capturedGlyph: glyph(captured), eaten, balance,
    });
  }
  return frames;
}

function frameAt(moves, step) {
  const frames = replay(moves, step);
  return frames[Math.min(step, frames.length - 1)];
}

function position(moves, step = moves.length) {
  return frameAt(moves, step).board;
}

function notations(moves) {
  return replay(moves, moves.length).slice(1).map(frame => frame.notation);
}

function legal(board, step) {
  return rules.generateXiangqiLegalMoves(board, color(step)).map(encode);
}

function legalFrom(board, fromId, step) {
  if (!Number.isInteger(fromId) || board[fromId]?.color !== color(step)) return [];
  return rules.generateXiangqiLegalMoves(board, color(step), { fromId }).map(encode);
}

function marks(moves, step, selected, hint) {
  const point = step ? moves[step - 1] : -1;
  const from = Math.floor(point / 100), to = point % 100;
  const targets = selected < 0 ? [] : legalFrom(position(moves, step), selected, step);
  return id => id === selected ? "picked" : id === hint ? "hint" :
    targets.includes(selected * 100 + id) ? "target" : id === from ? "origin" : id === to ? "last" : "";
}

function selection(g, cells, selected = -1, hint = -1) {
  const mark = marks(g.moves, g.moves.length, selected, hint);
  const patch = { selected, hint };
  cells.forEach((cell, index) => {
    const next = mark(cell.id);
    if (next !== cell.mark) patch["cells[" + index + "].mark"] = next;
  });
  return patch;
}

function diagram(g, step, selected = -1, hint = -1) {
  const { board, notation, capturedGlyph, eaten, balance } = frameAt(g.moves, step);
  const check = rules.isXiangqiInCheck(board, color(step));
  const mark = marks(g.moves, step, selected, hint);
  const cells = board.map((p, id) => {
    const danger = check && p?.type === "K" && p.color === color(step);
    return { id, mark: mark(id), danger, side: p?.color || "", glyph: glyph(p) };
  });
  const flip = g.me === g.black;
  if (flip) cells.reverse();
  const material = [balance, -balance || 0];
  return {
    cells, selected, hint, step, notation, check, captured: !!capturedGlyph, capturedGlyph,
    eaten: flip ? eaten.slice().reverse() : eaten.slice(), material: flip ? material.reverse() : material,
  };
}

module.exports = { color, encode, position, legal, legalFrom, diagram, selection, notations };
