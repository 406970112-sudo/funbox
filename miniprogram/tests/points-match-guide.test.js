const test=require("node:test");
const assert=require("node:assert/strict");
const {matchMethods}=require("../packages/three-card/shared/points-match");

function mount(t, holdem) {
  let added=false;
  const calls=[];
  const room={matchId:2, match:{players:{2:{id:2,balance:10}}}, hand:{number:1,turn:1},code:"123456",
    ...(holdem ? {roomId:"hold-1"} : {chatId:"battle-1"})};
  const page={...matchMethods,room,active:true,api:{token:"user",current:()=>true},data:{holdem},
    live:()=>true, sync(){calls.push("sync");}};
  global.wx={
    checkIsAddedToMyMiniProgram:({success})=>success({added}),
    request({data,success}){calls.push(data);success({statusCode:200,data:{claimed:added,gain:added?500:0,roomVersion:added?4:0}});}
  };
  t.after(()=>{delete global.wx;});
  return {calls,page,add(){added=true;}};
}

test("两款积分赛检测未添加到已添加，回执触发同步且不在本地重复加分",async t=>{
  t.mock.timers.enable({apis:["Date"],now:10000});
  for (const holdem of [false,true]){
    const {page,calls,add}=mount(t,holdem);
    await page.tickMatch();
    const start={placement:"points",game:holdem?"holdem":"battle",code:"123456",roomId:holdem?"hold-1":"battle-1",added:false};
    assert.deepEqual(calls,[start]);
    t.mock.timers.tick(5000);
    await page.tickMatch();
    assert.equal(calls.length,1);
    add();
    t.mock.timers.tick(5000);
    await page.tickMatch();
    assert.deepEqual(calls,[start,{...start,added:true},"sync"]);
    assert.equal(page.room.match.players[2].balance,10);
    t.mock.timers.tick(5000);
    await page.tickMatch();
    assert.equal(calls.length,3);
  }
});

test("普通场不检测收藏，离场后丢弃之前的异步回调",async t=>{
  const {page,calls}=mount(t,false);
  const match=page.room.match;
  delete page.room.match;
  await page.tickMatch();
  assert.equal(calls.length,0);
  page.room.match=match;
  let complete;
  wx.checkIsAddedToMyMiniProgram=({success})=>{complete=success;};
  const pending=page.tickMatch();
  page.stopMatchGuide();
  complete({added:true});
  await pending;
  assert.equal(calls.length,0);
});
