'use strict'
const {pt,shift,mix,middle,clamp,progress,ease,smooth,tau,sin,cos,arc,palette} = require('./paint')

// 回放和实际发送使用同一个时钟。位移随时间完全复原，触摸区域始终由座位管理。
function extraReaction(id,t,sign){
  const f=(start,duration)=>progress(t,start,duration)
  if(id==='buoy'){
    const sink=smooth(f(180,570))-ease(f(820,550))
    const bob=sin(f(820,1120)*tau*2)*6*(1-f(820,1120))
    return [0,18*sink-bob,1-.08*sink,1-.08*sink]
  }
  if(id==='wind'){
    const push=(smooth(f(460,375))-smooth(f(1590,460)))
    return [push*(4*sign+sin(t/27)*2.3),push*1.7*sin(t/41),1-.05*push,1+.035*push]
  }
  if(id==='chili'){
    const hot=sin(f(610,1150)*Math.PI)
    return [hot*3*sin(t/30),-5*hot,1+.06*hot,1+.06*hot]
  }
  if(id==='bricks'||id==='pig'||id==='shades'){
    const knock=sin(Math.PI*f(555,328)*2)*(1-f(555,328))
    return [0,7*knock,1+.07*knock,1-.12*knock]
  }
}
function extraSolo(pen,id,a,b,view){
  const {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,hearts,spray,vapor,streak,flash}=pen
  const {w,h,radius:r}=view, pi=Math.PI
  const f=(start,ms)=>progress(t,start,ms), pulse=(start,ms)=>sin(pi*f(start,ms))
  const d=b.x<w/2?1:-1
  const side=pt(clamp(b.x+(r+39)*d,67,w-67),clamp(b.y+5,68,h-63))
  const at=(x,y)=>shift(side,x,y)
  const face=(x,y)=>shift(b,x*d,y)
  const head=pt(b.x,Math.max(17,b.y-r+5))
  const impact=f(555,310)
  const bounce=Math.abs(sin(impact*tau))*(1-impact)
  const u=smooth(f(0,555))
  function arrive(name,p,size,turn=.35,delay=0,travel=555,loft=38,options){
    const v=smooth(f(delay,travel))
    if(!v)return
    const lift=Math.min(loft,Math.min(a.y,p.y)*.63)
    if(v<1)streak(a,p,v,lift,9)
    const recoil=progress(t,delay+travel,260)
    const q=shift(arc(a,p,v,lift),0,-8*sin(pi*recoil*2)*(1-recoil))
    fade(v*8,()=>sprite(name,q,size*(.52+.48*v),turn*(1-v),options))
  }
  function soap(p,dt,n=15){
    for(let i=0;i<n;i++){
      const v=progress(dt,i*72,578+i%4*100)
      if(!v||v===1)continue
      const q=shift(p,(i%2?1:-1)*(11+11*sin(i*6.8)+21*v)+5*sin(v*7),9*sin(i*7)-(41+i%5*9)*v)
      const rad=3.5+(i%5)*1.2
      fade(sin(v*pi),()=>{
        oval(q,rad,rad,'#65cfff96','#c5f9ff',1.2)
        oval(shift(q,-rad*.32,-rad*.35),rad*.34,rad*.21,'#fff',null,1,-.55)
      })
    }
  }
  function blaze(p,size,dt){
    const fire=ease(progress(dt,0,220))
    if(!fire)return
    group(p,.08*sin(dt/47),()=>{
      halo(pt(0,0),size*.95,'255,93,21',.6)
      sprite(89,pt(0,0),size)
    },fire*(1+.055*sin(dt/54)),fire*(1+.09*sin(dt/38)))
    for(let i=0;i<5;i++){
      const v=(dt/478+i*.19)%1
      fade(sin(v*pi),()=>oval(shift(p,size*.27*sin(i*7.4+v),-size*(.21+v*.55)),1.3,2,'#ffe566'))
    }
  }
  function ring(p,dt,size=35,colour='#fff1af'){
    const q=progress(dt,0,420)
    if(q>0&&q<1)fade(1-q,()=>oval(p,size*ease(q),size*.42*ease(q),null,colour,3-2*q))
  }
  function sweep(p,amount,height=28){
    if(amount<=0||amount>=1)return
    const x=86*(amount-.5)
    fade(sin(pi*amount),()=>{
      for(const offset of [0,6])path([shift(p,x+offset+6,-height/2),shift(p,x+offset-6,height/2)],'#fffef5',offset?1.8:4.1)
      star(shift(p,x,-5),8,.14,4,'#fff')
    })
  }
  function glove(p,angle,s=1){
    group(p,angle,()=>{
      rectAt(pt(0,7),14,10,3,'#ffe3a1','#a45524',1.2)
      oval(pt(0,0),10,8,'#fff5d9','#b76e3e',1.2)
      for(let i=-1;i<=1;i++)rectAt(pt(i*5,-5),5,10,2.5,'#fff9e7','#daa472',.8)
      oval(pt(-8,1),4,5,'#fff9e7','#daa472',.9,-.76)
    },s)
  }
  switch(id){
    case 'director':{
      const snap=1-smooth(f(675,135))
      const p=at(0,8-5*pulse(812,250))
      if(t<555){arrive(id,p,98,-.42);break}
      group(p,.05*sin(t/61)*pulse(790,340),()=>{
        // 同一块板的上下两片，以铆钉作铰点。
        sprite(id,pt(0,0),98,0,{crop:[0,.452,1,.548]})
        group(pt(-23,-9),.338*(1-snap),()=>{
          sprite(id,pt(23,9),98,0,{crop:[0,0,1,.452]})
        })
        fade(f(809,153),()=>textAt('开拍',pt(3,24),16,'#fff9df',null))
      })
      flash(shift(p,31,-10),t-801)
      spray(shift(p,18,-16),t-820,palette.spark,11,.66,'paper')
      fade(f(850,200),()=>shine(p,46,37,7))
      break
    }
    case 'wash':
    case 'basin':{
      const basin=id==='basin', p=at(0,basin?15:2)
      const v=smooth(f(465,253))*(1-smooth(f(1800,275)))
      const rub=sin((t-493)/(basin?64:49))
      if(t<555)arrive(id,p,99,-.41)
      else sprite(id,shift(p,2*rub*v,0),99,.035*v*rub)
      if(!v)break
      const center=shift(p,basin?12*rub:6*rub,basin?-14+4*cos(t/64):6+14*rub)
      fade(v,()=>{
        if(!basin)sprite(93,center,39,.25+.18*rub)
        for(const s of [-1,1])glove(shift(center,13*s,2+3*s*rub),.36*s+.16*rub)
      })
      soap(center,t-445,17)
      for(let k=0;k<4;k++)spray(shift(p,0,-6),t-565-k*348,palette.water,7,.58)
      if(t>1790)shine(p,44,32,6)
      break
    }
    case 'buoy':{
      const bob=extraReaction(id,t,1)[1]
      const swell=smooth(f(0,455))*(1-smooth(f(1660,425)))
      const surface=face(0,r*.5+6-14*swell+5*sin(t/137))
      const width=Math.min(r*1.7,Math.max(29,Math.min(b.x,w-b.x)-2))
      fade(swell,()=>{
        const wave=Array.from({length:33},(_,i)=>shift(surface,width*(i/16-1),3*sin(t/107+i*.45)+7*((i-16)/16)**2))
        path([...wave,shift(surface,width*.71,18),shift(surface,0,23),shift(surface,-width*.71,18)],null,0,'#2baafbbc')
        path(wave,'#caf7ff',2.2)
        for(let i=0;i<3;i++)ring(surface,(t+i*323)%940,48,'#6cd6ff')
      })
      const q=face(0,bob+r*.8)
      const size=Math.min(3.6*r,104,Math.min(b.x,w-b.x)*2.35)
      if(t<820)arrive(id,q,size,-5.1,188,632)
      else{
        spray(q,t-808,palette.water,17,.65)
        group(q,.1*sin(t/141),()=>{
          g.beginPath()
          // 外框与内孔按相反方向绘制，兼容不支持 ellipse、偶奇裁切的小程序画布。
          g.moveTo(-size,-size)
          g.lineTo(-size,size)
          g.lineTo(size,size)
          g.lineTo(size,-size)
          g.closePath()
          g.save()
          g.translate(0,-r*1.58)
          g.scale(r*.82,r*1.5)
          g.moveTo(1,0)
          g.arc(0,0,1,0,tau)
          g.restore()
          g.clip()
          sprite(id,pt(0,0),size)
        },1,.57)
      }
      break
    }
    case 'extinguisher':{
      const fire=face(0,Math.max(-r*.74,25-b.y))
      fade(1-smooth(f(740,550)),()=>blaze(fire,60,t))
      const p=at(6*d,7)
      arrive(id,p,79,-.38*d,50,526,33,{flip:d<0})
      const tip=shift(p,-d*21,4)
      for(let i=0;i<58;i++){
        const v=f(571+i*15,396+i%5*39)
        if(!v||v===1)continue
        const q=shift(middle(tip,fire,ease(v)),v*19*cos(i*17),v*22*sin(i*9)+12*v*v)
        fade(.75*pulse(571+i*15,396+i%5*39),()=>oval(q,3+v*8,4+v*8,i%3?'#fff':'#d1f7ff','#d4f2ff',.5))
      }
      fade(f(1280,252)*(1-f(1750,400)),()=>vapor(fire,t-1140,'#e6faff',29))
      break
    }
    case 'magnet':{
      const q=at(d*10+2*sin(t/44),2*cos(t/53))
      arrive(id,q,91,d*.69,0,555,36,{flip:d>0})
      const pole=shift(q,-d*16,-8)
      for(let i=0;i<8;i++){
        const v=f(433+i*141,540)
        if(!v||v===1)continue
        const coin=arc(face(0,12*sin(i)),pole,v*v,13+14*sin(i*3.7))
        group(coin,i+v*3,()=>sprite(88,pt(0,0),27*Math.min(1,v*5,(1-v)*10)),.2+.8*Math.abs(cos(v*9)),1)
      }
      if(t>820)shine(pole,21,23)
      for(let i=0;i<4;i++)ring(pole,t-924-i*261,22)
      break
    }
    case 'shades':{
      const k=f(0,555)
      const pos=face(0,-r*.1-Math.min(85,b.y-12)*(1-k*k)-6*bounce)
      const size=Math.min(2.52*r,Math.min(b.x,w-b.x)*2.2)
      fade(k*6,()=>sprite(id,pos,size,-.16*(1-k)))
      if(t>=555){
        sweep(pos,f(652,439),17)
        sweep(pos,f(1460,415),17)
        const wink=shift(pos,size*.34,-size*.11)
        halo(wink,22,'226,255,255',.41)
        star(wink,6+3*sin(t/87),t/670,4,'#fff')
      }
      break
    }
    case 'counter':{
      const p=at(11*d,6)
      const slot=shift(p,0,7)
      for(let i=0;i<8;i++){
        const v=f(420+i*145,418)
        const note=arc(shift(p,-14*d,-39),p,v,6)
        fade(Math.min(v*8,(1-v)*6),()=>sprite(94,note,40,.21*d))
      }
      if(t<555)arrive(id,p,92,.32)
      else sprite(id,shift(p,0,1.7*sin(t/23)),92)
      for(let i=0;i<9;i++){
        const v=f(602+i*127,520)
        const end=shift(p,-40*d,31)
        const note=arc(slot,end,v,18)
        fade(Math.min(v*6,(1-v)*5),()=>sprite(94,note,33,.26*sin(t/71+i)))
      }
      if(t>620)shine(p,47,35,6)
      break
    }
    case 'bowl':{
      const p=at(0,8)
      if(t<555){arrive(id,p,90,.41);break}
      const beg=sin((t-555)/96)
      const q=shift(p,9*beg,-7*Math.abs(beg))
      sprite(id,q,90,-.18*beg)
      for(const s of [-1,1])glove(shift(q,s*28,20),s*1.4,.88)
      const dot=at(0,-36)
      for(let i=0;i<3;i++)fade(f(624+i*220,180),()=>oval(shift(dot,(i-1)*12,2*sin(t/168+i)),3.3,3.3,'#fff7d4','#b0612f',1.1))
      break
    }
    case 'rod':{
      const p=at(20*d,0)
      if(t<555){arrive(id,p,95,.35*d,0,555,35,{flip:d>0});break}
      const pull=ease(f(990,421))
      const angle=d*(-.16+.68*pull+.05*sin(t/96))
      sprite(id,p,96,angle,{flip:d>0})
      const hook=shift(p,d*(-28*cos(angle)-16*sin(angle)*d),-28*d*sin(angle)+16*cos(angle))
      const fish=shift(hook,-d*(8+4*sin(t/78)),6+4*cos(t/70))
      ring(shift(hook,0,2),t-611,28,'#a6eeff')
      spray(at(-16*d,20),t-969,palette.water,12,.58)
      if(t>952)sprite(91,fish,45*ease(f(953,268)),d*(.65+.36*sin(t/58)),{flip:d>0})
      break
    }
    case 'bricks':{
      const cap=shift(head,0,-8-4*bounce)
      arrive(87,pt(cap.x,Math.max(r*.88,cap.y)),2.49*r,.52*d)
      for(let i=0;i<2;i++){
        const dest=at(i?4:-2,21-i*16)
        arrive(92,dest,65,-d*.72,339+334*i,473,46)
        ring(shift(dest,0,10),t-812-i*334,34,'#ffe4a0')
      }
      if(t>1200)fade(f(1200,240),()=>shine(cap,r,r*.52,5))
      break
    }
    case 'clothes':{
      const p=at(11*d,3)
      const bow=9-6*ease(f(1220,540))+3*pulse(1100,300)
      const xToPoint=x=>shift(p,x,bow*(1-(x/63)**2)-18)
      const wire=Array.from({length:41},(_,i)=>xToPoint(94*(i/40-.5)))
      const collect=smooth(f(1100,683))
      fade(f(80,245)*(1-f(1600,478)),()=>{
        path(wire,'#79381b',3)
        path(wire,'#ffe09d',1.5)
        for(const s of [-1,1])oval(xToPoint(s*47),3,3,'#ffde76','#642b19',1.4)
      })
      for(const s of [-1,1]){
        const travel=smooth(f(s<0?1170:1380,412))
        const q=xToPoint(mix(s*26,49*d,travel))
        const tilt=.14*sin(t/118+s)+travel*.67*d
        group(q,tilt,()=>{
          fade(f(156,188)*(1-travel**2),()=>{
            sprite(id,pt(-19*s,13),87,0,{crop:[s<0?.01:.51,.22,.48,.69]})
            sprite(95,pt(1,2),17,-.74)
          })
        })
      }
      fade(f(456,210)*(1-f(1450,270)),()=>{
        for(let i=0;i<25;i++){
          const v=((t-456)/432+i*.143)%1
          const drop=at(52*sin(i*6.54+2.8)-10*v,-47+v*85)
          fade(Math.min(v*7,(1-v)*4),()=>path([drop,shift(drop,-2,6)],'#a2ebff',2))
        }
      })
      const gather=at(mix(-35,34,collect)*d,11-16*collect)
      fade(f(1074,160)*(1-f(1620,365)),()=>glove(gather,.92*d,1.2))
      const laundry=arc(at(38*d,0),at(0,4),ease(f(1660,330)),26)
      fade(f(1640,270),()=>sprite(90,laundry,61,.15*sin(t/86)))
      if(t>1830)shine(laundry,37,26)
      break
    }
    case 'wind':{
      const p=at(2*d+sin(t/31),3)
      arrive(id,p,93,.47*d,0,490,18,{flip:d<0})
      if(t>490){
        const hub=shift(p,0,-9.5)
        const spin=(t-490)/54
        g.save()
        oval(hub,31,30,null,null)
        g.clip()
        group(hub,spin,()=>sprite(id,pt(0,9.5),93,0,{flip:d<0}))
        g.restore()
      }
      const flow=f(459,240)*(1-f(1580,451))
      fade(flow,()=>{
        for(let i=0;i<5;i++){
          const v=((t-459)/469+i*.21)%1
          const wave=Array.from({length:19},(_,j)=>{
            const k=clamp(v+j/49-.16)
            return shift(middle(shift(p,-d*17,-9),face(-r*.86,0),k),0,(i-2)*10+sin(j/4+t/62)*3)
          })
          fade(.93*sin(pi*v),()=>{
            path(wave,'#50ccff95',3.6)
            path(wave,'#edffff',1.6)
          })
        }
        for(let i=0;i<3;i++){
          const v=(t/580+i*.32)%1
          const leaf=shift(head,d*(r-2*r*v),2+7*sin(t/134+i*2))
          fade(sin(v*pi),()=>group(leaf,-.77+v*3.8,()=>{
            oval(pt(0,0),8,3.7,'#95e656','#42833a',1.2)
            path([pt(-6,0),pt(9,0)],'#eaff9a',1.2)
          }))
        }
      })
      break
    }
    case 'chili':{
      const mouth=face(0,8)
      const bite=ease(f(510,295))
      const q=arc(a,mouth,u,32)
      fade(u*6,()=>sprite(id,q,(43+u*23)*(1-bite),-d*(1-u)*2.2))
      if(t<571)break
      const spice=sin(f(562,1477)*pi)
      halo(b,r*1.55,'255,63,20',.66*spice)
      for(const s of [-1,1]){
        const cheek=shift(b,s*.56*r,r*.26)
        fade(spice,()=>oval(cheek,.25*r,.13*r,'#ff3f48c9'))
        const heat=shift(head,s*.48*r,Math.max(-5,13-head.y))
        fade(spice,()=>blaze(heat,38,t-601))
      }
      fade(spice,()=>vapor(mouth,t-725,'#fff8dd',30,2))
      spray(mouth,t-620,palette.spark,9,.44)
      break
    }
    case 'hotpot':{
      const p=at(9*d,14)
      const pot=shift(p,0,1.25*sin(t/59))
      if(t<555){arrive(id,p,105,.28);break}
      halo(p,63,'255,107,28',.48)
      sprite(id,pot,105)
      const simmer=shift(p,0,-7)
      for(let i=0;i<11;i++){
        const v=((t-555)/615+i*.34)%1
        const bubble=shift(simmer,cos(i*5)*26,sin(i*4)*6-13*v)
        fade(.95*sin(pi*v),()=>oval(bubble,3*v+1.5,3*v+1.5,'#ffad45','#ffe6a6',1))
      }
      const lift=sin((t-537)/226)**2
      const bite=shift(simmer,7*d,-5-27*lift)
      fade(f(620,125),()=>{
        const chunk=Array.from({length:16},(_,i)=>shift(bite,(i-7)*1.1,4+3*cos(i*1.35)))
        path(chunk,'#612b1b',8)
        path(chunk,'#d68a5e',4)
        for(const s of [-1,1]){
          const chop=[shift(bite,s*3,0),shift(bite,d*30+s*7,-26)]
          path(chop,'#6a280e',4.3)
          path(chop,'#ffcd73',1.8)
        }
      })
      vapor(shift(p,0,-18),t-552,'#fffbd8',40,4)
      break
    }
    case 'pig':{
      const nose=face(0,r*.35-6*bounce)
      const size=Math.min(2.8*r,Math.min(b.x,w-b.x)*2.35)
      if(t<555){arrive(id,b,size,2.4*d,0,555);break}
      const wiggle=.08*sin(t/71)*(1-f(1330,659))
      group(b,wiggle,()=>{
        for(const s of [-1,1]){
          const ear=pt(s*size*.263,-r*.76)
          group(ear,-s*.12*sin(t/66),()=>{
            g.scale(s,1)
            const clip=[[-.23,-.26],[.24,-.25],[.24,.26],[.07,.26],[-.22,.01]].map(([x,y])=>pt(x*size,y*size))
            path(clip,null,0,null)
            g.closePath()
            g.clip()
            sprite(id,pt(-size*.263,size*.045),size)
          })
        }
        const snout=pt(0,r*.37)
        g.save()
        oval(snout,size*.244,size*.169,null,null)
        g.clip()
        sprite(id,shift(snout,0,-size*.18),size)
        g.restore()
      },1+.05*sin(t/61),1)
      for(const s of [-1,1]){
        const cheek=shift(nose,r*.62*s,0)
        fade(.67,()=>oval(cheek,r*.19,r*.09,'#ff7fa2'))
      }
      hearts(face(r*1.27,16),t-591,5,r*.32)
      break
    }
    case 'match':{
      const p=at(-6*d,-7)
      const strike=f(230,322)
      const tip=shift(p,(strike-.57)*65*d,16-sin(strike*pi)*9)
      if(t<555){
        fade(f(0,201),()=>{
          path([tip,shift(tip,-24*d,-32)],'#8e451a',6)
          path([tip,shift(tip,-24*d,-32)],'#f9d087',3.3)
          oval(tip,5.7,6,'#d53822','#7c1e10')
        })
      }
      flash(tip,t-515,'#ffb214')
      spray(tip,t-502,palette.spark,15,.65)
      fade(f(476,201),()=>sprite(id,shift(p,-12*d,-12),62,.12*sin(t/56),{flip:d<0}))
      const fuse=shift(p,20*d,16)
      fade(f(540,240)*(1-f(1370,255)),()=>sprite('crackers',fuse,75,.11*sin(t/67)))
      for(let i=0;i<4;i++){
        const q=shift(fuse,(i%2?1:-1)*15,15-i*9)
        flash(q,t-888-i*204,'#ff602a')
        spray(q,t-899-i*204,['#ef2922','#ffe569','#ff8b24'],11,.61,'paper')
      }
      break
    }
    case 'flower':{
      const p=at(0,4)
      const bloom=ease(f(627,675)),spring=.13*sin(f(630,700)*tau*1.7)*(1-f(920,507))
      const ybase=42
      const pot=arc(a,p,u,30)
      const top=shift(pot,0,ybase)
      group(top,.04*sin(t/89)*bloom,()=>{
        sprite(id,pt(0,-45),98,0,{crop:[.19,.64,.62,.36]})
        if(bloom>0)group(pt(0,-31),0,()=>{
          sprite(id,pt(0,-14),98,0,{crop:[0,0,1,.64]})
        },Math.sqrt(bloom)+spring,bloom+spring*.5)
      },.54+.46*u)
      spray(at(0,-14),t-1030,['#ff5865','#ffb649','#ffedf5'],17,.82,'paper')
      if(t>1160)shine(p,42,41)
      break
    }
    case 'mat':{
      const p=at(7*d,10)
      const roll=ease(f(376,691))
      if(t<380){arrive(id,p,81,.62,0,380);break}
      group(p,0,()=>{
        sprite(id,pt(0,0),100)
      },.81+.19*roll,.83+.17*roll)
      if(t>615)for(let i=0;i<3;i++){
        const v=((t-615)/678+i*.27)%1
        const wave=Array.from({length:11},(_,j)=>shift(p,d*(-30*v-j*2),-23+10*i+sin(j/2+t/63)*2.1))
        fade(sin(v*pi),()=>path(wave,'#dffaff',2))
      }
      if(t>857)for(let i=0;i<2;i++){
        const v=((t-857)/562+i*.47)%1
        fade(sin(pi*v),()=>textAt('Z',shift(head,d*(7+i*6+v*15),-v*13),14-v*3,'#fffbe6','#42639c',2.3))
      }
      break
    }
    case 'apprentice':{
      const p=at(20*d,1)
      const open=ease(f(645,446)),present=smooth(f(956,283))
      const q=shift(p,0,-6*present)
      if(t<555){arrive(id,p,91,-.43);break}
      halo(q,76,'255,186,75',.55*open)
      fade(1-f(668,229),()=>sprite(id,p,91))
      fade(f(645,194),()=>group(q,-.09+.09*open,()=>{
        const width=31+66*open
        rectAt(pt(0,0),width,72,4,'#a72c19','#efb04a',2.2)
        rectAt(pt(0,0),width-9,63,1.5,'#c53b26','#ffd878',1.25)
        for(const s of [-1,1])for(const m of [-1,1]){
          path([pt(s*(width/2-15),m*27),pt(s*(width/2-9),m*27),pt(s*(width/2-9),m*21)],'#ffcf70',1.7)
          oval(pt(s*(width/2-14),m*21),1.7,1.7,'#efb34e')
        }
        fade(f(756,283),()=>textAt('拜师帖',pt(0,0),20,'#ffeab6','#952d19',2))
      }))
      for(const sign of [-1,1]){
        const hand=shift(q,sign*(27+9*open),32+20*(1-present))
        fade(f(577,217),()=>glove(hand,sign*.98,1.1))
      }
      if(t>1270)shine(q,53,38,7)
      break
    }
    case 'wall':{
      const center=at(0,5)
      // 图集里五层错缝，逐层落砖，最终与图标完全重合。
      const edges=[.145,.31,.455,.615,.768,.925]
      for(let row=0;row<5;row++){
        const band=4-row, cuts=band%2?[0,.53,1]:[0,.43,.657,1]
        for(let j=0;j<cuts.length-1;j++){
          const delay=90*([0,3,5,8,10][row]+j)
          const v=f(delay,419)
          if(!v)continue
          const dx=cuts[j+1]-cuts[j],dy=edges[band+1]-edges[band]
          const spot=shift(center,111*(cuts[j]+dx*.5-.5),111*(edges[band]+dy*.5-.5))
          const q=arc(a,spot,v,41)
          group(q,(1-v)*tau*.76,()=>sprite(id,pt(center.x-spot.x,center.y-spot.y),111,0,{crop:[cuts[j],edges[band],Math.min(1-cuts[j],dx+.002),dy+.002]}))
          ring(shift(spot,0,8),t-419-delay,15,'#ffe1aa')
        }
      }
      fade(f(1510,240),()=>{
        const x=at(0,-4)
        halo(x,35,'255,187,56',.59)
        textAt('堵',x,32,'#ffebc6','#93321e',4)
      })
      break
    }
    case 'ladder':{
      const bottom=at(-d*12,42)
      const angle=-d*.39*(1-ease(f(496,529)))+.06*sin(t/56)*pulse(920,512)
      const q=arc(a,bottom,u,29)
      group(q,angle,()=>sprite(id,pt(d*12,-39),99,0,{flip:d<0}),.48+.52*u)
      const top=shift(bottom,22*d,-73)
      for(let i=0;i<5;i++){
        const v=f(773+i*171,310)
        const rung=middle(bottom,top,(i+.68)/5)
        fade(sin(pi*v),()=>star(rung,7*v+3,.2,4,'#ffea87'))
      }
      if(t>1480){
        const flag=shift(top,2*d,-6)
        path([top,shift(flag,0,-15)],'#ffd583',2.3)
        path([shift(flag,0,-15),shift(flag,d*(18+2*sin(t/48)),-10),shift(flag,0,-4)],'#ffe499',1.2,'#e33123')
        shine(flag,22,18,5)
      }
      break
    }
    case 'shoe':{
      const p=at(0,0)
      if(t<555){arrive(id,p,92,tau*1.24);break}
      const kick=pulse(771,601)
      const q=shift(p,0,4-16*kick)
      halo(q,65,'255,192,45',.39)
      sprite(id,q,91,.47*kick-.05+sin(t/133)*.067)
      sweep(q,f(1269,457),46)
      for(let i=0;i<2;i++){
        const start=545+i*831
        ring(at(0,32),t-start,46)
        spray(at(0,24),t-start,palette.spark,16,.74,'paper')
      }
      break
    }
    case 'guard':{
      for(const s of [-1,1]){
        const size=Math.min(66,r*2.4)
        const dest=pt(clamp(b.x+s*(r+10),size/4,w-size/4),clamp(b.y+11,size/2,h-size/2))
        const v=smooth(f(s<0?0:140,570))
        const q=shift(arc(a,dest,v,32),0,-6*Math.abs(sin(t/69))*(1-v))
        const scale=.58+.42*v
        fade(v*4,()=>group(q,.07*sin(t/52)*(1-v),()=>{
          sprite(id,pt(-s*size/4,0),size,0,{crop:[s<0?0:.5,0,.5,1]})
        },scale))
      }
      const protect=ease(f(720,379))
      fade(protect*(1-f(1588,417)),()=>{
        const sphere=Array.from({length:38},(_,i)=>{
          const theta=pi*(i/37*protect)
          return shift(b,-(r+9)*cos(theta),-(r+9)*sin(theta))
        })
        path(sphere,'#fff2a2aa',6)
        path(sphere,'#fffbdd',2)
        shine(b,r+9,r+9,7)
      })
      break
    }
    case 'bulb':{
      const dock=b.y>r+79?face(0,-r-40):at(15*d,-4)
      const q=shift(dock,0,-4*sin(t/158))
      const ignite=f(527,152)*(1-.7*pulse(703,103))
      if(t<555){arrive(id,q,58,-.52);break}
      halo(q,70+6*sin(t/108),'255,221,51',.91*ignite)
      sprite(id,q,59+4*sin(t/114),.085*sin(t/192))
      for(let i=0;i<7;i++){
        const theta=(.12+.76*i/6)*tau+pi*.5
        const ray=n=>shift(q,n*cos(theta),n*sin(theta)-3)
        fade(ignite,()=>path([ray(31),ray(36+7*ignite+4*sin(t/118+i))],'#ffda54',2.7))
      }
      if(t>839)shine(q,39,36,7)
      break
    }
    case 'book':{
      const p=at(22*d,5)
      if(t<555){arrive(id,p,88,.42);break}
      const unfold=smooth(f(570,356))
      fade(1-unfold,()=>sprite(id,p,88))
      fade(unfold,()=>group(p,.04*sin(t/133),()=>{
        rectAt(pt(0,1),109,77,5,'#23489a','#ffc14c',2.2)
        for(const s of [-1,1]){
          rectAt(pt(s*25,-1),49,68,3,'#fff1cd','#bb7c3e',1)
          for(let i=0;i<6;i++){
            path([pt(s*7,-26+i*8),pt(s*(40-4*(i%2)),-26+i*8)],'#c09968',1.3)
          }
          if(s<0){
            oval(pt(-25,-7),15,15,'#ffe2a6','#974922',1.6)
            textAt('車',pt(-25,-7),21,'#ac2819',null)
          }else{
            oval(pt(25,7),15,15,'#ffe2a6','#974922',1.6)
            textAt('馬',pt(25,7),21,'#36291c',null)
          }
        }
        path([pt(0,-34),pt(0,32)],'#c69957',2)
        for(let i=0;i<4;i++){
          const v=f(890+i*207,310)
          if(!v||v===1)continue
          const x=47*cos(v*pi),y=-6*sin(v*pi)
          path([pt(0,-34),pt(x,-34+y),pt(x,33+y),pt(0,33)],'#b98c48',1,v>.5?'#f5dda9':'#fff6d9')
          for(let k=0;k<7;k++)path([pt(.14*x,-27+8*k+.14*y),pt(.84*x,-27+8*k+.84*y)],'#c49963',1)
        }
      },.51+.49*unfold,1))
      break
    }
    case 'tap':{
      const lift=1-ease(f(0,554))
      const p=at(6*d,0)
      const strike=pulse(690,306)+pulse(1128,306)
      const q=shift(p,0,-12+12*strike+13*lift)
      const table=shift(p,-19,29)
      fade(1-lift,()=>{
        oval(table,39,9,'#80421a65','#f5b660',1.8)
        for(let i=0;i<2;i++)ring(table,t-839-i*438,37)
        sprite(id,q,82,.22*lift-.09*strike)
      })
      for(let i=0;i<2;i++){
        const v=f(839+i*438,266)
        fade(sin(v*pi),()=>{
          for(let j=0;j<3;j++){
            const angle=2.9+j*.55
            path([shift(table,16*cos(angle),16*sin(angle)),shift(table,(31+6*v)*cos(angle),(31+6*v)*sin(angle))],'#ffe176',2.4)
          }
        })
      }
      break
    }
    default:throw new Error('未定义的场景道具 '+id)
  }
}

module.exports = {extraSolo,extraReaction}
