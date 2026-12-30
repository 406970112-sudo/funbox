'use strict'
// The combat clock is continuous in rounds, 120-Hz in frame advance and
// suspended at impact. Each numbered cel has its own silhouette and pivot.
// 0..7 reactions, 8..11 travel, 12..15 specialty, 16..23 transfers,
// 24..27 the four high-resolution drawings that define this fighter.
const ink=require('./inks'),library=require('./tailor'),physics=require('./inertia')
const inkFeet=require('./roots')
const {abs,min,max,sin,cos,PI,exp,round}=Math
const clamp=(x,l=0,h=1)=>min(h,max(l,x))
const smooth=u=>{u=clamp(u);return u*u*(3-2*u)}
const link=new WeakMap()
const covered=25,ready=24,straight=26,boot=27
// Ordered impact cels for the standard technique, command variant,
// full meter and directional finisher. Multi-hit holds have separate pickup,
// torque and release drawings. No pose changes while the impact clock stops.
const contact=[
 [[13,21,14],[22],[21,13,21,26,22,14,15],[13,15]],
 [[12,13,14],[15],[26,13,12,14,22,13,15,14,23],[14,15]],
 [[12,15],[15],[21,12,14,15],[23]],
 [[13,15],[22],[13,15,13,15,21,14,15],[15]],
 [[13],[21,15],[13,14,13,22,15],[22]],
 [[13,22,14],[13],[13,21,22,14,13,21,14,15],[14,23]],
 [[13],[14],[14,13,14,22,15],[14]],
 [[12,14,27,13],[13,14,22],[12,27,13,14,27,13,22,15],[12,13]],
 [[12,13,14],[13],[14,12,14,13,14,23,15],[23,15]],
 [[14,13],[26,15],[14,13,15,14,22,13,15],[14,15]],
 [[13,14],[13,14],[13,14,13,14,21,23,14,15],[13,15]],
 [[12,14,13],[12,13],[12,14,13,12,14,13,15,23],[13,14]],
 [[12,13],[13],[12,13,14,13,14,15],[15]],
 [[12,13,14],[13,14],[12,13,14,13,15,13,14],[15,23]],
 [[12,15],[20,13],[13,21,12,14,15],[13]],
 [[13,14],[20,13,14],[13,14,22,27,13,15,14,23],[22]]
]
// Drawings chosen while loading each technique and between consecutive
// contacts. Alternate foot plants according to that fighter's actual beat.
const wind=[
 [12,9,12,10],[6,21,10,7],[9,6,13,14],[12,9,12,23],
 [12,11,12,9],[12,8,21,7],[12,9,12,6],[6,10,21,7],
 [11,21,22,10],[12,9,12,21],[12,21,12,9],[6,21,22,7],
 [21,9,21,6],[21,9,11,21],[6,21,22,14],[12,9,21,10]
]
const primary=[
 [[11,9],[11,12]],[[21,10],[21,10]],[[13,14]],[[11,12]],[],
 [[21],[9,10]],[],[[6,10],[10],[21,10]],[[12,21],[22,9]],
 [[11,12]],[[21,12]],[[21,22],[22]],[[21,9]],[[21],[21]],
 [[13,14]],[[21,10]]
]
const transfer=[
 [[11,9],[12],[9],[11,9],[12],[7,10]],[[21,10],[21,6],[10],[7],[21],[10],[21],[7,10]],
 [[12],[13],[14]],[[12],[11,9],[12],[11,21],[12],[23]],
 [[12],[11],[12],[9]],[[8,21],[8],[10],[21,8],[9],[10],[7]],
 [[11,12],[9],[12],[10,7]],[[10],[21,10],[7],[10],[21],[10],[7]],
 [[22],[9],[12,21],[22],[21],[10,23]],[[12],[11,9],[12],[21],[12],[9]],
 [[12],[21],[12],[11,9],[12],[21],[12]],[[22],[21],[22,21],[22],[21],[7],[7,10]],
 [[21],[9],[11],[21],[9]],[[21],[9],[21],[21],[9],[21]],[[21],[12],[13],[14]],
 [[21,10],[12],[10],[21],[10],[7,10],[21]]
]
const command=[[11,7],[7,10],[13,14],[12],[12,22],[21,8],[12],[7,10],[22,10],[12],[21],[22],[21],[21],[12],[21,10]]
const second=[
 [26,13,22,27,27],[26,26,15,27,14],[26,13,21,27,27],[26,13,15,27,27],
 [26,14,15,27,23],[26,22,13,27,27],[26,23,14,27,20],[26,26,22,27,13],
 [26,14,12,20,27],[26,14,15,27,27],[26,13,14,27,27],[26,26,19,27,15],
 [26,13,15,20,27],[26,13,14,27,27],[26,13,21,20,27],[26,13,22,27,14]
]
const cancel=[9,10,11,12,12,8,12,10,11,12,12,6,21,21,9,12]
const dive=[15,15,23,27,23,15,23,15,15,27,23,15,23,15,13,15]
const recoil=[11,11,25,11,25,11,12,25,22,11,11,11,21,11,11,11]
function sequence(f,sim,ground){
 const id=f.id,t=f.t*60,motion=f.attack
 let code=24,angle=0,dx=0,rise=0,contact=-1,push=0,bend=0,level='floor'
 const age=min(1,max(0,f.duration?f.t/f.duration:0)),left=(f.duration-f.t)*60
 const air=f.y>1
 const result=()=>({code,angle,dx,rise,contact,push,bend,level})
 if(f.thrown){
   level='held'
   const s=f.throwMotion||0
   code=s<.095?1:s<.23?17:s<.77?2:s<.945?17:2
   angle=clamp((s-.37)*.56,-.21,.26)
   return result()
 }
 switch(f.state){
 case 'guard':{
   let u=clamp(f.wardHit/.164)
   let load=1-smooth(u)
   code=f.wardLow?6:25
   bend=-load*(f.wardHeavy?.081:.046)
   dx=-load*(f.wardPerfect?2:f.wardHeavy?8:5)
   break
 }
 case 'hurt':{
   level='hit'
   const low=f.impactBand===2||f.wasLow,high=f.impactBand===0&&!f.tuckChin
   const amount=(f.impactBig?1.15:.83)*(f.doubleHit?1.09:1)
   const p=f.freeze?0:age
   // A body blow folds the torso forward on impact, without a one-frame
   // backwards head snap. Stay on the same side of the planted knee.
   if(f.wardLost)code=p<.60?0:p<.82?16:25
   else if(low)code=p<.30?1:p<.77||f.pad.down?6:25
   else if(high)code=p<.86?(f.impactBig||f.doubleHit?0:16):25
   else code=p<.88?1:25
   dx=-amount*(2+7*sin(PI*clamp(.10+p)))*(1-smooth((p-.60)/.4))
   bend=(high?-1:1)*(.038+.034*sin(p*PI))*amount*(1-smooth((p-.48)/.52))
   if(code===25)dx=0
   break
 }
 case 'launch':{
   level='flight'
   // A single tuck, extension and landing. The apex is NOT a second
   // wind-up. Use vertical speed to anticipate the landing on short arcs.
   const up=f.vy>0,falling=f.vy<0
   if(falling&&f.y<clamp(-f.vy*.04+4,26,47)){
     code=f.y>4?28:3; angle=code===28?.053:0
   }else if(f.slam>0){
     code=falling&&f.y<85?2:17;angle=clamp(f.vy/3700,-.12,.17)
   }else if(!f.arcStart&&f.t<.046&&f.y<38&&up){
     code=0;bend=-.05
   }else if(up&&f.vy>105&&f.t<.205){
     code=17;angle=.21-.32*smooth((f.t-.04)/.155)
   }else{
     code=2;angle=clamp(f.vy/2800,-.155,.092)
     if(falling)angle*=smooth((f.y-24)/55)
   }
   break
 }
 case 'down':{
   level='mat'
   const rest=f.duration?left:Infinity
   const knee=[18,5,5,5,5,5,5,18,18,5,18,5,5,5,5,18][id]
   // Side roll, elbow brace, palm, loaded foot. Never mirror the
   // supporting hand between two near-identical kneeling drawings.
   if(f.tech){
     code=age<.31?17:age<.59?knee:age<.81?6:25
     angle=age<.31?(.31-age)*-1.29:0
   }else if(rest>16){
     code=3
     if(t<5){const u=clamp(t/4.8);rise=3*sin(PI*u)*(1-u)}
   }else{
     code=rest>13.5?28:rest>10.9?4:rest>7.8?knee:rest>5.2?6:rest>2.7?1:25
     dx=code===28?4:code===4?6:0
     bend=code===1?.023:0
   }
   break
 }
 case 'jump':
   level='air'
   if(t<2.1&&!air)code=6
   else if(f.vy>445)code=10
   else if(f.vy>-95)code=7
   else if(f.vy<-445&&f.y<54)code=6
   else code=10
   angle=clamp(f.vx*f.face/6600,-.094,.094)+clamp(-f.vy/8500,-.057,.08)
   break
 case 'evade':{
   const v=clamp(f.t/.44)
   code=v<.11?25:v<.24?6:v<.43?5:v<.66?8:v<.79?18:v<.91?11:25
   if(f.evadeBack&&v>=.24&&v<.68){code=v<.49?10:7;angle=-.125*sin(v*PI);rise=12*sin(v*PI)}
   bend=.048*sin(v*PI)
   break
 }
 case 'dash':
   code=age<.13?9:age<.68?f.vx*f.face<0?11:8:age<.86?11:25
   bend=.038*sin(PI*age)
   break
 case 'surge':
   code=t<4?6:t<10?9:t<17?straight:11
   break
 case 'crouch':
   code=t<1.55?25:6
   bend=(1-smooth(t/6))*.042
   break
 case 'walk':
 case 'idle':
   if(f.land){code=f.land>.051?6:25;bend=clamp(f.land/.08)*.04}
   else if(f.bend>2){code=f.bend>4?6:25}
   else if(f.releaseGuard||f.turn){code=25}
   else code=f.state==='walk'?11:24
   break
 case 'win':
   code=t<4?25:t<10?11:t<21?9:24
   break
 case 'attack':
   if(motion)return choreograph(f,sim,ground)
   break
 }
 return result()
}

