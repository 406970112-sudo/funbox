const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const art = require("../components/atelier-art/render");
const skins = require("../utils/atelier-skins");
const api = require("../utils/atelier");
const { acceptPageFeatures } = require("../utils/feature-entries");
const media = require("../utils/online-assets");
const catalog = require("../packages/atelier/catalog");
const seed = require("../config/asset-seed");
const tick = () => new Promise(r => setImmediate(r));

test("权益馆所有首开图、图集和牌背均有对应的网站原图和版本，不依赖首次拉取清单", () => {
  const source = path.resolve(__dirname,"../../frontend/assets/atelier");
  const files = fs.readdirSync(source).filter(f => !f.startsWith(".")).sort();
  const assets = Object.keys(seed).filter(k => k.startsWith("atelier/")).sort();
  assert.deepEqual(files.map(name => "atelier/" + name), assets);
  for (const name of files) {
    const data = fs.readFileSync(path.join(source, name));
    const key = "atelier/" + name;
    const version = crypto.createHash("sha1").update(data).digest("hex");
    assert.equal(seed[key], version, name);
    assert.equal(media.assetUrl(key), "https://xwhub.cn/miniprogram/atelier/" + name.replace(".", "." + version + "."));
  }
  for (const item of catalog) {
    const kind = item.art === "set" ? "tool" : item.art;
    const kinds = ["frame","nick","bubble"].includes(kind) ? [kind,"setting"] : [kind];
    for (const k of kinds) for (const motion of [false,true]) {
      for (const file of art.painter(k,item.code).files(k,item.code,motion)) {
        assert.ok(seed["atelier/"+file+".png"], item.id+" "+file);
      }
    }
    if (kind === "table") assert.ok(seed[art.back(item.code).src]);
  }
  for (const key of ["three-card/dealer-crown.png","points/gift.png"]) assert.ok(seed[key]);
  assert.equal(art.back(0), null);
  assert.equal(art.back(13), null);
});

function context(t) {
  const session = { token:"first" };
  global.wx = {
    getStorageSync: key => key === "accessToken" ? session.token : undefined,
    setStorageSync() {}, removeStorageSync() {},
  };
  const page = { canvas:{}, data:{}, setData(patch){ Object.assign(this.data,patch); } };
  const pending = [];
  t.mock.method(api, "state", scope => new Promise((resolve,reject) => pending.push({scope,resolve,reject})));
  const policy = (enabled=true) => acceptPageFeatures(session.token, {
    viewerRole:"normal", features:["points-atelier","points-extras"].map(id => ({
      id, audience:"signed_in", visiblePlacements:["points"], enabled, maintenance:false,
    })),
  });
  t.after(() => { skins.hide(page); delete global.wx; });
  return { session, page, pending, policy };
}

test("切号、关闭入口和退到后台立即隔离旧画布和迟到的权益响应", async t => {
  const {session,page,pending,policy} = context(t);
  policy();
  skins.show(page,"game.zombie");
  policy();
  assert.equal(pending.length,1);
  const wear = {equipped:{"skin-zombie":"skin-zombie-fire"}};
  pending.shift().resolve(wear);
  await tick();
  assert.equal(skins.skin(page.canvas).id,"skin-zombie-fire");
  policy();
  assert.equal(pending.length,0);
  skins.hide(page);
  session.token="second";
  policy();
  skins.show(page,"game.zombie");
  assert.equal(page.data.atelierSkin,"");
  assert.equal(skins.skin(page.canvas),undefined);
  policy(false);
  pending.shift().resolve(wear);
  await tick();
  assert.equal(page.data.atelierAvailable,false);
  policy();
  skins.hide(page);
  pending.shift().resolve(wear);
  await tick();
  assert.equal(skins.skin(page.canvas),undefined);
  skins.show(page,"game.zombie");
  pending.shift().reject(new Error("offline"));
  await tick();
  assert.equal(page.data.atelierAvailable,false);
  policy();
  pending.shift().resolve(wear);
  await tick();
  assert.equal(page.data.atelierSkin,"skin-zombie-fire");
  session.token="";
  skins.show(page,"game.zombie");
  assert.equal(skins.skin(page.canvas),undefined);
  assert.ok(!JSON.stringify(page.data).includes("second"));
});

