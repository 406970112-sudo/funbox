'use strict'
let timeline=0,animationFrame=0,restoreFrame
const pending=new Set(),sounds=new Set()
const quietMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches
function later(delay,fn){
  const epoch=timeline
  const timer=setTimeout(()=>{pending.delete(timer);if(epoch===timeline)fn()},delay)
  pending.add(timer)
}
function cancelMotion(){
  timeline++
  pending.forEach(clearTimeout)
  pending.clear()
  cancelAnimationFrame(animationFrame)
  restoreFrame?.()
  sounds.forEach(s=>s.pause())
  sounds.clear()
  $('#effects').replaceChildren()
  toast('')
}
function sound(name){
  if(state.muted)return
  const key='table-props/sfx-'+name+'.mp3'
  if(!mediaVersions[key])return
  const s=new Audio(media(key))
  s.volume=.25
  sounds.add(s)
  s.onended=()=>sounds.delete(s)
  s.play().catch(()=>sounds.delete(s))
}
// 用座位的实际矩形定位。底部牌被操作栏挡住时，将自己的头像暂时放在手牌上。
function anchor(n){
  const area=rect(n)
  const h=$('.tray')?.offsetTop||surface.clientHeight
  if(!n&&!board()&&front()){
    const hand=frame.contentDocument.querySelector('.my-hand,.h-mine')?.getBoundingClientRect()
    return pt(surface.clientWidth/2,clamp(hand?hand.top+hand.height/2:h-68,60,h-61))
  }
  return area?pt(area.x+area.width/2,area.y+area.height/2):pt(surface.clientWidth/2,h/2)
}
function layout(src,dest,trial){
  const width=surface.clientWidth
  const height=(trial?$('.sheet'):$('.tray'))?.offsetTop||surface.clientHeight
  const scale=trial?Math.min(height/179,width/343,1.13):1
  const w=width/scale,h=height/scale
  const from=n=>trial?pt(w*(n ? .735 : .265),h*.55):anchor(n)
  return {src,dest,trial,width,height,w,h,scale,a:from(src),b:from(dest),
    radius:trial?30:clamp((rect(dest)?.width||58)/2,20,34)}
}
const impacts={slipper:560,pan:595,glove:540,swat:740,fish:675,storm:630,bomb:1190,egg:560,tomato:560,ice:1495,splash:680}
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
function drawScene(g,view,item,t,reduced=false){
  const {w,h,a,b,trial,src,dest,radius}=view
  const pen=mechanisms(brush(g,t))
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
    if(!trial&&(person||board()))return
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
function play(item,src,dest,{trial=false,hold=false,resume=false}={}){
  const combo=typeof item!=='string',reduced=quietMotion()
  const start=resume?interceptTime:0
  const duration=hold?interceptTime:combo?2670:2310
  const still=hold?interceptTime:combo?[1750,1840,1620,1010,1530,1810,1220,1480][item.id]:stills[item]||1270
  const canvas=document.createElement('canvas')
  const g=canvas.getContext('2d')
  const dpr=clamp(window.devicePixelRatio||1,1,3)
  const view=layout(src,dest,trial)
  const {width,height,scale}=view
  canvas.width=Math.round(width*dpr)
  canvas.height=Math.round(height*dpr)
  canvas.style.cssText='width:'+width+'px;height:'+height+'px;display:block'
  if(trial)canvas.style.backdropFilter='blur(5px)'
  $('#effects').replaceChildren(canvas)
  g.scale(dpr*scale,dpr*scale)
  g.lineCap='round'
  g.lineJoin='round'
  const detail=trial&&$('.summary .detail')
  const old=detail?.textContent
  if(detail)detail.textContent='仅自己可见 · 试看不扣积分'
  const subject=combo?src:dest
  const node=!trial&&(subject||board())?seat(subject):null
  const before=node&&[node.style.translate,node.style.scale]
  function restore(){
    if(node)[node.style.translate,node.style.scale]=before
    if(detail)detail.textContent=old
    canvas.remove()
    restoreFrame=null
  }
  restoreFrame=restore
  const then=performance.now()
  function draw(now){
    const elapsed=Math.min(duration,start+Math.max(0,now-then))
    g.clearRect(0,0,view.w,view.h)
    g.save()
    if(!hold&&!trial&&!reduced)g.globalAlpha=1-progress(elapsed,duration-235,235)
    const {n,move:[dx,dy,sx,sy]}=drawScene(g,view,item,reduced?still:elapsed,reduced)
    g.restore()
    if(node&&n===subject&&!reduced){
      node.style.translate=dx+'px '+dy+'px'
      node.style.scale=sx+' '+sy
    }
    if(elapsed<duration)animationFrame=requestAnimationFrame(draw)
    else if(!hold&&(!trial||reviewing<0))restore()
  }
  draw(then)
  if(trial||hold)return
  notice.style.setProperty('--motion-y',Math.round(combo&&!board()?10:height*(board()? .78 : .67))+'px')
  if(combo){
    const lead=state.progress||item.name
    const when=['bomb','slipper'].includes(item.from)?1661:item.from==='chicken'?1280:960
    const caption=state.mode==='result'&&$('.combo-row .grow')
    if(!caption)toast(lead,'caption',when-start)
    later(when-start,()=>{
      sound(['egg','bomb','rose','cheers','chicken','throw','splash','splash'][item.id])
      if(caption)caption.textContent=item.line
      else toast(item.name+' · '+item.line,'caption',duration-when+200)
    })
  }else{
    const when=impacts[item]||655
    if(['slipper','egg','fish','tomato'].includes(item))sound('throw')
    later(when,()=>{
      sound(item)
      toast(props[item].line,'caption',duration-when)
    })
  }
}
function preview(id){
  if(!id)return
  cancelMotion()
  if(state.reply?.to===id)play(state.reply,state.target,0,{trial:true})
  else play(id,0,state.target,{trial:true})
}
function single(id,src,dest){
  if(!state.muted)play(id,src,dest)
}
function combo(r,first,second,options){
  play(r,first,second,options)
}
