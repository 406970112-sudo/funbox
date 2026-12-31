const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const api = require("../utils/atelier");
const media = require("../utils/online-assets");
const { atelierMethods, atelierData, receipts, wardrobe, artwork } = require("../packages/three-card/table/atelier");
const { report, paint } = require("../packages/three-card/table/souvenir");

const event = data => ({ currentTarget: { dataset: data } });
const members = [{id:12, name:"甲"}, {id:42, name:"乙"}, {id:8, name:"丙"}];
const roomView = { balance:321, looks:{12:{frame:"koi",entry:"flight"},42:{},8:{}}, events:[] };
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(t) {
  const old = global.wx;
  const sent = [], modals = [], messages = [];
  global.wx = {
    getStorageSync() {return "";},
    getImageInfo({success}) {success({width:768,height:1024});},
    showModal(settings) {modals.push(settings);},
    showToast({title}) {messages.push(title);},
  };
  const assets = t.mock.method(media,"loadAsset",async key=>key);
  const room = {code:"123456", version:31, members, me:0, records:[], hand:{number:1,turn:1}};
  const page = {
    ...atelierMethods,
    data:{ ...structuredClone(atelierData), atAccess:"visible", atWardrobe:true, atExtras:true,
      atBalance:321, mode:"table", hand:{}, rounds:[], host:true, members, self:members[0], sheet:"" },
    room, active:true, api:{token:"signed"}, sent, modals, messages, assets,
    live() {return this.active;},
    setData(patch, cb) {Object.assign(this.data,patch); cb?.();},
    send(action,payload) {sent.push({action,...payload});},
    dismiss() {this.setData({sheet:""});},
  };
  t.after(() => {
    page.stopAtelier();
    if(old === undefined) delete global.wx;
    else global.wx=old;
  });
  return page;
}

test("selecting a theme reserves nothing and only a confirmed first deal quotes its price", async t => {
  const p = mount(t);
  p.room.hand=null;
  p.setData({ mode:"lobby", canStart:true });
  const buy=t.mock.method(api,"buy",()=>{});
  p.selectAtelierTheme("room-7");
  assert.equal(p.data.atDraft.name,"锦鲤莲池");
  assert.equal(p.sent.length,0);
  assert.equal(p.data.atBalance,321);
  p.beginThemedRoom();
  assert.match(p.modals[0].content,/88/);
  p.modals[0].success({confirm:false});
  p.beginThemedRoom();
  p.room.version++;
  p.modals[1].success({confirm:true});
  assert.equal(p.sent.length,0);
  p.beginThemedRoom();
  assert.equal(p.assets.mock.callCount(),0);
  await p.modals[2].success({confirm:true});
  assert.equal(p.assets.mock.callCount(),3);
  assert.deepEqual(p.sent[0].atelierTheme,{id:"room-7",expectedPrice:88});
  assert.equal(p.sent[0].action,"start");
  assert.ok(p.sent[0].requestId);
  p.beginThemedRoom();
  p.assets.mock.mockImplementation(async()=>{throw Error("offline");});
  await p.modals[3].success({confirm:true});
  assert.equal(p.sent[1].requestId,p.sent[0].requestId);
  assert.equal(p.assets.mock.callCount(),3);
  p.room.records=[{number:1}];
  p.beginThemedRoom();
  assert.equal(p.modals.length,4);
  assert.equal(buy.mock.callCount(),0);
});

test("checks all table, deck, gift and box files used by the renderer against the asset registry",()=>{
  const {painter,back}=require("../components/atelier-art/render");
  const expected=(kind,code)=>painter(kind,code).files(kind,code).map(name=>"atelier/"+name+".png");
  function check(id,files) {
    assert.deepEqual(artwork(id).map(name=>"atelier/"+name+".png"),files,id);
    for(const file of files)assert.ok(media.assetUrl(file),file);
  }
  for(const {id} of atelierData.atThemes.slice(1))check("room-"+id,[...expected("table",String(id)),back(id).src]);
  for(const {showKey} of atelierData.atGifts)check("gift-"+showKey,expected("gift",showKey));
  check("gift-friend",expected("box","friend"));
});

