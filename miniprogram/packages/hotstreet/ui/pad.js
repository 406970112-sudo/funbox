'use strict'

// All centres, radii and hysteresis thresholds are in the 1280 x 600
// fighting coordinate system. Both painting and hit testing use this table.
const TAU = Math.PI * 2
const DIR = ['up','right','down','left']
const KEYS = ['burst','evade','guard','skill','kick','punch','super']
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v))
const dist = (p,x,y) => Math.hypot(p.x-x,p.y-y)
function layout(safe) {
  const right = 1280-safe
  function disc(x,y,r) { return {x,y,r} }
  return {
    stick: disc(124+safe,464,92), burst: disc(262+safe,374,43), evade: disc(262+safe,489,43),
    guard: disc(right-277,382,44), skill: disc(right-175,365,50), kick: disc(right-69,395,51),
    punch: disc(right-251,488,53), super: disc(right-136,514,55)
  }
}
function createPad(options) {
  const press=options.press, hold=options.hold, now=options.now || Date.now
  let safe=0, pos=layout(0), D=null, down={}, stick={}, lastTap=null, nextSerial=0
  let owner=null, tip={x:0,y:0}, flashes={}, waitFor={}
  const contacts=new Map()
  function clear() {
    const active=contacts.size>0, moving=owner!==null
    owner=null; tip={x:0,y:0}; lastTap=null; stick={}; down={}; flashes={}; waitFor={}
    contacts.clear()
    if(active) hold({})
    if(moving) press('stickCancel')
  }
  function button(x,y,extend) {
    // The enlarged evade target overlaps the visible right rim of the stick.
    if(extend&&dist(pos.stick,x,y)<=pos.stick.r)return ''
    let pick='', d=Infinity
    for(const k of KEYS){
      const p=pos[k], h=dist(p,x,y)-p.r
      if(h<d && h<=(extend ? (k==='guard'?14:11) : 0)){pick=k;d=h}
    }
    return pick
  }
  function sync() {
    const next=Object.assign({},stick), t=now()
    contacts.forEach(touch=>{if(touch.key)next[touch.key]=true})
    hold(next)
    if(next.up||next.down||KEYS.some(k=>next[k])) lastTap=null
    else {
      const k=next.left?'left':next.right?'right':''
      if(k&&!down[k]&&owner!==null){
        const serial=contacts.get(owner).serial
        if(lastTap && lastTap.dir===k && t-lastTap.t<239 && lastTap.serial!==serial){
          lastTap=null; press('dash')
        }else if(!lastTap||lastTap.dir!==k||lastTap.serial!==serial||t-lastTap.t>=239)
          lastTap={dir:k,serial,t,home:null,deep:false}
      }
    }
    down=next
  }
  function stickMove(touch,x,y) {
    const vx=x-pos.stick.x, vy=y-pos.stick.y, length=Math.hypot(vx,vy)
    const scale=Math.min(1,49/Math.max(.001,length))
    x=vx*scale; y=vy*scale
    function sample(dx,dy) {
      const lift=!stick.left&&!stick.right&&!stick.down&&Math.abs(dx)*2<-dy
      const upGate=lift?(stick.up?12:18):(stick.up?17:26)
      // Respond to shorter horizontal taps without widening the diagonal
      // sector when the player aims straight up or down.
      const sideGate=Math.abs(dy)<=10?13:17
      const next={left:dx<-(stick.left?10:sideGate),right:dx>(stick.right?10:sideGate),
        up:dy<-upGate,down:dy>(stick.down?15:23)}
      if(!DIR.some(k=>!!stick[k]!==next[k]))return
      const home=(stick.left||stick.right)&&!next.left&&!next.right&&!next.up&&!next.down
      stick=next;sync()
      if(home)press('stickHome')
    }
    // A fast quarter circle sometimes skips its diagonal in the touch stream.
    if(stick.down&&!stick.left&&!stick.right&&Math.abs(x)>17&&Math.abs(y)<=15){
      const mx=(tip.x+x)/2,my=(tip.y+y)/2
      // A tight arc can stay inside the normal tilt thresholds at its
      // midpoint. Only bridge a corner if it clears the centre dead zone.
      if(Math.abs(mx)>=13&&my>=13)sample(x,tip.y)
    }
    sample(x,y);tip={x,y}
    const a=lastTap, t=now()
    if(!a||a.serial!==touch.serial||t-a.t>=239)return
    if(Math.abs(y)>16){a.deep=false;a.home=null;return}
    if(length<=10&&a.deep&&a.home===null&&t-a.t>=53)a.home=t
    if(!stick[a.dir]||Math.abs(x)<36)return
    if(a.home!==null&&t-a.home>=44&&t-a.t>=122){lastTap=null;press('dash');return}
    a.home=null;a.deep=true
  }
  function fire(key,f,chord) {
    const rising=f&&(f.techSet||f.state==='down'&&f.tech>0)
    const guard=(chord||down.guard)&&!rising
    let command=key
    if(key==='kick'&&guard&&f&&!f.y) command='intercept'
    if(key==='punch'&&guard) command=f&&f.counterWindow>0?'repel':'grip'
    const ok=key==='guard'||press(command)!==false
    flashes[key]={t:now(),ok}
  }
  function change(a,key,f) {
    const old=a.key, taken=down[key]
    a.pending=null;a.key=key
    if(key==='kick')a.kickStart={x:a.x,y:a.y}
    sync()
    if(!taken)fire(key,f,old==='guard')
  }
  function slide(a,x,y,f,end) {
    const old=a.key
    if(!old||old==='evade'||old==='burst')return
    if(x<pos.guard.x-86||x>1280-safe+28||y<pos.skill.y-88||y>600){
      contacts.delete(a.id);sync();return
    }
    const k=button(x,y,false), w=a.pending
    // Crossing the middle skill on a kick-to-guard slide should not fire it.
    // Turning sharply down from its centre confirms a skill-to-super chain.
    if(old==='kick'&&w&&w.key==='skill'&&w.deep&&(!k||k==='punch'||k==='super'||k==='skill')&&
       y-pos.skill.y>.3*pos.skill.r&&y-w.deep.y>.73*Math.abs(x-w.deep.x)&&dist(pos.skill,x,y)>.8*pos.skill.r){
      change(a,'skill',f)
      if(k==='punch'||k==='super')slide(a,x,y,f,end)
      return
    }
    if(!k||k===old||k==='burst'||k==='evade'){a.pending=null;return}
    const r=pos[k].r, d=dist(pos[k],x,y)/r
    // Crossing a button needs a deeper slide than releasing on its face.
    // Keep the stricter threshold on super to protect the full meter.
    if(d>.8&&k!=='guard'&&(!end||k==='super')){a.pending=null;return}
    // A deliberate diagonal into the skill centre has a different bearing
    // from a horizontal swipe through the button on the way to guard.
    const aimed=old==='kick'&&k==='skill'&&d<=.28&&(!w||x<=pos.skill.x+r*.075)&&
      a.kickStart.y-y>.16*Math.abs(a.kickStart.x-x)
    const cross=k==='skill'&&(old==='guard'||old==='kick'&&!aimed)
    const graze=k==='super'&&(old==='kick'||old==='punch')&&d>.4
    if(!end&&!down[k]&&(cross||graze)){
      const deep=d<=.56?{x,y}:w&&w.key===k&&w.deep
      if(w&&w.key===k&&dist(w,x,y)<r*.28){w.deep=deep;return}
      a.pending={x,y,key:k,deep,at:now()+(graze?74:92)}
      return
    }
    change(a,k,f)
  }
  function settle(f) {
    if(!contacts.size)return
    const t=now()
    contacts.forEach(a=>{if(a.pending&&t>=a.pending.at)change(a,a.pending.key,f)})
  }
  function start(p,f) {
    if(contacts.has(p.id))return
    const key=button(p.x,p.y,true)
    const a={id:p.id,x:p.x,y:p.y,key:'',pending:null}
    if(key){
      contacts.set(p.id,a);change(a,key,f)
    }else if(dist(pos.stick,p.x,p.y)<=119){
      if(owner!==null)lastTap=null
      a.serial=++nextSerial;owner=p.id;contacts.set(p.id,a)
      tip={x:0,y:0};stickMove(a,p.x,p.y)
    }
  }
  function finish(a,f,cancel) {
    if(owner===a.id){
      let previous=null
      contacts.forEach(b=>{if(b!==a&&b.serial)previous=b})
      if(!cancel&&!previous&&!down.evade&&f&&f.canEvade&&!f.canBreak&&!f.y&&!stick.up&&!stick.down&&
          dist(pos.evade,a.x,a.y)<pos.evade.r*.44){
        lastTap=null;fire('evade',f,false)
      }
      contacts.delete(a.id);owner=null;tip={x:0,y:0}
      if(previous&&!cancel){
        owner=previous.id;lastTap=null;stickMove(previous,previous.x,previous.y);return
      }
      if(cancel){
        contacts.forEach(b=>{if(b.serial)contacts.delete(b.id)})
        lastTap=null
      }
      stick={};sync()
      if(cancel)press('stickCancel')
    }else if(contacts.delete(a.id))sync()
  }
  function touch(type,changes,f,q) {
    if(type==='cancel'&&(!changes||!changes.length)){clear();return}
    if(type!=='cancel')settle(f)
    if(type==='start'){
      // Resolve simultaneous chord contacts by intent, not platform array order.
      const order=p=>{
        const key=button(p.x,p.y,true)
        return !key?0:key==='guard'?1:2
      }
      changes.slice().sort((a,b)=>order(a)-order(b)).forEach(p=>start(p,f))
      return
    }
    // A simultaneous turn can cancel a newly queued slide if the button
    // arrives first. Resolve the direction before the action on both peers.
    if(type==='move'&&owner!==null&&changes.length>1&&changes[0].id!==owner)
      changes=changes.slice().sort((a,b)=>Number(b.id===owner)-Number(a.id===owner))
    for(const p of changes){
      const a=contacts.get(p.id)
      if(!a)continue
      if(type!=='cancel'){
        if(Number.isFinite(p.x)&&Number.isFinite(p.y)){
          a.x=p.x;a.y=p.y
          if(owner===a.id)stickMove(a,p.x,p.y)
        }
        // A touchend with only an identifier still has a last known position.
        if(a.key)slide(a,a.x,a.y,f,type==='end')
      }
      if(type==='end'||type==='cancel')finish(a,f,type==='cancel')
    }
  }
  function draw(ctx,f,q,info) {
    info=info||{}
    const margin=clamp(Number(info.safe)||0,0,82)
    if(margin!==safe){safe=margin;pos=layout(safe)}
    D=info.Duel||D
    for(const k of KEYS)waitFor[k]=false
    contacts.forEach(a=>{if(a.pending)waitFor[a.pending.key]=true})
    paint(ctx,pos,tip,down,flashes,waitFor,now(),f,q,info,D)
  }
  return {touch,settle,draw,clear}
}

