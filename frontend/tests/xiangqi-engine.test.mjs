import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyXiangqiMove,
  chooseXiangqiAiMove,
  createInitialXiangqiBoard,
  createXiangqiState,
  evaluateXiangqiBoard,
  generateXiangqiLegalMoves,
  generateXiangqiPseudoMoves,
  getXiangqiGameResult,
  getXiangqiHint,
  getXiangqiMoveNotation,
  getXiangqiOutcome,
  getXiangqiPiece,
  isXiangqiInCheck,
} from '../features/games/xiangqi-engine.ts';

function boardFrom(spec) {
  const board = Array(90).fill(null);
  for (const [col, row, color, type] of spec) {
    board[row * 9 + col] = { color, type };
  }
  return board;
}

test('initial board has 32 pieces in standard positions', () => {
  const board = createInitialXiangqiBoard();
  const count = board.filter(Boolean).length;
  assert.equal(count, 32);
  assert.deepEqual(getXiangqiPiece(board, { col: 4, row: 9 }), { color: 'red', type: 'K' });
  assert.deepEqual(getXiangqiPiece(board, { col: 4, row: 0 }), { color: 'black', type: 'K' });
  assert.deepEqual(getXiangqiPiece(board, { col: 0, row: 6 }), { color: 'red', type: 'P' });
  assert.deepEqual(getXiangqiPiece(board, { col: 8, row: 3 }), { color: 'black', type: 'P' });
});

test('rook slides until blocked and captures the first enemy piece', () => {
  const board = boardFrom([
    [4, 9, 'red', 'R'],
    [4, 6, 'red', 'P'],
  ]);
  const moves = generateXiangqiPseudoMoves(board, { col: 4, row: 9 });
  assert.ok(!moves.some((move) => move.col === 4 && move.row === 6), 'friendly pawn blocks the square');
  assert.ok(!moves.some((move) => move.col === 4 && move.row === 3), 'cannot pass through friendly pawn');
  assert.ok(moves.some((move) => move.col === 4 && move.row === 7), 'slides up to the blocker');
});

test('cannon needs exactly one screen to capture', () => {
  const board = boardFrom([
    [4, 9, 'red', 'C'],
    [4, 7, 'red', 'P'],
    [4, 3, 'black', 'P'],
  ]);
  const moves = generateXiangqiPseudoMoves(board, { col: 4, row: 9 });
  assert.ok(moves.some((move) => move.col === 4 && move.row === 3), 'one screen plus enemy piece is capturable');
  const screened = boardFrom([
    [4, 9, 'red', 'C'],
    [4, 7, 'red', 'P'],
    [4, 5, 'red', 'P'],
    [4, 3, 'black', 'P'],
  ]);
  const screenedMoves = generateXiangqiPseudoMoves(screened, { col: 4, row: 9 });
  assert.ok(!screenedMoves.some((move) => move.col === 4 && move.row === 3), 'two screens cannot be jumped');
  assert.ok(screenedMoves.some((move) => move.col === 4 && move.row === 8), 'still slides before the screen');
});

test('horse cannot jump over a blocking leg', () => {
  const board = boardFrom([
    [4, 9, 'red', 'H'],
    [5, 9, 'red', 'P'],
  ]);
  const moves = generateXiangqiPseudoMoves(board, { col: 4, row: 9 });
  assert.ok(!moves.some((move) => move.col === 6 && move.row === 8), 'right leg blocked');
  assert.ok(moves.some((move) => move.col === 3 && move.row === 7), 'left side remains available');
});

test('elephant stays on its own side and cannot cross the river', () => {
  const board = boardFrom([
    [2, 9, 'red', 'E'],
    [1, 8, 'red', 'P'],
  ]);
  const moves = generateXiangqiPseudoMoves(board, { col: 2, row: 9 });
  assert.ok(moves.some((move) => move.col === 4 && move.row === 7));
  assert.ok(!moves.some((move) => move.col === 0 && move.row === 7), 'eye is blocked');
  assert.ok(moves.every((move) => move.row >= 5), 'elephant never crosses river');
});

test('a move that leaves own king in check is illegal', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'],
    [4, 8, 'red', 'P'],
    [4, 0, 'black', 'K'],
  ]);
  const legal = generateXiangqiLegalMoves(board, 'red');
  assert.ok(!legal.some((move) => move.col === 4 && move.row === 8), 'exposing the flying general is illegal');
});

