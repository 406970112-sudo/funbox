// Run after sync-mini-assets.cjs with Playwright and Chrome installed. The
// local test origin serves the exact digest-named files from the website build.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const catalog = Object.values(require("../miniprogram/packages/atelier/catalog"));
const { assetUrl } = require("../miniprogram/utils/online-assets");
const root = path.resolve(__dirname, "..");
const folder = path.join(root, "miniprogram/components/atelier-art");
const output = process.env.OUT;
// Exercise the actual entry rows while changing themes on the same page.
// Only the mini program custom elements and rpx are adapted for Chrome.
async function checkEntries(page) {
  const theme=require("../miniprogram/utils/theme");
  const read=file=>fs.readFileSync(path.join(root,"miniprogram",file),"utf8");
  const stylesheet=file=>read(file).replace(/@import\s+["']([^"']+)["'];/g,(_,src)=>
    stylesheet(src.startsWith("/")?src.slice(1):path.join(path.dirname(file),src)));
  const states=Object.keys(theme.THEME_LABELS).map(id=>theme.getThemePreview(id));
  // The native pages are isolated. In particular, the workbench also has
  // an unrelated .identity-copy class used in an account dialog.
  const css=stylesheet("app.wxss")+stylesheet("pages/profile/panel.wxss")+
    "@scope (.points-sample){"+stylesheet("packages/points/index.wxss")+"}"+
    "@scope (.admin-sample){"+stylesheet("packages/admin/workbench/index.wxss")+"}";
  const user=read("pages/profile/panel.wxml").split('class="identity-card"')[1].split('<view wx:else class="guest-card"')[0]
    .replace(/<image wx:if="{{avatarUrl}}"[\s\S]*?<view wx:else class="avatar/, '<view class="avatar')
    .replace("{{wear.frame ? 'wearing' : ''}}","wearing").replace("{{initial}}","星")
    .replace("{{displayName}}","小星星和好朋友们一起玩游戏").replaceAll("{{maskedUsername}}","123****1234")
    .replace(/(<atelier-art [^>]+)\/>/,"$1></atelier-art>");
  const admin=read("packages/admin/workbench/index.wxml").match(/<fb-asset wx:elif="{{item.id === 'atelier'}}"[^>]+>积<\/fb-asset>/)[0];
  const profile=read("pages/profile/panel.wxml").split('class="points-row atelier-profile"')[1].split('</view>\n          <view class="points-row"')[0];
  const points=read("packages/points/index.wxml").split('class="line row-entry" bindtap="openAtelier"')[1].split('</view>\n    </view>')[0];
  const markup=('<view class="account-card fb-card"><view class="identity-area"><view class="identity-card"'+user+
    '</view><view class="points-row atelier-profile"'+profile+'</view></view>'+
    '<section class="points-sample"><view class="center"><view class="paper shortcuts"><view class="line row-entry"'+points+'</view></view></view></section>'+
    '<section class="admin-sample"><view class="workbench"><view class="workbench-rows"><view class="workbench-row">'+admin+
    '<view class="workbench-content"><text class="workbench-row-title">积分运营统计</text><view class="workbench-chevron"></view></view></view></view></view></section>')
    .replace(/{{[^}]+?maintenance[^}]*?: '([^']+)'[^}]*?}}/g,"$1")
    .replace(/<fb-asset [^>]*?class="([^"]+)" src="([^"]+)" mode="aspectFit"[^>]*>[饰积]<\/fb-asset>/g,
      (_,cls,key)=>'<img class="'+cls+'" src="'+assetUrl(key)+'">');
  await page.evaluate(()=>{document.body.innerHTML="<page><main></main></page>";});
  const style=await page.addStyleTag({content:css.replace(/([\d.]+)rpx/g,(_,num)=>Number(num)/7.5+"vw")+
    "body{margin:0} page,view,main,img{display:block} img{object-fit:contain}main{box-sizing:border-box;padding-top:4vw} .account-card{margin:0 4vw 4vw} main .center,main .workbench{min-height:0} .profile-page{height:auto} .portrait-jewel canvas{display:block;position:relative;width:120%;height:120%;left:-10%;top:-10%}"});
  await page.locator("main").evaluate((el,html)=>{el.innerHTML=html;},markup);
  for (const width of [320,390,430]) {
    await page.setViewportSize({width,height:600});
    await page.evaluate(async states=>{
      const main=document.querySelector("main");
      const icons=[...main.querySelectorAll("img")];
      const kind="frame", id="koi";
      const art=require("./render").painter(kind,id);
      const images=await Promise.all(art.files(kind,id,true).map(async name=>{
        const img=new Image();
        img.src=urls["atelier/"+name+".png"]; await img.decode(); return img;
      }));
      const cv=document.createElement("canvas");
      const host=main.querySelector(".portrait-jewel");
      host.replaceChildren(cv);
      cv.width=cv.height=Math.round(cv.getBoundingClientRect().width*3);
      const c=cv.getContext("2d");
      art.create({cv,c,id,images,kind,motion:true,mode:"live"}).draw(c,1.67);
      if (icons.length!==3) throw Error("Missing entry");
      for (const img of icons) await img.decode();
      for (const state of [...states,states[0]]) {
        main.className=["profile-page",state.themeClass,state.roleTheme?"role-skin":"",state.luluTheme?"lulu-skin":"",
          state.roleTheme?.sea?"sea-skin":"",state.roleTheme?.naruto?"ninja-skin":"",state.festivalId?"festive":""].join(" ");
        main.style.cssText=state.roleTheme?.style||state.festivalStyle||"";
        main.querySelector(".identity-area").classList.toggle("jujutsu-profile",!!state.roleTheme?.jujutsu);
        const [avatar,frame,copy,chip,area]=["avatar","portrait-jewel","identity-copy","identity-edit-chip","identity-area"]
          .map(cls=>main.querySelector("."+cls).getBoundingClientRect());
        if (avatar.width<40 || Math.abs(avatar.width-avatar.height)>1 || Math.abs(frame.width-frame.height)>1 ||
            Math.abs(frame.x+frame.width/2-avatar.x-avatar.width/2)>1 || Math.abs(frame.y+frame.height/2-avatar.y-avatar.height/2)>1 ||
            frame.left<area.left || frame.top<area.top || frame.bottom>area.bottom || frame.right>copy.left ||
            copy.width<50 || copy.right>chip.left+1 || chip.right>area.right+1) {
          throw Error("Profile overlap "+state.effectiveTheme+" "+JSON.stringify([avatar,frame,copy,chip,area]));
        }
        for(const img of icons){
          const row=img.parentElement, rect=row.getBoundingClientRect(), box=img.getBoundingClientRect();
          const icon=getComputedStyle(img);
          const white=img.classList.contains("points-coin")?icon.backgroundColor:getComputedStyle(row.parentElement).backgroundColor;
          if (white!=="rgb(255, 255, 255)" || box.width<16 || !img.naturalWidth || icon.objectFit!=="contain" ||
              row.parentElement.scrollWidth>row.parentElement.clientWidth+1 || box.left<rect.left-1 || box.right>rect.right+1 ||
              Math.abs(box.y+box.height/2-rect.y-rect.height/2)>1 || rect.right>innerWidth+1) {
            throw Error("Entry layout "+state.effectiveTheme+" "+img.className+" "+white+" "+JSON.stringify([rect,box,row.scrollWidth,row.clientWidth,innerWidth]));
          }
        }
      }
    },states);
    if (output) await page.locator("main").screenshot({path:path.join(output,"entries-"+width+".png")});
  }
  console.log(states.length,"entry themes checked at three sizes");
  await style.evaluate(el=>el.remove());
  await page.evaluate(()=>document.body.replaceChildren());
  await page.setViewportSize({width:1080,height:760});
}
// Generate shop covers from the same painter as the live product. Exclude
// surrounding controls, real names, chat messages, totals and sample orders.
async function exportCovers(page, dir) {
  fs.mkdirSync(dir,{recursive:true});
  for (const item of catalog.filter(p=>["look","tools","pass","themes","gifts"].includes(p.group) || p.id==="skin-fishing-ocean")) {
    await page.evaluate(async ({item,portrait})=>{
      const id=item.code, kind=item.art==="set"?"tool":item.art;
      function make(width,height) {
        return Object.assign(document.createElement("canvas"),{width,height});
      }
      async function load(url) {
        const img=new Image();
        img.src=url;
        await img.decode();
        return img;
      }
      async function paint(canvas,kind) {
        const art=require("./render").painter(kind,id);
        const images=await Promise.all(art.files(kind,id,true).map(name=>load(urls["atelier/"+name+".png"])));
        const c=canvas.getContext("2d");
        const film=art.create({cv:canvas,c,images,kind,id,mode:"detail",motion:true,step:1,phase:"idle"});
        c.save();
        film.draw(c,1.67);
        c.restore();
      }
      const cv=make(480,["gift","table"].includes(kind)?466:330), c=cv.getContext("2d");
      document.body.replaceChildren(cv);
      if (kind==="table") {
        // Center a small hand in the shared safe zone of the tall room grid
        // and wide in-game picker. Never bake any user or game state into it.
        const table=make(560,784);
        await paint(table,kind);
        c.drawImage(table,0,0,560,544,0,0,480,466);
        const deck=require("./render").back(id);
        const img=await load(urls[deck.src]);
        const n=Number(id), single=n===7, slot=n<7?n-1:n-8;
        const w=img.width/(single?1:3), h=img.height/(single?1:2);
        for (const k of [-1,1,0]) {
          c.save(); c.translate(240+54*k,297+Math.abs(k)*11); c.rotate(k*.29);
          c.beginPath(); c.roundRect(-46,-65,92,130,8);
          c.shadowBlur=15; c.shadowOffsetY=6; c.shadowColor="#0009";
          c.fillStyle="#202536";c.fill();c.shadowColor="transparent";c.clip();
          c.drawImage(img,(single?0:slot%3)*w+3,(single?0:Math.floor(slot/3))*h+3,w-6,h-6,-46,-65,92,130);
          c.strokeStyle="#ffedb4ac";c.lineWidth=2;c.stroke();
          c.restore();
        }
        return;
      }
      if (!["frame","bubble","nick"].includes(kind)) return paint(cv,kind);
      await paint(cv,"setting");
      if(kind==="frame") {
        const face=await load(portrait);
        c.save();
        c.beginPath(); c.arc(240,165,121,0,Math.PI*2); c.clip();
        c.drawImage(face,119,44,242,242);
        c.restore();
        const jewel=make(306,306);
        await paint(jewel,kind);
        c.drawImage(jewel,87,12);
      } else {
        const nick=kind==="nick";
        const label=make(nick?355:435,124);
        await paint(label,kind);
        c.save();c.shadowBlur=18;c.shadowColor="#00163542";c.shadowOffsetY=6;
        c.drawImage(label,(480-label.width)/2,103);
        c.restore();
        const [, , , , , , ,ink,x,y]=require("./labels").items[id];
        c.fillStyle=ink;
        c.textAlign="center";
        c.textBaseline="middle";
        c.font="bold 44px sans-serif";
        c.fillText(nick?"小福星":"一起玩吧",240+x*label.width,167+y*124);
      }
    },{item,portrait:assetUrl("avatars/cat.jpg")});
    await page.locator("canvas").screenshot({type:"jpeg",quality:94,path:path.join(dir,path.basename(item.preview))});
  }
}
async function run() {
  const b = await chromium.launch(process.env.CHROMIUM ? {} : {channel:"chrome"});
  const p = await b.newPage({ viewport:{width:1080,height:760} });
  const errors = [];
  try {
    await p.route("**/*", async route=>{
      const url = new URL(route.request().url());
      if (url.pathname==="/") return route.fulfill({ contentType:"text/html", body:"<!doctype html><body></body>" });
      const file = path.join(root,"frontend/dist",url.pathname);
      if (["avatars/cat.jpg","points/coin.png","three-card/dealer-crown.png"].some(k=>url.href===assetUrl(k))) return route.fulfill({path:file});
      if (!/^\/miniprogram\/atelier\/[\w.-]+$/.test(url.pathname) || !fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    await p.goto("https://xwhub.cn/");
    await p.addScriptTag({content:`
      const wx={createOffscreenCanvas({width,height}){return Object.assign(document.createElement("canvas"),{width,height})}}
      const modules={},cache={}
      function require(name) {
        name=name.replace("../../utils/atelier-art/","./")
        if(!cache[name]){const m={exports:{}}; modules[name](m);cache[name]=m.exports}
        return cache[name]
      }
    `});
    for (const dir of [folder,path.join(root,"miniprogram/utils/atelier-art")])
    for (const file of fs.readdirSync(dir).filter(f=>f.endsWith(".js")&&f!=="index.js")) {
      const code=fs.readFileSync(path.join(dir,file),"utf8");
      await p.addScriptTag({content:'modules["./'+file.slice(0,-3)+'"]=function(module){\n'+code+'\n}'});
    }
    const urls=Object.fromEntries(Object.keys(require("../miniprogram/config/asset-seed")).filter(k=>k.startsWith("atelier/")).map(k=>[k,assetUrl(k)]));
    await p.evaluate(urls=>{window.urls=urls},urls);
    if (process.env.COVERS) return await exportCovers(p,process.env.COVERS);
    await checkEntries(p);
    const decoded=await p.evaluate(async ()=>{
      // Decode in batches to avoid retaining every high resolution scene at once.
      const keys=Object.keys(urls);
      for (let i=0;i<keys.length;i+=4) {
        await Promise.all(keys.slice(i,i+4).map(async key=>{
          const img=new Image();
          img.src=urls[key];
          await img.decode();
          if (!img.naturalWidth || !img.naturalHeight) throw Error("Broken artwork "+key);
        }));
      }
      return keys.length;
    });
    console.log(decoded,"assets decoded");
    const jobs=catalog.map(o=>[o.art==="set"?"tool":o.art,o.code]);
    const compact = catalog.filter(o=>["frame","bubble","nick"].includes(o.art));
    jobs.push(...compact.map(o=>["setting",o.id]));
    jobs.push(...compact.map(o=>[o.art,o.code,true]));
    jobs.push(...catalog.filter(o=>["entry","win","gift","box"].includes(o.art)).map(o=>[o.art,o.code,true]));
    // A 320px handset shows the same artwork in a wide detail banner.
    // The three inlays have their own live sizes over a 'setting' background.
    jobs.push(...catalog.map(o=>compact.includes(o)?["setting",o.id,false,true]:
      [o.art==="set"?"tool":o.art,o.code,false,true]));
    for (const [kind,id,live,wide] of jobs) {
      try {
        const r=await p.evaluate(async ([kind,id,live,wide])=>{
          const art=require("./render").painter(kind,id);
          // 36px avatars, 4-character chat and short nicknames at 3x.
          const [width,height]=wide?[564,346]:live?({frame:[151,151],bubble:[252,75],nick:[186,63],entry:[360,472],win:[360,472],gift:[640,694],box:[640,840]})[kind]:({frame:[312,312],card:[570,290],bubble:[355,101],nick:[248,78],game:[340,396],
            table:[380,532],gift:[390,551],box:[390,551],tool:[330,388]})[kind]||[540,332];
          const cv=Object.assign(document.createElement("canvas"),{width,height});
          document.body.replaceChildren(cv);
          const c=cv.getContext("2d",{willReadFrequently:true});
          if (live) c.ellipse=undefined;
          const results=[];
          let blocked=0;
          for (const motion of [false,true]) {
            const images=await Promise.all(art.files(kind,id,motion).map(async name=>{
              const img=new Image();
              const url=urls["atelier/"+name+".png"];
              if (!url) throw Error("Missing asset "+name);
              img.src=url;await img.decode();return img;
            }));
            const film=art.create({cv,c,kind,id,images,mode:wide?"detail":motion?(live?"live":"detail"):"thumb",motion,step:motion&&!wide?1:0,phase:motion&&!wide?"win":"idle"});
            let last,changes=0;
            const poses=new Set();
            const checkRatio=["table","card","setting","tool","game","entry","win"].includes(kind);
            let baseDrawn;
            const draw=CanvasRenderingContext2D.prototype.drawImage;
            c.drawImage=function(img,...args) {
              if (img.src?.includes("fish-") && args.length===8) poses.add(args[0]+","+args[1]);
              if (checkRatio && img===images[0] && !baseDrawn) {
                const [sw,sh]=args.length===8?args.slice(2,4):[img.width,img.height];
                const [dw,dh]=args.slice(-2);
                const m=this.getTransform();
                const ratio=(Math.hypot(m.a,m.b)*dw/sw)/(Math.hypot(m.c,m.d)*dh/sh);
                if (!(Math.abs(ratio-1)<.002)) throw Error("Stretched artwork "+ratio);
                baseDrawn=true;
              }
              return draw.call(this,img,...args);
            };
            const end=motion && film.duration?[film.duration-.02,film.duration]:[];
            for(const t of motion?[.07,.61,1.95,3.09,...end,1.67]:[0]) {
              baseDrawn=false;
              c.save(); c.clearRect(0,0,width,height);
              film.draw(c,t);c.restore();
              if (checkRatio&&!baseDrawn) throw Error("Missing base artwork");
              const px=c.getImageData(0,0,width,height).data;
              let count=0;
              for(let i=0;i<px.length;i+=16) {
                if(px[i+3]>48)count++;
                if(last && Math.abs(px[i]-last[i])>10)changes++;
              }
              if(count<width*height*.005)throw Error("Empty frame");
              if (kind==="table" && count<width*height*.249) throw Error("Uncovered table");
              if (live && kind==="frame") {
                let opaque=0, area=0;
                for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
                  if (Math.hypot(x+.5-width/2,y+.5-height/2)>width/1.2*.30) continue;
                  area++;
                  if (px[(y*width+x)*4+3]>45) opaque++;
                }
                blocked=Math.max(blocked,opaque/area);
              }
              last=px;
            }
            if (film.moving&&!changes) throw Error("Motion is frozen");
            if (motion && ((kind==="frame"&&id==="koi")||(kind==="table"&&Number(id)===7)) && poses.size<6)
              throw Error("Missing articulated koi poses "+poses.size);
            if (blocked>.01) throw Error("Obstructed avatar "+blocked);
            results.push(changes);
          }
          return results;
        },[kind,id,live,wide]);
        const label=(wide?"detail-":live?"seat-":"")+kind;
        if (output) await p.locator("canvas").screenshot({path:path.join(output,label+"-"+id+".png"),omitBackground:true});
        console.log(label,id,r[1]);
      } catch(e) { errors.push([kind,id,wide?"detail":live?"seat":"default",e.message.split("\n").slice(0,3)]); }
    }
    assert.deepEqual(errors,[]);
    console.log(jobs.length,"renderers verified");
  } finally {await b.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
