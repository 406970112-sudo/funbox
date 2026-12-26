'use strict'
const {pt,shift,middle,clamp,progress,ease,smooth,tau,sin,cos,arc,palette} = require('./paint')
const {extraPaired} = require('./extras-combos')
// 回敬时从同一帧接续，双方共用一个时钟。等待操作时不会提前命中。
const interceptTime=440
function paired(pen,recipe,a,b,view){
  if(recipe.id>=8)return extraPaired(pen,recipe,a,b,view)
  const {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,hearts,spray,vapor,
    streak,flash,tread,bomb,explosion,cage,mugs,cloud,thunder,parasol,water}=pen
  const f=(start,ms)=>progress(t,start,ms)
  const {w,h}=view
  const center=middle(middle(a,b),pt(w/2,h*.46),.57)
  const hit=middle(center,b,.49)
  hit.y=clamp(hit.y,Math.min(147,h*.55),h-62)
  const sign=a.x>b.x?1:-1
  const u=smooth(f(0,925)),v=smooth(f(interceptTime,925-interceptTime))
  const dt=t-925
  switch(recipe.from){
    case 'egg':{
      const flip=f(1045,686)
      const pan=shift(center,0,21+79*(1-ease(f(536,390)))-12*sin(flip*tau))
      const dish=shift(center,0,-64*Math.sin(Math.PI*flip))
      fade(f(541,270)*(1-f(1630,430)),()=>group(pan,-.22*sin(flip*tau),()=>{
        path([pt(35,-7),pt(88,-32)],'#413738',15)
        path([pt(50,-16),pt(88,-32)],'#c3682e',12)
        oval(pt(0,5),59,20,'#3f3642','#9b9ead',2)
        oval(pt(0,-6),61,19,'#232338','#c6c2c4',3)
      }))
      if(t<925){
        sprite('egg',arc(a,shift(center,sign*16,-3),u,61),65,.71*u)
        if(v)sprite('tomato',arc(b,shift(center,-sign*16,-3),v,58),67)
      }else{
        spray(center,dt,['#fb4c18','#ffed72','#ffbc24'],19,1.1)
        fade(1-f(1260,235),()=>{
          for(let i=0;i<18;i++){
            const q=shift(dish,39*sin(i*9+flip*4),cos(i*2)*9+12*sin(flip*Math.PI)*sin(i))
            oval(q,i%2?9:13,7,i%3?'#ffcd36':'#f94924','#e78916',1,flip*6+i)
          }
        })
        fade(f(1230,244),()=>sprite(41,dish,135,.22*sin(flip*tau)))
        vapor(shift(dish,0,-17),t-1510,'#fff7d3')
        if(t>1700)shine(center,68,41)
      }
      break
    }
    case 'bomb':
    case 'slipper':{
      const shield=recipe.from==='bomb'
      const angle=Math.atan2(a.y-hit.y,a.x-hit.x)
      const contact=shift(hit,cos(angle)*32,sin(angle)*32)
      const back=f(959,702)
      const block=arc(b,hit,v,shield?18:68)
      const recoil=sin(Math.PI*f(930,430))
      const q=shift(block,-cos(angle)*recoil*10,-sin(angle)*recoil*10)
      if(v)fade(1-f(1270,436),()=>sprite(recipe.to,q,shield?100:122,shield?-.19*sign:sign*(1.3-1.55*v-.71*recoil),{flip:!shield&&sign>0}))
      if(t<1661){
        const flight=dt<0?arc(a,contact,u,47):arc(contact,a,back,83)
        if(dt<0)streak(a,contact,u,47,14)
        else streak(contact,a,back,83,19,'#ffca52')
        if(shield)bomb(flight,68+9*back,.26*sin(t/53))
        else sprite('slipper',flight,74,sign*(u*tau-back*9))
      }else if(shield)explosion(a,t-1661)
      else tread(a,t-1661)
      flash(contact,dt,shield?'#51dbff':'#ff9706')
      break
    }
    case 'rose':{
      const bend=shift(center,0,-27)
      const curve=k=>middle(middle(a,bend,k),middle(bend,b,k),k)
      const heart=curve(.5)
      fade(1-f(960,540),()=>{
        sprite('rose',curve(u/2),82)
        if(v)sprite('heart',curve(1-v/2),90)
      })
      if(dt<0)break
      const n=Math.floor(f(925,520)*36)
      for(let i=0;i<n;i++){
        for(const s of [-1,1]){
          const k=.5+i*s/72
          path([curve(k),curve(k+s/72)],'#ff7eae',4)
          if(i%5===0)textAt('♥',curve(k),16,'#ff3c75','#fff0ee',2)
        }
      }
      halo(heart,76,'255,102,163')
      sprite(42,heart,107*ease(f(925,343))+6*sin(t/88))
      hearts(heart,dt,9,68)
      break
    }
    case 'cheers':
      mugs(center,a,b,u,dt,v)
      break
    case 'chicken':{
      const start=shift(hit,0,-Math.min(108,hit.y-45))
      if(t<925){
        const q=arc(a,shift(hit,0,8),smooth(f(0,925)),31)
        sprite(47,shift(q,0,-13*Math.abs(sin(t/63))),63,.18*sin(t/42))
        if(v)sprite('cage',arc(b,start,v,25),101*v)
      }else cage(hit,t-925)
      break
    }
    case 'storm':{
      const canopy=shift(hit,0,view.trial?18:10)
      const top=shift(canopy,0,-Math.min(109,canopy.y-36))
      const foot=shift(canopy,0,-45)
      fade(1-f(2000,434),()=>{
        cloud(arc(a,top,ease(f(0,740)),29),ease(f(0,470)))
        if(t>interceptTime)parasol(arc(b,canopy,ease(v),20),t-interceptTime)
        thunder(top,foot,t-928)
        if(dt>=0)spray(foot,dt,palette.water,17,.94)
      })
      break
    }
    case 'splash':
      water(a,hit,t,b)
      break
    default:throw new Error('未定义组合技 '+recipe.name)
  }
}

module.exports = {paired,interceptTime}
