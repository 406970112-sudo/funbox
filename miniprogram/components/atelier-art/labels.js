const {arcEllipse,surface,cover}=require("../../utils/atelier-art/brush")
 const {min,max,sin,cos,PI,abs,pow,exp,floor}=Math
 const TAU=PI*2,clamp=n=>min(1,max(0,n)),mix=(a,b,t)=>a+(b-a)*t
 const ease=(a,b,t)=>{const u=clamp((t-a)/(b-a));return u*u*(3-2*u)}
 const rand=i=>{const n=sin(i*381.267+313.98)*13721.43;return n-floor(n)}
 const glint=(c,x,y,r,color='#fffbe9')=>{
   if(r<.25)return
   c.fillStyle=color;c.beginPath();c.moveTo(x,y-r)
   for(let i=0;i<4;i++){const a=i*PI/2;c.quadraticCurveTo(x+.17*r*(cos(a)+sin(a)),y+.17*r*(sin(a)-cos(a)),x+r*cos(a),y+r*sin(a))}
   c.fill()
 }
 function halo(c,x,y,r,color,a){
   if(a<.005||r<.1)return
   const g=c.createRadialGradient(x,y,0,x,y,r)
   g.addColorStop(0,color);g.addColorStop(.29,color+'98');g.addColorStop(1,color+'00')
   c.save();c.globalAlpha*=min(1,a);c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);c.restore()
 }
 const items={
   cloud:['cloud',90,0,1700,214,.19,.247,'#175385',-.017,.00],
   sweet:['cloud',91,208,1701,214,.132,.223,'#932246',-.041,.03],
   jelly:['cloud',92,416,1700,213,.18,.244,'#04547b',-.025,.00],
   soda:['cloud',80,625,1722,210,.177,.213,'#883015',-.022,-.017],
   cocoa:['kitten',132,0,1634,223,.149,.241,'#713910',-.045,-.015],
   clover:['kitten',121,214,1667,216,.138,.289,'#135938',-.067,.01],
   lucky:['kitten',85,418,1726,212,.164,.244,'#aa2820',-.051,.01],
   sky:['sigils',37,34,949,256,.312,.312,'#0b4c89',0,.018],
   leaf:['sigils',13,324,987,262,.315,.317,'#075b40',-.008,.012],
   prism:['sigils',7,632,1010,241,.315,.315,'#f3edff',0,0],
   crown:['sigils',12,901,1001,280,.307,.307,'#ffe299',.012,.007],
   stamp:['sigils',15,1211,993,294,.292,.325,'#a62421',-.014,-.041]
 }
 const keys=Object.keys(items)
 function decal(key,source,nick,pads,pictures){
   const [name,x,y,w,h,left,right]=items[key]
   const iw=source.width,ih=source.height
   const c=source.getContext('2d')
   c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high'
   // 材质间的透明缝隙是一条曲线，按左半和右半各自的净空取景。
   const preset={
     cloud:[[0,214],[0,205]],sweet:[[219,422],[204,413]],
     jelly:[[422,631],[416,618]],soda:[[634,836],[619,836]],
     cocoa:[[0,227],[0,211]],clover:[[226,434],[211,414]],lucky:[[433,638],[414,621]]
   }
   const l=nick?left:Math.min(.225,left*1.25),r=nick?right:Math.min(.25,right*1.26)
   const dl=Math.round(pads[0]||iw*l),dr=Math.round(pads[1]||iw*r),mid=dl+floor((iw-dl-dr)/2)
   const boundaries=[dl,dr]
   const sl=Math.round(w*left),sr=Math.round(w*right)
   c.save()
   if(preset[key]){
     c.beginPath()
     const [a,b]=preset[key]
     c.rect(0,(a[0]-y)*ih/h,mid,(a[1]-a[0])*ih/h)
     c.rect(mid,(b[0]-y)*ih/h,iw-mid,(b[1]-b[0])*ih/h)
     c.clip()
   }
   const sy=max(0,min(y,preset[key]?.[1][0]||y)),ey=min(y+h,preset[key]?.[0][1]||y+h)
   const draw=(a,b,u,v)=>c.drawImage(pictures[name],x+a,sy,b,ey-sy,u,(sy-y)*ih/h,v,(ey-sy)*ih/h)
   // 全尺寸保留两侧真实轮廓与透明边缘。切片对准原画接缝的整数像素，只延展中间无字底材。
   // 两端与中段在纯底纹处交叠一个采样点，避免高分屏缩放后出现透明缝。
   draw(sl-2,w-sl-sr+4,dl-1,iw-dl-dr+2)
   draw(0,sl,0,dl)
   draw(w-sr,sr,iw-dr,dr)
   c.restore()
   return boundaries
 }
 // 每个饰物有独立坐标系，绘制运动部件时不移动文字、边框或底图。
 function detail(c,key,img,t,compact,parts){
   const w=img.width,h=img.height,[l,r]=parts
   c.clearRect(0,0,w,h);c.drawImage(img,0,0)
   const T=TAU*t/2.57

   const dot=(x,y,s,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,s,0,TAU);c.fill()}
   function beam(x,y,a,length,width,color){
     c.beginPath();c.moveTo(x,y);c.lineTo(x+length*cos(a),y+length*sin(a));c.strokeStyle=color;c.lineCap='round';c.lineWidth=width;c.stroke()
   }
   c.save()
   const x=w-r*.4,y=h*.46
   if(key==='cloud'){
     const sx=w-r*.36,sy=h*.398,R=min(r*.222,h*.173)
     // 保留太阳原有的琉璃高光和云朵绒面。短光束绕过云顶，左边水晶坠由细金线悬挂。
     c.save()
     c.globalCompositeOperation='source-atop'
     halo(c,sx,sy,R*1.95,'#ffcf45',.17+.11*sin(T*2))
     for(let i=0;i<7;i++){
       const a=PI*1.15+i*.356+.056*cos(T*2+i)
       const rad=R*(1.11+.12*sin(T*2+i))
       beam(sx+R*.92*cos(a),sy+R*.92*sin(a),a,rad*.35,R*.085,'#fff6bd')
     }
     glint(c,sx-R*.4*cos(T),sy-R*.41,R*(.19+.12*sin(2*T)))
     c.restore()
     for(let i=0;i<4;i++){
       const q=.25+.13*i,A=.095*sin(T*2+i*.37)
       const X=l*q,Y=h*(.42-.02*i),len=h*(.25-.009*i)
       beam(X,Y,PI*.5+A,len,max(.6,h*.008),'#b578468c')
       const x=X-len*sin(A),y=Y+len*cos(A)
       glint(c,x,y,h*(.053+.025*cos(2*T+i)),'#f4fcff')
       halo(c,x,y,h*.088,'#92eeff',.44)
     }
   }else if(key==='prism'){
     for(const side of [-1,1]){
       for(let j=0;j<7;j++){
         const u=.28+j*.073,X=side<0?l*u:w-r*u,B=h*(.058+.175*abs(sin(T*3+j*.67+side)))
         beam(X,h*.51-B,-PI*.5,-2*B,min(l,r)*.034,j%2?'#3decffb0':'#ff42cfaa')
         halo(c,X,h*.51-B,h*.09,'#76edff',.74)
       }
     }
   }else if(['jelly','soda','sky'].includes(key)){
     for(const side of [-1,1])for(let i=0;i<9;i++){
       const u=(T/TAU*(1+i%2)+rand(i+4))%1
       const R=h*(.024+.042*rand(i*31+2))*sin(u*PI)
       const v=.16+.69*rand(i*9)+.064*cos(T+i)
       const X=side<0?l*v:w-r*v,Y=h*(.83-u*.73)
       dot(X,Y,R,key==='soda'?'#ffce4770':'#56d0fa6b')
       c.lineWidth=h*.012;c.strokeStyle='#fffffe';c.stroke()
       dot(X-R*.35,Y-R*.38,R*.24,'#fff')
     }
     if(key==='sky')for(let i=0;i<2;i++){
       c.strokeStyle=i?'#229eb8a1':'#e4ffff';c.lineWidth=h*.016;c.beginPath()
       for(let j=0;j<=48;j++){
         const a=j/48,X=l*.8+(w-.8*l-.8*r)*a,Y=h*(.739+.03*sin(a*24-T*2+i))
         if(!j)c.moveTo(X,Y);else c.lineTo(X,Y)
       }
       c.stroke()
     }
   }else if(key==='clover'){
     const X=w-r*.61,Y=h*.579
     for(let i=0;i<3;i++)beam(X,Y,T*8+i*TAU/3,h*.17,h*.051,'#ffebbdcf')
     dot(X,Y,h*.055,'#be681f');dot(X,Y,h*.039,'#ffdb55')
   }else if(key==='sweet'){
     const v=(1-cos(T))*.5
     for(let j=0;j<3;j++){
       const X=l+(w-r-l)*(.18+j*.32)
       beam(X,h*.137,PI*.5,h*(.028+.068*v*abs(sin(j+1))),h*.039,'#ff6586')
     }
   }else if(key==='lucky'){
     const X=w-r*.55,Y=h*.665
     const a=.35*sin(T*3)
     beam(X,Y,PI*.5+a,h*.083,h*.021,'#a46b0c')
     dot(X-sin(a)*h*.08,Y+cos(a)*h*.08,h*.073,'#eba210')
     dot(X-sin(a)*h*.08-h*.02,Y+h*.056,h*.021,'#fffad4')
   }else if(key==='cocoa'){
     for(let j=0;j<3;j++){
       const u=(t/2.57+j/3)%1
       c.globalAlpha=.81*sin(u*PI);c.lineWidth=h*.021;c.strokeStyle='#fff6d9';c.beginPath()
       const X=x+(j-1)*r*.123,Y=h*(.61-u*.31)
       c.moveTo(X,Y);c.bezierCurveTo(X-9,Y-h*.08,X+8,Y-h*.13,X,Y-h*.22);c.stroke()
     }
   }else if(key==='leaf'){
     for(let i=0;i<4;i++){
       const u=(t/2.57+i*.25)%1,X=i%2?l*.54:w-r*.4,Y=(.22+.55*u*u)*h
       c.globalAlpha=sin(u*PI)
       dot(X,Y,.061*h,'#439c7aab');dot(X-.018*h,Y-.019*h,.023*h,'#fff')
     }
   }else if(key==='stamp'){
     const X=w-r*.768,Y=h*.37
     for(let i=0;i<3;i++){
       const a=T+i*TAU/3
       c.save();c.translate(X+cos(a)*r*.21,Y+sin(a)*h*.16);c.rotate(a)
       c.beginPath();arcEllipse(c,0,0,h*.061,h*.026,0,0,TAU);c.fillStyle='#ffb7a5';c.fill();c.restore()
     }
   }else if(key==='crown'){
     const ruby=w-r*.34
     halo(c,ruby,h*.46,h*.27,'#ff3f55',.4+.34*sin(3*T))
     glint(c,ruby+h*.03*cos(T),h*.414,h*(.05+.056*sin(T*2)))
   }
   c.restore()
   for(let i=0;i<5;i++){
     const f=.5+.5*sin(T*2+3.7*i),x=i%2?l*(.2+.21*i):w-r*(.16+.154*i),y=h*(.26+.12*i)
     glint(c,x,y,h*(compact?.045:.071)*f)
   }
 }

