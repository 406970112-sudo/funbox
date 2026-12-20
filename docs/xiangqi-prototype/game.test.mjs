import assert from 'node:assert/strict';
import test from 'node:test';
import { after, checked, initial, legal, notation, recommend, trajectory, turnAt } from './game.mjs';
import { samples, summary } from './records.mjs';
import { drawInvite, findInvite, invitationToken, inviteUrl, newInvite, readInvite, shareInvitation } from './invite.mjs';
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
  for (const {moves} of samples()) {
    const frames = trajectory(moves);
    moves.forEach(([i,j], k)=>{
      assert.ok(legal(frames[k],turnAt(k)).some(([a,b])=>i===a && j===b));
      assert.ok(frames[k][i]);
      assert.equal(frames[k+1][i],null);
      assert.equal(frames[k+1][j],frames[k][i]);
    });
  }
});

test('the recorded checkmate leaves the opponent in check with no reply', () => {
  const {moves} = samples().find(record => record.reason === '将死');
  const next = trajectory(moves).at(-1);
  const opponent = turnAt(moves.length);
  assert.equal(checked(next,opponent),true);
  assert.deepEqual(legal(next,opponent),[]);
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
  assert.equal((html.match(/data:image\/(?:png|jpeg);base64,/g) || []).length,11);
  assert.doesNotMatch(html,/^import\s|<script[^>]+src=|url\("https?:/m);
  assert.match(html,/class="logo"/);
  assert.match(html,/最近牌局/);
});

test('the room uses shared form styles and both game modes without a challenge entry', () => {
  const html = builder.build();
  assert.doesNotMatch(html,/一步绝杀|gopuzzle|@import |\d+rpx\b/);
  assert.match(html,/\.mode-tabs-thumb\s*\{[^}]*transition: transform 0\.23s cubic-bezier/);
  assert.match(html,/\.room-create \.create-choice\[aria-pressed=true\]/);
  assert.match(html,/class="create-sheet"/);
  assert.match(html,/输入房间码加入/);
  assert.match(html,/扫码加入/);
  assert.match(html,/case 'invite': return this.shareRoom\(\)/);
  assert.match(html,/case 'qr':\s+this.sheet\('房间邀请码'/);
  assert.match(html,/人机练习/);
  assert.doesNotMatch(html,/两人同屏下棋|case 'sit'/);
});

test('share passes a usable invitation URL without the room password and handles cancellation', async () => {
  const room = { invite:newInvite(), form:{title:'好友象棋局',password:'456123'} };
  const base = 'http://127.0.0.1:43871/index.html?preview=1#room';
  const url = inviteUrl(room.invite,base);
  assert.equal(url, 'http://127.0.0.1:43871/index.html#join='+room.invite);
  assert.equal(invitationToken(new URL(url).hash),room.invite);
  assert.equal(invitationToken('#room'),undefined);
  assert.equal(invitationToken('#join=not-a-token'),undefined);
  let shared;
  assert.equal(await shareInvitation(room,{share:data=>{shared=data;}},base),undefined);
  assert.equal(shared.url,url);
  assert.equal(shared.text.includes(room.form.password),false);
  assert.equal(await shareInvitation(room,{},base),url);
  assert.equal(await shareInvitation(room,{share(){throw new Error('unavailable');}},base),url);
  assert.equal(await shareInvitation(room,{share(){throw new DOMException('cancel','AbortError');}},base),undefined);
});

test('invitation QR pixels identify one room and stop admitting guests after fill or close', () => {
  const room = {invite:newInvite()};
  const rooms = new Map([['123456',room],['234567',{invite:newInvite()}]]);
  const canvas = {
    getContext() {
      const data = new Uint8ClampedArray(this.width*this.height*4);
      const width = this.width;
      return this.context ??= {
        fillRect(x,y,w,h) {
          const color = this.fillStyle === '#fff' ? [255,255,255,255] : [23,33,57,255];
          for (let j=y;j<y+h;j++) for (let i=x;i<x+w;i++) data.set(color,(j*width+i)*4);
        },
        getImageData:()=>({data}),
      };
    },
  };
  drawInvite(canvas,room.invite);
  const data = readInvite(canvas);
  assert.equal(data,room.invite);
  assert.equal(findInvite(rooms,data),room);
  assert.equal(findInvite(rooms,'123456'),undefined);
  room.kind = 'sim';
  assert.equal(findInvite(rooms,data),undefined);
  rooms.delete('123456');
  assert.equal(findInvite(rooms,data),undefined);
});
