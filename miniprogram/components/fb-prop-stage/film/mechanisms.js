'use strict'
const {pt,shift,mix,middle,progress,ease,tau,sin,cos,arc,palette} = require('./paint')
// 单发和组合共用同一套对象，分别控制飞行、接触与接触后的状态。
function mechanisms(pen){
  const {g,t,group,fade,oval,rectAt,path,textAt,sprite,halo,star,shine,hearts,spray,vapor}=pen
  function streak(a,b,u,height,r,color='#fff6bd',bend=0){
    for(let i=1;i<=4;i++){
      const v=u-.04*i
      if(v<0)break
      fade(.65-i*.12,()=>path([arc(a,b,v,height,bend),arc(a,b,v+.04,height,bend)],color,r*(5-i)/4))
    }
  }
  function flash(p,dt,color){
    const u=progress(dt,0,290)
    if(!u||u>=1)return
    fade(1-u,()=>{
      halo(p,62)
      star(p,45*ease(u),.06,10,color||'#ffad24')
      star(p,27*ease(u),.21,7,'#fffdef')
    })
  }
  function tread(p,dt){
    flash(p,dt)
    fade(progress(dt,65,130)*(1-progress(dt,1160,330)),()=>group(p,.46,()=>{
      g.beginPath()
      g.moveTo(3,32)
      g.bezierCurveTo(-14,34,-9,18,-14,5)
      g.bezierCurveTo(-29,-32,14,-50,16,-18)
      g.bezierCurveTo(19,1,8,5,12,18)
      g.quadraticCurveTo(14,31,3,32)
      g.fillStyle='#8542215e'
      g.fill()
      g.clip()
      for(let i=-36;i<35;i+=7)path([pt(-22,i),pt(0,i+6),pt(22,i)],'#6a351de0',3.8)
    }))
    const u=progress(dt,0,560)
    fade(1-u,()=>sprite('slipper',shift(p,29*u,105*u*u-16*u),84,3.4*u))
  }
  function bomb(p,size,angle){
    sprite('bomb',p,size,angle)
    const tip=shift(p,.27*size*(cos(angle)+sin(angle)),.27*size*(sin(angle)-cos(angle)))
    halo(tip,19+5*sin(t/30),'255,128,18')
    star(tip,8+3*cos(t/26),t/50,7,'#ffb225')
  }
  function explosion(p,dt){
    const u=progress(dt,0,490)
    flash(p,dt,'#ff541c')
    fade(1-progress(dt,420,420),()=>{
      halo(p,110*u,'255,104,32')
      sprite(46,p,153*ease(u),-.14+.24*u)
    })
    spray(p,dt,palette.spark,24,1.6,'paper')
    for(let i=0;i<8;i++){
      const v=progress(dt,160+i*29,720)
      fade(.8*sin(v*Math.PI),()=>oval(shift(p,cos(5*i)*40*v,-v*(44+4*i)),18*v,15*v,i%2?'#524965':'#a5a6b3'))
    }
  }
  function cage(p,dt){
    const down=progress(dt,0,360)
    const bounce=progress(dt,360,370)
    if(dt<0){
      sprite(47,shift(p,Math.max(-90,dt*.135),-16*Math.abs(sin(dt/70))),56,.18*sin(dt/62))
      return
    }
    if(down<1){
      sprite(47,shift(p,-7*sin(t/74),10),57)
      sprite('cage',shift(p,0,-108*(1-down**2)),101)
    }else{
      const pos=shift(p,0,-11*Math.abs(sin(bounce*tau))*(1-bounce))
      sprite(43,pos,103,sin(dt/46)*.08*(1-bounce))
      for(let i=0;i<4;i++){
        const u=progress(dt,365,470)
        fade(1-u,()=>oval(shift(p,(i%2?1:-1)*(32+23*u),41-7*u),16*u,9*u,'#ffefcbce'))
      }
      fade(progress(dt,480,150),()=>textAt('!',shift(pos,32,-30+4*sin(t/105)),28,'#fff57b','#a14e13'))
    }
  }
  function mugs(p,a,b,u,dt,other=u){
    const sign=a.x>b.x?-1:1
    for(const side of [-1,1]){
      const src=side===-sign?a:b
      const k=src===a?u:other
      if(!k)continue
      const rebound=sin(progress(dt,0,500)*Math.PI)*9
      const q=arc(src,shift(p,side*rebound,rebound*.4),k,26)
      const theta=side*(.4*(1-k)+rebound*.015)
      sprite('cheers',q,119*(.5+.5*k),theta,{flip:side===1,crop:[0,.24,.5,.76]})
    }
    if(dt>=0){
      const rim=shift(p,0,-22)
      flash(rim,dt)
      spray(rim,dt,['#fff9dc','#ffbb32','#ffdd84'],13,.8)
      shine(rim,51,28)
    }
  }
  function cloud(p,u){
    const q=shift(p,32*(1-u),-8*(1-u))
    fade(u,()=>{
      for(const side of [-1,1]){
        const lobe=shift(q,side*(19+28*(1-u)),6)
        oval(lobe,26,16,'#4a486d','#242644',1.7)
        sprite('storm',lobe,61,0,{crop:[0,0,1,.49]})
      }
      oval(q,34,16,'#464366')
      sprite('storm',shift(q,0,5),87,0,{crop:[0,0,1,.51]})
    })
  }
  function thunder(top,foot,dt){
    if(dt<0||dt>=700)return
    const turn=Math.floor(dt/235),pulse=(dt%235)/235
    const knots=[top]
    for(let i=1;i<7;i++)knots.push(shift(middle(top,foot,i/7),(i%2?1:-1)*(6+5*sin(turn+i)),i%2?5:-4))
    knots.push(foot)
    fade(1-pulse**2,()=>{
      const line=knots.slice(0,2+Math.floor(6*progress(dt,0,80)))
      halo(foot,62,'201,226,255')
      path(line,'#6b83febd',14)
      path(line,'#ffbc27',8)
      path(line,'#fffdf4',4)
      path([knots[3],shift(knots[3],20,4),shift(knots[3],14,12),shift(knots[3],24,23)],'#fff8a0',2)
      star(foot,18-10*pulse,t/60,8)
    })
  }
  function rain(p,dt,dry){
    for(let i=0;i<23;i++){
      const u=(dt/440+i*.27)%1
      const dx=38*sin(24*i),y=dry?-52+.012*dx*dx:38
      const q=shift(p,dx+8*(1-u),mix(-82,y,u))
      path([q,shift(q,-1,7)],'#a2e7ff',2)
      if(dry&&i<8){
        const d=i%2?1:-1
        oval(shift(p,d*(49+17*u),-19+63*u*u),3,5,'#4bcaff','#d9f9ff',1,-d*.4)
      }
    }
  }
  function parasol(p,dt){
    const u=ease(progress(dt,0,350))
    fade(u,()=>sprite('umbrella',shift(p,0,42*(1-u)),116,.46-(1-u)*.77))
    if(dt>160)fade(progress(dt,160,170),()=>rain(p,dt,true))
  }
  function freeze(p,dt,r=42,breakAt=1030){
    if(dt<0)return
    const grow=ease(progress(dt,0,350)),crack=progress(dt,breakAt-340,315)
    const blue=['#b0f9ff','#55b9ff','#c8f6ff']
    if(dt<breakAt){
      group(p,0,()=>{
        halo(pt(0,0),72,'75,211,255')
        rectAt(pt(0,0),2*r,2*r,12,'#57bfff75','#c6f5ff',4)
        g.clip()
        path([pt(-r,-r),pt(-r,r),pt(-r+11,r-11),pt(-r+11,-r+9)],null,0,'#4786dba8')
        path([pt(-r,-r),pt(-r+11,-r+10),pt(r-10,-r+10),pt(r,-r)],null,0,'#edffffc7')
        for(const i of [0,16,23])path([pt(-r+i*1.8,r),pt(i*1.8,-r)],'#edffff70',i===0?13:4)
        for(let i=0;i<7;i++){
          const a=i*tau/7
          if(crack)path([pt(0,0),pt(cos(a)*22*crack,sin(a+.4)*22*crack),pt(cos(a)*r*1.48*crack,sin(a)*r*1.48*crack)],'#f4ffff',2.2)
        }
        textAt('❄',pt(r-14,r-14),23,'white','#67afff',1.5)
      },grow)
      shine(p,r,r)
    }else spray(p,dt-breakAt,blue,22,1.28,'shard')
  }
  function stream(a,b,u,color,width){
    const v=progress(u,0,.23),tail=progress(u,.64,.36)
    if(v<=tail)return
    const q=Array.from({length:21},(_,i)=>{
      const k=mix(tail,v,i/20)
      return pt(mix(a.x,b.x,k),mix(a.y,b.y,k*k)+1.4*sin(k*6+t/57))
    })
    path(q,color,width)
    path(q.map(x=>shift(x,-width*.23,0)),'#ffffffa8',width*.19)
  }
  function water(a,b,dt,ice){
    const d=a.x<b.x?-1:1
    const from=shift(b,d*68,-50)
    const u=ease(progress(dt,0,540))
    const q=arc(a,from,u,27)
    fade(1-progress(dt,990,310),()=>sprite('splash',q,88,d*(.65*(1-u)-.22*u),{flip:d<0}))
    if(dt<490)return
    const finish=ice?shift(b,0,-8):b
    stream(shift(q,-d*20,10),finish,progress(dt,480,760),'#34bdff',21)
    if(ice){
      const v=progress(dt,440,380)
      fade(1-progress(dt,840,100),()=>sprite('ice',arc(ice,finish,v,20),57*v))
      freeze(finish,dt-795,44,1080)
    }else{
      spray(b,dt-680,palette.water,32,1.49)
      for(let i=0;i<7;i++){
        const f=progress(dt,690+46*i,1070)
        const drop=shift(b,(i-3)*9,-11+90*f*f+7*sin(i*8))
        fade(sin(Math.PI*f),()=>oval(drop,4,10,'#43bbff','#c3fbff'))
      }
    }
  }
  return {...pen,streak,flash,tread,bomb,explosion,cage,mugs,cloud,thunder,rain,parasol,freeze,stream,water}
}

module.exports = {mechanisms}
