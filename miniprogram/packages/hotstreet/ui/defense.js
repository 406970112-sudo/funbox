'use strict'
const {layout}=require('./pad')
const names=['防守反击','瞬间防御','弹反追击','擦身回踢','近身拆投']
const gold='#ffc569',mint='#7cffda',paper='#fff4d9',rose='#ff9681'
function setUp(d,r,flip){
 const [p,q]=d.fighters,gap=r===4?141:r===3?186:201,v=flip?-1:1
 d.dummy='tape';p.x=640-gap*v/2;q.x=640+gap*v/2;p.face=v;q.face=-v;p.power=100
}
function begin(d,pad,r,auto,slow,flip,safe,hand,marks){
 const [p,q]=d.fighters
 setUp(d,r,flip)
 const move=['punch','punch','punch','kick','grip'][r]
 // Measure the tell against an idle target. Only real match events score below.
 let t=0,at=0,name=''
 const test=new d.constructor({hero:p.id,rival:q.id,mode:'practice',difficulty:1,emit(e){
   if(e.i===1&&(e.type==='hit'||e.type==='latch')&&!at){at=t;name=e.name}
 }})
 setUp(test,r,flip)
 const start=auto?98:118
 for(;t<start+56&&!at;t++){
    if(t===start)test.press(move,1)
    test.update(1/120)
 }
 return {r,d,auto,slow,flip,marks,pad,pos:layout(safe),move,start,at,name,hand,
   acc:0,t:0,guard:false,ok:false,done:false,hit:0,damage:0,defended:false,exact:false}
}
function read(s,k,on){
 if(!s||s.done)return
 if(k==='guard'){
   if(on&&!s.guard&&!s.defended)s.input=s.t
   s.guard=on
 }else if(k==='evade'&&!s.skim&&!s.ok)s.input=s.t
 else if(k==='grip'||k==='repel'||k==='punch')s.punch=s.t
 else if(k==='kick')s.kick=s.t
}
function notice(s,e){
 if(!s||s.done)return
 if(e.i===1){
   if(e.type==='hit')s.injured=true
   if(e.type==='block'&&!e.armor&&!e.parry){
     s.defended=true;s.exact=e.perfect
     if(s.r===1&&e.perfect)s.ok=true
   }
   if(e.type==='latch')s.clasp=s.t
   return
 }
 if(e.type==='skim')s.skim=s.t
 if(e.type==='untie'&&s.r===4&&s.clasp&&s.input>=s.clasp)s.ok=true
 if(e.type==='repel'&&s.defended)s.repel=true
 if(e.type==='hit'){
   s.hit++;s.damage+=e.damage
   if(e.repel&&s.repel){
     if(s.r===0)s.ok=true
     if(e.opened&&s.exact)s.launch=s.t
   }
   if(s.r===2&&e.answerFollow&&s.launch&&e.combo>=2)s.ok=true
   if(s.r===3&&e.branch==='slip'&&s.skim)s.ok=true
 }
}
function finger(s,type,k){
 const {x,y}=s.pos[k]
 s.pad.touch(type,[{id:83,x,y}],...s.d.fighters)
}
function demo(s){
 const {t,at,r}=s
 if(r===4){
   if(t===s.clasp+13)finger(s,'start','evade')
   if(t===s.clasp+21)finger(s,'end','evade')
 }else if(r===3){
   if(t===at-7)finger(s,'start','evade')
   if(t===at-1)finger(s,'end','evade')
   if(t===s.skim+20)finger(s,'start','kick')
   if(t===s.skim+28)finger(s,'end','kick')
 }else{
   if(t===at-(r===0?36:7))finger(s,'start','guard')
   if(r===1){
      if(t===at+6)finger(s,'end','guard')
   }else{
      if(t===at+13)finger(s,'move','punch')
      if(t===at+19)finger(s,'end','punch')
      if(t===s.launch+15)finger(s,'start','punch')
      if(t===s.launch+23)finger(s,'end','punch')
   }
 }
}
function feedback(s){
 const {r,at,input,exact,repel,defended,punch}=s
 const gap=input==null?null:Math.round((at-input)/2)
 if(s.ok){
   const detail=r===1?'提前 '+Math.max(0,gap)+' 帧按防':r===4?'被抓后 '+Math.max(0,-gap)+' 帧拆开':s.hit+' 击   '+s.damage+' 伤害'
   return (s.auto?'示范完成':'成功')+'   '+detail
 }
 if(r===4)return !s.clasp?'等对手抓住你再按闪':!input?'被抓时按闪拆投':input<at?'闪得太早，等被抓再按':'拆投慢了，抓住就按闪'
 if(r===3){
    if(s.skim)return s.kick?'擦身后立刻按踢':'闪过后还要点踢'
    if(input==null)return '白线进绿区时点闪'
    return input<at?'闪早了，等腿快踢到再按':'闪晚了，提前几帧按闪'
 }
 if(!defended){
    if(punch!=null&&punch<at)return '滑得太早，先挡住再反击'
    if(input==null)return '来拳时按防'
    return input<at?'防松早了，按住直到挡下':'防晚了，提前几帧按防'
 }
 if(r>0&&!exact)return '挡住了，晚一点按防才能弹开'
 if(!repel)return '挡住后从防滑到「反」'
 if(r===2)return '反击打中后，松手再点追击'
 return '等挡住来拳后再反击'
}
function tick(s,dt){
 s.acc+=dt
 while(s.acc>=1/120-1e-9){
   s.acc-=1/120
   if(s.t===s.start)s.d.press(s.move,1)
   if(s.auto&&!s.done)demo(s)
   s.d.update(1/120)
   s.t++
   if(!s.done&&s.t>=s.at+46){
      const [p,q]=s.d.fighters
      if(s.t>s.at+245||(!s.d.stop&&!p.attack&&!q.attack&&!s.d.grab&&p.state==='idle'&&q.state==='idle'&&!p.queue.length)||
       s.r===0&&s.ok&&s.t>=s.at+85||s.r===1||s.r===4&&s.ok){
        s.done=true;s.msg=feedback(s)
        const j=s.r+(s.flip?5:0)
        if(s.ok&&!s.auto)s.marks[j]=Math.max(s.marks[j]||0,s.slow?1:2)
      }
   }
 }
}
function cue(s){
 const {r,t,at,hand}=s,[p,q]=s.d.fighters
 if(s.done)return [s.msg]
 if(s.ok)return [r===1?'瞬防成功':r===4?'拆投成功':'反击命中']
 if(s.injured)return ['被击中']
 if(r===4){
   if(p.canBreak)return ['现在按闪拆投','evade',true]
   return [t<=at?'等对手抓住再按闪':'已错过拆投时机','evade']
 }
 if(r===3){
   if(s.skim)return [s.d.constructor.canSlip(p)?'点踢回身还击':'擦身','kick',s.d.constructor.canSlip(p)]
   return ['临近命中点闪，再点踢','evade',t>=at-11&&t<=at-1]
 }
 if(s.launch)return ['松手再点「追击」','punch',s.d.constructor.canAnswer(p,q)]
 if(s.repel)return [r===2?'打中后再点一次'+hand:'反击']
 if(s.defended){
    if(r>0&&!s.exact)return ['普通防御']
    return ['从防滑向「反」','punch',p.canRepel]
 }
 if(r===0)return [s.guard?'挡住后下滑到「反」':'先按住防，挡下再滑向'+hand,'guard',t>=at-53&&t<at]
 return [r===1?'白线进入绿区时点防':'瞬防后下滑到反，再点追击','guard',t>=at-11&&t<=at]
}
function paint(c,s){
 const [message,k,on]=cue(s),color=s.done?s.ok?mint:rose:on||s.ok?mint:gold
 c.save()
 c.fillStyle='rgba(19,12,23,.89)'
 c.beginPath();c.moveTo(393,88);c.lineTo(897,88);c.lineTo(886,145);c.lineTo(382,145);c.fill()
 c.textBaseline='middle';c.textAlign='center'
 c.font='bold 20px "PingFang SC",sans-serif'
 c.fillStyle=color;c.fillText(names[s.r]+' '+(1+s.r)+'/5',465,109,128)
 c.fillStyle=s.done?color:paper;c.fillText(message,702,109,327)
 const w=461,x=409,y=132
 if(!s.done&&s.t<=s.at+(s.r===4?26:0)){
    const end=s.at+(s.r===4?26:6)
    const a=s.r===0?s.at-54:s.r===4?s.at:s.at-11,b=s.r===4?end:s.at
    c.fillStyle='#75565a';c.fillRect(x,y,w,5)
    c.fillStyle=mint;c.fillRect(x+w*a/end,y-1,w*(b-a)/end,7)
    c.fillStyle=paper;c.fillRect(x+w*s.t/end-2,y-5,4,15)
 }else{
    for(let i=0;i<5;i++){
       const j=i+(s.flip?5:0)
       c.fillStyle=s.marks[j]===2?mint:s.marks[j]===1?gold:i===s.r?color:'#705558'
       c.fillRect(x+93*i,y,87,i===s.r?5:2)
    }
 }
 if(k){
   const {x,y,r}=s.pos[k]
   c.lineWidth=on?6:3;c.strokeStyle=color;c.beginPath()
   c.arc(x,y,r+(on?5:10+3*Math.cos(s.t*.11)),0,Math.PI*2);c.stroke()
   if(k==='punch'&&!s.launch){
     const g=s.pos.guard
     c.fillStyle=color;c.beginPath();c.moveTo(g.x+3,g.y+49);c.lineTo(g.x+26,g.y+44);c.lineTo(g.x+20,g.y+61);c.fill()
   }
 }
 c.restore()
}
module.exports={begin,tick,read,notice,paint}
