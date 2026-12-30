'use strict'
// Local attack clocks in 60 Hz units. The arena transform and hit pause apply
// to both sprite and brushwork. Screen-space overlays are not involved here.
const script=require('./keys')
const layouts=require('./inks')
const {ink,halo,clamp,gleam,poly,line}=require('./accents')
const {min,max,abs,sin,cos,PI,floor}=Math
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
const tick=f=>Math.round(f.t*120)*.5-f.attack.delay
function move(f){
 if(!f.attack||f.id<2)return -1
 const m=f.attack.m
 if(m.key==='super')return m.apex?3:2
 return m.key==='skill'&&!m.branch?(m.cost?1:0):-1
}
function pose(f,a,assets){
 const k=move(f)
 if(k<0||f.state!=='attack')return a
 const clock=tick(f),id=f.id,key='actionIn'+id,cut=script[id][k]

 for(let i=0;i<cut.length;i+=3){
  if(clock<cut[i])break
  if(clock>=cut[i+1])continue
  const p=601+cut[i+2],r=layouts[key].box[p]
  if(!r)return a
  return {...a,p,key,w:r[6],h:r[7],ox:-r[4],r:r.slice(0,4),dir:f.face*(id%2?-1:1)}
 }
 return a
}
// Per-strike tangent, in degrees, in the actor's forward coordinate space.
// Each line describes skill, down-skill, super and down-super.
const sweep=[null,null,
 [[-16,73],[90],[-9,-36,-71,80],[83]],
 [[-12,9],[0],[-3,7,-15,14,-8,2,0],[0]],
 [[-5],[68,-78],[4,-19,2,-22,34],[-74]],
 [[-8,15,-54],[7],[7,-18,-38,16,-21,-65,27,57],[-34,12]],
 [[1],[0],[-14,2,-8,-51,82],[0]],
 [[-6,-41,-17,-62],[-26,34,-50],[-6,16,-52,4,3,-24,-12,-15],[0,-63]],
 [[21,-77,-64],[-47],[30,-35,17,-12,27,-63,68],[-61,59]],
 [[-15,8],[-6,-3],[-17,9,1,-19,5,-41,-8],[-6,-18]],
 [[6,-24],[-9,-27],[-7,-4,-17,24,8,-33,42,62],[13,-12]],
 [[5,-32,-66],[0,-74],[3,-36,-71,6,-34,-57,29,38],[-42,34]],
 [[10,-6],[0],[8,-9,9,-4,-15,0],[0]],
 [[28,-2,-38],[7,-22],[0,24,-39,-15,22,-4,-7],[19,-58]],
 [[-15,58],[9,-36],[-9,16,-6,-45,73],[24]],
 [[-4,-35],[6,0,-24],[-8,-20,4,11,-7,-42,35,56],[-11]]
]
function tile(c,img,n,x,y,w,h,angle=0,alpha=1,pivot=.5,axis=.5){
 if(!img||alpha<.009||w<1||h<1)return
 const sx=img.width/3,sy=img.height/3
 c.save();c.translate(x,y);if(angle)c.rotate(angle)
 c.globalAlpha*=clamp(alpha)
 c.drawImage(img,n%3*sx+2,floor(n/3)*sy+2,sx-4,sy-4,-pivot*w,-axis*h,w,h)
 c.restore()
}
function band(c,p,x,y,angle,len,bow,width,flip=0){
 c.save();c.translate(x,y);c.rotate(angle)
 if(flip)c.scale(1,-1)
 for(let j=0;j<3;j++){
  const b=width*[1,.54,.16][j]
  c.fillStyle=p[j];c.beginPath();c.moveTo(12,0)
  c.bezierCurveTo(-len*.18,-b,-len*.67,bow-b,-len,bow*.46)
  c.bezierCurveTo(-len*.67,bow+b,-len*.27,b,12,0);c.fill()
 }
 c.restore()
}
function rim(c,color,x,y,w,h,angle,from,to,lineWidth){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(1,h/w)
 c.beginPath();c.arc(0,0,w,from,to)
 c.lineWidth=lineWidth;c.strokeStyle=color;c.stroke();c.restore()
}
function bolt(c,p,X,Y,x,y,z,u){
 let sx=X,sy=Y
 for(let i=1;i<=8;i++){
  let t=i/8,amp=sin(t*PI),a=X+(x-X)*t+amp*11*sin(z+i*31.8),b=Y+(y-Y)*t+amp*17*sin(z+i*34.1)
  line(c,sx,sy,a,b,7*u,p[0]);line(c,sx,sy,a,b,3.1*u,p[1]);line(c,sx,sy,a,b,1.2*u,p[2])
  if(i%3===1)line(c,a,b,a-22,b-23*amp,1.5*u,p[1])
  sx=a;sy=b
 }
}
// Each emblem is a nine-cel secondary animation, timed to the close of
// the individual move. A long throw carries the chain across the shoulder,
// while the bird, blades and sleeves follow their own paths in space.
function signature(c,id,k,img,t,hits,a,f,ground){
 const end=hits[hits.length-1].at,finale=k>=2
 const lead=finale?[0,0,24,30,22,32,21,29,23,25,28,30,22,28,27,23][id]:min(17,end)
 const after=finale?17:11
 const u=(t-end+lead)/(lead+after)
 if(u<=0||u>=1)return
 const peak=ease((t-end+lead)/lead),fall=ease((t-end)/after)
 const p=ink[id],y0=ground-a.y,scale=finale?1:k===1?.74:.58
 let x=0,y=-180,w=400,h=400,angle=0
 const growth=.66+.34*ease(u*2.5),arc=sin(PI*peak)
 switch(id){
  case 2: // anchor falls before fragments leave the deck
   x=62+peak*84;y=y0-322+203*peak*peak;w=403;h=407;angle=-.31+.46*u;break
  case 3: // vinyl and two independent pulse trains
   x=-62+123*peak;y=-194+16*sin(11*u);w=425;h=399;angle=-.33+u*.88
   for(let j=0;j<3;j++){
    const v=(j/3+u*2)%1
    rim(c,p[j],x,y,125+98*v,62+62*v,angle,u*10+j,u*10+j+3,2.6*(1-v))
   }break
  case 4: // glacier rises out of the ground, never floats with the caster
   x=161;y=y0-146*peak;w=340;h=85+323*peak;angle=-.045;break
  case 5: x=-270+402*u;y=-155-97*arc+87*fall;w=433;h=330;angle=-.47+u*.96;break
  case 6: x=-67+43*peak;y=y0-144-44*peak;w=496;h=423;break
  case 7: x=-232+375*u;y=-83-165*peak;w=430;h=302;angle=-.3-.43*peak;break
  case 8: x=-150+114*peak;y=-172-69*arc;w=416;h=354;angle=-.71+1.34*peak;break
  case 9: x=39+85*peak;y=-176-29*arc;w=391;h=401;angle=-.24+.61*u;break
  case 10:x=-89+103*peak;y=-196-28*arc;w=430;h=411;angle=.28-.54*u;break
  case 11:x=-21+60*peak;y=-131-62*peak;w=484;h=458;angle=-1.1+u*2.34;break
  case 12:x=41+84*peak;y=-177-20*peak;w=369;h=354;angle=.1-u*.59;break
  case 13:x=-46+123*peak;y=-205-34*arc;w=396;h=361;angle=-.31+u*.54;break
  case 14:x=-290+406*u;y=-147-101*arc+73*fall;w=448;h=340;angle=-.37+.73*u;break
  case 15:x=-92+128*peak;y=-201-35*arc;w=401;h=383;angle=.3-u*.5;break
 }
 const visible=ease(u*6)*ease((1-u)*5)
 const size=scale*growth
 c.save();c.translate(x,y);halo(c,p,214*size,visible*.46);c.restore()
 tile(c,img,min(8,floor(u*9)),x,y,w*size,h*size,angle,visible*(finale?1:.8))
}

