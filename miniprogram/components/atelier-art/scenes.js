const {tableView,arcEllipse,rounded}=require("../../utils/atelier-art/brush")
const StudioLight=require("./lighting")
const {max,min,abs,sin,cos,PI,pow,hypot,floor,exp,atan2,sqrt}=Math
const {tau,fract,rnd,clamp,smooth:S,gradient,radial,line,circle,soft,brush,spark,glint,trail,motes,light}=StudioLight
const pulse=(a,b,c,t)=>S(a,b,t)*S(c,b,t)
function over(c,a,fn,mode='source-over'){
 if(a<.001)return
 c.save();c.globalAlpha*=min(1,a);c.globalCompositeOperation=mode;fn();c.restore()
}
function move(c,x,y,angle,sx,sy,fn){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(sx,sy);fn();c.restore()
}
function stroke(c,col,w){c.lineWidth=w;c.strokeStyle=col;c.stroke()}
function scatter(c,t,points,col,a){
 over(c,a,()=>points.forEach(([x,y,r],i)=>{
    const k=.5+.5*sin(t*1.96+i*14.86)
    glint(c,x,y,r*(.13+.86*pow(k,5)),col,-.27+sin(t*.48+i)*.27)
 }), 'lighter')
}
function wing(c,x,y,s,a,flap,bright){
 move(c,x,y,a,s,s,()=>{
   const v=sin(flap),col=bright?'#fff0c8':'#253141'
   for(const sign of [-1,1]){
     c.beginPath();c.moveTo(-2,0)
     c.bezierCurveTo(-5,v*12+sign*5,-15,v*11+sign*9,-25,v*14+sign*12)
     c.bezierCurveTo(-10,v*8+sign*6,-9,v*4+sign*4,3,0)
     c.fillStyle=col;c.fill()
   }
   c.beginPath();arcEllipse(c,0,0,9,2.19,0,0,tau);c.fillStyle=col;c.fill()
 })
}
function gulls(c,f,b){
 const {t,fx,s}=f
 for(let i=0;i<9;i++){
   const n=rnd(17*i+43)
   const k=fract(t*(.055+n*.012)+i*.031+.19*(1+n))
   const x=k*1470-201,y=b+sin(4*k+i*2)*58+(1-k)*111-abs(i-5)*15
   wing(c,x,y,.35+n*.52,-.11+.13*cos(i+t*.4),t*4.1+i+sin(t),i%3===0)
 }
}
function leafSprite(kind){
 return brush(190,118,(c,w,h)=>{
   c.translate(5,6)
   const leaf=kind===1,sakura=kind===9,rose=kind===4
   c.beginPath()
   if(leaf){
     c.moveTo(4,76);c.bezierCurveTo(60,12,97,40,180,19);c.bezierCurveTo(119,76,54,44,4,76)
   }else if(sakura){
     c.moveTo(13,85);c.bezierCurveTo(32,23,89,-9,148,27)
     c.lineTo(124,41);c.lineTo(162,37);c.bezierCurveTo(158,95,96,109,13,85)
   }else{
     c.moveTo(15,94);c.bezierCurveTo(-8,5,78,13,101,12);c.bezierCurveTo(132,1,172,1,165,56)
     c.bezierCurveTo(142,103,86,97,15,94)
   }
   const base=leaf?['#35441b','#818d28','#d7df75','#3a541f','#749632']:rose?['#580312','#b01632','#ed3850','#a00c2c','#6e061a']:['#cb506d','#f293a1','#ffe9d8','#ffc8c0','#f27986']
   c.fillStyle=line(c,57,7,95,101,...base);c.fill();c.clip()
   for(let i=0;i<20;i++){
     c.beginPath();c.moveTo(8,leaf?77:91);c.quadraticCurveTo(64,24+i*4,164,4+i*4.4)
     stroke(c,i%3?'#fff4bd3a':'#75291922',.87)
   }
   c.beginPath();c.moveTo(4,79);c.bezierCurveTo(54,46,111,54,180,18);stroke(c,'#fff8bd72',1.75)
   if(!leaf){
     c.beginPath();c.moveTo(23,79);c.quadraticCurveTo(131,97,164,34);c.lineTo(184,120);c.lineTo(4,124)
     c.fillStyle='#99294330';c.fill()
   }
 })
}
const foliage={}
function fall(c,f,kind,n){
 const {t,s,fx,x,y}=f
 const tex=foliage[kind]||=leafSprite(kind)
 for(let i=0;i<n;i++){
   const j=73*i+21,z=rnd(j+.5),r=11+z*z*58
   const q=fract(rnd(j+1)+t*(.041+.086*z))
   const phase=i+q*9.73,spin=sin(phase)*.54
   let tx=fract(rnd(j+3)+t*(.034+.021*z))*1300-150+sin(phase*1.3)*41,ty=q*1540-70
   const gust=i>=n*.34
   if(gust){
     if(!fx)continue
     const k=rnd(j+21)*tau+2.49*s
     const orbit=44+rnd(j+17)*556
     const ff=S(0,1.21,s)*S(f.win?8.8:5.4,f.win?6.52:3.72,s)
     const dx=x+orbit*cos(k),dy=y+sin(k)*orbit*.415+(z-.5)*412-80
     tx+=(dx-tx)*ff;ty+=(dy-ty)*ff
   }
   c.save();c.translate(tx,ty);c.rotate(phase+spin)
   c.scale(1,.11+.89*abs(sin(phase*1.46)))
   c.globalAlpha=(.44+z*.56)*(gust?fx:1)
   c.drawImage(tex,-r/2,-r*.31,r,r*.62);c.restore()
 }
}
function rivermist(c,t,x,y,height,a){
 over(c,a,()=>{
   for(let i=0;i<46;i++){
     const k=i/45
     const dx=sin(k*6-t*1.2)*22+sin(k*11-t*.84)*17
     c.beginPath()
     for(let n=0;n<=44;n++){
       const u=n/44
       const phase=t*1.12-u*7.9
       const xx=x+dx*u+sin(phase+i*.036)*u*40+sin(11*u+t*1.6)*u*12+(k-.5)*17
       c.lineTo(xx,y-height*u)
     }
     stroke(c,line(c,x,y,x,y-height,'#ffffff00','#fff4da16','#fff8e50f','#fff5e300'),1.09)
   }
 },'lighter')
}
function tea(c,f){
 const {t,fx}=f
 rivermist(c,t,703,715,352,.37+.41*fx)
 rivermist(c,t*.76,942,802,284,.29+.39*fx)
 motes(c,t,'#ffd388',66,1,.48+.39*fx)
 fall(c,f,1,51)
 scatter(c,t,[[545,727,32],[706,738,37],[196,156,35],[933,808,31],[270,610,17]],'#ffe9bb',.58)
 // Fireflies arrive from the grove in staggered arcs.
 for(let i=0;i<24;i++){
   const k=fract(t*(.086+rnd(i)*.032)+rnd(41*i))
   const a=i*2.3+k*6.1
   const x=164+688*rnd(12*i)+cos(a)*104,y=990-798*k+sin(a*2)*16
   over(c,(.32+.66*fx)*sin(k*PI)*(.58+.42*sin(t*4+i)),()=>spark(c,x,y,11+rnd(i)*26,'#efff8d'),'lighter')
 }
}
function coast(c,f){
 const {t,fx}=f
 gulls(c,f,152)
 // Foam follows an oblique shoreline. Bubble paths slow as the water retreats.
 over(c,.55+.43*fx,()=>{
   for(let i=0;i<581;i++){
     const x=rnd(17*i)*552,u=x*.001,age=fract(rnd(i+2)+t*.235)
     const k=.582+.322*u+sin(9.6*u+2.1*t)*.021+.062*sin(1.47*t)
     let y=1400*k+66*age+sin(13*u+3)*11
     c.globalAlpha=sin(PI*age)*.73*S(552,334,x)
     circle(c,x+sin(age*6+i)*3,y,.27+1.87*rnd(i+53),'#fffde2')
   }
 },'screen')
 for(let i=0;i<127;i++){
   const y=491+520*rnd(67*i+12),x=247+sin(t*.82+i)*14+(rnd(i*23)-.5)*(y-380)*.55
   let b=12*pow(.5+.5*sin(3.1*t+i*3.8),4)
   if(i%6===0)glint(c,x,y,2.5*b,'#ffce73')
   else if(b>.8)trail(c,x+b,y,2*b,0,'#ffbe6d',1.45)
 }
 scatter(c,t,[[244,228,67],[374,448,24],[151,1231,23]],'#ffc173',.58+.39*fx)
}
function city(c,f){
 const {t,s,fx}=f
 over(c,.61,()=>{
   for(let i=0;i<190;i++){
     const k=i+312,z=rnd(k),x=fract(rnd(k*81)-t*(.018+z*.026))*1120-37
     let y=fract(rnd(11*k)+t*(.617+.464*z))*1550-51
     let l=6+z*z*52;c.globalAlpha=.09+.31*z
     trail(c,x,y,-l*.091,l,i%2?'#b194f8':'#addeff',.38+.84*z)
   }
 },'screen')
 for(let i=0;i<53;i++){
   const x=rnd(7*i+17)*1000,y=550+800*rnd(i+12),k=fract(t*(1.1+.4*rnd(i))+rnd(i*21))
   over(c,(1-k)*.43,()=>{
     c.beginPath();arcEllipse(c,x,y,k*29+3,k*6,0,0,tau)
     stroke(c,i%3?'#88e1ff':'#ff83fd',.73)
   })
 }
 over(c,.6+.4*fx,()=>{
   for(let side of [-1,1]){
    for(let i=0;i<6;i++){
     const p=fract(t*.34+i*.139+.4*fx+side*.25),x1=side===1?964:24
     let y1=620+i*86
     const x2=side===1?76:946,y2=525+i*6
     const co=side===1?'#ff308c':'#09e8ff'
     c.beginPath()
     const end=v=>[x2+(x1-x2)*v*v,y2+(y1-y2)*v*v+v*(1-v)*72]
     const [x,y]=end(p)
     for(let j=0;j<26;j++)c.lineTo(...end(p*(.27+.73*j/25)))
     stroke(c,line(c,...end(p*.27),x,y,co+'00',co+'45',co),(.56+fx*2.55)*p)
     spark(c,x,y,6+17*fx,co)
    }
   }
   const k=pow(.5+.5*cos(t*2.8),6)
   c.save();c.translate(787,411);c.scale(3.7,.24)
   soft(c,0,0,64,'#ff1749',.26+.64*k);c.restore()
   glint(c,884,406,49*k,'#ff3c5d')
   glint(c,421,347,28*sin(t*1.8)**4,'#9dfbff')
   for(let i=0;i<17;i++){
     const a=fract(.21*t+i*.487),x=126+(i%2===0?a:1-a)*718
     const y=53+rnd(i)*225
     c.globalAlpha=sin(PI*a)*.53
     trail(c,x,y,(i%2===0?1:-1)*(56+41*fx),-3,'#feb177',1.6)
   }
 },'lighter')
 if(fx)over(c,fx,()=>{
   for(let i=0;i<82;i++){
     const v=fract(.62*s+rnd(i*27)),a=rnd(i)*tau
     const r=67+v*v*1012
     c.globalAlpha=sin(PI*v)*.87
     const x=f.x+cos(a)*r,y=f.y+sin(a)*r
     trail(c,x,y,cos(a)*r*.21,sin(a)*r*.21,i%2?'#06dfff':'#ff26be',.6+2*v)
   }
 },'lighter')
}
function facet(c,x,y,r,phase,col){
 // Project a brilliant cut with a crown, girdle and pavilion.
 const cy=cos(phase),sy=sin(phase),ct=cos(.76*phase),st=sin(.76*phase)
 const project=(a,h,z)=>{
   const X=cos(a)*z,Z=sin(a)*z
   const b=cy*h-sy*Z,d=sy*h+cy*Z,k=r/(1-.19*d)
   return [x+(ct*X-st*b)*k,y+(st*X+ct*b)*k,d]
 }
 const fs=[],n=8
 for(let i=0;i<n;i++){
   let a=i*tau/n,b=(i+1)*tau/n
   const p=project(a,-.42,.56),q=project(b,-.42,.56),m=project(a,-.12,1),l=project(b,-.12,1)
   fs.push([p,q,m],[q,m,l],[m,l,project(0,.79,.0)],[p,q,project(0,-.42,0)])
 }
 fs.sort((a,b)=>a[0][2]+a[1][2]+a[2][2]-b[0][2]-b[1][2]-b[2][2])
 for(const [a,b,d] of fs){
   c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.lineTo(d[0],d[1]);c.closePath()
   const n=(b[0]-a[0])*(d[1]-a[1])-(d[0]-a[0])*(b[1]-a[1])
   c.fillStyle=line(c,a[0],a[1],b[0],b[1],col,abs(n)>r*r*.38?'#fff9db':'#5a1e3b')
   c.fill();stroke(c,'#fff3d698',.57)
 }
}
function crown(c,f){
 const {t,fx,s}=f
 fall(c,f,4,35)
 motes(c,t,'#ffc167',134,-.68,.39+fx*.57)
 scatter(c,t,[[500,139,74],[495,320,79],[391,271,39],[632,365,48],[605,252,28],[107,441,42],[327,405,53],[463,466,49],[740,467,30]],'#ffcd74',.82)
 if(fx)over(c,fx,()=>{
   for(let i=0;i<17;i++){
     const a=i*17+s*1.3,z=cos(a),r=10+(z+1)*8
     let x=499+sin(a)*(279+151*rnd(i)),y=436+z*124+cos(i*.9)*118+sin(s*2+i)*26
     if(z<0&&x>275&&x<741)continue
     facet(c,x,y,r,i+t*1.81,i%2?'#ed2557':'#fdd266')
     glint(c,x+r*.24,y-r*.45,r*1.62*sin(3*t+i)**6,'#fff8ba')
   }
 })
}
function sparks(c,x,y,t,r,col){
 if(t<0||t>2.32)return
 const k=t/2.32,e=1-exp(-3.28*t)
 over(c,(1-k)**1.45,()=>{
   for(let i=0;i<127;i++){
     const a=i*2.39996,d=(.54+.48*rnd(i))*r
     const L=sin((i+1)*7.1)*4
     const tx=x+d*e*cos(a),ty=y+d*e*sin(a)+t*t*55+L
     const v=d*min(.23,e)*exp(-t*.79)
     c.globalAlpha=(1-k)*(.49+.48*sin(i+t*7)**2)
     trail(c,tx,ty,cos(a)*v,sin(a)*v+13*t,col,1.3+rnd(i)*1.92)
     spark(c,tx,ty,4+8*rnd(i),col)
   }
   soft(c,x,y,121,col,exp(-t*5)*.87)
 },'lighter')
}
function festival(c,f){
 const {t,s,fx}=f
 const lantern=festival.lamp||=brush(129,179,b=>{
   b.translate(65,84)
   b.beginPath();b.moveTo(-35,53);b.bezierCurveTo(-48,-6,-66,-60,-37,-67);b.quadraticCurveTo(0,-76,37,-67);b.bezierCurveTo(66,-60,48,-6,35,53);b.quadraticCurveTo(0,64,-35,53)
   b.fillStyle=radial(b,0,28,107,'#fffedb','#ffcd59','#ea451c','#951419');b.fill()
   b.strokeStyle='#fec375';b.lineWidth=2;b.stroke()
   for(let i=-3;i<=3;i++){
     b.beginPath();b.moveTo(i*14,-63);b.lineTo(i*10,53);stroke(b,'#a526154d',1.3)
   }
   b.beginPath();arcEllipse(b,0,55,34,8,0,0,tau);b.fillStyle='#ffeaa0';b.fill();stroke(b,'#9e3c13',2)
   circle(b,0,56,5,'#fff9e1')
 })
 if(fx){
   for(let i=0;i<7;i++)sparks(c,251+500*rnd(49*i),133+141*rnd(i*17),s-.83*i-.4,97+117*rnd(i*23),['#ffc752','#f9937a','#ffefb2'][i%3])
 }
 for(let i=0;i<34;i++){
   const z=rnd(614*i),k=fract(.016*t*(z+1)+.19*fx+i*.676)
   const x=102+rnd(33*i)*811+sin(i*42+t*.84)*23
   const y=695-831*k,r=8+z**4*67
   over(c,(.35+fx*.64)*S(0,.24,k),()=>{
     soft(c,x,y,r*1.62,'#ff571f',.32)
     move(c,x,y,.17*sin(2*t+i),1,1,()=>c.drawImage(lantern,-r*.5,-r*.69,r,r*1.38))
   })
 }
 motes(c,t,'#fc9d40',123,1.56,.76)
}
function showers(c,t,fx,col){
 over(c,.55+.4*fx,()=>{
   for(let i=0;i<21;i++){
     const a=rnd(i*41)*1.83+(.21+.12*rnd(i))*t
     const p=fract(a),d=33+rnd(i)*162
     const x=rnd(12*i)*1569+235-p*1520,y=rnd(16*i+11)*518+p*612-235
     c.globalAlpha=sin(PI*p)*(.31+.59*fx)
     trail(c,x,y,-d,d*.403,col,.56+1.95*rnd(71*i))
     spark(c,x,y,5+d*.061,col)
   }
 },'lighter')
}
function orbit(c,f){
 const {t,fx,x,y}=f
 showers(c,t,fx,'#b1a1ff')
 scatter(c,t,[[171,188,99],[212,565,54],[234,1177,46],[925,1032,41],[891,1208,54],[956,121,52],[724,330,26]],'#ffd596',.72+.28*fx)
 motes(c,t,'#eadcff',134,-.23,.49)
 // Project moons onto an inclined orbital plane and mask the far arc.
 move(c,410,351,-.465,1,1,()=>{
   for(let i=0;i<4;i++){
     let a=t*(.39-i*.046)+2.12*i-.96,d=382+89*i
     const pos=u=>[d*cos(u),d*.258*sin(u)]
     const [mx,my]=pos(a),r=[29,17,41,9][i]*(1+.25*sin(a))
     over(c,.5+fx*.43,()=>{
       c.beginPath();c.rect(-1800,-1800,3600,3600);c.arc(0,0,287,0,tau,true);c.clip('evenodd')
       c.beginPath()
       for(let k=0;k<54;k++)c.lineTo(...pos(a-.82+.82*k/53))
       stroke(c,line(c,...pos(a-.82),mx,my,'#ffdfaf00','#fcd39e73','#fff9de'),1.15)
     })
     c.save()
     if(sin(a)<0){
        c.beginPath();c.rect(-1800,-1800,3600,3600);c.arc(0,0,287,0,tau,true);c.clip('evenodd')
     }
     soft(c,mx,my,r*1.8,'#f4a777',.34)
     circle(c,mx,my,r,radial(c,mx-r*.71,my-r*.64,r*1.7,'#fff6c4','#b393b5','#30254d','#0d0b20'))
     c.beginPath();c.arc(mx,my,r,PI*.8,PI*1.55);stroke(c,'#ffebc2',1.22)
     glint(c,mx-.79*r,my-.6*r,r*(.42+.57*sin(t+2*i)**4),'#ffe9c8');c.restore()
   }
   over(c,.24+.64*fx,()=>{
     for(let i=0;i<169;i++){
       const a=fract(t*.077+.032*fx+rnd(i))*PI
       const r=333+248*rnd(18*i)
       const x=r*cos(a),y=.187*r*sin(a)
       c.globalAlpha=sin(a)*(.3+.7*rnd(i+41))*(.37+fx*.53)
       spark(c,x,y,3+11*rnd(5*i)**4,i%5?'#ffe0ad':'#dabaff')
     }
   },'lighter')
 })
 if(f.touch)over(c,fx,()=>{
   for(let i=0;i<21;i++){
     let a=i*2.4+f.s*2.14,r=(.26+rnd(51*i))*222
     spark(c,x+r*cos(a),y+.39*r*sin(a)-.34*r*cos(a),15,'#ffd688')
   }
 },'lighter')
}
function fry(c,x,y,angle,size,phase,lit){
 // A travelling curvature wave along the spine steers both tail lobes.
 move(c,x,y,angle,size,cos(angle)>0?size:-size,()=>{
   let wave=(p)=>.16*p*p*sin(phase-3.4*p)
   let bend=wave(1)*.67,th=.115*(1+.21*cos(phase))
   c.beginPath();c.moveTo(.47,0);c.bezierCurveTo(.29,-th,.14,-th*1.45,-.29,bend*.49-.02)
   c.lineTo(-.5,bend-.108);c.lineTo(-.45,bend);c.lineTo(-.5,bend+.114);c.lineTo(-.29,bend*.49+.018)
   c.bezierCurveTo(.04,th,.28,th,.47,0)
   c.fillStyle=line(c,0,-th,0,th,'#092c4e',lit?'#faf4bd':'#91faff','#408ec3','#063152');c.fill()
   c.beginPath();c.moveTo(.16,.025);c.lineTo(-.06,.17);c.lineTo(.01,.036)
   c.fillStyle='#92faffad';c.fill()
   c.beginPath();c.moveTo(-.09,-.080);c.lineTo(-.13,-.171);c.lineTo(.049,-.093)
   c.fillStyle='#0d4f6c';c.fill()
   c.beginPath();c.moveTo(.28,-.064);c.quadraticCurveTo(.237,-.004,.28,.058);stroke(c,'#68bdcd',.014)
   circle(c,.33,-.009,.029,'#02273e');circle(c,.336,-.017,.011,'#ecfeff')
 })
}
function medusa(c,t,x,y,r,a){
 const u=t*2.46,force=sin(u)+.2*cos(u*2)
 move(c,x,y+13*force,a,r/85,r/85,()=>{
   const h=59+9*force,w=69-9*force
   soft(c,0,-11,153,'#20ddff',.21)
   for(let i=-8;i<=8;i++){
     const k=i/9
     c.beginPath()
     for(let j=0;j<=28;j++){
       let v=j/28,d=v*(123+111*rnd(7*i))
       const off=v*(36*sin(u*.62-v*5)+14*sin(15*v-u+i*.43))
       c.lineTo(k*w*(.81-v*.29)+off,d+cos(k*3.6)*9)
     }
     stroke(c,line(c,0,3,0,218,'#deffff9f','#62f3ffa6','#81bdff00'),i%3===0?3:1)
   }
   c.beginPath();c.moveTo(-w,0);c.bezierCurveTo(-w,-h*1.42,w,-h*1.42,w,0)
   for(let j=0;j<=72;j++){
     const v=PI*j/72;c.lineTo(w*cos(v),18*sin(v)+4*sin(v*22+u))
   }
   c.closePath()
   c.fillStyle=radial(c,-w*.31,-h*.6,w*1.28,'#d4fff46e','#45dfff34','#21b2ff95','#a7f9ff')
   c.fill();stroke(c,'#b2ffffe9',1.79)
   for(let j=-7;j<=7;j++){
     let v=j/7
     c.beginPath();c.moveTo(0,-h);c.quadraticCurveTo(w*v*1.06,-h*.8,w*v,19*(1-v*v))
     stroke(c,'#85fcff9a',1.14)
   }
   for(let j=0;j<73;j++){
     let v=rnd(47*j)*2-1
     circle(c,v*w*.92,5-h*sqrt(1-v*v)*rnd(j)*.97,rnd(j+41)*1.91,'#b0fffbdf')
   }
 })
}
function ocean(c,f){
 const {t,fx,s}=f
 motes(c,t,'#81eeff',109,1.25,.47)
 for(let i=0;i<82;i++){
   const n=i*7.26,p=fract(t*(.054+.06*rnd(n))+rnd(n+71)),r=1.2+10*rnd(n)**4
   let x=rnd(n+6)*1060+sin(p*18+i)*12,y=1410-1460*p
   over(c,.27+fx*.47,()=>{
     circle(c,x,y,r,radial(c,x-r*.25,y-r*.28,r*1.35,'#46efff16','#08446a24','#a5fffe88'))
     c.beginPath();c.arc(x,y,r,.93*PI,1.51*PI);stroke(c,'#ccffff',max(.63,r*.155))
     circle(c,x+.46*r,y+.58*r,r*.16,'#a8ffff')
   })
 }
 over(c,.39+fx*.58,()=>{
   for(let i=0;i<3;i++){
     const k=fract(rnd(i*37+6)+t*(.043+.009*i))
     medusa(c,t+i*4.3,[859,107,763][i]+45*sin(t*.7+i),1290-1217*k,[66,49,26][i],.31*sin(t*.29+i))
   }
 },'lighter')
 for(let i=0;i<94;i++){
   let k=rnd(i*47),u=fract(.079*t+.18*k+.09*rnd(i+627)),z=rnd(i)
   let x=1280-1620*u,y=461+241*sin(u*3.92)+90*z+57*k+19*cos(t*1.5+i)
   let dir=PI-.51*cos(u*3.92)
   if(i>=38){
     if(!fx)continue
     const a=i*2.41-s*1.43,d=278+rnd(i*47)*238
     x=f.x+d*cos(a);y=f.y+94+.31*d*sin(a)+sin(2*s+i)*19+(z-.5)*109
     dir=atan2(-.31*cos(a),sin(a));z*=.71+.24*abs(sin(a))
   }
   over(c,(.28+.64*z)*(i<38?1:fx),()=>fry(c,x,y,dir,16+z**3*(i<38?41:56),t*7.9+i,z>.88))
 }
}
function sakura(c,f){
 const {t,fx,s}=f
 gulls(c,f,187)
 for(let i=0;i<61;i++){
   const k=rnd(5*i+.5),y=598+428*k
   const x=147+(rnd(i+51)-.5)*(35+167*k)+sin(i+t*1.4)*12
   over(c,sin(i*1.24+t*1.74)**4,()=>trail(c,x,y,6+36*rnd(i*31),0,'#ffb34f',2.16),'lighter')
 }
 for(let i=0;i<19;i++){
   let k=fract(t*.193+i*.314)
   over(c,sin(PI*k)*(.31+.17*fx),()=>{
     c.beginPath();arcEllipse(c,1000*rnd(3*i),670+439*rnd(35*i+6),k*83,k*12,0,0,tau)
     stroke(c,'#ffbdb5',1.1)
   })
 }
 scatter(c,t,[[127,398,68],[706,447,22],[408,276,19],[829,503,11]],'#ffe7b4',.85)
 fall(c,f,9,142)
}
function crystal(c,x,y,r,phase){
 move(c,x,y,phase,r/64,r/64*(.27+.73*abs(cos(phase))),()=>{
  soft(c,0,0,85,'#6bcaff',.27)
  for(let i=0;i<6;i++){
    c.rotate(PI/3)
    c.beginPath();c.moveTo(0,0);c.lineTo(0,-64)
    for(let j=0;j<4;j++){
      const L=11+11*j,k=14-1.7*j
      for(let side of [-1,1]){
        c.moveTo(0,-L);c.lineTo(side*k,-L-k)
        c.moveTo(k*side*.6,-L-.6*k);c.lineTo(.6*k*side,-L-k)
        if(j===0){c.moveTo(0,-13);c.lineTo(side*11,-19);c.lineTo(0,-26)}
      }
    }
    stroke(c,'#c0ffffd6',1.9);circle(c,0,-63,2.61,'#fffef2')
  }
 })
}
function polar(c,f){
 const {t,s,fx}=f
 scatter(c,t,[[246,201,53],[663,224,46],[824,556,29],[132,589,22],[906,1254,93],[79,1171,56]],'#acfcff',.83)
 showers(c,t,fx,'#a0ffe9')
 for(let i=0;i<215;i++){
   const j=63*i+.27,p=rnd(j),k=fract(rnd(j+6)+t*(.034+.088*p))
   let x=fract(rnd(j+1)+t*(.023+.041*p))*1280-135+cos(k*15+i)*25,y=-90+1590*k
   over(c,.25+p*.49,()=>spark(c,x,y,4+11*p**4,'#a7eaff'),'lighter')
 }
 if(fx)over(c,fx,()=>{
   for(let i=0;i<23;i++){
     const k=fract(rnd(i*3)+s*.153),a=i+s*1.087
     const x=f.x+sin(a)*(210+338*rnd(i))
     const y=f.y+k*1170-569+cos(a)*58
     crystal(c,x,y,18+41*rnd(17*i)**3,a)
   }
 },'lighter')
}
function peppermint(i){
 return brush(194,194,b=>{
  b.translate(97,97)
  circle(b,0,0,94,'#fef5ce')
  for(let j=0;j<9;j++){
    b.rotate(tau/9)
    b.beginPath();b.moveTo(0,0);b.bezierCurveTo(9,-42,41,-38,80,-49)
    b.arc(0,0,94,-.55,-.22)
    b.bezierCurveTo(74,-19,25,-31,0,0)
    b.fillStyle=['#e73258','#33c9c2','#f78813'][i];b.fill()
    stroke(b,'#fffbef',2)
    b.beginPath();b.moveTo(8,-14);b.quadraticCurveTo(29,-28,89,-13)
    stroke(b,'#c02a3747',2)
  }
  circle(b,0,0,94,radial(b,-45,-43,152,'#ffffffde','#fffdf51d','#510f2b00','#5c072872','#fdf3d3'))
  b.beginPath();b.arc(0,0,76,3.51,4.88);stroke(b,'#ffffffbf',8)
  b.beginPath();b.arc(0,0,85,.6,1.72);stroke(b,'#ffffffaf',4)
 })
}
function candy(c,f){
 const {t,s,fx}=f
 const candyArt=candy.art||=[0,1,2].map(peppermint)
 motes(c,t,'#ffd6aa',88,.57,.43)
 scatter(c,t,[[519,262,31],[240,159,44],[870,849,35],[883,787,51],[104,934,42],[118,1174,42],[177,414,15]],'#ffd7d3',.91)
 if(!fx)return
 for(let i=0;i<132;i++){
   const phase=fract(.36*s+rnd(i*41)),r=rnd(i*73)
   const x=f.x+(r-.5)*1420*phase,y=f.y+785*phase**2-1218*phase*(1-rnd(i)*.38)+140*phase
   over(c,fx*sin(PI*phase),()=>{
     move(c,x,y,i+s*3.96,1,.23+.77*abs(cos(7*s+i)),()=>{
       if(i%8===0){
         let z=21+28*r
         circle(c,0,5,z,'#ad3552')
         c.drawImage(candyArt[(i/8)%3],-z,-z,2*z,2*z)
       }else{
         bSprinkle(c,i)
       }
     })
   })
 }
}
function bSprinkle(c,i){
  c.beginPath();rounded(c,-10,-4,20,8,4)
  c.fillStyle=line(c,0,-4,0,4,['#ff7497','#4ffff3','#ffd477','#cf83f6'][i%4],'#fffdc8','#c53562')
  c.fill()
}
function desert(c,f){
 const {t,s,fx}=f
 // Three independent bronze rings follow the foreshortening of the portal.
 move(c,440,432,-.277,.89,1,()=>{
   for(let j=0;j<3;j++){
     let r=134+32*j
     over(c,fx*.87+.08,()=>{
       c.save()
       c.rotate((j===1?1:-1)*(.12*t+fx*2.05*sin(.72*s)))
       c.beginPath();c.arc(0,0,r,0,tau)
       stroke(c,'#ffd28591',2.6)
       for(let i=0;i<72;i++){
         c.rotate(PI/36)
         c.beginPath();c.moveTo(0,r);c.lineTo(0,r+(i%3?4:11));stroke(c,'#ffee90',i%3?1.2:2.5)
         if(i%6===0){
           c.beginPath();c.moveTo(0,r+14);c.lineTo(-4,r+19);c.lineTo(0,r+25);c.lineTo(4,r+19);c.closePath()
           c.fillStyle='#ffbb39';c.fill();spark(c,0,r+19,14,'#ff982d')
         }
       }
       c.restore()
     },'lighter')
   }
   soft(c,0,0,239,'#fff29f',.13+.32*fx)
 })
 scatter(c,t,[[464,168,56],[706,351,32],[70,224,40],[332,392,22],[809,1110,64],[157,1184,46]],'#ffc864',.74)
 over(c,.67+.31*fx,()=>{
   for(let i=0;i<390;i++){
     const k=rnd(17*i),p=fract(rnd(i*43)+t*(.115+.17*k)),a=i*.08+p*4.81
     const x=1270*p-120,y=547+201*k+47*sin(a)+122*p
     c.globalAlpha=sin(p*PI)*(.23+.61*k)
     trail(c,x,y,2+k**4*16,cos(a)*2,'#ffa759',.4+k**3)
   }
 },'lighter')
 if(fx)over(c,fx,()=>{
  for(let i=0;i<54;i++){
    const v=fract(rnd(i*71)+s*.316),d=113+v*v*738,a=rnd(i*3+.7)*tau
    const x=441+d*cos(a),y=429+d*sin(a)+329*v*v
    const r=v*v*29+4
    over(c,sin(PI*v),()=>move(c,x,y,a+i+t,1,.15+.85*abs(cos(4.2*t+i)),()=>{
      circle(c,0,2,r,'#9e520f')
      circle(c,0,0,r,line(c,-r,-r,r,r,'#ab5318','#ffd221','#fff4b5','#e68d10','#ffeb8e'))
      c.beginPath();c.arc(0,0,r*.78,0,tau);stroke(c,'#a65c18',r*.08)
      c.beginPath();c.moveTo(0,-r*.56);c.lineTo(r*.4,0);c.lineTo(0,r*.56);c.lineTo(-r*.4,0);c.closePath();stroke(c,'#a65c18',r*.09)
    }))
  }
 })
}
const focusY=[0,490,443,444,416,474,360,631,409,464,405,378,409]
const movies=[null,tea,coast,city,crown,festival,orbit,null,ocean,sakura,polar,candy,desert]

