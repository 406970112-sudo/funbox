const { test }=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createStore,canStart}=require('./room');
function setup(limit=6) {
  const request=createStore(Math.random,crypto.randomUUID);
  const host=request({action:'create',name:'小北',title:'周末好友局',limit,password:'0612'});
  const send=(player,action,fields={})=>request({code:host.code,token:player?.token,action,...fields});
  const join=name=>send(null,'join',{name,invite:host.invite});
  const sync=player=>send(player,'sync');
  const start=()=>send(host,'start',{version:sync(host).version});
  return {host,send,join,sync,start};
}

test('房间上限 3～8，昵称校验，房主需等至少两名好友准备',()=>{
  for(const n of [2,9,3.5,'3'])assert.throws(()=>setup(n));
  const {host,send,join,sync,start}=setup();
  assert.match(host.code,/^\d{6}$/);
  assert.throws(()=>join('小北'));
  assert.throws(()=>join('<img>'));
  assert.throws(()=>join('  '));
  assert.throws(start);
  const a=join('阿哲');
  send(a,'ready',{ready:true});
  assert.throws(start);
  const b=join('小云');
  assert.throws(start);
  const all=send(b,'ready',{ready:true});
  assert.ok(canStart(all.members));
  assert.throws(()=>send(b,'start',{version:all.version}));
  send(a,'ready',{ready:false});
  assert.throws(start);
  send(a,'ready',{ready:true});
  assert.throws(()=>send(host,'start',{version:all.version}));
  assert.equal(start().game.players.length,3);
  assert.throws(()=>join('新玩家'));
  assert.throws(()=>send(b,'leave'));
  assert.throws(()=>send(a,'close'));
  assert.throws(()=>sync(null));
});

test('私牌视图、重复命令、弃牌隐藏、局末重新准备',()=>{
  const {host,send,join,sync,start}=setup(3);
  const a=join('甲'),b=join('乙');
  for(const m of [a,b])send(m,'ready',{ready:true});
  assert.throws(()=>join('丙'));
  const first=start();
  assert.ok(first.game.players.every(p=>!p.cards));
  const look=send(host,'move',{move:'look',version:first.version});
  assert.equal(look.game.players[0].cards.length,3);
  assert.equal(sync(a).game.players[0].cards,null);
  assert.throws(()=>send(a,'move',{move:'call',version:look.version}));
  const call=()=>send(host,'move',{move:'call',version:look.version});
  const second=call();assert.throws(call);
  assert.equal(sync(b).game.pot,5);
  const third=send(a,'move',{move:'fold',version:second.version});
  const end=send(b,'move',{move:'fold',version:third.version});
  assert.deepEqual(end.game.result.winners,[0]);
  assert.equal(sync(host).game.players[1].cards,null);
  assert.throws(()=>send(a,'return',{version:end.version}));
  const lobby=send(host,'return',{version:end.version});
  assert.deepEqual(lobby.members.map(m=>m.ready),[true,false,false]);
  assert.throws(start);
  send(a,'leave');assert.throws(()=>sync(a));
  assert.equal(sync(b).me,1);
  assert.equal(sync(b).previous.me,2);
  assert.equal(join('丙').previous,undefined);
  assert.throws(()=>send(host,'close'));
  send(host,'settle',{version:sync(host).version,rate:'1'});
  assert.equal(sync(b).final.cents,100);
});