function unbox(c,cv,pictures){
   const w=390,H=cv.height*w/cv.width,D=H-min(88,.14*H)
   const base=surface(780,Math.round(H*2))
   const b=base.getContext('2d')
   const logo=pictures.balcony
   b.fillStyle='#0e0b20';b.fillRect(0,0,w*2,H*2)
   b.scale(2,2)
   // Preserve the perspective of the balcony in both the short gift
   // header and the full-screen reveal.
   const z=max(w/logo.width,D/logo.height)
   b.drawImage(logo,(logo.width-w/z)/2,(logo.height-D/z)*.45,w/z,D/z,0,0,w,D)
   const fade=b.createLinearGradient(0,D-110,0,D)
   fade.addColorStop(0,'#0e0b2000');fade.addColorStop(1,'#0e0b20')
   b.fillStyle=fade;b.fillRect(0,D-110,w,111)
   const W=min(158,D*.275),floorY=D*.751
   function prop(id,x,y,width,angle,beat=0){
     const [sx,sy,sw,sh]=[[679,232,520,375],[7,734,603,422],[625,673,629,478]][id]
     const h=width*sh/sw
     c.save();c.translate(x,y);c.rotate(angle)
     c.shadowColor='#36001899';c.shadowOffsetY=7;c.shadowBlur=13
     if(id!==2)c.drawImage(pictures.parcel,sx,sy,sw,sh,-width/2,-h/2,width,h)
     else{
       // 从金托边缘分别抬起羽翼，红宝石保持在中轴上。
       c.scale(width/sw,width/sw)
       c.translate(-sw/2,-sh/2)
       c.shadowBlur=0;c.shadowColor='transparent'
       for(const side of [-1,1]){
         const base=side===1?459:170,from=side===1?436:0
         c.save();c.translate(base,221);c.rotate(side*beat*.115);c.translate(-base,-221)
         c.drawImage(pictures.parcel,sx+from,sy,193,sh,from,0,193,sh);c.restore()
       }
       c.drawImage(pictures.parcel,sx+162,sy,305,sh,162,0,305,sh)
     }
     c.restore()
   }
   function motes(t,near){
     for(let i=near?36:0;i<(near?66:36);i++){
       const f=rand(i*12),s=.7+f*(near?3:1),v=(rand(i*61)+(.054+.123*f)*t)%1
       const x=420*rand(58+i*92)-20+sin(t+f*13)*11,y=D*(.82-v*.8)
       c.globalAlpha=sin(PI*v)*(.67+.25*cos(i+t*3))
       halo(c,x,y,3.6*s,'#ffb54f',.36);glint(c,x,y,s*1.45)
     }
     c.globalAlpha=1
   }
   function plume(t){
     for(let i=0;i<142;i++){
       const j=rand(114+i*71),u=t-1.08-rand(3+14*i)*.72
       if(u<0||u>2.52)continue
       // 亮片继承开盖方向，旋转中会忽然闪出金色高光。
       const x=195+(rand(17*i+61)-.5)*297*(1.35-exp(-1.45*u))+9*sin(3*u+i)
       const y=floorY-W*.52-(.48+j*.55)*u*D+.46*u*u*D
       if(y>floorY)continue
       c.save()
       c.globalAlpha=ease(0,.29,u)*ease(floorY,floorY-75,y)
       c.translate(x,y);c.rotate(3.1*u+i)
       if(i%3===0){
         const g=c.createLinearGradient(-3,-5,3,5)
         g.addColorStop(0,i%2?'#a6133c':'#d07329');g.addColorStop(.48,'#ffebbc');g.addColorStop(1,i%2?'#fd92ae':'#f09242')
         c.fillStyle=g;c.scale(sin(i+5*u),.35+j);c.fillRect(-2,-4,4,8)
       }else{
         glint(c,0,0,4.3*j,i%2?'#ffefc0':'#fff')
         halo(c,0,0,9*j,'#ffc654',.48)
       }
       c.restore()
     }
   }
   return t=>{
     c.scale(cv.width/390,cv.width/390)
     c.drawImage(base,0,0,w,H)
     motes(t,false)
     const land=ease(0,.62,t),open=ease(1.02,1.46,t)
     const y=floorY-(1-land)*71+min(0,t<.62?0:-7*abs(sin(14*(t-.62)))*exp(-9*(t-.62)))
     const x=195+1.7*sin(t*41)*ease(.67,.86,t)*(1-open)
     const center=y-.594*W
     c.save();c.translate(195,floorY);c.scale(1,.143)
     halo(c,0,0,W*.81,'#280314',.89*land)
     c.restore()
     c.globalAlpha=ease(0,.265,t)
     prop(0,x,y-W*.346,W,0)
     c.globalAlpha=1
     if(open>0){
       c.save();c.globalCompositeOperation='lighter'
       const r=exp(-3*abs(t-1.39))
       halo(c,195,center,W*(1.12+.13*sin(4*t)),'#ff8f30',(.42+.57*r)*open)
       for(let i=0;i<18;i++){
         const a=(i-9)*.108+.04*sin(t*2+i),v=W*(.76+.94*rand(i+43))
         const X=195+sin(a)*v,Y=center-cos(a)*v
         const g=c.createLinearGradient(195,center,X,Y)
         g.addColorStop(0,'#ffdb8e7c');g.addColorStop(1,'#ffda8200')
         c.globalAlpha=open*(.38+.11*cos(i+t*3));c.fillStyle=g
         c.beginPath();c.moveTo(195,center+6);c.lineTo(X-11,Y);c.lineTo(X+8,Y+3);c.fill()
       }
       c.restore()
       plume(t)
     }
     // 盒盖抛起后离开画面，避免穿过升起的心形宝石。
     const a=clamp((t-1.055)/1.03),L=W*1.16
     const lx=x-345*(.34*a+.66*a*a)
     const ly=y-.865*W-W*1.09*4*a*(1-a)+57*a
     c.globalAlpha=ease(0,.265,t)
     if(a<1)prop(1,lx,ly,L,-a*1.01)
     c.globalAlpha=1
     if(t>1.34){
       const rise=1-(1-clamp((t-1.34)/1.25))**3
       const hx=195,hy=mix(center+37,D*.318,rise)
       const hw=W*(.25+1.075*rise)
       c.save()
       c.beginPath();c.rect(0,0,w,center+8);c.clip()
       halo(c,hx,hy,hw*.87,'#ffab4e',.64+.16*sin(4*t))
       prop(2,hx,hy,hw,0,sin((t-1.34)*6.37))
       glint(c,hx+hw*.093,hy-hw*.048,9+6*sin(t*4))
       glint(c,hx-hw*.15,hy-hw*.13,8+5*cos(t*3))
       c.restore()
       for(let i=0;i<93;i++){
         const u=clamp((t-1.91-i*.0073)/.58),a=(i/92)*TAU
         if(!u)continue
         const z=W*.052*(.53+.47*u)
         const X=hx+z*(16*sin(a)**3),Y=hy-z*(13*cos(a)-5*cos(2*a)-2*cos(3*a)-cos(4*a))-z*2
         c.globalAlpha=u
         halo(c,X,Y,6,'#ffb052',.64)
         glint(c,X,Y,2+.9*cos(i+t*4))
       }
       c.globalAlpha=1
     }
     motes(t,true)

   }
}
function files(kind,id) {
  if(kind==='box')return ['party-parcel','party-balcony']
  if(kind==='setting')return ['party-'+(keys.indexOf(id)<6?'seasons':'places')]
  return ['party-'+items[id][0]]
}
function create({kind,id,cv,c,images,motion,mode}){
  if(kind==='box'){
    const draw=unbox(c,cv,{parcel:images[0],balcony:images[1]})
    return {moving:motion,duration:4.62,draw:(_,t)=>draw(motion?t:2.74)}
  }
  const w=cv.width,h=cv.height
  if(kind==='setting')return {moving:false,draw:c=>cover(c,images[0],0,0,w,h,2,3,keys.indexOf(id)%6)}
  const nick=kind==='nick',pic=items[id]
  const source=surface(w,h)
  const pads=nick?[min(w*.30,h*.93),min(w*.30,h*.93)]:[min(w*.21,h*.88),min(w*.245,h*1.02)]
  const parts=decal(id,source,nick,pads,{[pic[0]]:images[0]})
  return {moving:motion,draw(c,t){
    if(motion)detail(c,id,source,t,mode!=='detail',parts)
    else c.drawImage(source,0,0)
  }}
}
module.exports={files,create,items}
