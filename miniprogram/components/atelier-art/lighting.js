const {surface}=require("../../utils/atelier-art/brush")
const {min,max,abs,PI,cos,sin,sqrt,floor,exp}=Math
const tau=PI*2,fract=n=>n-floor(n),clamp=x=>max(0,min(1,x))
const rnd=n=>fract(29537.617*sin(n*22.659+4.557))
function smooth(a,b,x){x=clamp((x-a)/(b-a));return x*x*(3-2*x)}
function gradient(g,...args){
 args.forEach((a,i)=>Array.isArray(a)?g.addColorStop(...a):g.addColorStop(i/(args.length-1),a))
 return g
}
function line(c,x1,y1,x2,y2,...cols){return gradient(c.createLinearGradient(x1,y1,x2,y2),...cols)}
function radial(c,x,y,r,...cols){return gradient(c.createRadialGradient(x,y,0,x,y,max(.01,r)),...cols)}
function circle(c,x,y,r,col){
 if(r<=0)return;c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,tau);c.fill()
}
function soft(c,x,y,r,color,opacity=1){
 if(opacity<=.001||r<=.01)return
 c.save();c.globalAlpha*=min(1,opacity)
 c.fillStyle=radial(c,x,y,r,color,[.24,color+'a3'],[.55,color+'41'],color+'00');c.fillRect(x-r,y-r,r+r,r+r)
 c.restore()
}
function brush(w,h,fn){
 const s=surface(w,h)
 const b=s.getContext('2d')
 fn(b,w,h);return s
}
const flares=new Map()
function spark(c,x,y,r,col='#ffd493'){
 if(r<=0)return
 if(!flares.has(col))flares.set(col,brush(84,84,b=>{
   soft(b,42,42,42,col,.44);soft(b,42,42,22,col,.96)
   circle(b,42,42,6.4,'#fffbe6')
 }))
 c.drawImage(flares.get(col),x-r,y-r,r+r,r+r)
}
function glint(c,x,y,r,col='#ffd493',a=.0){
 if(r<.24)return
 c.save();c.translate(x,y);c.rotate(a)
 spark(c,0,0,1.49*r,col)
 for(let i=0;i<2;i++){
  c.beginPath();c.moveTo(-r,0)
  c.quadraticCurveTo(0,-r*.092,r,0);c.quadraticCurveTo(0,r*.092,-r,0)
  c.fillStyle=line(c,-r,0,r,0,col+'00','#fffff6',col+'00');c.fill()
  c.rotate(PI*.5);r*=.69
 }
 c.restore()
}
function trail(c,x,y,dx,dy,col,w=2){
 c.strokeStyle=line(c,x-dx,y-dy,x,y,col+'00',col+'77','#fffcf8')
 c.beginPath();c.moveTo(x-dx,y-dy);c.lineTo(x,y);c.lineWidth=w;c.stroke()
}
function motes(c,t,col,n,rise,bright){
 c.save();c.globalCompositeOperation='lighter'
 for(let i=0;i<n;i++){
   let j=19.32*i,a=1.3*t+j
   let k=fract(rnd(j)-rise*t*(.012+.025*rnd(j+1)))
   c.globalAlpha=clamp(bright*(.16+.79*(.5+.5*sin(a))**3))*smooth(.0,.12,k)*smooth(1.,.9,k)
   let r=(5+17*rnd(j+4)**3)*(.86+.19*sin(a*.76))
   spark(c,rnd(j+5)*1040-20+sin(a*.62)*26,k*1450-20,r,col)
 }
 c.restore()
}
function touch(c,f){
 if(!f.touch||f.s>1.81)return
 const {x,y,s,color,id}=f
 c.save();c.globalCompositeOperation='lighter'
 let vertical=[2,3,5,9,10,12].includes(id)?.36:1
 c.translate(x,y)
 const front=smooth(0,.35,s)*smooth(1.73,.21,s)
 soft(c,0,0,132,color,.28*front)
 for(let i=0;i<45;i++){
   const a=tau*rnd(21*i+123)
   const u=clamp((s-.12*rnd(3*i))/(.54+.97*rnd(i+41)))
   const v=1-(1-u)**2
   const len=45+158*rnd(170*i+1)
   const px=cos(a)*len*v,py=sin(a)*len*vertical*v-(vertical<.49?340:77)*u*(1-u)
   c.globalAlpha=sin(PI*u)*.83
   spark(c,px,py,6+9*rnd(9*i+1),color)
 }
 if([2,5,9,10,3,8].includes(id)){
   c.scale(1,vertical)
   for(let i=0;i<3;i++){
     const u=clamp((s-.142*i)/1.31),r=10+200*(u*(1.74-.74*u))
     c.globalAlpha=.52*(1-u)*sin(PI*sqrt(u))
     c.beginPath();c.arc(0,0,r,0,tau)
     c.strokeStyle=line(c,-r,-r,r,r,color+'00',color+'52',color,color+'21',color+'da')
     c.lineWidth=1.69/vertical;c.stroke()
   }
 }
 c.restore()
}
// Local highlights over the painted water, windows, snow and metal.
function light(c,{id,t,show}){
  const [x,y,rx,ry,color]=[
    [],[595,109,310,310,'#ffeab9'],[640,525,304,106,'#fff9c7'],
    [142,328,92,312,'#f288f8'],[512,490,190,450,'#ffd884'],
    [836,178,125,170,'#ff9333'],[412,350,276,251,'#846eff'],[],
    [510,31,257,434,'#7deaff'],[608,355,295,115,'#ffbcdf'],
    [518,218,446,272,'#36ffbb'],[283,186,157,225,'#ffdda1'],[705,230,249,227,'#ffcd89']
  ][id]
  c.save();c.globalCompositeOperation='screen'
  c.translate(x,y);c.scale(rx/ry,1)
  soft(c,0,0,ry,color,.06+.082*(.5+.5*sin(2.1*t))+.12*show)
  c.restore()
}
module.exports={gradient,radial,line,circle,soft,brush,spark,glint,trail,motes,touch,light,tau,fract,clamp,rnd,smooth}