test("missing theme assets or a changed roster do not send a start command, a clean retry can start",async t=>{
  const p=mount(t);
  p.room.hand=null;
  p.setData({ mode:"lobby", canStart:true });
  p.selectAtelierTheme("room-7");
  p.assets.mock.mockImplementation(async file=>file==="atelier/silk.png"?"":file);
  p.beginThemedRoom();
  const loading=p.modals[0].success({confirm:true});
  assert.match(p.data.atPreparing,/加载主题/);
  await loading;
  assert.equal(p.data.atPreparing,"");
  assert.equal(p.sent.length,0);
  assert.equal(p._atStart,undefined);
  assert.match(p.messages[0],/未扣分/);
  p.assets.mock.mockImplementation(async file=>file);
  p.beginThemedRoom();
  const changed=p.modals[1].success({confirm:true});
  p.room.version++;
  await changed;
  assert.equal(p.sent.length,0);
  p.beginThemedRoom();
  await p.modals[2].success({confirm:true});
  assert.equal(p.sent.length,1);
});

test("gift decode failure, cancel while loading and a subsequent retry never double-charge",async t=>{
  const p=mount(t);
  t.mock.method(api,"room",async()=>roomView);
  const buy=t.mock.method(api,"buy",async()=>({balance:311}));
  p.openAtelierGifts(event({id:"gift-boba"}));
  await flush();
  p.prepareAtelier();
  wx.getImageInfo=({fail})=>fail(Error("corrupt upload"));
  const loading=p.placeAtelierOrder();
  assert.match(p.data.atPreparing,/加载礼物/);
  await loading;
  assert.equal(p.data.atPreparing,"");
  assert.match(p.data.atIssue,/未扣分/);
  assert.equal(buy.mock.callCount(),0);
  wx.getImageInfo=({success})=>success({width:512,height:512});
  const attempt=p.placeAtelierOrder();
  p.cancelAtelierOrder();
  await attempt;
  assert.equal(buy.mock.callCount(),0);
  p.prepareAtelier();
  await p.placeAtelierOrder();
  assert.equal(buy.mock.callCount(),1);
});

test("原生画布的层级只在背景和插画自身生效，不能越过座位、牌面和跳过按钮",()=>{
  const css=readFileSync(join(__dirname,"../packages/three-card/table/atelier.wxss"),"utf8");
  for (const selector of [".at-table",".at-fill"]) {
    const rule=css.split("}").find(r=>r.split("{")[0].split(",").some(s=>s.trim().endsWith(selector)));
    assert.match(rule,/z-index:0\b/);
    assert.match(rule,/pointer-events:none/);
  }
});

test("慢网礼物预览显示封面，首帧后才开始计时，取消后迟到的回调不能影响下一次预览",t=>{
  const p=mount(t);
  t.mock.timers.enable({apis:["setTimeout"]});
  p.setData({sheet:"atelier",atTab:"gifts",atGift:p.data.atGifts[2]});
  p.previewAtelierGift();
  const first=event({n:p.data.atFrame});
  t.mock.timers.tick(32000);
  assert.equal(p.data.atFilm?.code,"pot");
  assert.equal(p.data.atFilm?.cover,"atelier/preview-gift-pot.jpg");
  assert.equal(p.data.atFilmWaiting,true);
  p.closeAtelierFilm(first);
  p.previewAtelierGift();
  p.atelierFilmReady(first);
  assert.equal(p.data.atFilmWaiting,true);
  p.atelierFilmReady(event({n:p.data.atFrame}));
  assert.equal(p.data.atFilmWaiting,false);
  t.mock.timers.tick(4600);
  assert.equal(p.data.atFilm.code,"pot");
  t.mock.timers.tick(100);
  assert.equal(p.data.atFilm,null);
  p.setData({sheet:""});
  p.showAtelierFilm({kind:"gift",code:"pot"});
  assert.equal(p.data.atFilmWaiting,false);
  t.mock.timers.tick(9000);
  assert.equal(p.data.atFilm,null);
});

test("主题确认等待超时只继续缓存，不能在素材下载完成后自动开局扣分",async t=>{
  const p=mount(t);
  t.mock.timers.enable({apis:["setTimeout"]});
  p.room.hand=null;
  p.setData({mode:"lobby",canStart:true});
  p.selectAtelierTheme("room-7");
  const ready=Promise.withResolvers();
  p.assets.mock.mockImplementation(()=>ready.promise);
  p.beginThemedRoom();
  const loading=p.modals[0].success({confirm:true});
  t.mock.timers.tick(12000);
  await loading;
  assert.match(p.messages[0],/加载中.*未扣分/);
  ready.resolve("complete.png");
  await flush();
  assert.equal(p.sent.length,0);
  assert.equal(p.data.atPreparing,"");
});

