'use strict'
// The tutor moves a virtual pair of fingers on the live controls. Only the
// duel's motion and collision events can clear a test.
const {layout}=require('./pad')
const codes=[0,3,1,2,4],paths=['236','214','236','8236','236236']
const labels=['正摇','反摇','突进','空中','双摇']
const vec={1:[-.707,.707],2:[0,1],3:[.707,.707],4:[-1,0],6:[1,0],7:[-.707,-.707],8:[0,-1],9:[.707,-.707]}
const gold='#ffc362',mint='#88f6d1',paper='#fff1d6',rose='#ff9784'
function begin(d,pad,id,r,auto,slow,flip,safe,name,hand,marks){
 const [p,q]=d.fighters,v=flip?-1:1,gap=[248,196,292,221,258][r]
 p.x=640-v*gap/2;q.x=640+v*gap/2;p.face=v;q.face=-v
 d.dummy='idle';d.showCost=true;p.power=100
 const pos=layout(safe),key=r===2?'kick':'punch',button=key==='kick'?'踢':hand
 const path=paths[r],script=[]
 let frame=67
 for(const k of path){
   script.push({frame,k})
   frame+=k==='8'?20:10
 }
 script.push({frame:frame-4,k:key},{frame:frame+1,k:'release'})
 return {d,pad,id,r,code:codes[r],path,auto,slow,flip,v,name,pos,key,hand,button,script,marks,slot:0,t:0,acc:0,raw:'',n:0,last:-1,pressed:'',began:0,hit:0,cost:0,done:false,cast:false,ok:false,wrong:false,tip:'',actual:'',cancelled:false}
}
function observe(s){
 if(!s||s.done||s.pressed)return
 const k=s.d.fighters[0].lastDir
 if(!vec[k])return
 let seq=s.raw
 if(seq.endsWith(String(k)))return
 if(s.t-s.last>92&&k!==3&&k!==1)seq=''
 seq=(seq+String(k)).slice(-10)
 s.raw=seq;s.last=s.t
 const route=s.r===4?seq.replace(/236323/,'23623'):s.r===3?seq.replace(/[79]/,'8'):seq
 s.n=0
 for(let j=s.path.length;j>0;j--)if(route.endsWith(s.path.slice(0,j))){s.n=j;break}
 if(s.r===4&&route.endsWith('2363'))s.n=3
}
function press(s,k){
 if(!s||s.done||s.pressed||k==='stickCancel'||k==='stickHome'||k==='dash')return
 s.pressed=k;s.began=s.t;s.lastInput=s.raw
}
function notice(s,e){
 if(!s||e.i!==0||s.done)return
 if(e.type==='whiff'&&!s.actual){
   s.actual=e.name
   s.cast=e.motion===s.code&&e.name===s.name
   if(s.cast)s.n=s.path.length+1
 }
 if(e.type==='hit'&&s.cast&&e.name===s.name){
   s.hit++;s.cost+=e.damage;s.recent=s.t
 }
}
function diagnose(s){
 let path=s.lastInput||s.raw,button=s.button
 if(s.cast)return '指令正确，靠近再试'
 if(s.pressed&&s.pressed!==s.key)return '收尾请按「'+button+'」'
 if(s.r===3&&!/[789]/.test(path))return '先上拨跳起，再正摇'
 if(s.r===3&&s.actual&&s.n>=s.path.length)return '起跳后尽早出招'
 if(path.endsWith(s.r===1?'236':'214'))return '摇反了，向'+(s.v*(s.r===1?-1:1)>0?'右':'左')+'收尾'
 if(s.r===4&&s.n<6&&path.endsWith('236'))return '连续正摇两次，再按'+button
 if(s.n>=s.path.length&&s.t-s.last>16&&s.began-s.last>16)return '转到横向就按'+button
 if(s.n>=s.path.length&&s.pressed)return s.r===4?'两圈衔接再快些':'方向正确，连贯些'
 if(s.n>=s.path.length)return '横向到位，同时按'+button
 if(!path.includes('2'))return '先把摇杆压到底部'
 if(!path.includes(s.r===1?'1':'3'))return '贴着外圈划过斜下方'
 return '转到横向再按'+button
}
function finish(s){
 s.done=true
 s.ok=!!(s.cast&&s.hit)
 s.tip=s.ok?(s.auto?s.name:s.slow?'慢放成功':'出招成功')+'   '+s.hit+' 击   '+s.cost+' 伤害':diagnose(s)
 if(s.ok&&!s.auto){
   const n=s.r+(s.flip?5:0)
   s.marks[n]=Math.max(s.marks[n]||0,s.slow?1:2)
 }
}
function drive(s){
 const a=s.script[s.slot]
 if(!a||s.t<a.frame)return
 const [f,q]=s.d.fighters,k=a.k,o=s.pos.stick
 let contacts,type
 if(k==='release'){
   contacts=[{id:-2},{id:-1}];type='end'
 }else if(k===s.key){
   const b=s.pos[k];contacts=[{id:-2,x:b.x,y:b.y}];type='start'
 }else{
   type=s.slot?'move':'start'
   contacts=[{id:-1,x:o.x+s.v*vec[k][0]*77,y:o.y+vec[k][1]*77}]
 }
 s.pad.touch(type,contacts,f,q)
 s.slot++
}
function tick(s,dt){
 const d=s.d,p=d.fighters[0]
 s.acc+=dt
 while(s.acc>=1/120-1e-9){
   s.acc-=1/120;s.t++
   if(!s.done&&s.auto)drive(s)
   d.update(1/120)
   if(s.done)continue
   if(s.pressed){
     if(s.t-(s.recent||s.began)>19&&!d.orbs.length&&!p.attack&&!p.queue.length&&['idle','walk','crouch','guard'].includes(p.state)||s.t-s.began>420)finish(s)
   }else if(!s.auto&&s.raw&&s.t-s.last>93&&!p.pad.down&&!p.pad.up)finish(s)
 }
}
function paint(c,s){
 const done=s.done,sign=s.ok?mint:rose,finished=s.cast&&!done
 const y=110,x=640,w=done?546:s.path.length>4&&!done?490:438
 c.save()
 c.lineCap='round';c.lineJoin='round';c.textAlign='center';c.textBaseline='middle'
 function text(t,x,y,color,width,size=21){
   c.font='bold '+size+'px "PingFang SC",sans-serif';c.fillStyle=color;c.fillText(t,x,y+1,width)
 }
 function arrow(k,x,y,col,r=9){
   const [u,v]=vec[k],a=r*s.v*u,b=r*v
   c.beginPath();c.strokeStyle=col;c.lineWidth=r*.36
   c.moveTo(x-a,y-b);c.lineTo(x+a,y+b)
   c.lineTo(x+.25*a+.72*b,y+.25*b-.72*a)
   c.moveTo(x+a,y+b);c.lineTo(x+.25*a-.72*b,y+.25*b+.72*a);c.stroke()
 }
 function plate(l,r,t,b,color){
   c.beginPath();c.moveTo(l+10,t);c.lineTo(r,t);c.lineTo(r-10,b);c.lineTo(l,b);c.closePath();c.fillStyle=color;c.fill()
 }
 function dot(x,y,r,color,stroke=0){
   c.beginPath();c.arc(x,y,r,0,Math.PI*2)
   if(stroke){c.lineWidth=stroke;c.strokeStyle=color;c.stroke()}else{c.fillStyle=color;c.fill()}
 }
 if(!finished){
   const left=x-w*.5,right=x+w*.5
   plate(left,right,y-22,y+22,'rgba(14,11,22,.9)')
   plate(left,left+94,y-22,y+22,done?s.ok?'#11605a':'#8b3029':'#863b1b')
   text(labels[s.r]+' '+(s.r+1),left+47,y,paper,73,20)
   c.fillStyle=done?sign:gold;c.fillRect(left+3,y+21,w-15,2)
   if(done){
     text(s.tip,x-3,y,sign,w-222)
     c.fillStyle='#99704a';c.fillRect(right-101,y-11,1.4,22)
     text(s.auto?'点按接手':'点按再试',right-56,y,gold,73,17)
     if(!s.ok){
       plate(x-193,x+193,y+25,y+60,'rgba(12,8,17,.84)')
       text('实按',x-151,y+42,gold,60,18)
       const list=s.raw.slice(-7)
       let h=x-92
       for(const k of list){arrow(k,h,y+42,paper,8);h+=27}
       const key=({punch:s.r===2?s.hand:s.button,kick:'踢',skill:'技能',super:'必杀',evade:'闪',burst:'爆气'})[s.pressed]
       text(key|| (s.pressed?'组合':'未按键'),h+22,y+42,rose,70,18)
     }
   }else{
     text(s.name,left+150,y,paper,108)
     const start=left+221,end=right-84,space=(end-start)/(s.path.length-1)
     for(let i=0;i<s.path.length;i++){
       let cx=start+space*i
       if(s.n===i)dot(cx,y,16,'#8a4527')
       arrow(s.path[i],cx,y,i<s.n?mint:i===s.n?gold:paper,9)
     }
     text('＋',right-58,y,gold,22)
     text(s.button,right-31,y,s.n===s.path.length?gold:paper,26,23)
   }
 }
 if(!s.done&&!s.cast&&!s.pressed){
   const o=s.pos.stick,b=s.pos[s.key],pulse=(1+Math.cos(s.t*.117))*.5
   const k=s.path[s.n]
   if(k){
     const side=(s.r===1?-1:1)*s.v
     c.beginPath()
     for(let j=0;j<=14;j++){
       const a=Math.PI/2*j/14,px=o.x+side*94*Math.sin(a),py=o.y+94*Math.cos(a)
       if(j)c.lineTo(px,py);else c.moveTo(px,py)
     }
     c.strokeStyle='#ffc878';c.lineWidth=4;c.stroke()
     const [u,v]=vec[k],hx=o.x+s.v*u*80,hy=o.y+v*80
     dot(hx,hy,16+pulse*4,'rgba(31,12,18,.94)');dot(hx,hy,15+pulse*4,gold,2.6)
     arrow(k,hx,hy,gold)
   }else dot(b.x,b.y,b.r+4+4*pulse,gold,5)
 }
 if(!finished){
   const side=s.flip?5:0
   plate(508,767,477,509,'rgba(15,10,22,.82)')
   text(s.auto?(s.slow?'慢放示范':'原速示范'):s.slow?'慢放跟练':'原速跟练',578,494,paper,90,19)
   for(let j=0;j<5;j++){
     const m=s.marks[side+j]
     dot(648+j*23,494,j===s.r?7:5,m===2?mint:m===1?gold:'#c8afa0',m?0:1.7)
   }
 }
 c.restore()
}
module.exports={begin,observe,press,notice,tick,paint}