test("邀请函按真实组局查询，其他工具读取自己的装备槽位", async t => {
  const {page,pending,policy} = context(t);
  policy();
  page.id="meetup-A";
  skins.show(page,"meetups.detail");
  assert.deepEqual(pending[0].scope,{meetupId:page.id});
  pending.shift().resolve({owned:{"tool-meetup-picnic":{}}});
  await tick();
  assert.equal(page.data.atelierSkin,"tool-meetup-picnic");
  assert.deepEqual(page.data.atelierInvitations,{"tool-meetup-picnic":true});
  for (const [picnic,expected] of [[true,"tool-meetup-picnic"],[false,"tool-meetup"],[true,"tool-meetup"],[false,"tool-meetup"]]) {
    skins.show(page,"meetups.detail");
    pending.shift().resolve({owned:{"tool-meetup":{},"tool-meetup-picnic":picnic?{}:null,"tool-ledger":{}}});
    await tick();
    assert.equal(page.data.atelierSkin,expected);
    assert.deepEqual(page.data.atelierInvitations,picnic?{"tool-meetup":true,"tool-meetup-picnic":true}:{"tool-meetup":true});
  }
  policy(false);
  assert.deepEqual(page.data.atelierInvitations,{});
  skins.hide(page);
  policy();
  const equipped = {"tool-ledger":"tool-ledger-people","tool-notebook":"tool-notebook-trip"};
  for (const [key,slot] of [["ledger.overview","tool-ledger"],["notes.home","tool-notebook"]]) {
    skins.show(page,key);
    pending.shift().resolve({equipped});
    await tick();
    assert.equal(page.data.atelierSkin,equipped[slot]);
  }
  assert.equal(require("../utils/table-props").ledger({source:"atelier",propKind:"锦鲤游园"}),"锦鲤游园");
});

test("重连仅补载失败的图层，长短屏不拉伸游戏装扮，也不改变触控区域", async t => {
  const {page,pending,policy}=context(t);
  let notify,attempts=0;
  const loads=[];
  t.mock.method(media,"subscribeAssets",cb=>{notify=cb;return ()=>{notify=null;};});
  t.mock.method(media,"loadAsset",async key=>{loads.push(key);return key;});
  page.canvas.createImage=()=>({
    width:1254,height:1254,
    set src(name) {
      if (name.endsWith("-sky.png") && attempts++===0) this.onerror();
      else this.onload();
    },
  });
  policy();
  skins.show(page,"game.paws");
  pending.shift().resolve({equipped:{"skin-paws":"skin-paws-spring"}});
  await tick();
  const coat=skins.skin(page.canvas);
  assert.equal(coat.img,undefined);
  assert.equal(typeof coat.actor,"function");
  notify();
  notify();
  await tick();
  assert.equal(loads.length,3);
  assert.equal(attempts,2);
  assert.equal(coat,skins.skin(page.canvas));
  for (const [w,h,pixelW,pixelH] of [[240,358,320,519],[390,790,320,542],[390,790,430,932],[390,390,320,320]]) {
    const unitY=pixelW/w/(pixelH/(w===240?458:h));
    const ctx={drawImage(img,x,y,sw,sh,...rect){
      assert.deepEqual(rect,[0,39,w,h]);
      assert.ok(x>=630 && x+sw<=1251.001 && y>=3 && y+sh<=624.001);
      assert.ok(Math.abs((w/sw)/(h/sh)*unitY-1)<1e-6);
    }};
    assert.equal(skins.scene(ctx,coat,0,39,w,h,unitY),true);
  }
  skins.hide(page);
  assert.equal(notify,null);
});

test("画布初次断网可恢复，切后台取消帧，卸载后不重绘，牌背不创建画布", async t => {
  let definition, connected=false, refresh, frame=0;
  global.Component = spec => { definition=spec; };
  global.wx = {getStorageSync(){},nextTick:fn => fn(), getWindowInfo:()=>({pixelRatio:3})};
  t.after(() => {delete global.Component; delete global.wx;});
  t.mock.method(media,"loadAsset",async () => connected ? "verified-temp" : "");
  t.mock.method(media,"subscribeAssets",f => {refresh=f; return ()=>{refresh=null;};});
  t.mock.method(art,"painter",()=>({
    files:()=>["fish-ring"],create:()=>({moving:true,draw(){}}),
  }));
  const events = [];
  let decoded=0, clears=0;
  const cv = {
    getContext:()=>({clearRect(){clears++;},save(){},restore(){},setTransform(){}}),
    createImage:()=>({set src(v){decoded++;assert.equal(v,"verified-temp"); this.onload();}}),
    requestAnimationFrame:()=>++frame, cancelAnimationFrame:()=>frame--,
  };
  const selector = { select(){return this;}, fields(){return this;}, exec(cb){cb([{node:cv,width:40,height:40}]);} };
  delete require.cache[require.resolve("../components/atelier-art/index")];
  require("../components/atelier-art/index");
  const inst = {
    ...definition.methods, data:{kind:"frame",code:"koi",mode:"live",motion:true},
    createSelectorQuery:()=>selector, triggerEvent:event=>events.push(event),
  };
  definition.lifetimes.ready.call(inst);
  await tick();
  assert.deepEqual(events,["error"]);
  connected=true;
  refresh();
  await tick();
  assert.equal(cv.width,120);
  assert.deepEqual(events,["error","ready"]);
  assert.equal(frame,1);
  inst.data.phase="deal";
  inst.schedule();
  assert.equal(clears,1);
  await tick();
  assert.equal(clears,2);
  assert.equal(decoded,1);
  definition.pageLifetimes.hide.call(inst);
  assert.equal(frame,0);
  definition.pageLifetimes.show.call(inst);
  assert.equal(frame,1);
  definition.lifetimes.detached.call(inst);
  assert.equal(inst.decoded,null);
  assert.equal(frame,0);
  assert.equal(refresh,null);
  const card = {
    ...definition.methods, data:{kind:"back",code:7},
    createIntersectionObserver(){assert.fail("牌背不应创建观察器");},
    setData(d){assert.equal(d.card.src,"atelier/silk.png");},
  };
  definition.lifetimes.ready.call(card);
  definition.lifetimes.detached.call(card);
});

