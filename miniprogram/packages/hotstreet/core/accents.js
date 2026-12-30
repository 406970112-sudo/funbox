// Details at the contact point. World coordinates, never wall-clock time.
'use strict'
const {PI,sin,cos,min,max}=Math
const clamp=t=>max(0,min(1,t))
const ink=[
 ['#ff3e15','#ffae2b','#fffaca'],['#23c6c7','#9af2ed','#fffcea'],
 ['#9c5422','#ffc14d','#fff0ba'],['#cf34ff','#72ebff','#ffe0ff'],
 ['#407cfa','#80e1ff','#fbffff'],['#c51258','#ff5574','#fff2fa'],
 ['#a9490b','#ffba32','#fff5bc'],['#ae83ee','#fff337','#ffffee'],
 ['#dc2e35','#ff9856','#fff1da'],['#39c88e','#cbf59a','#fffaea'],
 ['#dd2576','#ff89b3','#fff3ac'],['#1e70c7','#38e1fc','#f8ffff'],
 ['#2875d4','#87ddff','#ecffff'],['#c20a3b','#ff5b7f','#fff5ce'],
 ['#477bdb','#a9e7fc','#ffcf81'],['#cb1832','#ff9d4d','#fffaaa']
]
function line(c,x,y,X,Y,width,col){
 c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.lineWidth=width;c.strokeStyle=col;c.stroke()
}
function poly(c,col,...v){
 c.fillStyle=col;c.beginPath();c.moveTo(v[0],v[1])
 for(let i=2;i<v.length;i+=2)c.lineTo(v[i],v[i+1])
 c.closePath();c.fill()
}
function gleam(c,x,y,s,col){
 poly(c,col,x-s*1.5,y,x-1,y-1,x,y-s,x+1,y-1,x+s*1.5,y,x+1,y+1,x,y+s,x-1,y+1)
}
function feather(c,p){
 c.fillStyle=p[2];c.beginPath();c.moveTo(-17,2);c.bezierCurveTo(-4,-9,7,-10,24,-4)
 c.lineTo(8,1);c.lineTo(15,1);c.quadraticCurveTo(3,7,-17,2);c.fill()
 line(c,-23,4,16,-4,1.4,p[0]);line(c,-16,2,-1,-2,1,p[1])
}
function arc(c,x,y,r,t,range,w,col){
 c.strokeStyle=col;c.lineWidth=w;c.beginPath();c.arc(x,y,r,t,range+t);c.stroke()
}
function fleck(c,id,p,j,u){
 const k=sin(j*7+u*5)
 switch(id){
  case 0:
   poly(c,p[0],-23,4,-5,-2,-12,-5,6,-3,15,0,-4,4,0,1)
   poly(c,p[2],-7,2,4,-2,15,0);break
  case 1:feather(c,p);break
  case 2:case 6:
   if(id===6){
    c.fillStyle='#512518';c.beginPath();c.arc(0,0,7,0,2*PI);c.fill()
    arc(c,0,0,7,2.1,3.8,1.5,p[1]);arc(c,-1,-1,3,3.1,2,2,p[2])
   }else{
    poly(c,'#351c25',-10,2,-2,-9,12,-5,6,7,0,9)
    poly(c,p[0],-10,2,-2,-9,12,-5,1,-1);line(c,-10,2,-2,-9,1.6,p[2])
   }
   break
  case 3:
   for(let i=-2;i<=2;i++){const h=3+9*Math.abs(sin(i*4+u*9+j));line(c,i*4,-h,i*4,h,2.7,i%2?p[1]:p[0])}
   break
  case 4:
   poly(c,p[2],-15,1,4,-5,15,0,2,6);poly(c,p[0],-13,1,14,0,2,5)
   poly(c,p[1],-15,1,5,-4,2,0);break
  case 5:case 8:case 7:
   if(id===7){poly(c,p[1],-28,3,4,-9,1,-2,24,-6,-7,7,-4,0);line(c,-24,3,1,-6,1,p[2])}
   else{poly(c,id===5?'#1c0a27':p[0],-32,-k*6,0,-4,18,0,-7,7,-2,2);line(c,-32,-k*6,0,-4,1.4,p[1])}
   break
  case 9:case 13:case 15:
   c.fillStyle=j%3===0?(id===9?'#fff5ce':p[1]):p[0]
   c.beginPath();c.moveTo(-12,0);c.bezierCurveTo(-8,-8,10,-10,13,-4)
   c.lineTo(9,-2);c.lineTo(14,0);c.bezierCurveTo(11,8,0,8,-12,0);c.fill()
   c.strokeStyle=p[2];c.lineWidth=1;c.beginPath();c.moveTo(-10,0);c.quadraticCurveTo(-4,-1,8,-4);c.stroke();break
  case 10:
   poly(c,p[2],-8,-11,8,-11,8,11,-8,11)
   poly(c,'#490d37',-7,-10,7,-10,7,10,-7,10)
   poly(c,p[1],0,-7,5,0,0,7,-5,0);break
  case 11:case 12:
   c.fillStyle=p[2];c.beginPath();c.moveTo(-18,0);c.bezierCurveTo(-4,-4,9,-10,10,0);c.bezierCurveTo(8,6,4,6,-18,0);c.fill()
   poly(c,p[0],-11,1,8,0,5,3,1,3);break
  case 14:gleam(c,0,0,12,p[2]);gleam(c,0,0,6,'white');break
 }
}
// Draw fragments on ballistic arcs. The same seed and elapsed time reproduce
// exactly the same splash when advancing a filmed move frame by frame.
function spray(c,id,u,s,boost){
 const p=ink[id],n=boost?22:11
 for(let j=0;j<n;j++){
  const t=(u-(j%4)*.032)*(1+(j%3)*.12)
  if(t<0||t>1)continue
  const a=j*2.39996+.125*sin(j*35+id)
  const d=s*(.04+(.41+.13*(j%6))*(2*t-t*t))
  const x=d*cos(a)+s*t*.15,y=d*sin(a)*.61+s*t*(t*.69-.31)
  c.save();c.globalAlpha*=clamp((1-t)*3.7);c.translate(x,y)
  c.rotate(a+(id===0||id===7?.14:2)*sin(j+t*3)*t)
  const k=(.40+.19*(j%5))*min(1.18,s/156)*(.97-.28*t)
  c.scale(k*(.7+.3*cos(t*6+j)),k)
  if(j%4===0)gleam(c,0,0,6+6*sin(t*PI),p[2])
  else fleck(c,id,p,j,t)
  c.restore()
 }
}
function halo(c,p,s,f){
 c.save();c.globalAlpha*=f;c.globalCompositeOperation='lighter'
 const g=c.createRadialGradient(0,0,0,0,0,s)
 g.addColorStop(0,'#fffacf');g.addColorStop(.12,p[1]);g.addColorStop(.37,p[0]+'70');g.addColorStop(1,p[0]+'00')
 c.fillStyle=g;c.fillRect(-s,-s,s*2,s*2);c.restore()
}
function flare(c,id,t,r){
 if(t>=1)return
 const k=(1-t)*(1-t),p=ink[id]
 c.save();c.rotate(-.23);c.globalAlpha*=k
 halo(c,p,r*1.3,.83)
 for(let j=0;j<10;j++){
  c.rotate(PI*.2)
  const s=r*(.63+.16*(j%3))*(j%5===0?1.92:1)*(1+.8*t)
  poly(c,p[j%3===0?1:2],-1,1,s*.23,-r*.044,s,0,3,r*.064)
 }
 c.restore()
}
// The flash disappears quickly. Petals, embers and water have their own
// lifetimes so a new strike doesn't erase the particles from the last one.
function scatter(list,e,id,x,y){
 if(!e.special||e.type!=='hit'||e.trade||!ink[id])return
 if(list.length>=5)list.shift()
 const drift=[1,3,5,9,10,13,15].includes(id)
 const duration=drift?.55:id===7?.29:.41
 list.push({id,x,y,face:e.face||1,last:e.last,drift,
  seed:((e.index||0)*3+(e.combo||1)*7+id*13)%23,
  size:e.last?(e.super?320:236):e.super?204:165,
  ttl:duration+(e.last?.13:0),l:0})
}
function streak(c,id,p,v,t,wide){
 const a=(1-v)*(1-v),w=wide*(.37+.9*a)
 c.save()
 c.globalAlpha*=clamp(1.25-1.36*v)
 if(id===7||id===4||id===6||id===2){
  const k=id===7?11:3
  poly(c,p[0],-w,1,-w*.36,-k,-w*.47,-1,0,-2,-w*.61,k,-w*.52,3)
  poly(c,p[2],-w,1,-w*.40,-k*.6,-w*.47,-1,0,0,-w*.54,k*.5,-w*.47,0)
 }else{
  const y=sin(t*1.52+v*5.2)*(id===0?19:13)
  c.beginPath();c.moveTo(-w,y)
  c.bezierCurveTo(-w*.68,-y,-w*.51,y*.56,-w*.25,-3)
  c.quadraticCurveTo(-w*.18,-5,0,0)
  c.bezierCurveTo(-w*.42,8,-w*.48,-y,-w,y)
  c.fillStyle=p[0];c.fill()
  c.beginPath();c.moveTo(-w*.88,y*.58)
  c.bezierCurveTo(-w*.59,-y*.83,-w*.27,4,0,-1)
  c.strokeStyle=id===0?p[1]:p[2];c.lineWidth=1.65;c.stroke()
  if(id===11||id===12){
   for(let j=1;j<=3;j++)gleam(c,-w*j*.18,-j*3,3.8-j*.59,p[2])
  }
 }
 c.restore()
}
function wake(c,o,front){
 const u=o.l/o.ttl,id=o.id,p=ink[id],n=o.last?18:11
 if(u>=1)return
 c.save();c.translate(o.x,o.y);c.scale(o.face,1)
 // Alternate the angle of successive sprays, with leading fragments in
 // front of the actors and the longer calligraphic strokes behind them.
 for(let j=front?1:0;j<n;j+=2){
  const h=j*29+o.seed, t=(u-.028*(h%5))*(1+.053*(h%6))
  if(t<=0||t>=1)continue
  const a=j*2.39996+o.seed*.59+.43*cos(h*.28)
  const d=o.size*(.71+.115*(h%5))*(1-(1-t)**2.4)
  const dx=cos(a)+.28,dy=.65*sin(a)-.21
  const g=o.drift?.18:id===0?-.1:id===7?.05:.47
  const x=dx*d,y=dy*d+g*t*t*o.size
  if(y+o.y>526)continue
  c.save()
  c.globalAlpha*=clamp(t*13)*clamp((1-t)*3.1)*(front?.94:.83)
  c.translate(x,y)
  c.rotate(Math.atan2(dy+g*t*1.2,dx))
  if(!front&&j%4===0)streak(c,id,p,t,h,min(d*.82,o.last?146:101))
  if(o.drift)c.rotate(2.8*sin(h*.66)*t)
  const scale=(.59+.103*(h%6))*(o.last?1.22:.97)*(1-.38*t)
  c.scale(scale,scale*(o.drift?.3+.7*Math.abs(cos(t*4+h)):1))
  if(j%5===1)gleam(c,0,0,5+5*sin(t*PI),p[2])
  else fleck(c,id,p,h,t)
  c.restore()
 }
 c.restore()
}
// Runs behind the sprites, then once in front at the corrected strike position.
function world(c,e,ground,front){
 if(!e.special||e.minor||e.trade||e.block||e.type!=='hit'||!ink[e.id])return
 const id=e.id,p=ink[id],u=e.l/e.ttl,r=e.last?(e.super?278:178):100
 if(u>=1)return
 c.save();c.translate(e.x,e.y);c.scale(e.face||1,1)
 if(!front){
  c.save();c.translate(0,ground-e.y);c.scale(1,.095)
  halo(c,p,r*1.45,(1-u)*.69);c.restore()
  halo(c,p,r*1.13,(1-u)*.39)
  if(e.last){
   c.globalAlpha*=clamp((1-u)*1.7)
   const a=-2.7+.32*u
   for(let j=0;j<3;j++){
    c.save();c.rotate(-.3+j*.32);c.scale(.32+j*.09,1)
    arc(c,0,0,r*(.22+u*.69+j*.12),a+j*2.33,1.71,1+j*.55,p[2-j%2])
    c.restore()
   }
  }
 }else{
  if(e.last)spray(c,id,u,r*.75,false)
  flare(c,id,u*2.8,r*.29)
 }
 c.restore()
}
module.exports={scatter,wake,ink,clamp,poly,line,gleam,flare,spray,halo,world}
