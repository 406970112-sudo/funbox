const {tableView,arcEllipse,surface,mask,clip,school:makeSchool}=require("../../utils/atelier-art/brush")
const {PI, sin, cos, max, min, sqrt, floor, exp, abs, atan2} = Math, TAU=2*PI
const clamp=x=>max(0,min(1,x))
function ramp(a,b,s){let f=clamp((s-a)/(b-a));return f*f*(3-2*f)}
const mix=(a,b,u)=>a+(b-a)*u
const rnd=k=>{const r=sin(k*468.41235+20)*1827.319;return r-floor(r)}
const durations={win:8.8,touch:5.4,deal:4.2}
function create({cv,images,phase,motion}){
 const art={pond:images[0]},school=makeSchool(images[1])
function stop(g,...colors){
 colors.forEach((stop,i)=>Array.isArray(stop)?g.addColorStop(...stop):g.addColorStop(i/(colors.length-1),stop))
 return g
}
function paintCircle(c,x,y,r,color){
 c.beginPath();c.arc(x,y,r,0,TAU);c.fillStyle=color;c.fill()
}
function light(c,x,y,r,color){
 if(r<=0)return
 const g=stop(c.createRadialGradient(x,y,0,x,y,r),color,[.35,color.slice(0,7)+Math.round(parseInt(color.slice(7),16)*.49).toString(16).padStart(2,'0')],color.slice(0,7)+'00')
 c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
}
function brush(w,h,f){
 const s=surface(w,h)
 const c=s.getContext('2d');c.scale(w/100,h/100);f(c)
 return s
}
const ember=brush(72,72,c=>{
  light(c,50,50,50,'#ffad42b5');light(c,50,50,24,'#ffdf98ed')
  paintCircle(c,50,50,9,'#ffffdc')
})
const dew=brush(80,80,c=>{
  let r=40
  paintCircle(c,50,50,r,stop(c.createRadialGradient(64,28,3,50,50,r),'#ffffecce','#9ee4e51d','#07252363','#acebdc88','#ffffd7ab'))
  paintCircle(c,64,26,8,'#ffffde')
  c.beginPath();c.arc(50,50,34,1.91,2.81);c.strokeStyle='#ffecc8b3';c.lineWidth=4;c.stroke()
})
function glisten(c,x,y,r){
 c.save();c.translate(x,y);c.rotate(-.28)
 c.drawImage(ember,-r,-r,2*r,2*r)
 c.fillStyle=stop(c.createLinearGradient(0,-r*.91,0,r*.91),'#fff59000','#ffffed','#ffdf8a00')
 c.beginPath()
 c.moveTo(0,-r);c.quadraticCurveTo(.035*r,-.027*r,r*.63,0);c.quadraticCurveTo(.035*r,.027*r,0,r)
 c.quadraticCurveTo(-.035*r,.027*r,-r*.63,0);c.quadraticCurveTo(-.035*r,-.027*r,0,-r)
 c.fill();c.restore()
}
const petals=[0,1,2].map(i=>brush(216,216,c=>{
  c.beginPath();c.moveTo(6,63);c.bezierCurveTo(31,12,49,44,94,12);c.bezierCurveTo(89,62,48,88,6,63)
  c.fillStyle=stop(c.createLinearGradient(28,22,61,74),'#b62e3c',i===2?'#ffe1ce':'#f79d9b','#ffead2','#fdc1a7','#ec827b');c.fill()
  c.lineWidth=.7;c.strokeStyle='#ffe7bf';c.stroke();c.clip()
  for(let j=-10;j<=15;j++){
    c.beginPath();c.moveTo(3,65);c.bezierCurveTo(38,55+j*1.2,61,52+j,94,13+1.3*j)
    c.strokeStyle=j%2?'#fffcf066':'#a9324b54';c.lineWidth=.29;c.stroke()
  }
  c.beginPath();c.moveTo(10,65);c.bezierCurveTo(30,70,57,74,95,12);c.lineTo(100,92);c.lineTo(0,93);c.closePath()
  c.fillStyle='#bc3c355c';c.fill()
  if(i!==1)c.drawImage(dew,39,47,7,7)
}))
function falling(c,t,win){
 for(let i=0;i<10;i++){
   const v=(rnd(i*423+11)+t*(.025+.031*rnd(i+16)))%1,a=i*28+t*.83
   const x=(rnd(305+i)*.25+(i%2?.695:.04))*1000+sin(a)*44,y=v*1510-39
   const r=(23+56*rnd(i+22))*(i===4?1.4:1)
   c.save();c.translate(x,y);c.rotate(a*.51)
   c.scale(1.2,.16+.84*abs(sin(a*.89)))
   c.globalAlpha=(.36+win*.5)*ramp(0,.17,v)*ramp(1,.81,v)
   c.drawImage(petals[i%3],-r*.5,-r*.5,r,r)
   c.restore()
 }
}
function wave(c,x,y,r,t,opacity,w=1){
 if(opacity<.006||r<1)return
 c.save();c.translate(x,y);c.globalAlpha=clamp(opacity)
 const rr=r*.86
 const g=stop(c.createLinearGradient(-rr,rr,rr,-rr),'#ffdc8ce6','#c2fefc3b','#bde9d936','#ffdd951a','#fffedb')
 for(let k=0;k<3;k++){
  c.beginPath()
  const shift=k===0?4:k===1?-3:0
  for(let j=0;j<=148;j++){
   const a=j*TAU/148
   const ray=r+shift*w+min(1,r/76)*(sin(a*8+t*.46)*1.83+sin(a*17+t*1.07)*1.14+sin(a*3-t*1.3)*2.6)
   c.lineTo(cos(a)*ray,sin(a)*ray)
  }
  c.closePath();c.strokeStyle=k===0?'#0424247b':k===1?'#d6fff927':g;c.lineWidth=(k===0?6:k===1?9:1.85)*w;c.stroke()
 }
 c.restore()
}
function pearl(c,x,y,r,t){
 if(r<1)return
 c.save();c.translate(x,y)
 c.globalCompositeOperation='lighter';light(c,0,0,r*4.2,'#f6b74552');light(c,0,0,r*1.84,'#ffcf7272')
 c.globalCompositeOperation='source-over'
 c.save();c.beginPath();c.arc(0,0,r,0,TAU);c.clip()
 c.drawImage(art.pond,-r,-r,r*2,r*2)
 c.fillStyle=stop(c.createRadialGradient(r*.28,-r*.47,0,0,0,r),'#fffef4f8','#ffdc91cc','#fff6cd7f','#b1652924','#ffbf626b','#fff9beeb')
 c.fillRect(-r,-r,2*r,2*r)
 c.beginPath();arcEllipse(c,r*.31,-r*.52,r*.32,r*.132,.38,0,TAU);c.fillStyle='#ffffffdf';c.fill()
 c.rotate(.32+sin(t)*.11)
 c.beginPath();c.arc(0,0,r*.84,.4,2.83);c.lineWidth=r*.101;c.strokeStyle=stop(c.createLinearGradient(-r,0,r,0),'#fba24a1f','#fffbc1','#ffd6991c');c.stroke()
 light(c,-r*.27,r*.41,r*.88,'#ffae298b')
 c.restore();c.beginPath();c.arc(0,0,r-.5,0,TAU);c.strokeStyle='#ffefbe';c.lineWidth=1.6;c.stroke()
 glisten(c,r*.33,-r*.58,r*(.78+.23*sin(t*3.4)));c.restore()
}
// Continuous orbit. The offset from the table phase ends on a complete revolution.
function choreography(t,e){
 let s=e?.u*durations[e?.kind]||0,win=e?.kind==='win',touch=e?.kind==='touch'
 let show=win?ramp(0,1.45,s)*ramp(8.8,7.70,s):0
 let surge=win?ramp(.85,3.34,s)*ramp(6.92,4.29,s):0
 let hit=touch?ramp(0,1.52,s)*ramp(5.4,3.4,s):0
 let tx=touch?e.x*4/3:500,ty=touch?e.y*1.4:508
 let px=mix(500,tx,.76*hit)
 let py=mix(631-129*show,max(291,min(1070,ty)),hit*.87)
 // A wide trial view needs a tighter turn, while the fins and body
 // keep their native proportions at every point on the arc.
 const orbit=min(1,cv.height/cv.width*1.48)
 let r=(216-52*hit+40*show-49*surge)*orbit
 let rotation=t*.429+4.04+.077*sin(.68*t)
 if(win)rotation+=TAU*(.58*ramp(.43,4.2,s)+.42*ramp(3.42,8.8,s))
 if(touch)rotation+=TAU*ramp(0,5.4,s)
 let fish=[]
 for(let i=0;i<2;i++){
   const phi=rotation+PI*i+.075*sin(1.3*t+i)
   const rad=r+15*sin(t*1.3+i*4)+sin(phi*3.2-i*4)*4
   const length=(i?236:258)+show*(i?93:112)-hit*28-surge*50
   fish.push({x:px+cos(phi)*rad,y:py+sin(phi)*rad*1.034,angle:phi+PI/2-.064*cos(t*1.3+i),index:i,
    length,curve:length/rad*.966,drive:surge+.47*hit,depth:.06+.031*sin(t*1.5+i*4)-show*.038,energy:.074+surge*.46+show*.09})
 }
 return {fish,s,show,surge,hit,x:tx,y:ty,impact:touch?s-.355:win?s-.97:-1,px,py,r,rotation}
}
function dust(c,t,f){
 c.save();c.globalCompositeOperation='lighter'
 for(let i=0;i<125;i++){
   const a=t*(.24+.11*rnd(412+i))+i*1.9
   const x=rnd(i*7+3)*1000+sin(a)*21,y=(1510+rnd(i*7+5)*1490-t*(2+6*rnd(47+i))%1510)%1510-45
   const intensity=.09+.6*(.5+.5*sin(a*4.64))**3
   const r=3+13*rnd(i*7+6)**3
   c.globalAlpha=intensity*(.57+f.show*.43);c.drawImage(ember,x-r,y-r,2*r,2*r)
 }
 for(let j=0;j<2;j++){

   for(let i=0;i<66;i++){
     const q=(.97*rnd(71*i+62*j)+t*(.29+.16*f.show))%1
     const a=f.rotation+PI*j-.51-q*1.85
     const r=f.r+22*sin(t*1.3+j-2*q)+(.4-rnd(66*i+3*j))*(49+q*65)+sin(q*7+56)*24
     const x=f.px+cos(a)*r,y=f.py+sin(a)*r*1.034
     const size=2+7*rnd(i)*(.52+f.show*.76)
     c.globalAlpha=(.12+.55*f.show+.36*f.hit)*sin(PI*q)
     c.drawImage(ember,x-size,y-size,2*size,2*size)
   }
 }
 for(const [x,y,d] of [[816,148,32],[713,200,19],[893,1145,32],[144,1205,19],[51,803,11],[814,430,12],[179,91,12]]){
    c.globalAlpha=1
    glisten(c,x,y,d*(.32+.68*(.5+.5*sin(t*1.95+x))**5))
 }
 c.restore()
}
function spray(c,t,f){
 const {x,y,impact:b}=f
 if(b<0||b>3.55)return
 for(let i=0;i<74;i++){
   const a=rnd(8*i+1)*TAU,m=rnd(72*i+18)
   const q=(b-rnd(i)*.21)/(.38+.71*m)
   if(q<=0||q>1.22)continue
   const r=(14+161*m)*(1-(1-min(1,q))**2)
   const xx=x+cos(a)*r,yy=y+sin(a)*r-48*m*max(0,4*q*(1-q))
   const sz=(1.8+8.8*rnd(631*i+28)**4)
   if(q<1){
    c.drawImage(dew,xx-sz,yy-sz,2*sz,2*sz)
    if(i%4===0)glisten(c,xx+sz*.21,yy-sz*.39,sz*1.8)
   }else if(sz>7)wave(c,xx,yy,(q-1)*98,t+i,ramp(1.22,1,q)*.57,.4)
 }
}
const waterline=mask('M0 0H1060V1484H0Z M0 0 H1060 V536 Q1051 473 1004 467 Q957 466 959 424 L960 352 L949 326 C932 357 913 361 897 367 Q848 415 772 402 L735 393 C747 362 750 347 781 335 Q718 327 662 257 C688 241 715 232 749 239 L734 196 L717 198 Q684 216 672 217 Q649 241 610 230 L580 229 L576 222 Q541 217 532 188 Q524 150 515 145 L512 136 Q482 150 454 122 L350 109 L297 84 L165 185 L0 150Z M0 1000 L39 1011 L66 992 L86 1038 L126 1021 L153 1074 L145 1115 L174 1108 Q152 1152 130 1167 Q254 1198 285 1267 L249 1329 L181 1377 L224 1484 H0Z M1060 908 Q984 951 924 1091 Q1007 1083 1037 1122 Q935 1116 828 1113 Q833 1144 778 1172 Q696 1181 665 1241 Q682 1321 714 1381 L612 1400 L543 1484 H1060 Z')
function poolClip(c){
 c.scale(1000/1060,1400/1484)
 clip(c,waterline)
 c.scale(1060/1000,1484/1400)
}
function paint(c,t,e,skip=true){
 const f=choreography(t,e),{s,show,fish,x,y,impact:b}=f
 c.save();c.imageSmoothingEnabled=true
 c.drawImage(art.pond,0,0,1000,1400)
 if(show){
   c.fillStyle=stop(c.createLinearGradient(0,0,0,1390),'#031c293a','#022b360c','#031d2644','#020e15d9','#05171aee')
   c.globalAlpha=show;c.fillRect(0,0,1000,1400);c.globalAlpha=1
 }

 if(!school){c.restore();return false}
 const r=show*.93+f.hit*.72
 light(c,f.px,f.py,446,'#0caca82b')
 // Specular wakes travel outwards from the last position of the gills.
 f.wake=[]
 for(let i=0;i<2;i++){
   const q=(t*.72+i*.67)%1
   const old=choreography(t-q*.96,e?{...e,u:clamp(e.u-q*.96/durations[e.kind])}:null)
   f.wake.push(old.fish[i].x,old.fish[i].y)
 }
 c.save();poolClip(c)
 school.render(c,t,fish,f)
 dust(c,t,f)
 c.restore()
 if(e?.kind==='win'||e?.kind==='touch'){
   const age=e.kind==='win'?.97:.355
   if(b<0){
     let q=1+b/age
     const yy=y-486*(1-q*q)
     c.save();c.globalAlpha=ramp(0,.33,q)
     light(c,x,y,114,'#ffba5849');pearl(c,x,yy,33-8*q,t)
     c.restore()
   }else{
     c.save();c.globalAlpha=clamp(r+ramp(1.,0,b))
     const size=(e.kind==='win'?37:22)*(1+.048*sin(b*4.2))*(1-.78*ramp(.0,.24,b)+.78*ramp(.27,.89,b))
     light(c,x,y,168,'#ffbb493b');pearl(c,x,y-8*sin(PI*b)*exp(-b),size,t)
     c.restore()
   }
   spray(c,t,f)
 }
 falling(c,t,show)

 c.restore()
 return true
}

 return {moving:motion,draw(c,t){
   tableView(c,cv,631)
   const d=durations[phase]
   paint(c,t,d&&t<d?{kind:phase,u:t/d,x:375,y:425}:null)
 }}
}
module.exports={create,files:()=>['pond','fish-pond']}
