'use strict'
const cream='#ffe7bd',paper='#fff3d8',gold='#ffbc68'
function layout(d,w,h){
 if(d.showing&&d.clean)return []
 const edge=Math.min(82,d.left*1280/w)+7,y=Math.max(7,d.cap*600/h)
 const zones=[['leave','',edge,y,65,48],['pause','',edge+65,y,65,48]]
 if(d.friends){
   zones[1][0]='sound'
   zones[1][1]=d.sound?'声':'静'
   return zones
 }
 let tools=[]
 if(d.showing&&d.featured&&!d.inspect)tools=[
   ['prevActor','‹',51],['show0','角色技',93],['show1','强化技',93],['show2','必杀',79],['show3','奥义',79],['nextActor','›',51],
   ['watchAgain','重播',78],['previewRate',d.showSlow?'原速':'慢放',76],['holdCut',d.held?'继续':d.waitHit?'取消':'定格',76],
   ['inspect','逐帧',76],['clean','净屏',76],['free','我来试试',117]]
 else if(d.showing&&d.featured&&d.inspect)tools=[
  ['watchAgain','回到开头',124],['stepFrame','进一帧',112],['stepHit','下一击',111],['film','连续播放',129],['clean','净屏',93],['free','我来试试',131]]
 else if(d.showing&&d.inspect)tools=[['stepHit',d.finishedReel?'重新逐击':d.freeze?'下一击':'出招中',117],['stepFrame','进一帧',95],['clean','净屏',82],['watchAgain','重看',82],['film','连续播放',117],['free','我来试试',120]]
 else if(d.showing)tools=[['show4','连打',77],['show5','连踢',77],['show0','角色技',96],['show1','强化技',96],['show2','必杀',77],['show3','奥义',77],['watchAgain','重播',77],['previewRate',d.showSlow?'原速':'慢放',77],['inspect','逐击',77],['free','我来试试',112]]
 else if(d.mode==='demo')tools=[['takeover','接管对战',170]]
 else if(d.countering)tools=[['dcTry',d.counterAuto?'我来试':'重试',79],['dcShow','演示',66],['dcNext','下一招',83],['dcFlip','换边',65],['dcSpeed',d.counterSlow?'原速':'慢放',66],['free','自由练习',99]]
 else if(d.drilling)tools=[['myTry',d.drillAuto?'我来试':'重试',79],['repeat','演示',66],['another','换招',69],['flip','换边',65],['tempo',d.drillSlow?'原速':'慢放',66],['free','自由练习',99]]
 else if(d.coach)tools=[['tryNow',d.coachAuto?'我来试试':'再试一次',105],['rewind','看演示',87],['nextRoute','换连招',88],['changeSpeed',d.coachSlow?'原速':'慢放',68],['free','自由练习',104]]
 else if(d.lesson)tools=[['vaultGo',d.automatic?'我来试':'看演示',80],['vaultPick','换跳法',78],['vaultCombo',d.route===4?'练落点':'跳入连打',96],['vaultFlip','换边',62],['vaultSpd',d.live?'慢放':'原速',62],['free','自由练习',77]]
 else if(d.mode==='practice'||d.mode==='jump')tools=[['refill','复位',59],[d.guarding?'dummy':'standing',d.guarding?'撤防':'自动防',76],['course','连招',60],['drill','搓招',60],['defense','防反',60],['jump','跳跃',60],['guide','出招表',75]]
 const bottom=600-Math.max(14,Math.min(40,d.bottom*600/h+6))
 let l=640-(tools.reduce((sum,b)=>sum+b[2]+8,0)-8)/2
 for(let [key,label,width] of tools){ zones.push([key,label,l,bottom-48,width,48]);l+=width+8 }
 if(d.showing&&!d.inspect)zones.active='show'+d.slotMove
 return zones
}
function draw(c,zones){
 if(!zones.length)return
 const x=zones[0][2],y=zones[0][3],mid=y+24
 c.save()
 c.fillStyle='rgba(17,12,22,.81)';c.strokeStyle='rgba(251,219,185,.67)';c.lineWidth=1.7
 c.beginPath();c.arc(x+24,mid,23,Math.PI/2,3*Math.PI/2);c.arc(x+106,mid,23,-Math.PI/2,Math.PI/2);c.closePath();c.fill();c.stroke()
 c.fillStyle='rgba(255,246,211,.45)';c.fillRect(x+64,y+11,1.5,26)
 c.strokeStyle=paper;c.lineWidth=4;c.lineJoin='round';c.lineCap='round'
 c.beginPath();c.moveTo(x+38,y+13);c.lineTo(x+27,mid);c.lineTo(x+38,y+35);c.stroke()
 c.fillStyle=paper
 if(zones[1][0]==='sound'){
   c.font='bold 22px "PingFang SC",sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(zones[1][1],x+96,mid)
 }else{c.fillRect(x+89,y+13,5,22);c.fillRect(x+100,y+13,5,22)}
 c.lineWidth=1.5;c.font='bold 20px "PingFang SC","Microsoft YaHei",sans-serif';c.textAlign='center';c.textBaseline='middle'
 for(let j=2;j<zones.length;j++){
  const [key,label,left,top,w,h]=zones[j],hot=zones.active?key===zones.active:j===2,active=key==='holdCut'||key==='dummy'||key==='inspect'||key==='clean'||key==='free'&&!!zones.active
  c.fillStyle=active?'#0b6769':hot?'rgba(115,42,21,.94)':'rgba(27,16,23,.92)';c.strokeStyle=hot?gold:'rgba(255,231,185,.49)'
  c.beginPath();c.moveTo(left+6,top);c.lineTo(left+w,top);c.lineTo(left+w-6,top+h);c.lineTo(left,top+h);c.closePath();c.fill();c.stroke()
  c.fillStyle=hot?paper:cream;c.fillText(label,left+w*.5,top+h*.5+1,w-13)
 }
 c.restore()
}
function hit(zones,point){
  for(const [key,,x,y,w,h] of zones)if(point.x>=x-2&&point.x<=x+w+2&&point.y>=y-6&&point.y<=y+h+6)return key
  return ''
}
module.exports={layout,draw,hit}
