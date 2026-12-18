const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deal, act, decide } = require('../zhajinhua-game-v1/engine');
const seats = n => Array.from({length:n}, (_,i) => ({ name:'玩家' + i, avatar:i }));

test('人数越界时拒绝开局，上一版默认四人桌仍可用', () => {
  for (const n of [0,1,9]) assert.throws(() => deal(1, Math.random, seats(n)), RangeError);
  assert.equal(deal().players.length,4);
});

for (let n=2; n<=8; n++) {
  test(n + ' 人桌，发牌、行动顺序、比牌和自动开牌', () => {
    const g = deal(1, Math.random, seats(n));
    assert.equal(g.pot, n);
    assert.equal(g.events[0].pot, n);
    assert.equal(g.players.length, n);
    for (let i=0; i<5*n; i++) {
      assert.equal(g.round, Math.floor(i/n)+1);
      assert.ok(act(g, i%n, 'call'));
    }
    assert.equal(g.result.amount, 6*n);
    const h = deal(2, Math.random, seats(n));
    assert.ok(act(h, 0, 'compare', n-1));
    assert.equal(h.players.filter(p=>p.out).length,1);
    assert.equal(!!h.result, n===2);
  });

  test(n + ' 人桌，1000 局无重复发牌、无负分、总分守恒且每局结束', () => {
    let seed = 443 + n;
    const random = () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 2**32);
    for(let i=1; i<=1000; i++) {
      const g=deal(i, random, seats(n));
      assert.equal(new Set(g.players.flatMap(p=>p.cards)).size, n*3);
      let steps=0;
      while (!g.result) {
        assert.ok(++steps <= n*6);
        assert.ok(act(g,g.turn,...decide(g,random)));
        assert.equal(g.players.reduce((sum,p)=>sum+p.balance,g.pot), n*100);
        assert.ok(g.players.every(p=>p.balance>=0));
      }
      assert.equal(g.pot,0);
      assert.ok(g.result.winners.every(id=>!g.players[id].out));
    }
  });
}