test("未滚到的商品不争抢下载，换分类及重连只加载当前封面", async t => {
  let spec, enter, online;
  const downloads=[];
  global.Component=def=>{spec=def;};
  t.after(()=>{ delete global.Component; });
  t.mock.method(media,"loadAsset",async key=>{downloads.push(key); return "verified";});
  t.mock.method(media,"subscribeAssets",callback=>{online=callback; return ()=>{};});
  delete require.cache[require.resolve("../components/fb-asset/index")];
  require("../components/fb-asset/index");
  const tile={
    ...spec.methods, data:{lazy:true,src:"atelier/preview-sakura.jpg"},
    setData(d){Object.assign(this.data,d);},
    createIntersectionObserver(){return {relativeToViewport(){return this;}, observe(selector,f){enter=f;}, disconnect(){}};},
  };
  spec.lifetimes.attached.call(tile);
  spec.lifetimes.ready.call(tile);
  enter({intersectionRatio:0});
  online();
  tile.data.src="atelier/preview-koi.jpg";
  spec.properties.src.observer.call(tile);
  assert.deepEqual(downloads,[]);
  enter({intersectionRatio:.02});
  await tick();
  assert.deepEqual(downloads,[tile.data.src]);
  assert.equal(tile.data.path,"verified");
  spec.lifetimes.detached.call(tile);
  enter({intersectionRatio:1});
  assert.equal(downloads.length,1);
});

test("两款僵尸装扮的玩家光圈随时间移动，战斗绘制保持画布状态平衡", () => {
  const {canvasFactory}=require("./helpers/zombie-canvas.cjs");
  const {makeBattle}=require("../packages/zombie/engine/index");
  const {makeSprites,atlasSizes}=require("../packages/zombie/media-manifest");
  for (const id of ["skin-zombie","skin-zombie-fire"]) {
    const {createCanvas,surfaces}=canvasFactory();
    const canvas=createCanvas();
    const sprites=makeSprites(atlasSizes.map(([width,height])=>({width,height})));
    const engine=makeBattle({canvas,sprites,createCanvas,syncSeed:817,questSeed:3});
    const ctx=canvas.getContext("2d"), arc=ctx.arc, angles=new Set();
    ctx.arc=(...args)=>{
      if (args[2]===23 && Math.abs(args[4]-args[3]-1.39)<1e-6) angles.add(args[3]);
      arc(...args);
    };
    skins.bindCanvas({canvas,data:{atelierSkin:id}});
    engine.enter();
    engine.auto();
    for (let i=0;i<150;i++) {
      engine.step(1/60);
      if (i%10===0) engine.render();
    }
    assert.ok(angles.size>6,id);
    assert.ok(surfaces.every(s=>!s.depth));
    engine.stop();
  }
});

test("开发者工具独立画布只给背景生成一张图，迟到的导出不能盖掉当前场景", t => {
  let component;
  const writes=[], removed=[], events=[];
  global.Component = spec => { component=spec; };
  global.wx = {
    getDeviceInfo:()=>({platform:"devtools"}),
    canvasToTempFilePath:opts=>writes.push(opts),
    getFileSystemManager:()=>({unlink:({filePath})=>removed.push(filePath)}),
  };
  t.after(()=>{delete global.Component; delete global.wx;});
  delete require.cache[require.resolve("../components/atelier-art/index")];
  require("../components/atelier-art/index");
  const inst={...component.methods,data:{...component.data,kind:"table",code:7},
    triggerEvent:name=>events.push(name),setData(d,cb){Object.assign(this.data,d);cb?.();}};
  assert.equal(inst.data.split,true);
  const job=()=>({id:"7",cv:{width:660,height:900},c:{save(){},restore(){},setTransform(){},clearRect(){}},
    film:{draw(){},moving:false},snapshot:true});
  inst.visible=true;
  inst.job=job(); inst.run();
  inst.job=job(); inst.run();
  writes[1].success({tempFilePath:"new"});
  writes[0].success({tempFilePath:"old"});
  assert.equal(inst.data.still,"new");
  assert.deepEqual(events,["ready"]);
  component.lifetimes.detached.call(inst);
  assert.deepEqual(removed,["old","new"]);
});
