'use strict'
const {pt,shift,mix,middle,clamp,progress,ease,smooth,tau,sin,cos,arc,palette} = require('./paint')
const {extraSolo} = require('./extras-solo')
function solo(pen,id,a,b,view){
  const {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,hearts,spray,vapor,
    streak,flash,tread,bomb,explosion,cage,mugs,cloud,thunder,rain,parasol,freeze,stream,water}=pen
  const f=(start,ms)=>progress(t,start,ms)
  const d=b.x<view.w/2?1:-1
  const at=(x,y)=>shift(b,x*d,y)
  const r=view.radius
  const eye=at(0,-r*.77)
  const head=at(0,-r-9)
  const room=Math.min(b.y-43,75)
  // 大件礼物放在姓名牌内侧。帽子、眼镜以及命中痕迹都以头像为准。
  const side=pt(clamp(b.x+d*(r+37),58,view.w-58),clamp(b.y+7,57,view.h-54))
  const stage=pt(clamp(b.x+d*(r+13),76,view.w-76),clamp(b.y+7,66,view.h-54))
  const towards=a.x<b.x?1:-1
  const up=ease(f(0,530))
  const land=560
  const dt=t-land
  const incoming=f(0,land)
  const rise=(p,amount=49)=>shift(p,0,amount*(1-up))
  function fly(id,p=b,size=70,spin=0,lift=45){
    const u=incoming,h=Math.min(lift,Math.min(a.y,p.y)*.65)
    streak(a,p,u,h,11,undefined,view.bend)
    sprite(id,arc(a,p,u,h,view.bend),size*(.57+.43*u),spin*(u-1))
  }
  function flyBug(p){
    group(p,.2*sin(t/50),()=>{
      for(const s of [-1,1])oval(pt(s*4,-3),4,5+2*sin(t/17),'#b7efff','#27406b',1,s*.8)
      oval(pt(0,1),4,6,'#1e2336')
      for(const x of [-2,2])oval(pt(x,4),1.5,2,'white')
    })
  }
  function serve(name,p=side,size=87){
    const u=smooth(f(0,600))
    sprite(name,arc(a,p,u,22),size*(.45+.55*u),-.22*sin(Math.PI*u))
  }
  switch(id){
    case 'slipper':
      if(dt<0)fly(id,b,80,towards*tau*1.34)
      else tread(b,dt)
      break
    case 'pan':{
      const drop=f(350,245),recoil=f(595,430)
      const q=at(14+9*(1-drop),-room+(room-21)*drop**3-36*sin(recoil*Math.PI))
      fade(f(0,195)*(1-recoil**2),()=>sprite(id,q,112,d*(-.76+.86*drop+.7*sin(Math.PI*recoil)),{flip:d<0}))
      if(t<595)break
      flash(eye,t-595)
      const orbit=shift(head,0,3)
      fade(f(610,170),()=>{
        oval(orbit,39,11,null,'#fff4aa9e',1.7)
        for(let i=0;i<4;i++){
          const a=t/173+i*tau/4
          star(shift(orbit,39*cos(a),11*sin(a)),8+2*sin(a),t/175)
        }
      })
      break
    }
    case 'glove':{
      const base=middle(a,b,.29),theta=Math.atan2(b.y-base.y,b.x-base.x)
      const dist=Math.hypot(b.x-base.x,b.y-base.y)
      const ext=f(315,225)**3-ease(f(610,465))
      const len=mix(47-32*f(0,315),dist-26,ext)
      fade(1-f(1040,370),()=>group(base,theta,()=>{
        rectAt(pt(0,0),14,39,6,'#474570','#f7faff',2)
        const coils=Array.from({length:96},(_,i)=>pt(i*len/95,12*sin(i*tau/12)))
        path(coils,'#374269',5)
        path(coils,'#c7e7ff',2.6)
        sprite(id,pt(len+18,0),91,1.18,{crop:[0,0,1,.73]})
      }))
      flash(b,t-540,'#ff5523')
      if(t>535)for(let i=-2;i<=2;i++){
        const u=f(540,470)
        fade(1-u,()=>path([at(-25,i*7),at(-37-u*14,i*16)],'#fff0a1',3))
      }
      break
    }
    case 'poop':
    case 'sock':{
      const sock=id==='sock',p=sock?at(7,-r+12):at(0,-r+1)
      const u=f(0,450)
      const q=sock?shift(p,0,-50*(1-u*u)):arc(a,p,u,30)
      fade(u*3,()=>sprite(id,q,sock?77:71,sock?-.5+.76*sin((t-430)/123)*Math.exp(-Math.max(0,t-420)/615):0))
      if(t<450)break
      vapor(shift(p,0,-13),t-450,'#bce548',31)
      if(!sock)for(let j=0;j<3;j++){
        const phase=t/155+tau*j/3
        flyBug(shift(p,44*cos(phase),19*sin(phase)+8*sin(phase*3)))
      }
      break
    }
    case 'swat':{
      const u=f(0,725)
      const bug=at(71*(1-u)+24*sin(11*u)*(1-u),sin(u*16)*29*(1-u))
      if(t<740)flyBug(bug)
      const snap=f(520,223)**3
      const q=shift(bug,14*d,-room*(1-snap)+16)
      fade(f(160,200)*(1-f(878,350)),()=>sprite(id,q,100,d*(-1.12+.69*snap),{flip:d>0}))
      flash(b,t-740)
      if(t>=740)fade(1-f(1600,330),()=>group(b,.5,()=>{
        for(const s of [-1,1])oval(pt(8*s,0),7,4,'#d0edff','#132551')
        oval(pt(0,0),6,8,'#222439')
        textAt('×',pt(0,0),13,'#fff',null)
      }))
      break
    }
    case 'fish':{
      const wind=f(0,500),slap=f(500,175)**2,v=f(675,860)
      const q=t<675?middle(a,at(58-55*slap,0),ease(wind)):at(3+52*v,91*v*v-32*Math.abs(sin(v*7)))
      fade(1-v*v,()=>sprite(id,q,98,d*(-1.05+sin(t/55)*.16+1.43*slap+v*3.1),{flip:d<0}))
      spray(b,t-671,palette.water,23,1.12)
      if(t>=675)fade(f(675,130)*(1-f(1550,420)),()=>group(b,-.42,()=>{
        path([pt(-24,0),pt(15,0),pt(24,-9),pt(24,9),pt(15,0)],'#dffaff',2.8)
        for(let i=-11;i<15;i+=7)path([pt(i,-8),pt(i+5,0),pt(i,8)],'#dffaff',2.8)
        oval(pt(-17,0),7,9,'#dffaff')
        oval(pt(-19,-2),2,2,'#326699')
      }))
      break
    }
    case 'crackers':{
      const p=shift(side,0,-44)
      const lit=f(0,460)
      const n=Math.min(6,Math.floor(Math.max(0,t-455)/197))
      fade(up*3,()=>{
        path([p,shift(p,0,(6-n)*14)],'#e7322b',3)
        oval(shift(p,0,-4),6,7,null,'#ffa233',3)
        for(let i=n;i<6;i++){
          const q=shift(p,0,74-14*i),sign=i%2?1:-1
          group(q,-sign*.96,()=>{
            rectAt(pt(0,13),15,26,4,'#ed3820','#912329')
            for(const y of [4,21])rectAt(pt(0,y),15,4,1,'#ffd43c')
            rectAt(pt(-4,12),2,9,1,'#ffa461')
          })
        }
      })
      if(n<6)star(shift(p,0,84-14*n+15*(1-lit)),7+3*sin(t/23),t/30,7)
      for(let i=0;i<6;i++){
        const q=shift(p,i%2?15:-15,80-14*i),dt=t-455-(i+1)*197
        flash(q,dt)
        spray(q,dt,palette.red,11,.77,'paper')
      }
      break
    }
    case 'storm':{
      const tip=at(room<47?67:6,-room+6)
      fade(1-f(1260,290),()=>cloud(tip,up))
      if(t>=718){
        fade(f(718,145)*(1-f(1640,420)),()=>oval(b,r,r,'#242038cc'))
        vapor(eye,t-837,'#a6a2ad',44,2)
      }
      thunder(tip,b,t-566)
      break
    }
    case 'umbrella':{
      const p=at(0,-Math.max(-4,Math.min(r-9,b.y-53)))
      parasol(p,t-70)
      break
    }
    case 'ice':
      if(t<470){
        for(let i=0;i<8;i++){
          const a=t/93+tau*i/8,u=1-f(0,470)
          textAt('❄',shift(b,cos(a)*u*70,sin(a)*u*70),19,'#e9fbff','#51bcff',1.5)
        }
      }else freeze(b,t-470,r+12)
      break
    case 'shield':{
      const q=shift(b,0,65*(1-up))
      const hit=sin(Math.PI*f(755,310))
      halo(b,65,'170,221,255')
      sprite(id,q,95-hit*9)
      const start=at(85,-37)
      const u=f(360,410)-f(770,490)
      if(u>0)fade(u*3,()=>star(arc(start,at(19,-9),u,14),14,t/71,6))
      flash(at(19,-9),t-770,'#71cbff')
      break
    }
    case 'bomb':
      if(t<1190){
        bomb(arc(a,b,incoming,46),78,.49*sin(incoming*tau)+.08*sin(t/18)*f(570,540))
      }else explosion(b,t-1190)
      break
    case 'splash':water(a,b,t);break
    case 'tomato':
    case 'egg':{
      const egg=id==='egg'
      if(dt<0){fly(id,b,65,tau*.82);break}
      spray(b,dt,egg?['#fff8da','#fff','#ffce3f']:palette.red,18,1.3)
      const slip=f(570,1330)**2
      const spot=at(0,slip*39)
      for(let i=0;i<12;i++){
        const angle=i*tau/12
        oval(shift(spot,cos(angle)*21,sin(angle)*17),7+i%6,7+4*sin(i),egg?'#ffffedea':'#f73022ed',null,0,angle)
      }
      oval(spot,21,17,egg?'#fffef0':'#f93820')
      if(egg){
        oval(spot,15,14,'#ffab12','#ed790d')
        oval(shift(spot,-5,-6),5,3,'#fff473')
        for(const s of [-1,1]){
          const v=progress(dt,0,540)
          fade(1-v,()=>sprite('egg',shift(b,s*v*46,75*v*v-17*v),54,s*v*3,{crop:[s===1?.5:0,0,.5,1]}))
        }
      }else{
        for(let j=0;j<6;j++)oval(shift(spot,13*cos(j),10*sin(j)),3,1.6,'#ffd362',null,0,j*3)
        for(let j=0;j<3;j++){
          const drop=shift(b,(j-1)*15,13+f(610+j*148,1250)**2*60)
          path([shift(spot,(j-1)*15,5),drop],'#e42115',5)
          oval(drop,4,6,'#ed291a')
        }
      }
      break
    }
    case 'cage':cage(stage,t-885);break
    case 'chicken':{
      const u=f(0,925)
      const q=arc(a,stage,u,29)
      const bird=shift(q,0,-19*Math.abs(sin(t/90))*(1-f(850,270)))
      sprite(47,bird,67,.13*sin(t/45)*(1-f(1030,300)))
      const net=f(535,520)
      const hook=shift(bird,76*d*(1-net),-61*(1-net))
      fade(net,()=>group(hook,(1-net)*1.3,()=>{
        path([pt(26,21),pt(53,44)],'#9c4735',8)
        oval(pt(0,0),35,32,'#ffffff16','#ff4b3d',5)
        g.clip()
        for(const k of [-1,1])for(let i=-60;i<=60;i+=12)path([pt(-40,i+40*k),pt(40,i-40*k)],'#fff9',1.3)
      }))
      if(t>1120)textAt('!',shift(stage,23,-33),28,'#ffdc4d')
      break
    }
    case 'award':{
      const p=rise(stage,30)
      fade(up,()=>{
        const roll=ease(f(0,530))
        path([shift(stage,-28,10),shift(stage,28,10),shift(stage,53*roll,59*roll),shift(stage,-53*roll,59*roll)],'#ffbf58',2,'#d83238')
        for(const s of [-1,1]){
          const tip=shift(stage,s*72,-86)
          path([tip,shift(stage,-28,34),shift(stage,28,34)],null,0,'#fff0a762')
        }
        halo(stage,79)
        sprite(id,p,94)
        shine(p,54,42,10)
      })
      fade(f(800,230),()=>{
        rectAt(shift(stage,0,41),104,28,5,'#a93623','#ffe785',2)
        textAt('最佳影帝',shift(stage,0,42),19,'#ffe980','#8d240f')
      })
      spray(shift(stage,0,-27),t-625,palette.party,28,1.6,'paper')
      break
    }
    case 'tissue':{
      const box=at(55,23),wipe=f(440,1220)
      for(const s of [-1,1]){
        const u=f(0,715)
        const tear=shift(b,s*12,2+14*u)
        fade(u*4*(1-f(s<0?730:950,200)),()=>oval(tear,4,8,'#64d6ff','#d9fbff'))
      }
      fade(1-f(1430,400),()=>sprite(id,rise(box),66))
      const start=shift(box,0,-15)
      const hand=at(16*cos(wipe*12),7+5*sin(wipe*15))
      const p=arc(start,hand,ease(f(435,365)),25)
      fade(f(433,155)*(1-f(1660,320)),()=>group(p,.25*sin(wipe*12),()=>{
        path([pt(-18,-15),pt(-4,-12),pt(18,-16),pt(16,2),pt(19,15),pt(-15,18)],'#a9bfd7',1.4,'#fffdfb')
        path([pt(-18,-15),pt(-5,-7),pt(-15,18)],'#dae1ec',1.1,'#ecf4ff')
      }))
      if(t>1660)shine(b,r+2,r)
      break
    }
    case 'abacus':{
      const p=rise(stage)
      fade(up,()=>group(p,-.16,()=>{
        rectAt(pt(0,0),104,77,7,'#812616','#ffc454',3)
        rectAt(pt(0,0),92,64,2,'#4f211a')
        for(let i=0;i<7;i++){
          const x=13*i-39
          path([pt(x,-31),pt(x,31)],'#ffcf83',2)
          const phase=smooth(clamp(.5+1.7*sin(i*1.9+t/(79-31*f(400,800)))))
          for(let j=0;j<5;j++){
            const y=j===0?-26+phase*10:-6+j*7+(1-phase)*7
            oval(pt(x,y),6.1,3.7,'#ffad26','#a04a0c',1)
            oval(pt(x-1,y-1),3.8,.9,'#ffe984')
          }
        }
        path([pt(-47,-10),pt(47,-10)],'#da5d1c',5)
      }))
      vapor(shift(p,0,-32),t-958,'#e4e4ea',47)
      break
    }
    case 'turtle':{
      const u=f(0,1570)
      const q=middle(a,head,.9*u+.1*Math.floor(u*9)/9)
      const stride=sin(t/79)*(1-f(1490,300))
      sprite(id,shift(q,0,-4*Math.abs(stride)),67,.075*stride,{flip:towards>0})
      if(t>1630)textAt('…',shift(head,d*39,-7),24,'white','#244862')
      break
    }
    case 'alarm':{
      const q=rise(side,35)
      const ring=t>395&&t%680<480
      sprite(id,shift(q,ring?2*sin(t/10):0,0),88,ring?.145*sin(t/22):0)
      if(ring)for(const s of [-1,1])for(let j=0;j<2;j++){
        group(shift(q,29*s,-20),-.52*s,()=>{
          g.beginPath()
          const ang=s<0?Math.PI:0
          g.arc(0,0,13+9*j+4*sin(t/38),ang-.7,ang+.66)
          g.lineWidth=3
          g.strokeStyle=j?'#ffcf35':'#fff7c2'
          g.stroke()
        })
      }
      break
    }
    case 'ox':
    case 'ace':
    case 'crown':{
      const entry=ease(f(0,660))
      const p=shift(head,0,-Math.min(54,room)*(1-entry))
      const crown=id==='crown'
      const size=2*r+19
      if(id==='ox'){
        fade(1-f(639,280),()=>sprite(id,arc(a,p,entry,26),73))
        fade(f(515,210),()=>sprite(45,shift(p,0,10),size,-.08))
        if(t>810){
          const q=at(r+27,-22+4*sin(t/103))
          textAt('哞~',q,20,'#ffe170','#702514')
        }
      }else{
        fade(entry,()=>sprite('crown',shift(p,0,crown?0:-4),crown?size:size*.71,-.09))
        if(id==='ace'){
          const v=ease(f(545,420))
          fade(v,()=>sprite('ace',at(52*(1-v),-13),size*1.04,0,{crop:[0,.395,1,.605]}))
          if(t>928&&t<1528)star(at(mix(-r*.7,r*.7,f(928,600)),0),8,.2,4,'#fff')
        }
        if(t>=670)shine(p,size*.52,23)
      }
      break
    }
    case 'mirror':{
      const p=arc(a,side,up,20)
      sprite(id,p,124,-.25)
      const face=shift(p,0,-14)
      group(face,0,()=>{
        oval(pt(0,0),28,26,'#7acdff')
        g.clip()
        pen.avatar(pt(0,0),view.dest,29)
        fade(f(776,220),()=>{
          oval(pt(0,0),30,30,'#abeaff')
          sprite(44,pt(0,1),59)
        })
        const x=mix(-50,45,f(540,720))
        path([pt(x-9,30),pt(x+9,-30)],'#fffffff0',10)
      })
      shine(face,38,31)
      break
    }
    case 'luck':{
      halo(b,58,'255,211,70',.88*(1-f(420,970)))
      const q=shift(a,0,-17)
      for(let i=0;i<13;i++){
        const u=f(i*85,910)
        if(u<=0||u>=1)continue
        const start=shift(b,cos(i*2)*24,sin(i*2)*24)
        const h=24+20*sin(i)
        const tip=arc(start,q,u,h)
        const offset=sin(u*Math.PI)*sin(i*7)*25
        const prev=arc(start,q,clamp(u-.085),h)
        path([shift(prev,offset,0),shift(tip,offset,0)],'#fff796ad',3)
        star(shift(tip,offset,0),7+4*sin(u*Math.PI),t/189)
      }
      fade(f(752,445),()=>{halo(q,54);shine(q,39,32,9);sprite(id,q,68)})
      break
    }
    case 'milk':{
      const pour=f(460,940)
      const lip=at(0,11)
      const mouth=at(30,-7)
      const angle=d*(1.8+.68*sin(Math.PI*pour))
      const q=arc(a,shift(mouth,32*sin(angle),32*cos(angle)),up,20)
      fade(1-f(1520,400),()=>sprite(id,q,80,-angle-.3))
      stream(mouth,lip,pour,'#fff7dc',8)
      fade(f(772,290),()=>{
        for(const i of [-1,1])oval(shift(lip,6*i,0),8,4,'#fffcec',null,0,-.25*i)
        shine(lip,27,16,4)
      })
      break
    }
    case 'lemon':{
      const q=shift(a,0,-Math.min(37,a.y-30))
      const squeeze=f(520,690),amount=sin(Math.PI*squeeze)
      const p=arc(b,q,up,21)
      sprite(id,p,77,-.18)
      for(const s of [-1,1]){
        const x=s*(47-amount*17)
        fade(amount,()=>path([shift(p,x+s*9,-9),shift(p,x,0),shift(p,x+s*9,9)],'#fff05c',4))
      }
      spray(q,t-870,['#dfed39','#ffec42','#fafcb1'],17,.87)
      fade(f(964,187),()=>textAt('酸！',shift(a,-36,15),22,'#eaff67','#628522'))
      break
    }
    case 'fireworks':{
      for(let i=0;i<3;i++){
        const delay=i*404,u=f(delay,509),v=f(delay+509,1070)
        const tip=shift(stage,(i-1)*43,i===1?-39:0)
        const start=shift(stage,0,55)
        if(u>0&&u<1){
          const q=arc(start,tip,u,20)
          streak(start,tip,u,20,5)
          star(q,7)
        }
        if(v<=0||v>=1)continue
        const color=['#ff6793','#ffcd39','#63eeff'][i]
        halo(tip,72*(1-v),['255,52,130','255,165,25','43,209,255'][i])
        for(let j=0;j<29;j++){
          const rad=(j%2?42:69),angle=j*tau/29
          const pos=u=>shift(tip,cos(angle)*rad*ease(u),sin(angle)*rad*ease(u)+56*u*u)
          fade(1-v*v,()=>{
            path([pos(Math.max(0,v-.1)),pos(v)],color,2.6)
            oval(pos(v),2.3,2.3,'#fff5c4')
          })
        }
      }
      break
    }
    case 'koi':{
      const k=f(0,1920)
      const theta=k*tau*1.27+Math.PI
      const pond=at(7,11)
      const q=shift(pond,49*cos(theta),19*sin(theta)-35*Math.abs(sin(theta)))
      oval(pond,49,18,'#3baadd32','#a4f1ff',2)
      for(let i=1;i<10;i++){
        const s=theta-i*.081
        fade(1-i/10,()=>oval(shift(pond,49*cos(s),19*sin(s)),5-i*.44,3,'#abf3ff'))
      }
      sprite(id,q,63,.53*cos(theta),{flip:sin(theta)<0})
      for(const step of [0,752,1508])spray(shift(pond,(step===752?1:-1)*46,0),t-step,palette.water,9,.59)
      break
    }
    case 'fortune':{
      const bag=shift(side,0,23)
      serve(id,bag,79)
      const u=ease(f(629,478)),p=shift(bag,0,-51*u)
      fade(u,()=>group(p,.18*sin(t/211),()=>{
        halo(pt(0,0),55)
        group(pt(0,0),Math.PI/4,()=>rectAt(pt(0,0),42,42,3,'#e52c21','#ffcf40',2))
        textAt('福',pt(0,0),32,'#ffe260','#a42717',1.4)
        shine(pt(0,0),39,31)
      }))
      spray(bag,t-660,palette.spark,16,.9,'paper')
      break
    }
    case 'boba':{
      const q=arc(a,side,up,30)
      const shake=clamp(1-f(1240,390))*f(480,120)
      const jiggle=sin(t/56)*shake
      group(shift(q,0,jiggle*5),jiggle*.14,()=>{
        sprite(id,pt(0,0),101)
        for(let j=0;j<7;j++){
          const h=Math.abs(sin(t/114+j*5.5))*shake
          oval(pt((j%4-1.5)*9,31-9*(j%2)-21*h),4,4,'#50271e','#ae6434',.8)
        }
        shine(pt(0,-5),40,39,4)
      })
      break
    }
    case 'leg':{
      const plate=shift(side,0,24)
      fade(up,()=>{
        oval(plate,51,17,'#faf9f2','#94b1d6',3)
        oval(plate,40,11,'#ffedbb','#dfcfa4')
      })
      const u=f(0,700)
      sprite(id,arc(a,shift(plate,0,-18),u,Math.min(57,a.y*.7)),87,-2.1+2.77*u+.18*sin(Math.PI*f(700,250)))
      vapor(shift(plate,0,-39),t-710)
      break
    }
    case 'gongfu':
    case 'cappuccino':{
      const tea=id==='gongfu',x=side.x+15*d,y=side.y
      const cup=pt(x-18,y+25)
      const u=f(420,900)
      const spout=pt(x+1,y-21)
      const tilt=sin(Math.PI*u)*.67
      if(tea){
        fade(up,()=>sprite(id,shift(cup,23,-10),78,0,{crop:[0,.615,.48,.385]}))
        const q=shift(spout,32*cos(tilt)+6*sin(tilt),6*cos(tilt)-32*sin(tilt))
        fade(1-f(1480,320),()=>sprite(id,arc(a,q,up,18),82,-tilt,{crop:[0,0,1,.625]}))
      }else{
        fade(up,()=>sprite(id,shift(cup,0,-3),96))
        fade(up*(1-f(1500,340)),()=>group(rise(spout,24),-tilt,()=>{
          rectAt(pt(24,0),36,28,6,'#e7f1ff','#84a8cc',2)
          rectAt(pt(45,-2),12,17,4,null,'#cfe9ff',4)
          path([pt(9,8),pt(-4,0),pt(13,-6)],null,1,'#fff')
          oval(pt(24,-13),17,4,'#6c351c','#eff8ff',2)
        }))
      }
      const surface=shift(cup,tea?-2:0,tea?3:-14)
      stream(spout,surface,u,tea?'#d8892a':'#fff9e4',tea?4:6)
      if(!tea)fade(f(1050,300),()=>textAt('♥',surface,25,'#fff8eb','#cc7927',1.4))
      vapor(shift(surface,0,-6),t-1040,'#fff9e5',40,2)
      break
    }
    case 'rose':{
      serve(id,side,100)
      for(let i=0;i<13;i++){
        const u=f(435+i*77,965)
        const p=shift(side,56*sin(i*3.8+u*2.4),-45+u*u*99)
        fade(sin(u*Math.PI),()=>oval(p,6,3+i%3,i%2?'#ff4955':'#de123b','#ff9c9c',1,i+u*6))
      }
      break
    }
    case 'cheers':mugs(side,a,b,smooth(f(0,738)),t-738);break
    case 'handshake':
    case 'clap':
    case 'salute':{
      const clap=id==='clap',salute=id==='salute'
      const p=clap||salute?side:middle(a,b)
      const beats=clap?t%540:t
      const close=smooth(progress(beats,clap?63:0,clap?199:645))
      const clasp=clap?close*(1-smooth(progress(beats,333,204))):close
      const jiggle=salute?-13*sin(Math.PI*f(740,850)):8*sin((t-655)/77)*sin(Math.PI*f(655,1060))
      // 合掌前分别画完整的两只手，指尖和手腕绕不同轴旋转。
      const joined=clap?0:f(512,121)
      for(const s of [-1,1]){
        const origin=clap||salute?shift(p,49*s,0):(s*towards<0?a:b)
        const q=middle(origin,shift(p,(clap?13:20)*s,clap?8:1),clasp)
        const angle=clap?s*(.22-.66*clasp):s*(salute?-.71:-1.54)
        fade(1-joined,()=>group(q,angle,()=>{
          const edge='#a04e23',skin=s>0?'#ffc391':'#ffdcad',fist=salute&&s<0
          rectAt(pt(0,17),24,24,9,skin,edge,2)
          const fingers=[-12,-4,4,12]
          for(const [i,x] of fingers.entries()){
            const h=fist?18:[25,32,29,22][i]
            rectAt(pt(x,-h/2-4),9.2,h+5,5,skin,edge,1.65)
          }
          rectAt(pt(0,3),34,32,13,skin,edge,1.9)
          if(!fist)rectAt(pt(0,-8),30,16,6,skin)
          group(pt(12,4),fist?-1.2:.6,()=>rectAt(pt(0,-6),11,23,6,skin,edge,1.7))
          rectAt(pt(0,26),32,20,6,clap?'#d33826':'#215397',edge,1.8)
          rectAt(pt(0,20),32,6,3,'#ffce50',edge,1.1)
          oval(pt(8,28),3,3,'#ffdf75')
        },-s*.93,.93))
      }
      if(clap){
        const u=progress(beats,236,262)
        for(let j=-1;j<=1;j++){
          const base=shift(p,10*j,-34)
          fade(sin(Math.PI*u),()=>path([base,shift(base,9*j,-13)],'#ffdc58',4.6))
        }
      }else{
        fade(joined,()=>sprite(id,shift(p,0,jiggle),salute?100:111))
        if(t>680)shine(shift(p,0,-6),54,31,4)
      }
      break
    }
    case 'hug':{
      const u=ease(f(0,660)),p=arc(a,side,u,13)
      const squeeze=sin(Math.PI*f(661,1070))
      const q=shift(p,0,-4*squeeze)
      sprite(id,q,100,-.15*sin(t/200)*squeeze)
      for(const s of [-1,1]){
        const from=shift(q,43*s,7)
        const tip=shift(q,(25-16*squeeze)*s,16+4*squeeze)
        fade(squeeze,()=>{
          path([from,shift(q,35*s,24),tip],'#a85737',12)
          path([from,shift(q,35*s,24),tip],'#ce814e',9)
          oval(tip,8,7,'#edaa69','#a85737',1)
        })
      }
      hearts(shift(p,0,-16),t-660,7,40)
      break
    }
    case 'bow':{
      const angle=d*(.19-.61*(smooth(f(425,520))-smooth(f(1415,560))))
      const feet=shift(side,d*17,41)
      fade(up,()=>group(feet,angle,()=>sprite(id,pt(0,-43),94,0,{flip:d<0})))
      if(t>930&&t<1550)for(let i=-1;i<=1;i++)path([at(20,8*i),at(33,12*i)],'#ffe17f',2)
      break
    }
    case 'fan':{
      const pivot=shift(side,0,26)
      const sweep=sin(t/148)
      group(pivot,d*(.64+sweep*.51),()=>sprite(id,pt(-d*23,-26),88,0,{flip:d>0}))
      for(let i=0;i<3;i++){
        const u=(t/555+i*.28)%1
        const origin=middle(side,b,u)
        const wave=Array.from({length:15},(_,j)=>shift(origin,-j*2*d,i*14-22+4*sin(j/4+u*5)))
        fade(sin(u*Math.PI),()=>path(wave,'#e3fcff',2.8))
      }
      break
    }
    case 'seal':{
      const u=f(275,320),p=at(0,-room*(1-u**3)-19-57*ease(f(694,395)))
      if(t>585)group(b,-.18,()=>{
        rectAt(pt(0,0),57,57,7,'#fff2cf','#fff0d2',3)
        rectAt(pt(0,0),53,53,6,null,'#da2817',4)
        textAt('妙',pt(0,1),39,'#d72a18',null)
      })
      fade(f(0,183)*(1-f(711,459)),()=>sprite(id,p,78))
      flash(b,t-590,'#e12d16')
      break
    }
    case 'scroll':{
      const u=smooth(f(310,548)),p=arc(a,stage,ease(f(0,392)),26),w=6+u*106
      group(p,.07*(1-u),()=>{
        rectAt(pt(0,0),w,73,3,'#ffe29f','#9a481c',3)
        g.save()
        g.clip()
        rectAt(pt(0,0),93,60,2,null,'#d48d38')
        textAt('战 书',pt(0,2),31,'#912016',null)
        g.restore()
        for(const s of [-1,1]){
          rectAt(pt(s*w/2,0),13,89,5,'#b32b17','#7f351d',1.4)
          for(const i of [-1,1])rectAt(pt(s*w/2,38*i),17,8,3,'#ffc031','#94471a',1)
          path([pt(s*w/2-2,-31),pt(s*w/2-2,31)],'#f17146',2)
        }
      })
      break
    }
    case 'candle':{
      const q=shift(side,0,18)
      const fire=shift(q,0,-18)
      fade(up,()=>sprite(id,q,101,0,{crop:[0,.337,1,.663]}))
      const u=ease(f(669,350))
      const match=arc(a,fire,ease(f(0,685)),18)
      fade(1-f(805,370),()=>{
        path([shift(match,-30,23),match],'#ffce84',5)
        oval(match,5,5,'#f04218')
        halo(match,19)
      })
      group(fire,.09*sin(t/67),()=>{
        halo(pt(0,-10),67+4*sin(t/44),'255,157,39')
        sprite(id,pt(0,17),102+3*sin(t/36),0,{crop:[0,0,1,.338]})
      },u)
      break
    }
    case 'horse':{
      const q=arc(a,side,up,24)
      const theta=.32*sin(t/145)
      const pivot=shift(q,-theta*37,38)
      oval(shift(q,0,43),39,6,'#0619483a')
      group(pivot,theta,()=>sprite(id,pt(0,-39),95,0,{flip:d<0}))
      break
    }
    case 'catch':
    case 'tea':
    case 'hurry':
    case 'heart':{
      const pose=Math.min(3,Math.floor((Math.max(0,t-275)%1170)/292))
      const p=arc(a,side,up,22)
      sprite(id,p,107,0,{pose})
      if(id==='tea')vapor(shift(p,0,10),t-540,'#fff',32,2)
      if(id==='heart')hearts(p,t-605,6)
      if(id==='hurry'&&t>499)textAt('!!',shift(p,43,-32+4*sin(t/50)),22,'#ffe266','#7b3919')
      break
    }
    default:return extraSolo(pen,id,a,b,view)
  }
}

module.exports = {solo}
