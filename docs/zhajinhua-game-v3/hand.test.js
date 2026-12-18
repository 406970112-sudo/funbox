const {test} = require('node:test');
const assert = require('node:assert/strict');
const hand = require('./hand');
const {createStore}=require('./room');
const seats = ['甲','乙','丙','丁'].map(name=>({name}));
const game = (cap=10)=>hand.begin(1,Math.random,seats,cap,0);
const move = (g,action,value,now=1,id=g.turn)=>assert.ok(hand.act(g,id,action,value,now),action+' by '+id);
const nextRound = g=>seats.forEach(()=>move(g,'call'));
const aaa=[12,25,38], triple=[3,16,29], flushRun=[4,5,6], weak=[0,14,8];

test('闷牌和看牌按一倍与两倍计算，不能绕过封顶或通过看牌续时',()=>{
  const g=game();
  assert.equal(hand.cost(g),1);
  assert.equal(hand.act(g,0,'raise',6,1),false);
  move(g,'look',null,9000);
  assert.equal(g.deadline,30000);
  assert.equal(hand.cost(g),2);
  for (const v of [2,2.5,11,NaN,Infinity,'10',-1]) assert.equal(hand.act(g,0,'raise',v,10000),false);
  assert.equal(g.pot,4);
  move(g,'raise',10,10000);
  assert.equal(g.pot,14);
  assert.equal(hand.cost(g),5);
  assert.equal(g.players[0].blindFirst,false);
  move(g,'look',null,11000);
  assert.equal(hand.cost(g),10);
  assert.equal(hand.act(g,1,'raise',11,11000),false);
});

test('A 比 B 必须过首轮且从比牌入口扣分，B 胜则 B 正常行动，A 胜只跳过 B',()=>{
  for(const win of [false,true]){
    const g=game();
    g.players[0].cards=win?aaa:weak;
    g.players[1].cards=triple;
    assert.equal(hand.act(g,0,'compare',1,1),false);
    nextRound(g);
    assert.equal(hand.act(g,0,'compare',1,1),false);
    move(g,'startDuel');
    for(const [action,value] of [['startDuel'],['propose'],['compare',0],['compare',5],['call'],['look'],['fold'],['raise',3]])
      assert.equal(hand.act(g,0,action,value,1),false);
    const pot=g.pot;
    move(g,'compare',1);
    assert.equal(g.pot,pot);
    assert.equal(g.turn,win?2:1);
    assert.equal(g.players[win?1:0].out,'比牌出局');
    assert.equal(g.events.at(-2).type,'challenge');
    assert.equal(g.events.at(-1).winner,win?0:1);
  }
});

test('末位比牌时从发起人后面继续，已行动过的被比方不能额外行动',()=>{
  const g=game();
  nextRound(g);
  g.players[1].cards=aaa;
  g.players[3].cards=weak;
  for(let i=0;i<3;i++) move(g,'call');
  move(g,'startDuel');move(g,'compare',1);
  assert.equal(g.turn,0);
  assert.equal(g.round,3);
});

test('喜钱按冻结名单逐笔记账，弃牌者照付，首轮看牌不领，闷一轮后出局也能领',()=>{
  const g=game(9);
  [aaa,triple,flushRun,weak].forEach((cards,i)=>g.players[i].cards=cards);
  move(g,'raise',4.5);
  move(g,'look');move(g,'call');move(g,'call');move(g,'fold');
  move(g,'look');move(g,'fold');move(g,'fold');
  assert.equal(g.transfers.length,6);
  assert.deepEqual(g.players.map(p=>p.bonus),[49.5,-22.5,-4.5,-22.5]);
  assert.deepEqual(g.transfers.filter(t=>t.from===3).map(t=>t.amount),[18,4.5]);
  assert.equal(g.players.reduce((s,p)=>s+p.balance,0),400);
  assert.equal(g.players.reduce((s,p)=>s+p.share,0),g.result.amount);
  assert.equal(hand.act(g,2,'call',null,5),false);
  assert.equal(g.transfers.length,6);
});

for (const duel of [true,false]) test((duel?'单挑出局':'全场比牌落败')+'仍领顺金喜钱，首轮看牌的赢家不领，仅局末记账',()=>{
  const g=game();
  [flushRun,aaa,weak,[2,17,21]].forEach((cards,i)=>g.players[i].cards=cards);
  move(g,'raise',5);
  move(g,'look');move(g,'call');move(g,'call');move(g,'call');
  move(g,'look');
  if (duel) {
    move(g,'startDuel');move(g,'compare',1);
    assert.equal(g.players[0].out,'比牌出局');
  }
  move(g,'propose');
  if (!duel) move(g,'vote',true,1,1);
  move(g,'vote',true,1,2);
  assert.equal(g.result,null);
  assert.deepEqual(g.transfers,[]);
  assert.equal(g.events.some(e=>e.type==='bonus'),false);
  move(g,'vote',true,1,3);
  assert.deepEqual(g.result.winners,[1]);
  assert.equal(g.players[0].share,0);
  assert.deepEqual(g.transfers,[1,2,3].map(from=>({from,to:0,kind:'顺金',amount:5})));
  assert.deepEqual(g.players.map(p=>p.bonus),[15,-5,-5,-5]);
});

