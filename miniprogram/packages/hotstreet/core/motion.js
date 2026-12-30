'use strict'
// All times below are units of 1/60 s on the simulation clock, never wall time.
// Only the rendered pose is adjusted. Reach, damage, push and stun stay in Duel.
const sheets=require('./inks')
const marks=require('./roots')
const prev=new WeakMap()
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
const air=[0,1,7]
const extension=[6,5,6,5,4.5,4.5,6,4,5,6,6,5,5,6,5,5]
// Start the weight transfer before dropping into a low attack. Numbers
// refer to the performance drawings of the individual fighter.
function prepare(f,a,t){
 switch(f.id){
  case 0:if(t<2.4)return draw(f,a,8);break
  case 1:if(t<1.9)return draw(f,a,8);if(t<3.5)return draw(f,a,5);break
  case 4:if(t<2.6)return draw(f,a,5);if(t<4.9)return draw(f,a,2);break
  case 5:if(t<1.7)return draw(f,a,5);break
  case 7:if(t<1.85)return draw(f,a,7);if(t<3.5)return draw(f,a,2);break
  case 8:if(t<2.5)return draw(f,a,8);break
  case 9:if(t<2.1)return draw(f,a,8);break
  case 10:if(t<2.15)return draw(f,a,8);if(t<4.1)return draw(f,a,7);break
  case 11:if(t<2.85)return draw(f,a,8);break
  case 12:if(t<2)return draw(f,a,8);break
  case 13:if(t<2.1)return draw(f,a,8);if(t<4.1)return draw(f,a,7);break
  case 14:if(t>=4&&t<6.7)return draw(f,a,2);break
  case 15:if(t<2.45)return draw(f,a,8);break
 }
}
const freeStep=s=>s==='idle'||s==='guard'||s==='walk'
// Lead in travel direction, permitted center offset and transfer per 60 Hz frame.
// These stances alternate a long reach with a very short gathering step.
const transfer={
 0:[[2,29,25],[19,29,25]],
 1:[[2,29,25],[11,29,20]],
 5:[[11,29,25],[11,29,25]],
 9:[[11,29,25],[11,29,23]],
 10:[[11,29,25],[11,29,25]],
 11:[[19,29,25],[2,29,20]],
 12:[[22,29,25],[12,29,25]],
 15:[[5,29,25],[2,29,25]]
}
// Resolve the shoe first, then bound the torso relative to the physics root.
function register(f,a,old,pose,delta,dt){
 const changed=old.pose.key!==a.key||old.pose.p!==a.p||old.pose.dir!==a.dir
 const step=f.state==='walk'&&!f.pressStep&&!f.glideOut&&!f.plant
 const exit=old.state==='attack'
 const settling=exit||f.glideOut||f.plant||f.shiftFrames||f.pressStep||old.state!==f.state
 let linger=settling?5:Math.max(0,old.settle-dt)
 const torso=pose.cx-a.x
 const center=old.center+delta
 const d=nearPair(old.sole,pose.feet)
 const same=old.pose.x
 const stride=a.key==='stride'+f.id
 const auto=step&&stride
 const dir=f.stepDir*f.face
 const bias=auto?clamp(torso,-11,11):0
 // Hold the world-space shoe on repeated exposures. On a transfer,
 // choose the next support inside the next half-step's travel window.
 if(auto&&!changed&&Math.abs(same-f.x)<39)return {...a,x:same,settle:linger}
 const profile=auto&&transfer[f.id]?.[+(f.stepDir<0)]
 const body=auto?f.x+bias+dir*(profile?profile[0]:6):pose.cx
 const lock=profile?profile[1]:auto?22:linger>0?16:10
 const rate=profile?profile[2]:auto?20:step?13:exit?8:9
 const lo=Math.max(center-rate*Math.max(.86,dt),body-lock),hi=Math.min(center+rate*Math.max(.86,dt),body+lock)
 let want=changed&&Math.abs(d)>41?body:pose.cx+d
 if(auto&&changed){
   let cost=1e6
   for(let x of old.sole)for(let y of pose.feet){
     const possible=pose.cx+(x-y)
     const score=Math.abs(possible-body)+Math.abs(possible-center)*.36
     if(score<cost){cost=score;want=possible}
   }
 }
 if(!changed&&Math.abs(delta)<.02&&Math.abs(same-f.x)<22)want=same+torso
 let aim=lo<=hi?clamp(want,lo,hi):center+clamp(body-center,-rate*dt,rate*dt)
 const bound=step?42:linger?36:22
 let x=clamp(aim-torso,f.x-bound,f.x+bound)
 return {...a,x,settle:linger}
}
function plantOpener(f,a,old,pose,delta){
 const d=nearPair(old.sole,pose.feet)
 const center=old.center+delta-pose.cx
 const target=clamp(Math.abs(d)<=48?d:0,center-10,center+10)
 return {...a,x:a.x+clamp(target,-44,44)}
}


