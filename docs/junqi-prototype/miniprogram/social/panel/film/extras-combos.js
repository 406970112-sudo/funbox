'use strict'
const {pt,shift,middle,clamp,progress,ease,smooth,tau,sin,cos,arc,palette} = require('./paint')

// 两端的动作都从真实座位出发。局部坐标随预览区等比缩放，暂停在 440 ms 可直接接招。
function extraPaired(pen,recipe,a,b,view){
  const {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,spray,vapor,flash,streak}=pen
  const {w,h}=view
  const scale=Math.min(1.04,w/304,h/192)
  const mid=middle(pt(w/2,h*.48),middle(a,b),.2)
  mid.x=clamp(mid.x,140*scale,w-140*scale)
  mid.y=clamp(mid.y,94*scale,h-90*scale)
  const local=p=>pt((p.x-mid.x)/scale,(p.y-mid.y)/scale)
  const A=local(a), B=local(b), O=pt(0,0)
  const dir=A.x<=B.x?1:-1
  const P=(x,y)=>pt(x*dir,y)
  const f=(start,duration)=>progress(t,start,duration)
  const pop=(start,duration)=>sin(Math.PI*f(start,duration))
  const incoming=(id,src,to,elapsed,size,lift,angle=0,spin=0,flip=false)=>{
    if(elapsed<=0)return
    const u=smooth(elapsed)
    const height=Math.max(0,Math.min(lift,src.y+mid.y/scale-29,to.y+mid.y/scale-25))
    const q=arc(src,to,u,height)
    if(u<1)streak(src,to,u,height,8,'#fff3be')
    sprite(id,q,size*(.45+.55*u),angle+spin*sin(Math.PI*u),{flip})
  }
  function foam(origin,dt,count,span){
    if(dt<0)return
    for(let i=0;i<count;i++){
      const u=progress(dt,i*27,470+70*(i%4))
      if(u===0||u===1)continue
      const q=shift(origin,span*sin(i*8.41)*(.5+u*.75),10-(25+(i%5)*9)*u)
      fade(sin(u*Math.PI),()=>{
        const r=3+3*(i%3)
        oval(q,r,r,'#95e7ffad','#ecffff',1.3)
        oval(shift(q,-r*.3,-r*.33),r*.28,r*.2,'white')
      })
    }
  }
  function ribbon(p,label,k){
    if(!k)return
    group(p,0,()=>{
      for(const side of [-1,1])path([pt(30*side,-7),pt(57*side,-5),pt(51*side,4),pt(57*side,13),pt(31*side,10)],'#852c16',1.2,'#cf361e')
      rectAt(O,83,22,5,'#ad3619','#ffe18e',1.8)
      rectAt(pt(0,-4),80,10,4,'#e84724')
      textAt(label,pt(0,1),13,'#ffefab','#a52915',1.5)
    },ease(k),ease(k)+.14*sin(k*Math.PI))
  }
  group(mid,0,()=>{
    switch(recipe.from){
      case 'award':{
        // 双人领奖台，两束追光交叉，闪光灯依次点亮。
        const snap=pop(960,245)
        fade(f(490,335),()=>{
          for(const d of [-1,1]){
            const lamp=P(-d*84,-80)
            const base=P(d*(39+20*(1-f(490,580))),34)
            const beam=g.createLinearGradient(lamp.x,lamp.y,base.x,base.y)
            beam.addColorStop(0,'#fff8beeb')
            beam.addColorStop(1,'#ffdf7a15')
            path([lamp,shift(base,-41,0),shift(base,41,0)],null,0,beam)
            halo(lamp,20)
            star(lamp,5,t/160,4)
            oval(base,43,7,'#ffd770ac','#fff0a8',1.6)
          }
          halo(O,99,'255,201,60',.5)
        })
        incoming('award',A,P(-38,1-12*snap),f(0,870),87,39,-.1+.19*snap,-.6)
        incoming('director',B,P(39,0+7*snap),f(440,520),86,42,.13-.32*snap,.52)
        flash(O,t-975,'#ffe48a')
        spray(pt(0,-6),t-995,palette.party,35,1.3,'paper')
        for(const [i,x] of [-83,73,19,-48].entries()){
          const k=pop(1160+i*260,275)
          const q=P(x,i%2?-47:-30)
          if(k){halo(q,32*k,'255,255,255');star(q,12*k,t/300,4,'#ffffff')}
        }
        ribbon(pt(0,44),recipe.name||'最佳搭档',f(1170,310))
        if(t>1260)shine(O,97,55,9)
        break
      }
      case 'bowl':{
        const fall=shift(O,0,12)
        const bob=pop(1060,198)*10-pop(1258,220)*4
        const q=shift(fall,0,bob)
        const angle=.13*sin(t/63)*(1-f(680,340))
        const size=114
        if(t<765)incoming('bowl',A,q,f(0,765),size,39,angle,-.37)
        else sprite('bowl',q,size,angle)
        const legQ=shift(q,0,-22-20*pop(1100,340)-7*pop(1440,176))
        if(t<1060)incoming('leg',B,legQ,f(440,620),81,78,Math.PI,.82)
        else{
          halo(legQ,68,'255,179,48',.46)
          vapor(shift(legQ,0,-18),t-1360,'#fff6d6',33)
          sprite('leg',legQ,81,Math.PI-.21*pop(1100,340))
        }
        // 重画前缘，鸡腿落入碗中而非悬在表面。
        if(t>795)sprite('bowl',q,size,angle,{crop:[0,.45,1,.55]})
        flash(pt(0,5),t-1060)
        spray(pt(0,6),t-1060,palette.spark,15,.86)
        if(t>1340)shine(q,58,41)
        break
      }
      case 'wash':{
        const scrub=f(745,600)
        const rub=sin(scrub*6*Math.PI)
        const out=ease(f(1280,454))
        const panel=P(-6-70*out,8+3*rub+23*out)
        fade(1-f(1320,460),()=>incoming('wash',A,panel,f(0,770),105,36,-.13+.045*rub,-.39))
        const parcel=P(4+8*rub,8-14*rub)
        if(t<1350)incoming('clothes',B,parcel,f(440,360),58,27,.25*rub,.3)
        foam(parcel,t-719,22,39)
        foam(panel,t-1140,15,22)
        if(t>=1330){
          const k=ease(f(1330,432))
          const dry=pt(0,-2+4*pop(1780,280))
          const shirt=arc(parcel,dry,k,44)
          const length=103*ease(f(1330,390))
          const knots=Array.from({length:17},(_,i)=>pt((i-8)/8*length,-32-10*((i-8)/8)**2))
          path(knots,'#6a321d',4)
          path(knots,'#ffcf88',2)
          const spin=.06*sin((t-1750)/123)
          group(shift(shirt,0,-29),spin,()=>{
            sprite(90,pt(0,29),92*k+50*(1-k))
            if(t>1610)for(const d of [-1,1])sprite(95,pt(21*d,-4),28*ease(f(1610,200)),d*.16)
          })
          if(t>1740){shine(shirt,49,39);spray(shirt,t-1755,palette.water,8,.73)}
          fade(f(1630,260),()=>{
            for(const d of [-1,1]){
              const y=-4+d*11+4*sin(t/148)
              path([pt(d*54,y),pt(d*69,y),pt(d*77,y-4)],'#b8f3ff',2.7)
            }
          })
        }
        break
      }
      case 'wind':{
        const load=f(820,450)
        const flip=ease(f(1270,470))
        const wobble=sin(t/45)*load*(1-f(1850,520))
        const fan=P(-73+1.8*wobble,6)
        incoming('wind',A,fan,f(0,765),90,35,.028*wobble,-.44,dir<0)
        const umbrella=P(27+17*load+23*flip+4*wobble,8-22*flip+6*sin(t/95)*load)
        const tilt=dir*(.67*load+Math.PI*flip+.1*wobble)
        incoming('umbrella',B,umbrella,f(440,490),92,35,tilt,.46,dir<0)
        fade(load*(1-f(2110,320)),()=>{
          for(let i=0;i<9;i++){
            const u=((t-820)/430+i*.191)%1
            const y=7+(i-4)*9+5*sin(i*2+u*5)
            const pts=Array.from({length:12},(_,j)=>{
              const v=j/11
              return P(-56+125*u+v*(22+12*sin(i)),y+4*sin(v*3+i*5)-25*u*flip)
            })
            fade(sin(Math.PI*u),()=>{
              path(pts,'#5ac9eb',3.6)
              path(pts,'#e1fcff',1.85)
              if(i%3===1)oval(pts[pts.length-1],7,3,'#98e783','#366e54',1.1,u*7)
            })
          }
        })
        flash(P(45,-6),t-1270,'#b1f9ff')
        spray(P(55,-6),t-1300,palette.water,14,.92)
        fade(pop(1520,850),()=>textAt('!',P(106,-57),25,'#fff288','#9a351e'))
        break
      }
      case 'wall':{
        const base=P(15,12)
        incoming('wall',A,shift(base,0,6*pop(730,150)),f(0,730),122,48,0,-.28)
        const foot=P(-33,14)
        const push=f(845,214)
        const rung=dir*.18*(1-push)+dir*.04*sin(t/56)*pop(845,267)
        const ladder=()=>incoming('ladder',B,foot,f(440,440),103,48,rung,.47,dir<0)
        if(t<880)ladder()
        else{
          const climb=smooth(f(940,690))
          const vault=f(1630,570)
          const q=arc(P(-46+28*climb,39-77*climb-4*Math.abs(sin(climb*Math.PI*5))),P(91,43),vault,49)
          const tilt=.11*sin(climb*5*Math.PI)+.3*sin(vault*Math.PI)
          const size=36*ease(f(820,230))
          ladder()
          if(t>970){
            const angle=climb*10*Math.PI
            for(const d of [-1,1]){
              const hand=shift(q,d*10,4+5*d*sin(angle))
              oval(hand,3.5,3.5,'#ffd3ae','#b46837',1.3)
            }
          }
          group(q,tilt,()=>{
            sprite('bow',O,size,0,{flip:dir<0})
            sprite(87,pt(0,-12),size*.77)
          })
          if(t>2240)shine(q,23,23,4)
        }
        spray(foot,t-867,['#f7bf83','#be5f32','#ffe1b7'],10,.67,'paper')
        spray(P(91,49),t-2200,palette.spark,8,.41)
        break
      }
      case 'apprentice':{
        const stamp=f(984,198)**2
        const rebound=ease(f(1250,335))
        const recoil=pop(1182,166)
        const paper=pt(-6,7+6*recoil)
        incoming('apprentice',A,paper,f(0,807),126,39,-.055,-.29)
        fade(f(665,180),()=>group(shift(paper,7,-16),-.245,()=>textAt('拜师帖',O,12,'#a52312',null)))
        const print=shift(paper,21,17)
        const seal=shift(print,10*(1-stamp)+43*rebound,-77+48*stamp-44*rebound+3*recoil)
        incoming('seal',B,seal,f(440,530),75,12,.21*(1-stamp)+.17*rebound,.36)
        if(t>=1182){
          group(print,-.15,()=>{
            rectAt(O,40,40,5,'#fff2ca','#961519',1.4)
            rectAt(O,36,36,4,'#bc231d','#dc513a',1.1)
            rectAt(O,30,30,2,null,'#ffe7ac',1.3)
            textAt('收',pt(0,2),25,'#ffe9b8',null)
          },1+.25*recoil)
          spray(print,t-1182,['#ba241c','#d24b1f','#fece74'],15,.68,'paper')
          if(t>1410)shine(print,37,33)
        }
        break
      }
      case 'match':{
        const extinguish=ease(f(1310,322))
        const q=P(-39,13)
        const tank=P(63+5*pop(960,440),13+2*pop(980,530))
        if(t<1440)incoming('match',A,q,f(0,740),78,28,0,-.5,dir<0)
        else{
          const foot=P(-61,37),head=P(-26,2)
          path([foot,head],'#632412',8)
          path([foot,head],'#ffc26b',5)
          path([shift(head,-dir*8,8),head],'#5c443d',5)
          oval(head,7,5,'#48352e','#291c17',1.5,dir*.7)
        }
        const flame=shift(q,dir*12,-29)
        const light=ease(f(590,309))*(1-extinguish)
        if(light){
          halo(flame,73*light,'255,99,26',.75*light)
          sprite(89,flame,(65+6*sin(t/37))*light,.09*sin(t/31))
        }
        incoming('extinguisher',B,tank,f(440,504),93,26,-dir*.16,.34,dir<0)
        const nozzle=shift(tank,-dir*28,8)
        for(let i=0;i<47;i++){
          const k=f(934+i*17,347)
          if(!k||k===1)continue
          const dot=arc(nozzle,shift(q,8*dir+15*sin(i*6.9),-18+21*cos(i*4.3)),k,9)
          const r=2+(5+i%7)*k
          oval(dot,r,r*.82,i%2?'#e6f6ffef':'#fff','#c4e3fc80',1)
        }
        if(t>1270){
          const foamTip=shift(q,dir*9,-16)
          fade(1-f(1890,442),()=>{
            for(let i=0;i<16;i++){
              const dot=shift(foamTip,sin(i*8)*28,13*cos(i*7))
              const r=(9+i%7)*ease(f(1270+i*12,141))
              oval(dot,r,r,'#f4fbff','#cae6f599',1)
            }
          })
          foam(foamTip,t-1450,24,38)
          vapor(shift(q,dir*13,-18),t-1630,'#eefcff',39,2)
        }
        break
      }
      case 'tea':
      case 'gongfu':{
        const gift=recipe.from
        const cup=P(-36,4)
        const tap=P(44,8)
        const surface=P(26,37)
        const pulse=pop(1030,280)+pop(1420,280)
        fade(f(507,378),()=>oval(pt(0,39),95,11,'#643721aa','#edbf81',2))
        incoming(gift,A,cup,f(0,851),gift==='tea'?86:100,36,0,-.36)
        vapor(shift(cup,1,-17),t-855,'#fff9e8',41,2)
        for(const start of [1170,1560]){
          const k=f(start,445)
          if(!k||k===1)continue
          fade(1-k,()=>{
            oval(surface,5+k*32,2+k*7,null,'#fff1af',2.7)
            for(let i=-1;i<=1;i++){
              const q=shift(surface,(20+9*k)*i,-(25+8*k-Math.abs(i)*6))
              path([q,shift(q,4*i,-7)],'#ffd36d',3.1)
            }
          })
        }
        incoming('tap',B,shift(tap,0,-18+22*pulse),f(440,515),77,24,dir*(.16-.21*pulse),.36,dir<0)
        fade(f(1690,245),()=>{shine(cup,43,41);star(P(19,-41),6+2*sin(t/83),.2,4)})
        break
      }
      case 'hotpot':{
        const pot=pt(0,27)
        incoming('hotpot',A,pot,f(0,893),110,38,0,-.3)
        fade(f(785,201),()=>vapor(shift(pot,0,-17),t-740,'#fff7e3',53,4))
        const meet=pt(0,-34)
        const impact=1350
        const bounce=9*pop(impact,428)
        for(const side of [-1,1]){
          const src=side===dir?B:A
          const k=smooth(side===dir?f(440,910):f(813,537))
          if(k<=0)continue
          const base=shift(meet,side*bounce,bounce*.41)
          const q=arc(src,base,k,Math.min(22,mid.y/scale-80))
          sprite('cheers',q,94*(.48+.52*k),side*(.41*(1-k)+bounce*.018),{flip:side===1,crop:[0,.292,.496,.708]})
        }
        const rim=shift(meet,0,-16)
        flash(rim,t-impact)
        spray(rim,t-impact,['#ffedaa','#f6b536','#fffbeb'],15,.71)
        if(t>impact)shine(pot,64,33)
        break
      }
      case 'rod':{
        const water=P(25,40)
        const pull=smooth(f(899,336))
        const tuck=ease(f(1270,475))
        const cast=P(-42+57*tuck,8-25*pull+24*tuck)
        const fish=P(29+5*sin(Math.min(1229,t)/46),32-55*pull)
        const tip=shift(cast,dir*(28+4*pull),9-12*pull)
        const hook=shift(fish,-dir*19,5)
        fade(f(473,300)*(1-f(1760,329)),()=>{
          oval(water,50,10,'#4aa4d9c4','#93e4ff',2)
          for(let i=0;i<3;i++){
            const k=(t/570+i*.33)%1
            fade(1-k,()=>oval(water,22+30*k,4+6*k,null,'#dcfaff',1.7))
          }
        })
        fade(1-f(1750,392),()=>{
          incoming('rod',A,cast,f(0,781),97,24,-dir*.47*(pull-tuck),-.54,dir<0)
          if(t>730){
            const line=Array.from({length:18},(_,i)=>shift(middle(tip,hook,i/17),8*Math.sin(i*Math.PI/17)*(1-pull),0))
            fade(f(730,209)*(1-f(1230,82)),()=>path(line,'#fff7dc',1.75))
          }
        })
        spray(water,t-915,palette.water,24,.84)
        const rebound=f(1229,461)
        if(t<1229)incoming('fish',B,fish,f(440,454),69,29,-.16+.20*sin(t/47),.47,dir<0)
        else if(t<1690){
          const height=Math.max(0,Math.min(52,(a.y-32)/scale,(mid.y-53)/scale-23))
          streak(fish,A,rebound,height,12,'#b1eaff')
          sprite('fish',arc(fish,A,rebound,height),69+9*rebound,.18*tau*sin(rebound*Math.PI),{flip:dir<0})
        }else{
          flash(A,t-1690,'#7fe1ff')
          spray(A,t-1690,palette.water,19,.79)
          const k=f(1690,792)
          fade(1-k*k,()=>sprite('fish',shift(A,dir*45*k,38*k*k-23*sin(k*Math.PI)),75,.73*k,{flip:dir<0}))
          for(const d of [-1,1]){
            const q=shift(A,25*d,Math.max(-27-5*sin(t/62),(13-a.y)/scale))
            star(q,8,t/90)
          }
        }
        break
      }
      default:throw new Error("未定义组合技 "+recipe.name)
    }
  },scale)
}

module.exports = {extraPaired}
