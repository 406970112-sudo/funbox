const test = require("node:test");
const assert = require("node:assert/strict");
const { boardPage } = require("../utils/board-page");

let component;
global.Component = definition => { component = definition; };
require("../components/fb-prop-stage/index");
delete global.Component;

function mount(t, id, seconds) {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:100000 });
  global.wx = {
    getStorageSync() {}, showToast() {}, getWindowInfo:()=>({windowWidth:375,windowHeight:667}),
    request:opts=>opts.success({statusCode:200,data:{props:[{id:"tomato",usePrice:1}], balance:20}}),
  };
  const rules = require("../packages/"+id+"/match");
  const { play, initial } = require("../packages/"+id+"/table/play");
  const page = boardPage({ gameId:id, play, initial, rules });
  function setData(patch, cb) { Object.assign(this.data,patch); cb?.(); }
  const stage = { ...component.methods, data:structuredClone(component.data), setData };
  Object.assign(page, {
    setData, active:true, epoch:1, route:"packages/"+id+"/table/index", clockOffset:1200,
    _tplRuntime:{ live:()=>true }, selectComponent:key=>key==="#propStage" ? stage : null,
    api:{ current:()=>true, send:async()=>({code:page.game.code,version:page.game.version,now:page.now()}) },
  });
  page.data.motionClass = "motion-off";
  component.lifetimes.attached.call(stage);
  t.after(()=>{page.onHide();component.lifetimes.detached.call(stage);delete global.wx;});
  const game = {
    ...rules.localGame({first:"host",seconds},Date.now()+page.clockOffset),
    me:1, mode:"friend", code:"123456", version:1, voiceEpoch:1,
    members:[{id:1,name:"好友"},{id:2,name:"我"}],
  };
  page.showGame(game);
  return { page, stage, game };
}

for (const [id, title, opening, point] of [["gomoku","五子棋",112,0],["xiangqi","象棋",7067,1]]) {
  test(title+"好友落子后保留道具栏，提醒和棋盘计时同步，收起手势不会误落子", t=>{
    const {page,stage,game} = mount(t,id,30);
    stage.open(0);
    const area = page.data.area;
    t.mock.timers.tick(6000);
    assert.equal(stage.data.mode,"quick");
    page.showGame({...game,moves:[opening],version:2,startedAt:page.now()});
    assert.equal(page.data.canPlay,true);
    assert.equal(stage.data.mode,"quick");
    assert.equal(page.data.propTurn,true);
    assert.equal(stage.data.turn.left,30);
    assert.equal(stage.data.turn.back,"回棋盘");
    t.mock.timers.tick(25000);
    page.tick();
    assert.equal(page.data.remaining,5);
    assert.equal(stage.data.turn.left,5);
    assert.equal(stage.data.turn.urgent,true);
    assert.equal(stage.data.turn.danger,"超时判负");
    assert.equal(stage.data.mode,"quick");
    assert.deepEqual(page.data.area,area);
    const touch = () => {
      page.tapOutsideProps({});
      page.tapCell({currentTarget:{dataset:{point}}});
    };
    touch();
    assert.equal(stage.data.mode,"");
    assert.equal(page.data.selected,-1);
    touch();
    assert.equal(page.data.selected,point);
  });

  test(title+"不限时也能在自己回合互动，申请、切后台和结算收起，不因重连自动弹出",async t=>{
    const {page,stage,game} = mount(t,id,0);
    const mine = {...game,moves:[opening],version:2};
    page.showGame(mine);
    stage.open(0);
    assert.equal(stage.data.mode,"quick");
    assert.equal(page.data.propTurn,true);
    assert.equal(stage.data.turn.left,null);
    assert.equal(stage.data.turn.urgent,false);
    stage.returnTable();
    assert.equal(page.data.propTurn,false);
    assert.equal(page.data.propTray,false);
    page.openBoardProps({currentTarget:{dataset:{propSeat:0}}});
    assert.equal(stage.data.mode,"quick");
    page.showGame({...mine,offer:{by:0,action:"draw",until:page.now()+30000},version:3});
    assert.equal(stage.data.mode,"");
    page.showGame({...mine,version:4});
    stage.open(0);
    assert.equal(stage.data.mode,"quick");
    page.onHide();
    assert.equal(stage.data.mode,"");
    page.active = true;
    await page.sync();
    assert.equal(stage.data.mode,"");
    stage.open(0);
    assert.equal(stage.data.mode,"quick");
    page.showGame({...mine,phase:"result",version:5,reason:"和棋"});
    assert.equal(stage.data.mode,"");
  });

  test(title+"落子请求中断时立即让出重试入口，保留待同步落点", async t=>{
    const {page,stage,game} = mount(t,id,30);
    page.showGame({...game,moves:[opening],version:2});
    const move = id === "xiangqi" ? 1982 : 0;
    page.api.send = async () => { throw Error("offline"); };
    const submitting = page.command("move",{point:move});
    stage.open(0);
    assert.equal(stage.data.mode,"quick");
    await submitting;
    assert.equal(page.data.disconnected,true);
    assert.equal(page.data.pendingPoint,move % 100);
    assert.equal(stage.data.mode,"");
    assert.equal(page.data.propTray,false);
  });
}