for(let limit=3;limit<=8;limit++)test(limit+' 人全部入座、准备、打满五轮仍需同意才能开牌',()=>{
  const {host,send,join,sync,start}=setup(limit);
  const seats=[host];
  for(let i=1;i<limit;i++){
    const guest=join('成员'+i);
    seats.push(guest);
    send(guest,'ready',{ready:true});
  }
  assert.equal(new Set(sync(host).members.map(m=>m.avatar)).size,limit);
  assert.ok(sync(host).members.every(m=>!m.token));
  let room=start();
  for(let round=1;round<=5;round++)for(const m of seats){
    assert.equal(room.game.round,round);
    room=send(m,'move',{move:'call',version:room.version});
    assert.equal(room.game.phase,'turn');
  }
  assert.equal(room.game.result,null);
  assert.equal(room.game.pot,limit*6);
  room=send(host,'move',{move:'raise',value:5,version:room.version});
  room=send(seats[1],'move',{move:'propose',version:room.version});
  const voteVersion=room.version;
  for (const m of seats.filter(m=>m!==seats[1])) {
    room=send(m,'move',{move:'vote',version:voteVersion,voteVersion,value:true});
  }
  assert.equal(room.game.result.amount,limit*6+5);
  for(const m of seats)assert.deepEqual(sync(m).game.result,room.game.result);
});

function finishedRoom(count,winner) {
  const room=setup(count);
  const {host,send,start,sync,join}=room;
  const seats=[host];
  for(let i=1;i<count;i++) {
    const guest=join('玩家'+i);
    seats.push(guest);
    send(guest,'ready',{ready:true});
  }
  let r=start();
  assert.throws(()=>send(host,'rematch',{version:r.version}));
  while (!r.game.result) {
    const i=r.game.turn;
    r=send(seats[i],'move',{move:i===winner?'call':'fold',version:r.version});
  }
  assert.deepEqual(r.game.result.winners,[winner]);
  const invite=()=>send(host,'rematch',{version:sync(host).version});
  const reply=(i,version,value=true)=>send(seats[i],'respond',{version,rematchVersion:version,value});
  return {...room,seats,invite,reply};
}

for (const count of [3,4,5,6,7,8]) test(count+' 人同桌续局从任意赢家的下一席开始，绕过房主不提前换轮',()=>{
  for(let winner=0;winner<count;winner++) {
    const {host,send,sync,seats,invite,reply}=finishedRoom(count,winner);
    assert.throws(()=>send(seats[1],'rematch',{version:sync(host).version}));
    const {version}=invite();
    assert.throws(invite);
    assert.throws(()=>reply(0,version));
    assert.throws(()=>reply(1,version-1));
    assert.throws(()=>reply(1,version,'true'));
    for(let i=1;i<count;i++) {
      const r=reply(i,version);
      if(i<count-1) {
        assert.equal(r.game.number,1);
        assert.equal(r.game.rematch.yes.length,i+1);
      }
      assert.throws(()=>reply(i,version));
    }
    let r=sync(host);
    const first=(winner+1)%count;
    assert.equal(r.game.starter,first);
    assert.equal(r.game.number,2);
    assert.equal(r.game.pot,count);
    assert.equal(r.game.rematch,undefined);
    assert.ok(r.game.players.every(p=>!p.cards && !p.seen && !p.out && p.balance===99));
    assert.equal(r.previous.number,1);
    assert.ok(r.previous.players.every(p=>!p.cards));
    for(let j=0;j<count;j++) {
      const i=(first+j)%count;
      assert.equal(r.game.turn,i);
      assert.equal(r.game.round,1);
      assert.equal(r.game.phase,'turn');
      r=send(seats[i],'move',{version:r.version,move:'call'});
    }
    assert.equal(r.game.round,2);
    assert.equal(r.game.turn,first);
    assert.ok(r.game.players.every(p=>p.blindFirst));
    r=send(seats[first],'move',{move:'fold',version:r.version});
    for(let j=1;j<count;j++) {
      const actor=seats[(first+j)%count];
      r=send(actor,'move',{move:'call',version:r.version});
      assert.equal(r.game.phase,'turn');
    }
    assert.equal(r.game.round,3);
    assert.equal(r.game.turn,(first+1)%count);
  }
});

