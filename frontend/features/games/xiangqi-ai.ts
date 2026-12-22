import {
  generateXiangqiLegalMoves, getXiangqiKing, isXiangqiInCheck, opponent, square,
  xiangqiHistory, xiangqiPositionKey,
} from './xiangqi-rules.ts';
import type {
  XiangqiBoard, XiangqiColor, XiangqiDifficulty, XiangqiMove, XiangqiPiece, XiangqiPieceType, XiangqiPosition,
} from './xiangqi-rules.ts';

export type XiangqiAiOptions = {
  now?: () => number;
  timeBudgetMs?: number;
  random?: () => number;
};

const WIN_SCORE = 1_000_000;
const MATERIAL: Record<XiangqiPieceType, number> = {
  R: 900,
  H: 400,
  E: 200,
  A: 200,
  K: 100_000,
  C: 450,
  P: 100,
};

// Always from red's perspective. Row 0 is the enemy back rank.
const PIECE_SQUARE: Record<XiangqiPieceType, number[]> = {
  R: [
    0, 12, 20, 24, 26, 24, 20, 12, 0,
    12, 20, 24, 30, 32, 30, 24, 20, 12,
    8, 12, 16, 20, 22, 20, 16, 12, 8,
    4, 8, 12, 16, 18, 16, 12, 8, 4,
    0, 4, 8, 12, 14, 12, 8, 4, 0,
    0, 4, 8, 12, 14, 12, 8, 4, 0,
    4, 8, 12, 16, 18, 16, 12, 8, 4,
    8, 12, 16, 20, 22, 20, 16, 12, 8,
    12, 20, 24, 30, 32, 30, 24, 20, 12,
    0, 12, 20, 24, 26, 24, 20, 12, 0,
  ],
  H: [
    0, 2, 4, 4, 4, 4, 4, 2, 0,
    2, 6, 8, 10, 10, 10, 8, 6, 2,
    4, 8, 12, 14, 16, 14, 12, 8, 4,
    4, 10, 14, 18, 20, 18, 14, 10, 4,
    4, 10, 16, 20, 22, 20, 16, 10, 4,
    4, 10, 16, 20, 22, 20, 16, 10, 4,
    4, 10, 14, 18, 20, 18, 14, 10, 4,
    4, 8, 12, 14, 16, 14, 12, 8, 4,
    2, 6, 8, 10, 10, 10, 8, 6, 2,
    0, 2, 4, 4, 4, 4, 4, 2, 0,
  ],
  E: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 6, 0, 0, 0, 6, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    3, 0, 0, 0, 15, 0, 0, 0, 3,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 8, 0, 0, 0, 8, 0, 0,
  ],
  A: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 3, 0, 3, 0, 0, 0,
    0, 0, 0, 0, 12, 0, 0, 0, 0,
    0, 0, 0, 8, 0, 8, 0, 0, 0,
  ],
  K: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, -8, -5, -8, 0, 0, 0,
    0, 0, 0, 1, 4, 1, 0, 0, 0,
    0, 0, 0, 6, 14, 6, 0, 0, 0,
  ],
  C: [
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 4, 0, 0, 0, 4, 0, 0,
    0, 0, 6, 6, 6, 6, 6, 0, 0,
    0, 0, 8, 10, 10, 10, 8, 0, 0,
    0, 0, 8, 10, 12, 10, 8, 0, 0,
    0, 0, 8, 10, 12, 10, 8, 0, 0,
    0, 0, 8, 10, 10, 10, 8, 0, 0,
    0, 0, 6, 6, 6, 6, 6, 0, 0,
    0, 0, 4, 0, 0, 0, 4, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
  P: [
    8, 10, 12, 16, 18, 16, 12, 10, 8,
    22, 26, 32, 42, 48, 42, 32, 26, 22,
    26, 30, 36, 44, 50, 44, 36, 30, 26,
    22, 25, 30, 38, 40, 38, 30, 25, 22,
    14, 16, 20, 24, 26, 24, 20, 16, 14,
    5, 0, 6, 0, 7, 0, 6, 0, 5,
    1, 0, 2, 0, 3, 0, 2, 0, 1,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0,
  ],
};

