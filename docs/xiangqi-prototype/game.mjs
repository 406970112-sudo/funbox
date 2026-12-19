import {
  applyXiangqiMove, createInitialXiangqiBoard, generateXiangqiPseudoMoves, getXiangqiKing,
} from '../../frontend/features/games/xiangqi-engine.ts';

// The review copy stores each ply as two 0..89 intersection indices.
export const other = side => side === 'red' ? 'black' : 'red';
export const colorName = side => side === 'red' ? '红' : '黑';
export const turnAt = n => n % 2 ? 'black' : 'red';
const point = i => ({ col: i % 9, row: Math.floor(i / 9) });
const square = p => p.row * 9 + p.col;
export const symbols = {
  red: { R:'車', H:'馬', E:'相', A:'仕', K:'帥', C:'炮', P:'兵' },
  black: { R:'車', H:'馬', E:'象', A:'士', K:'将', C:'炮', P:'卒' },
};
export const glyphOf = p => symbols[p.color][p.type];
export const initial = createInitialXiangqiBoard;
export const after = (board, [from, to]) =>
  applyXiangqiMove(board, { from: point(from), ...point(to) });

/** Use the attacker's own move generator so blockers, horse legs and river
 * direction are checked from its origin. Flying generals are the exception. */
export function checked(board, side) {
  const king = getXiangqiKing(board, side);
  if (!king) return true;
  const k = square(king);
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.color === side) continue;
    const dx = Math.abs(i % 9 - king.col);
    const dy = Math.abs(Math.floor(i / 9) - king.row);
    if (p.type === 'K' && !dx) {
      let j = Math.min(i, k) + 9;
      while (j < Math.max(i, k) && !board[j]) j += 9;
      if (j === Math.max(i, k)) return true;
    }
    // Advisors and elephants cannot reach the opposite palace.
    if (p.type === 'R' || p.type === 'C') {
      if (dx && dy) continue;
    } else if (p.type === 'H') {
      if (dx * dy !== 2) continue;
    } else if (p.type !== 'P' || dx + dy !== 1) continue;
    if (generateXiangqiPseudoMoves(board, point(i)).some(m => square(m) === k)) return true;
  }
  return false;
}

export function legal(board, side) {
  const moves = [];
  board.forEach((piece, i) => {
    if (piece?.color !== side) return;
    for (const m of generateXiangqiPseudoMoves(board, point(i))) {
      if (!checked(applyXiangqiMove(board, m), side)) moves.push([i, square(m)]);
    }
  });
  return moves;
}

export function notation(board, [from, to]) {
  const p = board[from];
  const red = p.color === 'red';
  const number = n => red ? '零一二三四五六七八九'[n] : String(n);
  const file = i => number(red ? 9 - i % 9 : i % 9 + 1);
  const same = board.flatMap((otherPiece, i) =>
    otherPiece?.color === p.color && otherPiece.type === p.type && i % 9 === from % 9 ? [i] : []);
  if (!red) same.reverse();
  const name = glyphOf(p);
  const origin = same.length === 1 ? name + file(from)
    : (same.length === 2 ? '前后' : same.length === 3 ? '前中后' : '一二三四五')[same.indexOf(from)] + name;
  const delta = (point(from).row - point(to).row) * (red ? 1 : -1);
  const direction = delta > 0 ? '进' : delta < 0 ? '退' : '平';
  return origin + direction + (from % 9 === to % 9 ? number(Math.abs(delta)) : file(to));
}

// Shallow, bounded search for the UI. Prioritize forcing replies and never
// suggest a move that leaves the moving player's own general in check.
const points = { R:900, H:400, E:200, A:200, K:100000, C:450, P:100 };
function priority(board, [from, to]) {
  const p = board[from];
  const gain = board[to] ? points[board[to].type] : 0;
  let score = gain + (Math.abs(from % 9 - 4) - Math.abs(to % 9 - 4)) * 2;
  if (p.type === 'P') score += from % 9 === to % 9 ? 9 : 0;
  if (p.type === 'H' && (from < 9 || from >= 81)) score += 18;
  return score;
}

export function recommend(board, side, level = 'medium', random = Math.random) {
  const candidates = legal(board, side);
  if (level === 'easy') return candidates[Math.floor(random() * candidates.length)];
  let best = -Infinity, choice;
  for (const move of candidates) {
    const next = after(board, move);
    const replies = legal(next, other(side));
    if (!replies.length) return move;
    let risk = 0;
    for (const reply of replies) {
      let loss = priority(next, reply);
      if (level === 'hard' && next[reply[1]]) {
        const result = after(next, reply);
        const counter = legal(result, side);
        if (!counter.length) loss = 100000;
        else if (counter.some(m => m[1] === reply[1])) loss -= points[next[reply[0]].type];
      }
      risk = Math.max(loss, risk);
    }
    const score = priority(board, move) + (checked(next, other(side)) ? 20 : 0)
      - risk * (level === 'hard' ? 1 : .84) + random() * (level === 'hard' ? 3 : 16);
    if (score > best) { choice = move; best = score; }
  }
  return choice;
}

export function trajectory(moves) {
  const frames = [initial()];
  for (const move of moves) frames.push(after(frames.at(-1), move));
  return frames;
}
