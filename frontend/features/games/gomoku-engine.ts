export const GOMOKU_BOARD_SIZE = 15;

export type Stone = 'black' | 'white';
export type Cell = Stone | null;
export type GomokuBoard = Cell[];
export type GomokuDifficulty = 'easy' | 'medium' | 'hard';
export type GomokuPosition = {
  col: number;
  row: number;
};
export type GomokuMove = GomokuPosition & {
  stone: Stone;
};

type DifficultyConfig = {
  candidateLimit: number;
  candidateRadius: number;
  randomPool: number;
  searchDepth: number;
  timeBudgetMs: number;
};

type AiOptions = {
  aiStone?: Stone;
  now?: () => number;
  random?: () => number;
};

type RankedMove = GomokuPosition & {
  attack: number;
  defense: number;
  score: number;
};

const WIN_SCORE = 100_000_000;
const OPEN_FOUR = 5_000_000;
const FOUR = 700_000;
const OPEN_THREE = 110_000;
const DIRECTIONS = [
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: 1, row: 1 },
  { col: 1, row: -1 },
] as const;

const DIFFICULTY_CONFIG: Record<GomokuDifficulty, DifficultyConfig> = {
  easy: {
    candidateLimit: 12,
    candidateRadius: 1,
    randomPool: 8,
    searchDepth: 0,
    timeBudgetMs: 60,
  },
  medium: {
    candidateLimit: 12,
    candidateRadius: 2,
    randomPool: 3,
    searchDepth: 1,
    timeBudgetMs: 220,
  },
  hard: {
    candidateLimit: 10,
    candidateRadius: 2,
    randomPool: 1,
    searchDepth: 4,
    timeBudgetMs: 650,
  },
};

export function createEmptyGomokuBoard(): GomokuBoard {
  return Array<Cell>(GOMOKU_BOARD_SIZE * GOMOKU_BOARD_SIZE).fill(null);
}

export function getBoardIndex(row: number, col: number): number {
  return row * GOMOKU_BOARD_SIZE + col;
}

export function getBoardCell(board: GomokuBoard, row: number, col: number): Cell {
  if (!isInsideBoard(row, col)) {
    return null;
  }

  return board[getBoardIndex(row, col)];
}

export function placeStone(
  board: GomokuBoard,
  position: GomokuPosition,
  stone: Stone,
): GomokuBoard | null {
  if (!isInsideBoard(position.row, position.col)) {
    return null;
  }

  const index = getBoardIndex(position.row, position.col);

  if (board[index] !== null) {
    return null;
  }

  const nextBoard = [...board];
  nextBoard[index] = stone;
  return nextBoard;
}

export function buildBoardFromMoves(moves: GomokuMove[]): GomokuBoard {
  const board = createEmptyGomokuBoard();

  for (const move of moves) {
    board[getBoardIndex(move.row, move.col)] = move.stone;
  }

  return board;
}

export function getWinningLine(
  board: GomokuBoard,
  position: GomokuPosition,
): GomokuPosition[] {
  const stone = getBoardCell(board, position.row, position.col);

  if (!stone) {
    return [];
  }

  for (const direction of DIRECTIONS) {
    const before = collectDirection(board, position, stone, -direction.row, -direction.col);
    const after = collectDirection(board, position, stone, direction.row, direction.col);
    const line = [...before.reverse(), position, ...after];

    if (line.length >= 5) {
      return line;
    }
  }

  return [];
}

export function isBoardFull(board: GomokuBoard): boolean {
  return board.every((cell) => cell !== null);
}

export function chooseAiMove(
  board: GomokuBoard,
  difficulty: GomokuDifficulty,
  options: AiOptions = {},
): GomokuPosition | null {
  const search = searchMoves(board, difficulty, options);
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
}