test('续局被拒绝保留结算，回房后赢家下一席离开则顺延，旧邀请失效',()=>{
  const {host,seats,send,invite,reply,start,sync}=finishedRoom(4,1);
  const {version}=invite();
  const declined=reply(3,version,false);
  assert.equal(declined.game.rematch.declined,3);
  assert.deepEqual(sync(host).game.result.winners,[1]);
  assert.throws(()=>reply(2,version));
  send(host,'return',{version:declined.version});
  send(seats[2],'leave');
  for(const guest of [seats[1],seats[3]]) send(guest,'ready',{ready:true});
  const r=start();
  assert.equal(r.game.players[r.game.turn].name,seats[3].members[3].name);
  assert.throws(()=>reply(1,version));
});

test('房主取消续局后不会因迟到的回应自动开局',()=>{
  const {host,send,invite,reply,sync}=finishedRoom(3,2);
  const {version}=invite();
  const agreed=reply(1,version);
  send(host,'return',{version:agreed.version});
  assert.throws(()=>reply(2,version));
  assert.equal(sync(host).game,undefined);
  assert.equal(sync(host).previous.number,1);
});

test('邀请凭证和手动密码都能预览、入座，只有房主能查看房间密码',()=>{
  const {host,send,sync}=setup();
  assert.equal(sync(host).password,'0612');
  for(const action of ['preview','join']) {
    for(const fields of [{},{password:612},{password:'1111'},{invite:'无效'},{invite:host.token}])
      assert.throws(()=>send(null,action,{name:'甲',...fields}));
  }
  const invited=send(null,'preview',{invite:host.invite});
  const manual=send(null,'preview',{password:'0612'});
  assert.deepEqual(invited,manual);
  for(const field of ['invite','token','password']) assert.equal(invited[field],undefined);
  const a=send(null,'join',{name:'甲',invite:host.invite});
  const b=send(null,'join',{name:'乙',password:'0612'});
  assert.equal(sync(a).password,undefined);
  assert.equal(b.password,undefined);
  assert.equal(b.members.length,3);
  assert.ok(b.members.every(m=>!m.token));
});

test('建房仅允许 4～6 位数字密码，不在不同房间复用邀请凭证',()=>{
  const request=createStore(Math.random,crypto.randomUUID);
  const args={action:'create',name:'甲',limit:4,title:'好友局'};
  for(const password of [undefined,'','123','1234567','abcd',12345])
    assert.throws(()=>request({...args,password}));
  const first=request({...args,password:'0000'});
  const second=request({...args,password:'123456'});
  assert.throws(()=>request({action:'preview',code:second.code,invite:first.invite}));
  request({action:'close',code:first.code,token:first.token});
  assert.throws(()=>request({action:'preview',code:first.code,invite:first.invite}));
});

test('八人续局同时看到邀请，同版本乱序响应，不等上一席，最终只发一局',()=>{
  const {host,sync,seats,invite,reply}=finishedRoom(8,3);
  const {version}=invite();
  for(const player of seats) assert.deepEqual(sync(player).game.rematch,{version,yes:[0],declined:null});
  const order=[7,5,3,6,1,4,2];
  for(const id of order.slice(0,-1)) {
    const r=reply(id,version);
    assert.equal(r.game.number,1);
    assert.equal(r.game.rematch.yes.at(-1),id);
    assert.throws(()=>reply(id,version));
  }
  reply(order.at(-1),version);
  assert.throws(()=>reply(2,version));
  for(const seat of seats) {
    const game=sync(seat).game;
    assert.equal(game.number,2);
    assert.equal(game.turn,4);
  }
  assert.equal(sync(host).game.pot,8);
});