test('general cannot face the enemy general on an open file', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'],
    [4, 0, 'black', 'K'],
  ]);
  assert.equal(isXiangqiInCheck(board, 'red'), true);
  assert.equal(isXiangqiInCheck(board, 'black'), true);
});

test('legal moves escape check and checkmate ends the game', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'],
    [0, 9, 'red', 'R'],
    [1, 9, 'red', 'R'],
    [4, 0, 'black', 'K'],
    [8, 3, 'black', 'P'],
  ]);
  const legal = generateXiangqiLegalMoves(board, 'red');
  assert.ok(legal.every((move) => !isXiangqiInCheck(applyXiangqiMove(board, move), 'red')));
  assert.ok(legal.length > 0);

  const defended = boardFrom([
    [4, 0, 'black', 'K'],
    [3, 0, 'black', 'A'],
    [5, 0, 'black', 'A'],
    [4, 1, 'red', 'R'],
    [4, 2, 'red', 'R'],
  ]);
  assert.equal(generateXiangqiLegalMoves(defended, 'black').length, 2);
  const mated = boardFrom([
    [4, 0, 'black', 'K'],
    [0, 0, 'red', 'R'],
    [1, 1, 'red', 'R'],
    [3, 9, 'red', 'K'],
  ]);
  assert.equal(generateXiangqiLegalMoves(mated, 'black').length, 0);
  const state = createXiangqiState();
  state.board = mated;
  state.sideToMove = 'black';
  assert.deepEqual(getXiangqiGameResult(state), { draw: false, winner: 'red' });
});

test('a stalemated side loses the game', () => {
  const stalemated = boardFrom([
    [4, 0, 'black', 'K'],
    [0, 1, 'red', 'R'],
    [3, 2, 'red', 'R'],
    [5, 2, 'red', 'R'],
    [4, 5, 'red', 'P'],
    [4, 9, 'red', 'K'],
  ]);
  assert.equal(isXiangqiInCheck(stalemated, 'black'), false);
  assert.equal(generateXiangqiLegalMoves(stalemated, 'black').length, 0);
  const state = createXiangqiState();
  state.board = stalemated;
  state.sideToMove = 'black';
  assert.deepEqual(getXiangqiGameResult(state), { draw: false, winner: 'red' });
});

test('pawn moves forward and sideways after crossing the river', () => {
  const beforeRiver = boardFrom([
    [4, 6, 'red', 'P'],
  ]);
  const before = generateXiangqiPseudoMoves(beforeRiver, { col: 4, row: 6 });
  assert.ok(before.some((move) => move.col === 4 && move.row === 5));
  assert.ok(!before.some((move) => move.col === 3 && move.row === 6));

  const afterRiver = boardFrom([
    [4, 4, 'red', 'P'],
  ]);
  const after = generateXiangqiPseudoMoves(afterRiver, { col: 4, row: 4 });
  assert.ok(after.some((move) => move.col === 3 && move.row === 4));
  assert.ok(after.some((move) => move.col === 5 && move.row === 4));
  assert.ok(after.some((move) => move.col === 4 && move.row === 3));
});

test('AI returns a legal move for every difficulty and avoids immediate self-check', () => {
  const board = createInitialXiangqiBoard();
  for (const difficulty of ['easy', 'medium', 'hard']) {
    const move = chooseXiangqiAiMove(board, 'red', difficulty, { random: () => 0.5, now: () => 0 });
    assert.ok(move, `AI should move at ${difficulty}`);
    const nextBoard = applyXiangqiMove(board, move);
    assert.equal(isXiangqiInCheck(nextBoard, 'red'), false);
  }
});

test('AI captures a hanging rook when available', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'],
    [5, 9, 'red', 'A'],
    [3, 9, 'red', 'A'],
    [1, 6, 'red', 'P'],
    [4, 6, 'red', 'P'],
    [0, 5, 'red', 'R'],
    [4, 0, 'black', 'K'],
    [5, 0, 'black', 'A'],
    [3, 0, 'black', 'A'],
    [0, 3, 'black', 'C'],
    [4, 3, 'black', 'P'],
  ]);
  const move = chooseXiangqiAiMove(board, 'red', 'medium', { random: () => 0, now: () => 0 });
  assert.ok(move);
  assert.equal(move.col, 0);
  assert.equal(move.row, 3);
});