test("late taps cannot replace a preview or change a gift behind confirmation", async t => {
  const p=mount(t);
  t.mock.method(api,"room",async()=>roomView);
  p.openAtelierGifts(event({id:"gift-koi"}));
  await flush();
  p.previewAtelierGift();
  const frame=p.data.atFrame;
  p.previewAtelierGift();
  p.chooseAtelierGift(event({id:"gift-crown"}));
  p.prepareAtelier();
  assert.equal(p.data.atFrame,frame);
  assert.equal(p.data.atGift.showKey,"koi");
  assert.equal(p.data.atTab,"gifts");
  p.closeAtelierFilm();
  p.prepareAtelier();
  p.previewAtelierGift();
  p.chooseAtelierGift(event({id:"gift-crown"}));
  assert.equal(p.data.atFilm,null);
  assert.equal(p.data.atGift.showKey,"koi");
  assert.equal(p.data.atOrder.itemId,"gift-koi");
  p.dismiss();
  p.previewAtelierGift();
  assert.equal(p.data.atFilm,null);
});

test("an open profile follows a renamed player by ID and closes when the seat changes hands", t=>{
  const p=mount(t);
  t.mock.method(p,"readAtelier",()=>{});
  p.setData({atLooks:{42:{win:"volcano"}}});
  p.openAtelierProfile(event({id:42}));
  p.previewAtelierLook(event({kind:"win"}));
  const frame=p.data.atFrame;
  function changeMember(member) {
    const old=p.room;
    p.room={...old,members:[members[0],member,members[2]]};
    const patch={sheet:"",members:p.room.members};
    p.observeAtelier(p.room,old,null,patch,false);
    p.setData(patch);
  }
  changeMember({id:42,name:"乙改名"});
  assert.equal(p.data.atPerson.name,"乙改名");
  assert.equal(p.data.atFilm.name,"乙改名");
  assert.equal(p.data.atFrame,frame);
  changeMember({id:43,name:"丁"});
  assert.equal(p.data.sheet,"");
  assert.equal(p.data.atPerson,null);
  assert.equal(p.data.atFilm,null);
});

test("a delayed skip, error or second ready does not shorten or extend the next film", t=>{
  const p=mount(t);
  p.setData({sheet:"atelier",atTab:"gifts"});
  p.previewAtelierGift();
  const old=event({n:p.data.atFrame});
  p.closeAtelierFilm(old);
  p.previewAtelierGift();
  const current=event({n:p.data.atFrame});
  p.atelierFilmReady(current);
  const end=p._atEnd;
  p.closeAtelierFilm(old);
  p.atelierFilmError(old);
  p.atelierFilmReady(current);
  assert.equal(p._atEnd,end);
  assert.equal(p.data.atFilm.kind,"gift");
  assert.deepEqual(p.messages,[]);
  p.closeAtelierFilm(current);
  assert.equal(p.data.atFilm,null);
});

test("cancel during decode and immediately select another friend without sending the first gift",async t=>{
  const p=mount(t);
  t.mock.method(api,"room",async()=>roomView);
  const buy=t.mock.method(api,"buy",async()=>({balance:291}));
  p.openAtelierGifts(event({kind:"friend"}));
  await flush();
  const loads=[];
  wx.getImageInfo=({success})=>loads.push(()=>success({width:768,height:1024}));
  p.prepareAtelier(event({id:42}));
  const first=p.placeAtelierOrder();
  await flush();
  p.cancelAtelierOrder();
  const unblock=loads.splice(0);
  p.prepareAtelier(event({id:8}));
  const second=p.placeAtelierOrder();
  await flush();
  unblock.forEach(done=>done());
  await first;
  assert.equal(buy.mock.callCount(),0);
  assert.equal(p.data.atOrder?.recipientId,"8");
  assert.match(p.data.atPreparing,/正在加载/);
  loads.forEach(done=>done());
  await second;
  assert.equal(buy.mock.callCount(),1);
  assert.equal(buy.mock.calls[0].arguments[0].recipientId,"8");
});

