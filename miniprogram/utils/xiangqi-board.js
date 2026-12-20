const engine = require("./xiangqi-engine");

const names = {
  red: { K: "帅", A: "仕", E: "相", H: "馬", R: "車", C: "炮", P: "兵" },
  black: { K: "将", A: "士", E: "象", H: "馬", R: "車", C: "砲", P: "卒" },
};
const color = step => step % 2 ? "black" : "red";
const index = p => p.row * 9 + p.col;
const encode = move => index(move.from) * 100 + index(move);
const coord = point => ({ col: point % 9, row: Math.floor(point / 9) });

// Keep the stored and transmitted coordinates with red at the bottom, regardless of viewer.
function position(moves, step = moves.length) {
  const board = engine.createInitialXiangqiBoard();
  for (let i = 0; i < step; i++) {
    const from = Math.floor(moves[i] / 100), to = moves[i] % 100;
    if (!board[from] || to < 0 || to >= 90) break;
    board[to] = board[from];
    board[from] = null;
  }
  return board;
}

function legal(board, step) {
  return engine.generateXiangqiLegalMoves(board, color(step)).map(encode);
}

function diagram(g, step, selected = -1, hint = -1) {
  const board = position(g.moves, step);
  const check = engine.isXiangqiInCheck(board, color(step));
  const last = step ? g.moves[step - 1] : -1;
  const from = Math.floor(last / 100), to = last % 100;
  const prior = step ? position(g.moves, step - 1) : null;
  const notation = prior ? engine.getXiangqiMoveNotation(prior, { from: coord(from), ...coord(to) }) : "初始局面";
  const targets = selected < 0 ? [] : legal(board, step);
  const cells = board.map((p, id) => {
    const target = targets.includes(selected * 100 + id);
    const danger = check && p?.type === "K" && p.color === color(step);
    const mark = id === selected ? "picked" : id === hint ? "hint" : target ? "target" :
      id === from ? "origin" : id === to ? "last" : "";
    return { id, mark, danger, side: p?.color || "", glyph: p ? names[p.color][p.type] : "" };
  });
  if (g.me === g.black) cells.reverse();
  const captured = prior?.[to];
  return { cells, selected, hint, step, notation, check, captured: !!captured,
    capturedGlyph: captured ? names[captured.color][captured.type] : "" };
}

module.exports = { color, encode, position, legal, diagram };
