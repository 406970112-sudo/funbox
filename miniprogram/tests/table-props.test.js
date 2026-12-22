const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { PNG } = require("pngjs");
const { createHash } = require("node:crypto");
const P = require("../utils/table-props");
const { session, guestKey } = require("../utils/battle-api");

const catalog = { props:P.ids.slice(0,8).map((id,n)=>({id,name:P.names[n],
  unlockPrice:[0,10,0,0,10,20,0,10][n], usePrice:[1,2,1,1,2,3,1,2][n]})),
  limits:{ cooldownMs:800 }, ownedProps:[], balance:22 };
const event = id => ({ currentTarget:{ dataset:{ id } } });
let definition;
global.Component = c => { definition = c; };
require("../components/fb-prop-stage/index");
delete global.Component;

function mount(t, board=false) {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:100000 });
  const storage = { [guestKey]:"seat-key" }, calls=[];
  global.wx = {
    getStorageSync:key=>storage[key], setStorageSync:(key,v)=>{storage[key]=v;}, removeStorageSync:key=>{delete storage[key];},
    getWindowInfo:()=>({windowWidth:320,windowHeight:600}), showToast() {},
    login:o=>o.success({code:"login-code"}),
    request(o) {
      calls.push(o);
      let data;
      if (o.url.endsWith("/props/catalog")) data=structuredClone(catalog);
      else if (o.url.endsWith("/wechat/login")) data={accessToken:"wallet",user:{ id:"u",displayName:"用户" }};
      else if (o.url.endsWith("/props/unlock")) data={wallet:{balance:12},ownedProps:["cappuccino"]};
      else data={messages:[],now:Date.now(),balance:21};
      o.success({statusCode:200,data});
    },
  };
  const setData=function(patch, cb){Object.assign(this.data,patch);cb?.();};
  const c={...definition.methods,data:structuredClone(definition.data),setData};
  const g={code:"123456",members:[{id:1,name:"我"},{id:2,name:"小橘"}],me:0,voiceEpoch:1,phase:"playing",
    startedAt:Date.now(), seconds:30, hand:{turn:1,deadline:Date.now()+30000}};
  const page={data:{chatLast:0},room:g,game:g,api:session("home",board?"gomoku":undefined),setData,now:()=>Date.now(),
    selectComponent:()=>c,propLayout:require("../packages/three-card/table/prop-layout"),observeTableChat(){},...P.methods,
    createSelectorQuery(){return {selectAll(){return this;},select(){return this;},boundingClientRect(){return this;},
      exec(cb){cb([Array.from({length:7},(_,propSeat)=>({dataset:{propSeat},left:propSeat*32,top:100,width:44,height:44})),{top:440}]);}};}};
  definition.lifetimes.attached.call(c);
  page.updateProps(g,false,board);
  t.after(()=>{definition.lifetimes.detached.call(c);delete global.wx;});
  return { c,g,page,calls,storage };
}

test("六格默认四款按次付费与两款免费，移除下架项并分开保存棋牌排序", async t=>{
  const {c,page}=mount(t);
  await c.refresh();
  assert.deepEqual(c.data.quick.map(p=>p.id),["tomato","rose","egg","cheers","hurry","heart"]);
  assert.deepEqual(c.data.quick.map(p=>p.label),["1 积分","1 积分","1 积分","1 积分","免费","免费"]);
  c.open(1);c.edit();c.add(event("bomb"));c.slot(event(2));
  assert.equal(c.data.slots[2].id,"bomb");
  c.slot(event(2));c.move(event(-1));c.remove(event(0));c.finish(event("save"));
  assert.deepEqual(P.prefs().cards,["bomb","rose","cheers","hurry","heart"]);
  assert.equal(P.prefs().board,undefined);
  c.cat.props=c.cat.props.filter(p=>p.id!=="bomb");c.render();
  assert.equal(c.data.quick.length,4);
  assert.equal(c.data.mode,"quick");
  t.mock.timers.tick(5000);
  assert.equal(c.data.mode,"");
  assert.equal(page.data.propDot,null);
});

