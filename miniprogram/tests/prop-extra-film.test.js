const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../utils/table-props");
const { brush, pt } = require("../components/fb-prop-stage/film/paint");
const { drawScene, pairStills, impacts } = require("../components/fb-prop-stage/film/scene");
const { interceptTime } = require("../components/fb-prop-stage/film/combos");
const all = P.ids.map(P.item).filter(p => p.art >= 60);
const pairs = P.recipes.slice(8);
const view = { w:390, h:184, src:0, dest:1, a:pt(100,100), b:pt(292,100), radius:30, people:[{name:"我"},{name:"好友"}] };

function image(key) {
  return { key, width:768, height:576 };
}
function canvas() {
  const stack = [];
  const g = {
    calls:[], labels:[], globalAlpha:1,
    save() { stack.push(this.globalAlpha); },
    restore() { assert.ok(stack.length); this.globalAlpha = stack.pop(); },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    drawImage(img,x,y,w,h,...rest) {
      assert.ok(x>=0 && y>=0 && x+w<=img.width+.001 && y+h<=img.height+.001, img.key);
      assert.ok(rest.every(Number.isFinite));
      this.calls.push([img.key,x,y,w,h]);
    },
    fillText(value) { this.labels.push(value); },
    check() { assert.equal(stack.length,0); },
  };
  // 特意不提供浏览器专用的 ellipse 和 roundRect。
  for (const name of "arc arcTo beginPath clearRect clip closePath fill fillRect lineTo moveTo rotate scale stroke strokeText translate".split(" ")) {
    g[name] = (...args)=>{ for (const n of args) if (typeof n==="number") assert.ok(Number.isFinite(n),name); };
  }
  return g;
}

test("三张新图集的 27 款道具和 9 个独立部件均按四列三行取图，搬砖避开右缘",()=>{
  assert.equal(all.length,27);
  const g=canvas(), pen=brush(g,0,image,[]);
  for (let i=0;i<36;i++) {
    const art=60+i, p=all[i];
    if (p) assert.equal(p.art,art);
    pen.sprite(p?.id ?? art,pt(51,51),100);
    const file="table-props/atlas-"+"efg"[Math.floor(i/12)]+".png";
    assert.deepEqual(g.calls.at(-1),[file,192*(i%4),192*Math.floor((i%12)/4),192*(art===69?.96:1),192]);
  }
  g.check();
});

test("新品和组合的弱网首帧只显示一条可读名称，所有后续部件在首帧开始下载",()=>{
  assert.equal(pairs.length,10);
  for (const action of [...all.map(p=>p.id),...pairs,{...pairs[7],from:"gongfu"}]) {
    const g=canvas(), requested=new Set(), pair=typeof action!=="string";
    drawScene(g,view,action,0,false,key=>{requested.add(key);return null;});
    assert.deepEqual(g.labels,[pair?action.name:P.item(action).name]);
    const ready=key=>{ assert.ok(requested.has(key),key);return image(key); };
    for (const t of [interceptTime,571,827,1030,1280,1550,1710,2090,2275]) {
      drawScene(g,view,action,t,false,ready);
      g.check();
    }
    assert.ok(g.calls.length>0);
    const still=pair?pairStills[action.id]:1270;
    assert.ok(Number.isFinite(still));
    const result=drawScene(g,{...view,trial:true},action,still,true,ready);
    assert.deepEqual(result.move,[0,0,1,1]);
    g.check();
  }
});

test("头像命中后回正，钓鱼竿的咸鱼在 1690 毫秒回拍发起方",()=>{
  for (const id of ["bricks","shades","pig","chili","buoy","wind"]) {
    const g=canvas(), at=t=>drawScene(g,view,id,t,false,image);
    assert.equal(at(impacts[id]+80).n,1);
    assert.notDeepEqual(at(impacts[id]+80).move,[0,0,1,1],id);
    const end=at(2309).move;
    assert.ok(end.every((n,i)=>Math.abs(n-(i<2?0:1))<1e-9));
  }
  const rod=pairs.find(p=>p.from==="rod"), g=canvas();
  const at=t=>drawScene(g,view,rod,t,false,image);
  assert.deepEqual(at(1689).move,[0,0,1,1]);
  assert.equal(at(1750).n,0);
  assert.notDeepEqual(at(1750).move,[0,0,1,1]);
});

