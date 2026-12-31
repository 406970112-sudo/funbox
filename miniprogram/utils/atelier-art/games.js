const {arcEllipse,mask,clip,rounded}=require("./brush")
const {min,max,cos,sin,PI,exp,abs,sqrt,pow,floor,hypot}=Math,T=2*PI
const cap=x=>min(1,max(0,x)),mix=(a,b,p)=>a+(b-a)*p,rnd=x=>{const n=sin(248.191*x+23.6)*7621.739;return n-floor(n)}
const loop=(x,d=1)=>x-d*floor(x/d),fade=(a,b,t)=>{const f=cap((t-a)/(b-a));return f*f*(3-2*f)}
const bell=(t,p,w)=>exp(-(((t-p)/w)**2))
const themes={
 paws:['sky',0,'adventurers'],spring:['sky',1,'adventurers'],panda:['sky',2,'adventurers'],fete:['sky',3,'adventurers'],
 fishing:['water',0,'estuary'],ocean:['water',1,'estuary'],zombie:['velocity',0,'sentries'],fire:['velocity',1,'sentries'],
 joker:['velocity',2,'wizard'],ace:['velocity',3,'wizard'],sichuan:['ceremony',0,'emblems'],ice:['ceremony',1,'emblems'],
 gomoku:['ceremony',2,'emblems','surfaces'],bloom:['ceremony',3,'emblems','surfaces'],
 xiangqi:['strategic',0,'arsenal','surfaces'],seal:['strategic',1,'arsenal','surfaces'],junqi:['strategic',2,'arsenal'],scan:['strategic',3,'arsenal']
}
const keyOf=code=>code.split('-').pop()
function files(_,code){
  const [bg,,actor]=themes[keyOf(code)]
  return ['playroom-'+bg,'playroom-'+actor]
}
function create({cv,motion,images,id:code,step,mode}){
 const id=keyOf(code)
 const [bg,slot,actorName]=themes[id]
 const atlases={[bg]:images[0],[actorName]:images[1]}
function background({c,W,H,id,live},env,slot){
 const img=atlases[env],sw=img.width/2,sh=img.height/2
 const z=max(W/sw,H/sh),outW=sw*z,outH=sh*z
 const focus=({paws:.39,spring:.51,panda:.5,fete:.45,joker:.62,ace:.61,zombie:.69,fire:.69,fishing:.6})[id]??.55
 c.drawImage(img,(slot%2)*sw+3,(slot>>1)*sh+3,sw-6,sh-6,(W-outW)/2,(H-outH)*focus,outW,outH)
 c.fillStyle=lin(c,0,0,0,H,'#10071a13','#08041600','#06051636');c.fillRect(0,0,W,H)
}
function grad(g,...colors){
 colors.forEach((f,i)=>Array.isArray(f)?g.addColorStop(...f):g.addColorStop(i/(colors.length-1),f))
 return g
}
function lin(c,x,y,X,Y,...v){return grad(c.createLinearGradient(x,y,X,Y),...v)}
function radial(c,x,y,r,...v){return grad(c.createRadialGradient(x,y,0,x,y,r),...v)}
function oval(c,x,y,w,h,fill,angle=0){
 c.beginPath();arcEllipse(c,x,y,max(.1,w),max(.1,h),angle,0,T);c.fillStyle=fill;c.fill()
}
function circle(c,x,y,r,f){oval(c,x,y,r,r,f)}
function stroke(c,color,w=1){c.strokeStyle=color;c.lineWidth=w;c.lineCap='round';c.lineJoin='round';c.stroke()}
function line(c,x,y,X,Y,ink,w){c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);stroke(c,ink,w)}
function chip(c,x,y,w,h,r,fill,ink,b=2){
 c.beginPath();rounded(c,x,y,w,h,r)
 if(fill){c.fillStyle=fill;c.fill()}
 if(ink)stroke(c,ink,b)
}
function glow(c,x,y,r,ink,p=1,k=1){
 if(r<.1||p<.001)return
 c.save();c.globalAlpha*=cap(p);c.globalCompositeOperation='screen'
 c.translate(x,y);c.scale(1,k)
 c.fillStyle=radial(c,0,0,r,ink,[.29,ink+'87'],[.68,ink+'1d'],ink+'00');c.fillRect(-r,-r,r*2,r*2)
 c.restore()
}
function flare(c,x,y,r,ink='#ffca52'){
 if(r<.1)return
 glow(c,x,y,r*1.9,ink,.65)
 c.save();c.translate(x,y)
 c.beginPath();c.moveTo(r,0)
 for(let i=0;i<4;i++){c.quadraticCurveTo(r*.055,r*.055,0,r);c.rotate(PI/2)}
 c.fillStyle='#fffde3';c.fill();c.restore()
}
function sweep(c,t,x,y,w,h,ink,n=24,r=1){
 for(let i=0;i<n;i++){
  const f=loop(t*(.2+.36*rnd(i+22))+rnd(i)),b=x+w*(rnd(i+9)-.5)+19*sin(6*f+i),q=y+h*(.5-f)
  const m=sin(PI*f)*r*(.7+rnd(i)*2.2)
  if(i%7===0)flare(c,b,q,m*5,ink)
  else circle(c,b,q,m,ink)
 }
}
function label(c,str,x,y,size,ink,strokeColor='',edge=1.5){
 c.save()
 c.font='800 '+size+'px "Kaiti SC","STKaiti","Songti SC","STSong",serif'
 c.textBaseline='middle';c.textAlign='center';c.fillStyle=ink
 if(strokeColor){c.lineWidth=edge;c.strokeStyle=strokeColor;c.strokeText(str,x,y)}
 c.fillText(str,x,y);c.restore()
}
// Rigid joints in original atlas coordinates. The joint collar stays behind the
// pivot so rotating a paw or a fluke never exposes a seam through the torso.
function actor(c,img,atlas,slot,sx,sy,sw,sh,t,pulse){
 const pose=[],ink=[]
 const joint=(x,y,r,angle,path,extras)=>{
   pose.push({x,y,r,angle,path:mask(path),extras})
 }
 const wink=(x,y,rx,ry,angle,fur,eye)=>{
   const z=bell(loop(t+.24,3.64),1.38,.074)
   c.save();c.translate(x,y);c.rotate(angle)
   if(z>.02){
    c.beginPath();arcEllipse(c,0,0,rx,ry,0,0,T);c.clip()
    const top=-ry*1.2+z*ry*1.45
    c.fillStyle=lin(c,0,top-ry,0,top,fur,eye)
    c.fillRect(-rx,-ry,rx*2,ry+top)
    c.beginPath();c.moveTo(-rx,top);c.quadraticCurveTo(0,top+3,rx,top);stroke(c,eye,2.5)
   }
   c.restore()
 }
 const kick=sin(5.15*t)
 if(atlas==='adventurers'){
   if(slot===0){
    // Mantle, back leg, raised forepaw and tail respond with staggered timing.
    joint(209,283,84,.026+.064*sin(4*t),'M0 107H229L261 253L251 369Q136 389 110 362Q54 318 11 374H0Z')
    joint(164,435,69,-.01+.142*sin(3.51*t),'M13 378Q59 315 122 366L194 390L160 486L72 520H0Z')
    joint(210,501,58,-.18*kick-.19*pulse,'M124 514L185 464L249 508L240 586H113Z')
    joint(538,309,66,.127*sin(t*4.4)-.136*pulse,'M576 222H624V385H539L507 330Q556 302 537 266L564 241Z')
    ink.push(()=>{wink(431,182,24,15,-.22,'#fff0dc','#693924');wink(501,157,14,12,.47,'#fff8e4','#694128')})
   }else if(slot===1){
    joint(834,234,91,.081*sin(t*4.3),'M628 109H840L867 257L852 334L757 332Q695 307 646 304Z')
    joint(810,400,66,-.028+.138*sin(t*4),'M635 310Q703 302 747 332L846 358L811 442L698 457L638 428Z')
    joint(823,470,63,-.18*sin(5*t)-.16*pulse,'M794 429L857 485L832 575H693V450Z')
    joint(1147,309,70,-.136*kick-.133*pulse,'M1197 219H1252V383H1138L1121 338Q1161 319 1133 281L1177 242Z')
    ink.push(()=>{wink(1051,182,23,14,-.2,'#f8b775','#643715');wink(1126,168,15,12,.29,'#f4a458','#6c3219')})
   }else if(slot===2){
    joint(213,939,145,.041+.086*sin(4.63*t),'M0 696H181L214 810L245 881L209 1002L208 1058L146 1152H0Z')
    joint(551,828,59,.185*sin(5.1*t)-.23*pulse,'M527 752L535 679H625V865L548 895L501 832Q517 811 527 752Z')
    joint(315,1080,74,-.197*sin(4.7*t)+.2*pulse,'M131 1237L258 1037L306 1035L367 1123L321 1239Z')
    ink.push(()=>wink(418,748,20,13,-.17,'#241c1a','#080609'))
   }else{
    joint(829,863,78,.06+.224*sin(3.7*t)+.2*pulse,'M630 628H851V880L790 924H630Z',()=>{
      flare(c,765,702,35+15*cos(t*9))
      for(let j=0;j<14;j++){
       const f=loop(.95*t+j*.213)
       circle(c,765+81*f*cos(j*2.61),703+68*f*sin(j*2.61)+46*f*f,2.9*(1-f),'#fff0ae')
      }
    })
    joint(1129,948,57,.139*sin(t*6),'M1118 899L1152 861H1242V1022H1127Z')
    joint(843,1058,89,.17*sin(t*4.66),'M692 954H797L871 1064L846 1159H686Z')
   }
 }else if(atlas==='estuary'){
   if(slot===0||slot===2){
    const dy=slot===0?0:565
    joint(97,346+dy,39,.209*sin(t*3.92+slot),'M0 '+(140+dy)+'H213V'+(328+dy)+'L97 '+(349+dy)+'L36 '+(393+dy)+'H0Z')
    const x=slot===0?451:472,y=slot===0?246:877
    ink.push(()=>{
      wink(x,y,15,11,0,slot===0?'#f9dbff':'#f3f4fc','#22476d')
      // Reflected surface caustics travel along the dorsal ridge.
      for(let i=0;i<5;i++){
        const a=loop(t*.47+i*.215)
        glow(c,x-228+186*a,y+129-137*a,21,'#bdfffa',.45*sin(a*PI),.49)
      }
    })
   }else if(slot===1){
    joint(889,318,42,.084*sin(t*2.8),'M633 323Q885 346 1196 317L1248 625H631Z')
    ink.push(()=>{
     for(let i=0;i<14;i++){
       const x0=761+i*27,y0=190+21*cos(i*2.3),len=203+116*rnd(i)
       c.beginPath();c.moveTo(x0,y0)
       for(let j=1;j<=22;j++){
        const f=j/22
        c.lineTo(x0+f*(39*sin(3.1*t-6*f+i*.43)-108),y0+f*len+19*f*cos(t*2.8-f*5))
       }
       stroke(c,lin(c,0,191,0,546,'#c1dfff9b','#eddcff8e','#b3e9ff00'),1.4+1.3*rnd(18+i))
     }
     for(let j=0;j<12;j++){
       const a=T*j/12
       glow(c,965+78*cos(a),109+49*sin(a),33,'#a6eeff',.5+.36*sin(t*4-j*.53))
     }
    })
   }else{
    // The crank turns on the brass hub. The shaft and guide eye stay fixed.
    joint(854,1102,40,.45+.39*sin(3.4*t),'M868 1081L975 1096V1199H863L831 1126Z')
   }
 }else{
   const stride=sin(5.5*t)
   if(slot===0){
     joint(291,237,154,-.058+.053*sin(t*3.2),'M110 16H523V244L396 263L331 284L262 258L143 226Z')
     joint(447,292,62,.019*sin(3*t)-.079*pulse,'M432 259L623 219V358H470Z')
     ink.push(()=>{
       glow(c,236,216,54,'#21bcff',.34+.23*cos(t*6))
       const x=310+124*loop(.46*t)
       glow(c,x,174+25*sin(4*t),31,'#baf9ff',.39,.22)
     })
   }else if(slot===1){
     joint(794,264,44,.152*sin(t*4.6),'M629 173H805L819 266L788 286L718 306H631Z')
     joint(884,329,53,-.116*sin(t*4.6),'M714 302L790 289L865 304L881 357L758 381H714Z')
     joint(881,452,65,.16*stride,'M823 401L897 443L889 600H708V431Z')
     ink.push(()=>{glow(c,928,203,42,'#c346ff',.5+.39*sin(6*t));glow(c,864,188,33,'#b94cff',.56+.33*sin(6*t))})
   }else if(slot===2){
     joint(177,844,49,.13*sin(7.3*t),'M0 728H159L196 833L165 875L105 871L0 965Z')
     joint(162,1055,64,-.28*stride,'M0 954H167L192 1044L159 1113H0Z')
     joint(405,1070,58,.197*stride,'M383 1019L547 1024L619 1176L564 1246H423L367 1091Z')
     joint(483,894,61,.016*sin(4*t)-.086*pulse,'M463 837H623V953H496L464 916Z')
     ink.push(()=>glow(c,289,821,42,'#ff650b',.5+.32*sin(6*t)))
   }else{
     joint(910,717,119,.063*sin(3.55*t)-.08*pulse,'M679 625H1006L979 739L884 739L817 791L744 814H674Z')
     joint(890,954,93,.126*sin(3.48*t),'M730 963Q795 916 862 929L934 948L922 1025L741 1032Z')
     joint(872,1106,71,.14*stride,'M682 1084L875 1043L956 1107L938 1252H682Z')
     ink.push(()=>{glow(c,901,802,27,'#ff4aff',.52+.37*sin(5*t));glow(c,849,801,19,'#ff4aff',.51+.37*sin(5*t))})
   }
 }
 const drawSheet=()=>c.drawImage(img,sx,sy,sw,sh,sx,sy,sw,sh)
 c.save()
 c.beginPath();c.rect(sx,sy,sw,sh);c.clip()
 for(const {path} of pose){
    clip(c,path,[sx,sy,sw,sh])
 }
 drawSheet();c.restore()
 for(const {x,y,r,angle,path,extras} of pose){
   c.save();if(atlas==='adventurers'&&(x===538||x===1147)){
     c.beginPath();arcEllipse(c,x-11,y+12,46,64,.51,0,T);c.clip()
   }else if(atlas==='estuary'&&slot===1){
     c.beginPath();c.rect(sx,286,sw,73);c.clip()
   }else {c.beginPath();c.arc(x,y,r,0,T);c.clip()}
   drawSheet();c.restore()
   c.save();c.translate(x,y);c.rotate(angle);c.translate(-x,-y)
   clip(c,path);drawSheet()
   extras?.()
   c.restore()
 }
 for(const light of ink)light()
}
function prop(c,atlas,slot,x,y,w,h,angle=0,flip=false,clock=null,pulse=0){
 const img=atlases[atlas],rect=regions[atlas]?.[slot]||[slot%2*.5,slot>>1?.5:0,.5,.5]
 const [sx,sy,sw,sh]=rect.map((n,i)=>n*(i%2?img.height:img.width))
 const size=min(w/sw,h/sh)
 if(size<.001)return
 c.save();c.translate(x,y);c.rotate(angle);if(flip)c.scale(-1,1)
 if(clock!==null){
    c.scale(size,size);c.translate(-sx-sw/2,-sy-sh/2)
    actor(c,img,atlas,slot,sx,sy,sw,sh,clock,pulse)
 }else c.drawImage(img,sx,sy,sw,sh,-sw*size/2,-sh*size/2,sw*size,sh*size)
 c.restore()
}
function shadow(c,x,y,r,alpha=.64){
 c.save();c.translate(x,y);c.scale(1,.2);c.globalAlpha*=alpha
 circle(c,0,0,r,radial(c,0,0,r,'#0f0715','#0d152997','#100a2200'));c.restore()
}
function flecks(c,W,t,n,kind='petal',opacity=.86){
 c.save()
 for(let i=0;i<n;i++){
   const z=.36+rnd(i),phase=loop(t*(.13+.12*z)+rnd(i+431))
   const x=W*rnd(928+i)+52*cos(5*phase+i),y=-35+870*phase
   c.save();c.translate(x,y);c.rotate(i+8*phase)
   c.globalAlpha*=opacity
   c.scale(z,z*(.24+.75*abs(cos(i+t*2))))
   if(kind==='snow'){circle(c,0,0,4,'#fffef8');glow(c,0,0,14,'#b3f4ff',.38)}
   else if(kind==='leaf'){oval(c,0,0,17,4,lin(c,-15,0,14,0,'#30792f','#d1ef43'))}
   else{
    c.beginPath();c.moveTo(0,9);c.bezierCurveTo(-21,-5,-7,-17,0,-11)
    c.bezierCurveTo(10,-21,13,3,0,9);c.fillStyle=lin(c,-8,0,7,0,'#ff96ab','#ffe2e0','#fff6e4');c.fill()
   }
   c.restore()
 }
 c.restore()
}
function flower(c,x,y,r,angle=0){
 c.save();c.translate(x,y);c.rotate(angle)
 for(let i=0;i<5;i++){
  c.rotate(T/5);oval(c,0,r*.55,r*.34,r*.49,lin(c,0,0,0,r,'#d54378','#ffc2c9','#fffbef'))
 }
 circle(c,0,0,.19*r,'#ffdf76')
 c.restore()
}
function sparks(c,x,y,t,ink,n=54,scale=1){
 if(t<0||t>1.5)return
 c.save();c.globalCompositeOperation='lighter';c.globalAlpha*=1-fade(.44,1.4,t)
 glow(c,x,y,141*scale,ink,.93*(1-fade(0,.25,t)))
 for(let i=0;i<n;i++){
  const a=T*i/n+randomAngle(i),radius=(.52+.64*rnd(i+219))*167*scale
  const pos=q=>[x+cos(a)*radius*(1-exp(-4.7*q)),y+sin(a)*radius*(1-exp(-4.7*q))+91*q*q]
  const [u,v]=pos(t),[X,Y]=pos(max(0,t-.14))
  line(c,u,v,X,Y,lin(c,u,v,X,Y,ink,ink+'00'),scale*(1.3+rnd(i)*1.9))
  circle(c,u,v,scale*(1.5+rnd(i)*1.5),'#fff5d1')
  if(i%3===0)flare(c,u,v,9*scale*sin(PI*t/1.5),ink)
 }
 c.restore()
}
function randomAngle(i){return rnd(i+92)*.15}