const recover=[10,9,7,6,6,6,7,8,6,7,7,7,6,7,8,7]
// Keep the incoming silhouette at a cancel, not the default opener.
function bridge(f,m,stamp){
 const old=prev.get(f)
 if(!old||stamp-old.stamp>.085||m.branch||m.cost||m.apex||m.air)return null
 const link=old.move==='kick'&&m.key==='skill'?1:old.move==='skill'&&m.key==='super'?2:old.move==='punch'&&m.key==='skill'?3:0
 if(!link)return null
 return {link,sweep:old.attack?.m.stroke===3,x:old.pose.x,world:old.wx,face:old.face,delta:old.pose.x-old.wx,sole:old.sole,center:old.center}
}
function remember(f,a,stamp){
 const last=prev.get(f)
 if(last&&last.stamp===stamp&&last.pose===a)return
 const points=pointsOf(f,a)
 prev.set(f,{stamp,wx:f.x,wy:f.y,t:f.t,state:f.state,face:f.face,pose:a,move:f.attack?.m.key,attack:f.attack,
       sole:points.feet,center:points.cx,settle:a.settle||0})
}
function pointsOf(f,a){
 const k=marks[f.id]?.[a.p],dir=a.dir
 if(!k||!dir)return {feet:[],cx:a.x}
 let feet=k.slice(1).map(u=>a.x+dir*u)
 if(a.rig?.feet.length)feet=a.rig.feet.map(v=>a.x+dir*v[0])
 if(dir<0)feet.reverse()
 return {feet,cx:a.x+dir*k[0]}
}
function change(a,key,p,dir){
 const box=sheets[key]?.box[p]
 if(!box)return a
 return {...a,key,p,r:box.slice(0,4),dir,ox:-box[4],w:box[6],h:box[7]}
}
function draw(f,a,n){
 const dir=f.face*(f.id===14&&n>=3&&n<=5?-1:1)
 return change(a,'relayPose'+f.id,621+n,dir)
}
function nearPair(before,after){
 let best=1e4
 for(let x of before)for(let y of after)if(Math.abs(x-y)<Math.abs(best))best=x-y
 return best
}
function linkPose(f,a,t){
 const v=f.attack.incoming
 if(!v||t<0)return a
 const id=f.id,k=v.link
 const end=Math.min(f.attack.m.strikes[0].at-.85,k===1?extension[id]:k===3?4.5:recover[id])
 if(end<1||t>end)return a
 const u=t/end
 let n=k===1?(u<=.35?0:u<=.68?1:2):k===3?(u<.33&&![11,13].includes(id)?6:u<.67?7:8):(u<.34?3:u<.69?4:5)
 if(k===2&&air.includes(id)&&f.attack.height>18)n=t<3?3:t<end-.5?4:5
 // White Night's opener is a floor sweep. Keep both legs low until
 // the hand comes forward for his projectile.
 const b=k===1&&id===4&&v.sweep?(u<.35?draw(f,a,4):u<.72?draw(f,a,2):change(a,'breath4',351,f.face)):draw(f,a,n)
 if(b===a)return a
 // Travel along the outgoing momentum, release the planted heel into the
 // forward stride. No added simulation ticks and no crossfade on a hit.
 let now=pointsOf(f,b)
 let dx=v.delta,follow=1-ease((t-.6)/end)
 if(k===1&&v.sole.length&&now.feet.length){
   const heel=f.face>0?v.sole[0]:v.sole.at(-1)
   const newHeel=f.face>0?now.feet[0]:now.feet.at(-1)
   dx=clamp(heel-newHeel,-155,155)
 }else if(k===2&&id===14){
   dx=clamp(v.x-b.x,-72,72)
 }else{
   dx=clamp(v.center-now.cx,-88,88)
 }
 b.x+=follow*dx
 return b
}
function refine(f,a,t){
 const v=f.attack,m=v.m,id=f.id
 if(id===1&&m.stroke===3&&!m.air&&t>=0&&t<1.9&&f.pocket)return change(a,'kicks1',216,-f.face)
 if(id===4&&m.stroke===3&&m.key==='kick'&&!m.branch&&!m.air&&!m.cost&&t>=0&&m.strikes.length===1){
   const d=t-m.strikes[0].at
   if(d<-6)return change(a,'kicks4',171,f.face)
   if(d<-3.5)return draw(f,a,2)
   if(d<-.55)return draw(f,a,4)
   if(d<1.5)return a
   if(d<4.5)return draw(f,a,4)
   if(d<7)return draw(f,a,2)
   if(d<10)return draw(f,a,5)
   if(d<13)return change(a,'breath4',351,f.face)
 }
 if(m.branch||!(m.key==='skill'||m.key==='super'))return a
 const next=linkPose(f,a,t)
 if(next!==a)return next
 const k=m.key==='skill',ex=k&&m.cost>0
 if(k&&!v.incoming&&!m.apex&&!ex&&!m.air&&t>=0&&t<m.strikes[0].at-.8){
    const b=prepare(f,a,t)
    if(b)return b
 }
 // Avoid a standing exposure inside the descending palm and the parry.
 if(ex&&id===3&&t>=3&&t<6)return change(a,'undercut3',326,-f.face)
 if(ex&&id===13&&t>=10&&t<16)return change(a,'undercut13',327,-f.face)
 if(m.apex&&id===4&&t>=8&&t<11)return change(a,'apex4',444,f.face)
 if(!ex&&!m.apex&&k&&id===0&&t>=34.5&&t<40){
    if(t<37)return draw(f,a,4)
    if(t<39.5)return change(a,'actionIn0',608,f.face)
    return change(a,'actionIn0',609,f.face)
 }
 if(!ex&&!m.apex&&k&&id===14&&v.gripFace&&v.index===m.strikes.length&&v.connected&&f.face!==v.gripFace){
    let d=t-m.strikes.at(-1).at
    if(d>=2&&d<11)return draw(f,a,d<4?3:d<7?4:5)
 }
 if(!m.apex&&!k&&id===11&&t>=69&&t<72)return change(a,'actionIn11',606,-f.face)
 return a
}
function sample(f,base,stamp,ground){
 const old=prev.get(f)
 if(old&&old.stamp===stamp&&old.state===f.state&&old.t===f.t&&old.wx===f.x&&old.wy===f.y&&old.attack===f.attack&&old.face===f.face)return old.pose
 let a=base
 const v=f.attack,atk=v&&f.state==='attack'
 const t=atk?Math.round(f.t*120)*.5-v.delay:0
 if(atk)a=refine(f,a,t)
 const spec=sheets[a.key]?.box[a.p]
 if(spec&&(a.w!==spec[6]||a.h!==spec[7]))a={...a,w:spec[6],h:spec[7],ox:-spec[4]}
 if(!old||stamp<=old.stamp||stamp-old.stamp>.08||old.face!==f.face||Math.abs(old.wx-f.x)>78)return a
 const dt=(stamp-old.stamp)*60
 const pose=pointsOf(f,a),was=old.pose,delta=f.x-old.wx
 const grounded=f.y<1&&old.wy<1&&Math.abs(ground-a.y)<4&&Math.abs(ground-was.y)<4
 if(grounded&&pose.feet.length&&old.sole.length&&!f.turn&&!f.thrown&&!f.land&&!f.bend&&!f.releaseGuard){
   if(freeStep(f.state)&&(freeStep(old.state)||old.state==='attack')){
      return register(f,a,old,pose,delta,dt)
   }
   if(atk&&freeStep(old.state)&&(!v.m.branch||v.m.branch==='inside')&&!v.m.air&&t<v.m.strikes[0].at-1.1){
     return plantOpener(f,a,old,pose,delta)
   }
 }
 if(atk){
   const m=v.m,hits=m.strikes
   const closest=Math.min(...hits.map(s=>Math.abs(t-s.at)))
   const join=a.key==='relayPose'+f.id
   if(grounded && !v.incoming && !m.air && !m.toss && !m.apex && (!m.branch||m.branch==='inside') &&
      old.attack===v && !v.index && t<hits[0].at-1.05 && Math.abs(delta)<12){
     const lead=hits[0].at-t
     const target=old.center+delta
     const amount=clamp(lead-1.05,0,1)
     const speed=Math.max(.74,dt)*(m.key==='kick'?18:15)
     const correction=clamp(pose.cx,target-speed,target+speed)-pose.cx
     if(Math.abs(correction)>.2)return {...a,x:a.x+amount*clamp(correction,-37,37)}
   }
   if(!m.air&&!m.branch&&!m.toss&&!f.thrown&&closest>1.01&&old.state==='attack'&&old.move===m.key&&grounded&&old.sole.length&&pose.feet.length&&Math.abs(delta)<6){
     const d=nearPair(old.sole,pose.feet)
     const fall=clamp((closest-1)/2,0,1)
     if(Math.abs(d)<(join?38:22))a={...a,x:a.x+clamp(d,-14,14)*fall}
   }
 }
 return a
}
module.exports={bridge,remember,sample}