// Near-field geometry. The hand-drawn trail travels with the striking
// joint; material-specific details continue after the hand starts retracting.
function stroke(c,id,k,j,t,theta,front,x,y,depth,art,last,shot,clock){
 const long=last&&(k>0),big=last&&k>=2
 const pre=last?9:5,after=last?14:7
 if(t<=-pre||t>=after)return
 const p=ink[id],u=clamp((t+pre)/(pre+after)),extend=ease((t+pre)/pre)
 const stage=min(2,floor(extend*2.95)),fade=clamp((1-t/after)*1.26)
 const lift=sin(theta),L=long?154:113,v=1-extend
 const X=x-v*L*cos(theta)+max(0,t)*cos(theta)*2,Y=y-v*L*lift+(j%2?-18:23)*sin(v*PI)
 const d=(big?1.29:long?1.14:last?1:.77)*(.61+.39*extend)
 const light=ease((t+pre)/(pre*.75))*fade
 const a=theta+(u-.38)*(j%2?.35:-.35)
 c.save();c.globalAlpha*=light;c.translate(X,Y)
 if(front){
  c.globalAlpha*=ease((after*.59-t)/(after*.52))
  if(id===13){
   band(c,p,0,0,theta,220*d,0,3.6*d)
   gleam(c,0,0,d*17,p[2])
  }else if(id===9){
   for(let n=-1;n<=1;n++)band(c,p,0,n*4,theta+n*.055,114*d,9*n,1.6*d)
  }else if(id===7){
   bolt(c,p,-109*d,-lift*81,2,0,clock*1.92,.97)
  }else if(id===3){
   rim(c,p[1],0,0,26*d,31*d,a,2*u,2*u+5,2)
  }else if(id===6){
   rim(c,p[2],-10,0,19*d,41*d,a,PI*.43,PI*1.59,3*d)
  }else if(id===2||id===14){
   if(!last)band(c,p,0,0,a,72*d,22,4)
  }else{
   const inkWidth=id===15?10:id===11?8:4.7
   band(c,p,2,0,a,99*d,(j%2?1:-1)*(id===11?49:23),inkWidth*d)
   if(id===8||id===5)band(c,p,-6,7,a+.07,95*d,9,2.5*d)
  }
  halo(c,p,43*d,.38)
 }else{
  halo(c,p,124*d,.52)
  c.save();c.translate(0,depth-Y);c.scale(1,.11);halo(c,p,181*d,.36);c.restore()
  const stamp=(w,h,rot,ax=.85,ay=.5,dx=0,dy=0,opa=1)=>tile(c,art,stage,dx,dy,d*w,d*h,rot,opa,ax,ay)
  switch(id){
   case 2:
    stamp(283,234,theta*.35-.4+u*1.4,.8,.71)
    if(last)rim(c,p[1],-20,depth-Y,141*d,22*d,0,1,6.1,6*fade)
    break
   case 3:
    stamp(258,171,a,.83,.5)
    for(let n=1;n<=3;n++)rim(c,p[n-1],-n*19,0,17*d+n*4,32*d+n*10,a,-1.8,1.88,2*d)
    break
   case 4:
    if(k===1||k===3)stamp(273,151,-1.3,.47,.5)
    else stamp(284,148,a)
    break
   case 5:
    stamp(352,264,a+u*1.53-.55,.72,.5)
    if(k===1||big)stamp(285,186,-a-u*1.72,.62,.45,-14,24,.65)
    break
   case 6:
    stamp(276,250,theta-.26+u*.94,.72)
    for(let i=0;i<3;i++){
     const w=(45+i*25+u*67)*d
     rim(c,p[i],-12,0,w,w*.52,a+PI/2,-2.6+u*2,1.2+u*2,3)
    }break
   case 7:
    stamp(300,181,a)
    bolt(c,p,-206*d,-lift*149,6,0,clock*1.18,1.15)
    if(big||k===3)bolt(c,p,-73,-289,0,0,clock*1.05,1.2)
    break
   case 8:
    stamp(244,216,a+.72,.68)
    for(let n=-1;n<=1;n++)band(c,p,0,n*7,a+.13*n,136*d,21+n*6,4)
    break
   case 9:
    stamp(272,165,a,.87)
    for(let n=0;n<4;n++){
     const r=clock*.14+n*1.57
     gleam(c,cos(r)*68*d,sin(r)*56*d,d*(5+3*sin(r)),p[2])
    }break
   case 10:
    stamp(259,196,a+.14-.47*u,.77)
    if(k===1||big)stamp(203,160,a+u,.79,.51,3,-36,.82)
    break
   case 11:
    stamp(334,296,a-1+2.43*u,.77,.53)
    rim(c,p[2],-128,17,155*d,104*d,a-.33,-2.3+u*3,.58+u*3,3)
    break
   case 12:
    stamp(344,175,a,.87)
    if(k===1||k===3)stamp(235,135,PI+a,.77,.53,-210,41,.77)
    break
   case 13:
    stamp(346,152,theta,.91)
    if(big||k===1)stamp(275,120,theta-.22,.87,.54,-9,6,.78)
    break
   case 14:
    stamp(334,239,a-.56+u*1.4,.74,.5)
    if(k===1)rim(c,p[2],-90,0,102*d,42*d,-.15,1.4,7,3)
    break
   case 15:
    stamp(326,223,a+.43-.87*u,.77)
    if(long)stamp(291,187,a-.43+u,.73,.51,-16,21,.76)
    break
  }
 }
 c.restore()
}
function paint(c,f,q,a,front,ground,assets,tip){
 const k=move(f),id=f.id
 if(k<0)return false
 const art=assets['vortex'+id],crest=assets['impactSpiral'+id],m=f.attack.m
 const hits=m.strikes,t=tick(f),angles=sweep[id][k]
 if(!art||!crest||!hits||hits.length!==angles.length||t<0)return false
 const depth=ground-a.y
 c.save();c.translate(a.x,a.y);c.scale(f.face,1)
 if(!front){
  if(k>=2||k===1&&[2,4,6,11,14,15].includes(id))signature(c,id,k,crest,t,hits,a,f,ground)
  if(k>=2&&t<hits[0].at+1){
   const g=sin(PI*t/(hits[0].at+1))
   c.save();c.translate(-23,-157);halo(c,ink[id],192,g*.56)
   for(let n=0;n<10;n++){
    const r=PI*n/5+.22*t,u=152-98*g
    gleam(c,cos(r)*u,sin(r)*u,6*g,ink[id][1+n%2])
   }
   c.restore()
  }
 }
 for(let j=0;j<hits.length;j++){
  const h=hits[j],dt=t-h.at,last=j===hits.length-1
  if(dt<=-9||dt>=14)continue
  let [x,y]=tip(f,k,j,a)
  if(!Number.isFinite(x)||!Number.isFinite(y)){x=h.reach-52;y=h.height}
  if((id===2||id===14)&&last&&(k===0||k===2)){
   x=f.attack.connected?max(25,min((q.x-a.x)*f.face,200)):149
   y=36-depth
  }
  if(id===2&&k%2){x=114;y=21-depth}
  if(id===4&&k===1){x=129;y=j?237-depth:22-depth}
  if(id===6&&k===2&&last)y=32-depth
  if(m.shot){x=x*.64+(h.reach-38)*.36;y=y*.54+h.height*.46}
  stroke(c,id,k,j,dt,angles[j]*PI/180,front,x,-y,depth,art,last,m.shot,t)
 }
 c.restore()
 return true
}
function flight(c,o,assets,ground){
 const id=o.id,img=assets['vortex'+id]
 if(!img||![3,4,9,10,12].includes(id))return false
 const t=o.age,z=t*60,n=min(2,1+floor(t*35)),p=ink[id],s=(o.super?1.15:1)*(o.apex?1.34:1)
 const r=max(13,o.r),m=o.a.m
 c.save();c.translate(o.x,ground-o.y);c.scale(o.face,1);c.rotate(Math.atan2(-o.vy,abs(o.vx)))
 halo(c,p,(69+r)*s,.54)
 if(id===3){
  tile(c,img,n,20,0,192*s,128*s,0,1,.79)
  for(let i=0;i<3;i++){
    const u=(z*.064+i/3)%1
    rim(c,p[i],-36*u,0,(r*.5+9)*s,(r*1.4+11)*s,.08,z*.17+i,z*.17+5.45+i,2.9)
  }
 }else if(id===4){
  tile(c,img,n,24,0,214*s,135*s,0,1,.88)
  for(let j=0;j<3;j++)gleam(c,-29-j*36,18*sin(j*29+z*.4),4+3*sin(j+z*.6),p[2])
 }else if(id===9){
  tile(c,img,2,16,0,176*s,109*s,0,1,.87)
  band(c,p,10,0,0,112*s,0,2)
 }else if(id===10){
  tile(c,img,n,18,0,154*s,123*s,.17*sin(z*.72),1,.81)
  c.rotate(z*.34);c.fillStyle='#ffc3db';c.fillRect(-10,-14,20,28)
  poly(c,p[0],0,-9,6,0,0,9,-6,0)
 }else{
  const L=min(332,97+abs(o.vx)*t)
  tile(c,img,2,29,0,L*s,(147+12*sin(z*.91))*s,0,1,.91)
  band(c,p,8,0,0,L*.92,6*sin(z),6)
 }
 c.restore()
 return true
}
// Impact animation is event-bound. It does not spawn on a whiff or guard.
function burst(c,e,front,assets,ground){
 if(e.id<2||e.type!=='hit'||e.block||e.trade||e.minor||!e.special)return
 const i=e.id,img=assets['vortex'+i],p=ink[i]
 if(!img||!p)return
 const t=clamp(e.l/e.ttl),s=e.last?(e.super?397:282):178,power=ease((1-t)*4)
 const n=min(8,3+floor(t*6)),fall=i===2||i===7||i===6&&e.last
 c.save();c.translate(e.x,e.y);c.scale(e.face||1,1)
 if(!front){
  const size=s*(.74+.48*ease(t*1.8))
  tile(c,img,n,0,fall?ground-e.y:0,size,size,fall?0:(t-.25)*.52,power,.5,fall?.91:.5)
  if(e.last){
   c.translate(0,ground-e.y)
   if(i===7)bolt(c,p,23,-418,0,0,t*32,power)
   else if(i===2||i===6||i===14||i===11||i===12){
    for(let j=-1;j<=1;j+=2)tile(c,img,n,j*size*.31,2,size*.65,size*.34,j*.05,.74*power,.5,.87)
   }else{
    c.globalAlpha*=power
    rim(c,p[1],0,0,(.32+.32*t)*s,19+18*t,0,t*3,t*3+5.8,5)
   }
  }
 }else{
  if(e.last)tile(c,img,n,0,0,s*.48,s*.48,i===7?0:t*.32,.81*power,.5,i===7?.81:.5)
  c.globalAlpha*=power
  for(let j=0;j<(e.last?11:5);j++){
   const a=j*2.4+i*11.91+t*.7,r=s*(.22+.43*t)*(.62+.4*sin(j*5.6)),x=r*cos(a),y=r*sin(a)-32*t
   if(j%3===0)gleam(c,x,y,8*power,p[2])
   else if(i===9||i===13||i===15){
    c.save();c.translate(x,y);c.rotate(a+3.3*t)
    c.fillStyle=p[j%2];c.beginPath();c.moveTo(-10,1);c.quadraticCurveTo(-1,-8,10,0);c.quadraticCurveTo(1,7,-10,1);c.fill()
    line(c,-9,1,6,-1,1,p[2]);c.restore()
   }else band(c,p,x,y,a,11+j*1.9,4,2)
  }
 }
 c.restore()
}
module.exports={pose,paint,flight,burst,move}