// Fractional source bounds keep adjoining props from bleeding into one another.
const regions={
 arsenal:[[0,0,.50,.465],[.50,0,.50,.484],[0,.464,.5,.532],[.5,.486,.5,.514]],
 emblems:[[.04,.016,.425,.474],[.565,.014,.39,.475],[.014,.553,.484,.408],[.503,.553,.487,.42]],
 estuary:[[0,.04,.5,.39],[.503,0,.494,.50],[0,.584,.498,.34],[.505,.504,.495,.488]]
}
function restShadow(c,x,y,r,k){
 shadow(c,x,y,r,k)
 glow(c,x,y,r*.72,'#fff0b3',k*.24,.13)
}
function skyTrail(s){
 const {c,W,id,live,t,step,prev,action,x}=s,spring=id==='spring'
 const pos=i=>live?(spring?[[.266,332],[.736,515],[.312,697]][i%3]:[[.278,418],[.717,649]][i%2]):[.5,625]
 const size=live?min(267,W*.371):min(694,W*.67)
 const [px,py]=pos(prev||0),[tx,ty]=pos(step)
 const dt=cap(action/.64),fly=f=>[W*mix(px,tx,f),mix(py,ty,f)-(spring?136:161)*4*f*(1-f)]
 if(!spring){
  sweep(c,t,x,400,W,770,'#ffe899',56,1.5)
  for(let i=0;i<3;i++){
    const p=loop(t*.48+i*.37),u=W*(1.2-p*1.4),v=32+381*p+i*49
    line(c,u,v,u+128,v-52,lin(c,u,v,u+128,v-52,'#fff6c4','#c8dbff00'),2.5)
    flare(c,u,v,9)
  }
 }else flecks(c,W,t,43)
 if(live)for(let i=0;i<(spring?3:2);i++){
   const [px,py]=pos(i),cx=px*W,cy=py+9*bell(action,.675,.048)*(i===step%(spring?3:2))
   const w=.398*W
   shadow(c,cx,cy+15,w*.62,.41)
   chip(c,cx-w/2,cy-3,w,30,14,spring?'#af3751':'#39408c','#fff4df',1.5)
   chip(c,cx-w/2,cy-10,w,28,15,lin(c,0,cy-9,0,cy+19,'#fff',spring?'#ffb7c3':'#bfb6ff',spring?'#d65471':'#7761dc'),'#fff8c8',2)
   if(spring){
    for(let j=0;j<4;j++)flower(c,cx+w*(j%2?.42:-.42)+(j<2?-13:5),cy+(j<2?6:14),j<2?24:16,t*.4+j)
   }else{
    for(let j=0;j<6;j++)flare(c,cx-w*.38+j*w*.15,cy+2,6+3*sin(3*t+j))
   }
   if(tx===px)restShadow(c,cx,cy-7,size*.37,.55*dt)
 }
 const [u,v]=fly(dt),cx=u+(live?0:9*cos(t*1.6)),cy=live?v-size*.43+6*cos(4*t):406+9*sin(2*t)
 const turn=live?tx>.5:false
 glow(c,cx,cy,size*.63,spring?'#ffc774':'#f5e1ff',.46)
 for(let j=0;j<13;j++){
   const phase=loop(t*.92+rnd(j)),f=max(0,dt-phase*.41)
   const [rx,ry]=fly(f)
   const x=dt===1&&!live?cx-phase*size*.93:rx+(turn?1:-1)*54
   const y=dt===1&&!live?cy+size*(.28+.24*sin(phase*5.1)):ry-size*.24
   const r=12*sin(PI*phase)
   if(spring)flower(c,x+53*sin(j),y+34*cos(j*1.2),r,phase*8)
   else flare(c,x+66*sin(j),y+46*cos(j*1.2),r*1.5,'#ffbc73')
 }
 prop(c,'adventurers',spring?1:0,cx,cy,size,size,-.21*sin(PI*dt)+sin(t*3)*.021,false,t,sin(PI*dt))
 if(live&&action>.56&&action<1.36){
   const pulse=action-.56
   if(spring)for(let i=0;i<8;i++){
     const a=i*T/8
     flower(c,cx+cos(a)*pulse*180,v-138*pulse-72*pulse*sin(a),29*sin(PI*pulse/.8),t+a)
   }
   else sparks(c,cx,v,pulse,'#ffdd77',31,.68)
 }
 if(!spring)flare(c,cx+size*.14,cy-.421*size,13+11*sin(t*3)**2)
}
function grove(s){
 const {c,t,x,W,id,alt,step,live,action,stage}=s
 if(id==='fete'){
   for(let i=0;i<(live?stage+1:3);i++){
     const stamp=live&&step>0&&action<1.23?max(0,action-.082*i):.545+.31*cos(t*3+i)
     sparks(c,W*[.36,.74,.51][i],[267,244,154][i],stamp,['#ffb739','#ff7c6f','#83ebff'][i],74,i===2?.74:1)
   }
   const cx=x+7*cos(t*2),cy=live?517+14*sin(t*3)-93*bell(action,.24,.15):422+7*sin(t*2)
   const size=live?437:638
   glow(c,cx,cy,312,'#ff960d',.35)
   prop(c,'adventurers',3,cx,cy,size,size,.018*sin(t*3)-.12*bell(action,.21,.14),false,t,bell(action,.21,.14))
   sweep(c,t,x,538,W,620,'#ffba51',39,1.6)
   return
 }
 const p=fade(0,.47,action),jump=4*p*(1-p),d=alt?1:-1
 flecks(c,W,t,34,'leaf')
 if(live){
   const base=loop(-t*12+41*p*d,145)
   const fill=lin(c,x-37,0,x+37,0,'#12351d','#446725','#acc444','#f3e871','#60852b','#173315')
   chip(c,x-37,-20,74,857,27,fill)
   for(let j=0;j<84;j++){
     const u=x+70*rnd(j)-35,y0=base+813*rnd(j+31)-145
     line(c,u,y0,u+.48,y0+42+174*rnd(j+901),j%3?'#01190029':'#fff8ab44',.5+rnd(9+j))
   }
   for(let j=0;j<48;j++){
     const y0=loop(rnd(21+j)*800-t*12+41*p*d,800)
     oval(c,x+67*rnd(67+j)-34,y0,.47+1.7*rnd(80+j),2.16,'#21441145',-.38)
   }
   glow(c,x-11,198,101,'#ffdd65',.26,3.4)
   for(let i=-1;i<6;i++){
     const y=i*145+base
     chip(c,x-40,y-4,80,17,7,lin(c,0,y-5,0,y+16,'#ffe88f','#699133','#263209'))
     c.beginPath();c.moveTo(x+22,y);c.bezierCurveTo(x+75,y-16,x+86,y-36,x+110,y-79);stroke(c,'#385721',4)
     for(let v=0;v<5;v++){
       c.save();c.translate(x+42+10*v,y-14-v*v*1.74)
       c.rotate((v%2?-.95:.31)-.17*v+.15*sin(t*3+i+v))
       c.beginPath();c.moveTo(0,0);c.bezierCurveTo(14,-16,44,-8,63,6);c.quadraticCurveTo(30,13,0,0)
       c.fillStyle=lin(c,12,-7,26,10,'#243e10','#94bc30','#35620a');c.fill()
       line(c,4,0,55,4,'#fff69488',1.4)
       c.restore()
     }
   }
 }
 const cx=x+(live?(step===0?-1:d*mix(-1,1,p))*W*.224:0)
 const cy=live?(step===0?472:mix(alt?472:343,alt?343:472,p))-169*jump:377+9*sin(t*2)
 const size=live?min(W*.51,376):672
 prop(c,'adventurers',2,cx,cy,size,size,.027*sin(3*t)-jump*.19*d,false,t,jump)
 if(live&&step)sparks(c,x,cy-89,action-.28,'#ffdc54',28,.76)
 sweep(c,t,x,440,W,623,'#f8ee92',47,1.4)
}
function waterLight(c,t,W){
 for(let i=0;i<63;i++){
  const phase=loop(t*(.135+.28*rnd(i+87))+rnd(i+4))
  const x=W*rnd(i+11)+34*cos(i+6*phase),y=855-920*phase,r=1+(.16+phase)*13*rnd(i)
  circle(c,x,y,r,radial(c,x,y,r,'#0e3f510b','#d9fffb0f','#d4fbffb2'))
  oval(c,x-r*.3,y-r*.54,r*.31,r*.105,'#fcffffee',-.64)
 }
 c.save();c.globalCompositeOperation='screen'
 for(let i=-5;i<=5;i++){
   const x=W*.5+i*23+22*sin(t*.68+i)
   const g=lin(c,x,26,x,681,'#a5ffff28','#79d9fe00')
   c.beginPath();c.moveTo(x,47);c.lineTo(x+92+i*63,693);c.lineTo(x+12+i*63,693);c.fillStyle=g;c.fill()
 }
 c.restore()
}
function aquarium(s){
 const {c,W,t,id,x,live,stage,alt,action}=s,ocean=id==='ocean'
 if(!ocean&&!alt){
   const z=live?min(W*.73,594):746
   const a=live?.06:-.03
   const u=live?x*.82:x-61,v=live?486:397
   const A=u+z*(.46*cos(a)+.45*sin(a)),B=v+z*(.46*sin(a)-.45*cos(a))
   const fx=live?W*.789+13*cos(1.6*t):W*.77,fy=live?568:589
   c.beginPath();c.moveTo(A,B);c.quadraticCurveTo(fx+38+19*sin(t),B+104,fx,fy)
   stroke(c,'#fff1ceba',1.9)
   prop(c,'estuary',3,u,v,z,z,a,false,t)
   for(let i=0;i<3;i++){
     const m=loop(t*.7+i/3)
     c.beginPath();arcEllipse(c,fx,fy,92*m,17*m,0,0,T);stroke(c,'rgba(167,255,244,'+(.93*(1-m))+')',3-m)
   }
   oval(c,fx,fy-8+3*cos(t*4),7,13,'#f75624');flare(c,fx,fy-20,15)
   for(let i=0;i<8;i++){
    const x=W*(.31+.066*i),p=t*.81+i*.51
    glow(c,x,151+38*sin(p),92,'#46ffaa',.1+.09*cos(p),1.3)
   }
   flecks(c,W,t,20,'snow',.52)
   return
 }
 if(!ocean){
   background(s,'water',2)
   for(let j=0;j<3;j++){
    const u=x+W*.23*sin(t*.83+j*2.36),v=232+154*j+29*cos(t*1.6+j)
    prop(c,'estuary',[2,0,1][j],u,v,W*.48,W*.37,.062*sin(t+j),j===1,t+j)
   }
 }else{
   const f=live?stage:0
   const size=live?min(W*.75,451):min(823,W*.77)
   const cx=x+sin(t*.96)*W*.044-(1-fade(0,.52,action))*(f===1?0:W*.62)
   const cy=(live?373:439)+sin(t*2.1)*24+(f===1?(1-fade(0,.55,action))*427:0)
   glow(c,cx,cy,size*.72,['#74dcff','#bfa6ff','#92fff6'][f],.4)
   prop(c,'estuary',f,cx,cy,size,size,.035*cos(1.7*t+f),false,t)
   for(let j=0;j<5;j++){
     const a=t*3+j*TAU5
     flare(c,cx+size*.3*cos(j*TAU5),cy+size*.15*sin(j+23),22*max(0,sin(a))**5,'#d7fcff')
   }
   sweep(c,t,x,392,W,731,'#7cedff',52,1.2)
 }
 waterLight(c,t,W)
}
const TAU5=T/5
function encounter(s){
 const {c,id,t,W,x,action,live,step}=s,fire=id==='fire',ink=fire?'#ff7214':'#2af5ff'
 const p=!live?(s.large&&s.moving?loop(t+.24,2.8):.26):step?action:4,hit=bell(p,.39,.13)
 const runner=live?W*.419:W*.402,enemy=live?W*.391:W*.346
 const sx=.235*W-17*bell(p,.09,.079)+9*cos(3*t),ex=W*.769+hit*53-10*sin(t*2.7)
 const floor=live?598:673,sy=floor-runner*.476+4*cos(t*7),ey=floor-enemy*.47+6*cos(t*2.3)-28*hit
 if(!fire){
   for(let i=0;i<98;i++){
     const u=loop(rnd(i)+t*.08)*W,v=loop(rnd(i+5)+t*1.53)*850
     line(c,u,v,u-9,v+43,'#deeeff62',.8)
   }
 }else sweep(c,t,x,671,W,427,'#ff9454',67,1.6)
 shadow(c,sx,floor,runner*.56);shadow(c,ex,floor,enemy*.6)
 glow(c,sx,floor,runner*.44,ink,.72,.23)
 prop(c,'sentries',fire?3:1,ex,ey,enemy,enemy,.11*hit,false,t,hit)
 prop(c,'sentries',fire?2:0,sx,sy,runner,runner,-.038*bell(p,.11,.08),false,t,bell(p,.11,.08))
 if(!fire){
   c.save();c.translate(sx,sy);c.scale(.9,1)
   const radius=runner*.57
   circle(c,0,0,radius,radial(c,0,0,radius,'#58eaff00',[.86,'#4cefff0a'],'#4cefffa6'))
   for(let i=0;i<8;i++){
    const a=t*1.2+i*PI/4
    c.beginPath();c.arc(0,0,radius,a,a+.49);stroke(c,'#bcffff9f',2.4)
   }
   c.restore()
 }
 const mx=sx+(fire?.45:.425)*runner,my=sy-(fire?.105:.031)*runner
 glow(c,mx,my,45+12*cos(t*5),ink,.8)
 if(p<.82){
   const end=mix(mx,ex-.091*enemy,fade(0,.32,p)),q=fade(.32,.72,p)
   c.save();c.globalCompositeOperation='lighter';c.globalAlpha*=1-q
   const tail=max(mx,end-(fire?W*.23:W*.44))
   for(const w of [45,23,9,3]){
     c.globalAlpha=(1-q)*min(1,5/w)
     line(c,tail,my,end,my,w>5?ink:'#fffefa',w)
   }
   c.restore()
   glow(c,end,my,67,ink,1-q)
   flare(c,end,my,24*(1-q),ink)
 }
 const ix=ex-enemy*.12
 if(fire)for(let i=0;i<12;i++){
   const v=cap((p-.32)/.9)
   glow(c,ix+92*v*sin(i),my-138*v*rnd(i+8),32+48*v,'#ff7028',(1-v)*v*2.46)
 }
 sparks(c,ix,my,p-.31,ink,61,.77)
}