test('hint returns a legal move', () => {
  const board = createInitialXiangqiBoard();
  const hint = getXiangqiHint(board, 'red');
  assert.ok(hint);
  assert.ok(generateXiangqiLegalMoves(board, 'red').some((move) =>
    move.from.col === hint.from.col &&
    move.from.row === hint.from.row &&
    move.col === hint.col &&
    move.row === hint.row,
  ));
});

test('move notation reads as Chinese chess notation', () => {
  const board = boardFrom([
    [1, 7, 'red', 'C'],
  ]);
  const move = { col: 5, from: { col: 1, row: 7 }, row: 7 };
  assert.equal(getXiangqiMoveNotation(board, move), '炮八平四');
});

test('attacks respect blockers, the attacking horse leg and pawns across the river', () => {
  const king = [4, 9, 'red', 'K'];
  const check = (...pieces) => isXiangqiInCheck(boardFrom([king, ...pieces]), 'red');
  assert.equal(check([4, 6, 'black', 'R'], [4, 8, 'red', 'A']), false);
  assert.equal(check([6, 8, 'black', 'H'], [5, 8, 'red', 'R']), false);
  assert.equal(check([6, 8, 'black', 'H'], [5, 9, 'red', 'A']), true);
  assert.equal(check([3, 9, 'black', 'P']), true);
  assert.equal(isXiangqiInCheck(boardFrom([[4, 0, 'black', 'K'], [3, 0, 'red', 'P']]), 'black'), true);
});

test('vertical move notation counts the distance travelled', () => {
  const move = { from: { col: 0, row: 6 }, col: 0, row: 5 };
  assert.equal(getXiangqiMoveNotation(createInitialXiangqiBoard(), move), '兵九进一');
});

const moveAt = (col, row, x, y) => ({ from: { col, row }, col: x, row: y });

test('notation disambiguates pieces from the moving side and matches the board labels', () => {
  const board = boardFrom([
    [0, 1, 'red', 'R'], [0, 4, 'red', 'R'], [0, 6, 'black', 'R'], [0, 8, 'black', 'R'],
    [2, 1, 'red', 'P'], [2, 3, 'red', 'P'], [2, 4, 'red', 'P'],
    [4, 0, 'black', 'K'], [4, 9, 'red', 'K'],
  ]);
  const vertical = (col, row, delta) => getXiangqiMoveNotation(board, moveAt(col, row, col, row + delta));
  assert.equal(vertical(0, 1, -1), '前車进一');
  assert.equal(vertical(0, 4, 1), '后車退一');
  assert.equal(vertical(0, 6, -1), '后車退一');
  assert.equal(vertical(0, 8, 1), '前車进一');
  assert.equal(vertical(2, 1, -1), '前兵进一');
  assert.equal(vertical(2, 3, -1), '中兵进一');
  assert.equal(getXiangqiMoveNotation(board, moveAt(2, 4, 3, 4)), '后兵平六');
  assert.equal(vertical(4, 0, 1), '将五进一');
  assert.equal(vertical(4, 9, -1), '帅五进一');
});

test('returning to the start twice draws, while a different branch stays playable', () => {
  const state = createXiangqiState();
  const cycle = [moveAt(1, 9, 2, 7), moveAt(1, 0, 2, 2), moveAt(2, 7, 1, 9), moveAt(2, 2, 1, 0)];
  for (let i = 0; i < 8; i++) {
    assert.equal(getXiangqiGameResult(state).draw, false);
    state.board = applyXiangqiMove(state.board, cycle[i % 4]);
    state.sideToMove = i % 2 ? 'red' : 'black';
  }
  assert.equal(getXiangqiGameResult(state).draw, true);
  assert.equal(getXiangqiGameResult({ ...state, sideToMove: 'black' }).draw, false);
  assert.equal(getXiangqiGameResult(createXiangqiState()).draw, false);
});