test("回合抢占编辑和未完成拖动，保存撤销栈，结算跨局恢复，最后五秒不影响加注",async t=>{
  const {c,g,page,calls}=mount(t);
  await c.refresh();
  c.open(1);c.edit();c.slot(event(1));c.move(event(-1));
  t.mock.timers.tick(6000);
  assert.equal(c.data.mode,"edit");
  const order=c.draft.order.slice();
  c.press();c.drag={from:1,to:3,moved:true};
  g.hand.turn=0;page.updateProps();
  assert.equal(c.data.mode,"");
  assert.equal(page.propInterrupted,true);
  c.drop({type:"touchend"});
  assert.deepEqual(c.draft.order,order);
  page.tapOutsideProps();
  assert.equal(page.propInterrupted,false);
  c.open(1);c.edit();assert.equal(c.data.mode,"quick");
  g.hand.deadline=Date.now()+5000;page.updateProps();
  assert.equal(c.data.mode,"");
  page.data.sheet="raise";page.data.price=7;c.open(1);page.updateProps();
  assert.equal(c.data.mode,"");
  assert.equal(page.data.price,7);assert.equal(page.data.sheet,"raise");
  page.data.sheet="";g.hand.turn=1;page.updateProps();
  assert.equal(page.data.propDot,1);
  assert.equal(c.data.mode,"");
  c.open(1);c.edit();g.hand.turn=-1;page.updateProps();
  assert.equal(c.data.mode,"");
  g.hand.turn=1;page.updateProps();c.open(1);c.edit();c.undo();
  assert.equal(c.draft.order[0],"tomato");
  c.finish(event("cancel"));assert.equal(c.draft,null);
  assert.ok(calls.every(o=>!o.data?.action));
});

test("游客登录保持原座位，手动确认后才消费，普通对局命令仍用原凭证",async t=>{
  const {c,page,calls}=mount(t);
  await c.refresh();c.open(1);
  await c.send(c.data.quick[0]);assert.equal(c.data.mode,"login");
  await c.login();
  assert.equal(c.data.mode,"confirm");
  assert.ok(page.api.current());assert.equal(page.api.token,"");
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
  await c.send(c.data.chosen,true);
  const req=calls.find(o=>o.data?.action==="prop");
  assert.equal(req.data.expectedUsePrice,1);assert.equal(req.data.targetSeat,1);
  assert.equal(req.header["X-Battle-Key"],"seat-key");
  assert.equal(req.header["X-Battle-Seat"],"guest");
  assert.equal(req.header.Authorization,"Bearer wallet");
  await page.api.send({action:"sync"});
  assert.equal(calls.at(-1).header.Authorization,undefined);
  assert.equal(calls.at(-1).header["X-Battle-Key"],"seat-key");
  assert.equal(c.data.balance,21);
});

test("游客免费贴纸兼容旧协议，永久解锁不会自动发送",async t=>{
  const {c,calls}=mount(t);await c.refresh();c.open(1);
  await c.send(c.data.quick[4]);assert.equal(calls.at(-1).data.sticker,19);
  assert.equal(calls.at(-1).data.chatTarget,1);
  assert.equal(calls.at(-1).data.action,"chat");
  c.close();c.open(1);await c.send(c.data.list[1]);await c.login();
  assert.equal(c.data.chosen.locked,true);
  await c.send(c.data.chosen,true);
  assert.equal(c.data.balance,12);assert.equal(c.data.chosen.locked,false);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
});