test("returning to my turn clears pending previews and the hidden confirmation", async t=>{
  const p=mount(t);
  t.mock.method(api,"room",async()=>roomView);
  p.openAtelierGifts(event({kind:"friend"}));
  await flush();
  p.prepareAtelier(event({id:42}));
  const patch={sheet:"",members};
  p.observeAtelier({...p.room,hand:{number:1,turn:0}},p.room,null,patch,false);
  p.setData(patch);
  p.previewAtelierBox();
  assert.equal(p.data.sheet,"");
  assert.equal(p.data.atTab,"");
  assert.equal(p.data.atOrder,null);
  assert.equal(p.data.atFilm,null);
});

test("结算先停桌上礼物，分池期间的新礼物不覆盖本局重播", async t => {
  const p=mount(t);
  t.mock.method(api,"room",async()=>({...roomView,looks:{12:{win:"volcano"}}}));
  p.showAtelierFilm({kind:"gift",code:"sky"});
  const patch={sheet:"",members};
  p.observeAtelier({...p.room,hand:{number:1,turn:-1}},p.room,null,patch,false);
  p.setData({...patch,hand:{ended:true,winners:[0],players:members,result:{winner:"甲"}}});
  await flush();
  assert.equal(p.data.atFilm,null);
  p.deferredResult="result";
  p._atQueue=[{id:"gift-sky",createdAt:Date.now(),sender:"乙",to:"全桌"}];
  p.playNextAtelier();
  assert.equal(p.data.atFilm,null);
  assert.equal(p._atQueue.length,1);
  p.deferredResult="";
  p.setData({sheet:"result"});
  p.replayAtelierWinner();
  assert.equal(p.data.atFilm.code,"volcano");
});

test("选主题时关闭入座小窗，选中比牌对象或搓牌中不启动不可见的装扮预览", t=>{
  const p=mount(t);
  p.room.hand=null;
  p.setData({mode:"lobby"});
  p.showAtelierFilm({kind:"entry",code:"flight"});
  p.openAtelierThemes();
  p.chooseAtelierTheme(event({id:7}));
  assert.equal(p.data.atFilm,null);
  assert.equal(p.data.atChoice.id,7);
  p.setData({...p.clearAtelierPanel(),sheet:"",mode:"table"});
  p.room.hand={number:2,turn:0};
  for(const field of ["duel","peek"]){
    const selection={id:42};
    p.setData({[field]:selection});
    p.openAtelierGifts();
    p.openAtelierProfile(event({id:42}));
    assert.equal(p.data.sheet,"");
    assert.equal(p.data[field],selection);
    p.setData({[field]:null});
  }
});

test("轮到我后送礼回执不污染新名片，仍有在途订单时不可重复送礼",async t=>{
  const p=mount(t);
  let reject;
  const buy=t.mock.method(api,"buy",()=>new Promise((_,fail)=>{reject=fail;}));
  t.mock.method(api,"room",async()=>roomView);
  p.openAtelierGifts();
  await flush();
  p.prepareAtelier();
  const sent=p.placeAtelierOrder();
  await flush();
  assert.equal(p.data.atPending,true);
  p.setData({...p.clearAtelierPanel(),sheet:""});
  p.openAtelierGifts();
  await flush();
  p.prepareAtelier();
  assert.equal(p.data.atOrder,null);
  p.openAtelierProfile(event({id:42}));
  reject(Object.assign(new Error("failed"),{code:"points_insufficient"}));
  await sent;
  assert.equal(buy.mock.callCount(),1);
  assert.equal(p.data.atTab,"profile");
  assert.equal(p.data.atIssue,"");
  assert.equal(p.data.atPending,false);
  assert.match(p.messages.at(-1),/积分不足/);
});

test("切换名片后忽略过期同步错误，礼物页断网后自动恢复可选状态",async t=>{
  const p=mount(t);
  const read=t.mock.method(api,"room",async()=>{throw Error("offline");});
  p.openAtelierGifts();
  p.setData({...p.clearAtelierPanel(),sheet:""});
  p.openAtelierProfile(event({id:42}));
  await flush();
  assert.equal(p.data.atLoading,false);
  assert.equal(p.data.atIssue,"");
  p.openAtelierGifts();
  await flush();
  assert.match(p.data.atIssue,/未同步/);
  read.mock.mockImplementation(async()=>roomView);
  await p.readAtelier();
  assert.equal(p.data.atIssue,"");
  p.prepareAtelier();
  assert.equal(p.data.atTab,"confirm");
});