function mount(t) {
  const assets=require("../utils/online-assets");
  const entry=require.resolve("../components/fb-prop-stage/film/index");
  let spec, refresh, frame;
  const downloads=[], decoding=[], g=canvas();
  t.mock.method(assets,"loadAsset",async key=>{downloads.push(key);return "wxfile://"+key;});
  t.mock.method(assets,"subscribeAssets",cb=>{refresh=cb;return ()=>{refresh=null;};});
  global.wx={getWindowInfo:()=>({pixelRatio:2})};
  global.Component=definition=>{spec=definition;};
  delete require.cache[entry];
  require(entry);
  delete global.Component;
  const node={
    requestAnimationFrame(cb){frame=cb;return 1;},cancelAnimationFrame(){frame=null;},
    getContext(){return g;},createImage(){const img={};decoding.push(img);return img;},
  };
  const c={ ...spec.methods, data:{scenes:[],preview:null,viewWidth:812,viewHeight:375},
    setData(p){Object.assign(this.data,p);},
    createSelectorQuery(){return { select(){return this;},fields(){return this;},
      exec(cb){cb([{node,width:375,height:812}]);} };}
  };
  spec.lifetimes.ready.call(c);
  const detach=()=>spec.lifetimes.detached.call(c);
  t.after(()=>{ if(!c.disposed)detach();delete global.wx;delete require.cache[entry]; });
  return {c,g,node,downloads,decoding,detach,refresh:()=>refresh(),tick(){const cb=frame;frame=null;cb();assert.ok(!c.data.failed);},
    resize:()=>spec.observers["viewWidth, viewHeight"].call(c)};
}

test("麻将横屏覆盖旋转后宽高，老图迟到不会覆盖新缓存，解码失败不逐帧重试", async t=>{
  const {c,node,downloads,decoding,detach,refresh,tick,resize}=mount(t);
  assert.deepEqual([node.width,node.height],[1624,750]);
  c.data.viewWidth=0;c.data.viewHeight=0;resize();
  assert.deepEqual([node.width,node.height],[750,1624]);
  c.data.preview={trial:true,full:false,people:view.people,p:P.item("director"),started:Date.now()};
  tick();
  await Promise.resolve();
  const key="table-props/atlas-e.png";
  assert.deepEqual(downloads,[key]);
  const old=decoding[0];
  refresh();tick();
  await Promise.resolve();
  const current=decoding[1];
  assert.equal(current.src,"wxfile://"+key);
  current.onerror();
  c.redraw();tick();
  assert.deepEqual(downloads,[key,key]);
  refresh();tick();
  await Promise.resolve();
  const fresh=decoding[2];
  Object.assign(fresh,image(key));
  fresh.onload();old.onload();
  tick();
  assert.equal(c.images.get(key),fresh);
  detach();
  fresh.onload();
  assert.equal(c.images.size,0);
});

test("棋局以功夫茶回礼，牌桌以贴纸回礼，等待回敬保留提示且不重复绘制面板台词", t=>{
  const {c,g}=mount(t);
  c.picture=image;
  const scene={from:{x:50,y:113},to:{x:630,y:222,w:51},own:-1,started:Date.now(),full:false,pair:15,p:P.item("tea")};
  c.data.scenes=[scene];
  c.paint();
  assert.ok(g.calls.some(([key])=>key==="table-props/friends.png"));
  g.calls.length=0;
  Object.assign(scene,{cards:false,p:P.item("gongfu")});
  c.paint();
  assert.ok(g.calls.some(([key])=>key==="table-props/atlas-d.png"));
  assert.ok(!g.labels.includes(P.recipes[15].name));
  scene.hold=true;
  c.paint();
  assert.ok(g.labels.includes("等待回敬"));
  Object.assign(scene,{hold:false,pair:null,p:P.item("tap")});
  c.paint();
  assert.ok(!g.labels.includes(scene.p.line));
  g.check();
});