function magicCard(c,red,index,w,angle,face){
 c.save();c.rotate(angle)
 const h=w*1.44,ink=index%2?'#ba2534':'#142441'
 const depth=1+.14*sin(PI*face)
 c.scale(depth*max(.02,abs(cos(PI*face))),depth)
 chip(c,-w*.5,-h*.5+7,w,h,w*.07,'#744423','#c69156',3)
 c.save();chip(c,-w*.5,-h*.5,w,h,w*.07,'#fff3d2');c.clip()
 const img=atlases.wizard
 if(face<.5)c.drawImage(img,red?img.width/2:0,0,img.width/2,img.height,-w*.5,-h*.5,w,h)
 else{
   const suit=['♠','♥','♣','♦'][index]
   chip(c,-w*.5,-h*.5,w,h,w*.07,lin(c,0,-h*.5,0,h*.5,'#fdf7da','#fffef3','#e9cb93'))
   chip(c,-w*.45,-h*.459,w*.9,h*.918,w*.035,null,'#a56b25',2.5)
   for(let k=0;k<2;k++){
    c.rotate(PI)
    label(c,'A',-w*.32,-h*.343,w*.237,ink)
    label(c,suit,-w*.32,-h*.219,w*.179,ink)
   }
   for(let j=0;j<2;j++){
     c.rotate(PI)
     c.beginPath();c.moveTo(-w*.384,h*.24)
     c.bezierCurveTo(-w*.39,h*.41,-w*.11,h*.36,w*.15,h*.41)
     stroke(c,'#b1803f',w*.007)
     flare(c,0,h*.383,w*.04)
     for(let i=0;i<18;i++){
       const a=i*PI/9
       line(c,w*.27*cos(a),w*.37*sin(a),w*.311*cos(a),w*.423*sin(a),'#ca862668',w*.005)
     }
   }
   c.save();c.rotate(PI/4)
   chip(c,-w*.245,-w*.245,w*.49,w*.49,7,null,'#cc9953',2)
   c.restore()
   label(c,suit,0,1,w*.626,ink,'#be8f4d',2.6)
   flare(c,.064*w,-.095*w,.04*w,red?'#fc6a35':'#56bfff')
 }
 c.restore();chip(c,-w*.5,-h*.5,w,h,w*.07,null,'#fff0bd',3)
 c.restore()
}
function theatre({c,t,id,x,W,live,action,step,alt}){
 const red=id==='ace',n=red?4:3,w=live?min(W*(red?.313:.396),289):min(W*(red?.304:.36),374)
 const hue=red?'#ffb855':'#b599ff'
 for(let side of [-1,1]){
   const X=x+side*W*.32,dx=cos(t*1.7)*side*184
   const g=lin(c,X,0,x+dx,701,hue+'77',hue+'00')
   c.beginPath();c.moveTo(X,0);c.lineTo(x+dx-156,696);c.lineTo(x+dx+156,696);c.fillStyle=g;c.fill()
 }
 const room=live&&step>0
 shadow(c,x,live?594:742,.48*W)
 for(const i of (red?[0,1,2,3]:[0,2,1])){
   const offset=i-(n-1)/2
   const spread=live?fade(-.04+i*.056,.43+i*.056,t):1
   const flip=room?fade(i*.089,.53+i*.089,action):0
   const face=!room?0:alt?flip:1-flip
   const u=x+offset*w*(red?.478:.5)*spread
   const v=(live?385:406)+offset*offset*21-69*sin(flip*PI)+294*(1-spread)+9*cos(t*2.1+i)
   c.save();c.translate(u,v);c.scale(.72+.28*spread,.72+.28*spread)
   magicCard(c,red,red?i:0,w,offset*.244*spread-.21*(1-spread),red||i===1?face:0)
   c.restore()
   flare(c,u+w*.22,v-w*.636,(.5+.5*sin(4*t+i*1.87))*26,hue)
 }
 if(alt)sparks(c,x,380,action-.23,'#ffc777',61,1.22)
 sweep(c,t,x,426,W,768,'#ffe698',58,1.4)
}
function hud({c,W,id}){
 // Match the original HUD slots even on a cold load without the icon CDN.
 const dx=W/648
 c.save();c.scale(dx,dx)
 if(id==='paws')for(let n=0;n<5;n++){
    c.save();c.translate(45+n*39,45)
    c.beginPath();c.moveTo(0,15);c.bezierCurveTo(-33,-2,-11,-24,0,-9)
    c.bezierCurveTo(11,-24,33,-2,0,15)
    c.fillStyle=lin(c,-6,-11,4,13,'#ffbed6','#fa466f','#bd1336');c.fill()
    stroke(c,'#ffffea',1.75)
    oval(c,-7,-7,4,1.9,'#fff0f8',-.59)
    c.restore()
 }
 const x=id==='fishing'?533:551
 circle(c,x,46,16,'#b86703')
 circle(c,x,44,15,lin(c,x-12,35,x+12,56,'#ffebb9','#e39909','#ffe35c'))
 circle(c,x,44,11,'#dd7b09');circle(c,x+1,45,10,'#ffb313')
 flare(c,x-1,44,8.5)
 c.restore()
}
function mahjong({c,t,id,x,W,live,action,step,alt}){
 const cold=id==='ice',ink=cold?'#a4eeff':'#ffd051',slot=cold?1:0
 if(!live){
  shadow(c,x,708,365,.76)
  glow(c,x,407,390,ink,.4)
  prop(c,'emblems',slot,x,402+14*sin(t*2),682,683,.072*sin(t*1.7))
  flare(c,x+(cold?-91:128),401,23+8*cos(t*3.2),ink)
 }else{
  c.fillStyle=lin(c,0,0,0,800,'#05101a14',cold?'#11375670':'#002e2097','#00162892')
  c.fillRect(0,0,W,800)
  for(let i=0;i<12;i++)prop(c,'emblems',slot,x+(.067*W)*(i-5.5),92,.081*W,99,.021*sin(t*2+i))
  const cy=cold?323:412
  if(cold){
    c.save();c.translate(x,cy);c.rotate(.32*t)
    for(let i=0;i<6;i++){
      c.rotate(T/6)
      line(c,0,0,0,-164,'#84e7ff51',16);line(c,0,0,0,-166,'#efffffdd',3)
      for(let j=0;j<3;j++)for(let dir of [1,-1]){
        line(c,0,-63-j*29,31*dir,-92-j*29,'#ccefff99',5)
      }
      flare(c,0,-166,12,ink)
    }
    c.restore()
  }else{
    for(let i=0;i<14;i++){
      const a=T*i/14+t*.19
      const r=112+43*bell(action,.29,.17)
      c.save();c.translate(x,cy);c.rotate(a)
      c.beginPath();c.moveTo(0,0);c.bezierCurveTo(-36,-63,-40,-98,0,-r-36)
      c.bezierCurveTo(40,-98,36,-63,0,0);c.fillStyle=lin(c,0,-r,0,0,'#ffe480ac','#00765084')
      c.fill();stroke(c,'#ffde75a5',2);c.restore()
    }
  }
  const strength=step?bell(action,.3,.2):0
  glow(c,x,cy,258+95*strength,ink,.45+.41*strength)
  const txt=alt?(cold?'七对':'胡'):cold?'听':'胡'
  const size=(cold?123:181)*(1+.26*strength)
  label(c,txt,x,cy+9,size,'#432313',cold?'#001f64':'#6c1e04',12)
  label(c,txt,x,cy,size,lin(c,x,cy-65,x,cy+74,'#ffffea',cold?'#e7feff':'#ffea76',cold?'#81e8ff':'#eaa525'),cold?'#247ab2':'#c06706',3.7)
  if(alt)sparks(c,x,cy,action-.08,ink,75,1.24)
 }
 if(cold)flecks(c,W,t,54,'snow')
 else sweep(c,t,x,435,W,685,'#ffdc80',66,1.5)
}
function radar(c,x,y,r,t){
 c.save();c.translate(x,y);c.globalCompositeOperation='screen'
 for(let i=0;i<4;i++){
   c.beginPath();c.arc(0,0,r*(i+1)/4,0,T);stroke(c,'#a4ffc87a',1)
 }
 c.rotate(t*1.7)
 for(let i=0;i<28;i++){
   c.beginPath();c.moveTo(0,0);c.arc(0,0,r,-1.4+i*.05,-1.35+i*.05)
   c.fillStyle='rgba(94,252,152,'+(i/58)+')';c.fill()
 }
 line(c,0,0,r,0,'#93ff9a',3.5)
 c.restore()
}
function strategy(s){
 const {id,c,W,x,t,live,action,scene,host,alt}=s
 if(!live){
   const isGo=id==='gomoku'||id==='bloom',isXq=id==='xiangqi'||id==='seal',isScan=id==='scan'
   const slot=themes[id][1]
   const size=isGo?min(727,W*.69):isXq?615:643
   const cy=isGo?439:isXq?406:398
   shadow(c,x,695,351)
   if(isGo){
     for(let j=0;j<10;j++){
       line(c,0,477+34*j,W,477+34*j,'#40211567',3)
       line(c,x+133*(j-4.5),477,x+171*(j-4.5),814,'#41251682',3)
     }
   }
   prop(c,isGo?'emblems':'arsenal',slot,x,cy,size,size)
   if(isXq){
     const glyph=id==='seal'?'将':'車',gold=id==='seal'
     c.save();c.translate(x,cy-size*.094);c.scale(1,.77)
     label(c,glyph,0,0,316,gold?'#e7b769':'#a3291d',gold?'#fedf8d':'#612118',4.2)
     c.restore()
   }
   if(isScan)radar(c,x+31,cy-40,212,t)
   if(id==='bloom')flecks(c,W,t,25)
   else sweep(c,t,x,341,W,626,isScan?'#89ffd0':'#ffe4af',28,1.22)
   flare(c,x-size*.27,cy-size*.35,18+16*sin(3*t)**2,isScan?'#91ffd3':'#ffd896')
   return
 }
 }