test('全场比牌支持同版本乱序表决，拒绝后先前的同意不能用于下次表决',()=>{
  const {host,join,send,start,sync}=setup(4);
  const seats=[host,join('乙'),join('丙'),join('丁')];
  seats.slice(1).forEach(m=>send(m,'ready',{ready:true}));
  let r=start();
  const move=(i,move,value)=>r=send(seats[i],'move',{move,value,version:r.version});
  const vote=(i,version,value)=>r=send(seats[i],'move',{move:'vote',version,voteVersion:version,value});
  move(0,'raise',5);
  for(const i of [1,2,3]){
    assert.throws(()=>move(i,'propose'),/当前不能这样行动/);
    assert.equal(sync(host).game.vote,null);
    move(i,'call');
  }
  move(0,'call');
  const v1=move(1,'propose').version;
  for(const seat of seats) assert.deepEqual(sync(seat).game.vote.yes,[1]);
  vote(3,v1,true);
  assert.throws(()=>vote(3,v1,true));
  vote(0,v1,false);
  assert.throws(()=>vote(2,v1,true));
  move(1,'call');
  const v2=move(2,'propose').version;
  assert.throws(()=>send(host,'move',{move:'vote',version:v2,voteVersion:v1,value:true}));
  for(const i of [3,1,0]) vote(i,v2,true);
  assert.equal(sync(host).game.result.reason,'全员同意，全场比牌');
});

test('多局只入账一次，换人同名不混账',()=>{
  const {host,send,join,start,sync,seats}=finishedRoom(3,2);
  const one=sync(host);
  assert.equal(one.records.length,1);
  assert.equal(one.records[0].players.length,3);
  assert.ok(one.records[0].players.every(p=>!('cards' in p || 'token' in p)));
  send(host,'return',{version:one.version});
  send(seats[1],'leave');
  const newGuest=join('玩家1');
  for(const seat of [seats[2],newGuest]) send(seat,'ready',{ready:true});
  let next=start();
  assert.equal(next.records.length,1);
  assert.equal(next.game.turn,0);
  for(const seat of [host,seats[2]]) next=send(seat,'move',{move:'fold',version:next.version});
  assert.equal(next.records.length,2);
  assert.equal(next.records[1].players.at(-1).pid,4);
  const final=send(host,'settle',{rate:'1.25',version:next.version});
  assert.equal(final.final.rows.length,4);
  assert.equal(final.final.rows.filter(p=>p.name==='玩家1').length,2);
  assert.equal(final.final.rows.reduce((t,p)=>t+p.net,0),0);
  assert.equal(final.final.rows.reduce((t,p)=>t+p.amount,0),0);
  assert.deepEqual(sync(newGuest).final,final.final);
  assert.equal(sync(host).records.length,2);
});

test('仅房主可按已核对版本散房，解散只读，邀请和重复结算失效',()=>{
  const {host,seats,send,invite,reply,sync,join}=finishedRoom(3,0);
  const initial=sync(host);
  assert.throws(()=>send(seats[1],'settle',{rate:'1',version:initial.version}));
  for(const rate of ['0','-1','0.005','N/A','10001']) assert.throws(()=>send(host,'settle',{rate,version:initial.version}));
  const v=invite().version;
  assert.throws(()=>send(host,'settle',{rate:'1',version:initial.version}));
  reply(2,v);reply(1,v);
  const current=sync(host);
  assert.equal(current.records.length,1);
  const end=send(host,'settle',{rate:'0.5',version:current.version});
  assert.equal(end.final.excluded,2);
  assert.equal(end.records.length,1);
  assert.equal(end.final.cents,50);
  assert.equal(end.invite,undefined);
  assert.equal(end.password,undefined);
  for(const action of ['close','settle','start','move','return','rematch','respond'])
    assert.throws(()=>send(host,action,{rate:'1',version:end.version}));
  assert.throws(()=>join('路人'));
  assert.deepEqual(sync(seats[2]).final,end.final);
});

