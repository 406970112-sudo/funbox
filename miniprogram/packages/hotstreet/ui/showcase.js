'use strict'
function begin(d,slot,slow,inspect=false){
  const [f,q]=d.fighters
  const far=slot===0&&[3,4,9,10,12].includes(f.id)
  const close=[2,8,14].includes(f.id)
  const half=slot>=4?105:far?180:close?72:91
  f.x=640-half;q.x=640+half
  f.power=100;d.dummy='idle'
  return {slot,slow,inspect,freeze:false,clean:false,queued:0,breakAt:0,d,tick:0,acc:0,hits:0,dmg:0,action:'',ended:false}
}
function notice(s,e){
  if(!s||e.i!==0)return
  if(e.type==='whiff'&&e.name)s.action=e.name
  if(e.type==='hit'){s.dmg+=e.damage;s.hits++;if(s.inspect)s.breakAt=s.tick+3}
}
function advance(s,dt){
  const d=s.d
  s.acc+=dt
  while(!s.freeze&&s.acc>=1/120-1e-9){
    s.tick++;s.acc-=1/120
    if(s.slot===4){
       if(s.tick===48){d.hold({punch:true});d.press('punch')}
       if(s.tick===133)d.hold({})
    }else if(s.slot===5){
       if(s.tick===48||s.tick===71){d.hold({kick:true});d.press('kick')}
       if(s.tick===54||s.tick===77)d.hold({})
    }else if(s.tick===48){
       d.hold({down:!!(s.slot%2)})
       d.press(s.slot<2?'skill':'super')
    }
    if(s.tick===55&&s.slot<4)d.hold({})
    d.update(1/120)
    if(s.tick>105&&!d.orbs.length&&d.fighters.every(f=>f.state==='idle')&&!d.stop)s.ended=true
    if(s.inspect&&(s.ended||s.tick===s.breakAt||s.queued>0&&!--s.queued)){
      s.freeze=true;s.queued=0;s.acc=0
    }
  }
}
function paint(c,s){
 if(s.duo&&s.inspect){
    c.save();c.textAlign='center';c.textBaseline='middle'
    c.fillStyle='#17121dec';c.fillRect(446,87,388,37);c.fillStyle='#ffb255';c.fillRect(446,123,388,2)
    c.font='bold 21px "PingFang SC", sans-serif';c.fillStyle='#fff6d8'
    c.fillText(s.name,521,106);c.fillStyle='#ffcf85'
    c.fillText('第 '+Math.floor(s.tick/2)+' 帧',652,106)
    c.fillStyle='#9df2e2';c.fillText(s.hits+' 次命中',767,106)
    c.restore();return
 }
 if(!s.ended&&!s.freeze&&s.tick>65)return
 const {name,cmd}=s
 c.save()
 c.textAlign='center';c.textBaseline='middle'
 const y=108,x=640,w=s.freeze?465:405
 c.fillStyle='#130f1add'
 c.beginPath();c.moveTo(x-w/2+11,y-20);c.lineTo(x+w/2,y-20);c.lineTo(x+w/2-11,y+20);c.lineTo(x-w/2,y+20);c.fill()
 c.fillStyle='#ffc077';c.fillRect(x-w/2+6,y+19,w-16,1.4)
 c.font='bold 23px "Kaiti SC","STKaiti","PingFang SC",sans-serif'
 c.fillStyle='#fff2d9';c.fillText(s.freeze&&!s.ended?s.action:name,x-(s.freeze?110:98),y+1,s.freeze?194:174)
 c.fillStyle='#ffd58970';c.fillRect(x-1,y-10,1,20)
 c.font='bold 20px "PingFang SC",sans-serif'
 c.fillStyle=s.ended?'#88f4dd':'#ffc677'
 c.fillText(s.ended?s.hits+' 连击   '+s.dmg+' 伤害':s.freeze?'第 '+s.hits+' 击    共 '+s.dmg+' 伤害':cmd,x+(s.freeze?109:98),y+1,s.freeze?198:172)
 c.restore()
}
module.exports={begin,advance,notice,paint}
