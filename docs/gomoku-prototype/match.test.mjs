import test from 'node:test';
import assert from 'node:assert/strict';
import { build, gameSource } from './build.cjs';

const moduleText = gameSource() + '\nexport { Match, makeForm, sampleMoves };';
const { Match, makeForm, sampleMoves } = await import('data:text/javascript;base64,' + Buffer.from(moduleText).toString('base64'));
const game = (options = {}) => new Match({ ...makeForm(), mode: 'ai', first: 0, ...options });

test('both demo records alternate on legal intersections and end on the intended move', () => {
  for (const scene of ['game', 'result']) {
    const match = game();
    for (const move of sampleMoves(scene)) {
      assert.equal(match.finished, false);
      assert.ok(match.place(move));
      assert.equal(match.moves.at(-1).stone, move.stone);
    }
    if (scene === 'game') {
      assert.equal(match.moves.length, 16);
      assert.equal(match.finished, false);
      assert.ok(match.place(match.suggest('hard')));
    }
    assert.equal(match.moves.length, scene === 'game' ? 17 : 23);
    assert.equal(match.winner, 0);
    assert.equal(match.line.length, 5);
    assert.equal(match.place({ col: 0, row: 0 }), false);
  }
});

test('AI undo keeps the computer opening, including during a pending reply', () => {
  const match = game({ first: 1 });
  match.place(match.suggest('medium'));
  assert.equal(match.canUndo, false);
  for (const reply of [true, false]) {
    match.place({ col: 8, row: 8 });
    if (reply) match.place(match.suggest('medium'));
    match.undo();
    assert.equal(match.moves.length, 1);
    assert.equal(match.auto, false);
  }
});

test('both modes wait for the opponent and undo the pair of stones', () => {
  for (const mode of ['ai', 'friend']) {
    const match = game({ mode });
    match.place({ col: 0, row: 0 });
    assert.equal(match.auto, true);
    assert.equal(match.tap(1), false);
    assert.equal(match.selected, null);
    match.place({ col: 0, row: 1 });
    match.undo();
    assert.equal(match.moves.length, 0);
    assert.equal(match.side, 0);
  }
});

test('per-move deadline resets and the score counts a timeout only once', () => {
  const match = game({ seconds:30 });
  match.tick(29);
  match.place({ col: 0, row: 0 });
  assert.equal(match.remaining, 30);
  match.tick(31);
  match.tick(31);
  assert.equal(match.reason, '超时');
  assert.deepEqual(match.score, [1,0]);
  assert.equal(match.total, 59);
  const unlimited = game();
  unlimited.tick(600);
  assert.equal(unlimited.finished, false);
});

test('review copy includes every image and does not link out to scripts, styles or fonts', () => {
  const html = build();
  assert.doesNotMatch(html, /双人同屏|左方先手|右方先手/);
  assert.equal(html.match(/url\("data:image\//g)?.length, 8);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+stylesheet|url\(["']?https?:/);
});

test('only the second tap on the same empty point plays, even after changing targets', () => {
  for (const mode of ['ai','friend']) {
    const m = game({ mode, seconds: 30 });
    for (const index of [112,0,112,1,0]) {
      assert.equal(m.tap(index), false);
      assert.equal(m.selected, index);
      assert.equal(m.moves.length, 0);
      assert.equal(m.auto, false);
      m.tick(1);
    }
    assert.equal(m.remaining, 25);
    assert.equal(m.tap(0), true);
    assert.equal(m.board[0], 'black');
    assert.equal(m.selected, null);
    assert.equal(m.remaining, 30);
    assert.equal(m.tap(0), false);
    assert.equal(m.tap(1), false);
    assert.equal(m.tap(1), false);
    assert.equal(m.board[1], null);
  }
});

test('a hint is not the first tap and never commits a stone', () => {
  const m = new Match({ ...makeForm(), mode:'ai', first:0 }, [0,0], 'game');
  m.tap(9);
  m.showHint();
  assert.equal(m.selected, null);
  const suggestion = m.hint;
  assert.equal(m.tap(suggestion), false);
  assert.equal(m.moves.length, 16);
  assert.equal(m.tap(suggestion), true);
  assert.equal(m.winner, 0);
  assert.equal(m.moves.length, 17);
});