test("连点开局只出现一次主题确认，取消和弹窗失败都可重试", t=>{
  const p=mount(t);
  p.room.hand=null;
  p.setData({ mode:"lobby", canStart:true });
  p.selectAtelierTheme("room-7");
  p.beginThemedRoom();
  p.beginThemedRoom();
  assert.equal(p.modals.length,1);
  p.modals[0].success({confirm:false});
  p.beginThemedRoom();
  p.modals[1].fail();
  p.beginThemedRoom();
  assert.equal(p.modals.length,3);
  assert.equal(p.sent.length,0);
});

test("permission, guest, spectator, poll and locked-match states cannot initiate a room charge", async t => {
  const p=mount(t);
  const read=t.mock.method(api,"room",async()=>roomView);
  const buy=t.mock.method(api,"buy",async()=>roomView);
  p.setData({atAccess:"hidden"});
  await p.readAtelier();
  p.openAtelierGifts();
  assert.equal(p.data.sheet,"");
  p.setData({atAccess:"maintenance"});
  p.openAtelierGifts();
  assert.match(p.messages[0],/维护/);
  p.setData({atAccess:"visible"});
  p.api.token="";
  await p.readAtelier();
  p.api.token="signed";
  p.room.viewer={};
  p.openAtelierGifts();
  delete p.room.viewer;
  p.data.hand.vote={};
  p.openAtelierGifts();
  delete p.data.hand.vote;
  p.room.match={}; p.data.match={};
  p.openAtelierGifts();
  p.data.sheet="atelier"; p.data.atTab="gifts";
  p.prepareAtelier();
  await p.placeAtelierOrder();
  p.room.hand=null;
  p.data.canStart=true;
  p.data.atDraft=p.data.atThemes[2];
  p.beginThemedRoom();
  assert.equal(p.modals.length,0);
  assert.equal(read.mock.callCount(),0);
  assert.equal(buy.mock.callCount(),0);
  assert.equal(p.data.atOrder,null);
});

test("room events use public seat ids, never a seat index, and advance over unknown and duplicate events", () => {
  const looks=wardrobe({0:{nick:"leaf"},12:{frame:"koi",card:"//bad",entry:"flight",privateKey:"secret"},
    42:{bubble:"jelly",nick:"prism"}},members);
  assert.equal(looks[12].frame,"koi");
  assert.equal(looks[12].privateKey,undefined);
  assert.equal(looks[12].card,undefined);
  assert.equal(looks[0],undefined);
  assert.equal(looks[42].ink,"#ffffff");
  const {cursor,rows}=receipts([
    {seq:3,id:"gift-friend",senderId:"42",recipientId:"12",wish:"好运连连"},
    {seq:2,id:"gift-boba",senderId:"12"}, {seq:1,id:"gift-cat",senderId:"8"},
    {seq:4,id:"new-product"}, {seq:2,id:"gift-boba",senderId:"12"},
  ],members,1);
  assert.equal(cursor,4);
  assert.deepEqual(rows.map(({sender,to,name})=>[sender,to,name]),[["甲","全桌","请全桌喝奶茶"],["乙","甲","好运连连"]]);
});

test("a stale lobby response cannot replace a new table's balance, music, or theme", async t => {
  const p=mount(t);
  let finish;
  const tracks=[];
  p.audio={useTableTrack:k=>tracks.push(k)};
  t.mock.method(api,"room",()=>new Promise(resolve=>{finish=resolve;}));
  const inFlight=p.readAtelier();
  p.setData(p.resetAtelier());
  p.room.code="333333";
  finish({...roomView,balance:900,themeId:8});
  await inFlight;
  assert.equal(p.data.atTheme,null);
  assert.equal(p.data.atBalance,null);
  assert.deepEqual(p.data.atLooks,{});
  assert.deepEqual(tracks,[""]);
});

test("event cursor, motion preferences and manual replay survive a muted live deal", async t => {
  const p=mount(t);
  const after=[];
  t.mock.method(api,"room",async q=>{
    after.push(q.after);
    return {...roomView,themeId:7,events:[{seq:81,id:"gift-boba",senderId:"42",createdAt:Date.now()}]};
  });
  p.setData({propPrefs:{receive:false}});
  await p.readAtelier();
  await p.readAtelier();
  assert.deepEqual(after,[0,81]);
  assert.equal(p.data.atTheme.id,7);
  assert.equal(p.data.atFilm,null);
  assert.equal(p.data.atHistory.length,1);
  assert.deepEqual(p.data.atRecipients.map(m=>m.id),[42,8]);
  p.openAtelierGifts();
  await flush();
  p.replayAtelier(event({seq:81}));
  assert.equal(p.data.atFilm.code,"boba");
  p.closeAtelierFilm();
  assert.equal(p.data.atFilm,null);
});

