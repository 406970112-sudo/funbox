'use strict'
const {brush,pt,progress,sin,shift} = require('./paint')
const {mechanisms} = require('./mechanisms')
const {solo} = require('./actions')
const {paired} = require('./combos')
const impacts={slipper:560,pan:595,glove:540,swat:740,fish:675,storm:630,bomb:1190,egg:560,tomato:560,ice:1495,splash:680}
// 只拉长抛出的那一段。命中后回到原时间轴，保留碎裂、滑落和淡出的速度。
function sceneTime(scene,age){
  if(!scene.flight)return age+(scene.offset||0)
  const hit=impacts[scene.p.id]
  return age<scene.flight ? age*hit/scene.flight : age-scene.flight+hit
}
function reaction(id,time,sign){
  if(!impacts[id])return [0,0,1,1]
  const u=progress(time,impacts[id],id==='storm'?711:432)
  if(!(u>0&&u<1))return [0,0,1,1]
  const wave=sin(u*3*Math.PI)*(1-u)**2
  if(id==='glove')return [sign*wave*16,0,1-.39*wave,1+.15*wave]
  if(id==='pan')return [0,14*wave,1+.13*wave,1-.29*wave]
  if(id==='storm')return [sin(u*52)*4,0,1,1]
  return [sign*wave*10,6*wave,1,1]
}
function drawScene(g,view,item,t,reduced,picture){
  const {w,h,a,b,trial,src,dest,radius}=view
  const pen=mechanisms(brush(g,t,picture,view.people))
  const combo=typeof item!=='string'
  const rebound=combo&&['slipper','bomb'].includes(item.from)
  const n=rebound?src:dest
  const move=reduced||combo&&!rebound?[0,0,1,1]:reaction(rebound?item.from:item,
    rebound?t-1661+impacts[item.from]:t,Math.sign((rebound?a.x-b.x:b.x-a.x)||1))
  const [dx,dy,sx,sy]=move
  if(trial){
    const gradient=g.createLinearGradient(0,0,0,h)
    gradient.addColorStop(0,'#0a2761c9')
    gradient.addColorStop(1,'#103f84c9')
    g.fillStyle=gradient
    g.fillRect(0,0,w,h)
    pen.halo(b,117,'79,149,255',.42)
  }
  function portrait(p,person){
    if(!trial&&person!==view.own)return
    const respond=person===n
    pen.group(respond?shift(p,dx,dy):p,0,()=>pen.avatar(pt(0,0),person,trial?radius:27,true),respond?sx:1,respond?sy:1)
  }
  portrait(a,src)
  portrait(b,dest)
  const fadeOut=trial&&!reduced?1-progress(t,combo?2450:2110,200):1
  pen.fade(fadeOut,()=>{
    if(combo)paired(pen,item,a,b,view)
    else solo(pen,item,a,b,view)
  })
  return {n,move}
}
const stills={glove:547,pan:667,fish:703,slipper:735,swat:704,storm:851,splash:852,ice:1255,bomb:1350,lemon:998,
  'milk':942,crackers:1065,fireworks:965,luck:1127,clap:838,hurry:930,tea:920,heart:1050,catch:860,horse:1170,candle:1220,leg:890,gongfu:820,cappuccino:820,turtle:1730,abacus:1420}

module.exports = {drawScene, stills, impacts, sceneTime}
