'use strict'
// Use simulation events, not touch-downs. A brushed key that never started
// an attack must not appear as a confirmed move in the practice record.
function create(){return {chips:[],hits:0,damage:0,stamp:-10,note:'',blocked:false,connected:false}}
function record(r,d,e,hand,tag){
 if(e.i!==0)return
 const t=d._elapsed,f=d.fighters[0]
 if(e.type==='whiff'&&f.attack){
   const move=f.attack.m
   const reset=t-r.stamp>1.25||r.blocked||(!e.cancel&&!f.combo)
   if(reset)Object.assign(r,create())
   let text=move.key==='super'?'必杀':move.key==='skill'?tag:move.key==='kick'?'踢':move.key==='punch'?hand:''
   if(e.apex)text='奥义'
   else if(e.derived)text='强化'
   else if((e.throw||move.grab||move.tie)&&move.key!=='skill'&&move.key!=='super')text='投'
   else if(move.branch==='air'||move.key==='kick'&&f.y>0)text='空'+text
   else if(move.branch==='rush')text='冲'+text
   else if(move.branch==='anti')text='对空'
   else if(move.branch==='chop')text='中段'
   else if(move.branch==='slip')text='回身'
   else if(e.move==='sweep'||e.move==='lowJab')text='下'+text
   if(!text)text=String(e.name||'技').slice(0,3)
   r.chips.push({label:text,got:false})
   if(r.chips.length>5)r.chips.shift()
   r.connected=false
   r.stamp=t;r.note='出招'
 }else if(e.type==='hit'){
   if(!e.combo||e.combo===1||r.blocked){r.hits=0;r.damage=0;r.chips=r.chips.slice(-1)}
   r.hits=e.combo||1;r.damage+=Math.round(e.damage);r.stamp=t
   const current=r.chips[r.chips.length-1]
   if(current)current.got=true
   r.connected=true;r.blocked=false;r.note=r.hits+' 连击  '+r.damage+' 伤害'
 }else if(e.type==='block'){
   r.stamp=t;r.blocked=true;r.note=e.armor?'被硬扛':r.hits?'连段中断':'被防住'
 }
}
function draw(c,r,d){
 const dt=d._elapsed-r.stamp
 if(!r.chips.length||dt>=1.78)return
 const miss=!r.connected&&!r.blocked&&!d.fighters[0].attack&&!d.orbs.length
 c.save()
 c.globalAlpha*=Math.min(1,(1.78-dt)*4)
 const parts=r.chips.map(t=>Math.max(29,22*t.label.length+6))
 const total=parts.reduce((n,z)=>n+z,0)+19*(parts.length-1)
 const width=total+202
 c.translate(640-width/2,108)
 c.fillStyle='rgba(15,10,22,.86)'
 c.beginPath();c.moveTo(8,-20);c.lineTo(width,-20);c.lineTo(width-8,20);c.lineTo(0,20);c.closePath();c.fill()
 const color=r.blocked||miss?'#ffac81':r.connected?'#9ef1d5':'#fed792'
 c.fillStyle=color;c.fillRect(1,19,width-9,1.5)
 c.textAlign='center';c.textBaseline='middle';c.font='700 20px "PingFang SC",sans-serif'
 let x=17
 for(let i=0;i<parts.length;i++){
   if(i){c.fillStyle='#d78b58';c.fillText('›',x+9,0);x+=19}
   c.fillStyle=r.chips[i].got?'#fff0d0':color
   c.fillText(r.chips[i].label,x+parts[i]/2,1,parts[i]);x+=parts[i]
 }
 c.fillStyle='#ffcb8355';c.fillRect(x+12,-10,1,20)
 c.fillStyle=color;c.fillText(miss?'未命中':r.note,x+95,1,140)
 c.restore()
}
module.exports={create,record,draw}