// One continuous clock for the entire move. Impact, cancellation, air travel
// and recovery are read from Duel and never produce synthetic extra hits.
function choreograph(f,sim,ground){
 const pose=shape(f,0)
 if(pose.contact>=0||f.thrown)return pose
 // Read the local half-ticks on the original move clock. Skip accidental
 // single-frame wind-ups, never the impact or the start of a cancel.
 const t=f.t*60, left=f.duration*60-t
 if(t>=.48&&left>=.48){
   let count=1,prev=null,next=null
   for(let i=1;i<=3&&t>=i*.5-.01;i++){
     const cell=shape(f,-i*.5)
     if(cell.code!==pose.code){prev=cell;break}
     count++
   }
   if(count<4)for(let i=1;i<=3&&left>=i*.5-.01;i++){
     const cell=shape(f,i*.5)
     if(cell.code!==pose.code){next=cell;break}
     count++
   }
   if(count<4&&prev&&next){
      if(prev.contact<0&&prev.code!==24)pose.code=prev.code
      else if(next.contact<0&&next.code!==24)pose.code=next.code
   }
 }
 return pose
}
function shape(f,phase){
 const id=f.id,a=f.attack,m=a.m,hits=m.strikes||[],t=f.t*60+phase-a.delay
 const left=(f.duration-f.t)*60-phase
 let code=11,angle=0,rise=0,dx=0,bend=0,which=-1,push=0
 const frame=()=>({code,angle,rise,dx,bend,contact:which,push,level:'strike'})
 if(!hits.length)return frame()
 const last=hits.length-1
 let n=0
 while(n<last&&t>(hits[n].at+hits[n+1].at)*.5)n++
 if(a.lastIndex>=0&&a.lastIndex<=last&&a.lastAge<.032&&abs(t-hits[a.lastIndex].at)<3)n=a.lastIndex
 const h=hits[n],d=t-h.at
 const k=m.key==='super'?m.apex?3:2:m.key==='skill'&&!m.branch?m.cost||m.overhead||m.pressure?1:0:-1
 const s=m.stroke,physical=k<0&&!m.shot
 const inside=m.branch==='inside',leg=m.key==='kick'||s>=3||m.branch==='chop',low=f.move==='sweep'||f.move==='lowJab'||m.low
 const grabbing=m.toss||m.skyhold||((id===2||id===14)&&(k===0||k===2))
 const flight=m.air||m.sky||m.branch==='air'||f.y>12
 const heavy=h.heavy||s===2||s===4||n===last&&k>=2
 const before=n?(h.at-hits[n-1].at)*.5:Math.max(1,h.at)
 const after=n<last?(hits[n+1].at-h.at)*.5:Math.max(2,m.len-h.at)
 const active=clamp(heavy?4.25:physical?2.6:3.2,1.1,Math.max(1.2,after-.5))
 const retreat=clamp((d-active)/Math.max(1,after-active))
 const prep=clamp((d+before)/before)
 const kickWind=leg?10:9,flow=wind[id]
 const hitsForSkill=k<0?null:contact[id][k]
 let extremity=k>=0?(hitsForSkill[n]??hitsForSkill.at(-1)):m.stroke!=null?second[id][s]:leg?boot:straight
 if(m.branch==='reprise')extremity=contact[id][0][n%contact[id][0].length]
 if(low)extremity=leg||f.move==='sweep'?20:19
 if(inside)extremity=[13,26,12,13,14,22,13,26,14,15,26,19,13,26,13,13][id]
 if(m.plummet||m.branch==='chop')extremity=dive[id]
 if(m.sprint||m.rail)extremity=leg?27:contact[id][0][0]
 if(k<0&&f.move==='sweep')extremity=20
 if(k<0&&f.move==='lowJab')extremity=19
 if(m.intercept)extremity=[14,14,14,13,15,14,14,13,15,14,14,13,14,14,14,14][id]
 if(m.toss||m.skyhold)extremity=n===0?(id===2||id===14?12:26):id===2||id===14?15:19
 if(flight&&k<0&&!grabbing&&leg&&!m.plummet)extremity=[27,22,27,27,23,14,27,14,23,27,27,15,27,27,27,15][id]
 const pre=k>=0?(n?flow[1+(n-1)%3]:flow[0]):inside?11:low?6:flight?7:kickWind
 const kicking=leg||extremity===27||k>=0&&[1,7,11].includes(id)&&extremity!==26
 const windBack=kicking?10:pre
 const follow=kicking?10:11
 if(t<-.15){
   code=t< -2.35?8:11
   bend=.049
   return frame()
 }
 const start=k>=0?-.68:-.46
 if(d<start){
   if(n===0){
     const early=a.incoming&&t<3?cancel[id]:m.toss?11:flight?7:low?6:25
     const charge=k<0?kicking?11:9:flow[k]
     if(before>=10&&prep<.24)code=early
     else if(before>=7&&prep<.52)code=charge
     else if(prep<.78)code=pre
     else code=kicking&&extremity!==12?10:low?6:flight?7:grabbing?9:k>=0?flow[1]:inside?11:9
     if(before<=5&&d<-1.7)code=early
     if(k===0&&before>=6&&before<10)code=prep<.40?(a.incoming?cancel[id]:11):flow[0]
     if(k===0&&id===0)code=prep<.4?9:12
     if(k===0&&id===1)code=6
     if(k===0&&id===11)code=prep<.52?6:21
     if(k===0&&id===7)code=6
     if(k>=0&&id===2&&k%2)code=prep<.42?22:prep<.74?13:14
     if(k>=0&&id===14&&k===3)code=prep<.35?9:prep<.68?22:21
     if(k===2&&id===15&&prep>.58)code=12
     if(before>12&&m.shot&&prep<.72)code=flow[0]
     dx=-5*sin(PI*prep)
     bend=-.031*sin(PI*prep)
   }
 }else if(d<active||a.lastIndex===n&&a.lastAge<.029&&abs(d)<3){
   code=extremity
   which=n
   push=smooth((d+1.25)/2.4)*(1-.55*smooth((d-1.4)/3))
   bend=extremity===14&&id===0?-.047:heavy?.038:.023
   dx=push*(heavy?6.5:3.4)
 }else if(n===last){
   const rest=left<2.1?24:25
   const landed=(m.plummet||m.landing||m.arc||m.apex)&&!flight
   const recoil=heavy&&k>=0&&[0,2,6,8,14].includes(id)&&[15,23].includes(extremity)?5:follow
   code=left<4.45?rest:low?6:flight?7:retreat<.25?recoil:retreat<.61?landed||grabbing?6:11:25
   if(left>4.4&&k===0&&id===11&&retreat<.56)code=18
   if(left>5&&k>=0&&id===13&&retreat<.59)code=21
   if(left>5&&retreat<.55&&id===4&&s===3)code=6
   if(id===1&&kicking&&left<5.3&&!flight)code=left>2.1?10:24
   bend=.035*(1-retreat)
 }
 // Resolve the whole space between consecutive contacts as a single
 // transition. Sampling on either side of the midpoint must not reverse
 // the recovery. Hold the transfer for at least two 60-Hz frames.
 if(which<0&&t>=hits[0].at&&t<hits[last].at){
   let j=0
   while(j<last-1&&hits[j+1].at<=t)j++
   const distance=hits[j+1].at-hits[j].at
   const window=distance-3.2
   const u=clamp((t-hits[j].at-2.8)/Math.max(1,window))
   let path=transfer[id][j%transfer[id].length]
   if(k===0)path=primary[id][j]||path
   if(k===1||k===3)path=command[id]
   if(k<0)path=leg?[10,7]:[11,9]
   if(grabbing){
     path=(id===2||id===14)?(j===last-1?[13,14]:[12,13]):[9,10]
     if(id===14&&j===last-1)path=[14,23]
   }else if(flight&&id!==11&&id!==1&&id!==7)path=[7,10]
   code=window<4.7?path.at(-1):path[min(path.length-1,Math.floor(u*path.length))]
   dx=-3*sin(PI*u);bend=.028*cos(PI*u)
 }
 if(flight||a.height>25){
   if(code===25||code===11||code===24)code=f.vy>0?10:7
   angle=clamp(-f.vy/6700,-.093,.096)+(d>0&&d<4?.023:0)
   if(code===10&&k===2&&[1,7,11].includes(id))angle+=clamp(d*.027,-.097,.10)
 }

 if(id===1&&kicking&&n===last&&d>active&&left<6.2&&f.y<10)code=left>2.2?10:24
 if(code===7&&m.shot&&f.y===0)code=9
 if(id===11&&k===0&&n===0&&t<hits[0].at-.7)code=6
 if(k<0&&leg&&s===4&&[0,2,3,5,6,9,10,12,14].includes(id)&&code===27){
   angle=f.y>2?-.13:0
   rise=Math.max(0,3)
 }
 return frame()
}