export async function chooseAiMoveAsync(
  board: GomokuBoard,
  difficulty: GomokuDifficulty,
  options: AiOptions & { isCurrent?: () => boolean } = {},
): Promise<GomokuPosition | null> {
  const { isCurrent = () => true } = options;
  const search = searchMoves(board, difficulty, options);
  while (isCurrent()) {
    const frameEnd = Date.now() + 8;
    for (let nodes = 0; nodes < 64; nodes++) {
      const step = search.next();
      if (step.done) return isCurrent() ? step.value : null;
      if (Date.now() >= frameEnd) break;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return null;
}

function* searchMoves(
  board: GomokuBoard,
  difficulty: GomokuDifficulty,
  options: AiOptions,
): Generator<void, GomokuPosition | null> {
  const aiStone = options.aiStone ?? 'white';
  const humanStone = getOpponent(aiStone);
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const config = DIFFICULTY_CONFIG[difficulty];
  const deadline = now() + config.timeBudgetMs;
  const candidates = getCandidateMoves(board, config.candidateRadius);
  const moves = rankMoves(board, aiStone, humanStone, candidates, config.candidateLimit);

  if (moves.length < 2 || moves[0].attack === WIN_SCORE) return toPosition(moves[0]);
  if (moves[0].defense === WIN_SCORE && (difficulty !== 'easy' || random() < 0.72)) {
    return toPosition(moves[0]);
  }

  if (difficulty === 'easy') {
    return chooseFromPool(moves, config.randomPool, random);
  }
  if (difficulty === 'medium') {
    if (random() < 0.82) return toPosition(moves[0]);
    return chooseFromPool(moves.slice(1), config.randomPool - 1, random);
  }

  // One private board per search: even a paused search never exposes speculative stones.
  const working = board.slice();
  let completed = moves[0];
  for (let depth = 1; depth <= config.searchDepth; depth++) {
    let best = completed;
    let alpha = -Infinity;
    for (const move of moves) {
      const index = getBoardIndex(move.row, move.col);
      working[index] = aiStone;
      const child = yield* negamax(working, depth - 1, humanStone, -Infinity, -alpha, deadline, now);
      working[index] = null;
      if (child === null || now() >= deadline) return toPosition(completed);
      if (-child > alpha) {
        best = move;
        alpha = -child;
      }
    }
    completed = best;
  }
  return toPosition(completed);
}

// Each node scores from the side to move. A timeout propagates separately from scores.
function* negamax(
  board: GomokuBoard,
  depth: number,
  stone: Stone,
  alpha: number,
  beta: number,
  deadline: number,
  now: () => number,
): Generator<void, number | null> {
  yield;
  if (now() >= deadline) return null;
  const opponent = getOpponent(stone);
  if (!depth) return evaluateBoard(board, stone, opponent, stone);

  const moves = rankMoves(board, stone, opponent, getCandidateMoves(board, 2), depth >= 2 ? 8 : 6);
  if (!moves.length) return 0;
  if (moves[0].attack === WIN_SCORE) return WIN_SCORE + depth;
  const forced = moves[0].defense === WIN_SCORE;
  let best = -Infinity;
  for (const move of moves) {
    const index = getBoardIndex(move.row, move.col);
    board[index] = stone;
    const child = yield* negamax(board, depth - 1, opponent, -beta, -alpha, deadline, now);
    board[index] = null;
    if (child === null) return null;
    best = Math.max(best, -child);
    alpha = Math.max(alpha, best);
    if (forced || alpha >= beta) break;
  }
  return best;
}

export function evaluateBoard(
  board: GomokuBoard,
  aiStone: Stone,
  humanStone: Stone,
  nextStone: Stone,
): number {
  const candidates = getCandidateMoves(board, 2);
  const sign = nextStone === aiStone ? 1 : -1;
  const next = attackValue(board, candidates, nextStone);
  if (next.wins) return sign * (WIN_SCORE - 1);
  const other = attackValue(board, candidates, sign > 0 ? humanStone : aiStone);
  if (other.wins > 1) return -sign * (WIN_SCORE - 2);
  if (!other.wins && next.best >= OPEN_FOUR) return sign * (WIN_SCORE - 3);
  return sign * (next.score * 1.1 - other.score);
}

// Evaluate only the player's own threats. Defensive weights belong to move ordering.
function attackValue(board: GomokuBoard, candidates: GomokuPosition[], stone: Stone) {
  let best = 0;
  let total = 0;
  let wins = 0;
  for (const move of candidates) {
    const score = evaluatePlacement(board, move, stone);
    if (score === WIN_SCORE) {
      wins++;
    } else {
      best = Math.max(best, score);
      total += score;
    }
  }
  // One winning point forces a block. It outweighs all lesser threats, even with initiative.
  const score = (wins ? WIN_SCORE / 4 : 0) + Math.min(total, WIN_SCORE / 5);
  return { wins, best, score };
}

function rankMoves(
  board: GomokuBoard,
  stone: Stone,
  opponent: Stone,
  candidates: GomokuPosition[],
  limit: number,
): RankedMove[] {
  const center = (GOMOKU_BOARD_SIZE - 1) / 2;

  return candidates
    .map((position) => {
      const attack = evaluatePlacement(board, position, stone);
      const defense = evaluatePlacement(board, position, opponent);
      const centerDistance = Math.abs(position.row - center) + Math.abs(position.col - center);

      return {
        ...position,
        attack,
        defense,
        score: attack === WIN_SCORE ? 3 * WIN_SCORE : attack + defense * 1.08 - centerDistance,
      };
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}

function evaluatePlacement(
  board: GomokuBoard,
  position: GomokuPosition,
  stone: Stone,
): number {
  let score = 0;
  let fours = 0;
  let threes = 0;

  for (const direction of DIRECTIONS) {
    const line = inspectDirection(board, position, stone, direction.row, direction.col);
    if (line === WIN_SCORE) return line;
    if (line === FOUR) fours++;
    if (line === OPEN_THREE) threes++;
    score += line;
  }

  if (fours >= 2) return score + OPEN_FOUR;
  if (fours && threes) return score + 3_000_000;
  if (threes >= 2) return score + 2_000_000;
  return score;
}

// Each bit represents one cell in a five-cell run.
const gapCounts = Array.from({ length: 32 }, (_, gaps) => {
  let count = 0;
  while (gaps) {
    gaps &= gaps - 1;
    count++;
  }
  return count;
});

function inspectDirection(
  board: GomokuBoard,
  position: GomokuPosition,
  stone: Stone,
  rowStep: number,
  colStep: number,
): number {
  // Scan the nine cells once. The center is the proposed stone, and board edges block.
  let empty = 0;
  let blocked = 0;
  for (let offset = -4; offset <= 4; offset++) {
    if (!offset) continue;
    const row = position.row + offset * rowStep;
    const col = position.col + offset * colStep;
    const bit = 1 << (offset + 4);
    if (!isInsideBoard(row, col)) {
      blocked |= bit;
    } else {
      const cell = board[getBoardIndex(row, col)];
      if (cell === null) empty |= bit;
      else if (cell !== stone) blocked |= bit;
    }
  }

  let best = 0;
  let winningPoints = 0;
  for (let start = 0; start <= 4; start++) {
    const run = 0b11111 << start;
    if (blocked & run) continue;
    const gaps = empty & run;
    const count = gapCounts[gaps >> start];
    if (count === 0) return WIN_SCORE;
    if (count === 1) {
      winningPoints |= gaps;
      continue;
    }
    // With two empty ends, the inner four can become an open four (e.g. _X_XX_).
    const ends = 0b100001 << start;
    const open = (empty & ends) === ends;
    if (count === 2) best = Math.max(best, open ? OPEN_THREE : 12_000);
    if (count === 3) best = Math.max(best, open ? 4_000 : 450);
  }

  if (!winningPoints) return best;
  return winningPoints & (winningPoints - 1) ? OPEN_FOUR : FOUR;
}

function getCandidateMoves(board: GomokuBoard, radius: number): GomokuPosition[] {
  const occupiedIndexes: number[] = [];

  for (let index = 0; index < board.length; index += 1) {
    if (board[index] !== null) {
      occupiedIndexes.push(index);
    }
  }

  if (occupiedIndexes.length === 0) {
    const center = Math.floor(GOMOKU_BOARD_SIZE / 2);
    return [{ col: center, row: center }];
  }

  const candidateIndexes = new Set<number>();

  for (const index of occupiedIndexes) {
    const row = Math.floor(index / GOMOKU_BOARD_SIZE);
    const col = index % GOMOKU_BOARD_SIZE;

    for (let rowOffset = -radius; rowOffset <= radius; rowOffset += 1) {
      for (let colOffset = -radius; colOffset <= radius; colOffset += 1) {
        const candidateRow = row + rowOffset;
        const candidateCol = col + colOffset;

        if (
          isInsideBoard(candidateRow, candidateCol) &&
          getBoardCell(board, candidateRow, candidateCol) === null
        ) {
          candidateIndexes.add(getBoardIndex(candidateRow, candidateCol));
        }
      }
    }
  }

  return [...candidateIndexes].map((index) => ({
    col: index % GOMOKU_BOARD_SIZE,
    row: Math.floor(index / GOMOKU_BOARD_SIZE),
  }));
}

function collectDirection(
  board: GomokuBoard,
  position: GomokuPosition,
  stone: Stone,
  rowStep: number,
  colStep: number,
): GomokuPosition[] {
  const positions: GomokuPosition[] = [];
  let row = position.row + rowStep;
  let col = position.col + colStep;

  while (isInsideBoard(row, col) && getBoardCell(board, row, col) === stone) {
    positions.push({ col, row });
    row += rowStep;
    col += colStep;
  }

  return positions;
}

function chooseFromPool(
  moves: RankedMove[],
  poolSize: number,
  random: () => number,
): GomokuPosition | null {
  const availablePool = moves.slice(0, Math.max(1, poolSize));

  if (availablePool.length === 0) {
    return null;
  }

  const index = Math.min(availablePool.length - 1, Math.floor(random() * availablePool.length));
  return toPosition(availablePool[index]);
}

function toPosition(position: GomokuPosition | undefined): GomokuPosition | null {
  if (!position) {
    return null;
  }

  return {
    col: position.col,
    row: position.row,
  };
}

function getOpponent(stone: Stone): Stone {
  return stone === 'black' ? 'white' : 'black';
}

function isInsideBoard(row: number, col: number): boolean {
  return row >= 0 && row < GOMOKU_BOARD_SIZE && col >= 0 && col < GOMOKU_BOARD_SIZE;
}
