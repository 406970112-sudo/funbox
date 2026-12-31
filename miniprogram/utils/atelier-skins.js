// Bind cosmetic state only after the host has passed the template permission check.
// Never block a game, data refresh, or room reconnection on an artwork request.
const { getAccessToken } = require("./auth");
const { getFeatureEntriesSnapshot, onFeatureSnapshot } = require("./feature-entries");
const media = require("./online-assets");
const slots = {
  "game.paws": "skin-paws", "game.panda": "skin-panda",
  "game.fishing": "skin-fishing", "game.zombie": "skin-zombie",
  "game.gomoku": "skin-gomoku", "game.xiangqi": "skin-xiangqi",
  "game.junqi": "skin-junqi", "game.joker": "skin-joker", "game.sichuan": "skin-sichuan",
  "ledger.overview": "tool-ledger", "notes.home": "tool-notebook",
  "meetups.detail": "tool-meetup",
};
const plates = {
  "skin-paws": ["sky",0], "skin-paws-spring": ["sky",1],
  "skin-panda": ["sky",2], "skin-panda-fete": ["sky",3],
  "skin-zombie": ["velocity",0], "skin-zombie-fire": ["velocity",1],
  "skin-fishing": ["water",0], "skin-fishing-ocean": ["water",1],
};
const art = new WeakMap();
const owners = new WeakMap();
const invitations=["tool-meetup","tool-meetup-picnic"];
function skin(canvas) { return art.get(canvas); }
function bindCanvas(page) {
  const canvas=page.canvas, id=page.data.atelierSkin;
  if (!canvas) return;
  if (!plates[id]) { art.delete(canvas); return; }
  const [name, index] = plates[id];
  const old=art.get(canvas);
  const coat=old?.id===id ? old : {id,index,urls:{}};
  art.set(canvas,coat);
  const load=(sheet,ready)=>{
    const key="atelier/playroom-"+sheet+".png", url=media.assetUrl(key);
    if (!canvas.createImage || !url || coat.urls[sheet]===url) return;
    coat.urls[sheet]=url;
    const current=()=>art.get(canvas)===coat && coat.urls[sheet]===url;
    const retry=()=>{ if (current()) delete coat.urls[sheet]; };
    media.loadAsset(key).then(path=>{
      if (!path) return retry();
      if (!current()) return;
      const img=canvas.createImage();
      img.onload=()=>{ if (current()) ready(img); };
      img.onerror=retry;
      img.src=path;
    }).catch(retry);
  };
  if (name!=="velocity") load(name,img=>coat.img=img);
  if (name==="sky") {
    load("adventurers",img=>{
      coat.actor=require("./atelier-art/games").create({id,mode:"actor",images:[null,img]});
    });
  }
}
// Some games scale the logical axes independently to fit the touch area.
// Crop the texture in screen space without changing the hit coordinates.
function scene(ctx, coat, x,y,w,h,unitY=1) {
  if (!coat?.img) return false;
  const {img,index}=coat;
  const sw=img.width/2-6, sh=img.height/2-6, z=Math.max(w/sw,h/unitY/sh);
  const cw=w/z, ch=h/unitY/z;
  ctx.drawImage(img,(index%2)*img.width/2+3+(sw-cw)*.5,Math.floor(index/2)*img.height/2+3+(sh-ch)*.5,
    cw,ch,x,y,w,h);
  return true;
}
function show(page, key) {
  const slot=slots[key];
  if (!slot) return;
  hide(page);
  const token=getAccessToken();
  const meetup=slot==="tool-meetup";
  const update=(id="",allowed=false,owned={})=>{
    const previous=page.data.atelierInvitations;
    const changed=meetup && (!previous || invitations.some(k=>!!previous[k]!==!!owned[k]));
    if (id!==page.data.atelierSkin || allowed!==page.data.atelierAvailable || changed) {
      const patch={ atelierSkin:id, atelierAvailable:allowed };
      if (meetup) patch.atelierInvitations=owned;
      page.setData(patch);
    }
    if (page.canvas) bindCanvas(page);
  };
  // A retained canvas can outlive an account. Reset it before the new request.
  if (!token || owners.get(page) !== token) {
    owners.delete(page);
    if (page.canvas) art.delete(page.canvas);
    if (page.data.atelierSkin || page.data.atelierAvailable) update();
    if (!token) return;
    owners.set(page, token);
  }
  let pending, loaded = false;
  const refresh=()=>{
    const {entries, entryState}=getFeatureEntriesSnapshot("points");
    const allowed=entryState==="ready" && entries.pointsExtras==="visible" && entries.pointsAtelier==="visible" && getAccessToken()===token;
    if(!allowed){
      pending=null;
      loaded=false;
      if(page.data.atelierSkin||page.data.atelierAvailable)update();
      return;
    }
    if (pending || loaded) return;
    if (meetup&&!page.id) return;
    const ticket=pending={};
    require("./atelier").state(meetup?{meetupId:page.id}:{}).then(result=>{
      if (ticket!==pending) return;
      pending=null;
      if (getAccessToken()!==token) { update(); return; }
      loaded=true;
      if (meetup) {
        const owned={};
        for (const id of invitations) if (result.owned?.[id]) owned[id]=true;
        const current=page.data.atelierSkin;
        update(owned[current]===true?current:invitations.find(id=>owned[id]),true,owned);
      } else update(result.equipped?.[slot],true);
    }).catch(()=>{if (ticket===pending){pending=null;update();}});
  };
  const stop=onFeatureSnapshot(refresh);
  const stopMedia=["skin-panda","skin-paws","skin-fishing"].includes(slot)
    ? media.subscribeAssets(()=>{ if (getAccessToken()===token && page.canvas) bindCanvas(page); })
    : null;
  page._releaseOutfit=()=>{pending=null;stop();stopMedia?.();};
  refresh();
}
function hide(page) {
  page._releaseOutfit?.();
  page._releaseOutfit=null;
}
module.exports={show,hide,skin,scene,bindCanvas};