// A soft cloth joint has its own inertia. The fighter's body remains a set
// of rigid sections. A planted ankle never follows a breathing motion.
// Footprint offsets are measured in stage coordinates from the masked
// drawing. Grounded cels pin an actual support, instead of following the
// visual root of a different legacy attack. Long lunges retain world travel.
function register(f,act,b,p,dir,face,old,x){
 const id=f.id,c=act.code,level=act.level
 if(level==='held'||level==='flight'||level==='air'||f.y>0||f.thrown)return x
 if(level==='mat'&&![1,6,25].includes(c))return x
 if(level==='floor'&&f.state!=='guard')return x
 const last=old?.out,delta=(x-f.x)*face
 if(!last||old.y>0||old.face!==f.face)return x
 const planted=abs(f.x-old.x)<.25
 if(last.p===p&&dir===last.dir&&old.state===f.state){
   if(planted)return last.x
   // Follow intentional displacement. Never drag a support backward
   // while the pelvis is driving forward.
   const parent=(last.x-old.x)*face
   return f.x+face*(parent+clamp(delta-parent,-abs(f.x-old.x)*.5,abs(f.x-old.x)*.5))
 }
 if(c===24)return f.x
 if(last.act?.level==='held'||last.act?.level==='flight'||last.act?.level==='air')return x
 const roots=inkFeet[id]
 const prev=last.rig?.feet?.length?[0,...last.rig.feet.map(v=>v[0])]:roots?.[last.p]
 const next=roots?.[p]
 if(!prev||!next)return x
 const maxOffset=c===25?6:level==='hit'?12:level==='mat'?10:act.contact>=0?16:12
 const before=(last.x-old.x)*face
 const band=abs(f.x-old.x)<4?16:19
 let best=Infinity,pick=delta
 // Match feet on the same side. Permit a deliberate weight transfer
 // from a wide stance to a single supporting ankle.
 for(let i=1;i<prev.length;i++)for(let j=1;j<next.length;j++){
   const l=prev[i]*last.dir*face,r=next[j]*dir*face
   if(l*r<0&&abs(l)>17&&abs(r)>17)continue
   const v=(last.x-f.x)*face+l-r
   const cost=abs(v-delta)+.33*abs(v)+.31*abs(v-before)
   if(cost<best){pick=v;best=cost}
 }
 const weight=act.contact>=0?.82:.95
 let target=best<44?delta+(pick-delta)*weight:delta
 if(abs(pick-delta)<9&&abs(pick)<maxOffset)target=pick
 const low=max(-maxOffset,before-band),high=min(maxOffset,before+band)
 return f.x+face*clamp(target,min(low,high),max(low,high))
}
function sample(f,registered,sim,ground,Duel){
 const stamp=sim._elapsed,id=f.id
 const prior=link.get(f)
 if(prior&&prior.time===stamp&&prior.state===f.state&&prior.t===f.t&&prior.face===f.face&&prior.x===f.x&&prior.y===f.y&&prior.attack===f.attack&&prior.floor===ground)return prior.out
 const old=prior&&prior.time<=stamp&&stamp-prior.time<.12&&abs(f.x-prior.x)<90&&prior.face===f.face?prior:null
 const dt=old?clamp(stamp-old.time,0,.05):0
 const dynamics=physics.sample(f,old,dt)
 let out
 if(registered.rig&&!registered.rig.fold){
   const rig={...registered.rig,motion:dynamics.silk,hair:dynamics.hair,ribbon:dynamics.ribbon}
   out={...registered,rig}
 }else{
  const act=sequence(f,sim,ground)
  if(registered.rig?.fold){act.code=10;act.dx=9}
  // Preserve the same arc on a relaunch. A re-hit can change its speed
  // instantly, but does not wind the defender's knees up a second time.
  if(act.level==='flight'&&act.code===17&&old?.out.act?.code===2&&old.state==='launch'){
    act.code=2;act.angle=clamp(f.vy/2800,-.155,.092)
  }
  const i=act.code
  const meta=i===28?{key:'recover16',p:1300+id}:i<24?library[id][i]:null
  const key=meta?meta.key:'fitCel'+(4*(i-24)+(id>>2)),p=meta?meta.p:700+id+16*(i-24)
  const layer=ink[key],b=layer.box[p]
  const face=f.attack?.gripFace||f.face
  const dir=face*(meta?.rev?-1:1)
  const kind=act.level
  const air=f.y>2||kind==='held'||kind==='flight'
  const groundAction=kind==='strike'&&f.y<=1
  const tip=meta?.tip||[b[4]+b[6]-5,b[7]*(i===27?([4,6].includes(id)?.145:.641):.706)]
  let x=f.x+act.dx*face,y=ground-f.y-act.rise
  if(kind==='strike'){
    // Registration belongs to the new drawings. Never inherit a floating
    // sole or an offset from last year's frame table.
    if(act.contact>=0){
       const h=f.attack.m.strikes[act.contact],opponent=sim.fighters[1-f.i]
       const gap=(opponent.x-f.x)*face
       if(h&&!f.attack.m.shot&&h.reach>=100&&i!==15&&tip[0]>43&&gap>54&&gap<=h.reach+24){
          const desired=clamp(gap-18,98,h.reach-13)-tip[0]
          x+=face*clamp(desired*.6,-11,14)
       }
       act.tip=[tip[0],clamp(tip[1],14,b[7]-6)]
    }
    if(groundAction)y=ground
    else if(air)y-=clamp((286-b[7])*.43,-13,34)*smooth(f.y/42)
  }else if(air){
    if(kind==='flight'||kind==='held'){
       if(i===3)y=ground-f.y*.85
       else if(i===0)y=ground-f.y*.68
       else{
          const u=smooth(f.y/(i===2&&f.vy<0?78:37))
          const set=(i===17?303:i===28?177:284)-b[7]
          y-=clamp(set*.66,-12,65)*u
       }
    }else{
       y-=clamp((284-b[7])*.46,-13,50)*smooth(f.y/42)
    }
  }else if(f.state==='idle'&&registered.key==='curtain'+id){x=registered.x;y=registered.y}
  if(!air)x=register(f,act,b,p,dir,face,old,x)
  if(air&&old&&old.state==='attack'&&kind==='strike'&&!f.thrown){
    const delta=(old.out.x-old.x)*face,rate=clamp(dt*395,1,16)
    x=f.x+face*(delta+clamp((x-f.x)*face-delta,-rate,rate))
  }
  if(f.thrown)act.angle+=registered.spin*dir
  act.fall=air
  act.motion=dynamics
  act.clock=stamp
  act.lean=act.bend+(kind==='strike'?clamp((x-f.x)*face*.00025,-.012,.012):0)
  out={...registered,rig:null,key,p,x,y,w:b[6],h:b[7],ox:-b[4],dir,r:b.slice(0,4),spin:0,act}
 }
 link.set(f,{time:stamp,t:f.t,x:f.x,y:f.y,floor:ground,state:f.state,attack:f.attack,face:f.face,dynamics,out})
 return out
}
function paint(c,a,im){
 const act=a.act,layer=ink[a.key],b=layer.box[a.p],r=im.boxes?im.boxes[a.p]:b,source=im.page||im
 const fence=layer.clip?.[a.p],stepX=b[6]/b[2],stepY=b[7]/b[3]
 function draw(){c.drawImage(source,...r)}
 if(act.angle){
   const px=act.fall?0:(inkFeet[a.id]?.[a.p]?.[1]||0),py=act.fall?-b[7]*.48:0
   c.translate(px,py);c.rotate(act.angle);c.translate(-px,-py)
 }
 if(fence){
   c.beginPath();c.moveTo(b[4]+fence[0]*stepX,b[5]+fence[1]*stepY)
   for(let i=2;i<fence.length;i+=2)c.lineTo(b[4]+fence[i]*stepX,b[5]+fence[i+1]*stepY)
   c.closePath();c.clip()
 }
 const k=act.code
 const flex=clamp(act.lean,-.048,.048)
 // Only the torso takes the last few degrees of recoil; planted boots
 // keep their orientation. No stretching, pose blending, or idle waves.
 if(abs(flex)>.0035&&act.level!=='mat'&&!act.fall&&k!==3&&k!==4&&k!==5&&k!==6&&k!==7&&k!==15&&k!==20&&b[7]>222){
   const h=-b[7]*.435
   c.save();c.beginPath();c.rect(-470,h-4,940,485);c.clip();draw();c.restore()
   c.save();c.translate(0,h);c.rotate(flex);c.translate(0,-h)
   c.beginPath();c.rect(-470,-530,940,534+h);c.clip()
   physics.paint(c,a,b,draw)
   c.restore()
 }else physics.paint(c,a,b,draw)
}
module.exports={sample,paint,sequence,contact}