const colors=['','#e7eabe','#ffe5a9','#99f6ff','#ffde91','#ffde93','#f9d7ff','','#95f6ff','#ffdfdd','#b0ffe5','#ffd7c7','#ffd782']
function create({id,cv,motion,images,phase}){
 const film=movies[id]
 return {moving:motion,draw(c,t){
   const win=phase==='win'&&t<8.8,touch=(phase==='touch'||phase==='deal')&&t<5.4
   const s=t,show=win?S(0,1.14,s)*S(8.8,7.7,s):0,hit=touch?S(0,.61,s)*S(5.4,3.35,s):0
   const f={id:Number(id),t,s,win,touch,show,hit,fx:win?show:hit,x:500,y:469,color:colors[id]}
   tableView(c,cv,focusY[id])
   c.drawImage(images[0],0,0,1000,1400)
   light(c,f);film(c,f)
   if(touch)StudioLight.touch(c,f)
   const fade=c.createLinearGradient(0,0,0,1400)
   fade.addColorStop(0,'#05091b44');fade.addColorStop(.29,'#05091b00')
   fade.addColorStop(.64,'#02061500');fade.addColorStop(1,'#02061574')
   c.fillStyle=fade;c.fillRect(0,0,1000,1400)
 }}
}
module.exports={create,files:(_,id)=>['worlds-'+id]}
