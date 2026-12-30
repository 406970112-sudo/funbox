'use strict'
const moves=['KUI','JKUI','JJJUI','UR','WJ','JBUI']
const titles=['起脚','拳脚','三连','追击','击壁','爆气']
const keys={B:'burst',R:'kick',W:'kick',J:'punch',K:'kick',U:'skill',I:'super'}
const pads={B:[262,374,44],R:[1211,395,54],W:[1211,395,54],J:[1029,488,55],K:[1211,395,54],U:[1105,365,53],I:[1144,514,58]}
function start(d,hero,route,auto,slow,hand,skill){
 const p=d.fighters[0],q=d.fighters[1],names={B:'爆气',R:'追击',W:'后＋踢',J:hand,K:'踢',U:skill,I:'必杀'}
 p.x=540;q.x=740;p.power=100;d.dummy='idle'
 const kit=d.constructor
 if(route===3){p.x=524.5;q.x=755.5}
 if(route===4){p.x=917;q.x=1110}
 if(route===5){p.x=551.5;q.x=728.5}
 d.showCost=true
 const extra=kit.extras[hero].name,heavy=kit.normals[hero][2].name
 return {extra,heavy,kit,route,auto,slow,hero,d,names,seq:moves[route],n:0,slot:0,hits:0,cost:0,t:0,max:0,acc:0,ready:.44,idle:0,good:true,done:false,result:'',hold:'',until:0,go:0,last:0}
}
function notice(s,e){
 if(!s||e.i!==0||s.done)return
 if(e.type==='surge'&&s.route===5){
   if(s.n===1&&s.hits===1&&!e.blocked)s.n++
   else s.good=false
   s.last=s.t
 }
 if(e.type==='whiff'){
   const a=s.d.fighters[0].attack
   if(!a)return
   const key=a.m.key
   const needed=s.seq[s.n]
   const exact=needed==='R'?e.branch==='reprise'&&e.name===s.extra:needed==='W'?e.branch==='rail':s.route===4&&needed==='J'?e.name===s.heavy&&!!s.d.fighters[1].wallReturn:keys[needed]===key
   if(!exact)s.good=false
   else {s.n++;if(s.n===s.seq.length)s.confirmed=s.t}
   s.last=s.t
 }
 if(e.type==='hit'){
   if(e.combo!==s.hits+1)s.good=false
   s.hits++;s.cost+=e.damage;s.last=s.t
   if(s.hits===1)s.d.dummy='guard'
   if(s.route===3?e.name===s.extra:s.route===4?e.name===s.heavy&&s.d.fighters[0].attack&&s.d.fighters[0].attack.catchWall:e.super||e.name===s.superName)s.fin=true
 }
 if(e.type==='super')s.superName=e.name
 if(e.type==='block')s.good=false
}
function gate(s){
 const [a,b]=s.d.fighters
 if(s.route===3)return s.kit.canLink(a,b)
 if(s.route===4)return s.kit.railChase(a,b)
 if(s.route===5)return s.kit.canDrive(a,b)
 return true
}
function tick(s,dt){
 const d=s.d,p=d.fighters[0]
 s.acc+=dt
 while(s.acc>=1/120-1e-9){
  s.acc-=1/120
  s.t+=1/120
  if(s.auto&&!s.done){
    if(s.hold&&s.t>s.until){d.hold({});s.hold=''}
    if(s.slot===1&&s.route>=3&&!s.open&&gate(s))s.open=s.t
    const at=!s.slot||s.route<3?s.ready+s.slot*.135:!s.open?Infinity:s.open+[0,12,31,51][s.slot]/120
    if(s.t>=at&&s.slot<s.seq.length){
      const step=s.seq[s.slot++],key=keys[step]
      d.hold(step==='W'?{left:true,kick:true}:{[key]:true});d.press(key);s.hold=key;s.until=s.t+.041
    }
  }
  d.update(1/120)
  if(!s.done&&s.last>0&&s.t-s.last>.17&&!d.orbs.length&&!p.attack&&!p.queue.length&&p.state==='idle'){
    s.done=true;s.doneAt=s.t
    const success=s.good&&s.n===s.seq.length&&s.fin
    s.result=success?(s.auto?'示范完成':'连招成功')+'   '+s.hits+' 连击   '+s.cost+' 伤害':s.hits===0?'未命中，靠近一些':!s.good?'连招中断，提前按下一招':'接招再快一些'
    if(!success&&s.hits){
      if(s.route===3)s.result='角色技命中时，立即按追击'
      if(s.route===4)s.result='后＋踢击飞对手，反弹前按'+s.names.J
      if(s.route===5)s.result='首击打中就按爆气，再接技和必杀'
    }
    s.ok=!!success
  }
 }
}
function paint(c,s,safe){
 const x=640,y=110,w=s.done?434:460,ivory='#fff4d9',gold='#ffbc59',jade='#82f6db'
 const fade=s.done?1:s.confirmed===undefined?1:Math.max(0,Math.min(1,1-(s.t-s.confirmed-.015)/.115))
 if(!fade)return
 c.save()
 c.globalAlpha*=fade
 c.fillStyle='rgba(16,12,24,.83)';c.beginPath();c.moveTo(x-w/2+10,y-22);c.lineTo(x+w/2,y-22);c.lineTo(x+w/2-10,y+22);c.lineTo(x-w/2,y+22);c.fill()
 c.fillStyle=s.done?(s.ok?jade:'#ff8078'):gold;c.fillRect(x-w*.5+7,y+20,w-17,1.5)
 c.fillStyle=s.done?(s.ok?jade:'#ff8078'):gold;c.font='bold 21px "PingFang SC",sans-serif';c.textAlign='center';c.textBaseline='middle'
 if(s.done)c.fillText(s.result,x,y+1,w-20)
 else{
   c.fillText(titles[s.route]+' '+(s.route+1)+'/6',x-164,y+1,112)
   let widths=Array.from(s.seq,k=>s.names[k].length*22+10),total=widths.reduce((a,b)=>a+b)+23*(s.seq.length-1)
   let l=x+43-total/2
   for(let i=0;i<s.seq.length;i++){
     if(i){c.fillStyle='#aa7855';c.fillText('›',l+11,y);l+=23}
     c.fillStyle=i<s.n?jade:i===s.n?gold:ivory;c.fillText(s.names[s.seq[i]],l+widths[i]/2,y+1,widths[i]);l+=widths[i]
   }
   let k=s.seq[s.auto?s.slot-1:s.n]
   if(!s.auto&&s.route===4&&s.n===0){
     c.strokeStyle=gold;c.lineWidth=4;c.beginPath();c.arc(124+safe,464,94,2.6,3.68);c.stroke()
   }
   if(s.n===1&&s.route>=3&&gate(s)){
     const [xx,yy,rr]=pads[s.seq[1]]
     c.strokeStyle=jade;c.lineWidth=5;c.beginPath();c.arc(xx+(s.route===5?safe:-safe),yy,rr+6,0,2*Math.PI);c.stroke()
   }
   if(k&&(!s.auto||s.t-(s.ready+(s.slot-1)*.135)<.19)){
      const [px,py,r]=pads[k];c.strokeStyle=gold;c.lineWidth=4;c.beginPath();c.arc(px+(k==='B'?safe:-safe),py,r+3+3*Math.sin(s.t*18),0,Math.PI*2);c.stroke()
   }
 }
 c.restore()
}
module.exports={start,notice,tick,paint,count:moves.length}