function paint(c,pos,tip,down,flashes,wait,t,f,q,info,D) {
  c.save()
  c.lineJoin='round';c.lineCap='round';c.textAlign='center';c.textBaseline='middle'
  function circle(x,y,r,fill) {
    c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,TAU);c.fill()
  }
  function ring(x,y,r,w,color,start=0,len=TAU) {
    if(len<=0)return
    c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.arc(x,y,r,start,start+len);c.stroke()
  }
  function gloss(x,y,r,top,base) {
    if(typeof c.createRadialGradient!=='function')return base
    const g=c.createRadialGradient(x-r*.22,y-r*.44,1,x,y,r)
    g.addColorStop(0,top);g.addColorStop(1,base)
    return g
  }
  function letter(s,x,y,size,color,shadow) {
    c.font='bold '+size+'px "Kaiti SC","KaiTi","STKaiti","PingFang SC",sans-serif'
    if(shadow){c.fillStyle='rgba(17,9,18,.9)';c.fillText(s,x+1,y+2)}
    c.fillStyle=color;c.fillText(s,x,y)
  }
  const cream='#fff3d8',gold='#ffd68a',edge='rgba(255,241,219,.7)',ink='#331910'
  const sx=pos.stick.x,sy=pos.stick.y,sr=pos.stick.r
  circle(sx,sy,sr,'rgba(17,15,27,.41)')
  ring(sx,sy,sr,2,edge)
  ring(sx,sy,sr-5,2,'rgba(13,10,21,.49)')
  for(let i=0;i<4;i++){
    const theta=i*TAU/4-Math.PI*.5,dx=Math.cos(theta),dy=Math.sin(theta)
    const hot=down[DIR[i]]
    c.beginPath();c.moveTo(sx+dx*82,sy+dy*82)
    c.lineTo(sx+dx*66+dy*11,sy+dy*66-dx*11)
    c.lineTo(sx+dx*69,sy+dy*69)
    c.lineTo(sx+dx*66-dy*11,sy+dy*66+dx*11)
    c.closePath();c.fillStyle=hot?gold:'rgba(255,245,228,.75)';c.fill()
    ring(sx,sy,sr,hot?5:2,hot?gold:edge,theta-.34,.68)
  }
  const ax=sx+tip.x,ay=sy+tip.y
  circle(ax,ay+4,37,'rgba(13,10,21,.41)')
  circle(ax,ay,37,gloss(ax,ay,37,'rgba(255,240,215,.68)','rgba(64,47,62,.8)'))
  ring(ax,ay,37,2,Math.abs(tip.x)+Math.abs(tip.y)>3?gold:edge)

  const stats=f||{},pad=stats.pad||{},a=stats.attack,queued=(stats.queue||[])[0]||{}
  const test=key=>!!(D&&f&&q&&typeof D[key]==='function'&&D[key](f,q))
  const power=clamp(stats.power||0,0,100),full=power>=100
  const steer=+!!pad.right-+!!pad.left
  const drive=test('canDrive'),answer=test('canAnswer'),slip=D&&f&&D.canSlip&&D.canSlip(f)
  const near=test('inPocket')&&!stats.y&&!stats.combo&&!a
  const linked=test('canLink')&&power>=50&&!pad.down
  const rail=test('railReady')&&steer===-stats.face
  const bounce=test('railChase'),drop=test('dropReady')&&pad.down
  const guard=pad.guard&&!stats.techSet&&!(stats.tech>0&&stats.state==='down')
  const rush=stats.state==='dash'&&stats.face*stats.vx>0&&!stats.tapBrake
  const air=stats.state==='jump'||a&&a.m.air&&stats.y>0
  const low=pad.down&&!stats.y&&!guard
  const contact=!!(a&&a.connected&&!a.blocked&&!stats.y)
  const strike=contact&&(a.m.key==='punch'||a.m.key==='kick')
  const chase=contact&&a.m.stroke===3&&stats.link>0
  const hand=info.hand||'拳',accent=info.color||'#ffad63'
  const route=D&&D.routes&&D.routes[stats.id]||{}
  const branch=D&&D.variants&&D.variants[stats.id]
  const skill=stats.seal>0?'封穴':air&&route.air?route.air:rush&&route.rush?route.rush:
    low&&branch?branch.name:info.skill||'技能'
  const readySuper=full&&(test('superPreview')||queued.endOnHit||queued.finish)
  const airThrow=test('inAirPair')
  const punch=answer?(queued.answer?'已接':'追击'):bounce?'追身':a&&a.lifted?'追击':
    guard?(stats.counterWindow>0?'反':airThrow?'空投':'投'):(low?'蹲':chase?'追':near?'近':'')+hand
  const kick=slip?(queued.slip?'已接':'回身'):drop?'空坠':rail?'击壁':linked?(queued.key==='reprise'?'已接':'追击'):
    guard&&!stats.y?'对空':low?'扫腿':chase?'追踢':
    steer===stats.face&&!a&&!stats.y&&!rush&&!stats.combo&&!guard?'中段':'踢'
  const titles={
    guard:stats.canTech?'受身':stats.techSet?'已接':low?'蹲防':guard?'站防':'防',
    evade:stats.canBreak?'拆投':airThrow?'空投':stats.guardLock&&stats.canEvade?'解围':'闪',
    burst:stats.state==='surge'?'前压':drive?'抢攻':stats.canBurst?'震开':'爆气',
    punch,kick,skill,super:stats.seal>0?'封穴':low?'奥义':readySuper&&queued.endOnHit?'待发':'必杀'
  }
  const choices={guard:stats.canTech,evade:stats.canBreak||airThrow,burst:drive||stats.canBurst,
    punch:answer||bounce||rush||stats.canRepel||a&&a.lifted,kick:slip||linked||drop||rail,
    skill:strike&&!stats.seal,super:readySuper}
  for(const key of KEYS){
    const b=pos[key],x=b.x,y=b.y,flash=flashes[key]
    const age=flash?t-flash.t:9999,on=down[key]||age<66,hot=choices[key]
    const superKey=key==='super',special=key==='skill'
    const dim=(key==='burst'&&!stats.burst)||(key==='evade'&&stats.evadeCd>0&&!stats.canBreak&&!airThrow)
    const r=b.r*(on ? .94 : 1)
    const overlap=[f,q].some(v=>v&&Math.abs(v.x-x)<r+86&&(v.y||0)<170)
    c.save()
    if(!on&&!hot&&!wait[key])c.globalAlpha=dim ? .43 : overlap ? .53 : 1
    const rim=on?cream:wait[key]||hot||superKey?gold:special?accent:edge
    const dark=superKey&&full?'rgba(137,28,18,.94)':special?'rgba(33,17,28,.79)':'rgba(23,16,27,.63)'
    const fill=on?'#ffce80':hot?'rgba(136,53,17,.91)':dark
    circle(x,y+2,r+2,'rgba(13,6,19,.27)')
    circle(x,y,r,on?gloss(x,y,r,'#fff9cd','#ffae49'):superKey&&full?gloss(x,y,r,'#fd712d','#9b1c16'):fill)
    ring(x,y,r,hot||on?3.5:2,rim)
    ring(x,y,r-5,1.6,on?'rgba(150,51,12,.41)':'rgba(255,241,218,.22)',-2.95,2.65)
    ring(x,y,r-5,1.6,'rgba(6,5,12,.28)',.1,2.84)
    if(superKey&&!full&&power>0)ring(x,y,r-2,5,accent,-TAU/4,TAU*power/100)
    if(key==='evade'&&stats.evadeCd>0&&!stats.canBreak)
      ring(x,y,r-2,4,cream,-TAU/4,TAU*clamp(1-stats.evadeCd/.77,0,1))
    if(age<178&&age>=0){
      c.save();c.globalAlpha=1-age/178
      ring(x,y,r+3+age*.071,3.5,flash.ok?'#fff6b4':'#ff5935');c.restore()
    }
    const name=titles[key],label=superKey&&!full&&!stats.seal
    const size=name.length===1?Math.round(r*.95):Math.min(label?32:36,Math.floor((r*1.62)/name.length))
    letter(name,x,y+(label?-8:2),size,on?ink:hot?gold:cream,!on)
    if(label)letter(Math.floor(power)+'%',x,y+22,19,on?ink:gold,!on)
    c.restore()
  }
  c.restore()
}

module.exports={createPad,layout}
