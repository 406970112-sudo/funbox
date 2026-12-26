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
    _tplRuntime:{live:()=>true,async guestGameLogin(){}},
    selectComponent:()=>c,observeTableChat(){},...P.methods,
    createSelectorQuery(){return {selectAll(){return this;},select(key){this.key=key;return this;},boundingClientRect(){return this;},
      exec(cb){
        if (this.key===".board") return cb([{height:116,top:484,bottom:600},[{bottom:396}],{bottom:479}]);
        if (this.key.endsWith("dock")) return cb([{height:119,top:481,bottom:600},[{bottom:340},{bottom:251}]]);
        cb([Array.from({length:7},(_,propSeat)=>({dataset:{propSeat},left:propSeat*32,top:100,width:44,height:44})),
          {left:100,top:410,width:120,height:60}]);
      }};}};
  definition.lifetimes.attached.call(c);
  page.updateProps(g,false,board);
  t.after(()=>{definition.lifetimes.detached.call(c);delete global.wx;});
  return { c,g,page,calls,storage };
}

test("六格默认四款按次付费与两款免费，移除下架项并分开保存棋牌排序", async t=>{
  const {c,page}=mount(t);
  await c.refresh();
  assert.deepEqual(c.data.quick.map(p=>p.id),["heart","hurry","tomato","rose","egg","cheers"]);
  assert.deepEqual(c.data.quick.map(p=>p.label),["免费","免费","1 积分","1 积分","1 积分","1 积分"]);
  c.open(1);c.edit();c.add(event("bomb"));c.slot(event(2));
  assert.equal(c.data.slots[2].id,"bomb");
  c.slot(event(2));c.move(event(-1));c.remove(event(0));c.finish(event("save"));
  assert.deepEqual(P.prefs().threeCard,["bomb","hurry","rose","egg","cheers"]);
  assert.equal(P.prefs().gomoku,undefined);
  c.cat.props=c.cat.props.filter(p=>p.id!=="bomb");c.render();
  assert.equal(c.data.quick.length,4);
  assert.equal(c.data.mode,"quick");
  t.mock.timers.tick(5000);assert.equal(c.data.mode,"quick");
  c.outside();
  assert.equal(c.data.mode,"");
  assert.equal(page.data.propDot,null);
});

test("从对局设置编辑，保存更新前三项预览，取消保留原顺序，轮到自己时不弹回设置", async t=>{
  const {c,page,g}=mount(t);
  page.data.propPreview=[];
  await c.refresh();
  const preview=()=>page.data.propPreview.map(p=>p.id);
  const edit=()=>{
    page.data.sheet="settings";
    page.editProps({currentTarget:{dataset:{returnSheet:"settings"}}});
    assert.equal(page.data.sheet,"");
    assert.equal(c.data.mode,"edit");
  };
  assert.deepEqual(preview(),["heart","hurry","tomato"]);
  edit();
  assert.equal(c.data.activePreset,0);
  c.slot(event(0));c.move(event(1));
  assert.equal(c.data.activePreset,-1);
  c.finish(event("save"));
  assert.equal(page.data.sheet,"settings");
  assert.deepEqual(preview(),["hurry","heart","tomato"]);
  edit();
  c.preset(event(1));assert.equal(c.data.activePreset,1);
  c.finish(event("cancel"));
  assert.equal(page.data.sheet,"settings");
  assert.deepEqual(preview(),["hurry","heart","tomato"]);
  edit();
  c.remove(event(0));
  g.hand.turn=0;page.updateProps();
  assert.equal(page.data.sheet,"");
  assert.equal(c.data.mode,"");
  assert.equal(page.data.propDot,1);
  g.hand.turn=1;page.updateProps();c.open(1);c.edit();c.finish(event("cancel"));
  assert.equal(page.data.sheet,"");
  assert.equal(c.data.mode,"quick");
});

test("设置入口和常用格居中，移除按钮不占用图标与名称的布局空间", ()=>{
  const table=fs.readFileSync(path.join(__dirname,"../packages/three-card/table/index.wxss"),"utf8");
  const css=fs.readFileSync(path.join(__dirname,"../components/fb-prop-stage/index.wxss"),"utf8");
  assert.match(table,/\.pref-row\s*\{[^}]*display:flex;align-items:center;justify-content:space-between/);
  assert.match(table,/\.pref-preview\s*\{[^}]*align-items:center/);
  assert.match(css,/\.edit-sheet \.heading\s*\{[^}]*grid-template-columns:1fr auto 1fr/);
  assert.match(css,/\.slot\b[^{}]*\{[^}]*display:flex;align-items:center/);
  assert.match(css,/\.slot\b[^{}]*\{[^}]*flex-direction:column;[^}]*justify-content:center/);
  assert.match(css,/\.remove\s*\{[^}]*position:absolute/);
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
  c.open(1);c.edit();assert.equal(c.data.mode,"");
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
  assert.equal(c.draft.order[0],"heart");
  c.finish(event("cancel"));assert.equal(c.draft,null);
  assert.ok(calls.every(o=>!o.data?.action));
});