function pulse(c,x,y,t,ink){
 if(t<0||t>1)return
 c.save();c.globalAlpha=1-fade(.2,1,t)
 c.beginPath();c.arc(x,y,16+76*t,0,T);stroke(c,ink,4-t*3)
 for(let i=0;i<10;i++){
   const a=i*T/10,r=16+63*t
   flare(c,x+r*cos(a),y+r*sin(a),9*(1-t),ink)
 }
 c.restore()
}
const painters={paws:skyTrail,spring:skyTrail,panda:grove,fete:grove,fishing:aquarium,ocean:aquarium,zombie:encounter,fire:encounter,
 joker:theatre,ace:theatre,sichuan:mahjong,ice:mahjong,gomoku:strategy,bloom:strategy,xiangqi:strategy,seal:strategy,junqi:strategy,scan:strategy}

 if (mode==='actor') return (c,x,y,size,t,flip,action)=>prop(c,actorName,slot,x,y,size,size,0,flip,t,action)
 const live=!!step&&!['gomoku','xiangqi','junqi','bloom','seal','scan','sichuan','ice'].includes(id)
 return {moving:motion,draw(c,t){
   const H=800,W=cv.width*H/cv.height
   c.scale(cv.width/W,cv.height/H)
   const s={id,c,W,H,moving:motion,large:mode!=="thumb",x:W/2,y:H/2,t:motion?t:1.67,live,action:motion?t:.9,step,prev:Math.max(0,step-1),alt:step%2===1,stage:step%3}
   background(s,bg,slot)
   painters[id](s)
   if(step&&!live) {
     if(id==='scan')radar(c,W/2,402,211,t)
     pulse(c,W/2,415,t*.68,id==='ice'?'#c1f9ff':'#ffe8a9')
   }
 }}
}
module.exports={files,create,themes}