test('按麻将单价计算整桌净分，喜钱不重复累加，半分币尾差守恒',()=>{
  const {totals,calculate}=require('./ledger');
  const records=[{players:[
    {pid:1,base:3,bonus:1.5,net:4.5,won:true},
    {pid:2,base:-2,bonus:-.5,net:-2.5,won:false},
    {pid:3,base:-1,bonus:-1,net:-2,won:false}]}];
  assert.deepEqual(totals(records).map(p=>p.net),[4.5,-2,-2.5]);
  assert.deepEqual(calculate(records,'0.50').rows.map(p=>p.amount),[225,-100,-125]);
  const result=calculate(records,'0.01');
  assert.equal(result.rounded,true);
  assert.deepEqual(result.rows.map(p=>p.amount),[5,-2,-3]);
  assert.equal(result.rows.reduce((n,p)=>n+p.amount,0),0);
});

test('连续超时结算也写入第一局，重复同步不重复计分',()=>{
  let now=0;
  const service=createStore(Math.random,crypto.randomUUID,null,()=>now);
  const host=service({action:'create',name:'甲',title:'时钟',password:'1234',limit:3});
  const {code,invite,token}=host;
  const sync=()=>service({action:'sync',code,token});
  for(const name of ['乙','丙']){
    const m=service({action:'join',code,invite,name});
    service({action:'ready',ready:true,code,token:m.token});
  }
  service({action:'start',code,token,version:sync().version});
  now=61000;
  assert.equal(sync().records.length,1);
  assert.equal(sync().records.length,1);
  assert.deepEqual(sync().records[0].players.map(p=>p.net),[-1,-1,2]);
});

test('分享卡只带麻将记分的邀请凭证，直接入座，重复点击恢复原座及准备状态',()=>{
  const {buildInviteContent,extractInviteToken}=require('../../miniprogram/utils/invite');
  const rooms=createStore(Math.random,crypto.randomUUID);
  const host=rooms({action:'create',name:'小北',title:'好友局',limit:3,password:'1234'});
  const path=buildInviteContent(host.invite);
  assert.equal(path,'/pages/score/room/index?invite='+host.invite);
  const card={action:'join',invite:extractInviteToken(path),fromShare:true};
  assert.throws(()=>rooms({...card,invite:'invalid'}));
  assert.throws(()=>rooms({...card,code:host.code,invite:undefined,password:'1234'}));
  const guest=rooms(card);
  assert.equal(guest.me,1);
  assert.equal(guest.members[1].name,'小芸');
  assert.equal(guest.invite,undefined);
  assert.equal(guest.password,undefined);
  const code=guest.code,token=guest.token;
  rooms({action:'rename',code,token,name:'星星'});
  rooms({action:'ready',code,token,ready:true});
  const third=rooms({...card,name:'星星'});
  assert.notEqual(third.members[2].name,'星星');
  const full=rooms({action:'ready',code,token:third.token,ready:true});
  assert.throws(()=>rooms(card),/已满/);
  const back=rooms({...card,token});
  assert.equal(back.version,full.version);
  assert.equal(back.me,1);
  assert.equal(back.members[1].name,'星星');
  assert.equal(back.members[1].ready,true);
  rooms({action:'start',code,token:host.token,version:back.version});
  assert.equal(rooms({...card,token}).game.number,1);
  assert.throws(()=>rooms(card),/已开始/);
});

test('扫码先确认昵称，房间码手动加入校验密码，解散后分享卡失效',()=>{
  const rooms=createStore(Math.random,crypto.randomUUID);
  const host=rooms({action:'create',name:'房主',title:'试玩',limit:4,password:'0009'});
  const {code,invite,token}=host;
  assert.equal(rooms({action:'preview',invite}).members.length,1);
  assert.throws(()=>rooms({action:'join',invite,name:''}));
  assert.equal(rooms({action:'join',invite,name:'好友甲'}).me,1);
  assert.throws(()=>rooms({action:'join',code,password:'009',name:'好友乙'}));
  assert.equal(rooms({action:'join',code,password:'0009',name:'好友乙'}).me,2);
  rooms({action:'close',code,token});
  assert.throws(()=>rooms({action:'join',invite,fromShare:true}));
});