test("棋局只显示联机道具，回敬 3.5 秒，过期、重复和关闭特效的事件只入记录",async t=>{
  const {c,page,g}=mount(t,true);await c.refresh();
  assert.equal(c.data.quick.length,4);
  assert.ok(c.data.list.every(p=>!p.sticker));
  const m={id:1,seat:1,target:0,propId:"tomato",at:Date.now()-2600};
  c.events([m],Date.now());assert.equal(c.data.effects.length,0);
  c.events([{...m,id:2,at:Date.now()},{...m,id:3,at:Date.now()+800}],Date.now());
  assert.equal(c.data.reply.id,"tomato");assert.equal(c.data.effects[0].combo,2);
  assert.equal(c.data.effects.length,1);
  t.mock.timers.tick(3500);assert.equal(c.data.reply,null);
  P.prefs({receive:false});
  c.events([{...m,id:4,at:Date.now()},{...m,id:4,at:Date.now()}],Date.now());
  assert.equal(c.data.effects.length,0);assert.equal(page.data.propHistory.length,4);
  g.startedAt=Date.now()-25000;page.updateProps(g,true,true);c.open(1);
  assert.equal(c.data.mode,"");assert.ok(page.data.propBlocked);
});
test("在线图集、八帧命中与音效首发摘要，入口图在浅深底色可辨",()=>{
  const seed=require("../config/asset-seed");
  const source=require("../../frontend/scripts/mini-asset-source.cjs");
  const keys=Object.keys(seed).filter(k=>k.startsWith("table-props/"));
  assert.equal(keys.length,20);
  for(const key of keys){
    const bytes=fs.readFileSync(source(key));
    assert.equal(createHash("sha1").update(bytes).digest("hex"),seed[key]);
    assert.match(key,/^table-props\/[a-z-]+\.(png|mp3)$/);
    if(key.endsWith(".mp3")){assert.ok(bytes.length>=4000 && bytes.length<=14336);continue;}
    const {width,height,data}=PNG.sync.read(bytes);
    const [w,h,kb]=key.includes("admin-")?[128,128,12]:key.includes("props-icons")?[960,480,90]:key.includes("friends")?[736,736,175]:[1536,192,55];
    assert.deepEqual([width,height],[w,h]);assert.ok(bytes.length<=kb*1024,key);
    let transparent=0, dark=0, light=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]===0)transparent++;
      if(data[i+3]>190){
        const luma=data[i]*.21+data[i+1]*.72+data[i+2]*.07;
        if(luma<120)dark++;
        if(luma>145)light++;
      }
    }
    assert.ok(transparent>w*h*.1 && dark>0 && light>0,key);
    if(key.endsWith("admin-icon.png"))assert.ok(dark>w*h*.12 && light>w*h*.05);
  }
  assert.ok(!fs.existsSync(path.resolve(__dirname,"../assets/table-props")));
});

test("点头像切换或收起，捕获触摸不提前关闭，选人比牌优先", async t=>{
  const {c,page,g}=mount(t);
  await c.refresh();
  const { openChatReactions }=require("../packages/three-card/table/chat").chatMethods;
  page.data.chatReady=true;
  page.canChooseOpponent=()=>true;
  g.members.push({id:3,name:"小兔"});
  let compared;
  page.selectOpponent=e=>{compared=e.currentTarget.dataset.n;};
  const tap=i=>{
    const e={mark:{prop:"1"},currentTarget:{dataset:{i,n:i}}};
    page.tapOutsideProps(e);
    openChatReactions.call(page,e);
  };
  tap(1);
  assert.equal(page.data.propTarget,1);
  assert.equal(c.data.mode,"quick");
  assert.equal(compared,undefined);
  tap(2);
  assert.equal(c.data.name,"小兔");
  assert.equal(page.data.propTarget,2);
  c.all();
  c.choose(event("rose"));
  c.back();
  assert.equal(c.data.mode,"quick");
  assert.equal(c.data.chosen,null);
  tap(2);
  assert.equal(c.data.mode,"");
  assert.equal(page.data.propTarget,null);
  tap(1);
  page.tapOutsideProps({mark:{}});
  assert.equal(c.data.mode,"");
  page.data.duel={target:-1};
  tap(2);
  assert.equal(compared,2);
  assert.equal(c.data.mode,"");
});

test("快速切换头像和外部点击不会让晚到的定位结果重新弹出", async t=>{
  const {c,page,g}=mount(t);
  await c.refresh();
  const callbacks=[];
  c.measure=fn=>callbacks.push(fn);
  g.members.push({id:3,name:"小兔"});
  const points={1:{x:40,y:65,h:44,w:44},2:{x:270,y:65,h:44,w:44}};
  c.open(1);c.open(2);
  callbacks[1](points,{});
  callbacks[0](points,{});
  assert.equal(page.data.propTarget,2);
  c.open(1);page.tapOutsideProps();
  callbacks[2](points,{});
  assert.equal(c.data.mode,"");
  assert.equal(page.data.propTarget,null);
});

