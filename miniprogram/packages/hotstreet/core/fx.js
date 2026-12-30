'use strict'
// Local contacts in the original attack cels, measured from the planted foot.
const contacts=[[[[133,195],[130,194],[181,307]],[[184,22],[219,193],[186,198]],[[184,196],[186,123]],[[160,183],[160,160]],[[171,168]],[[223,181],[118,194],[210,276]],[[135,177]],[[216,32],[85,153],[210,197],[191,154]],[[170,229],[92,176],[95,254]],[[187,227],[174,103]],[[177,202],[173,213]],[[206,23],[247,146],[185,308]],[[178,69],[164,227]],[[248,32],[239,190],[202,297]],[[210,164],[268,188]],[[151,194],[179,286]]],[[[161,203],[182,197],[126,130],[169,227],[178,198],[96,338],[151,66]],[[76,170],[209,201],[210,35],[186,265],[209,201],[128,189],[204,86],[128,137],[197,103]],[[193,203],[64,240],[149,330],[153,65]],[[146,204],[173,208],[163,80],[139,270],[146,204],[162,212],[153,194]],[[165,169],[167,208],[158,194],[162,261],[161,92]],[[145,185],[204,195],[186,232],[210,276],[204,195],[100,214],[231,128],[164,71]],[[156,221],[138,215],[136,197],[147,303],[163,22]],[[221,109],[97,196],[187,251],[221,109],[206,31],[118,195],[207,118],[182,188]],[[129,208],[117,256],[125,232],[99,187],[193,229],[100,213],[109,184]],[[177,217],[190,99],[183,83],[143,239],[183,83],[170,337],[179,214]],[[173,218],[154,191],[143,215],[199,233],[154,191],[128,174],[212,120],[98,189]],[[191,47],[216,165],[193,268],[191,47],[216,165],[76,161],[213,146],[197,146]],[[182,111],[171,218],[169,114],[170,213],[118,243],[152,199]],[[243,206],[283,46],[103,260],[224,252],[232,69],[243,206],[344,202]],[[161,195],[150,224],[141,201],[185,202],[161,66]],[[179,220],[178,201],[179,220],[214,33],[165,213],[104,223],[228,121],[87,200]]]]
// All drawing is in the actor's facing basis. Y is up, X positive toward
// the strike. No textures, wall clock, random sampling or filter passes.
const {sin,cos,abs,min,max,PI}=Math
const unit=v=>min(1,max(0,v))
const ease=v=>{v=unit(v);return v*v*(3-2*v)}
const pigments=[
 ['#9b1627','#ff4513','#ffb711','#fff9bc'],
 ['#083f76','#048daa','#56f1e8','#f0ffff'],
 ['#73302b','#d96721','#ffbf36','#fff8be'],
 ['#542697','#de4dff','#44e3ff','#fff4ff'],
 ['#243c99','#369fff','#9cefff','#f7ffff'],
 ['#340f46','#921d6d','#ff3077','#ffe7eb'],
 ['#7d3925','#e77519','#ffcc40','#fff9ce'],
 ['#563684','#ac69ff','#ffda24','#fffeca'],
 ['#842236','#ed3522','#ff9634','#ffebaa'],
 ['#185849','#28b885','#b0ff9b','#fcffde'],
 ['#501653','#e43179','#ff9bd9','#fff8d9'],
 ['#13407a','#237efa','#5aeaff','#ebffff'],
 ['#0a4067','#207cbf','#7ddfff','#f0ffff'],
 ['#70203b','#e42c58','#ffa9ac','#fff6df'],
 ['#225162','#1da090','#9afdd3','#f7ffe5'],
 ['#801739','#eb174a','#ffb734','#fff2c0']
]
function begin(c,x,y){c.beginPath();c.moveTo(x,y)}
function ink(c,col){c.closePath();c.fillStyle=col;c.fill()}
function cut(c,col,pts){
 begin(c,pts[0],pts[1])
 for(let i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1])
 ink(c,col)
}
// One knife-edged brushmark with an off-centre belly. A pair of curves
// gives a clean pointed exit even on a low pixel-density display.
function brush(c,col,x,y,X,Y,bow,w){
 const u=X-x,v=Y-y,k=1/(Math.sqrt(u*u+v*v)||1),nx=-v*k,ny=u*k
 begin(c,x,y)
 c.bezierCurveTo(x+u*.31+nx*bow,y+v*.31+ny*bow,X-u*.15+nx*(bow+w),Y-v*.15+ny*(bow+w),X,Y)
 c.bezierCurveTo(X-u*.19+nx*(bow-w),Y-v*.19+ny*(bow-w),x+u*.3+nx*(bow-w*.16),y+v*.3+ny*(bow-w*.16),x,y)
 ink(c,col)
}
function chip(c,col,x,y,dx,dy,r){
 cut(c,col,[x,y,x+dx*.37-r*dy,y+dy*.37+r*dx,x+dx,y+dy,x+dx*.6+r*dy,y+dy*.6-r*dx])
}
function feather(c,p,x,y,angle,s){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(s,s)
 begin(c,0,0);c.bezierCurveTo(-15,18,-73,15,-111,-9)
 c.quadraticCurveTo(-66,1,-49,-9);c.lineTo(-59,-1);c.lineTo(-40,-10)
 c.lineTo(-24,-7);c.lineTo(-30,-3);c.quadraticCurveTo(-15,-7,0,0);ink(c,p[3])
 brush(c,p[2],8,-5,-103,-7,-9,2.3);c.restore()
}
// A split jet with bright hot knots. The thumb-shaped cut-outs and detached
// flames change length independently as the piston reaches compression.
function furnace(c,p,d,phase,full){
 const t=sin(phase)*12,s=cos(phase*1.4)*14
 begin(c,-412-t,62)
 c.bezierCurveTo(-321,32,-302,128+s,-184,90)
 c.quadraticCurveTo(-265,84,-249,60)
 c.bezierCurveTo(-215,20,-141,138,-49,75+t)
 c.quadraticCurveTo(-66,101,-97,105+s);c.quadraticCurveTo(-23,111,14,66)
 c.lineTo(6,87);c.bezierCurveTo(105,21,64,-65,24,-89)
 c.quadraticCurveTo(30,-69,24,-61)
 c.bezierCurveTo(-12,-137,-106,-92,-163,-126-t)
 c.quadraticCurveTo(-154,-104,-120,-94)
 c.bezierCurveTo(-222,-99,-216,-34,-363-s,-116)
 c.quadraticCurveTo(-333,-40,-201,-50)
 c.quadraticCurveTo(-266,-38,-253,-25)
 c.quadraticCurveTo(-334,-5,-384-s,-45)
 c.quadraticCurveTo(-332,2,-303,9)
 c.quadraticCurveTo(-361,11,-412-t,62);ink(c,p[0])
 begin(c,-393,59);c.bezierCurveTo(-292,37,-306,106,-210,91)
 c.bezierCurveTo(-313,81,-245,-3,-161,61)
 c.quadraticCurveTo(-190,28,-219,36)
 c.bezierCurveTo(-141,-5,-86,107,-14,57)
 c.lineTo(-46,90+t);c.bezierCurveTo(17,79,78,28,40,-50)
 c.lineTo(38,-17);c.quadraticCurveTo(7,-105,-105,-85)
 c.lineTo(-68,-66);c.bezierCurveTo(-149,-94,-211,-17,-318-s,-86)
 c.bezierCurveTo(-222,-13,-191,-66,-156,-29)
 c.bezierCurveTo(-211,-40,-278,12,-350,0)
 c.quadraticCurveTo(-319,19,-270,14);c.quadraticCurveTo(-328,34,-393,59);ink(c,p[1])
 begin(c,-313+t,17);c.bezierCurveTo(-214,15,-184,-29,-116,22)
 c.quadraticCurveTo(-167,6,-177,26)
 c.bezierCurveTo(-87,11,-56,106,19,36)
 c.lineTo(6,59);c.quadraticCurveTo(62,17,24,-34)
 c.quadraticCurveTo(15,-13,18,-9);c.quadraticCurveTo(-22,-77,-86,-53)
 c.quadraticCurveTo(-58,-51,-47,-38)
 c.bezierCurveTo(-157,-60,-229,18,-313+t,17);ink(c,p[2])
 begin(c,-172,-16);c.quadraticCurveTo(-78,3,-57,24)
 c.lineTo(-70,8);c.quadraticCurveTo(-19,51,18,15)
 c.lineTo(-2,19);c.quadraticCurveTo(27,-12,-51,-23)
 c.quadraticCurveTo(-31,-11,-32,-7);c.quadraticCurveTo(-80,-24,-172,-16);ink(c,p[3])
 brush(c,p[2],-372-s,74,-139,92,47,5)
 brush(c,p[3],-226,-57,-42,-55,24,4)
 brush(c,p[1],-298,-111,-41,-100,-54-t,12)
 for(let i=0;i<3;i++){
  const X=-30-i*78-t*.47,Y=(i%2?-1:1)*(66+i*16+s*.62)
  brush(c,p[1],X-104,Y+7,X,Y,(i%2?-41:43)+s,16-i)
  brush(c,p[2],X-91,Y+9,X+7,Y,(i%2?-34:36)+s,7)
 }
 brush(c,p[3],-96,56,14,29,42+t,4)
 if(full){
  brush(c,p[1],-364,115,-12,93,114+s,15)
  brush(c,p[2],-279,149,-27,105,75+s,7)
  brush(c,p[3],-67,105,47,47,53,6)
  brush(c,p[1],-60,-158-t,75,-15,-83,16)
  brush(c,p[2],-40,-151-t,71,-29,-74,5)
 }
}
// A hooked crest and a separate white lip. The undercut exposes the stage,
// like the paper left bare between two woodblock colours.
function breaker(c,p,t,full){
 const b=11*sin(t),h=13*cos(t)
 begin(c,-448,55+h)
 c.bezierCurveTo(-354,-84,-111,-174,-9,-55)
 c.bezierCurveTo(54,17,-1,85,-75,42)
 c.bezierCurveTo(-15,126,105,64,77,-31)
 c.bezierCurveTo(31,-209,-287,-200,-448,55+h)
 ink(c,p[0])
 begin(c,-418,17)
 c.bezierCurveTo(-229,-122,-92,-142,-3,-59)
 c.bezierCurveTo(68,7,-8,81,-56,50)
 c.bezierCurveTo(6,113,104,53,65,-47)
 c.bezierCurveTo(21,-195,-301,-183,-418,17);ink(c,p[1])
 begin(c,-375,-9);c.bezierCurveTo(-204,-131,-22,-162,45,-26)
 c.quadraticCurveTo(58,11,37,46);c.bezierCurveTo(116,-86,-81,-182,-278,-98)
 c.lineTo(-245,-96);c.quadraticCurveTo(-313,-77,-375,-9);ink(c,p[2])
 begin(c,56,-45);c.quadraticCurveTo(125,72,-3,102+b)
 c.lineTo(5,91);c.quadraticCurveTo(-51,100+b,-94,46)
 c.bezierCurveTo(-99,21,-78,25,-75,39);c.quadraticCurveTo(-71,51,-50,49)
 c.quadraticCurveTo(-76,22,-55,22);c.quadraticCurveTo(-46,42,-28,37)
 c.bezierCurveTo(-42,19,-18,13,-18,22);c.quadraticCurveTo(-8,42,14,16)
 c.quadraticCurveTo(20,10,14,-6);c.quadraticCurveTo(32,0,31,29)
 c.quadraticCurveTo(40,13,29,-10);c.quadraticCurveTo(53,1,56,35)
 c.quadraticCurveTo(71,1,56,-45);ink(c,p[3])
 brush(c,p[1],-85,51,44,55,49+b,8)
 brush(c,p[2],-52,52,34,43,34+b,6)
 brush(c,p[3],-367,1,-13,-72,-116,4)
 brush(c,p[3],-269,-126,67,-46,-99,6)
 brush(c,p[2],-380,-43,-118,-176,-82+h,7)
 // Swept foam tongues and the backwash under the crest.
 for(let i=0;i<4;i++){
  const X=-118-i*37-b,Y=27-i*23+h
  brush(c,p[2],X,Y,X+42+i*3,Y+7+i*11,38-i*7,11-i*2)
  brush(c,p[3],X,Y+5,X+35+i*3,Y+13+i*11,29-i*7,6-i)
 }
 brush(c,p[3],-215,-118,-87,-94,-18+b,11)
 brush(c,p[3],-162,-111,-56,-78,-13,3)
 if(full){
  brush(c,p[0],-473,15,-18,-139,-162,23)
  brush(c,p[2],-455,-24,-21,-141,-121,9)
  brush(c,p[3],-380,-117,-91,-177,-62,3)
  brush(c,p[3],-415,56,-142,-80,-100,7)
 }
}
function rock(c,p,x,y,w,h,l){
 const u=x+l
 cut(c,p[0],[x-w,y,x-w*.7+l*.4,y+h*.6,u-w*.31,y+h,u+w*.4,y+h*.89,x+w+l*.6,y+h*.4,x+w*.75,y])
 cut(c,p[1],[x-w*.72,y+3,u-w*.3,y+h*.93,u+w*.25,y+h*.84,x+w*.36,y+h*.4,x,y+h*.29,x+w*.33,y+h*.3,x+w*.24,y])
 cut(c,p[2],[u-w*.29,y+h*.95,u+w*.39,y+h*.87,x+l*.62+w*.7,y+h*.48,x+l*.44,y+h*.57])
 cut(c,p[3],[u-w*.33,y+h*.97,u+w*.35,y+h*.9,u,y+h*.87,x+l*.75,y+h*.68])
}
function crystal(c,p,x,y,v,w,k){
 c.save();c.translate(x,y);c.rotate(k)
 cut(c,p[0],[0,0,-w,v*.65,0,v,w,v*.81,w*.72,v*.18])
 cut(c,p[1],[0,4,-w+2,v*.65,0,v-4,w*.34,v*.72])
 cut(c,p[2],[0,v-3,w*.95,v*.8,w*.43,v*.31,-w*.82,v*.65,w*.12,v*.67])
 cut(c,p[3],[-w*.83,v*.64,0,v,w*.5,v*.9,0,v*.92])
 cut(c,p[3],[0,4,w*.23,v*.61,w*.41,v*.36]);c.restore()
}
function leaves(c,p,x,y,t,s){
 c.save();c.translate(x,y);c.rotate(t);c.scale(s,s)
 begin(c,0,0);c.bezierCurveTo(-13,28,-53,30,-79,-11)
 c.quadraticCurveTo(-64,-3,-32,-9);c.quadraticCurveTo(-10,-11,0,0);ink(c,p[1])
 brush(c,p[2],-75,-10,0,0,19,14)
 brush(c,p[3],-84,-13,15,-6,16,2.6);c.restore()
}
function fan(c,p,t,full){
 const n=full?5:3
 for(let j=0;j<n;j++){
  c.save();c.rotate((j-(n-1)/2)*.28+.12*sin(t))
  c.translate(-65-j*12,-6);c.rotate(.3-.05*j)
  cut(c,p[0],[-43,-58,38,-54,42,50,-43,59])
  cut(c,p[3],[-38,-53,34,-50,38,45,-39,54])
  const col=j%2?p[0]:p[1]
  cut(c,col,[0,28,19,1,0,-25,-17,1])
  cut(c,col,[26,-29,30,-38,25,-43,21,-39])
  c.restore()
 }
}
function silk(c,p,t,s){
 const b=26*sin(t)
 begin(c,-455,68+b);c.bezierCurveTo(-379,234,-275,-61,-166,89)
 c.bezierCurveTo(-60,245,36,88,40,-16)
 c.bezierCurveTo(4,22,-60,128,-168,8)
 c.bezierCurveTo(-253,-82,-377,157,-455,68+b);ink(c,p[0])
 begin(c,-450,73+b);c.bezierCurveTo(-361,212,-276,-57,-165,82)
 c.bezierCurveTo(-95,172,14,148,36,2)
 c.bezierCurveTo(-88,203,-106,-37,-226,6)
 c.quadraticCurveTo(-384,116,-450,73+b);ink(c,p[1])
 brush(c,p[2],-447,77+b,-312,89,80,7)
 brush(c,p[2],-169,83,33,30,126,8)
 brush(c,p[3],-157,82,27,46,109,3)
 brush(c,p[2],-367,-9,-56,65,126,9)
 if(s)brush(c,'#57e5d9',-389,156,-100,-48,-212,19)
}
// Fourteen separate visual actions. Ground-driven moves use the foot plane,
// whereas launched shots leave only a short recoil at the muzzle.
// Finishers are painted in the same space as the body. The arcs open before
// contact, then break into short independent shapes on the follow-through.
function seedPetal(c,p,x,y,angle,size,two){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(size,size*(two?.56:1))
 begin(c,0,0);c.bezierCurveTo(22,35,50,22,53,9);c.lineTo(46,5)
 c.quadraticCurveTo(66,1,49,-10);c.quadraticCurveTo(25,-24,0,0);ink(c,p[1])
 begin(c,0,0);c.bezierCurveTo(28,17,37,13,53,9);c.lineTo(47,6)
 c.quadraticCurveTo(19,4,0,0);ink(c,p[3])
 brush(c,p[2],8,0,52,-6,-7,6)
 c.restore()
}
function castMetal(c,x,y,r,a,p,side){
 c.save();c.translate(x,y);c.rotate(a);c.scale(r,r*(side?.52:1))
 c.lineJoin='round'
 for(let j=0;j<3;j++){
  c.lineWidth=[14,10,5][j];c.strokeStyle=[p[0],p[1],p[2]][j]
  begin(c,-10,-10);c.lineTo(10,-10);c.bezierCurveTo(27,-10,27,10,10,10)
  c.lineTo(-10,10);c.bezierCurveTo(-27,10,-27,-10,-10,-10);c.stroke()
 }
 brush(c,p[3],-21,2,14,9,9,4)
 c.restore()
}
function motif(c,id,p,d,t,x,y,base,last,scale){
 if(!last&&id!==2)return
 const phase=unit((d+10)/22),u=1-(1-phase)**2
 const z=sin(.53*t),acc=1-ease((d-2)/12)
 c.save();c.globalAlpha*=.9*acc
 if(id===2){
  c.translate(x-41,base+12);c.scale(last?1:.76,last?1:.76)
  for(const side of [-1,1]){
    c.save();c.scale(side,1)
    const tail=side<0?524:385,top=side<0?303:262
    const gap=max(0,d+1)*7
    brush(c,p[1],5,0,tail,top-51,-191,27)
    brush(c,p[2],12,0,tail+46,top-61,-177,13)
    brush(c,p[3],18,6,tail-21,top-88,-161,6)
    for(let j=0;j<15;j++){
      const v=(j+u+.15)*.065
      const a=v*1.52,X=tail*(1-cos(a)),Y=top*sin(a)-54*v+v*v*21
      const spin=(j%2?1:-1)*gap*.01
      castMetal(c,X+(j>=9?gap:0),Y+(j>=9?gap*.46:0),.76+.72*v,1.57-a*1.11+spin,p,j%2)
    }
    for(let j=0;j<8;j++){
      const a=.16*j+.24,r=185+59*sin(j*35)
      chip(c,j%2?p[2]:p[3],u*r*sin(a),u*r*cos(a),sin(a)*49,cos(a)*75,.052)
    }
    c.restore()
  }
 }else if(id===6){
  // The gaps between prayer beads follow the downward weight of the palm.
  c.translate(32,max(183,base+135));c.scale(1,.89);c.rotate(-.12+.42*phase)
  const r=142+90*u
  for(let side of [1,-1]){
    c.save();c.scale(side,side)
    brush(c,p[0],-r,44,r,-21,1.44*r,38)
    brush(c,p[1],-r,31,r,-18,1.43*r,28)
    brush(c,p[2],-r,29,r,-16,1.39*r,15)
    brush(c,p[3],-r-11,58,r+27,-27,r*1.65,4)
    brush(c,p[2],-r+21,51,r-64,-21,r*1.29,6);c.restore()
  }
  for(let j=0;j<18;j++){
    const a=j*PI/9-u*.53,r1=r*1.17+sin(3*a+z)*16
    c.save();c.translate(cos(a)*r1,sin(a)*r1);c.rotate(a)
    const v=12+4*cos(a)
    c.fillStyle=p[0];c.beginPath();c.arc(0,0,v+2,0,2*PI);c.fill()
    c.fillStyle=p[2];c.beginPath();c.arc(2,1,v-1,0,2*PI);c.fill()
    brush(c,p[3],-1,v-2,v-2,-5,7,6)
    chip(c,p[3],v+9,0,24+24*sin(j*1.5),0,.06)
    c.restore()
  }
 }else if(id===4){
  c.translate(x+39,base+185)
  for(let j=0;j<7;j++){
    c.save();c.rotate(j*2*PI/7+.13*phase)
    const len=(178+96*u+43*sin(j*13))*(sin(j*2*PI/7+.13*phase)<-.44?.61:1)
    brush(c,p[0],-9,1,len,-10,6,15)
    chip(c,p[2],4,0,len,0,.031)
    chip(c,p[3],21,0,len-14,0,.013)
    for(const s of [1,-1]){
      chip(c,p[2],len*.69,0,len*.18,s*56,.09)
      chip(c,p[3],len*.53,0,len*.13,s*45,.057)
    }
    c.restore()
  }
 }else if(id===5){
   c.translate(x-45,y+23)
   for(const s of [-1,1]){
    c.save();c.rotate(s*(.38+.22*u))
    const end=165+122*u
    brush(c,p[0],-502,91,end,-42,39,67)
    brush(c,p[1],-481,88,end,-42,36,45)
    brush(c,p[2],-524,86,end+41,-48,34,20)
    brush(c,p[3],-439,68,end+82,-57,24,6)
    brush(c,p[2],-341,101,end,0,12,7)
    for(let j=0;j<7;j++){
      const X=-375+j*106+u*60,Y=84-j*14+26*sin(j*4+u)
      cut(c,p[j%2?1:2],[X-38,Y-13,X+10,Y+13,X+62,Y+6,X+9,Y+4])
    }
    c.restore()
   }
 }else if(id===11){
  c.translate(x-123,y+18);c.rotate(u*1.12-.44)
  for(let j=0;j<3;j++){
    c.save();c.rotate(2*j*PI/3)
    const w=264+60*u
    brush(c,p[0],-w,116,w*.55,-8,-394,57)
    brush(c,p[1],-w,116,w*.55,-8,-390,46)
    brush(c,p[2],-w,116,w*.55,-8,-383,23)
    brush(c,p[3],-w+16,92,w*.51,-8,-372,10)
    brush(c,p[2],-w-7,96,w*.66,-51,-437,8)
    for(let i=0;i<6;i++){
      const X=-w+26+i*20,Y=35-67*i+24*sin(i+t*.3)
      chip(c,p[i%2?3:2],X,Y,21+i*3,-39,.145)
    }
    c.restore()
  }
 }else if(id===12){
  c.translate(x-38,y)
  for(const s of [-1,1]){
   c.save();c.scale(1,s)
   brush(c,p[0],-381,24,196,82+38*u,-81,86)
   brush(c,p[1],-418,72,231,132,-95,66)
   brush(c,p[2],-422,87,268,136,-96,37)
   brush(c,p[3],-392,93,259,155,-94,14)
   for(let j=0;j<14;j++){
     const a=sin(j*4.351),X=137+135*u+89*a-(j%4)*35,Y=88+37*cos(j*4)+8*j
     const size=j%3===0?16:5+(a+1)*3
     c.save();c.translate(X,Y);c.rotate(.39+.47*a)
     begin(c,-51,0);c.bezierCurveTo(0,0,5,size,15,0);c.quadraticCurveTo(18,-size,-51,0);ink(c,j%2?p[3]:p[2]);c.restore()
   }
   c.restore()
  }
 }else if(id===13||id===9||id===15){
   const rose=id===13,silk=id===15
   c.translate(x-(silk?53:89),silk?178:y+28)
   c.rotate(u*(silk?-.8:.44))
   for(let j=0;j<14;j++){
     const a=j*2.399+.12*phase,r=164+68*u+sin(j*435)*54
     seedPetal(c,p,cos(a)*r,sin(a)*r*.86,a+(rose?.38:silk?1.75:1.5)+z*.14,.43+.7*(1+sin(j*11))*.5,!!(j%2))
   }
   if(silk){
     for(let j=0;j<7;j++){
       c.save();c.rotate(j*2*PI/7)
       brush(c,p[0],29,-29,227,54,79,56)
       brush(c,p[1],43,-37,231,54,79,44)
       brush(c,p[2],68,-22,245,73,78,11)
       brush(c,p[3],70,-19,239,73,73,4)
       c.restore()
     }
   }else if(rose){
     for(let j=-1;j<2;j++){
       const y=j*107
       chip(c,p[0],-444,y,830,-y*1.76,.019)
       chip(c,p[2],-436,y,836,-y*1.76,.012)
       chip(c,p[3],-430,y,810,-y*1.76,.004)
     }
   }
 }else if(id===14){
  c.translate(x-4,base+8)
  for(let side of [-1,1]){
    c.save();c.scale(side,1)
    for(let j=0;j<7;j++){
     const X=481-45*j,Y=(121+231*u)-27*j
     brush(c,p[0],12,22,X,Y,-91,36)
     brush(c,p[1],18,22,X,Y,-87,24)
     brush(c,p[2],69,17,X,Y,-73,11)
     brush(c,p[3],108,16,X,Y,-61,4)
    }
    c.restore()
  }
 }
 c.restore()
}
function trade(c,id,p,t,d,full,last,x,y,base,scale,j){
 const u=unit((d+5)/12),b=sin(t)*12
 if(full)motif(c,id,p,d,t,x,y,base,last,scale)
 if(id===2){
  c.translate(last?x-38:x*.45,base)
  for(let i=-2;i<3;i++){
   const h=(i===0?203:i===1?148:i===-1?121:64)*scale
   rock(c,p,i*48,-1,33,h,(i*49+21)*(.8+u*.3))
   chip(c,i%2?p[2]:p[1],i*83,h+20*u,24*i+8,46*u+19,.2)
  }
  brush(c,p[3],-287,4,288,8,45+b,11);return
 }
 if(id===6&&y<100){
  c.translate(x-45,base)
  for(let i=-2;i<=2;i++){
   const X=i*61+30,Y=(i%2?163:98)+u*36
   chip(c,p[1],6,6,X,Y,.14)
   chip(c,p[3],8,10,X*.86,Y*.91,.043)
   rock(c,p,X*1.4,0,34,Y*.42,26*i)
  }
  return
 }
 if(id===4){
  c.translate(x-44,base);c.scale(scale,scale)
  const n=full?5:3
  for(let l=0;l<n;l++){
   let i=l-(n-1)/2
   crystal(c,p,i*22,0,(i===0?351:abs(i)===1?264:173)+b,37-abs(i)*5,-.31*i-.19)
  }
  for(let i=0;i<3;i++)crystal(c,p,-129+i*116,166+i*54+u*47,38+i*7,9,-t*.6+i)
  return
 }
 if(id===14){
  c.translate(x-31,base+113);c.scale(scale,scale)
  for(let i=0;i<4;i++){
   brush(c,p[0],-394-i*27,98+i*21+b,87-i*12,-43+i*66,-187,32-i*3)
   brush(c,p[2],-375-i*29,83+i*22+b,84-i*12,-42+i*66,-176,12-i*2)
   brush(c,p[3],-222-i*16,-1+i*20,82-i*12,-42+i*66,-123,4)
  }
  return
 }
 c.translate(x,y);c.scale(scale,scale)
 switch(id){
 case 3: // Broken sound front with a syncopated equalizer
  c.rotate(j%2?.13:-.13)
  for(let i=0;i<3;i++){
   const a=25-i*67+u*47,h=177-i*26
   brush(c,p[i+1],a-122,-h,a-123,h,-169,23-i*6)
   brush(c,p[3],a-78,-h*.84,a-73,h*.81,-98,4)
  }
  for(let i=-5;i<=5;i++){
   let s=12+37*(.5+.5*sin(t*2+i*2.5)),X=-281+i*16
   cut(c,i%2?p[1]:p[2],[X,-s,X+11,-s,X+14,s,X+3,s])
  }
  break
 case 5: // Stunt double, exit wound and displaced shadow
  c.rotate(j%2?-.28:.27)
  cut(c,p[0],[-477,64,-207,34,-278,67,19,18,-24,-19,71,-10,-227,-74,-180,-40,-423,-42,-112,4])
  brush(c,p[1],-401,116,53,-58,74,39)
  brush(c,p[2],-433,-123,41,72,-61,28)
  brush(c,p[3],-308,-99,41,72,-58,6)
  cut(c,p[2],[-297,33,-95,11,-225,11,-35,-26,-68,-3,85,4]);break
 case 6: // Radiating folds from a short palm strike
  for(let i=-3;i<=3;i++){
   c.save();c.rotate(i*.29)
   const r=102+52*cos(i*4.2)+17*u
   cut(c,p[0],[-246,-15,-20,-22,r,0,-16,19,-137,18,-81,0])
   chip(c,i%2?p[1]:p[2],-145,3,r+146,0,.049)
   chip(c,p[3],-91,0,r+84,1,.014);c.restore()
  }
  brush(c,p[2],-74,-149,-56,170,-165-b,10);break
 case 7:
  c.rotate(j%2?.1:-.2)
  for(let i=0;i<2;i++){
   const z=i?1:-1;c.save();c.scale(1,z);c.translate(i*-51,0)
   cut(c,p[0],[-427,114,-227,30,-252,82,-61,-9,-111,74,49,-1,-139,41,-83,-56,-232,49,-201,-13])
   cut(c,p[2],[-402,104,-218,26,-244,71,-64,-15,-100,62,60,-4,-120,45,-78,-37,-226,54,-206,0])
   cut(c,p[3],[-251,30,-234,65,-70,-21,-106,52,40,5,-112,43,-83,-28,-227,59]);c.restore()
  }
  brush(c,p[1],-431,-45,98,19,51,7);break
 case 8:
  c.rotate(last?-.33:.37+j%2*.6);c.translate(4,-19)
  for(let i=-1;i<2;i++){
   const X=-321+abs(i)*92
   brush(c,p[0],X,-87+i*66,70,i*19,69,42)
   brush(c,p[1],X+24,-66+i*66,56,i*19,71,28)
   brush(c,p[2],X+46,-48+i*66,55,i*19,67,12)
   brush(c,p[3],X+109,-24+i*50,55,i*19,53,4)
  }
  break
 case 9:
  for(let i=-2;i<=2;i++){
   c.save();c.rotate(i*.24+b*.004)
   brush(c,p[1],-347,-74,48,3,66,8)
   leaves(c,p,-36-45*abs(i),2+t%2,i*.23,1)
   chip(c,p[3],-96,4,202,0,.017);c.restore()
  }
  break
 case 10:
  brush(c,p[1],-367,63,55,0,-195,33)
  brush(c,p[2],-361,80,29,28,-183,13)
  c.translate(26,46);fan(c,p,t,full);break
 case 11:
  c.rotate(j%2?-.22:.19)
  for(let i=0;i<3;i++){
   const h=55+i*41+b
   brush(c,p[i],-444+i*21,h,62-i*4,19,-h*2,34-7*i)
   brush(c,p[3],-378,h*.49,63-i*4,21,-h*1.73,5)
  }
  brush(c,p[2],-291,-85,46,-12,222,22);break
 case 12:
  c.rotate(j%2?.07:-.05)
  begin(c,-336,53)
  c.quadraticCurveTo(-241,113,-17,48)
  c.lineTo(22,86);c.lineTo(8,42)
  c.quadraticCurveTo(85,41,129,12)
  c.lineTo(85,8);c.lineTo(148,-3);c.lineTo(41,-27)
  c.quadraticCurveTo(80,-48,85,-84)
  c.quadraticCurveTo(-55,-14,-167,-66)
  c.quadraticCurveTo(-132,-22,-30,-13)
  c.lineTo(-127,18);c.quadraticCurveTo(-219,66,-336,53);ink(c,p[0])
  for(let i=-1;i<=1;i++){
   brush(c,p[1],-311,i*62,131,-i*10,42*i+b,34)
   brush(c,p[2],-327,i*60,137,-i*12,43*i+b,19)
   brush(c,p[3],-277,i*56,126,-i*11,40*i+b,8)
   brush(c,p[3],-206,i*43,138,-i*11,41*i+b,3)
  }
  brush(c,p[3],-118,77,37,43,55,12)
  brush(c,p[2],-78,-112,81,-53,-39,9)
  break
 case 13:
  c.rotate(.02+(.5-j%2)*.17)
  for(let i=-1;i<2;i++){
   chip(c,p[1],-422,i*91,520,-i*103,.023)
   chip(c,p[3],-345,i*76,469,-i*89,.006)
  }
  for(let i=0;i<4;i++)leaves(c,p,-225+66*i,58*sin(i*4+t),i*.9+t*.28,.69)
  break
 case 15:
  if(j%2)c.scale(1,-1)
  silk(c,p,t,full)
 }
}
// Short crossing strokes occupy the outer edge of the sprite only. Leave
// the opponent, weapon tip and both faces free for the actual hit spark.
function foreground(c,id,p,base,t,phase,R,full,angle,low){
 const x=-132-58*phase,b=sin(t)*14
 if(id===1){
  feather(c,p,x,152+phase*167+b,.74-t*.11,.9)
  feather(c,p,x-92,68+95*phase-b,-.68+t*.17,.53)
  if(full)feather(c,p,-88,296+phase*78,1.91-t*.14,.74)
 }else if(id===0){
  brush(c,p[1],x-129,103+b,x+41,42+89*phase,-76,27)
  brush(c,p[2],x-114,89+b,x+35,48+85*phase,-60,12)
  brush(c,p[3],x-52,51+b,x+31,53+82*phase,-40,4)
 }else if(id===9||id===13){
  leaves(c,p,x-54,207+b,t*.41,.83)
  leaves(c,p,x-99,138-b,-t*.3,.56)
 }
 if(!low&&base>-90&&(id===0||id===1||id===5||id===7||id===11||id===15)){
  const end=full?125:77
  brush(c,p[1],x-85,66+b,end,15,-64,15*R)
  brush(c,p[2],x-63,46+b,end,15,-46,9*R)
  brush(c,p[3],x-26,35+b,end,15,-36,3*R)
 }
 if(id===2||id===6||id===14){
   brush(c,p[2],-188,base+22,205,base+7,-18,10)
   brush(c,p[3],-100,base+10,238,base+14,7,4)
   return
 }
 if(id===4||id===10||id===9||id===13)return
 for(let i=0;i<(full?4:2);i++){
  const y=53+i*39+phase*(i%2?68:-15)+b
  const X=x-12-i%3*66+35*sin(i*2.7+t*.35)
  const k=i%2?38:64
  chip(c,i%2?p[3]:p[2],X,y,-k,angle*21-4*i,.06)
 }
}
// A normal's ink follows the measured striking hand or foot. The brighter
// outside edge leads the motion, the loose end peels away on the recovery.
function accent(c,id,p,m,h,d,x,y,t){
 const step=m.stroke,heavy=step===2||step===4||h.heavy
 const foot=m.key==='kick',short=m.branch==='inside'
 const lift=step===2&&![3,11].includes(id),q=unit((d+4)/9)
 const tip=unit((d+4)/4),L=short?.61:heavy?1:foot?.89:.78
 const angle=lift?(id===2||id===4||id===8?.91:.53):h.low?-.22:step===4?.42:step===1?-.16:foot?.09:.015
 const twist=lift?-1:step===1||step===4?-1:1
 const recoil=min(0,d)*13+max(0,d)*2.9
 c.translate(x+recoil*cos(angle),y+recoil*sin(angle))
 c.rotate(angle+twist*(q-.51)*(lift?.43:.17))
 c.scale(L*(.63+.37*tip),L*twist)
 function ribbon(bow,len,w,shift=0){
   brush(c,p[0],-len-8,shift,-1,1,bow,w+8)
   brush(c,p[1],-len,shift+2,9,1,bow,w)
   brush(c,p[2],-len*.87,shift+bow*.29,14,2,bow*.69,w*.51)
   brush(c,p[3],-len*.63,shift+bow*.51,17,1,bow*.39,w*.22)
 }
 if(id===0){
   ribbon(58,188,29,-8)
   const a=sin(t*3)*16
   for(let j=0;j<4;j++){
     const bx=-34-j*37,by=18+sin(j+q)*22
     brush(c,p[1],bx-51-q*35,by+j*8+a,bx+9,by-11,-31+j*6,18-j*3)
     brush(c,p[2],bx-46,by+8+a*.5,bx,by-9,-19,8-j)
     chip(c,p[3],bx-28,by+37+j*5,-27-q*27,12+a,.05)
   }
 }else if(id===1){
   ribbon(95,233,30,-62)
   brush(c,p[2],-164,-13,-34,20,65,8)
   brush(c,p[3],-204,-20,-42,34,37,4)
   for(let j=0;j<3;j++){
     const a=-94-45*j-15*q,b=31-8*j+q*45
     brush(c,p[3],a-33,b+7,a,b,23,7)
     c.beginPath();c.arc(a-16,b+22,3+j,0,2*PI);c.fillStyle=p[2];c.fill()
   }
 }else if(id===2){
   ribbon(13,220,32,6)
   for(let j=0;j<5;j++){
     c.save();c.translate(-56-j*32-15*q,28+13*sin(j*.92+q*3))
     c.rotate(.24*cos(j-.92+q*3));c.scale(1,j%2?.39:1)
     for(let k=0;k<2;k++){
       c.lineWidth=k?4:10;c.strokeStyle=k?p[2]:p[0]
       begin(c,-10,-7);c.lineTo(9,-7);c.bezierCurveTo(22,-7,22,7,9,7)
       c.lineTo(-10,7);c.bezierCurveTo(-22,7,-22,-7,-10,-7);c.stroke()
     }
     c.restore()
   }
 }else if(id===3){
   for(let j=0;j<3;j++){
     const a=-18-j*35+q*24,r=43+11*j
     brush(c,p[j%2+1],a,-r,a,r,-38,11-j)
     brush(c,p[3],a+3,-r+7,a+3,r-3,-38,3)
   }
   for(let j=0;j<6;j++){
     const a=-85-17*j,b=22+sin(j*1.8-t*3)*15
     cut(c,p[j%2+1],[a,23,a-9,23,a-9,23+b,a,23+b])
   }
 }else if(id===4){
   ribbon(22,175,18,19)
   for(let j=0;j<4;j++)crystal(c,p,-49-j*47-q*20,13+j*3,53+31*abs(sin(j+q)),9-j*.7,-1.21-j*.06-.3*q)
 }else if(id===5){
   ribbon(104,263,26,-48)
   for(let j=0;j<3;j++){
     const a=38+18*j
     brush(c,p[j===1?2:1],-215,2+j*19,-7,5+j*9,a,7-j)
   }
 }else if(id===6){
   ribbon(38,172,32,-4)
   for(let j=0;j<5;j++){
     const a=-65-j*36,b=19+38*abs(sin(j*2+q))+12*q
     rock(c,p,a,b,7+j,7+14*abs(cos(j+q)),6)
     chip(c,p[3],a,b+21,-39,-7,.042)
   }
 }else if(id===7){
   let a=7*sin(7*t)
   for(let k=0;k<3;k++){
     let b=k*2.5
     cut(c,p[k+1],[-224,55+a,-117,8+b,-121,40-b,20,3,-148,72-b,-132,37+b])
   }
   chip(c,p[3],-153,5,163,-9,.035)
   chip(c,p[2],-157,62,-68,13,.066)
 }else if(id===8){
   ribbon(48,152,29,-21)
   for(let j=0;j<3;j++){
     const b=31+15*j
     brush(c,p[j+1],-209,64+j*9,-25,b-20,-32,10-j*3)
   }
 }else if(id===9){
   for(let j=0;j<3;j++){
     const a=-73-j*53-q*27,b=24+16*sin(j*.93+q*4)
     leaves(c,p,a,b,q-.39+j*.15,.62-j*.09)
   }
   chip(c,p[2],-240,31,257,-30,.023)
   chip(c,p[3],-161,20,183,-19,.012)
 }else if(id===10){
   ribbon(27,202,17,-14)
   for(let j=0;j<3;j++){
     c.save();c.translate(-65-44*j,42+14*sin(j*1.3+3*q));c.rotate(.5-j*.7+1.6*q)
     c.scale(.28+.72*abs(cos(q*5+j)),1)
     cut(c,p[0],[-14,-20,14,-20,14,20,-14,20])
     cut(c,p[3],[-11,-17,11,-17,11,17,-11,17])
     cut(c,p[1],[-6,0,0,-11,6,0,0,11]);c.restore()
   }
 }else if(id===11){
   for(let j=0;j<3;j++){
     const b=63+27*j
     brush(c,p[j+1],-240,-61,19,3,b,16-j*4)
     brush(c,p[3],-165,-9+12*j,10,0,b*.56,4)
   }
 }else if(id===12){
   ribbon(21,243,34,-4)
   for(let j=0;j<4;j++){
     const a=-45-38*j-q*47,b=14+17*sin(j*1.7+3*q)+q*43
     brush(c,p[2],a-68,b+11,a,b,12,12)
     brush(c,p[3],a-49,b+12,a+3,b,6,4)
   }
 }else if(id===13){
   chip(c,p[1],-318,-6,357,9,.039)
   chip(c,p[3],-298,-7,339,10,.013)
   chip(c,p[2],-221,11,182,-4,.018)
   for(let j=0;j<3;j++){
     c.save();c.translate(-83-j*54-45*q,12+35*q+17*sin(2*j+q*3));c.rotate(j*1.6+q)
     begin(c,-17,-1);c.bezierCurveTo(-9,-14,6,-13,20,-7)
     c.lineTo(13,-1);c.lineTo(18,3);c.quadraticCurveTo(-7,15,-17,-1);ink(c,p[1])
     brush(c,p[2],-14,-1,19,-7,-6,5);c.restore()
   }
 }else if(id===14){
   ribbon(81,220,23,-32)
   for(let j=0;j<3;j++){
     const a=-74-51*j-q*36,b=56-9*j+sin(q*6-j)*16
     feather(c,p,a,b,.03+j*.15+q*.28,.73-.14*j)
   }
 }else{
   c.save();c.translate(8,0);c.scale(.54,.49)
   silk(c,p,t*1.6,false);c.restore()
   brush(c,p[2],-229,52,-61,21,42,5)
 }
}
function trail(c,f,a,o,m,j,d,weight,tier){
 const id=f.id,p=pigments[id],h=m.strikes[j]
 const full=tier>1,last=j===m.strikes.length-1
 const normal=tier===0
 const t=f.t*16.5
 const base=a.y-(o.ground||a.y)
 const u=unit((d+5)/14)
 const list=contacts[+full][id]
 const target=tier&&!m.branch&&!m.apex&&list.length===m.strikes.length?list[j]:null
 const span=(a.dir===a.face?a.w-a.ox:a.ox)
 const x=target?target[0]:max(58,min((h.reach||192)-46,span||166))
 const y=target?target[1]:max(37,min(a.h-9,h.height||171))
 const low=y<104||h.low
 const slam=h.fall&&(y<125||h.pose===17)
 const lift=h.lift||y>270
 const angle=slam?-.73:lift?.86:low?-.15:j%2?.19:-.09
 const k=(tier===3?1.09:full?last?1.02:.88:last?.83:.71)
 const size=k*(.68+.32*weight)
 const swell=(.5+.5*weight)*(1+.026*sin(t))
 const sweep=18*min(.9,d/5)
 c.save()
 c.globalAlpha*=weight*(normal?.8:1)
 if(o.front){
  if(!normal)foreground(c,id,p,base,t,u,size,full,angle,low)
 }else if(normal&&o.tip){
  accent(c,id,p,m,h,d,o.tip[0],o.tip[1],t)
 }else if(normal){
  const a=h.low?-.14:h.lift?.81:m.key==='kick'?.15:-.02
  c.translate(x+sweep,y);c.rotate(a)
  const r=h.heavy||m.chain===3?1:.67
  c.scale(r,r)
  brush(c,p[1],-174,-48,29,3,64,17*swell)
  brush(c,p[3],-122,-35,30,7,47,7*swell)
  if(h.heavy)brush(c,p[2],-143,31,32,3,44,6)
 }else if(id===0){
  c.save()
  c.translate(x+sweep*cos(angle),y+sweep*sin(angle));c.rotate(angle+.15*(u-.33))
  c.scale(size,swell*size)
  furnace(c,p,d,t,full||lift);ignition(c,p,t,full||lift)
  c.restore()
  if(lift||full){
   const b=sin(t)*27
   brush(c,p[0],-221,14,192,312+b,-251,58)
   brush(c,p[1],-221,14,182,281+b,-235,43)
   brush(c,p[2],-149,7,193,307+b,-192,18)
   brush(c,p[3],-64,17,162,237+b,-127,6)
   brush(c,p[1],-173,69,103,311+b,-213,11)
   edgeInk(c,p,false,u,t,last)
  }
 }else if(id===1){
  c.save()
  c.translate(x+sweep,y+7)
  c.rotate((low?.06:slam?-.4:lift?.32:-.06)+(u-.4)*.42)
  c.scale(size*(full?1.17:1.08),size*swell*(low?-1:1))
  breaker(c,p,t,full||lift);crests(c,p,t,full||lift);c.restore()
  if(!low){
    const X=-77+23*sin(t*.6)
    brush(c,p[0],X-201,112,X+114,363,198,34)
    brush(c,p[1],X-201,106,X+102,359,187,25)
    brush(c,p[2],X-192,115,X+83,357,166,10)
    brush(c,p[3],X-178,97,X+109,364,153,5)
    edgeInk(c,p,true,u,t,last)
  }
  for(let i=0;i<(full?4:2);i++)feather(c,p,-123-i*27,238-i*37+u*109,.24+i*.26+.15*cos(t),1.41-i*.19)
 }else trade(c,id,p,t,d,full,last,x+sweep,y,base,size,j)
 if(!o.front&&tier===3){
  for(let i=0;i<3;i++){
   const b=i*47+sin(t)*13
   brush(c,p[i],-511+b,98-b,-23,308+b,142-b,23-i*7)
  }
 }
 c.restore()
}
function specialFX(ctx,f,q,a,opts){
 if(!f||!a||!f.attack||!f.attack.m)return
 const act=f.attack,m=act.m,hits=m.strikes
 if(!hits||!hits.length||!pigments[f.id])return
 const tier=m.apex?3:m.key==='super'?2:m.key==='skill'?1:0
 if(opts.front&&!tier)return
 const frame=f.t*60-(act.delay||0)
 let first=-1,second=-1,A=0,B=0
 // Adjacent strokes may overlap, but the outgoing drawing always loses
 // weight before the next one moves across the same screen space.
 for(let j=0;j<hits.length;j++){
  const d=frame-hits[j].at,end=j===hits.length-1
  const wind=tier?j?min(5,(hits[j].at-hits[j-1].at)*.83):tier>1?12:7:3.5
  const leave=tier?end?tier>1?14:10:min(7,(hits[j+1].at-hits[j].at)*1.05):opts.tip&&hits[j].heavy?6:4
  if(d<=-wind||d>=leave)continue
  const w=ease(1+d/wind)*ease((leave-d)/(leave*.81))
  if(w>A){second=first;B=A;first=j;A=w}
  else if(w>B){second=j;B=w}
 }
 const vanish=first<0||A<.02
 if(vanish&&!(f.id===1&&!opts.front&&tier>=2&&hits[hits.length-1].at-frame<27))return
 const face=a.face||f.face||1
 ctx.save();ctx.translate(a.x,a.y);ctx.scale(face,-1)
 if(f.id===1&&!opts.front&&tier>=2){
  const remain=hits[hits.length-1].at-frame
  if(remain<27)spirit(ctx,ease((27-remain)/14)*ease((13+remain)/11),f.t*7.2)
 }
 if(vanish){ctx.restore();return}
 const a2=B*ease(1.55*B/(A+.0001)-.43)
 if(second>=0&&a2>.04&&!opts.front&&tier&&second<first)
  trail(ctx,f,a,opts,m,second,frame-hits[second].at,a2,tier)
 trail(ctx,f,a,opts,m,first,frame-hits[first].at,A,tier)
 if(second>first&&a2>.04&&!opts.front&&tier)
  trail(ctx,f,a,opts,m,second,frame-hits[second].at,a2,tier)
 ctx.restore()
}
module.exports={specialFX,contactInk,reflect}
// The leading white line flows around the moving wave. Lobed tips are
// attached to its tangent so the foam never reverses at the wrap.
function crests(c,p,t,full){
 const salt='#fcfff2',blue='#0b4668',ice='#b8fbf7'
 for(let j=0;j<3;j++){
   const y=14*sin(t*.8+j*2.4)
   const X=-394+50*j
   brush(c,j===1?salt:blue,X,33-j*20+y,-12+j*24,-84-j*4,-122+y*.3,2.6+j)
   brush(c,j===2?salt:ice,X+64,-41-j*15+y,-92+j*25,-124,-51+y,1.2+j*.8)
 }
 for(let j=0;j<(full?5:3);j++){
   let x=-291+54*j+7*cos(t+j*1.15),z=(x+142)/166
   let yaw=-z*.59
   c.save();c.translate(x,-150+47*z*z+6*sin(t+j*.82));c.rotate(yaw)
   const k=.68+.28*cos(t*.82-j)
   c.scale(k,k)
   begin(c,-52,13)
   c.bezierCurveTo(-4,7,11,-15,17,-30);c.quadraticCurveTo(20,-37,13,-39)
   c.quadraticCurveTo(30,-40,27,-26);c.quadraticCurveTo(50,-41,38,-52)
   c.bezierCurveTo(58,-51,56,-29,43,-22)
   c.bezierCurveTo(64,-31,67,-24,65,-18);c.bezierCurveTo(55,-29,47,3,8,8)
   c.lineTo(24,0);c.quadraticCurveTo(-12,15,-52,13);ink(c,salt)
   brush(c,ice,-24,12,46,-39,14,5)
   brush(c,p[1],-33,13,18,-18,9,3)
   c.restore()
 }
 const z=sin(t*.5)*5
 brush(c,salt,-149,-159,62,-20,-77+z,5)
 brush(c,ice,-96,-131,34,-41,-54+z,3)
 brush(c,salt,-87,-138,54,-47,-39-z,2)
 brush(c,p[1],13,44,46,-16,25+z,4)
 for(let j=0;j<(full?35:19);j++){
   const u=(t*.081+j*.618)%1,arc=(.15+u*1.84)*PI
   const g=14+14*cos(j*7.61),rad=1+g*.013
   let x=-134+227*rad*cos(arc),y=-39+116*rad*sin(arc)
   if(y>45&&x<-105)y-=200
   const length=3+g*.48
   brush(c,j%3?salt:p[2],x,y,x-length*sin(arc),y+length*.68*cos(arc),.35*length,1+3*(j%5)/4)
 }
}
function ignition(c,p,t,full){
 for(let j=0;j<(full?36:18);j++){
  const a=j*2.399,age=(j*.618+t*.102)%1,heat=1-age
  const x=10-age*(280+135*cos(a)),y=sin(a)*(82+94*age)+41*age*age
  const dy=14*cos(a*2.1)-6,dx=10+27*heat
  if(j%4===0)brush(c,p[1],x-34,y+dy,x+dx,y,17*sin(a),9*heat+2)
  chip(c,j%3?p[2]:p[3],x,y,dx,y*.06-dy,.035+.05*heat)
 }
 brush(c,'#fffedc',-226,36,38,3,-26+6*sin(t),3.2)
 brush(c,'#ff8a21',-273,-46,-66,50,-64+4*cos(t),4.4)
 brush(c,'#ffc235',-167,-92,42,-39,-53,2.8)
}
function spirit(c,w,t){
 // Eight independent wing primaries, two layers of coverts, a neck in
 // counter-motion and long trailing plumes, all seen behind the fighter.
 const ivory='#fff9e7',ice='#a8f4ed',teal='#0e8c9c',dark='#0a4458'
 c.save();c.globalAlpha*=.94*w
 c.translate(-158+34*w,241+20*w);c.scale(.88,.88)
 const flap=sin(t*1.32)
 for(let i=0;i<8;i++){
  let x=-250-76*sin((i+1)*.356)+13*i, y=168+flap*24-23*i+8*sin(t*.75+i*.73)
  brush(c,teal,19,8-i*3,x-12,y+6,56-i*7,22)
  brush(c,i%2?ice:ivory,14,12-i*3,x,y,51-i*7,17)
  brush(c,ivory,-87,-15+i,x+6,y,38-i*3,4.6)
 }
 begin(c,42,6);c.bezierCurveTo(-108,-18,-121,84,-275,153);c.bezierCurveTo(-205,79,-162,0,-195,7)
 c.lineTo(-152,5);c.lineTo(-180,-8);c.quadraticCurveTo(-120,-5,-88,-31)
 c.quadraticCurveTo(0,-79,42,6);ink(c,ivory)
 for(let j=0;j<5;j++)brush(c,j%2?ice:teal,-26,-39+j*6,-243+20*j,113-20*j,38-j*7,4+j)
 c.translate(0,flap*3)
 begin(c,-121,-22);c.bezierCurveTo(5,-28,11,36,46,68);c.bezierCurveTo(72,95,104,92,119,77)
 c.quadraticCurveTo(100,59,79,67);c.bezierCurveTo(43,69,43,17,15,-11)
 c.quadraticCurveTo(-44,-70,-121,-22);ink(c,ivory)
 brush(c,ice,-116,-25,67,69,-68,9)
 brush(c,teal,-91,-43,55,45,-37,3.5)
 cut(c,'#ffbf54',[106,79,188,68,108,71])
 cut(c,dark,[101,76,183,68,102,72])
 brush(c,'#e73d2c',68,85,107,81,10,7)
 brush(c,dark,63,68,112,76,-8,5)
 c.fillStyle='#ffc851';c.beginPath();c.arc(93,76,2.6,0,PI*2);c.fill()
 brush(c,ice,-25,-23,-331,-64,34+18*flap,8)
 brush(c,ivory,-90,-6,-359,-38,19-11*flap,4)
 c.restore()
}

