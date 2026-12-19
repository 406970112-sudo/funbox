import assert from 'node:assert/strict';
import test from 'node:test';
import { after, checked, initial, legal, notation, recommend, trajectory, turnAt } from './game.mjs';
import { puzzle, samples, summary } from './records.mjs';
import builder from './build.cjs';

function position(pieces) {
  const board = Array(90).fill(null);
  for (const [i, color, type] of pieces) board[i] = {color,type};
  return board;
}

test('the starting board and all three AI levels offer legal moves', () => {
  const b = initial();
  assert.equal(b.filter(Boolean).length,32);
  const moves = legal(b,'red');
  assert.equal(moves.length,44);
  assert.ok(moves.some(([i,j])=>i === 64 && j === 1));
  assert.ok(!moves.some(([i,j])=>i === 64 && j === 19));
  for (const level of ['easy','medium','hard']) {
    const move = recommend(b,'red',level,()=>.5);
    assert.ok(moves.some(([i,j])=>move[0] === i && move[1] === j));
    assert.ok(!checked(after(b,move),'red'));
  }
});

test('rook lines, horse legs, cannon screens and pawn attacks use actual blockers', () => {
  const b = position([[85,'red','K'],[81,'black','R'],[83,'red','E']]);
  assert.equal(checked(b,'red'),false);
  b[81].type = 'C';
  assert.equal(checked(b,'red'),true);
  b[81] = b[83] = null;
  b[66] = {color:'black',type:'H'};
  assert.equal(checked(b,'red'),true);
  b[75] = {color:'red',type:'R'};
  assert.equal(checked(b,'red'),false);
  b[84] = {color:'black',type:'P'};
  assert.equal(checked(b,'red'),true);
  const other = position([[4,'black','K'],[5,'red','P']]);
  assert.equal(checked(other,'black'),true);
});

test('cannot expose the generals and stalemate is a loss', () => {
  const b = position([[4,'black','K'],[85,'red','K'],[49,'red','R']]);
  assert.equal(checked(b,'red'),false);
  assert.ok(!legal(b,'red').some(([i,j])=>i === 49 && j === 48));
  const stuck = position([[4,'black','K'],[85,'red','K'],[9,'red','R'],[21,'red','R'],[23,'red','R'],[49,'red','P']]);
  assert.equal(checked(stuck,'black'),false);
  assert.equal(legal(stuck,'black').length,0);
});

test('all replay positions can be reached legally from the opening', () => {
  for (const {moves} of [...samples(),{moves:puzzle}]) {
    const frames = trajectory(moves);
    moves.forEach(([i,j], k)=>{
      assert.ok(legal(frames[k],turnAt(k)).some(([a,b])=>i===a && j===b));
      assert.ok(frames[k][i]);
      assert.equal(frames[k+1][i],null);
      assert.equal(frames[k+1][j],frames[k][i]);
    });
  }
});

test('the one-move challenge ends by capture and checkmate', () => {
  const b = trajectory(puzzle).at(-1);
  const m = recommend(b,'red','hard');
  assert.deepEqual(m,[3,0]);
  assert.equal(notation(b,m),'炮六平九');
  const next = after(b,m);
  assert.equal(checked(next,'black'),true);
  assert.deepEqual(legal(next,'black'),[]);
  assert.equal(notation(initial(),[54,45]),'兵九进一');
});

test('record filters recompute the denominator including draws', () => {
  assert.equal(summary(samples(),'all').rate,'67%');
  assert.equal(summary(samples(),'friend').total,3);
  assert.equal(summary(samples(),'ai').wins,2);
  assert.equal(summary([],'all').rate,'—');
});

test('offline copy inlines PNG and JPEG assets and needs no runtime imports', () => {
  const html = builder.build();
  assert.equal((html.match(/data:image\/(?:png|jpeg);base64,/g) || []).length,9);
  assert.doesNotMatch(html,/^import\s|<script[^>]+src=|url\("https?:/m);
  assert.match(html,/class="logo"/);
  assert.match(html,/最近牌局/);
});