test("two taps plus a dropped gift response retry the same request, not the same charge twice", async t => {
  const p=mount(t);
  let count=0;
  const buy=t.mock.method(api,"buy",async()=>{
    if(++count===1) throw Error("connection dropped");
    return {balance:311};
  });
  t.mock.method(api,"room",async()=>({...roomView,balance:count===2?311:321}));
  p.openAtelierGifts(event({id:"gift-boba"}));
  await flush();
  p.previewAtelierGift();
  assert.equal(buy.mock.callCount(),0);
  p.closeAtelierFilm();
  p.prepareAtelier();
  await Promise.all([p.placeAtelierOrder(),p.placeAtelierOrder()]);
  assert.equal(buy.mock.callCount(),1);
  assert.match(p.data.atIssue,/重试/);
  assert.equal(p.data.atBalance,321);
  p.assets.mock.mockImplementation(async()=>{throw Error("assets now offline");});
  await p.placeAtelierOrder();
  assert.equal(p.data.sheet,"");
  assert.equal(p.data.atBalance,311);
  assert.equal(buy.mock.callCount(),2);
  const [a,b]=buy.mock.calls.map(c=>c.arguments[0]);
  assert.deepEqual(a,b);
  assert.ok(a.requestId);
  assert.equal(a.id,"gift-boba");
  assert.equal(a.roomId,"123456");
  assert.equal(a.expectedPrice,10);
});

test("a friend gift names a current seated account and includes the selected greeting",async t=>{
  const p=mount(t);
  const buy=t.mock.method(api,"buy",async()=>({balance:291}));
  t.mock.method(api,"room",async()=>roomView);
  p.openAtelierGifts(event({kind:"friend"}));
  await flush();
  p.chooseAtelierWish(event({wish:"恭喜获胜"}));
  p.prepareAtelier(event({id:12}));
  assert.equal(p.data.atOrder,null);
  p.prepareAtelier(event({id:42}));
  p.data.members=members.slice(0,1);
  await p.placeAtelierOrder();
  assert.equal(buy.mock.callCount(),0);
  p.data.members=members;
  await p.placeAtelierOrder();
  const {recipientId,wish,expectedPrice,id}=buy.mock.calls[0].arguments[0];
  assert.deepEqual({recipientId,wish,expectedPrice,id},{recipientId:"42",wish:"恭喜获胜",expectedPrice:30,id:"gift-friend"});
});

test("offline room reads are optional and never interfere with a playable board", async t=>{
  const p=mount(t);
  t.mock.method(api,"room",async()=>{throw Error("no network");});
  p.openAtelierGifts();
  await flush();
  assert.equal(p.data.atLoading,false);
  assert.match(p.data.atIssue,/未同步/);
  assert.equal(p.data.atTheme,null);
  assert.equal(p.data.mode,"table");
  assert.equal(p.data.busy,undefined);
  p.prepareAtelier();
  assert.equal(p.data.atOrder,null);
  p.dismiss();
  assert.equal(p.data.sheet,"");
  assert.equal(p.sent.length,0);
});

test("permission revocation clears local artwork and dismisses only the paid overlay",async t=>{
  const p=mount(t);
  t.mock.method(api,"room",async()=>{throw Object.assign(Error("restricted"), {code:"mini_feature_restricted"});});
  p.setData({sheet:"atelier",atTab:"gifts",atTheme:p.data.atThemes[3],atLooks:roomView.looks,atPoster:true});
  await p.readAtelier();
  assert.equal(p.data.atAccess,"hidden");
  assert.equal(p.data.sheet,"");
  assert.equal(p.data.atTheme,null);
  assert.equal(p.data.atPoster,false);
  assert.deepEqual(p.data.atLooks,{});
  assert.equal(p.data.mode,"table");
  p.setData({sheet:"result",atAccess:"visible"});
  await p.readAtelier();
  assert.equal(p.data.sheet,"result");
});

