'use strict'
// Attack clocks are expressed in 60 Hz frames. Hit stop, slow motion, the
// practice dummy and a live CPU round all sample exactly the same timeline.
const {ink,halo,gleam,clamp}=require('./accents')
const layouts=require('./inks')
const {sin,cos,PI,abs,min,max,floor}=Math
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
function move(f){
 if(!f.attack||f.id>1)return -1
 const m=f.attack.m
 if(m.key==='super')return m.apex?3:2
 if(m.key==='skill'&&!m.branch)return m.pressure||m.overhead?1:0
 return -1
}
const tick=f=>Math.round(f.t*120)*.5-f.attack.delay
// Between the locked contact drawings, change the silhouette with separate
// paintings. Each [entry, exit, pose] interval is half-open.
const intervals=[
 [
  [[4,5,0],[12,14,1],[18.5,20,0],[21.5,23,1],[23,25,2],[32.5,35,3],[35,37.5,0],[37.5,39,7],[41,42,8]],
  [[4,6,8],[12,16,0],[17.5,19,1],[33,37,8]],
  [[3.5,5,8],[7,10,0],[12,14,1],[19.5,21,1],[30.5,32,1],[40.5,42,1],[47.5,49,0],[49,51,2],[54,57,3],[57,61,4],[64,67,4],[67,70,5],[73.5,77,6],[77,79.5,7],[82,85,8]],
  [[5,7,1],[19,22,4],[25,27,5],[27,29,6],[33,37,7],[42,46,0],[46,49,8]]
 ],
 [
  [[9.5,11,0],[11,12.5,2],[13,15,1],[18,19.5,2],[19.5,21,3],[22,24,5],[28,30,4],[30,32,5],[32,35,7],[36.5,38,8]],
  [[3.5,5,2],[7,9,5],[16.5,19,6],[27,29,8]],
  [[6,8,2],[16,17,2],[17,19,1],[21,23,0],[28.5,30,0],[30,31.5,1],[34.5,36,2],[37,39,1],[42,44,2],[48,50,3],[50,54,6],[54,57,5],[57,59,4],[62.5,65,4],[65,68,5],[68,71,4],[71,75,6],[75,78,7],[81,84.5,8],[84.5,88,0]],
  [[5,7,2],[9,12,1],[28.5,31,4],[35.5,39,0],[39,42,8]]
 ]
]
function pose(f,a,assets){
 const k=move(f)
 if(k<0||f.state!=='attack')return a
 const t=tick(f),list=intervals[f.id][k]
 for(const [lo,hi,n] of list){
  if(t<lo)break
  if(t>=hi)continue
  const p=601+n,key='actionIn'+f.id,r=layouts[key].box[p]
  return {...a,key,p,w:r[6],h:r[7],ox:-r[4],r:r.slice(0,4),dir:f.face*(f.id?-1:1)}
 }
 return a
}
// Contact, direction (clockwise on screen), and stroke. Each sequence has
// its own timing and footprint. Positive X points towards the other fighter.
const beats=[
 [
 [[133,195,-.19,'jab'],[130,194,.16,'hook'],[176,302,-1.02,'rise']],
 [[224,200,.02,'thrust']],
 [[158,191,-.28,'hook'],[181,204,.02,'jab'],[128,125,.36,'hook'],[166,221,-.21,'jab'],[174,199,-.05,'jab'],[92,334,-1.29,'rise'],[154,57,.82,'slam']],
 [[127,190,-.23,'hook'],[123,90,.82,'slam']]
 ],
 [
 [[177,27,-.03,'low'],[214,194,-.16,'cut'],[185,211,-.77,'lift']],
 [[198,16,.79,'dive']],
 [[172,226,-.09,'palm'],[201,203,.09,'cut'],[200,35,.13,'low'],[174,243,-.66,'lift'],[201,198,-.08,'cut'],[150,168,-.56,'jump'],[180,93,.30,'cut'],[154,216,-.69,'lift'],[180,95,.36,'dive']],
 [[180,254,-.78,'lift'],[165,158,.93,'dive']]
 ]
]
function contact(f,a,j){
 const k=move(f)
 if(k<0||k===3)return null
 const b=beats[f.id][k][j]
 if(!b)return null
 // For an upward punch, the glove exits through the top of the hitbox.
 // Light the contact along the forearm before that follow-through.
 if(!f.id&&b[3]==='rise')return [b[0]-12,k===2?256:246]
 return b
}
function pulse(t,l,r,out){return ease((t-l)/max(.1,r-l))*ease((out-t)/max(.1,out-r))}
function tile(c,img,n,x,y,w,h,angle=0,alpha=1,anchor=.5,axis=.5){
 if(!img||alpha<.012)return
 const col=n%3,row=floor(n/3),sx=img.width/3,sy=img.height/3
 c.save()
 c.translate(x,y);if(angle)c.rotate(angle)
 c.globalAlpha*=clamp(alpha)
 c.drawImage(img,col*sx+2,row*sy+2,sx-4,sy-4,-anchor*w,-axis*h,w,h)
 c.restore()
}
// Deliberately tapered tips: the ink stream runs through the fist or boot.
// The narrow white core separates the edge from similarly coloured stages.
function slash(c,p,x,y,theta,length,bow,w,light){
 c.save();c.translate(x,y);c.rotate(theta)
 for(let n=0;n<3;n++){
  const a=w*[1,.62,.21][n]
  c.beginPath();c.moveTo(15,0)
  c.bezierCurveTo(-length*.18,-a,-length*.44,bow-a,-length,bow*.43)
  c.bezierCurveTo(-length*.72,bow*.8,-length*.25,a*1.15,15,0)
  c.fillStyle=p[n];c.fill()
 }
 if(light){c.globalCompositeOperation='lighter';gleam(c,0,0,w*1.45,p[1])}
 c.restore()
}
function drift(c,p,x,y,r,seed,u,wind){
 for(let i=0;i<14;i++){
  const t=(u+i*.271)%1,a=i*2.4+seed+.46*t
  const dx=cos(a)*(r*.35+t*r),dy=sin(a)*r*(.27+.65*t)-r*t*.38
  const b=sin(t*PI)
  c.save();c.translate(x+dx,y+dy);c.rotate(a+.8*t)
  if(i%4===0)gleam(c,0,0,6*b,p[2])
  else {
   c.beginPath();c.moveTo(-b*(wind?21:15),0)
   c.quadraticCurveTo(4,-4*b,9*b,1);c.lineTo(0,b*2);c.fillStyle=p[i%3];c.fill()
  }
  c.restore()
 }
}
function arc(c,img,x,y,t,r,turn,alpha,flip,stretch=1){
 if(t<=0||t>=1)return
 const n=min(8,floor(9*t)),s=r*(.76+.27*ease(t*2))
 c.save();c.translate(x,y);c.rotate(turn);if(flip)c.scale(1,-1)
 tile(c,img,n,0,0,s,s*stretch,0,alpha*ease(t*8)*ease((1-t)*5))
 c.restore()
}
function strike(c,id,kind,a,t,front,x,y,angle,part,last,j,z,ground,art,jet){
 const p=ink[id],full=kind>=2
 const low=part==='low',down=part==='slam'||part==='dive'
 const huge=last&&(kind===1||full),strong=last||part==='rise'
 const before=strong?9:6,after=strong?15:8
 if(t<=-before||t>=after)return
 const u=clamp((t+before)/(before+after)),k=ease((t+before)/(before-.2))*ease(1-t/after)
 const progress=ease((t+before)/(before+1))
 // The windup stays close to the rear hand. The swing reaches its furthest
 // point exactly on the strike tick, then slips past the contact point.
 const X=x-(1-progress)*(low?123:91)+min(17,max(0,t)*2.3),
       Y=-y+(1-progress)*(down?-153:part==='rise'?204:low?-52:22)+sin(angle)*max(0,t)*4
 const r=(huge?172:strong?136:86)*(.54+.46*k)
 const dir=angle+(.5-u)*(down?-.77:part==='rise'?.81:.22)
 c.save();c.globalAlpha*=clamp(k*1.25)
 if(front){
  c.globalAlpha*=ease((after*.58-t)/max(1,after*.48))
  const f=huge?1.12:strong?1:.68
  if(!id){
   // A band of fire follows the glove. Only the back half of the gauntlet
   // is covered, so the leading knuckles and recoil pose are still visible.
   const n=progress<.53?0:progress<.93?1:2
   tile(c,jet,n,X+6,Y+1,r*1.02,r*.72,dir,.82,.947,.5)
  }else{
   tile(c,art,0,X+8,Y,r*1.31,r,dir,.93,.94,.84)
  }
  slash(c,p,X,Y,dir,r*1.28,(j%2?18:-20)*f,4.5*f,true)
  c.translate(X,Y);halo(c,p,r*.64,.35)
  drift(c,p,0,0,r*.9,j,z*.037+u,id)
 }else{
  c.save();c.translate(X,Y);halo(c,p,r*1.47,.64);c.restore()
  if(!id){
   if(part==='jab'||part==='thrust'){
    const size=part==='thrust'?410:283
    tile(c,jet,min(2,floor(progress*3)),X,Y,size,size*.79,dir,1,.951,.5)
   }else if(part==='rise'){
    arc(c,art,-36,-191,u,full?499:437,-.35-.51*u,1,false)
   }else if(part==='slam'){
    arc(c,art,-27,-171,u,493,.31+.73*u,1,true)
    tile(c,jet,2,X,Y,306,183,dir,.96,.966,.5)
   }else arc(c,art,-4,-158,u,331,dir+.22-.48*u,.98,j%2===0,.88)
  }else{
   if(low){
    arc(c,art,0,-76,u,413,-.1,.95,false,.43)
   }else if(down){
    arc(c,art,1,-162,u,477,.26+.8*u,1,true,.91)
   }else if(part==='lift'||part==='jump'){
    arc(c,art,-12,-170,u,full?432:413,-.06-.79*u,1,false,.93)
   }else{
    arc(c,art,-4,-153,u,337,dir+.47-.45*u,.97,j%2===0,.78)
   }
  }
  c.translate(0,ground-a.y);c.scale(1,.109);halo(c,p,r*2.11,.46)
 }
 c.restore()
}
// Spirit cels have independent wing beats while the roundhouse is in flight.
function crane(c,img,t,start,end){
 const u=(t-start)/(end-start)
 if(u<=0||u>=1)return
 const n=min(8,floor(u*9)),k=ease(u*4)*ease((1-u)*4)
 const x=-290+354*u, y=-202-31*sin(u*PI)+76*ease((u-.62)/.38)
 tile(c,img,n,x,y,389,305,-.06+.29*u,k*.99)
}
function paint(c,f,a,front,ground,assets){
 const k=move(f),id=f.id
 if(k<0||!assets['vortex'+id]||!assets['impactSpiral'+id])return false
 const t=tick(f),art=assets['vortex'+id],jet=assets['impactSpiral'+id],moves=beats[id][k],hits=f.attack.m.strikes
 const p=ink[id]
 if(t<0||moves.length!==hits.length)return false
 c.save();c.translate(a.x,a.y);c.scale(f.face,1)
 if(!front){
  if(k>=2){
   const power=pulse(t,-.3,6,hits[0].at+2)
   if(power>.01){
    c.save();c.globalAlpha*=power
    c.translate(-11,-166);halo(c,p,223,.47)
    drift(c,p,0,0,197,3,t*.061,id)
    c.restore()
    arc(c,art,-23,-150,(t+.5)/(hits[0].at+5),364,id?.5:-.4,.78,false)
   }
  }
  if(id===1&&k>=2)crane(c,jet,t,k===2?43:4,k===2?82:39)
  if(k===1&&id===0&&t<18.5){
    const g=ease(t/13)*ease((19-t)/3)
    c.save();c.translate(-55,-139);halo(c,p,116,g)
    tile(c,jet,Math.floor(t*.42)%3,14,0,205*g,123*g,-.24,g,.92)
    drift(c,p,0,0,111,1,t*.055,false);c.restore()
  }
  if(id===1&&k===1)arc(c,art,-54,-117,t/20,359,.33+.91*t/20,.82,true)
  if(!id&&k===2)arc(c,art,-17,-142,(t-49)/23,486,-1.27-1.51*ease((t-49)/23),.95,false)
 }
 for(let j=0;j<moves.length;j++){
  const b=moves[j]
  const pt=a.act&&a.act.contact===j&&a.act.tip||b
  strike(c,id,k,a,t-hits[j].at,front,pt[0],pt[1],b[2],b[3],j===moves.length-1,j,t,ground,art,jet)
 }
 c.restore()
 return true
}
function burst(c,e,front,assets,ground){
 if(e.id>1||e.type!=='hit'||e.trade||e.minor||!e.special)return
 const id=e.id,p=ink[id],img=assets[id?'vortex1':'impactSpiral0']
 if(!img)return
 const t=clamp(e.l/e.ttl),last=e.last,strong=last&&e.super
 const s=strong?420:last?311:212
 c.save();c.translate(e.x,e.y);c.scale(e.face||1,1)
 if(!front){
  if(!id){
   const n=min(8,3+floor(t*6))
   tile(c,img,n,0,0,s*(.74+.39*t),s*(.74+.39*t),-.31+t*.41,ease((1-t)*4))
  }else if(last){
   for(let i=0;i<2;i++)tile(c,img,min(8,5+floor(t*4)),0,0,s*.97,s*.89,.54+t*1.87+i*PI,.64*ease((1-t)*3))
  }
  if(last){
   c.translate(0,ground-e.y)
   for(let i=0;i<2;i++){
    c.scale(-1,1)
    tile(c,assets['vortex'+id],min(8,1+floor(8*t)),0,0,s*.87,s*.31,0,ease((1-t)*3),.16,.89)
   }
  }
 }else{
  if(!id&&last)tile(c,img,min(8,3+floor(t*6)),0,0,s*.52,s*.52,0,.83*ease((1-t)*3))
  if(id&&last)tile(c,img,min(8,7+floor(t*2)),0,0,s*.82,s*.65,t,.96*ease((1-t)*2))
  if(last)drift(c,p,0,0,s*.6,4,t*.86,id)
 }
 c.restore()
}
module.exports={move,pose,paint,burst,contact}