test('mate and stalemate take priority on the 120th consecutive non-capture', () => {
  let board = boardFrom([
    [3, 9, 'red', 'K'], [4, 0, 'black', 'K'], [4, 4, 'black', 'P'], [2, 1, 'black', 'R'], [1, 8, 'black', 'R'],
  ]);
  // The red general paces along the back rank, while one black rook circles
  // on the other wing. The second rook covers the escape to the 8th rank.
  const general = [84, 85, 86, 85];
  const rook = [11, 10, 9, 18, 27, 36, 45, 54, 63, 64, 65, 56, 47, 38, 29, 20, 2];
  for (let i = 0; i < 119; i++) {
    const path = i % 2 ? rook : general;
    const turn = Math.floor(i / 2);
    const from = path[turn % path.length], to = path[(turn + 1) % path.length];
    board = applyXiangqiMove(board, moveAt(from % 9, Math.floor(from / 9), to % 9, Math.floor(to / 9)));
  }
  const finish = (x, y) => getXiangqiOutcome(applyXiangqiMove(board, moveAt(0, 7, x, y)), 'red');
  assert.deepEqual(finish(0, 9), { winner: 'black', reason: '将死' });
  assert.deepEqual(finish(4, 7), { winner: 'black', reason: '困毙' });
  assert.deepEqual(finish(1, 7), { winner: null, reason: '自然限着和棋' });
});

test('mirrored positions score symmetrically with bonuses on reachable palace and elephant squares', () => {
  function score(type, col, row) {
    const red = evaluateXiangqiBoard(boardFrom([[col, row, 'red', type]]), 'red');
    const black = evaluateXiangqiBoard(boardFrom([[col, 9 - row, 'black', type]]), 'red');
    assert.equal(red, -black);
    return red;
  }
  assert.ok(score('P', 4, 4) > score('P', 4, 6));
  assert.ok(score('P', 4, 2) > score('P', 4, 0));
  assert.ok(score('E', 4, 7) > score('E', 2, 9));
  assert.ok(score('A', 4, 8) > score('A', 3, 7));
  assert.ok(score('K', 4, 9) > score('K', 3, 7));
  assert.equal(evaluateXiangqiBoard(createInitialXiangqiBoard(), 'red'), 0);
});

test('medium and hard decline a pawn defended by a rook, even when the clock expires early', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'], [4, 0, 'black', 'K'], [4, 6, 'red', 'P'],
    [0, 5, 'red', 'R'], [0, 3, 'black', 'P'], [0, 0, 'black', 'R'],
  ]);
  const before = structuredClone(board);
  for (const level of ['medium', 'hard']) {
    for (const timeBudgetMs of [0, 4, 50, Infinity]) {
      let ticks = 0;
      const move = chooseXiangqiAiMove(board, 'red', level, { timeBudgetMs, now: () => ticks++ });
      assert.ok(move);
      assert.ok(move.row !== 3 || move.col !== 0);
      assert.deepEqual(board, before);
    }
  }
});

test('hard forces a win in two by stalemate or checkmate depending on the reply', () => {
  const board = boardFrom([
    [4, 9, 'red', 'K'], [4, 0, 'black', 'K'], [4, 6, 'red', 'P'], [8, 2, 'red', 'R'], [7, 2, 'red', 'H'],
  ]);
  const move = chooseXiangqiAiMove(board, 'red', 'hard', { now: () => 0 });
  assert.deepEqual(move, moveAt(8, 2, 8, 1));
  const lifted = applyXiangqiMove(board, move);
  for (const file of [3, 5]) {
    const reply = applyXiangqiMove(lifted, moveAt(4, 0, file, 0));
    const finish = chooseXiangqiAiMove(reply, 'red', 'hard', { now: () => 0 });
    const end = applyXiangqiMove(reply, finish);
    assert.equal(generateXiangqiLegalMoves(end, 'black').length, 0);
    assert.equal(isXiangqiInCheck(end, 'black'), file === 5);
  }
});

test('a winning AI avoids returning to a recent position when it has alternatives', () => {
  let board = boardFrom([
    [4, 9, 'red', 'K'], [4, 0, 'black', 'K'], [4, 6, 'red', 'P'], [2, 7, 'red', 'H'],
  ]);
  for (const move of [moveAt(4, 0, 3, 0), moveAt(2, 7, 1, 9), moveAt(3, 0, 4, 0)]) {
    board = applyXiangqiMove(board, move);
  }
  for (const level of ['easy', 'medium', 'hard']) {
    const move = chooseXiangqiAiMove(board, 'red', level, { random: () => 0 });
    assert.ok(move.col !== 2 || move.row !== 7);
  }
});