test("all four export editions render different source quadrants and respect privacy switches",()=>{
  const final={
    posterRoom:{gameType:"zhajinhua",battle:{},name:"周末牌局",settledAt:Date.now(),rounds:[1,2]},
    rows:[{name:"甲",totalPoints:9,amountCents:200},{name:"乙",totalPoints:-9,amountCents:-200}],
    transfers:[{fromName:"乙",toName:"甲",amountText:"2.00 金币"}],rateText:"0.22 金币",
  };
  const text=[],coords=[];
  const c=new Proxy({
    fillText:t=>text.push(t),drawImage:(_,x,y)=>coords.push([x,y]),measureText:s=>({width:s.length*22}),
    createLinearGradient:()=>({addColorStop(){}}),
  },{get:(target,k)=>target[k] || (()=>{})});
  const m=report(final,false,true);
  for(let i=0;i<4;i++)paint(c,m,{width:1200,height:1600},i);
  assert.deepEqual(coords,[[3,3],[603,3],[3,803],[603,803]]);
  assert.ok(text.includes("+9 分"));
  assert.doesNotMatch(text.join(""),/金币|积分流向/);
  paint(c,report(final,true,true),{width:1200,height:1600},0);
  assert.ok(text.includes("2.00 金币"));
  assert.match(text.join(""),/积分流向/);
});

test("poster export requires an unlocked final room and never silently repurchases", async t=>{
  const p=mount(t);
  let saved=0;
  wx.saveImageToPhotosAlbum=()=>saved++;
  const buy=t.mock.method(api,"buy",async()=>({balance:301}));
  t.mock.method(api,"room",async()=>({...roomView,balance:301,poster:true}));
  p.room.final={};
  p.setData({mode:"final",atPreview:"generated",atTab:"report",sheet:"atelier"});
  const save=event({action:"save"});
  p.deliverAtelierPoster(save);
  assert.equal(saved,0);
  p.prepareAtelier();
  await p.placeAtelierOrder();
  assert.equal(p.data.atTab,"report");
  p.deliverAtelierPoster(save);
  assert.equal(saved,1);
  p.prepareAtelier();
  await p.placeAtelierOrder();
  assert.equal(buy.mock.callCount(),1);
  assert.equal(buy.mock.calls[0].arguments[0].id,"tool-poster");
  assert.equal(buy.mock.calls[0].arguments[0].expectedPrice,20);
});

