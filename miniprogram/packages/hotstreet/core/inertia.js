'use strict'
// Drive the free ends from the same fixed steps as the fighters. Rendering
// extra frames, pausing, or holding on an impact must never integrate twice.
const strands=require('./ends')
const {abs,min,max,sin,cos,exp}=Math
const limit=(x,n=1)=>min(n,max(-n,x))
const tuning=[
 [33,.97,.015],[15,.82,.077],[24,.89,.037],[23,.82,.056],
 [34,.95,.013],[14,.80,.083],[17,.81,.070],[18,.80,.074],
 [21,.79,.067],[15,.80,.076],[25,.94,.03],[16,.81,.073],
 [32,.94,.016],[19,.76,.078],[17,.80,.065],[21,.85,.05]
]
const zero={sx:0,sy:0,hair:0,vh:0,silk:0,vs:0,ribbon:0,vr:0,amount:0}
const ledgers=new WeakMap()
function spring(x,v,target,frequency,friction,dt){
 v+=(frequency*frequency*(target-x)-2*frequency*friction*v)*dt
 x+=v*dt
 if(abs(target)<.0001&&abs(x)<.001&&abs(v)<.015)return [0,0]
 return [limit(x,1.05),limit(v,16)]
}
function advance(f,stamp,h){
 const p=ledgers.get(f)
 if(!p||p.stamp>=stamp||stamp-p.stamp>.04||p.id!==f.id||abs(f.x-p.x)>39||p.face!==f.face){
   ledgers.set(f,{stamp,x:f.x,y:f.y,id:f.id,face:f.face,state:f.state,hit:f.hitAge,m:zero})
   return
 }
 const prev=p.m,[w,d,amount]=tuning[f.id]
 // Only changes of momentum drive trailing movement. Suppress one-tick
 // collision corrections, and dissipate movement against the floor.
 const flat=f.state==='down'&&f.y<=1&&!f.tech
 const weight=1-exp(-h*46)
 const sx=prev.sx+(limit((f.x-p.x)*f.face/h,860)-prev.sx)*weight
 const sy=prev.sy+(limit((f.y-p.y)/h,960)-prev.sy)*weight
 const ax=limit((sx-prev.sx)/137),ay=limit((sy-prev.sy)/158)
 const struck=(f.state==='hurt'||f.state==='launch')&&(f.hitAge<p.hit||p.state!==f.state)
 const impulse=struck?-3.6:f.state==='attack'&&p.state!=='attack'?1.45:0
 const drive=flat?0:limit(.37*sx/725+.66*ax+.075*ay)
 const drag=flat?.76:1
 const [hair,vh]=spring(prev.hair*drag,prev.vh*drag+impulse,drive,w,d,h)
 const [silk,vs]=spring(prev.silk*drag,prev.vs*drag+.55*impulse,flat?0:limit(.71*drive+.22*hair),w*1.36,.89,h)
 const [ribbon,vr]=spring(prev.ribbon*drag,prev.vr*drag,flat?0:limit(.65*hair+.28*silk+.18*ay),w*1.15,.79,h)
 p.m={sx,sy,hair,vh,silk,vs,ribbon,vr,amount}
 p.x=f.x;p.y=f.y;p.stamp=stamp;p.state=f.state;p.hit=f.hitAge
}
function sample(f){return ledgers.get(f)?.m||zero}
// Restrict flexion to verified free contours. Anchor the proximal edge,
// then let the distal section trail. Keep the seam overlapped.
function paint(c,a,b,stamp){
 const data=strands[a.p],d=a.act.motion
 if(!data||!d||a.act.level==='mat'||abs(d.hair)+abs(d.silk)+abs(d.ribbon)<.001)return stamp()
 const [type,px,py,axis,points]=data
 let angle=type===1?d.silk*.05:(d.hair*.65+d.ribbon*.35)*d.amount
 if(axis)angle=angle*.44-limit(d.sy/1050)*.030
 // An upright stem can turn farther than an end already lying horizontally.
 const sx=b[6]/b[2],sy=b[7]/b[3]
 const x=b[4]+px*sx,y=b[5]+py*sy
 if(abs(angle)<.001)return stamp()
 const contour=()=>{
   for(let j=0;j<points.length;j+=2){
     const q=b[4]+points[j]*sx,s=b[5]+points[j+1]*sy
     if(!j)c.moveTo(q,s);else c.lineTo(q,s)
   }
   c.closePath()
 }
 c.save();c.beginPath();c.rect(-480,-540,960,672);contour();c.clip('evenodd');stamp();c.restore()
 c.save();c.translate(x,y);c.rotate(angle);c.translate(-x,-y);c.beginPath();contour();c.clip();stamp();c.restore()
}
function restore(to,from){
 const p=ledgers.get(from)
 if(p)ledgers.set(to,{...p})
 else ledgers.delete(to)
}
module.exports={advance,paint,sample,restore}
