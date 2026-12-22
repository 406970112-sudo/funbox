import assert from 'node:assert/strict';
import test from 'node:test';

import {
  chooseAiMove,
  chooseAiMoveAsync,
  createEmptyGomokuBoard,
  evaluateBoard,
  getBoardCell,
  getWinningLine,
  placeStone,
} from '../features/games/gomoku-engine.ts';

function boardWithMoves(moves) {
  let board = createEmptyGomokuBoard();

  for (const [row, col, stone] of moves) {
    board = placeStone(board, { row, col }, stone);
    assert.ok(board);
  }

  return board;
}

test('places a stone only on an empty position', () => {
  const empty = createEmptyGomokuBoard();
  const board = placeStone(empty, { row: 7, col: 7 }, 'black');

  assert.ok(board);
  assert.equal(getBoardCell(board, 7, 7), 'black');
  assert.equal(placeStone(board, { row: 7, col: 7 }, 'white'), null);
  assert.equal(getBoardCell(empty, 7, 7), null);
});

test('detects horizontal, vertical, and diagonal wins', () => {
  const lines = [
    Array.from({ length: 5 }, (_, index) => [7, index + 4, 'black']),
    Array.from({ length: 5 }, (_, index) => [index + 2, 8, 'white']),
    Array.from({ length: 5 }, (_, index) => [index + 3, index + 5, 'black']),
    Array.from({ length: 5 }, (_, index) => [index + 3, 10 - index, 'white']),
  ];

  for (const moves of lines) {
    const board = boardWithMoves(moves);
    const [row, col] = moves[2];
    assert.equal(getWinningLine(board, { row, col }).length, 5);
  }
});

test('AI opens at the center', () => {
  const move = chooseAiMove(createEmptyGomokuBoard(), 'hard', {
    now: () => 0,
    random: () => 0,
  });

  assert.deepEqual(move, { row: 7, col: 7 });
});

test('AI takes an immediate winning move', () => {
  const board = boardWithMoves([
    [7, 4, 'white'],
    [7, 5, 'white'],
    [7, 6, 'white'],
    [7, 7, 'white'],
    [6, 6, 'black'],
  ]);
  const move = chooseAiMove(board, 'medium', { random: () => 0 });

  assert.ok(move);
  assert.equal(move.row, 7);
  assert.ok(move.col === 3 || move.col === 8);
});

test('medium and hard AI block an immediate human win', () => {
  const board = boardWithMoves([
    [9, 4, 'black'],
    [9, 5, 'black'],
    [9, 6, 'black'],
    [9, 7, 'black'],
    [8, 6, 'white'],
  ]);

  for (const difficulty of ['medium', 'hard']) {
    const move = chooseAiMove(board, difficulty, {
      now: () => 0,
      random: () => 0,
    });

    assert.ok(move);
    assert.equal(move.row, 9);
    assert.ok(move.col === 3 || move.col === 8);
  }
});

test('leaf scores favor the attacking side for open threes and fours', () => {
  const balanced = boardWithMoves([[7, 7, 'black'], [7, 8, 'white']]);
  for (const next of ['black', 'white']) {
    const quiet = Math.abs(evaluateBoard(balanced, 'white', 'black', next));
    for (const length of [3, 4]) {
      for (const color of ['black', 'white']) {
        const board = boardWithMoves(Array.from({ length }, (_, i) => [7, 5 + i, color]));
        const score = evaluateBoard(board, 'white', 'black', next);
        const advantage = color === 'white' ? score : -score;
        assert.ok(advantage > quiet * 10, `${color} line of ${length}, ${next} to move: ${score}`);
      }
    }
  }
});

test('the side to move wins a race between two immediate threats', () => {
  const board = boardWithMoves([
    [4, 4, 'black'], [4, 5, 'black'], [4, 7, 'black'], [4, 8, 'black'],
    [9, 2, 'white'], [9, 3, 'white'], [9, 4, 'white'], [9, 5, 'white'],
  ]);
  assert.ok(evaluateBoard(board, 'white', 'black', 'white') > 0);
  assert.ok(evaluateBoard(board, 'white', 'black', 'black') < 0);
  assert.deepEqual(chooseAiMove(board, 'hard', { aiStone: 'black' }), { row: 4, col: 6 });
});

test('hard AI closes the gap in a broken three before it turns into an open four', () => {
  const board = boardWithMoves([[7, 4, 'black'], [7, 6, 'black'], [7, 7, 'black']]);
  assert.deepEqual(chooseAiMove(board, 'hard', { now: () => 0 }), { row: 7, col: 5 });
});

test('an interrupted search retains the safe move from the last complete depth', () => {
  const board = boardWithMoves([[7, 4, 'black'], [7, 6, 'black'], [7, 7, 'black']]);
  let ticks = 0;
  const move = chooseAiMove(Object.freeze(board), 'hard', {
    now: () => ++ticks * 16,
  });
  assert.deepEqual(move, { row: 7, col: 5 });
});

test('hard AI makes and prevents double threes including broken threes', () => {
  for (const color of ['black', 'white']) {
    for (const col of [4, 5]) {
      const board = boardWithMoves([
        [7, col, color], [7, 6, color], [6, 7, color], [8, 7, color],
      ]);
      const move = chooseAiMove(Object.freeze(board), 'hard', { now: () => 0 });
      assert.deepEqual(move, { row: 7, col: 7 }, `${color}, col ${col}`);
    }
  }
});

test('two broken fours win before a distant open three can be extended', async () => {
  const board = boardWithMoves([
    [7, 2, 'black'], [7, 3, 'white'], [7, 4, 'white'], [7, 6, 'white'],
    [2, 7, 'black'], [3, 7, 'white'], [4, 7, 'white'], [6, 7, 'white'],
    [12, 3, 'black'], [12, 4, 'black'], [12, 5, 'black'],
  ]);
  // (7,7) leaves two distinct winning points, (7,5) and (5,7).
  const move = await chooseAiMoveAsync(Object.freeze(board), 'hard', { now: () => 0 });
  assert.deepEqual(move, { row: 7, col: 7 });
});

test('a completed four-three attack survives timeout while reviewing a defensive alternative', () => {
  const board = boardWithMoves([
    [7, 2, 'black'], [7, 3, 'white'], [7, 4, 'white'], [7, 6, 'white'],
    [6, 7, 'white'], [8, 7, 'white'],
    [12, 3, 'black'], [12, 4, 'black'], [12, 5, 'black'],
  ]);
  // A move on row 12 looks urgent, but Black must first answer the broken four on row 7.
  let ticks = 0;
  const move = chooseAiMove(board, 'hard', { now: () => ++ticks * 27 });
  assert.deepEqual(move, { row: 7, col: 7 });
});