test("optional art is asynchronous, non-interactive and uses only hosted visual sheets",()=>{
  for(const game of ["table","joker","sichuan"]){
    const src=file=>readFileSync(join(__dirname,"..","packages","three-card",game,file),"utf8");
    const json=JSON.parse(src("index.json"));
    assert.equal(json.componentPlaceholder["atelier-art"],"view");
    assert.equal(json.usingComponents["atelier-art"],"/components/atelier-art/index");
    assert.match(src("atelier.wxss"),/pointer-events:\s*none/);
    assert.doesNotMatch(src("atelier.wxss"),/url\s*\(/);
    if(game==="table")continue;
    assert.match(src("index.wxml"),/kind="game"/);
    assert.match(src("index.wxml"),game==="joker"?/skin-joker-ace/:/skin-sichuan-ice/);
  }
});

test("原生牌桌按选定主题发牌、搓牌和弃牌，倒计时与长昵称保留操作空间", t => {
  const { existsSync, readdirSync } = require("node:fs");
  const wcc = join(process.env.WCC_DIR ||
    "/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec",
    process.platform === "win32" ? "wcc.exe" : "wcc");
  if (!existsSync(wcc)) return t.skip("未安装微信开发者工具");
  const cwd = join(__dirname, "..");
  const files = ["templates", "packages/three-card"].flatMap(dir =>
    readdirSync(join(cwd, dir), {recursive:true}).filter(f => /\.(wxml|wxs)$/.test(f))
      .map(f => "./" + dir + "/" + f.replaceAll("\\", "/")));
  const compiled = require("node:child_process").execFileSync(wcc, files, {cwd, encoding:"utf8", maxBuffer:8*1024*1024});
  const ctx = { window:{}, console };
  require("node:vm").runInNewContext(compiled, ctx);
  const render = ctx.$gwx("./packages/three-card/table/index.wxml");
  const flat = n => n?.tag ? [n,...n.children.flatMap(flat)] : [];
  const players = Array.from({length:8}, (_,i) => ({i,id:i+10,name:"测试长昵称".repeat(3),cards:[{i:0},{i:1},{i:2}]}));
  const hand = {players,others:players.slice(1),turn:1,mine:players[0]};
  const data = {
    ...atelierData, tplReady:true, mode:"table", count:8, me:0, self:players[0], hand,
    tpl:{layout:[{type:"table"},{type:"controls"}]}, atTheme:atelierData.atThemes[7],
    art:{chip:"chip",card:"classic"}, fx:{seats:players.map(()=>({balance:-6392.5})),deck:"left:50%;",cards:[{index:0}]},
    banners:[{kind:"deal",animated:true,duration:1500}],
  };
  const nodes = patch => flat(render({...data,...patch}));
  const has = cls => n => n.attr?.class?.split(/\s+/).includes(cls);
  const gifts = nodes({sheet:"atelier",atTab:"gifts"});
  assert.equal(gifts.filter(has("at-thumb")).length,12);
  assert.equal(gifts.filter(has("at-symbol")).length,12);
  assert.equal(gifts.filter(has("prop-atlas")).length + gifts.filter(has("at-badge")).length,12);
  const themes = nodes({sheet:"atelier",atTab:"themes"});
  assert.equal(themes.filter(has("at-thumb")).length,13);
  for (const t of atelierData.atThemes.slice(1)) assert.ok(t.symbol?.src || media.assetUrl(t.badge || t.cover));
  for (const g of atelierData.atGifts) assert.ok(media.assetUrl(g.badge || "table-props/"+g.symbol.src+".png"));
  const final = nodes({mode:"final",signedIn:true,atAccess:"visible",tpl:{layout:[{type:"result"}]}});
  assert.equal(final.filter(has("at-celebrate-art")).length,3);
  assert.equal(final.filter(has("at-symbol")).length,2);
  const deal = nodes({});
  assert.equal(deal.filter(has("at-score-wide")).length,7);
  assert.equal(deal.filter(has("at-wait-name")).length,1);
  assert.equal(deal.filter(has("at-print")).length,2);
  for (const n of deal.filter(has("at-print"))) assert.equal(n.attr.code,7);
  assert.equal(nodes({atTheme:null}).filter(has("at-print")).length,0);
  assert.equal(nodes({atTheme:null}).filter(has("flight-back")).length,1);
  const cold = nodes({atTheme:null,art:{}});
  assert.equal(cold.filter(x=>has("flight-back")(x)&&has("card-fallback")(x)).length,1);
  assert.equal(cold.filter(x=>has("dealer-pack")(x)&&has("card-fallback")(x)).length,1);
  for (const css of ["effects.wxss","index.wxss"]) {
    assert.doesNotMatch(readFileSync(join(cwd,"packages/three-card/table",css),"utf8"),/\.(?:dealt|discard|b-cards)\s+image\b/);
  }
  const fold = nodes({banners:[{kind:"fold",seat:1}]});
  assert.equal(fold.filter(has("at-mini-back")).length,2);
  for (const card of [...deal.filter(has("at-print")), ...fold.filter(has("at-mini-back"))]) {
    assert.equal(card.attr.baseCard,data.art.card);
  }
  const mine = {...hand.mine,seen:true,acting:true,cards:players[0].cards.map(c=>({...c,face:true}))};
  const active = {banners:[], hand:{...hand,mine}};
  const peek = nodes({...active,peek:{phase:"hold"}});
  assert.equal(peek.filter(has("card-back-ghost")).filter(has("at-print")).length,3);
  assert.ok(peek.filter(has("card-back-ghost")).every(card=>card.attr.baseCard===data.art.card));
  const film = {...active,atFilm:{kind:"gift",code:"boba",sender:"同桌",name:"奶茶"}};
  assert.equal(nodes({...film,left:18}).filter(has("at-toast")).length,1);
  assert.equal(nodes({...film,left:5}).filter(has("at-toast")).length,0);
  function labels(text, balance) {
    const atLooks = {10:{bubble:"cloud"},11:{nick:"prism"}};
    const list = nodes({atLooks, chatBubbles:{0:{side:"self",text}},
      fx:{seats:players.map(()=>({balance}))}});
    const step = kind => list.find(n=>n.attr?.kind === kind)?.attr.step;
    return [step("bubble"),step("nick")];
  }
  const short = labels("稳", -1), long = labels("再来一局", -6392.5);
  assert.equal(short[0],1);
  assert.equal(long[0],4);
  assert.ok(Number.isFinite(short[1]) && Number.isFinite(long[1]) && short[1] !== long[1]);
});
