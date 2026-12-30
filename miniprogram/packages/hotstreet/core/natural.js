'use strict'
// Ground locomotion in stage units. The world root belongs to Duel.
// Limbs are rigid links rotated at anatomical joints. No stretch or frame blending.
const ink=require('./inks')
const joints=require('./joints')
const {abs,min,max,sin,cos,PI,atan2,acos,hypot,exp}=Math
const clip=(x,l=0,h=1)=>min(h,max(l,x))
const ease=t=>{t=clip(t);return t*t*(3-2*t)}
const TAU=2*PI
// Full step in stage units, toe clearance, loaded hip drop, forward lean,
// seconds per breath and attached cloth's settling time. No wind force.
const timing=[
 [125,14,10,.059,2.85,.12],[121,12,9,.032,3.56,.24],
 [114,11,11,.049,3.27,.14],[132,15,10,.057,2.74,.16],
 [128,11,9,.036,3.83,.13],[138,15,9,.053,2.88,.25],
 [122,11,9,.041,4.01,.22],[139,18,10,.069,2.66,.21],
 [119,13,9,.041,2.74,.13],[130,10,9,.035,3.88,.24],
 [135,12,8,.037,3.47,.12],[142,17,9,.055,2.80,.19],
 [117,12,10,.048,3.48,.14],[136,12,9,.049,3.23,.17],
 [118,12,10,.05,3.28,.21],[126,13,9,.039,3.57,.18]
]
const bind=[]
function bone(i,box){
 const t=joints[i], [x,y,w,h,dx,dy,width,height]=box
 const unit=height/h, X=u=>dx+(u-x)*unit,Y=v=>dy+(v-y)*unit
 const legs=[2,8].map(k=>{
  const ax=X(t[k]),ay=Y(t[k+1]),bx=X(t[k+2]),by=Y(t[k+3]),cx=X(t[k+4]),cy=Y(t[k+5])
  const a=hypot(bx-ax,by-ay),b=hypot(cx-bx,cy-by)
  const hip=atan2(by-ay,bx-ax),knee=atan2(cy-by,cx-bx)
  const bend=Math.sign(sin(knee-hip))||1
  return {ax,ay,bx,by,cx,cy,a,b,hip,knee,bend}
 })
 return bind[i]={legs,middle:X(t[0]),belt:Y(t[1]),dx,dy,width,height}
}
function solve(l,px,py,x,y){
 const hx=l.ax+px,hy=l.ay+py
 const u=l.cx+x-hx,v=l.cy+y-hy
 const range=clip(hypot(u,v),abs(l.a-l.b)+.01,l.a+l.b-min(.32,hypot(px,py)*.04))
 const offset=acos(clip((l.a*l.a+range*range-l.b*l.b)/(2*l.a*range),-1,1))
 const alpha=atan2(v,u)-l.bend*offset
 const thigh=alpha-l.hip
 const kx=hx+l.a*cos(l.hip+thigh),ky=hy+l.a*sin(l.hip+thigh)
 const shin=atan2(l.cy+y-ky,l.cx+x-kx)-l.knee
 const tx=kx+l.b*cos(l.knee+shin),ty=l.cy+y
 return {thigh,shin,hx,hy,kx,ky,tx,ty}
}
// The supporting foot stays in world space for half a cycle. The other
// lifts, swings, then touches down with zero vertical speed.
function plan(d,pitch,lift,j,sign){
 const u=((d/pitch+(j?.125:.625))%1+1)%1
 const t=clip(2*u-1)
 return [pitch*((u<.5?.25-u:ease(t)*.5-.25)*sign+(j?-1:1)*.12),-lift*sin(PI*t)**2]
}
const track=new WeakMap()
function pose(f,a,stamp,ground){
 if(f.thrown||f.turn>0||f.y>0||f.bend>0||f.land>0||f.preview&&f.attack)return
 const id=f.id,k=a.key
 const free=f.state==='idle'||f.state==='walk'
 const block=f.state==='guard'&&!f.wardLow&&f.wardHit>.165
 if(!free&&!block)return
 if(free&&!(k==='stride'+id||k==='inside'+id||k==='tuned'+id||k==='crane1'||k==='ward'+id||k==='shift'+id))return
 const old=track.get(f),fresh=!old||old.face!==f.face||stamp<old.stamp||stamp-old.stamp>.1||abs(f.x-old.x)>66
 const isGuard=block||f.releaseGuard>0
 const last=fresh?null:old
 if(last&&last.stamp===stamp&&last.x===f.x&&last.cover===isGuard&&last.state===f.state)return last.out
 const dt=last?clip(stamp-last.stamp,0,.052):0
 const dx=last?(f.x-last.x)*f.face:0
 const [pitch,lift,load,tilt,breath,lag]=timing[id]
 const velocity=dt?dx/dt:0
 const running=!isGuard&&f.state==='walk'&&!f.pressStep
 const direction=running?Math.sign(velocity):0
 const strength=running?clip(abs(f.vx)/360):0
 const speed=last?last.speed+(strength-last.speed)*(1-exp(-dt*(strength>last.speed?36:30))):0
 const travel=(last&&last.speed>.012?last.travel:0)+dx
 let lean=last?last.lean:0,rate=last?last.rate:0
 // Critically damped return. Only movement and braking drive the load.
 const target=clip(velocity/486,-1,1)*tilt
 for(let left=dt;left>1e-6;left-=1/120){
   const step=min(1/120,left)
   rate+=((target-lean)*625-49*rate)*step
   lean+=rate*step
 }
 const moving=speed>.005
 const stance=+(isGuard||id===1&&(moving||running))
 const p=700+id+16*stance,key='fitCel'+((id>>2)+4*stance)
 const box=ink[key]?.box[p]
 if(!box)return
 const phase=stamp*TAU/breath+id*1.73+f.i*2.71
 const air=sin(phase)*.78+sin(2*phase-.8)*.14
 const rest=-air*(1-speed)
 const dip=running||moving?speed*(load*.69+.44*sin(4*PI*travel/(pitch*1.04))):0
 const drive=lean*38
 const roll=lean+rest*.0041
 const fold=id===1&&!isGuard&&!running&&speed>.006&&speed<.036&&last?.state==='idle'
 const rig={id,stance,fold,roll,rest,dip,drive,legs:null,feet:[],motion:0}
 if(last)rig.motion=last.out.rig.motion+(clip(-velocity/520,-1,1)-last.out.rig.motion)*(1-exp(-dt*4/lag))
 if(!moving&&abs(rig.motion)<.001)rig.motion=0
 if(moving&&!isGuard){
   const b=bind[id]||bone(id,box)

   const path=b.legs.map((l,j)=>{
     const [x,y]=plan(travel,pitch*1.04,lift*.8,j,1)
     const prev=last?.path?.[j]||[0,0]
     const move=dt*max(290,abs(velocity)*1.27)
     let sy=prev[1]+clip(y*speed-prev[1],-dt*310,dt*310)
     let shift=prev[0]+clip(x*speed*.86-prev[0],-move,move)
     const planted=prev[1]>-.32&&sy>-.32
     const pin=prev[0]-dx
     const stopping=!running||abs(velocity)<15
     if(stopping){
        // A light adjustment step takes the unloaded shoe back to neutral.
        const gap=abs(prev[0])
        const lift=6*ease(gap/11)
        sy+=clip(-lift-sy,-dt*200,dt*200)
        if(planted&&gap>3&&sy>-.7)shift=prev[0]
     }else if(planted){
        shift=clip(pin,-pitch*.37,pitch*.37)
     }
     // Do not put the same heel down again just before lift-off.
     const earlyOff=!stopping&&prev[2]&&y*speed>-.9&&Math.sign(velocity)===last.sign
     if(earlyOff)sy=max(-5,min(-1.5,prev[1]-dt*102))
     if(!stopping&&prev[2]&&!earlyOff&&sy>prev[1])sy=prev[1]
     const rise=l.cy+sy-l.ay-dip
     const reach=Math.sqrt(max(.01,(l.a+l.b)**2-rise**2))
     const origin=l.ax+drive-l.cx
     if(!stopping&&planted&&!earlyOff){
        // Release onto the ball of the foot as the leg nears full extension.
        const reachX=clip(shift,origin-reach,origin+reach)
        if(abs(reachX-shift)>1){
           const maxLift=clip(abs(reachX-shift)*.76,0,6)
           const elevate=max(sy-maxLift,prev[1]-dt*248)
           const arc=Math.sqrt(max(.01,(l.a+l.b)**2-(l.cy+elevate-l.ay-dip)**2))
           return [clip(shift,origin-arc,origin+arc),elevate,true]
        }
     }
     return [clip(shift,origin-reach,origin+reach),sy,!!earlyOff]
   })
   rig.path=path
   rig.legs=b.legs.map((l,j)=>solve(l,drive,dip,path[j][0],path[j][1]))
   rig.feet=rig.legs.map((r,j)=>[r.tx,r.ty-b.legs[j].cy])
 }
 const out={...a,key,p,dir:f.face,x:f.x,y:ground,w:box[6],h:box[7],ox:-box[4],r:box.slice(0,4),rig}
 track.set(f,{stamp,x:f.x,face:f.face,sign:direction||last?.sign||1,travel,speed,lean,rate,cover:isGuard,state:f.state,path:rig.path,out})
 return out
}
// These polygons follow the unoccluded tails and sash panels; they are
// drawn separately so a trailing knee can't pull the ponytail or the silk.
const loose={
  1:[[881,327,876,294,893,287,914,383,923,531,881,549,867,528,860,498,879,451,890,413]],
  2:[[255,934,278,934,289,1065,257,1066],[319,936,343,935,369,1059,338,1060]],
  3:[[884,927,861,920,827,972,822,1112,846,1112,853,991],[926,927,948,920,977,970,994,1115,968,1115,957,990]],
  5:[[820,254,838,273,865,279,859,366,852,381,791,380,791,299]],
  6:[[160,888,222,889,227,959,162,938]],
  9:[[912,295,936,292,954,493,927,502,892,488,904,367]],
  11:[[900,931,924,934,901,980,903,1071,879,1090,880,969],[965,931,991,929,1018,976,1025,1083,994,1072,990,985]],
  14:[[188,896,234,891,230,958,179,986]],
  15:[[844,985,944,985,949,1026,910,1076,860,1028]]
}
// Independently hinged limbs. Circular caps keep the overlapping fabric
// within the outlines of the knees, ankle guards and hip sockets.
const cap=[[17,17],[16,15],[21,19],[17,16],[15,15],[16,16],[17,17],[17,16],[16,16],[14,15],[13,14],[14,14],[20,20],[15,15],[18,19],[15,14]]
function paint(c,a,image){
 const r=a.rig,b=ink[a.key].box[a.p],i=r.id,leg=bind[i]
 const paths=(r.legs||(!r.stance&&i!==1)||(i===1&&r.stance))?loose[i]:null
 const X=x=>b[4]+(x-b[0])*b[6]/b[2]
 const Y=y=>b[5]+(y-b[1])*b[7]/b[3]
 function poly(p){
    c.moveTo(X(p[0]),Y(p[1]))
    for(let k=2;k<p.length;k+=2)c.lineTo(X(p[k]),Y(p[k+1]))
    c.closePath()
 }
 let pass=0
 const stamp=()=>{
    if(paths)for(let p of paths){

       c.beginPath();c.rect(-360,-520,720,570);poly(p);c.clip('evenodd')
    }
    image.boxes?c.drawImage(image.page,...image.boxes[a.p]):c.drawImage(image,...b)
 }
 function place(t,x,y,ox,oy){
   c.save()
   c.translate(x,y)
   if(t)c.rotate(t)
   c.translate(-ox,-oy)
 }
 function rect(x,y,w,h){c.beginPath();c.rect(x,y,w,h);c.clip()}
 function end(){stamp();c.restore()}
 // Clip relative to each bone's axis, with a semicircle around its hinge.
 function hinge(x,y,angle,radius,sign){
   c.translate(x,y);c.rotate(angle)
   c.beginPath();c.moveTo(-430,sign*490);c.lineTo(-430,sign*460);c.lineTo(-radius,sign*2)
   c.lineTo(-radius,0);c.arc(0,0,radius,PI,sign>0?TAU:0,sign<0)
   c.lineTo(radius,sign*2);c.lineTo(430,sign*460);c.lineTo(430,sign*490);c.closePath();c.clip()
   c.rotate(-angle);c.translate(-x,-y)
 }
 const moving=!!r.legs
 // Keep the shadow side of each hip beneath the floating belt attachments.
 if(moving){
   const interior=['#42242b','#362337','#b96415','#432041','#242348','#6f2c40','#341930','#262030','#b45a40','#303021','#392236','#ad460a','#a73510','#ae797e','#ab7a70','#4c1926'][i]
   c.save()
   c.lineCap='round'
   c.strokeStyle=interior
   for(let j=0;j<2;j++){
     let v=r.legs[j],w=leg.legs[j]
     c.lineWidth=i===3||i===11?29:24
     c.beginPath()
     c.moveTo(v.hx,v.hy)
     c.lineTo(.26*v.hx+.74*v.kx,.26*v.hy+.74*v.ky)
     c.stroke()
   }
   c.restore()
 }
 const cut=moving?leg.belt:-a.h*.49
 if(moving){
 place(r.roll,r.drive,cut+r.rest+r.dip,0,cut)
 if(moving){
    const [l,h]=leg.legs
    c.beginPath();c.moveTo(-360,-520);c.lineTo(360,-520)
    c.lineTo(360,h.ay-7);c.lineTo(h.ax+21,h.ay-7)
    c.bezierCurveTo(h.ax+20,h.ay+8,h.ax+15,h.ay+6,leg.middle,cut+8)
    c.bezierCurveTo(l.ax-7,l.ay+7,l.ax-20,l.ay+6,l.ax-20,l.ay-6)
    c.lineTo(-360,l.ay-7);c.closePath();c.clip()
 }else rect(-360,-520,720,cut+522)
 end()

   pass=1;for(let j=0;j<2;j++){
     const t=leg.legs[j],v=r.legs[j]
     const left=j?leg.middle-1:-360,right=j?360:leg.middle+1
     const radius=cap[i][j]
     const angle=t.knee-PI/2
     // Boot and cuff
     place(0,v.tx,v.ty,t.cx,t.cy)
     rect(left,t.cy-5,right-left,150)
     end()
     // Shin and shin guard
     place(v.shin,v.kx,v.ky,t.bx,t.by)
     rect(left,t.by-radius-3,right-left,t.cy-t.by+radius+14)

     hinge(t.bx,t.by,angle,radius,1)
     hinge(t.cx,t.cy,angle*.34,11,-1)
     end()
     // Thigh, with the knee guard above the calf
     place(v.thigh,v.hx,v.hy,t.ax,t.ay)
     rect(left,t.ay-14,right-left,t.by-t.ay+radius+22)
     hinge(t.ax,t.ay,(t.hip-PI/2)*.58,18,1)
     hinge(t.bx,t.by,t.hip-PI/2,radius,-1)
     end()
   }
 }else{
   c.save();rect(-360,cut-4,720,360);end()
   place(r.roll,r.drive,cut+r.rest+r.dip,0,cut);rect(-360,-520,720,cut+522);end()
 }
 if(moving){
    place(r.roll,r.drive,cut+r.rest+r.dip,0,cut)
    rect(-360,-520,720,leg.legs[0].ay+509);end()
    place(r.roll,r.drive,cut+r.rest+r.dip,0,cut)
    const [l,h]=leg.legs
    c.beginPath();c.moveTo(l.ax,l.ay-16)
    c.quadraticCurveTo(l.ax+15,l.ay-7,leg.middle-7,cut+6)
    c.lineTo(leg.middle+7,cut+6)
    c.quadraticCurveTo(h.ax-14,h.ay-9,h.ax,h.ay-16);c.closePath();c.clip()
    end()
 }
 if(paths)for(let p of paths){
    const ax=X(p[0]),ay=Y(p[1])
    const theta=i===5||i===6||i===14?.048*(r.hair||0):i===1||i===9?.042*(r.ribbon||0):.026*r.motion
    const h=ay-cut,cs=cos(r.roll),sn=sin(r.roll)
    place(r.roll+theta,r.drive+ax*cs-h*sn,cut+r.dip+r.rest+ax*sn+h*cs,ax,ay)
    c.beginPath();poly(p);c.clip();image.boxes?c.drawImage(image.page,...image.boxes[a.p]):c.drawImage(image,...b);c.restore()
 }
}
// Only exchange the registered exposures. Branch moves, throws, and their
// impact trajectories continue to use the individual combat sequences.
function uniform(f,a,ground){
 if(f.state!=='attack'||!f.attack||f.y>0||f.thrown||f.turn>0)return a
 const id=f.id,m=f.attack.m
 if(m.air||m.toss||m.sprint||m.intercept||m.branch&&m.branch!=='inside')return a
 const high=[8,12,14].includes(id)
 const jab=m.stroke===0,leg=m.stroke===(high?4:3)
 if(!jab&&!leg)return a
 const t=f.t*60-f.attack.delay,left=(f.duration-f.t)*60
 const contact=leg?a.key==='kicks'+id&&a.p===(id<2?218:high?177:173):a.key==='hands'+id&&a.p===(id<2?200:155)
 const cover=!contact&&(left<3.2||t<1.63)
 if(!contact&&!cover)return a
 const pose=cover?1:leg?3:2
 const key='fitCel'+((id>>2)+4*pose),p=700+16*pose+id
 const b=ink[key]?.box[p]
 if(!b)return a
 return {...a,key,p,dir:f.face,w:b[6],h:b[7],ox:-b[4],r:b.slice(0,4),x:cover?f.x:a.x,y:ground}
}
module.exports={pose,paint,uniform}