test("游客登录保持原座位，重新点击才消费，普通对局命令仍用原凭证",async t=>{
  const {c,page,calls}=mount(t);
  await c.refresh();c.open(1);
  c.choose(event("tomato"));
  assert.equal(c.data.pay.action,"login");assert.equal(c.data.mode,"login");
  await c.login();
  assert.equal(c.data.mode,"quick");
  assert.ok(page.api.current());assert.equal(page.api.token,"");
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
  await c.choose(event("tomato"));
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

test("登录后等待新账号的入口权限，拒绝时不刷新钱包或继续操作", async t => {
  const { c, page, calls } = mount(t);
  await c.refresh();
  c.open(1);
  c.choose(event("tomato"));
  const before = calls.filter(req => req.url.endsWith("/props/catalog")).length;
  let finish, checking = false;
  const started = new Promise(resolve => {
    page._tplRuntime = {
      live: () => !checking,
      guestGameLogin() {
        checking = true;
        resolve();
        return new Promise(done => { finish = done; });
      },
    };
  });
  const pending = c.login();
  await started;
  assert.equal(c.available(), false);
  c.resume();
  await c.refresh();
  assert.equal(page.data.propGuest, true);
  finish();
  await pending;
  assert.equal(page.data.propGuest, true);
  assert.equal(calls.filter(req => req.url.endsWith("/props/catalog")).length, before);
  assert.equal(calls.some(req => req.data?.action === "prop"), false);
});

test("游客免费贴纸兼容旧协议，永久解锁不会自动发送",async t=>{
  const {c,calls}=mount(t);await c.refresh();c.open(1);
  await c.choose(event("hurry"));assert.equal(calls.at(-1).data.sticker,19);
  assert.equal(calls.at(-1).data.chatTarget,1);
  assert.equal(calls.at(-1).data.action,"chat");
  c.close();c.open(1);c.all();c.choose(event("cappuccino"));await c.login();
  assert.equal(c.data.mode,"unlock");
  assert.equal(c.data.chosen.locked,true);
  await c.confirm();
  assert.equal(c.data.balance,12);assert.equal(c.data.chosen.locked,false);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
});

test("棋局只显示联机道具，回敬倒计时 10 秒，过期、重复和关闭特效的事件只入记录",async t=>{
  const {c,page,g}=mount(t,true);await c.refresh();
  assert.equal(c.data.quick.length,4);
  assert.ok(c.data.list.every(p=>!p.sticker));
  const m={id:1,seat:1,target:0,propId:"tomato",at:Date.now()-2600};
  c.events([m],Date.now());assert.equal(c.data.effects.length,0);
  c.events([{...m,id:2,at:Date.now()},{...m,id:3,at:Date.now()+800}],Date.now());
  assert.equal(c.data.reply.id,"tomato");assert.equal(c.data.effects[0].combo,2);
  assert.equal(c.data.effects.length,1);
  assert.equal(c.data.seconds,10);
  t.mock.timers.tick(5000);assert.equal(c.data.seconds,5);
  c.press();c.release();
  t.mock.timers.tick(4999);assert.equal(c.data.reply.id,"tomato");assert.equal(c.data.seconds,1);
  t.mock.timers.tick(1);assert.equal(c.data.reply,null);assert.equal(page.data.propTray,false);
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
  assert.equal(keys.length,27);
  for(const key of keys){
    const bytes=fs.readFileSync(source(key));
    assert.equal(createHash("sha1").update(bytes).digest("hex"),seed[key]);
    assert.match(key,/^table-props\/[a-z-]+\.(png|mp3)$/);
    if(key.endsWith(".mp3")){assert.ok(bytes.length>=4000 && bytes.length<=14336);continue;}
    const {width,height,data}=PNG.sync.read(bytes);
    const [w,h,kb]=key.includes("admin-")?[128,128,12]:key.includes("props-icons")?[960,480,90]:key.includes("friends")?[736,736,175]:key.includes("atlas-")?[768,576,135]:[1536,192,55];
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

test("原操作区保留占位，展开避开倒计时，切换玩家保留分类和展开状态",async t=>{
  const {c,page,g}=mount(t);
  await c.refresh();
  g.members.push({id:3,name:"小兔"});
  c.open(1);
  assert.equal(page.data.propTray,true);
  assert.match(c.data.sizes,/--mini:120px;--total:252px/);
  c.all();assert.equal(page.data.propTray,true);
  c.category(event("友好"));c.scroll({...event("友好"),detail:{scrollTop:20}});
  c.open(2);
  assert.equal(c.data.mode,"all");
  assert.equal(c.data.tab,"友好");
  assert.equal(c.data.scrollTop,20);
  assert.equal(page.data.propTarget,2);
  assert.equal(c.data.chosen,null);
  page.tapOutsideProps();
  assert.equal(c.data.mode,"");assert.equal(page.data.propTray,false);
  const css=fs.readFileSync(path.join(__dirname,"../packages/three-card/table/index.wxss"),"utf8");
  assert.doesNotMatch(css,/\.dock\.prop-open[^{]*\{[^}]*(?:height|flex|transform)\s*:/);
});

test("德州六人桌按牌桌底边排布聊天入口，展开时隐藏速发，关闭后恢复",async t=>{
  const {c,page}=mount(t);
  await c.refresh();
  Object.assign(page.data,{count:6,mode:"table",holdem:true});
  page.updateProps();
  c.open(1);
  const px=name=>Number(page.data.propSpacing.match(new RegExp("--prop-"+name+":([0-9.]+)px"))[1]);
  assert.ok(479-px("trigger")-px("size")>=396);
  assert.match(c.data.sizes,/--mini:120px;--total:196px/);
  c.all();assert.equal(page.data.propExpanded,true);
  c.back();assert.equal(page.data.propExpanded,false);
  c.close();assert.equal(page.data.propSpacing,"");
});

test("棋类底栏替换控制区，为两种棋盘保留完整空间，自己的头像仍可登录",async t=>{
  const {c,page}=mount(t,true);
  await c.refresh();
  const tap=propSeat=>page.openBoardProps({currentTarget:{dataset:{propSeat}}});
  const { boardHeight }=require("../utils/board-view");
  let resized=0;
  page.layoutBoard=()=>resized++;
  for(const chess of [true,false]){
    page.data.chess=chess;
    tap(1);
    assert.equal(page.data.propTray,true);assert.equal(c.data.quick.length,4);
    for(const h of [568,680,740,820]){
      const info={windowHeight:h,screenHeight:h+80,safeArea:{bottom:h+46}};
      const compact=h<=700, tray=compact?146:164;
      const cards=chess?(compact?112:140):(compact?56:84);
      const height=boardHeight(info,page.game,chess,false,page.data.propTray);
      assert.ok(height+34+tray+cards+(compact?6:8)*(chess?4:3)<=h);
    }
    tap(1);assert.equal(page.data.propTray,false);assert.equal(page.data.propTarget,null);
  }
  assert.equal(resized,4);
  tap(0);assert.equal(c.data.mode,"login");
});

for(const [id,title] of [["gomoku","五子棋"],["xiangqi","象棋"]]) test(title+"轮询断线立即收起道具面板，避免遮挡重试按钮",async t=>{
  const {c,page}=mount(t,true);
  const {boardOnline}=require("../utils/board-online");
  Object.assign(page,boardOnline(id),{live:()=>true});
  page.setData({phase:"playing",active:1});
  await c.refresh();
  c.open(1);
  assert.equal(page.data.propTray,true);
  page.api.send=async()=>{throw Error("offline");};
  await page.sync();
  assert.equal(page.data.disconnected,true);
  assert.equal(page.data.propTray,false);
  assert.equal(c.data.mode,"");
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

function signedIn(c,storage,balance=22) {
  storage[require("../config").ACCESS_TOKEN_STORAGE_KEY]="wallet";
  c.page.api.pinWallet();
  c.cat.balance=balance;
  c.render();
}

test("全部只展示实际道具，分类根据上架情况更新，切换与重开恢复浏览位置", async t=>{
  const {c,calls}=mount(t);
  await c.refresh();c.open(1);c.all();
  assert.deepEqual(c.data.tabs,["全部","免费","友好","搞怪"]);
  assert.deepEqual(c.data.library.map(p=>p.id),P.ids.slice(0,12));
  c.category(event("免费"));
  assert.equal(c.data.library.length,4);
  c.review(event("0"));
  assert.ok(!c.data.previewFx);
  assert.deepEqual(c.data.effects,[]);
  t.mock.timers.tick(6500);
  assert.ok(!c.data.previewFx);
  assert.equal(c.data.mode,"all");
  c.category(event("友好"));
  assert.equal(c.data.chosen,null);
  assert.deepEqual(c.data.library.map(p=>p.id),["cappuccino","rose","cheers","tea","heart"]);
  c.scroll({...event("友好"),detail:{scrollTop:52}});
  c.category(event("搞怪"));assert.equal(c.data.scrollTop,0);
  c.category(event("友好"));c.close();c.open(1);c.all();
  assert.equal(c.data.tab,"友好");assert.equal(c.data.scrollTop,52);
  c.cat.props=c.cat.props.filter(p=>p.id==="tomato");
  c.cat.props.push({id:"rose",enabled:false},{id:"cake"});
  c.render();
  assert.deepEqual(c.data.tabs,["全部","免费","友好","搞怪"]);
  assert.equal(c.data.tab,"友好");
  assert.deepEqual(c.data.library.map(p=>p.id),["tea","heart"]);
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog")));
});

test("长按加入常用可取消、去重，松手不发送也不解锁",async t=>{
  const {c,calls}=mount(t);
  await c.refresh();c.open(1);c.all();c.category(event("搞怪"));
  const before=c.data.quick.map(p=>p.id);
  c.pin({...event("bomb"),type:"longpress"});
  assert.ok(!c.data.previewFx);assert.equal(c.data.mode,"replace");
  t.mock.timers.tick(6000);
  c.cancelPin();assert.deepEqual(c.data.quick.map(p=>p.id),before);
  c.pin({...event("bomb"),type:"longpress"});c.replace(event(1));
  assert.equal(c.data.tab,"搞怪");assert.equal(c.data.mode,"all");
  assert.equal(c.data.chosen.locked,true);
  assert.equal(P.prefs().threeCard[1],"bomb");
  assert.equal(c.data.saved,true);
  c.choose(event("bomb"));
  c.pin();assert.equal(c.data.mode,"all");
  c.edit();c.category(event("友好"));assert.deepEqual(c.data.shelf.map(p=>p.id),["cappuccino","tea"]);
  c.finish(event("cancel"));assert.equal(c.data.chosen.id,"bomb");
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog")));
});

test("棋局空位直接加入，余额不足只列可用动作，和牌局偏好互不影响",async t=>{
  const {c,calls,storage}=mount(t,true);
  await c.refresh();signedIn(c,storage,1);
  c.open(1);c.all();assert.deepEqual(c.data.tabs,["全部","友好","搞怪"]);
  c.pin({...event("bomb"),type:"longpress"});
  assert.equal(P.prefs().gomoku.length,5);assert.equal(P.prefs().threeCard,undefined);
  assert.equal(c.data.pay.button,"换个道具");
  assert.match(c.data.pay.detail,/还差 19 积分/);
  c.confirm();assert.equal(c.data.tab,"可用");
  assert.deepEqual(c.data.library.map(p=>p.id),["tomato","rose","egg","cheers"]);
  c.back();assert.equal(c.data.tab,"全部");
  signedIn(c,storage,0);t.mock.timers.tick(450);c.choose(event("tomato"));
  assert.equal(c.data.pay.button,"继续对局");c.confirm();assert.equal(c.data.mode,"");
  assert.ok(!calls.some(o=>o.url.endsWith("/props/unlock")||o.data?.action==="prop"));
});

test("常用收费道具点击即发，防双击与冷却，成功连发后重新计时 3 秒",async t=>{
  const {c,calls,storage,page}=mount(t);
  await c.refresh();signedIn(c,storage);
  c.open(1);c.press();t.mock.timers.tick(5100);assert.equal(c.data.mode,"quick");
  c.release();t.mock.timers.tick(6100);assert.equal(c.data.mode,"quick");
  const sends=()=>calls.filter(o=>o.data?.action==="prop");
  assert.equal(sends().length,0);
  const tap=()=>c.choose(event("tomato"));
  const first=tap();
  assert.equal(sends().length,1);
  await Promise.all([first,tap()]);assert.equal(sends().length,1);
  assert.equal(c.data.delay,3000);assert.equal(c.data.receipt.price,1);assert.equal(c.data.balance,21);
  await tap();assert.equal(sends().length,1);assert.equal(c.data.pay.disabled,true);
  t.mock.timers.tick(2500);assert.equal(c.data.sent,false);await tap();
  assert.equal(sends().length,2);assert.equal(c.data.receipt.combo,2);
  t.mock.timers.tick(2999);assert.equal(c.data.mode,"quick");
  t.mock.timers.tick(1);assert.equal(c.data.mode,"");assert.equal(page.data.propTarget,null);
  P.prefs({keep:false});c.open(1);await c.choose(event("heart"));
  assert.equal(c.data.mode,"");assert.equal(calls.at(-1).data.sticker,2);
});

test("长按头像直达全部，上下滑动拉手展开和收起，滚动时只移动指示条",async t=>{
  const {c,g,page,storage,calls}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  g.members.push({id:3,name:"阿远"});
  c.open(1,true);
  assert.equal(c.data.mode,"all");
  assert.ok(c.data.rail.height>=20);
  c.scroll({...event("全部"),detail:{scrollTop:120}});
  assert.ok(c.data.railTop>0);
  c.open(2,true);
  assert.equal(c.data.scrollTop,120);assert.equal(c.data.name,"阿远");
  const swipe=dy=>{
    c.dragGrip({touches:[{clientY:200}]});
    c.dropGrip({changedTouches:[{clientY:200+dy}]});
    c.shrink(); // 滑动结束后紧跟的 tap 不能再次收起。
    t.mock.timers.tick(310);
  };
  swipe(32);assert.equal(c.data.mode,"quick");
  swipe(-32);assert.equal(c.data.mode,"all");
  c.category(event("免费"));assert.equal(c.data.rail,null);
  swipe(32);swipe(32);
  assert.equal(c.data.mode,"");assert.equal(page.data.propTarget,null);
  assert.ok(!calls.some(o=>o.data?.action));
});

test("牌桌常用和全部均可长按本机试看，松手不发单，试看后能正常收到回敬",async t=>{
  const {c,storage,calls}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  c.open(1);c.holdQuick(event("slipper"));
  assert.equal(c.data.previewFx.p.id,"slipper");
  c.choose(event("slipper"));
  assert.equal(c.data.mode,"quick");
  t.mock.timers.tick(2310);
  assert.equal(c.data.previewFx,null);assert.equal(c.data.chosen,null);
  c.events([incomingProp(1)],Date.now());
  assert.equal(c.data.mode,"reply");
  c.reply(event("quick"));c.all();
  c.holdItem(event("cappuccino"));c.choose(event("cappuccino"));
  assert.equal(c.data.previewFx.p.id,"cappuccino");assert.equal(c.data.mode,"all");
  c.stopReview();
  assert.ok(!calls.some(o=>o.data?.action||o.url.endsWith("/props/unlock")));
});

test("从全部点按非常用道具直接发出，快捷栏可单击再发同款，切人后清除",async t=>{
  const {c,g,calls,storage}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  c.open(1,true);await c.choose(event("boba"));
  assert.equal(c.data.mode,"quick");assert.equal(c.data.repeatable,true);
  assert.equal(c.data.receipt.id,"boba");
  t.mock.timers.tick(800);await c.choose(event("boba"));
  const orders=calls.filter(o=>o.data?.action==="prop");
  assert.deepEqual(orders.map(o=>[o.data.propId,o.data.targetSeat,o.data.expectedUsePrice]),[["boba",1,1],["boba",1,1]]);
  assert.notEqual(orders[0].data.requestId,orders[1].data.requestId);
  g.members.push({id:3,name:"阿远"});
  c.open(2);assert.equal(c.data.repeatable,false);
  t.mock.timers.tick(1000);await c.choose(event("boba"));
  assert.equal(calls.at(-1),orders[1]);
});

test("自定义常用中的锁定道具取消、解锁都回到原位，解锁不代发",async t=>{
  const {c,calls,storage}=mount(t);
  await c.refresh();expanded(c);
  assert.equal(c.data.quick.length,6);assert.ok(c.data.quick.every(p=>!P.price(p)));
  signedIn(c,storage,0);assert.ok(c.data.quick.every(p=>!P.price(p)));
  P.prefs({threeCard:["cappuccino","heart"]});signedIn(c,storage);
  c.open(1);c.choose(event("cappuccino"));
  assert.equal(c.data.mode,"unlock");c.cancelUnlock();
  assert.equal(c.data.mode,"quick");assert.equal(c.data.chosen,null);
  c.choose(event("cappuccino"));await c.confirm();
  assert.equal(c.data.mode,"quick");assert.equal(c.data.quick[0].locked,false);
  assert.equal(calls.filter(o=>o.url.endsWith("/props/unlock")).length,1);
  assert.ok(!calls.some(o=>o.data?.action));
});

test("棋局点按免费道具直接发送，收费默认试看，明确开启快捷发送才直发",async t=>{
  const {c,page,storage,calls}=mount(t,true);
  await c.refresh();expanded(c);signedIn(c,storage);
  const orders=()=>calls.filter(o=>o.data?.action==="prop");
  c.open(1);await c.choose(event("salute"));
  assert.equal(orders()[0].data.expectedUsePrice,0);
  t.mock.timers.tick(900);c.choose(event("fan"));
  assert.equal(c.data.mode,"all");assert.equal(c.data.previewFx.p.id,"fan");
  assert.equal(orders().length,1);
  await c.confirm();assert.equal(orders().length,2);
  t.mock.timers.tick(900);c.all();
  const speed=value=>page.propSetting({currentTarget:{dataset:{prop:"fast"}},detail:{value}});
  let modal;
  wx.showModal=o=>{modal=o;};
  speed(true);modal.success({confirm:false});
  assert.equal(c.data.fast,false);assert.ok(!P.prefs().fast);
  speed(true);modal.success({confirm:true});
  assert.equal(c.data.fast,true);assert.equal(page.data.propPrefs.fast,true);
  await c.choose(event("seal"));
  assert.equal(orders().length,3);assert.equal(orders()[2].data.propId,"seal");
  assert.equal(c.data.mode,"quick");
  c.all();c.choose(event("bomb"));assert.equal(c.data.chosen.locked,true);
  assert.equal(orders().length,3);assert.ok(!calls.some(o=>o.url.endsWith("/props/unlock")));
  speed(false);assert.equal(P.prefs().fast,false);
});

test("回敬时积分不足不消费，换道具保留发件人，免费贴纸直接发送",async t=>{
  const {c,calls,storage}=mount(t);
  await c.refresh();signedIn(c,storage,0);
  const m={id:1,seat:1,chatTarget:0,propId:"tomato",at:Date.now()};
  c.events([m],Date.now());c.reply();
  assert.equal(c.data.mode,"all");assert.equal(c.data.tab,"免费");assert.equal(c.target.seat,1);
  assert.ok(c.data.library.every(p=>!P.price(p)));
  c.close();c.events([{...m,id:2}],Date.now());
  c.reply(event("quick"));assert.equal(c.data.mode,"quick");
  c.all();c.category(event("免费"));assert.ok(!calls.some(o=>o.data?.action));
  await c.choose(event("heart"));assert.equal(calls.at(-1).data.action,"chat");assert.equal(calls.at(-1).data.chatTarget,1);
  c.close();t.mock.timers.tick(1000);
  c.events([m],Date.now());await c.reply(event("heart"));
  assert.equal(calls.filter(o=>o.data?.action==="chat").length,2);
});

test("本局静音不改长期偏好，保留文字记录，可手动恢复且换局重置",async t=>{
  const {c,page,g}=mount(t,true);await c.refresh();
  const receive=id=>c.events([{id,seat:1,target:0,propId:"tomato",at:Date.now()}],Date.now());
  receive(1);c.mute();receive(2);
  assert.equal(page.data.propMuted,true);assert.equal(c.data.mode,"");assert.equal(P.prefs().receive,true);
  assert.equal(c.data.effects.length,0);assert.equal(page.data.propHistory.length,2);
  page.propSetting({currentTarget:{dataset:{prop:"muted"}},detail:{value:false}});
  receive(3);assert.equal(c.data.mode,"reply");
  c.mute();g.round=2;page.updateProps(g,false,true);
  receive(4);assert.equal(page.data.propMuted,false);assert.equal(c.data.mode,"reply");
  g.members[1].id=3;page.updateProps(g,false,true);assert.equal(c.data.mode,"");
});

test("调价后重新点击，网络结果未明重用请求，回合切换后不弹回",async t=>{
  const {c,g,page,storage}=mount(t);
  await c.refresh();signedIn(c,storage);
  const requests=[];
  const updated=structuredClone(catalog);
  updated.props[0].usePrice=3;
  page.api.send=async req=>{
    requests.push(req);
    if(requests.length===1)throw {statusCode:409,code:"prop_price_changed",response:{data:{catalog:updated}}};
    if(requests.length===2)throw new Error("timeout");
    g.hand.turn=0;page.updateProps();
    return {balance:19,messages:[]};
  };
  c.open(1);await c.choose(event("tomato"));
  assert.equal(requests.length,1);assert.match(c.data.pay.button,/3 积分/);
  await c.choose(event("tomato"));assert.equal(requests.length,2);assert.equal(requests[1].expectedUsePrice,3);
  assert.match(c.data.pay.detail,/待确认/);
  await c.choose(event("tomato"));assert.equal(requests[2].requestId,requests[1].requestId);
  assert.equal(c.data.mode,"");assert.equal(c.data.balance,19);assert.equal(page.data.propTray,false);
});

test("解锁后双击不会误发，直接发送遵守服务端连发上限，不占免费贴纸冷却",async t=>{
  const {c,storage,calls}=mount(t);
  await c.refresh();signedIn(c,storage);
  c.cat.limits={cooldownMs:800,burstWindowSec:5,burstLimit:2};
  c.open(1);c.all();c.choose(event("cappuccino"));
  assert.equal(c.data.mode,"unlock");assert.equal(calls.filter(o=>o.url.endsWith("/props/unlock")).length,0);
  await c.confirm();await c.choose(event("cappuccino"));
  assert.equal(c.data.mode,"all");
  assert.equal(c.data.chosen.locked,false);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
  t.mock.timers.tick(700);await c.choose(event("cappuccino"));
  t.mock.timers.tick(800);c.all();await c.choose(event("cappuccino"));
  t.mock.timers.tick(800);c.all();await c.choose(event("cappuccino"));
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,2);
  await c.choose(event("heart"));assert.equal(calls.at(-1).data.sticker,2);
});

test("首次加载没有目录仍可发牌局免费贴纸，迟到的面板测量不干扰回合",async t=>{
  const {c,g,page,calls}=mount(t);
  await c.refresh();c.cat=null;c.render();
  const request=wx.request;
  wx.request=o=>o.url.endsWith("/props/catalog")?o.fail({errMsg:"network offline"}):request(o);
  c.open(1);await c.refresh();
  assert.equal(c.data.offline,true);assert.ok(c.data.quick.every(p=>p.sticker));
  await c.choose(event("heart"));
  assert.equal(calls.at(-1).data.action,"chat");
  wx.request=request;await c.refresh();c.close();
  let callback;
  page.createSelectorQuery=()=>({select(){return this},selectAll(){return this},boundingClientRect(){return this},exec(cb){callback=cb;}});
  c.open(1);c.all();
  const initial=c.data.trayStyle;
  g.hand.turn=0;page.updateProps();callback([{height:202,bottom:600},[]]);
  assert.equal(c.data.mode,"");assert.equal(c.data.trayStyle,initial);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,0);
});

function expanded(c) {
  const seed = require("../config/asset-seed");
  c.cat.props.push(...P.ids.slice(12).map(id=>({id, name:P.item(id).name, unlockPrice:0,
    usePrice:["clap","handshake","salute","director","bulb","tap"].includes(id)?0:1})));
  c.render();
  for (const p of c.data.list) assert.ok(seed["table-props/"+p.src+".png"],p.id);
}
test("全部互动含 76 款道具和 4 张贴纸，点发起只发送组合的第一件",async t=>{
  const {c,calls,storage}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  c.open(1);c.all();
  assert.deepEqual(c.data.quick.map(p=>p.id),["heart","hurry","slipper","tomato","rose","egg"]);
  assert.deepEqual(c.data.tabs,["全部","免费","友好","搞怪","牌桌","棋局","新品","麻将"]);
  assert.equal(c.data.tab,"全部");
  assert.equal(c.data.library.length,80);
  c.category(event("新品"));
  assert.equal(c.data.library.length,27);
  assert.equal(c.data.library[0].id,"director");
  c.category(event("全部"));
  assert.equal(c.data.library.length,80);
  assert.equal(new Set(c.data.library.map(p=>p.src+p.pos)).size,80);
  assert.equal(c.data.pairs.length,18);
  assert.equal(P.item("gongfu").art,40);
  await c.choose(event("rose"));
  assert.equal(calls.at(-1).data.propId,"rose");
  assert.equal(calls.at(-1).data.expectedUsePrice,1);
  assert.equal(c.data.mode,"quick");assert.ok(!c.data.previewFx);
  t.mock.timers.tick(800);c.all();c.combos();
  c.watch(event("all"));assert.equal(c.data.previewFx.pair,0);
  c.rehearse(event("0"));assert.ok(c.data.previewFx.hold);
  await c.reply();assert.equal(c.data.previewFx.pair,0);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,1);
  c.combos();
  await c.startPair(event("0"));
  assert.equal(calls.at(-1).data.propId,"egg");assert.equal(calls.at(-1).data.propReplyTo,undefined);
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,2);
  assert.equal(c.data.mode,"quick");
});
test("棋局保留逐项试看与组合排练，不发起真实订单",async t=>{
  const {c,calls}=mount(t,true);
  await c.refresh();expanded(c);
  c.open(1);c.all();
  assert.equal(c.data.tab,"全部");
  assert.deepEqual(c.data.library.slice(0,4).map(p=>p.id),["fan","seal","scroll","salute"]);
  c.category(event("新品"));
  assert.equal(c.data.library.length,27);
  assert.equal(c.data.library[0].id,"apprentice");
  c.category(event("全部"));
  assert.equal(c.data.library.length,76);
  c.review(event("0"));
  c.review(event("1"));assert.equal(c.data.review.i,1);
  c.review(event("-1"));
  for (let i=0;i<76;i++) {
    assert.equal(c.data.previewFx.p.id,c.data.library[i].id);
    c.confirm();
    t.mock.timers.tick(2310);
  }
  assert.equal(c.data.previewFx,null);
  assert.equal(c.data.review,null);
  c.combos();c.watch(event("all"));
  for (const pair of c.data.pairs) {
    assert.equal(c.data.previewFx.pair,pair.id);
    t.mock.timers.tick(2670);
  }
  assert.equal(c.data.playing,false);
  c.rehearse(event("1"));
  t.mock.timers.tick(6000);
  assert.ok(c.data.previewFx.hold);
  c.counterPick();
  assert.equal(c.data.previewFx.pair,1);
  assert.ok(!c.data.previewFx.hold);
  c.combos();c.startPair(event("1"));
  assert.equal(c.data.chosen.id,"bomb");
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog") || o.data?.action==="props"));
});
test("鸡蛋、番茄和拖鞋从手牌连续飞行 1 秒，声音、命中和收尾对齐，其他道具保留原速",async t=>{
  const {sceneTime}=require("../components/fb-prop-stage/film/scene");
  const {c,page}=mount(t);
  await c.refresh();expanded(c);
  const sounds=[];
  c.audio.play=id=>sounds.push(id);
  for (const [n,id] of ["egg","tomato","slipper","pan"].entries()) {
    c.events([{id:n+1,seat:0,chatTarget:1,propId:id,at:Date.now()}],Date.now());
    const [fx]=c.data.effects;
    assert.ok(!fx.hold && fx.pair==null);
    assert.deepEqual([fx.from.x,fx.from.y,fx.to.x,fx.to.y],[160,440,54,122]);
    const normal=id==="pan", hit=normal?595:1000;
    assert.equal(sceneTime(fx,500),normal?500:280);
    assert.equal(sceneTime(fx,hit),normal?595:560);
    assert.equal(sceneTime(fx,hit+300),normal?895:860);
    t.mock.timers.tick(hit-1);
    assert.equal(page.data["propHits.1"],"");
    if (!normal) assert.equal(sounds.at(-1),"throw");
    t.mock.timers.tick(1);
    assert.equal(page.data["propHits.1"],id);
    assert.equal(sounds.at(-1),id);
    t.mock.timers.tick((normal?2310:2750)-hit-1);
    assert.equal(c.data.effects.length,1);
    t.mock.timers.tick(1);assert.equal(c.data.effects.length,0);
  }
});
test("连发不会截断上一件的飞行，也不会让下一件排队",async t=>{
  const {c,page}=mount(t);
  await c.refresh();expanded(c);
  const fire=(id,propId)=>c.events([{id,seat:0,chatTarget:1,propId,at:Date.now()}],Date.now());
  fire(1,"egg");t.mock.timers.tick(800);fire(2,"tomato");
  assert.equal(c.data.effects.length,2);
  assert.equal(c.data.effects[1].started-c.data.effects[0].started,800);
  t.mock.timers.tick(200);assert.equal(page.data["propHits.1"],"egg");
  t.mock.timers.tick(800);assert.equal(page.data["propHits.1"],"tomato");
  assert.deepEqual(c.data.effects.map(f=>f.id),[2]);
  fire(3,"slipper");t.mock.timers.tick(800);fire(4,"pan");
  t.mock.timers.tick(200);assert.equal(page.data["propHits.1"],"slipper");
  t.mock.timers.tick(395);assert.equal(page.data["propHits.1"],"pan");
  assert.deepEqual(c.data.effects.map(f=>f.id),[4]);
  page.room.hand.turn=0;page.updateProps();
  assert.deepEqual(c.data.effects,[]);
});
test("组合回敬绑定具体消息，单发不停留，点击回敬即发，超时不能再扣费",async t=>{
  const {c,storage,calls}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  const incoming={id:12,seat:1,chatTarget:0,propId:"bomb",at:Date.now()};
  c.events([incoming],Date.now());
  assert.equal(c.data.reply.pair.to,"shield");
  assert.ok(!c.data.effects[0].hold);
  assert.equal(c.data.replyItem.id,"shield");
  assert.ok(calls.every(o=>!o.data?.propId));
  await c.reply();
  assert.equal(calls.at(-1).data.propReplyTo,12);
  assert.equal(calls.at(-1).data.expectedUsePrice,1);
  assert.equal(calls.at(-1).data.propId,"shield");
  c.events([{id:13,seat:0,chatTarget:1,propId:"shield",propReplyTo:12,at:Date.now()}],Date.now());
  assert.equal(c.data.effects.length,1);
  assert.equal(c.data.effects[0].pair,1);
  assert.equal(c.data.effects[0].sender,1);
  assert.equal(c.data.effects[0].offset,440);
  c.close();t.mock.timers.tick(3200);
  c.events([{...incoming,id:14,at:Date.now()}],Date.now());
  t.mock.timers.tick(9999);assert.equal(c.data.mode,"reply");
  t.mock.timers.tick(1);
  await c.reply();
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,1);
  assert.equal(c.data.mode,"");
});
test("回敬途中登录不自动扣费，重试时保留原消息和同一请求编号",async t=>{
  const {c,page,calls}=mount(t);
  await c.refresh();
  c.events([{id:17,seat:1,chatTarget:0,propId:"egg",at:Date.now()}],Date.now());
  c.reply();assert.equal(c.data.mode,"login");
  await c.login();
  assert.equal(c.data.mode,"reply");
  assert.ok(!calls.some(o=>o.data?.action==="prop"));
  const requests=[];
  page.api.send=async req=>{
    requests.push(req);
    if (requests.length===1) throw new Error("timeout");
    return {balance:21,messages:[]};
  };
  await c.reply();assert.equal(c.data.mode,"reply");await c.reply();
  assert.equal(requests.length,2);
  assert.equal(requests[1].propId,"tomato");
  assert.equal(requests[1].propReplyTo,17);
  assert.equal(requests[1].requestId,requests[0].requestId);
  assert.equal(c.data.mode,"quick");
});
test("棋盘自己的回合优先，落子后可以比心回敬玫瑰，不误走牌桌聊天协议",async t=>{
  const {c,g,page,calls}=mount(t,true);
  await c.refresh();expanded(c);
  assert.equal(c.data.list.length,76);
  assert.equal(c.data.pairs.length,18);
  assert.deepEqual(c.data.quick.map(p=>p.id),["salute","fan","seal","scroll"]);
  page.updateProps(g,true,true);
  c.events([{id:10,seat:1,target:0,propId:"rose",at:Date.now()}],Date.now());
  assert.ok(!c.data.reply);
  t.mock.timers.tick(1200);
  page.updateProps(g,false,true);
  assert.equal(c.data.reply.pair.to,"heart");
  assert.equal(page.data.propHistory.length,1);
  assert.equal(c.data.replyItem.id,"heart");
  await c.reply();
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,1);
  const req=calls.at(-1).data;
  assert.equal(req.action,"prop");assert.equal(req.propReplyTo,10);
  assert.equal(req.propId,"heart");assert.equal(req.expectedUsePrice,0);
  assert.ok(!req.sticker);
  assert.ok(!c.data.list.find(p=>p.id==="heart"));
});
const incomingProp = (id, propId="egg") => ({id,seat:1,chatTarget:0,propId,at:Date.now()});

test("搓牌期间暂缓道具、声音和回敬，自己行动后顺序补播，连发合并且不重复消费", async t=>{
  const {c,page,g,calls}=mount(t);
  await c.refresh();
  const sounds=[];
  c.audio.play=id=>sounds.push(id);
  page.peekSession={};
  page.updateProps();
  const before=calls.length;
  const tomato=incomingProp(3,"tomato");
  c.events([incomingProp(1), incomingProp(2), tomato],Date.now());
  c.open(1);
  assert.equal(page.data.propBlocked,true);
  assert.equal(c.data.mode,"");
  assert.equal(c.data.effects.length,0);
  g.hand.turn=0;
  page.peekSession=null;
  page.updateProps();
  t.mock.timers.tick(1600);
  assert.equal(c.data.effects.length,0);
  assert.deepEqual(sounds,[]);
  g.hand.turn=1;
  page.updateProps();
  assert.deepEqual(c.data.effects.map(f=>[f.id,f.combo]),[[2,2]]);
  assert.equal(c.data.reply,null);
  t.mock.timers.tick(300);
  g.hand.turn=0;
  page.updateProps();
  assert.equal(c.data.effects.length,0);
  g.hand.turn=1;
  page.updateProps();
  assert.deepEqual(c.data.effects.map(f=>[f.id,f.combo]),[[2,2]]);
  t.mock.timers.tick(2800);
  page.updateProps();
  assert.deepEqual(c.data.effects.map(f=>f.id),[3]);
  assert.equal(c.data.reply.reference,3);
  assert.equal(c.data.reply.until,tomato.at+10000);
  assert.equal(calls.length,before);
});

test("提前看牌能拦截已飞出的鸡蛋和迟到的测量，过期后只补动画", async t=>{
  const {c,page}=mount(t);
  await c.refresh();
  page.data.hand={canLook:true};
  c.events([incomingProp(1)],Date.now());
  assert.equal(c.data.effects.length,1);
  assert.equal(c.data.mode,"reply");
  let measured;
  const measure=c.measure;
  c.measure=cb=>{measured=cb;};
  c.events([incomingProp(2,"tomato")],Date.now());
  page.peekSession={};
  page.updateProps();
  c.measure=measure;
  c.measure(measured);
  t.mock.timers.tick(11000);
  assert.equal(c.data.mode,"");
  assert.equal(c.data.effects.length,0);
  assert.ok(!page.data["propHits.0"]);
  page.peekSession=null;
  page.updateProps();
  assert.deepEqual(c.data.effects.map(f=>f.id),[1]);
  t.mock.timers.tick(2800);
  page.updateProps();
  assert.deepEqual(c.data.effects.map(f=>f.id),[2]);
  assert.equal(c.data.reply,null);
});

test("搓牌的待播互动不会跨局、跨玩家或在静音和切后台后出现", async t=>{
  const {c,page,g}=mount(t);
  await c.refresh();
  for (const change of [()=>{g.hand.number=2;},()=>{g.members[1].id++;},()=>{c.mute(true);c.mute(false);},()=>page.hideProps()]) {
    page.peekSession={};
    page.updateProps();
    c.events([incomingProp(4)],Date.now());
    change();
    page.peekSession=null;
    page.updateProps();
    assert.equal(c.data.reply,null);
    assert.equal(c.data.effects.length,0);
  }
});

test("异步分包到达时使用最新座位与回合，切后台后动画和迟到的 ready 均不会唤醒面板", async t=>{
  const {c,page,g,calls}=mount(t);
  await c.refresh();
  page.selectComponent=()=>({});
  page.updateProps(g);
  const latest={...g,hand:{...g.hand,turn:0}};
  page.updateProps(latest);
  page.selectComponent=()=>c;
  page.propStageReady();
  assert.equal(c.game,latest);
  assert.ok(c.status.mine);
  assert.equal(page.pendingProps,null);
  page.updateProps(g);
  expanded(c);
  c.open(1);c.all();
  c.events([{id:14,seat:1,chatTarget:0,propId:"egg",at:Date.now()}],Date.now());
  assert.equal(c.data.effects.length,1);
  page.hideProps();page.active=false;
  page.propStageReady();
  t.mock.timers.tick(6000);
  assert.ok(c.paused);
  assert.ok(!c.data.review);
  assert.ok(!c.data.previewFx);
  assert.deepEqual(c.data.effects,[]);
  assert.equal(c.data.mode,"");
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog")));
});
test("好友发来的道具不能把本机排练按钮切换成真实回敬", async t=>{
  const {c,calls}=mount(t,true);
  await c.refresh();expanded(c);
  c.open(1);c.all();c.combos();c.rehearse(event("1"));
  c.events([{id:14,seat:1,chatTarget:0,propId:"rose",at:Date.now()}],Date.now());
  assert.ok(c.data.reply.trial);
  assert.equal(c.data.reply.pair.to,"shield");
  c.counterPick();
  assert.equal(c.data.mode,"result");
  assert.equal(c.data.previewFx.pair,1);
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog") || o.data?.action==="props"));
});
test("全部动作和组合在 Canvas 2D 逐帧执行，覆盖图片未下载、正常和轻量模式",()=>{
  const {drawScene}=require("../components/fb-prop-stage/film/scene");
  const view={trial:true,src:0,dest:1,a:{x:93,y:100},b:{x:297,y:100},radius:30,w:390,h:180,people:[{name:"我"},{name:"小满"}]};
  const pics = new Set();
  const context = {createRadialGradient:()=>({addColorStop(){}}),createLinearGradient:()=>({addColorStop(){}})};
  for (const key of "arc arcTo beginPath bezierCurveTo clip closePath drawImage fill fillRect fillText lineTo moveTo quadraticCurveTo restore rotate save scale stroke strokeText translate".split(" ")) {
    context[key]=(...args)=>{for(const v of args)if(typeof v==="number")assert.ok(Number.isFinite(v),key);};
  }
  const seed = require("../config/asset-seed");
  for (const action of [...P.ids,...P.recipes]) {
    for(let t=0;t<2680;t+=55)drawScene(context,view,action,t,false,k=>{
      assert.ok(seed[k],k);pics.add(k);return t<385?null:{width:768,height:576};
    });
    drawScene(context,{...view,trial:false},action,1260,true,()=>null);
  }
  assert.equal(pics.size,9);
});

test("积分赛互动按桌上可用分支付，扣除已下注，收藏到账和道具回执刷新余额",async t=>{
  const {c,page,storage,g}=mount(t);
  await c.refresh();signedIn(c,storage,0);
  g.version=1;
  g.matchId=1;
  g.match={players:{1:{balance:10}}};
  g.hand.players=[{id:1,paid:4},{id:2,paid:2}];
  page.updateProps();c.open(1);
  assert.equal(c.data.balance,6);
  assert.equal(c.data.tablePoints,true);
  g.version=2;
  g.match.players[1].balance=510;
  page.updateProps();
  assert.equal(c.data.balance,506);
  page.api.send=async ()=>({balance:505,roomVersion:3,messages:[]});
  let syncs=0;
  page.sync=()=>{syncs++};
  await c.sendCard(c.data.list.find(p=>p.id==="tomato"));
  assert.equal(syncs,1);
  assert.equal(c.data.balance,505);
  page.updateProps();
  assert.equal(c.data.balance,505);
  assert.equal(c.cat.balance,0);
  g.version=3;
  g.match.players[1].balance=509;
  page.updateProps();
  assert.equal(c.data.balance,505);
  g.version=4;
  g.match.players[1].balance=4;
  page.updateProps();
  assert.equal(c.data.balance,0);
  assert.ok(c.data.quick.some(p=>!P.price(p)));
  c.all();assert.equal(c.data.mode,"all");
  g.hand.turn=g.me;page.updateProps();
  assert.equal(c.data.mode,"");assert.equal(page.data.propBlocked,true);
  assert.equal(page.data.propTray,false);
});

test("同号新积分房不应用上桌迟到的道具扣款，永久解锁仍校验账户余额",async t=>{
  const {c,page,storage,g}=mount(t);
  Object.assign(g,{chatId:"old",version:3,matchId:1,match:{players:{1:{balance:30}}}});
  g.hand.players=[{id:1,paid:5},{id:2,paid:3}];
  page.updateProps();
  await c.refresh();signedIn(c,storage,0);
  c.open(1);
  const pay=P.payment({...c.data,chosen:{locked:true,unlockPrice:5,usePrice:1}});
  assert.ok(pay.short);
  assert.match(pay.detail,/账户积分/);
  let finish;
  page.api.send=()=>new Promise(resolve=>{finish=resolve;});
  let syncs=0;
  page.sync=()=>{syncs++;};
  const sending=c.sendCard(c.data.list.find(p=>p.id==="tomato"));
  page.room={...g,chatId:"new",version:1,match:{players:{1:{balance:100}}}};
  page.updateProps();
  finish({balance:24,roomVersion:4,messages:[]});
  await sending;
  assert.equal(c.data.balance,95);
  assert.equal(syncs,0);
});

test("六种游戏按场景展示常用道具，继承旧排序，修改时只覆盖当前游戏",async t=>{
  const {c,page,g,storage}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  const scenes=[
    ["three-card/table","牌桌","heart hurry slipper tomato rose egg"],
    ["three-card/holdem","牌桌","buoy rod director shades magnet counter"],
    ["three-card/sangong","牌桌","wash magnet shades bricks counter bowl"],
    ["three-card/sichuan","麻将","clothes wind hotpot pig match flower"],
    ["gomoku/table","棋局","salute fan seal scroll"],
    ["xiangqi/table","棋局","apprentice guard shoe bulb book tap"],
  ];
  for (const [route,category,expected] of scenes) {
    page.route="packages/"+route+"/index";
    const board=category==="棋局", game=P.gameKey(page,board);
    const list=P.choices(c.cat,board,game);
    assert.equal(P.options(list,board,game)[0].ids.join(" "),expected);
    assert.ok(P.tabs(list,board).includes(category));
    const fresh=P.filter(list,"新品");
    assert.equal(fresh.length,27);
    assert.equal(fresh[0].tag,category);
    assert.ok(fresh.every(p=>p.context && p.line && !p.sticker));
    assert.equal(P.filter(list,"麻将").length,9);
    const order=game==="threeCard"||game==="gomoku" ? P.recipes.map(r=>r.id) : [8,9,10,11,12,13,14,15,16,17,0,1,2,3,4,5,6,7];
    assert.deepEqual(P.combinations(list,board,game).map(p=>p.id),order);
  }
  P.prefs({cards:["egg","rose"],cardsTab:"友好",board:["salute"]});
  page.route="packages/three-card/holdem/index";page.updateProps(g);c.render();
  assert.deepEqual(c.data.quick.map(p=>p.id),["egg","rose"]);
  assert.equal(c.data.tab,"友好");
  c.open(1);c.edit();c.preset(event(0));c.finish(event("save"));
  assert.deepEqual(P.prefs().holdem,scenes[1][2].split(" "));
  assert.deepEqual(P.prefs().cards,["egg","rose"]);
  assert.deepEqual(P.prefs().board,["salute"]);
  c.cat.props=c.cat.props.filter(p=>P.item(p.id).art<60);
  c.render();
  assert.ok(!c.data.tabs.includes("新品") && !c.data.tabs.includes("麻将"));
  assert.equal(c.data.pairs.length,8);
  assert.deepEqual(c.data.quick.map(p=>p.id),["heart","hurry","slipper","tomato","rose","egg"]);
});

test("新组合技在牌桌逐组排练不发消息，发起递茶只用定向贴纸，回敬核对价格",async t=>{
  const {c,calls,storage}=mount(t);
  await c.refresh();expanded(c);signedIn(c,storage);
  c.open(1);c.combos();
  for (const r of P.recipes.slice(8)) {
    c.rehearse(event(r.id));
    assert.equal(c.data.reply.trial,true);
    assert.equal(c.data.previewFx.p.id,r.from);
    assert.ok(c.data.previewFx.hold);
    await c.reply();
    assert.equal(c.data.previewFx.pair,r.id);
    assert.equal(c.data.previewFx.offset,440);
    t.mock.timers.tick(2670);
    assert.equal(c.data.playing,false);
    c.combos();
  }
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog")));
  c.watch(event(15));
  await c.startPair(event(15)); // 试看中不能触发真实发送
  assert.ok(calls.every(o=>o.url.endsWith("/props/catalog")));
  t.mock.timers.tick(2670);
  await c.startPair(event(15));
  const tea=calls.at(-1).data;
  assert.equal(tea.action,"chat");assert.equal(tea.chatTarget,1);assert.equal(tea.sticker,7);
  assert.equal(tea.propId,undefined);
  c.close();
  for (const r of P.recipes.slice(8)) {
    t.mock.timers.tick(3100);
    const m={id:100+r.id,at:Date.now(),seat:1,chatTarget:0,...(r.from==="tea"?{sticker:7}:{propId:r.from})};
    c.events([m],Date.now());
    assert.equal(c.data.reply.pair.id,r.id);
    const fee=c.data.replyItem.usePrice;
    await c.reply();
    const req=calls.at(-1).data;
    assert.deepEqual([req.action,req.propId,req.expectedUsePrice,req.propReplyTo],["prop",r.to,fee,m.id]);
    c.events([{id:m.id+50,at:Date.now(),seat:0,chatTarget:1,propId:r.to,propReplyFrom:r.from,propReplyTo:m.id}],Date.now());
    const fx=c.data.effects.at(-1);
    assert.equal(fx.pair,r.id);assert.equal(fx.p.id,r.from);
    t.mock.timers.tick(550);
    assert.equal(c.data.caption.text,r.name+" · "+r.line);
    c.close();
  }
  assert.equal(calls.filter(o=>o.data?.action==="prop").length,10);
});

test("以服务端的首件区分风雨伞、碰杯和茶，旧回执继续兼容，下架一件即隐藏相关组合",async t=>{
  const {c,page}=mount(t,true);
  await c.refresh();expanded(c);
  const pair=(propId,propReplyFrom,board=false)=>P.replyRecipe({propId,propReplyFrom,propReplyTo:93},board);
  assert.equal(pair("umbrella").id,6);
  assert.equal(pair("umbrella","wind").id,11);
  assert.equal(pair("cheers").id,3);
  assert.equal(pair("cheers","hotpot").id,16);
  assert.equal(pair("tap","gongfu").from,"gongfu");
  assert.equal(pair("tap",undefined,true).from,"gongfu");
  assert.equal(pair("tap","tea",true),undefined);
  assert.equal(pair("umbrella","wall"),undefined);
  assert.equal(P.replyRecipe({propId:"umbrella",propReplyFrom:"wind"}),null);
  c.events([{id:100,at:Date.now(),seat:1,target:0,propId:"gongfu"}],Date.now());
  assert.equal(c.data.reply.pair.first.id,"gongfu");
  assert.equal(c.data.reply.pair.to,"tap");
  c.sampleReply();
  assert.equal(c.data.previewFx.p.id,"gongfu");
  c.close();
  c.events([{id:101,at:Date.now(),seat:0,target:1,propId:"tap",propReplyTo:100,propReplyFrom:"gongfu"}],Date.now());
  assert.equal(c.data.effects.at(-1).p.id,"gongfu");
  assert.match(page.data.propHistory[0],/叩指谢茶/);
  c.cat.props.find(p=>p.id==="umbrella").enabled=false;
  c.render();
  assert.equal(c.data.pairs.length,16);
  assert.ok(!c.data.pairs.some(r=>r.counter.id==="umbrella"));
});

test("四川麻将竖屏和原生横屏的落点一致，回钓命中发起方，换局清除旧特效",async t=>{
  const {c,page,g}=mount(t);
  await c.refresh();expanded(c);
  page.route="packages/three-card/sichuan/index";
  page.data.mode="table";g.table={number:1,actions:[]};
  page.updateProps(g);c.render();
  let rotated=true;
  page.createSelectorQuery=()=>({
    selectAll(){return this},select(){return this},boundingClientRect(){return this},
    exec(cb){cb([[{dataset:{propSeat:0},left:12,top:14,width:40,height:40},
      {dataset:{propSeat:1},left:rotated?220:636,top:rotated?626:150,width:40,height:40}],
      {left:12,top:25,width:308,height:90}]);},
  });
  for (rotated of [true,false]) {
    c.data.desk={width:720,height:360,x:rotated?200:400,y:rotated?390:210,rotate:rotated};
    c.open(1);
    assert.match(c.data.trayStyle,/--header:37px/);
    c.events([{id:10,seat:0,chatTarget:1,propId:"clothes",at:Date.now()}],Date.now());
    const fx=c.data.effects.at(-1);
    assert.deepEqual([fx.to.x,fx.to.y],[616,140]);
    assert.equal(fx.from.x,42);assert.ok(fx.from.own);
    assert.ok(fx.from.y<fx.height && fx.height<360);
    c.close();c.clearFx();
  }
  c.events([{id:11,seat:0,chatTarget:1,propId:"fish",propReplyTo:9,propReplyFrom:"rod",at:Date.now()}],Date.now());
  t.mock.timers.tick(1690-440-1);assert.notEqual(page.data["propHits.1"],"fish");
  t.mock.timers.tick(1);assert.equal(page.data["propHits.1"],"fish");
  g.table.number=2;page.updateProps(g);
  assert.deepEqual(c.data.effects,[]);assert.equal(c.data.caption,null);
  g.table.done=true;page.updateProps(g);assert.equal(c.available(),false);
});