test("四人桌在头像旁保留六格，满桌及德州避开底池、公共牌、头像和手牌", ()=>{
  const layout=require("../packages/three-card/table/prop-layout");
  const center={x:195,y:106,w:66,h:66},left={...center,x:62,y:257},right={...left,x:328};
  const frame={w:390,h:714,points:{1:center,2:left,3:right},bar:{bottom:56},pot:{bottom:338},hand:{top:442},dock:{top:549}};
  const box=(count,a,holdem=false,patch={})=>layout.call({data:{count,holdem,mode:"table"}},{...frame,a,...patch},6);
  const top=box(4,center);
  assert.deepEqual([top.kind,top.width,top.height,top.scale],["bubble",142,132,1]);
  assert.ok(top.left>=center.x+33 && top.top>=frame.bar.bottom);
  assert.equal(top.arrowX,0);
  const turn={left:143,right:247};
  assert.ok(box(4,center,false,{turn}).left>turn.right);
  const beside=box(4,left,false,{turn});
  assert.ok(beside.left+beside.width*beside.scale<turn.left);
  for (const a of [left,right]) {
    const b=box(4,a);
    assert.ok(b.left<a.x && b.left+b.width>a.x && b.top+b.height<=a.y-a.h/2);
    assert.equal(b.arrowY,b.height);
  }
  for(const count of [3,5,6,7,8]){
    const b=box(count,center);
    assert.equal(b.kind,"packed");
    assert.ok(b.top>frame.pot.bottom && b.top+b.height*b.scale<frame.hand.top);
  }
  for(const [w,gap,count,kind] of [[390,78,4,"strip"],[390,78,6,"crowded"],[320,56,4,"crowded"],[320,56,6,"crowded"]]){
    const points={1:{x:w*.15,y:363,w:50,h:50}};
    const b=box(count,center,true,{w,hand:{top:338+gap},points});
    assert.equal(b.kind,kind);
    assert.ok(b.top>338 && b.top+b.height*b.scale<338+gap);
    assert.ok(b.left>=0 && b.left+b.width*b.scale<=w);
    if(count>4) assert.ok(b.left>points[1].x+25);
  }
});

test("棋类联机互动不遮挡棋盘，点击自己的头像可登录", async t=>{
  const {c,page}=mount(t,true);
  await c.refresh();
  const tap=propSeat=>page.openBoardProps({currentTarget:{dataset:{propSeat}}});
  c.measure=fn=>fn({1:page.data.chess ? {x:38,y:60,w:40,h:40} : {x:285,y:80,w:38,h:38}},
    {bar:{left:250},pot:{top:page.data.chess?100:158}});
  for (const chess of [true,false]) {
    page.data.chess=chess;
    tap(1);
    const b=c.data.box;
    assert.ok(b.left>=0 && b.left+b.width*b.scale<=(chess?250:320));
    assert.ok(b.top+b.height*b.scale<=(chess?100:158));
    assert.equal(c.data.quick.length,4);
    tap(1);
    assert.equal(page.data.propTarget,null);
  }
  tap(0);
  assert.equal(c.data.mode,"login");
});

test("五个入口只保留头像操作，不再渲染互动角标或草稿红点",()=>{
  for(const name of ["three-card/table/index","three-card/table/lobby","three-card/holdem/index","xiangqi/table/index","gomoku/table/index"]){
    const markup=fs.readFileSync(path.join(__dirname,"../packages",name+".wxml"),"utf8");
    assert.doesNotMatch(markup,/prop-cue|prop-hand|prop-red|data-cue/);
    assert.match(markup,/<view [^>]*mark:prop="1"[^>]*>/);
    assert.match(markup,/prop-focus/);
    assert.match(markup,/loginProps/);
  }
});