// Flickering filaments follow the outer brush. Keep shadows and bright edges
// separate from the hand and from the opponent's face.
function edgeInk(c,p,water,phase,t,last){
 const x=water?-201+23*sin(t*.6):-228, y=water?93:25
 c.save();c.translate(x,y)
 if(water){
   const n=last?16:10
   for(let i=0;i<n;i++){
      const v=(i*.617+t*.045)%1,angle=.33+v*1.25
      const spread=5+14*(i%3)+8*cos(i*2.3+t*.33)
      const x=287-(232+spread)*cos(angle),y=(218+spread)*sin(angle)-8
      const l=3+12*sin(i*55.3)**2,w=1.1+i%3
      brush(c,i%3?p[3]:p[2],x,y,x+l*sin(angle),y+l*cos(angle),-2,w)
   }
   for(let i=0;i<5;i++){
     const m=i*8-10
     brush(c,i%2?'#f5fffe':'#1cc8c8',-67+m,55+2*m,123+m*2,255-m*.6,69+sin(t*.8+i)*8,1.3+i%2)
   }
 }else{
   for(let j=0;j<(last?21:13);j++){
     const v=(j*.618+t*.033)%1,theta=v*1.55
     const r=271+41*cos(j*2.33)+16*cos(j+t)
     const xx=73+r*sin(theta),yy=217-r*cos(theta)
     const l=8+16*(j%3)+11*phase
     brush(c,j%3?'#ffac29':'#fff3a0',xx,yy,xx+l*cos(theta),yy+l*sin(theta),3.6*sin(j+t),j%3+1)
   }
 }
 c.restore()
}
// Impact residue is attached to the actual collision point and continues
// after the attacking arm or leg retracts. Deflected blows keep the guard arc.
// The core flash resolves first. Only the edge of the strike carries material from
// the fighter's craft. Its position is fixed even if the attacker is pushed back.
function fallout(c,e,t,p){
 const id=e.id,move=e.last||e.derived||e.apex
 if(!move||(!e.special&&!e.super&&!e.derived&&!e.throw))return
 const u=unit((t-.042)/.89),burst=1-(1-u)**3,fly=1-(1-u)**2
 const reveal=ease(u/.16)*(1-ease((u-.52)/.47))
 if(reveal<=.01)return
 const k=(e.super?1.08:.85)*(.84+.16*burst),side=e.face||1
 c.save()
 c.translate(e.x,e.y)
 c.scale(k*side,k);c.globalAlpha*=.93*reveal
 // Buckling iron links, with the far side shaded on each alternate link.
 if(id===2){
   for(let z of [-1,1]){
     c.save();c.scale(z,1);c.rotate(-.59+.31*u)
     for(let j=0;j<4;j++){
       c.save();c.translate(50+28*burst+j*(17+u*6),-sin(.79*j+.5)*28*fly+u*u*36)
       c.rotate(.14*j-.55+u*(.6+j*.2))
       if(j%2)c.scale(1,.59)
       for(let i of [0,1]){
         c.strokeStyle=i?p[2]:p[0];c.lineWidth=i?4.1:8
         begin(c,-6,-7);c.lineTo(7,-7);c.bezierCurveTo(19,-7,19,7,7,7)
         c.lineTo(-6,7);c.bezierCurveTo(-18,7,-18,-7,-6,-7);c.stroke()
       }
       brush(c,p[3],-13,-5,11,-6,-2,1.7)
       c.restore()
     }
     c.restore()
   }
 }else if(id===3){
   // The second ring catches up to the first on the bass hit.
   c.rotate(-.27)
   for(let side of [-1,1]){
     c.save();c.scale(side,1)
     for(let j=0;j<2;j++){
       const r=j?32+98*fly:46+82*burst,h=(j?98:139)*fly+21
       brush(c,p[0],r,-h,r,h,-73,9)
       brush(c,p[1+j],r,-h,r,h,-73,6)
       brush(c,p[3],r+31,-h*.79,r+34,h*.77,-34,2.4)
     }
     for(let j=-3;j<=3;j++){
       const y=j*23,h=(9+15*(1+sin(j*2.15-u*13)))*(1-u*.37),x=87+138*fly-3.5*j*j
       cut(c,p[j%2?1:2],[x,y-6,x+h,y-4,x+h,y+2,x,y+4])
       brush(c,p[3],x,y-5,x+h,y-4,0,1.5)
     }
     c.restore()
   }
 }else for(let i=0;i<(e.super?9:6);i++){
   const noise=sin(i*31.21+id),a=i*2.4-.93+u*.13*noise
   const r=45+fly*(107+noise*59),x=cos(a)*r,y=sin(a)*r
   c.save()
   c.translate(x,y+u*u*50-24*u);c.rotate(a)
   if(id===4){
     crystal(c,p,0,0,23+(i%3)*11,6+i%3,-1.6+u*noise)
   }else if(id===5){
     brush(c,p[0],-49,8,49,-4,6,7)
     brush(c,p[2],-38,5,53,-5,3,4)
     brush(c,p[3],-26,5,46,-4,3,1.5)
   }else if(id===6){
     c.rotate(u*4*noise);rock(c,p,-6,-6,7+noise*3,11+i%3*3,4)
     chip(c,p[2],9,-7,8,3,.28)
   }else if(id===7){
     c.rotate(u*noise*.6)
     cut(c,p[0],[-43,4,6,-14,-2,-1,40,-8,-12,12,-5,2])
     cut(c,p[2],[-39,3,4,-12,-4,1,38,-8,-10,10,-4,1])
     chip(c,p[3],-36,3,37,-11,.05)
   }else if(id===8){
     brush(c,p[1],-36,0,55,-17,21,8)
     brush(c,p[2],-24,1,50,-14,16,3)
     chip(c,p[3],-13,5,33,0,.08)
   }else if(id===9){
     leaves(c,p,21,0,u*noise*2,.32+.11*noise)
     chip(c,p[3],-23,12,65,-9,.021)
   }else if(id===10){
     c.rotate(1.6+u*5*noise)
     c.scale(.24+.76*abs(cos(6*u+i)),1)
     cut(c,p[0],[-12,-16,12,-18,11,16,-10,17])
     cut(c,p[3],[-10,-14,10,-16,9,14,-9,15])
     chip(c,p[1],0,-8,-1,16,.34);chip(c,p[1],-6,-11,1,5,.35)
   }else if(id===11){
     for(let j=0;j<3;j++)brush(c,p[j+1],-32,31+j*6,27,-24+j*6,16,4-j)
   }else if(id===12){
     for(let j=0;j<3;j++){
       let L=21+noise*10+j*2
       begin(c,-L,j*9);c.quadraticCurveTo(L,j*9-8,L,j*9)
       c.quadraticCurveTo(L,j*9+8,-L,j*9);ink(c,p[j+1])
       brush(c,p[3],0,j*9-2.3,L,j*9-.7,-2,1.7)
     }
   }else if(id===13){
     c.rotate(.4+u*noise*3.5)
     begin(c,-16,-1);c.bezierCurveTo(-10,-13,6,-12,17,-8)
     c.lineTo(12,-3);c.lineTo(17,1);c.quadraticCurveTo(-6,14,-16,-1);ink(c,p[1])
     brush(c,p[2],-16,-1,16,-8,-6,5);brush(c,p[3],-2,-8,14,-8,-2,1.6)
   }else if(id===14){
     brush(c,p[1],-30,22,34,-22,31,8)
     brush(c,p[2],-22,26,32,-21,26,4)
     feather(c,p,29,8,-.54+u*noise,.35)
   }else if(id===15){
     c.rotate(1.2+noise*u)
     cut(c,p[0],[0,17,-20,-5,-14,-12,1,-15,15,-9,18,-3])
     for(let j=0;j<4;j++)cut(c,p[j%2?2:1],[0,16,-19+9*j,-6-(j===1?7:0),-10+9*j,-8-(j===0?5:0)])
     brush(c,p[3],-17,-6,15,-8,-6,3)
   }
   c.restore()
 }
 c.restore()
}
// A blade of reflected light appears at the forearm, bends towards the
// attacker and splits. The white core disappears before the falling flecks.
function reflect(c,e,t,id){
 const p=pigments[id]||pigments[1],side=-(e.face||1)
 const v=unit(t),u=1-(1-v)**3,w=e.crouchBlock?.77:1
 c.save()
 c.translate(e.x,e.y);c.scale(w*side,w);c.rotate(e.crouchBlock?.2:-.16)
 c.globalAlpha*=1-ease((v-.51)/.49)
 for(const dir of [-1,1]){
   c.save();c.scale(1,dir)
   const h=(dir>0?165:135)*(.47+.53*u),x=42+36*u
   const y=3+h*ease((v-.29)/.82)
   const inkWidth=1-ease((v-.04)/.76)
   if(inkWidth>.015){
     brush(c,p[0],-14,y*.59,x,h,37,17*inkWidth)
     brush(c,p[2],-12,y*.59,x,h,36,13*inkWidth)
     brush(c,'#ffffec',-11,y*.59,x,h,36,6*inkWidth)
     brush(c,p[3],-5,y,7+13*u,h*1.16,17,3*inkWidth)
   }
   for(let j=0;j<6;j++){
      const a=(.43+j*.214)+(dir===1?.18:0),n=sin(33*j+id+dir)
      const r=(.49+.51*u)*(102+64*n)+v*30
      const dx=cos(a),dy=sin(a)
      const x=dx*r,y=dy*r-v*v*19*dir
      const z=(18+13*n)*(.6+.4*(1-v))
      c.save();c.translate(x,y);c.rotate(a+n*v*.91)
      chip(c,p[0],-z*.61,0,z,0,.25)
      chip(c,j%2?p[2]:p[3],-z*.51,-1,z,0,.17)
      brush(c,p[3],-z*1.48,-.5,z*.3,0,.5,1.5)
      c.restore()
   }
   c.restore()
 }
 c.globalAlpha*=1-ease((v-.07)/.39)
 c.rotate(.32-1.1*v)
 const k=.75+.59*u
 c.scale(k,k)
 cut(c,'#9bfffb',[-79,0,-15,-9,-4,-83,7,-11,92,-2,10,6,0,84,-10,9])
 cut(c,'#fffeeb',[-94,0,-6,-3,-3,-96,5,-4,108,1,5,4,0,93,-5,4])
 c.restore()
}
// A compressed counter travels out along the forearm. A roll return
// leaves two brush marks that curl around the rear foot instead.
function rebound(c,e,t){
 const p=pigments[e.id],roll=e.branch==='slip'
 if(!p||t>.94)return
 const u=1-(1-t)**3,k=roll?1.06:e.opened?1:.71
 c.save()
 c.translate(e.x,e.y);c.scale(e.face*k,k)
 c.globalAlpha*=1-ease((t-.34)/.60)
 c.rotate(roll?-.43:e.answerFollow?-.21:.07)
 if(roll){
   for(const j of [0,1]){
     c.save();c.rotate(j*.27-u*.41)
     const a=-246+98*u,b=151-87*u
     brush(c,p[0],a,b,31+41*u,14,79,19-6*j)
     brush(c,p[2-j],a,b,31+41*u,14,80,13-6*j)
     brush(c,p[3],a+20,b+1,26+41*u,14,81,5-3*j)
     c.restore()
   }
 }else{
   for(let i of [-1,1]){
     c.save();c.scale(1,i)
     const x=44+109*u,y=40+66*u
     brush(c,p[0],-115+90*u,8,x,y,-25,15)
     brush(c,p[2],-114+90*u,8,x,y,-23,10)
     brush(c,p[3],-82+90*u,6,x-5,y,-23,3.2)
     brush(c,p[2],-25+60*u,22,x-23,y+35,-19,4)
     c.restore()
   }
   if(e.opened){
     c.globalAlpha*=1-t
     const s=11+94*u
     brush(c,p[3],-s,8,s*1.41,-2,-4,5)
     brush(c,p[2],s*.53,-s*.85,-s*.25,s*1.19,11,3.6)
   }
 }
 c.restore()
}
function contactInk(c,e,t){
 if(!e.block&&(e.repel||e.answerFollow||e.branch==='slip'))rebound(c,e,t)
 if(!e.minor&&!e.block&&e.id>1&&t<.94&&pigments[e.id])fallout(c,e,t,pigments[e.id])
 if(e.minor||e.throw||e.block||t>=.94||!(e.special||e.heavy||e.super))return
 const water=e.id===1,fire=e.id===0,p=pigments[e.id]
 if(!p)return
 const weight=e.last&&e.super?1.28:e.last||e.heavy?1:.66
 const speed=1-(1-t)**2,fade=1-ease((t-.4)/.54),n=water||fire?11:5
 c.save()
 c.translate(e.x,e.y);c.scale((e.face||1)*weight,weight)
 c.globalAlpha*=.89*fade
 for(let i=0;i<n;i++){
    const z=(i*.382+(e.index||0)*.077)%1
    const a=-1.49+2.71*z,k=sin(24.06*i+3.23)
    const r=(31+speed*(116+42*k))*(i%3?.91:1.12)
    let x=r*cos(a),y=r*sin(a)+t*t*(water?83:fire?-95:24)
    const s=1+(i%4)*.57
    const dx=cos(a)*(17+8*k)*(1-t),dy=sin(a)*(17+8*k)*(1-t)
    if(water){
      begin(c,x+dx*.3,y+dy*.3)
      c.quadraticCurveTo(x+5*s,y-2*s,x-dx*1.3,y-dy*1.3)
      c.quadraticCurveTo(x-4*s,y+5*s,x+dx*.3,y+dy*.3)
      ink(c,i%3?'#edfffc':'#74e9ef')
      brush(c,'#068d9e',x-dx*1.5,y-dy*1.5,x+.3*dx,y+.3*dy,-2,1.8)
      if(i%3===1){c.fillStyle=p[3];c.beginPath();c.arc(x+9,y-8,s*.91,0,PI*2);c.fill()}
    }else{
      const u=fire?(i%2?2.7:4.8):1.5
      brush(c,p[1],x-dx*1.8,y-dy*1.8,x+dx,y+dy,4*k,u)
      brush(c,i%2?p[2]:p[3],x-dx,y-dy,x+dx,y+dy,2*k,u*.6)
    }
 }
 if(t<.38){
   const v=ease(1-t/.38)
   c.globalAlpha*=v
   c.rotate((e.index%2?.32:-.38))
   brush(c,p[3],-22,1,92,0,1.6,5.8)
   brush(c,p[3],-2,39,1,-46,-1,4.1)
 }
 c.restore()
}
