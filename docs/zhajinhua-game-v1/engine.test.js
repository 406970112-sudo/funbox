const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deal, act, decide, evaluate, compare, cost } = require('./engine');

test('52 张牌的 22100 种三张组合，按六种牌型完整分区', () => {
  const counts = Array(6).fill(0);
  for (let i = 0; i < 50; i++)
    for (let j = i+1; j < 51; j++)
      for (let k = j+1; k < 52; k++)
        counts[evaluate([i,j,k]).key[0]]++;
  assert.deepEqual(counts, [16440,3744,720,1096,48,52]);
});

test('A23 最小顺，KA2 与 235 无特例，对子先比对子再比单张，花色不决胜', () => {
  assert.ok(compare([12,0,14],[1,15,0]) < 0);
  assert.ok(compare([12,10,24],[10,11,22]) > 0);
  assert.equal(evaluate([11,12,13]).type,'单张');
  assert.equal(evaluate([0,1,16]).type,'单张');
  assert.ok(compare([0,13,12],[1,14,2]) < 0);
  assert.ok(compare([0,13,12],[26,39,11]) > 0);
  assert.equal(compare([3,9,1],[22,14,16]),0);
});

test('看牌免费且不换手，档位共享，每人按自己的状态计费', () => {
  const g = deal();
  assert.equal(cost(g),1);
  assert.ok(act(g,0,'look'));
  assert.equal(g.turn,0);
  assert.equal(g.pot,4);
  assert.equal(cost(g),2);
  assert.ok(act(g,0,'raise',3));
  assert.equal(g.pot,10);
  assert.equal(g.players[0].balance,93);
  assert.equal(cost(g),3);
  assert.ok(act(g,1,'call'));
  assert.equal(g.pot,13);
});

test('越权、重复看牌、非法档位与无效目标均不修改状态', () => {
  const g = deal();
  act(g,0,'fold');
  act(g,1,'look');
  const before = structuredClone(g);
  for (const args of [[0,'call'],[1,'look'],[1,'compare',0],[1,'compare',1],[1,'compare',4],
    [1,'compare','2'],[1,'raise',1],[1,'raise',5],[1,'raise',1.1],[1,'deal']]) {
    assert.equal(act(g,...args),false);
  }
  assert.deepEqual(g,before);
});

test('同牌发起者负，只收一次比牌费，跳过出局者', () => {
  const g = deal();
  g.players[0].cards = [12,11,10];
  g.players[1].cards = [25,24,23];
  act(g,0,'look');
  act(g,0,'compare',1);
  assert.equal(g.pot,8);
  assert.equal(g.players[0].out,'比牌出局');
  assert.equal(g.turn,1);
  act(g,1,'fold');
  act(g,2,'fold');
  assert.deepEqual(g.result.winners,[3]);
  assert.equal(g.players[3].balance,107);
  assert.equal(act(g,3,'call'),false);
});

test('第五轮强制开牌，同牌平分，余数按座位顺序分配', () => {
  const g = deal();
  g.players[0].cards = [12,25,38];
  // 两个不同花色的相同顺金并列胜出。
  g.players[1].cards = [8,9,10];
  g.players[2].cards = [21,22,23];
  g.players[3].cards = [3,4,6];
  act(g,0,'fold');
  for (let i=0;i<15;i++) assert.ok(act(g,g.turn,'call'));
  assert.equal(g.round,5);
  assert.deepEqual(g.result.winners,[1,2]);
  assert.equal(g.result.amount,19);
  assert.deepEqual(g.players.map(p => p.balance),[99,104,103,94]);
});

test('电脑决策不读取其他手牌，自己闷牌时也不读取牌面', () => {
  const g = deal();
  for (const p of g.players) Object.defineProperty(p,'cards',{get(){throw Error('牌面不可见')}});
  assert.deepEqual(decide(g,()=>0.8),['call']);
  assert.deepEqual(decide(g,()=>0.2),['look']);
});

test('固定种子模拟 5000 局，发牌无重复、每步总分守恒、局局终止', () => {
  let seed = 381;
  const random = () => ((seed = Math.imul(1664525,seed)+1013904223 >>> 0) / 2**32);
  for (let i=0;i<5000;i++) {
    const g = deal(i+1,random);
    assert.equal(new Set(g.players.flatMap(p=>p.cards)).size,12);
    let count = 0;
    while (!g.result) {
      assert.ok(++count <= 24);
      assert.ok(act(g,g.turn,...decide(g,random)));
      assert.equal(g.players.reduce((s,p)=>s+p.balance,g.pot),400);
      assert.ok(g.players.every(p=>p.balance>=0));
    }
    assert.equal(g.pot,0);
    assert.ok(g.result.winners.every(id=>!g.players[id].out));
  }
});