type King = XiangqiPosition | null;
type Candidate = {
  move: XiangqiMove;
  delta: number;
  priority: number;
  fallback: number;
  penalty: number;
};
type Search = {
  board: XiangqiBoard;
  now: () => number;
  deadline: number;
  nodes: number;
  quiescence: number;
};

function value(piece: XiangqiPiece, id: number) {
  const pst = piece.color === 'red' ? id : (9 - Math.floor(id / 9)) * 9 + id % 9;
  return MATERIAL[piece.type] + PIECE_SQUARE[piece.type][pst];
}

export function evaluateXiangqiBoard(board: XiangqiBoard, side: XiangqiColor) {
  let score = 0;
  for (let i = 0; i < board.length; i++) {
    const p = board[i];
    if (p) score += p.color === side ? value(p, i) : -value(p, i);
  }
  return score;
}

function orderMoves(
  board: XiangqiBoard, moves: XiangqiMove[], enemy: King, history?: Set<string>,
): Candidate[] {
  const ranked = moves.map(move => {
    const from = square(move.from), to = square(move);
    const piece = board[from]!, captured = board[to];
    const gain = captured ? value(captured, to) : 0;
    const delta = gain + value(piece, to) - value(piece, from);
    board[to] = piece;
    board[from] = null;
    const other = opponent(piece.color);
    const check = isXiangqiInCheck(board, other, enemy);
    // Only at the root, price a legal recapture into the one-ply fallback.
    const defended = history && piece.type !== 'K' &&
      generateXiangqiLegalMoves(board, other, { king: enemy, capturesOnly: true }).some(reply => square(reply) === to);
    const penalty = history?.size && !captured && history.has(xiangqiPositionKey(board, other)) ? 600 : 0;
    board[from] = piece;
    board[to] = captured;
    const exchange = captured ? 16 * MATERIAL[captured.type] - (piece.type === 'K' ? 0 : MATERIAL[piece.type]) : 0;
    const priority = exchange + (check ? 1200 : 0) + delta;
    const fallback = delta - (defended ? value(piece, to) : 0) - penalty;
    return { move, delta, priority, fallback, penalty };
  });
  return ranked.sort((a, b) => b.priority - a.priority);
}

// The king coordinates are passed down by value. The board is private to this
// search and is restored after each child, including an interrupted child.
function* negamax(
  search: Search, side: XiangqiColor, king: King, enemy: King, score: number,
  depth: number, ply: number, alpha: number, beta: number,
): Generator<void, number | null> {
  if (++search.nodes % 32 === 0) yield;
  if (search.now() >= search.deadline) return null;
  const { board } = search;
  const leaf = depth <= 0;
  const stop = depth <= -search.quiescence;
  const capturesOnly = leaf && !stop && !isXiangqiInCheck(board, side, king);
  const moves = generateXiangqiLegalMoves(board, side, { king, capturesOnly, firstOnly: stop });
  if (!moves.length) {
    if (capturesOnly && generateXiangqiLegalMoves(board, side, { king, firstOnly: true }).length) return score;
    return -WIN_SCORE + ply;
  }
  if (stop) return score;
  // Stand pat is only an option if the side to move is not in check.
  let best = capturesOnly ? score : -Infinity;
  alpha = Math.max(alpha, best);
  if (alpha >= beta) return best;
  for (const { move, delta } of orderMoves(board, moves, enemy)) {
    const from = square(move.from), to = square(move);
    const piece = board[from]!, captured = board[to];
    board[to] = piece;
    board[from] = null;
    const child = yield* negamax(search, opponent(side), enemy, piece.type === 'K' ? move : king,
      -score - delta, depth - 1, ply + 1, -beta, -alpha);
    board[from] = piece;
    board[to] = captured;
    if (child === null) return null;
    best = Math.max(best, -child);
    alpha = Math.max(alpha, best);
    if (alpha >= beta) break;
  }
  return best;
}