test('普通豹子收封顶，AAA 不重复计豹子，同花不算顺金，首轮直接看无喜钱',()=>{
  for(const [cards,payout] of [[aaa,20],[triple,10],[flushRun,5],[[0,3,8],0]]){
    assert.equal(hand.award({cards,blindFirst:true},10)?.each||0,payout);
    assert.equal(hand.award({cards,blindFirst:false},10),null);
  }
});

test('首轮即封顶也要等整轮走完，第二轮未封顶仍不能全场比牌',()=>{
  for(const starter of [0,2]){
    const g=hand.begin(1,Math.random,seats,2,0,starter);
    assert.ok(hand.capped(g));
    for(const action of ['fold','call','call','call']){
      assert.equal(g.round,1);
      assert.equal(hand.canPropose(g),false);
      assert.equal(hand.act(g,g.turn,'propose',null,1),false);
      assert.equal(g.vote,null);
      move(g,action);
    }
    assert.equal(g.round,2);
    assert.equal(g.turn,(starter+1)%seats.length);
    assert.ok(hand.canPropose(g));
    move(g,'propose');
  }
  const g=game();
  nextRound(g);
  assert.equal(hand.canPropose(g),false);
  assert.equal(hand.act(g,g.turn,'propose',null,1),false);
});

test('未封顶与出局者不能申请，一票反对恢复剩余时间，同回合不能重复申请',()=>{
  const g=game();
  assert.equal(hand.act(g,0,'propose',null,1),false);
  move(g,'fold');
  move(g,'call');move(g,'call');move(g,'call');
  move(g,'raise',5,3000);
  move(g,'propose',null,13000);
  assert.equal(hand.act(g,0,'vote',true,14000),false);
  assert.equal(hand.act(g,2,'call',null,14000),false);
  move(g,'vote',false,23000,1);
  assert.equal(g.deadline,43000);
  assert.equal(g.turn,2);
  assert.equal(hand.act(g,2,'propose',null,24000),false);
  move(g,'call',null,25000);
  move(g,'propose',null,26000);
  move(g,'vote',true,27000,1);
  assert.equal(hand.act(g,1,'vote',true,28000),false);
  assert.equal(g.result,null);
  move(g,'vote',true,29000,2);
  assert.equal(g.result.reason,'全员同意，全场比牌');
});

test('表决超时不默认同意，选人超时只交棒，未操作超时弃牌，切后台后可补算多回合',()=>{
  const g=game(2);
  nextRound(g);
  move(g,'propose',null,10000);
  assert.equal(hand.expire(g,39999),false);
  hand.expire(g,40000);
  assert.equal(g.phase,'turn');
  move(g,'startDuel',null,45000);
  assert.equal(g.phase,'choosing');
  assert.equal(g.vote,null);
  assert.equal(g.deadline,60001);
  hand.expire(g,60001);
  assert.equal(g.turn,1);
  assert.equal(g.players[0].out,'');
  hand.expire(g,150001);
  assert.deepEqual(g.result.winners,[0]);
  assert.equal(g.players[1].out,'超时弃牌');
});

test('服务时钟负责过期，伪造时钟及过期命令无效，计时同步只推进一次',()=>{
  let now=1000;
  const request=createStore(Math.random,()=>crypto.randomUUID(),null,()=>now);
  const host=request({action:'create',title:'测试',limit:3,name:'甲',password:'112233'});
  const code=host.code,token=host.token;
  for(const name of ['乙','丙']){
    const m=request({action:'join',code,name,invite:host.invite});
    request({action:'ready',code,token:m.token,ready:true});
  }
  const sync=()=>request({action:'sync',code,token});
  const data=request({action:'start',code,token,version:sync().version});
  now=31000;
  assert.throws(()=>request({action:'move',move:'call',code,token,version:data.version,now:1}));
  assert.equal(sync().game.turn,1);
  assert.equal(sync().version,data.version+1);
  assert.equal(sync().game.deadline,61000);
});

test('各轮跟注和加注立即交棒，只有一对一扣分后进入选人状态',()=>{
  for(const seen of [true,false]) {
    const g=game();
    assert.equal(hand.act(g,0,'startDuel',null,1),false);
    nextRound(g);
    if(seen) move(g,'look');
    move(g,'call');
    assert.equal(g.turn,1);
    assert.equal(g.phase,'turn');
    assert.equal(g.players[0].paid,seen?4:3);
    assert.equal(hand.act(g,0,'compare',2,1),false);
    move(g,'raise',5);
    assert.equal(g.turn,2);
    if(seen) move(g,'look');
    const {deadline,pot}=g;
    move(g,'startDuel',0,4500);
    assert.equal(g.turn,2);
    assert.equal(g.phase,'choosing');
    assert.equal(g.pot,pot+(seen?10:5));
    assert.equal(g.deadline,deadline);
    for(const cmd of ['call','raise','startDuel','look','propose','fold'])
      assert.equal(hand.act(g,2,cmd,1,4501),false);
    move(g,'cancelDuel',null,5000);
    assert.equal(g.turn,3);
    assert.equal(g.players[2].out,'');
    assert.equal(g.pot,pot+(seen?10:5));
  }
});
