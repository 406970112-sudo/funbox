export const XIANGQI_COLS = 9;
export const XIANGQI_ROWS = 10;

export type XiangqiColor = 'red' | 'black';
export type XiangqiPieceType = 'R' | 'H' | 'E' | 'A' | 'K' | 'C' | 'P';
export type XiangqiDifficulty = 'easy' | 'medium' | 'hard';

export type XiangqiPiece = {
  color: XiangqiColor;
  type: XiangqiPieceType;
};

export type XiangqiBoard = (XiangqiPiece | null)[];

export type XiangqiPosition = {
  col: number;
  row: number;
};

export type XiangqiMove = XiangqiPosition & {
  from: XiangqiPosition;
};

export type XiangqiState = {
  board: XiangqiBoard;
  sideToMove: XiangqiColor;
  lastMove: XiangqiMove | null;
  winner: XiangqiColor | null;
  draw: boolean;
};

export const XIANGQI_LABELS = {
  red: { K: '帅', A: '仕', E: '相', H: '馬', R: '車', C: '炮', P: '兵' },
  black: { K: '将', A: '士', E: '象', H: '馬', R: '車', C: '砲', P: '卒' },
};

export const opponent = (color: XiangqiColor): XiangqiColor => color === 'red' ? 'black' : 'red';
export const square = (p: XiangqiPosition) => p.row * 9 + p.col;
const point = (id: number) => ({ col: id % 9, row: Math.floor(id / 9) });
const inside = (col: number, row: number) => col >= 0 && col < 9 && row >= 0 && row < 10;
const crossed = (color: XiangqiColor, row: number) => color === 'red' ? row < 5 : row >= 5;
const lines = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const diagonals = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
// [destination offset, blocking leg offset], measured from the horse.
const jumps = [
  [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
  [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
];

export function createInitialXiangqiBoard(): XiangqiBoard {
  const board: XiangqiBoard = Array(90).fill(null);
  const home = 'RHEAKAEHR' + '.........' + '.C.....C.' + 'P.P.P.P.P';
  for (let id = 0; id < home.length; id++) {
    if (home[id] === '.') continue;
    const type = home[id] as XiangqiPieceType;
    board[id] = { color: 'black', type };
    board[89 - id] = { color: 'red', type };
  }
  return board;
}

export function createXiangqiState(): XiangqiState {
  return { board: createInitialXiangqiBoard(), draw: false, lastMove: null, sideToMove: 'red', winner: null };
}

export function getXiangqiPiece(board: XiangqiBoard, p: XiangqiPosition): XiangqiPiece | null {
  return inside(p.col, p.row) ? board[square(p)] ?? null : null;
}

export function getXiangqiKing(board: XiangqiBoard, color: XiangqiColor): XiangqiPosition | null {
  const id = board.findIndex(p => p?.type === 'K' && p.color === color);
  return id < 0 ? null : point(id);
}

export function generateXiangqiPseudoMoves(
  board: XiangqiBoard, from: XiangqiPosition, capturesOnly = false,
): XiangqiMove[] {
  const piece = getXiangqiPiece(board, from);
  if (!piece) return [];
  const { col, row } = from;
  const { color, type } = piece;
  const moves: XiangqiMove[] = [];
  function add(x: number, y: number) {
    if (!inside(x, y)) return;
    const target = board[y * 9 + x];
    if (target ? target.color !== color : !capturesOnly) moves.push({ col: x, row: y, from });
  }

  if (type === 'R' || type === 'C') {
    for (const [dx, dy] of lines) {
      let screen = false;
      for (let x = col + dx, y = row + dy; inside(x, y); x += dx, y += dy) {
        if (!board[y * 9 + x]) {
          if (!screen && !capturesOnly) add(x, y);
        } else if (type === 'C' && !screen) {
          screen = true;
        } else {
          add(x, y);
          break;
        }
      }
    }
  } else if (type === 'H') {
    for (const [dx, dy, lx, ly] of jumps) {
      if (!board[(row + ly) * 9 + col + lx]) add(col + dx, row + dy);
    }
  } else if (type === 'E') {
    for (const [dx, dy] of diagonals) {
      if (!crossed(color, row + 2 * dy) && !board[(row + dy) * 9 + col + dx]) {
        add(col + 2 * dx, row + 2 * dy);
      }
    }
  } else if (type === 'P') {
    add(col, row + (color === 'red' ? -1 : 1));
    if (crossed(color, row)) {
      add(col - 1, row);
      add(col + 1, row);
    }
  } else {
    for (const [dx, dy] of type === 'A' ? diagonals : lines) {
      const x = col + dx, y = row + dy;
      if (x >= 3 && x <= 5 && (color === 'red' ? y >= 7 : y <= 2)) add(x, y);
    }
  }
  return moves;
}

export function isSquareAttacked(board: XiangqiBoard, col: number, row: number, by: XiangqiColor): boolean {
  // From a general, the first piece on each ray can be a rook or the opposing
  // general. A cannon needs exactly one intervening piece of either colour.
  for (const [dx, dy] of lines) {
    let screen = false;
    for (let x = col + dx, y = row + dy; inside(x, y); x += dx, y += dy) {
      const p = board[y * 9 + x];
      if (!p) continue;
      if (screen) {
        if (p.color === by && p.type === 'C') return true;
        break;
      }
      if (p.color === by && (p.type === 'R' || (p.type === 'K' && dx === 0))) return true;
      screen = true;
    }
  }
  for (const [dx, dy, lx, ly] of jumps) {
    const x = col + dx, y = row + dy;
    if (!inside(x, y)) continue;
    const p = board[y * 9 + x];
    if (p?.color === by && p.type === 'H' && !board[(y - ly) * 9 + x - lx]) return true;
  }
  function pawn(x: number, y: number) {
    const p = inside(x, y) && board[y * 9 + x];
    return !!p && p.color === by && p.type === 'P';
  }
  return pawn(col, row + (by === 'red' ? 1 : -1)) ||
    (crossed(by, row) && (pawn(col + 1, row) || pawn(col - 1, row)));
}

export function isXiangqiInCheck(
  board: XiangqiBoard, color: XiangqiColor, king = getXiangqiKing(board, color),
): boolean {
  return !!king && isSquareAttacked(board, king.col, king.row, opponent(color));
}

type MoveOptions = {
  fromId?: number;
  king?: XiangqiPosition | null;
  capturesOnly?: boolean;
  firstOnly?: boolean;
};

export function generateXiangqiLegalMoves(
  board: XiangqiBoard, color: XiangqiColor, options: MoveOptions = {},
): XiangqiMove[] {
  const { fromId = -1, king = getXiangqiKing(board, color), capturesOnly, firstOnly } = options;
  const moves: XiangqiMove[] = [];
  const end = fromId < 0 ? 90 : fromId + 1;
  for (let id = Math.max(0, fromId); id < end; id++) {
    const p = board[id];
    if (p?.color !== color) continue;
    for (const move of generateXiangqiPseudoMoves(board, point(id), capturesOnly)) {
      const to = square(move);
      const captured = board[to];
      board[to] = p;
      board[id] = null;
      const legal = !isXiangqiInCheck(board, color, p.type === 'K' ? move : king);
      board[id] = p;
      board[to] = captured;
      if (legal) {
        moves.push(move);
        if (firstOnly) return moves;
      }
    }
  }
  return moves;
}

// A capture changes the material permanently. Only positions since the last
// capture can repeat. Keep the history with each immutable board, so an undo,
// replay or alternate line cannot leak its positions into another game.
const histories = new WeakMap<XiangqiBoard, string[]>();

export function xiangqiPositionKey(board: XiangqiBoard, color: XiangqiColor) {
  return color + board.map(p => p ? (p.color === 'red' ? p.type : p.type.toLowerCase()) : '.').join('');
}

export function xiangqiHistory(board: XiangqiBoard, color: XiangqiColor): readonly string[] {
  return histories.get(board) ?? [xiangqiPositionKey(board, color)];
}

export function applyXiangqiMove(board: XiangqiBoard, move: XiangqiMove): XiangqiBoard {
  const from = square(move.from), to = square(move);
  const next = board.slice();
  const piece = board[from];
  next[to] = piece;
  next[from] = null;
  if (piece) {
    const trail = board[to] ? [] : xiangqiHistory(board, piece.color);
    histories.set(next, [...trail, xiangqiPositionKey(next, opponent(piece.color))]);
  }
  return next;
}

export function getXiangqiOutcome(board: XiangqiBoard, color: XiangqiColor) {
  if (!generateXiangqiLegalMoves(board, color, { firstOnly: true }).length) {
    return { winner: opponent(color), reason: isXiangqiInCheck(board, color) ? '将死' : '困毙' };
  }
  const trail = xiangqiHistory(board, color);
  const key = xiangqiPositionKey(board, color);
  const repeated = trail.filter(position => position === key).length >= 3;
  const reason = repeated ? '三次重复局面' : trail.length > 120 ? '自然限着和棋' : '';
  return { winner: null, reason };
}

export function getXiangqiGameResult(state: XiangqiState): { draw: boolean; winner: XiangqiColor | null } {
  if (state.winner) return { draw: false, winner: state.winner };
  const { winner, reason } = getXiangqiOutcome(state.board, state.sideToMove);
  return { draw: !winner && (state.draw || !!reason), winner };
}

export function getXiangqiMoveNotation(board: XiangqiBoard, move: XiangqiMove): string {
  const { from, col, row } = move;
  const piece = getXiangqiPiece(board, from);
  if (!piece) return '走子';
  const { color, type } = piece;
  const label = XIANGQI_LABELS[color][type];
  const red = color === 'red';
  const numbers = '零一二三四五六七八九';
  const file = (x: number) => numbers[red ? 9 - x : x + 1];
  const rows = [];
  for (let i = 0; i < 10; i++) {
    const y = red ? i : 9 - i;
    const other = board[y * 9 + from.col];
    if (other?.color === color && other.type === type) rows.push(y);
  }
  let prefix = label + file(from.col);
  if (rows.length > 1) {
    const order = rows.length === 2 ? '前后' : rows.length === 3 ? '前中后' : '一二三四五';
    prefix = order[rows.indexOf(from.row)] + label;
  }
  const direction = row === from.row ? '平' : (row < from.row) === red ? '进' : '退';
  return prefix + direction + (col === from.col ? numbers[Math.abs(row - from.row)] : file(col));
}