function* searchMoves(
  initial: XiangqiBoard, side: XiangqiColor, difficulty: XiangqiDifficulty, options: XiangqiAiOptions,
): Generator<void, XiangqiMove | null> {
  const now = options.now ?? Date.now;
  const board = initial.slice();
  const search = {
    board, now, nodes: 0, quiescence: difficulty === 'hard' ? 4 : 0,
    deadline: now() + (options.timeBudgetMs ?? (difficulty === 'hard' ? 500 : 200)),
  };
  const other = opponent(side);
  const king = getXiangqiKing(board, side), enemy = getXiangqiKing(board, other);
  const legal = generateXiangqiLegalMoves(board, side, { king });
  if (!legal.length) return null;
  const score = evaluateXiangqiBoard(board, side);
  const history = new Set(score < -400 ? [] : xiangqiHistory(initial, side));
  const ranked = orderMoves(board, legal, enemy, history);
  const onePly = ranked.slice().sort((a, b) => b.fallback - a.fallback);
  let best = onePly[0];
  if (difficulty === 'easy') {
    const pool = onePly.slice(0, 4).filter(candidate => candidate.fallback >= best.fallback - 80);
    const index = Math.floor((options.random ?? Math.random)() * pool.length);
    return pool[Math.min(index, pool.length - 1)].move;
  }
  // Only promote the winner of a completed iteration. A timeout propagates
  // separately from a score so it cannot accidentally cause a cutoff.
  for (let depth = 1; depth <= (difficulty === 'hard' ? 4 : 2); depth++) {
    let iteration = best, alpha = -Infinity;
    for (const candidate of ranked) {
      const { move, delta, penalty } = candidate;
      const from = square(move.from), to = square(move);
      const piece = board[from]!, captured = board[to];
      board[to] = piece;
      board[from] = null;
      const child = yield* negamax(search, other, enemy, piece.type === 'K' ? move : king,
        -score - delta, depth - 1, 1, -Infinity, -alpha - penalty);
      board[from] = piece;
      board[to] = captured;
      if (child === null) return best.move;
      if (-child - penalty > alpha) {
        alpha = -child - penalty;
        iteration = candidate;
      }
    }
    // For medium, keep the recapture-aware fallback until the reply was searched.
    if (difficulty === 'hard' || depth >= 2 || alpha >= WIN_SCORE - depth) best = iteration;
    if (alpha >= WIN_SCORE - depth) break;
    ranked.splice(ranked.indexOf(iteration), 1);
    ranked.unshift(iteration);
  }
  return best.move;
}

export function chooseXiangqiAiMove(
  board: XiangqiBoard, color: XiangqiColor, difficulty: XiangqiDifficulty, options: XiangqiAiOptions = {},
): XiangqiMove | null {
  const search = searchMoves(board, color, difficulty, options);
  let current = search.next();
  while (!current.done) current = search.next();
  return current.value;
}

export async function chooseXiangqiAiMoveAsync(
  board: XiangqiBoard, color: XiangqiColor, difficulty: XiangqiDifficulty, isCurrent: () => boolean,
  options: XiangqiAiOptions = {},
): Promise<XiangqiMove | null> {
  const search = searchMoves(board, color, difficulty, options);
  while (isCurrent()) {
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (!isCurrent()) return null;
    const end = Date.now() + 8;
    do {
      const current = search.next();
      if (current.done) return current.value;
    } while (Date.now() < end);
  }
  return null;
}

export function getXiangqiHint(board: XiangqiBoard, color: XiangqiColor, options: XiangqiAiOptions = {}) {
  return chooseXiangqiAiMove(board, color, 'medium', options);
}
