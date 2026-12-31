const {arcEllipse,surface,mask,clip}=require("../../utils/atelier-art/brush")
const {PI,min,max,cos,sin,sqrt,pow,floor,abs,exp,atan2}=Math,TAU=PI*2
const scripts={
  luna:['gala',0,'wings'], bloom:['gala',1,'treasures'], gold:['gala',2], flight:['gala',3,'treasures'],
  volcano:['wonder',0], dive:['wonder',1,'folklore'], castle:['wonder',2,'treasures'], parade:['wonder',3,'travel','folklore'],
  cup:['aura',0,'treasures'], grotto:['aura',1,'travel'], skater:['aura',2,'travel'], fortune:['aura',3,'travel','folklore'],
  dragon:['dawn',0,'folklore']
}

function files(kind,id){
 const [bg,,...extra]=scripts[id]
 return [bg,...extra].map(k=>'dress-'+k)
}
function create({cv,images,kind,id,motion,mode}){
 const pictures={}
 files(kind,id).forEach((k,i)=>pictures[k.slice(6)]=images[i])
const random=i=>{const v=sin(i*317.561+421.3)*815.513;return v-floor(v)}
const clamp=x=>min(1,max(0,x)),mix=(a,b,v)=>a+(b-a)*v
const ease=(a,b,t)=>{const p=clamp((t-a)/(b-a));return p*p*(3-2*p)}
const out=(a,b,t)=>1-pow(1-clamp((t-a)/(b-a)),3)
const bell=(t,p,w)=>exp(-((t-p)**2)/(w*w))
const loop=(t,len=1)=>t-len*floor(t/len)
function stops(g,...colors){
 colors.forEach((color,i)=>typeof color==='string'?g.addColorStop(i/(colors.length-1),color):g.addColorStop(...color))
 return g
}
function linear(c,x,y,X,Y,...colors){return stops(c.createLinearGradient(x,y,X,Y),...colors)}
function dot(c,x,y,r,ink){
 c.beginPath();c.arc(x,y,max(r,0),0,TAU);c.fillStyle=ink;c.fill()
}
function ellipse(c,x,y,w,h,ink,r=0){
 c.beginPath();arcEllipse(c,x,y,max(w,0),max(h,0),r,0,TAU);c.fillStyle=ink;c.fill()
}
function line(c,ink,width=1){
 c.strokeStyle=ink;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke()
}
function path(c,v,ink,width){
 c.beginPath();c.moveTo(v[0],v[1])
 for(let i=2;i<v.length;i+=2)c.lineTo(v[i],v[i+1])
 if(width)line(c,ink,width)
 else{c.closePath();c.fillStyle=ink;c.fill()}
}
function glow(c,x,y,r,ink,a=1,s=1){
 if(a<=0||r<.1)return
 c.save();c.translate(x,y);c.scale(1,s);c.globalCompositeOperation='screen';c.globalAlpha*=clamp(a)
 c.fillStyle=stops(c.createRadialGradient(0,0,0,0,0,r),ink,[.23,ink+'93'],[.55,ink+'35'],ink+'00')
 c.fillRect(-r,-r,r*2,r*2);c.restore()
}
function star(c,x,y,r,ink='#ffd46a',s=1){
 if(r<.1)return
 glow(c,x,y,r*1.7,ink,.54)
 c.save();c.translate(x,y);c.scale(r,r*s)
 c.beginPath();c.moveTo(1,0)
 for(let i=0;i<4;i++){c.quadraticCurveTo(.036,.036,0,1);c.rotate(PI/2)}
 c.fillStyle='#ffffef';c.fill();c.restore()
}
function mote(c,t,n,ink,x0=0,x1=900,y0=10,y1=550,size=1){
 c.save()
 for(let i=0;i<n;i++){
  const p=loop(random(i)+t*(.13+.11*random(i+40)))
  const x=mix(x0,x1,random(i+307))+19*sin(TAU*p+i),y=mix(y1,y0,p)
  const r=size*(.46+2.5*random(i+644))*sin(PI*p)
  c.globalAlpha=.34+.56*(.5+.5*sin(i+t*4))
  if(i%11)dot(c,x,y,r,ink)
  else star(c,x,y,4*r,ink)
 }
 c.restore()
}
// Atlas-space pivots. Rigid parts rotate from a seam, with the small root
// overlap hidden behind the harness, sleeve, or mane. No camera animation.
const rigs={}
function figure(id,t,img,l,r,w,h){
 if(id==='plane'||id==='sled')return
 if(!rigs[id]){
  const canvas=(W=w,H=h)=>surface(W,H)
  const base=canvas(),b=base.getContext('2d'),limbs=[]
  b.drawImage(img,l,r,w,h,0,0,w,h)
  function add(x,y,path,move,front=false){
   const bone=canvas(),p=bone.getContext('2d'),contour=mask(path)
   p.translate(-l,-r);clip(p,contour);p.drawImage(base,l,r)
   b.save();b.translate(-l,-r);clip(b,contour);b.clearRect(l,r,w,h);b.restore()
   limbs.push({x,y,bone,move,front})
  }
  if(id==='deer'){
   add(802,1006,'M611 944L744 942Q859 984 810 1049L835 1208H611Z',v=>[.3*sin(v*6.7),13,-4])
   add(1080,1005,'M1032 1027Q1057 982 1106 974L1160 953H1226V1150H1032Z',v=>[.28*sin(v*6.7+2.21),-9,-6])
   add(779,906,'M695 808L774 800L806 904L757 944H695Z',v=>[.22*sin(9*v),5,4])
  }
  if(id==='pilot'){
   add(213,174,'M9 107L210 106Q255 182 219 223L132 228H9Z',v=>[.22*cos(v*5.1),6,0],true)
   add(465,286,'M455 220L626 248V375L491 350L432 302Z',v=>[-.27*cos(v*5.1-.35),-6,-3])
  }
  if(id==='drake'){
   // The tail flick follows the turn of the head and the neck.
   add(185,448,'M30 390H148L197 468L230 490H361V627H30Z',v=>[.24*cos(v*4.3-1.62),9,-3])
   add(248,147,'M217 0H626V304L437 302L343 232L251 191Q223 151 217 0Z',v=>[.095*sin(4.3*v),-10,4],true)
  }
  if(id==='lamp')add(312,1036,'M161 1035H467V1254H161Z',v=>[.32*sin(v*3.25-1.3),0,-4])
  if(id==='wealth'){
   add(974,306,'M868 208L1071 213Q1117 366 990 344L877 344Z',v=>[.061*sin(v*5),0,-17*bell(loop(v,1.5),.81,.24)],true)
   add(973,416,'M937 409H1007V538H937Z',v=>[.12*sin(v*4),0,0],true)
  }
  if(id==='bouquet'){
   add(879,432,'M761 445Q854 454 912 405L881 510L831 591H734Z',v=>[.145*sin(v*4),7,-6])
   add(969,443,'M941 427L1022 466L1121 470V604H1007L962 540Z',v=>[.134*sin(v*4-.76),-5,-6])
  }
  rigs[id]={base,limbs,canvas:canvas(w+120,h+120)}
 }
 const {base,limbs,canvas}=rigs[id],a=canvas.getContext('2d')
 a.setTransform(1,0,0,1,60-l,60-r);a.clearRect(l-60,r-60,w+120,h+120)
 const play=({x,y,bone,move})=>{
  const [angle,X,Y]=move(t)
  a.save();a.translate(x+X,y+Y);a.rotate(angle);a.drawImage(bone,l-x,r-y);a.restore()
 }
 for(const limb of limbs)if(!limb.front)play(limb)
 if(id==='wealth'){
   ellipse(a,971,283,98,66,'#831d0c')
   // Keep the robe under the raised ingot.
   a.drawImage(img,925,379,93,23,875,315,190,30)
 }
 a.drawImage(base,l,r)
 for(const limb of limbs)if(limb.front)play(limb)
 if(id==='bouquet'){
   for(const [i,[x,y,rad]] of [[806,264,61],[1095,217,79],[814,133,55],[946,228,72]].entries()){
     const open=out(.4+.18*i,2.1+.21*i,t),size=rad*(.7+.33*open+.017*sin(3*t+i))
     a.save();a.translate(x,y);a.rotate(.47*(1-open))
     a.beginPath();a.arc(0,0,size,0,TAU);a.clip()
     a.drawImage(img,x-rad,y-rad,2*rad,2*rad,-size,-size,size*2,size*2)
     a.restore()
   }
 }
 if(id==='cake'){
   for(const [i,[x,y]] of [[287,901],[206,1106],[396,1105],[532,1093]].entries()){
     const v=loop(t*.42+i*.31),h=38*v*v
     a.save();a.globalAlpha=ease(0,.33,v)*ease(1,.82,v)
     const g=linear(a,x-10,0,x+10,0,'#ac432a','#ffaf99','#dc6251','#9e3725')
     a.fillStyle=g;a.fillRect(x-7,y-17,14,18+h)
     ellipse(a,x,y+h,10,14,g);ellipse(a,x+2,y+h+4,3,4,'#ffdcc8')
     a.restore()
   }
 }
 if(id==='prism'||id==='trophy'||id==='pilot'){
   const phase=loop(t*.65),x=l+w*(-.28+1.56*phase),y=r+h/2
   a.save();a.globalCompositeOperation='source-atop'
   const g=linear(a,x-65,y,x+66,y+47,'#ffffff00',[.45,'#fffec786'],[.59,'#ffffff33'],'#ffffff00')
   a.fillStyle=g;a.fillRect(l,r,w,h);a.restore()
 }
 return canvas
}
function sprite(c,t,id,x,y,w,h,angle=0,alpha=1){
 if(w<.1||h<.1||alpha<=0)return
 const [f,sx,sy,sw,sh]=sprites[id],img=pictures[f]
 c.save();c.translate(x,y);c.rotate(angle);c.globalAlpha*=clamp(alpha)
 const k=Math.min(w/sw,h/sh)
 const art=figure(id,t,img,sx,sy,sw,sh)
 if(art)c.drawImage(art,-art.width*k/2,-art.height*k/2,art.width*k,art.height*k)
 else c.drawImage(img,sx,sy,sw,sh,-sw*k/2,-sh*k/2,sw*k,sh*k)
 c.restore()
}
const sprites={
 plane:['treasures',4,54,616,493], bouquet:['treasures',632,3,616,601],
 cake:['treasures',8,605,613,618], trophy:['treasures',640,606,599,628],
 pilot:['travel',7,34,619,522], wealth:['travel',714,8,459,611],
 prism:['travel',134,621,361,612], sled:['travel',600,677,653,503],
 drake:['folklore',29,0,597,627], fish:['folklore',626,96,622,395],
 lamp:['folklore',161,627,307,627],deer:['folklore',611,620,615,588]
}
const keyframes={luna:1.61,volcano:1.29,gold:1.34,cup:1.59,parade:1.84,castle:1.02,fortune:1.34,bloom:1.62,
 dragon:1.93,flight:1.68,skater:1.64,grotto:1.69,dive:1.37}

function paint(c,id,t,small=false,overlay=false){
 const [name,region]=scripts[id],image=pictures[name],grid=name==='dawn'?1:2
 const sw=image.width/grid,sh=image.height/grid
 const w=cv.width,h=cv.height,k=max(w/900,h/600)
 c.setTransform(k,0,0,k,w/2-450*k,h/2-300*k)
 c.imageSmoothingEnabled=true
 const z=max(904/(sw-4),604/(sh-4)),dw=(sw-4)*z,dh=(sh-4)*z
 c.drawImage(image,sw*(region%2)+2,sh*(region>>1)+2,sw-4,sh-4,450-dw/2,300-dh/2,dw,dh)
 c.save()
 if(small&&['parade','dive','luna','dragon'].includes(id)){
   const factor=min(1,(id==='parade'?.79:.88)*w/h)
   c.translate(id==='parade'?472:450,300);c.scale(factor,factor);c.translate(-450,-278)
 }
 if(overlay&&id!=='gold'&&id!=='cup'&&id!=='castle'&&id!=='grotto'&&id!=='volcano'){
    c.translate(450,250);c.scale(.86,.86);c.translate(-450,-250)
 }
 effects[id](c,t)
 c.restore()
 c.setTransform(w,0,0,h,0,0)
 if(!small){
   c.fillStyle=linear(c,0,.59,0,1,'#09091c00',[.35,'#09091c29'],[.75,'#080921a1'],'#07071ce8')
   c.fillRect(0,.59,1,.41)
 }
 c.setTransform(1,0,0,1,0,0)
}
function trail(c,point,t,span,ink,width=4){
 const p=point(t)
 c.save();c.globalCompositeOperation='lighter'
 c.beginPath()
 for(let i=0;i<=38;i++){
  const [x,y]=point(t-i/38*span)
  if(i)c.lineTo(x,y);else c.moveTo(x,y)
 }
 const q=point(t-span)
 const g=linear(c,p[0],p[1],q[0],q[1],ink,ink+'84',ink+'00')
 c.globalAlpha=.18;line(c,g,width*4);c.globalAlpha=.4;line(c,g,width*1.8);c.globalAlpha=.9;line(c,g,width*.44)
 c.restore()
}
function beam(c,x,y,X,Y,w,ink,alpha=1){
 c.save();c.globalCompositeOperation='screen';c.globalAlpha*=alpha;const g=linear(c,x,y,X,Y,ink,ink+'90',ink+'00')
 path(c,[x-3,y,x+3,y,X+w,Y,X-w,Y],g)
 glow(c,x,y,27,ink,.8)
 c.restore()
}
function ribbon(c,t,x,y,rx,ry,front,ink='#ffe98f',twist=0){
 const a0=front?0:PI
 c.save();c.translate(x,y);c.rotate(twist)
 c.globalCompositeOperation='screen'
 for(let j=0;j<4;j++){
  const width=[20,6,2.4,1.4][j]
  const offset=[0,1,-5,6][j]
  c.globalAlpha=[.28,.93,.84,.72][j]
  c.beginPath()
  for(let i=0;i<=50;i++){
   const a=a0+PI*i/50
   const X=rx*cos(a),Y=(ry+offset)*sin(a)+24*sin(a*2-t*3)
   if(i)c.lineTo(X,Y);else c.moveTo(X,Y)
  }
  const spin=sin(3*t)
  line(c,linear(c,-rx,0,rx,0,ink+'22',[.49+spin*.44,ink],ink+'44'),width)
 }
 c.restore()
}
function snow(c,t,n){
 c.save()
 for(let i=0;i<n;i++){
  const z=random(i+13),x=loop(random(i)+.04*sin(i+t)-t*(.12+.25*z))*980-40
  const y=loop(random(528+i)+t*(.05+.42*z))*620-10
  c.globalAlpha=.4+random(i+48)*.5
  dot(c,x,y,1+4*z*z,'#fff')
  if(z>.89)glow(c,x,y,16,'#dfefff',.41)
 }
 c.restore()
}
function glimmer(c,t,x,y,r,ink){
 for(let i=0;i<13;i++){
  const u=loop(t*.84+i*.248)
  const a=TAU*random(i+50),rx=.56+.39*random(i)
  star(c,x+cos(a)*r*rx,y+sin(a)*r*.79*rx-u*32,20*pow(sin(PI*u),6),ink)
 }
}
function shower(c,t,x,y,flavor,n){
 for(let i=0;i<n;i++){
   const v=loop(t-.62-.18*random(i+3),2.42)
   const speed=437+random(i+430)*389,z=.38+random(i+830)
   const X=x+(i&1?-1:1)*(32+(140+random(i)*480)*(1-exp(-2.6*v)))
   const Y=y-v*speed+v*v*630
   if(Y>596||X<0||X>900)continue
   c.save();c.translate(X,Y);c.rotate(v*(5+random(i+7)*4)+i)
   c.scale(z,max(.18,abs(cos(v*7+i)))*z)
   const ink=flavor==='sweet'?['#8deef4','#ff8576','#fffbc8','#ffb133','#ff448a'][i%5]:['#fffde7','#f6b642','#de8860','#e1b9ff'][i%4]
   if(flavor==='sweet'&&i%3===1){
     const g=stops(c.createRadialGradient(-4,-4,1,0,0,13),'#ffffeb',ink,'#a52959')
     dot(c,0,0,13,g)
     for(let d=-1;d<=1;d+=2)path(c,[d*11,0,d*23,-9,d*23,9],ink)
   }else{
     c.fillStyle=linear(c,-10,0,8,0,ink,'#fffee9',ink)
     c.fillRect(-7,-3,14,6)
   }
   c.restore()
 }
}

// Each atlas region includes the full silhouette. Register the beak and breast so
// the bird's body stays on its flight path through the whole wingbeat.
const wings=[
 [3,7,402,350,329,228],[417,52,399,309,742,227],[820,189,434,168,1168,223],
 [0,532,395,229,330,563],[411,530,388,276,740,562],[825,526,412,180,1176,558],
 [0,944,400,199,338,1018],[419,855,390,293,751,1016],[837,816,415,329,1178,1017]
]
function bird(c,t,x,y,z,dir){
 const frame=floor(loop(t*1.84)*9)
 const [sx,sy,sw,sh,px,py]=wings[frame]
 c.save();c.translate(x,y+7*sin(t*TAU*1.84));c.scale(z*dir,z)
 c.rotate(.16*sin(t*2.3))
 c.drawImage(pictures.wings,sx,sy,sw,sh,sx-px,sy-py,sw,sh);c.restore()
}
function luna(c,t){
 const y=206-67*out(0,1.18,t)+4*cos(t)
 glow(c,471,y,186,'#ffd9a4',.48)
 c.save();c.translate(471,y);c.rotate(-.78)
 c.beginPath();c.arc(0,0,69,.98,TAU-.98)
 c.arc(40,0,57,4.676,1.607,true)
 c.fillStyle=linear(c,-50,-39,52,56,'#fffbde','#ffe2a4','#fffdf5');c.fill()
 c.restore()
 star(c,486,y-24,20,'#fff3bf')
 for(let i=0;i<4;i++){
  const a=loop(t-i*.46,2.41),p=v=>[1050-980*v-i*184,-70+406*v+29*i]
  if(a>.88)continue
  c.save();c.globalAlpha*=sin(PI*a/.88)
  trail(c,p,a,.25,'#ffe6ba',2);star(c,...p(a),9,'#c0ceff');c.restore()
 }
 for(let i=0;i<36;i++){
  const r=random(i),x=490+108*(r-.5)+(6+.7*i)*sin(t*2+i*4),y=448+i*4.3
  ellipse(c,x,y,3+random(i+57)*18,1.15,'#ffe8c15c')
 }
 const a=out(-.1,1.69,t),b=out(.06,1.52,t)
 bird(c,t+.16,1047-437*b+35*cos(t*2),365-167*b+74*sin(3*b)+16*cos(t*3),.35+.12*b,-1)
 bird(c,t,-104+515*a+46*cos(t*2.17),328-101*a-119*sin(4*a)+24*sin(3*t),.38+.28*a,1)
 mote(c,t,24,'#ffe396')
 for(let i=0;i<25;i++){
   const q=loop(random(i+53)+t*(.12+.17*random(i+5))),z=.42+random(i)
   ellipse(c,810-420*q+135*cos(i)+61*sin(q*7+i),555*q,z*8,z*3.9,'#ffafcbdf',i+q*8)
 }
}
function bloom(c,t){
 const a=out(0,1.12,t),x=450,y=245+(1-a)*189
 glow(c,x,y-66,319,'#ffe9b2',.68)
 ribbon(c,t,x,y+40,316,82,false,'#ffeb94',-.23)
 sprite(c,t,'bouquet',x,y,454,405,-.28*(1-a),a)
 ribbon(c,t,x,y+40,316,82,true,'#ffdf77',-.23)
 for(let i=0;i<24;i++){
   const p=loop(t*(.25+random(i)*.19)+random(i+80)),z=.19+1.19*random(i+90)
   const ax=450+(i%2?-1:1)*(110+random(i+64)*340)+55*sin(p*5.7+i)
   c.save();c.translate(ax,p*690-41)
   c.rotate(p*6+i*2.1);c.scale(z,z*(.19+.87*abs(sin(i+t*3))))
   c.beginPath();c.moveTo(0,10);c.bezierCurveTo(15,6,24,-17,7,-16)
   c.quadraticCurveTo(0,-21,-11,-11);c.bezierCurveTo(-18,3,-9,10,0,10)
   c.fillStyle=linear(c,-11,4,6,-11,'#be164f','#ff779d','#fff0c9');c.fill()
   c.restore()
 }
 glimmer(c,t,450,y,306,'#ffbf62')
}
function firework(c,t,x,y,r,tint,seed){
 if(t<-.46||t>1.46)return
 if(t<0){
  const flight=s=>[x-13*sin(10*s),y-780*s]
  trail(c,flight,t,.14,'#ffcf82',3)
  return star(c,...flight(t),19,tint)
 }
 const fade=1-ease(.56,1.44,t)
 glow(c,x,y,r*1.35,tint,.34*fade);glow(c,x,y,r*.88,'#fff4cd',1-ease(0,.34,t))
 c.save();c.globalCompositeOperation='lighter'
 for(let i=0;i<76;i++){
  const a=i*2.399963+seed,rr=r*sqrt(1-(2*i/76-1)**2)*(.65+.44*random(i))
  const p=v=>{
    const L=rr*(1-exp(-3.64*v))
    return [x+L*cos(a),y+L*sin(a)+v*v*41]
  }
  c.globalAlpha=fade*(.61+.39*sin(i+t*14))
  const [X,Y]=p(t)
  c.beginPath();c.moveTo(X,Y)
  for(let j=1;j<=7;j++)c.lineTo(...p(max(0,t-(.13+.14*random(i+80))*j/7)))
  line(c,tint,.85+random(i+23)*1.32)
  dot(c,X,Y,1.48+random(i+60)*1.9,'#fffada')
  for(let j=1;j<=7;j++)dot(c,...p(max(0,t-random(i+j)*.52)),1.6,tint)
 }
 c.restore()
}
function gold(c,t){
 const m=loop(t,2.64)
 firework(c,m-.64,193,190,174,'#ffb942',1)
 firework(c,m-1.08,695,170,188,'#ffda81',2)
 firework(c,m-1.52,326,78,85,'#fff3bd',3)
 firework(c,m-1.84,603,290,78,'#e99b6e',4)
 c.save();c.translate(454,301)
 for(let i=0;i<60;i++){
  c.rotate(PI/30)
  path(c,[0,-57,0,i%5?-54:-47],'#633217',i%5?1:3.4)
 }
 c.rotate((ease(.02,.66,t)-1)*TAU)
 path(c,[0,10,-3,-21,0,-47,3,-21],'#5c210a')
 c.rotate((1-ease(0,.72,t))*4.34)
 path(c,[0,8,-4,-23,0,-35,4,-23],'#583111')
 dot(c,0,0,5,'#682b0c');dot(c,0,0,2,'#f4d386')
 c.restore()
 glow(c,454,301,200,'#ffc363',.32+bell(t,.74,.15)*.64)
 star(c,518,290,22*pow(.5+.5*cos(t*4),2),'#ffdd77')
 mote(c,t,26,'#ffe1a4')
}
function flight(c,t){
 const pos=v=>{
   const u=out(0,1.54,v)
   return [-130+u*581+38*sin(v*3.21),420-166*u-159*sin(5*u)+26*cos(2.7*v)]
 }
 const [x,y0]=pos(t),a=out(0,1.38,t),y=y0-136*a
 const scale=.16+.65*a,angle=-.14+.15*cos(3.17*t)+.4*(1-a)
 const w=616*scale,h=493*scale
 c.save();c.translate(x,y);c.rotate(angle)
 for(let k=-1;k<=1;k++){
   c.beginPath();c.moveTo(-w*.41,6)
   c.bezierCurveTo(-w*.74,67+k*14,-w*.81,7+k*15,-776,-137+37*sin(t)+k*37)
   line(c,linear(c,-w*.41,0,-663,0,'#fffbe9d9','#fffcef28'),6+4*(1-abs(k)))
 }
 sprite(c,t,'plane',0,0,w,h)
 c.save();c.translate(277*scale,14*scale)
 c.scale(scale*.4,scale);c.rotate(32*t)
 const g=stops(c.createRadialGradient(0,0,0,0,0,158),'#9a550c77','#ffedad24','#fffce047')
 dot(c,0,0,156,g)
 for(let i=0;i<3;i++){
   c.rotate(TAU/3)
   ellipse(c,0,-80,12,76,'#88342195',.04)
   c.beginPath();c.arc(0,0,152,4,4.65);line(c,'#fff4bd',5)
 }
 c.restore();dot(c,277*scale,14*scale,9,'#f7c25f');star(c,273*scale,11*scale,15,'#ffeb94')
 star(c,-w*.21,-h*.41,9+13*abs(cos(t*2)),'#fff4d7')
 c.restore()
 glow(c,76,314,195,'#ffba64',.71)
 for(let i=0;i<28;i++){
  const r=random(10+i)
  glow(c,loop(i*.325-t*.65)*1320-180,495+75*r,65+124*r,'#ffe8cc',.64,.48)
 }
}
function volcano(c,t){
 const u=loop(t-.2,2.41),pulse=bell(u,.62,.34)
 glow(c,442,207,125+195*pulse,'#ff5918',.7+.22*sin(t*12))
 c.save()
 for(let i=0;i<224;i++){
   const s=u-.09-.56*random(90+i)
   if(s<0||s>1.28)continue
   const z=random(i),vx=(random(i+101)-.5)*(i%7?820:1300),vy=-(192+z*564)
   const x=444+39*sin(i*26)+vx*s,y=202+s*vy+693*s*s,r=i%12===0?5+6*z:1.3+2.3*z
   if(y<0||y>570)continue
   c.globalAlpha=1-ease(.87,1.32,s)
   path(c,[x,y,x-.067*vx,y-.067*(vy+1386*s)],'#ff5e17a8',r*.88)
   glow(c,x,y,4.7*r,'#ff6216',.86)
   dot(c,x,y,r*1.04,'#ffe394')
   if(i%12===0){
    c.save();c.translate(x,y);c.rotate(i+s*10)
    path(c,[-r,-r*.3,r*.33,-r*.91,r,r*.5,-r*.35,r*.82],linear(c,-r,-r,r,r,'#ffc557','#8c2609','#150c18'))
    c.restore()
   }
 }
 c.restore()
 for(let i=0;i<16;i++){
  const p=loop(t*2+random(i)),x=444+26*sin(i*2)+sin(6*p+i)*27,y=203-p*(98+95*pulse)
  glow(c,x,y,47*(1-p),'#ff7919',.66,1.4)
 }
 glow(c,441,204,257,'#ffaf27',.9,.097)
 mote(c,t,38,'#ffad45',-25,925,12,580)
}

// The caudal fin swings at its own joint. Bubbles wake behind the tail before
// buoyancy, refraction and the overhead current pull them toward the surface.
function swim(c,t,x,y,z,turn,tilt){
 c.save();c.translate(x,y);c.rotate(tilt);c.scale(z*turn,z)
 const img=pictures.folklore
 c.save();c.translate(-146,4);c.rotate(.21*sin(t*9))
 c.drawImage(img,626,177,174,232,-170,-120,174,232)
 c.restore()
 c.drawImage(img,786,96,463,395,-156,-199,463,395)
 glow(c,103,-106,121,'#ffc96a',.16+.12*sin(t*6),.31)
 star(c,210,-34,6+4*sin(3*t),'#f8dba6')
 c.restore()
}
function dive(c,t){
 for(let i=0;i<17;i++){
  const x=270+i*26+30*cos(1.3*t+i)
  beam(c,x,0,x+(i-7)*36+56*sin(i*.3+t),520,33+24*sin(i),'#9dfde9',.09+.07*cos(i+t))
 }
 for(let i=0;i<9;i++){
   const x=loop(.88+i*.138-t*.093)*1020-60
   swim(c,t+i,x,189+40*sin(i*2+t*3),.05+.05*random(i),-1,.04*sin(5*t+i))
 }
 const a=out(-.04,1.72,t)
 swim(c,t+.21,971-342*a+35*sin(t*1.53),154+96*(1-a)+19*sin(1.9*t),.22+.14*a,-1,-.15+.21*cos(3*t))
 swim(c,t,-174+588*a+49*cos(2.41*t),358-61*a+28*sin(t*1.87), .31+.35*a,1,.17*sin(3*t))
 for(let i=0;i<32;i++){
  const q=loop(.3*t+random(i+442)),r=(i%6?3:10)+random(i)*13*q
  const x=random(i+4)*961-29+20*cos(q*10+i),y=620-670*q
  c.save()
  c.globalAlpha=.48+.52*random(i)
  const g=stops(c.createRadialGradient(x,y,0,x,y,r),'#00305519',[.7,'#61cce529'],[.96,'#ccf8ff8d'],'#ffffffca')
  dot(c,x,y,r,g)
  ellipse(c,x-r*.34,y-r*.61,.26*r,r*.115,'#fffefa',-.55)
  c.beginPath();c.arc(x,y,r*.8,.82,1.76);line(c,'#6eecff',r*.079)
  c.restore()
 }
 mote(c,t,54,'#eaf9ff',0,900,40,561,.6)
}
function castle(c,t){
 const lift=out(.1,.91,t),bounce=bell(t,.7,.15)
 ellipse(c,450,390,186*lift,19*lift,'#99403169')
 const h=286+6*bounce
 glow(c,450,256,305,'#fff0c6',.38)
 shower(c,t,450,326,'sweet',35)
 sprite(c,t,'cake',450,393-h/2+212*(1-lift),h*1.11,h,0,lift)
 const y=406-h
 const l=out(.69,1.13,t)
 if(l>0){
  c.save();c.translate(452,y+26);c.scale(l,l)
  c.fillStyle=linear(c,-7,0,7,0,'#d5758d','#fff5e2','#b73562');c.fillRect(-7,-56,14,58)
  for(let i=0;i<4;i++)path(c,[-7,-12*i,-7,-5-12*i,7,-12-12*i,7,-7-12*i],'#f36b83')
  path(c,[0,-56,0,-66],'#7c4537',3)
  c.translate(0,-79);c.rotate(.19*sin(t*10))
  glow(c,0,-3,52,'#ffb132',.91)
  ellipse(c,0,0,11,19+3*sin(t*5),'#ff8a18')
  ellipse(c,0,5,7,13,'#fff8bf');c.restore()
 }
 glimmer(c,t,450,270,254,'#ffdbbf')
}
function parade(c,t){
 const a=out(-.09,1.64,t),beat=t*6.7
 const jump=81*bell(t,.68,.3)
 const x=725*a-268+41*sin(t*2.8),y=379-jump-59*a+7*sin(beat)
 c.save();c.translate(x,y);c.rotate(-.15+.16*sin(beat*.53))
 const z=.47+.48*a
 c.scale(z,z)
 trail(c,v=>[-326+v*650,-67*sin(5*v)+89],0,1.38,'#ffc25b',5)
 for(let i=0;i<36;i++){
  const p=loop(random(i)+t*1.24)
  const x0=169-740*p,y0=64+170*p*p-120*p*random(i+22)
  dot(c,x0,y0,random(i+478)*4,'#edfbffff')
 }
 const dx=181+14*cos(beat),dy=-43+26*sin(beat+.94)
 for(let j=0;j<2;j++){
   c.beginPath();c.moveTo(-89,6+j*5);c.quadraticCurveTo(48,-26+50*sin(beat+j*.22),dx+72,dy-8+j*6)
   line(c,'#722417',5);line(c,'#ffcd7d',1.48)
 }
 sprite(c,t,'deer',dx,dy,309,295,.13*sin(beat+.48))
 sprite(c,t,'sled',-186,-3+9*cos(beat),310,241,.04*sin(beat))
 star(c,dx+47,dy-24,12+9*sin(t*7),'#ffeb9a')
 star(c,-166,-63,19,'#ffdf87')
 c.restore()
 for(let i=0;i<4;i++)glow(c,235+i*114,67+15*sin(i+t),154,'#4fd6ab',.18+.13*cos(i+t),.44)
 snow(c,t,52)
}
function cup(c,t){
 const u=ease(.04,.88,t)
 const bounce=t<.88?0:45*abs(sin((t-.88)*12))*exp(-(t-.88)*7)
 const y=-422+888*u-bounce
 for(let side of [-1,1]){
  for(let i=0;i<2;i++){
   const x=450+side*(260+122*i),target=450-side*(232*cos(t*2.2+i*2.3))
   beam(c,x,5,target,504,94,i?'#ffc26c':'#ffecb0',.32+.16*sin(t+i))
   glow(c,target,463,119,'#ffa651',.22,.21)
  }
 }
 ellipse(c,450,471,138,13,'#160b20b0')
 glow(c,450,255,264,'#ffaf3e',.32+bell(t,.91,.19)*.54)
 if(t>.75)shower(c,t-.26,450,382,'gold',41)
 for(let side of [-1,1]){
  c.save();c.translate(450,279);c.scale(side,1)
  const grown=ease(.73,1.36,t)
  if(grown>0){
   c.beginPath();arcEllipse(c,0,0,257,182,0,1.25,1.25-2.13*grown,true)
   line(c,linear(c,135,-191,229,171,'#8e4928','#fff0ac','#b86924','#ffeb82'),3.5)
  }
  for(let i=0;i<13;i++){
    const a=1.18-i*.157,x=257*cos(a),y=182*sin(a)
    const p=out(.81+i*.035,1.06+i*.035,t)
    if(p<=0)continue
    for(let j=0;j<2;j++){
     c.save();c.translate(x,y)
     const vein=atan2(-182*cos(a),257*sin(a))
     c.rotate(vein+(j?.65:-.6)+.11*cos(i*.67+t*2))
     const length=p*(.76+.26*cos(a))
     c.scale(length,j?length:-length)
     const g=linear(c,22,-9,27,10,'#ffeca5','#ffc15d','#f8d487','#b56831','#ffdb70')
     c.beginPath();c.moveTo(0,0);c.bezierCurveTo(12,-9,29,-13,47,-3)
     c.quadraticCurveTo(23,16,0,0);c.fillStyle=g;c.fill()
     c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(29,-5,46,-3)
     line(c,'#fff0bd',1.4)
     c.restore()
    }
    star(c,x,y,6*p*(1+.8*cos(t*4+i)), '#ffdc74')
  }
  c.restore()
 }
 sprite(c,t,'trophy',450,y-191,383,380,.17*(1-u))
 glow(c,456,y-304,46,'#4985ff',.32+.31*cos(t*4))
 glow(c,452,463,250,'#ffb535',bell(t,1,.11),.18)
 star(c,348,y-341,16+21*sin(t*3)**4,'#ffe784')
 star(c,452,y-301,23*abs(cos(3*t)),'#92caff')
}
function grotto(c,t){
 const a=ease(0,.72,t),cy=234
 glow(c,450,cy,303,'#8e4dff',a*.53)
 c.save();c.translate(450,cy)
 // Spiral dust and ionized gas accelerate toward the throat of the portal.
 c.save()
 c.beginPath();c.arc(0,0,157,0,TAU);c.clip()
 c.globalCompositeOperation='lighter'
 for(let j=0;j<32;j++){
   const angle=t*1.68+TAU*random(j),phase=j*.74+t*2.6
   const l=3.17+2.02*random(300+j)
   const p=(s)=>{
     const r=(153+12*cos(phase+s*6.26))*s*a
     const theta=angle+l*s
     return [r*cos(theta),r*sin(theta)]
   }
   c.beginPath();c.moveTo(0,0)
   for(let n=1;n<=32;n++)c.lineTo(...p(n/32))
   const tint=j%3?'#8a65ef':'#25e0ff'
   const g=stops(c.createRadialGradient(0,0,3,0,0,158),tint+'00',tint+'2d',tint+'8f',tint+'00')
   c.globalAlpha=.17;line(c,g,6+18*random(j+4))
   c.globalAlpha=.62;line(c,g,.7+1.8*random(j+9))
   c.globalAlpha=.85
   for(let n=0;n<8;n++){
     const s=loop(random(j*17+n)-.42*t)
     dot(c,...p(s),2*random(j*8+n),n%3?tint:'#e6efff')
   }
 }
 c.restore()
 for(const side of [1,-1]){
  c.save();c.rotate(side*t*(side===1?.45:.8))
  const radius=side>0?189:156
  for(let i=0;i<36;i++){
    c.rotate(PI/18)
    const v=ease(i*.016,i*.016+.22,t)
    if(!v)continue
    const w=i%3===0?5.8:1.2
    path(c,[0,-radius-2*w,w,-radius,0,-radius+w*2,-w,-radius],side>0?'#ffdf8d':'#67e8ff')
    if(i%6===0)star(c,0,-radius,13*v,side>0?'#ffd472':'#b17bff')
  }
  c.restore()
 }
 c.restore()
 const f=out(.38,1.51,t),y=414-181*f+6*sin(t*3),r=f*268
 beam(c,448,402,450,y-198,123,'#70d9ff',.26)
 glow(c,450,y,171,'#bf81ff',.54)
 sprite(c,t,'prism',450,y,r*.83,r,.1*sin(t*1.9))
 for(let j=0;j<18;j++){
   const z=(j+1)/18,h=40+z*31*cos(j+t*5)
   glow(c,450+22*sin(j+t),472+58*z,h,'#9843ff',.33,.1)
 }
 star(c,450,y,27*f,'#faf1c1')
 star(c,450,y-r*.47,21*f,'#86eaff')
 glow(c,450,493,176,'#885eff',.6,.232)
 for(let i=0;i<46;i++){
  const x=456+135*cos(i*8.73+t*.7),q=loop(i*.617+t*.9)
  ellipse(c,x,480+86*q,random(i)*23,1.3,'#d997ff96')
 }
 mote(c,t,22,'#c7c5ff',183,741,44,410)
}
function skater(c,t){
 const speed=out(0,1.37,t)
 const a=bell(t,.57,.38),x=473-620*(1-speed)+107*a+46*cos(t*3)
 const y=286-52*a+22*sin(t*3.74),z=.15+.57*speed,angle=-a*.51+.19*sin(t*4)
 const shoeX=x+(-229*cos(angle)-205*sin(angle))*z,shoeY=y+(205*cos(angle)-229*sin(angle))*z
 const tail=i=>v=>[shoeX+v*740,shoeY-196*sin(v*3.94)*cos(1.4*t)+62*v-i*13]
 for(let i=0;i<3;i++)trail(c,tail(i),0,1.16,['#36e7ff','#8569ff','#f29ce8'][i],9)
 for(let i=0;i<48;i++){
  const q=loop(random(i)-t*(.66+.7*random(i+6)))
  const x=900*q,Y=62+528*random(450+i),n=67*random(i+43)
  path(c,[x,Y,x-n,Y+n*.23],linear(c,x,Y,x-n,Y+n*.23,'#76fdffbb','#36ddff00'),.6+random(i)*2.1)
 }
 c.save();c.translate(x,y);c.rotate(angle);c.scale(z,z)
 for(const shift of [-169,145]){
  beam(c,shift,216,shift-95,384,77,'#2df2ff',.81)
  glow(c,shift,216,69,'#26efff',.73,.72)
 }
 sprite(c,t,'pilot',0,0,620,522)
 star(c,83,-168,17+12*sin(t*4)**2,'#ffd055')
 c.restore()
}
function fortune(c,t){
 const a=out(.13,1.12,t),y=277+263*(1-a)-29*bell(t,.71,.23)
 for(let j=0;j<4;j++){
  const x=[137,276,762,632][j]
  const k=j%2?.57:.98
  const y=k*168+19*sin(j+t*2)
  const a=sin(t*2+j*.8)*.12
  path(c,[x,0,x+14*sin(a),y-87*k],'#a75723',3)
  glow(c,x,y-11*k,134*k,'#ff9b26',.76)
  sprite(c,t,'lamp',x,y,175*k,301*k,a)
 }
 glow(c,450,y,316,'#ffbf34',.64)
 sprite(c,t,'wealth',450,y,352,424,0,a)
 star(c,485,y-55,28*abs(cos(4*t)),'#ffdc7a')
 for(let i=0;i<21;i++){
  const f=loop(t*(.45+random(i)*.38)+random(i+90))
  const x=450+(i%2?-1:1)*(173+298*random(i))+22*sin(f*TAU),y=-46+743*f*f
  const r=10+20*random(i+18)
  c.save();c.translate(x,y);c.rotate(i+t*2);c.scale(r*(.14+.88*abs(cos(7*t+i))),r)
  dot(c,0,0,1.06,'#ad4804')
  dot(c,-.08,-.069,1,linear(c,-.7,-1,.76,.84,'#ffa929','#fff4a2','#f2a20c','#ffdf46'))
  c.beginPath();c.arc(-.08,-.06,.79,0,TAU);line(c,'#b6640a',.06)
  c.fillStyle='#8a400bd0';c.fillRect(-.31,-.31,.48,.49)
  c.restore()
 }
}
function dragon(c,t){
 const point=v=>[616+71*sin(2.89*v+2),237+87*cos(2.89*v+2)]
 const [X,Y]=point(t)
 const a=out(0,1.33,t),s=1-.61*(1-a)
 const x=366+(X-582)*.32-336*(1-a),y=255+(Y-216)*.12+196*(1-a)
 trail(c,point,t,1.54,'#ffd266',6)
 for(let i=0;i<72;i++){
  const v=loop(random(i)+t*.39),[x,y]=point(t-v*.98)
  const r=random(i+55)*4*(1-v)
  dot(c,x+48*v*cos(i*5),y+89*v*sin(i*2),r,'#ffdc92')
 }
 glow(c,x,y,268,'#ffca61',.46)
 ribbon(c,t,x,y+46,327,126,false,'#ffca50',-.26)
 c.save();c.translate(x,y);c.rotate(.094*cos(2.89*t+2)-.46*(1-a));c.scale(s,s)
 sprite(c,t,'drake',0,0,438,446)
 for(let i=0;i<2;i++){
  c.beginPath();c.moveTo(163,-74)
  c.bezierCurveTo(241,-105+36*i,214,-21+13*sin(4*t),177,-46+34*i)
  c.bezierCurveTo(133,-58+43*i,62,4+27*sin(5*t+i),83+28*sin(4*t),44+31*i)
  line(c,linear(c,162,-98,113,52,'#fffcbf','#ffbe4c','#ffad2500'),i?2.9:1.7)
 }
 star(c,122,-104,10+5*sin(t*8),'#ff9027')
 c.restore()
 ribbon(c,t,x,y+46,327,126,true,'#ffca50',-.26)
 const r=30+4*cos(t*6)
 glow(c,X,Y,153,'#ff9d33',.96)
 const g=stops(c.createRadialGradient(X-9,Y-13,0,X,Y,r),'#ffffff','#fff9c6','#ffcc4e','#be6819','#fff4a4')
 dot(c,X,Y,r,g);star(c,X-13,Y-18,24,'#ffedaa')
 for(let i=0;i<28;i++){
  const px=loop(random(i)+.195*t)*1300-180
  glow(c,px,499+97*random(i+7),62+144*random(i+48),'#fff2cb',.42,.46)
 }
 mote(c,t,17,'#fff3b0')
}
const effects={luna,bloom,gold,flight,volcano,dive,castle,parade,cup,grotto,skater,fortune,dragon}

 return {moving:motion,duration:mode==='live'?3.6:0,
   draw(c,t){paint(c,id,motion?(mode==='live'?t:t%3.6):keyframes[id],mode==='thumb',mode==='live')}}
}
module.exports={files,create}
