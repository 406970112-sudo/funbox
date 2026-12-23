'use strict'
const $ = s => document.querySelector(s)
const mobile = matchMedia('(max-width:759px)')
const reduce = matchMedia('(prefers-reduced-motion:reduce)')
const {choicesFor,picker,quick,stickers,faceDetails,stickerMotion} = chatChoices
const caption = {demo:'左侧消息',before:'原版等待区',table:'牌桌聊天'}
let scene='demo', screen=0, game='table', role='guest', arrival=0
const art = {...native.art}
const people = native.people
const faces = [...'😂🥰🫣😎🪙👍🍵🤔😱😅🤫🧐🏳😭🔥👑😵🙏⏰😤🍿✋😜😴😏🥳😰🐥↩']
const clean = value => value.trim().length>0 && [...value.trim()].length<=80
const phrase = phraseId => {
  const p=quick.find(item=>item.phraseId===phraseId)
  return {text:p.text,quickSticker:p.sticker,phraseId}
}
const summary = row => row.text || stickers[row.sticker-1]
function drawCode(canvas) {
  const qr = new QRCode(0,QRCode.QRErrorCorrectLevel.M)
  qr.addData('FUNBOX-DEMO-386219-PREVIEW-ONLY')
  qr.make()
  const n=qr.getModuleCount(), cell=10
  canvas.width=canvas.height=(n+6)*cell
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.fillStyle='#16221d'
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+3)*cell,(y+3)*cell,cell,cell)
}
function renderAsset(img,key) {
  img.alt=''
  img.onerror=()=>{
    const el=img.ownerDocument.createElement('view')
    const person=people.find(p=>p.presetKey===key)
    if(person){
      el.className=img.className+' avatar-fallback'
      el.textContent=person.name[0]
    }else if(img.matches('.felt,.h-felt'))el.className='felt felt-fallback'
    else if(img.matches('.card'))el.className='card card-fallback'
    else if(img.closest('.chat-art')){
      const box=img.closest('.chat-art')
      const index=+box.dataset.face
      el.className=index?'art-fallback':'chat-symbol'
      el.textContent=index?faces[index-1]:'•••'
      box.replaceWith(el)
      return
    }else if(img.matches('.config-art')){
      el.className='config-art art-fallback'
      el.style.cssText='color:#2653f5;font-size:24px'
      el.textContent='♠♥'
    }else return img.remove()
    img.replaceWith(el)
  }
  img.src=native.urls[key]
}
// 使用原始聊天模板。文本写入 Text 节点，草稿和昵称不会作为 HTML 解析。
function element(doc,node) {
  if(typeof node!=='object')return doc.createTextNode(String(node??''))
  const a=node.attr||{},tag=node.tag.replace(/^wx-/,'')
  const img=tag==='image'||tag==='fb-asset'
  if(img && a.src==='/assets/icons/keyboard.png'){
    const key=doc.createElement('i')
    key.className='key-icon'
    return key
  }
  const el=doc.createElement(img?'img':tag)
  if(a.class)el.className=a.class.trim()
  if(a.style)el.style.cssText=a.style
  if(a.bindtap||a.catchtap)el.dataset.tap=a.bindtap||a.catchtap
  if(a.bindlongpress)el.dataset.hold=a.bindlongpress
  if(a.disabled)el.disabled=true
  for(const [k,v] of Object.entries(a)){
    if(v==null)continue
    if(k==='id'||k.startsWith('data-'))el.setAttribute(k,v)
    if(k.startsWith('aria'))el.setAttribute(k.replace(/[A-Z]/g,x=>'-'+x.toLowerCase()).replace('aria-role','role'),v)
  }
  if(el.getAttribute('role')==='button')el.tabIndex=0
  if(img){
    el.dataset.fit=a.mode
    renderAsset(el,a.src)
  }
  if(tag==='input'){
    el.placeholder=a.placeholder
    el.value=a.value
    el.maxLength=80
    el.enterKeyHint='send'
    el.setAttribute('aria-label','聊天内容')
  }
  if(tag==='swiper') el.append(element(doc,node.children[a.current||0]))
  else for(const child of node.children||[])el.append(element(doc,child))
  if(el.matches('.chat-art')){
    const x=-(parseFloat(el.style.getPropertyValue('--chat-x'))||0)/100
    const y=-(parseFloat(el.style.getPropertyValue('--chat-y'))||0)/100
    el.dataset.face=img?9:el.matches('.chat-art-bluff')?25+x:el.matches('.chat-art-more')?10+y*5+x:(y*3+x+1)%9
  }
  return el
}
function messageSet(me,table) {
  const others=people.filter(p=>p.i!==me)
  const [a,b,c]=others.map(p=>p.i)
  return table?[
    [b,{text:'第一局就这么热闹'}],[me,phrase(10)],[a,{text:'你这把有好牌吧'}],[c,phrase(9)]
  ]:[
    [a,{text:'人都齐了吗？'}],[me,{text:'齐了，就等栗子准备啦'}],[b,phrase(22)],[c,phrase(32)]
  ]
}
class Phone {
  constructor(section,index) {
    this.section=section
    this.index=index
    this.frame=section.querySelector('iframe')
    this.doc=this.frame.contentDocument
    const doc=this.doc
    doc.open()
    doc.write('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><style></style></head><body></body></html>')
    doc.close()
    const link=doc.createElement('link')
    link.rel='stylesheet'
    link.href=new URL('viewport.css',location.href).href
    link.onload=()=>this.measure()
    doc.head.append(link)
    section.querySelector('.bar button').onclick=()=>this.back()
    this.events()
  }
  find(s){return this.doc.querySelector(s)}
  all(s){return [...this.doc.querySelectorAll(s)]}
  node(tag,cls,text) {
    const el=this.doc.createElement(tag)
    el.className=cls
    if(text!=null)el.textContent=text
    return el
  }
  size() {
    const w=this.frame.clientWidth,h=this.frame.clientHeight
    if(!w||!h)return
    const safe=mobile.matches?'env(safe-area-inset-bottom, 0px)':h>=685?'34px':'0px'
    this.find('style').textContent=native.css.replace(/(-?[\d.]+)rpx/g,(_,n)=>Math.sign(+n)*(Math.floor(Math.abs(n)*w/750)||.5)+'px')
      .replaceAll('env(safe-area-inset-bottom)',safe)
    this.measure()
  }
  init(kind) {
    clearTimeout(this.fadeTimer)
    clearTimeout(this.micTimer)
    clearTimeout(this.closeTimer)
    clearTimeout(this.holdTimer)
    this.kind=kind
    this.table=kind==='table'
    this.me=this.table||role==='host'?0:1
    this.guest=!this.table&&role==='guest'
    this.members=people.map(p=>({...p}))
    this.meData=this.members[this.me]
    this.rows=[]
    this.recent=[]
    this.unread=0
    this.number=0
    this.draft=''
    this.auto=!this.table
    this.lastTab='quick'
    this.detail=0
    this.quickOpen=false
    this.typing=false
    this.listening=false
    this.closing=this.open=false
    this.peek=null
    this.hold=null
    this.focusId=0
    this.skipClick=0
    this.divider=0
    this.away=false
    const data=native.views[game]
    this.section.querySelector('.bar b').textContent=data.title
    this.doc.title=data.title
    this.doc.body.className=kind==='before'?'original':''
    this.doc.body.innerHTML=data[this.table?'table':role]
    this.doc.defaultView.scrollTo(0,0)
    this.base=this.find('.battle')
    this.dock=this.find('.lobby-dock')
    this.board=this.find('.board')
    this.layers=this.node('div','chat-layers')
    const container=this.board||this.base
    container.append(this.layers)
    for(const img of this.all('img[data-src]'))renderAsset(img,img.dataset.src)
    if(this.find('canvas'))drawCode(this.find('canvas'))
    this.size()
    this.menu()
    for(const [seat,payload] of messageSet(this.me,this.table))this.add(seat,payload,true)
    this.unread=2
    if(kind==='demo')this.render()
    else this.show()
  }
  get paired() {
    // 只有双屏新版预览共用同一段对话，原版与牌桌各自保留独立的示例。
    return scene==='demo'?phones[1-this.index]:null
  }
  menu() {
    this.profile={data:{holdem:game==='holdem',chatPulse:{lobby:!this.table}}}
    this.choices=choicesFor(this.profile,this.table?'normal':'lobby')
    this.pick=picker(this.choices,this.lastTab)
  }
  data() {
    const status=this.meData.ready?'3/4 已准备 · 等栗子准备':'2/4 已准备 · 等你准备'
    return {...this.pick,mode:'table',art,me:this.me,members:this.members,self:this.meData,count:4,
      chatPulse:{lobby:!this.table,statusText:this.table?'阿衡 行动中':status,pot:16,unit:game==='table'?'局':'手'},
      left:18,chatRows:this.rows,chatLast:this.number,chatDivider:this.divider,chatUnread:this.unread,
      chatMeta:Object.fromEntries(this.rows.map(m=>[m.id,{canEcho:m.seat!==this.me&&!m.reaction,reaction:m.reaction}])),
      chatPreview:this.preview,chatStickers:stickers,chatStickerDetails:faceDetails,chatDetail:this.detail,
      chatDanmaku:this.kind==='before'?[]:this.recent, chatAway:this.away,chatPeek:this.peek,
      chatOpen:this.open,chatQuickOpen:this.quickOpen,chatAutoClose:this.auto,chatLength:[...this.draft].length,
      chatDraft:this.draft,chatCanSend:clean(this.draft),chatMic:this.listening?'listen':'',
      chatDockPhrases:this.choices.dock,chatDockStickers:this.choices.stickers.slice(0,4),
      chatKeyboard:this.typing?1:0,chatReplyChips:['等我一下','这把稳了','哈哈哈哈'],
      chatMentions:this.members.filter(p=>p.i!==this.me),
      chatRecentTwo:this.rows.slice(-2).map(m=>({id:m.id,name:this.members[m.seat].name,text:summary(m)}))}
  }
  render() {
    const d=this.data(),feed=this.find('.chat-feed'),top=feed?.scrollTop||0
    const panel=this.find('.chat-panel'),dock=this.find('.chat-quick-dock')
    const parts=element(this.doc,chatViews[0](d,{},{}))
    if(!this.table){
      parts.querySelectorAll('.chat-entry,.chat-quick-trigger').forEach(e=>e.remove())
      this.find('.lobby-chat')?.remove()
      if(!this.open)this.dock.prepend(...element(this.doc,chatViews[1](d,{},{})).children)
    }
    if(panel)parts.querySelector('.chat-panel')?.classList.add('still')
    if(dock)parts.querySelector('.chat-quick-dock')?.classList.add('still')
    if(this.typing)parts.querySelector('.chat-panel').style.bottom='0'
    for(const bubble of parts.querySelectorAll('.chat-danmaku-item')){
      const old=this.find('.chat-danmaku-item[data-id="'+bubble.dataset.id+'"]')
      if(old)bubble.replaceWith(old)
    }
    this.layers.replaceChildren(...parts.children)
    if(!this.table){
      for(const el of this.all('.chat-danmaku-item'))el.setAttribute('aria-label',el.getAttribute('aria-label').replace('牌桌聊天','房间聊天'))
    }
    this.doc.body.style.overflow=this.open||this.quickOpen||this.table?'hidden':''
    const history=this.find('.chat-feed')
    if(history){
      history.scrollTop=this.away?top:history.scrollHeight
      if(this.focusId){
        const line=this.find('#msg-'+this.focusId)
        if(line)history.scrollTop=line.offsetTop
        this.focusId=0
      }
      history.onscroll=()=>{
        this.away=history.scrollHeight-history.clientHeight-history.scrollTop>16
        this.latestLink()
      }
    }
    this.measure()
  }
  latestLink() {
    const link=this.find('.chat-latest')
    if(!this.away){link?.remove();return}
    if(link)return
    const b=this.node('button','chat-latest','回到最新 ↓')
    b.dataset.tap='chatLatest'
    this.find('.chat-heading')?.append(b)
  }
  measure() {
    if(!this.base)return
    if(this.dock){
      this.base.style.setProperty('--dock-height',this.dock.offsetHeight+'px')
      this.placeMessages()
    }
    const history=this.find('.chat-feed')
    if(history&&!this.away)history.scrollTop=history.scrollHeight
    const panel=this.find('.chat-panel')
    const label=this.index===0?caption[this.kind]:'新版等待区'
    const extra=panel?this.frame.clientHeight-this.find('.chat-mask').offsetHeight:0
    const height=panel?.offsetHeight||0
    if(mobile.matches&&this.index===screen)markScreen(this)
    this.section.querySelector('.caption strong').textContent=this.kind==='demo'&&this.open?'新版等待区':label
    this.section.querySelector('.caption span').textContent=this.quickOpen?'速发':this.typing?'输入中':
      panel?'距底部 '+(height+extra)+' px':this.find('.chat-danmaku-item')?'点气泡查看 · +1 跟发':'点聊天入口展开'
  }
  // 根据实际座位区和操作区之间的留白确定可见条数。没有留白时借用单行预览的位置。
  placeMessages() {
    const stack=this.find('.chat-danmaku')
    if(!stack||!stack.children.length||!this.frame.clientWidth){
      this.base.classList.remove('in-ticker')
      return
    }
    const space=this.dock.getBoundingClientRect().top-this.find('.lobby-footnote-center').getBoundingClientRect().bottom
    const step=stack.offsetHeight+(this.frame.clientHeight<=610?4:5)
    const fit=Math.max(0,Math.floor((space-7)/step))
    this.base.classList.toggle('in-ticker',!fit)
    if(!fit){
      const ticker=this.find('.lobby-chat-ticker').getBoundingClientRect()
      stack.style.bottom=this.frame.clientHeight-ticker.top-(ticker.height+stack.offsetHeight)/2+'px'
    }else stack.style.removeProperty('bottom')
    const items=[...stack.children]
    items.forEach((el,index)=>el.hidden=index<items.length-Math.max(1,fit))
  }
  show(id=0,compose=false) {
    this.menu()
    this.open=true
    this.all('.lobby-seat-stamp').forEach(stamp=>stamp.remove())
    this.typing=compose
    this.quickOpen=false
    this.focusId=id
    this.away=id>0&&id<this.number
    this.divider=this.unread?this.rows.filter(r=>r.seat!==this.me).at(-this.unread)?.id:0
    this.unread=0
    this.render()
    if(compose)this.focus()
  }
  close() {
    if(!this.open||this.closing)return
    this.stopMic()
    this.doc.activeElement?.blur()
    this.closing=true
    this.find('.chat-panel')?.classList.add('exiting')
    this.find('.chat-mask')?.classList.add('closing')
    this.closeTimer=setTimeout(()=>{
      this.open=this.closing=this.typing=false
      this.peek=null
      this.render()
    },reduce.matches?0:185)
  }
  back() {
    if(this.find('dialog'))this.find('dialog').close()
    else if(this.peek){this.peek=null;this.render()}
    else if(this.quickOpen){this.quickOpen=false;this.render()}
    else if(this.typing){this.typing=false;this.render()}
    else if(this.open)this.close()
    else this.toast('当前为聊天预览')
  }
  add(seat,payload,seed=false) {
    const msg={id:++this.number,seat,text:'',...payload}
    this.rows.push(msg)
    if(this.rows.length>60)this.rows.shift()
    const group=msg.reaction?'':msg.phraseId?'q'+msg.phraseId:msg.sticker?'s'+msg.sticker:''
    const prev=group&&this.recent.find(r=>r.group===group&&(!isFinite(r.until)||Date.now()-r.start<5000))
    const seats=[...new Set([...(prev?.seats||[]),seat])]
    const item={...msg,name:this.members[seat].name,seats,group,canEcho:!msg.reaction&&!seats.includes(this.me),
      start:prev?.start||Date.now(),until:seed?Infinity:Date.now()+6000}
    this.preview=item
    this.recent=this.recent.filter(r=>r!==prev).concat(item).slice(-3)
    if(seed)return
    for(const r of this.recent)if(!isFinite(r.until))r.until=Date.now()+4600
    if(seat!==this.me&&!this.open)this.unread++
    if(seat===this.me)this.away=false
    this.render()
    if(!this.open)this.stamp(msg)
    this.scheduleFade()
  }
  scheduleFade() {
    clearTimeout(this.fadeTimer)
    const until=Math.min(...this.recent.map(r=>r.until))
    if(!isFinite(until))return
    this.fadeTimer=setTimeout(()=>{
      this.recent=this.recent.filter(r=>{
        if(r.until>Date.now()+265)return true
        const el=this.find('.chat-danmaku-item[data-id="'+r.id+'"]')
        el?.classList.add('chat-leaving')
        setTimeout(()=>{el?.remove();this.measure()},270)
        return false
      })
      this.scheduleFade()
    },Math.max(0,until-Date.now()-260))
  }
  stamp(msg) {
    const n=msg.sticker||msg.quickSticker
    if(!n)return
    const target=msg.chatTarget??msg.seat
    const seat=this.all('.lobby-seat-card')[target]
    if(!seat)return
    seat.querySelector('.lobby-seat-stamp')?.remove()
    const el=this.node('view','lobby-seat-stamp')
    const motion=this.node('view','chat-motion chat-motion-'+stickerMotion(n))
    motion.append(this.face(n))
    el.append(motion)
    seat.append(el)
    setTimeout(()=>el.remove(),4400)
  }
  face(n) {
    const d=this.data()
    d.chatPeek={sticker:n,text:stickers[n-1]}
    d.chatQuickOpen=true
    return element(this.doc,chatViews[0](d,{},{})).querySelector('.chat-peek .chat-art,.chat-peek .chat-fallback')
  }
  receive(i) {
    const incoming=this.table?
      [[1,phrase(8)],[2,phrase(10)],[3,{sticker:7}],[2,{text:'这把让我想想'}]]:
      [[3,{text:'我回来了，马上准备'}],[2,phrase(34)],[this.me===0?1:0,phrase(34)],[3,{sticker:2}],[2,phrase(22)]]
    const [seat,msg]=incoming[i%incoming.length]
    const focused=this.doc.activeElement?.matches('input')
    this.add(seat,msg)
    if(focused)this.focus()
  }
  send(payload,source) {
    const typed=source==='typed'
    if(typed){
      if(!clean(this.draft))return
      this.draft=''
      this.typing=false
    }
    if(source==='dock')this.quickOpen=false
    this.stopMic()
    chatChoices.recordUsage(this.profile,payload)
    this.add(this.me,payload)
    this.paired?.add(this.me,payload)
    if(this.auto&&(source==='picker'||(typed&&this.table)))this.close()
  }
  focus() {
    const input=this.find('.chat-input input')
    input?.focus({preventScroll:true})
    input?.setSelectionRange(this.draft.length,this.draft.length)
  }
  edit(value) {
    this.draft=value
    const input=this.find('.chat-input input')
    if(input.value!==value)input.value=value
    this.find('.chat-send').disabled=!clean(value)
    const clear=this.find('.chat-clear-btn')
    if(value&&!clear){
      const b=this.node('button','chat-clear-btn','×')
      b.dataset.tap='clearChatDraft'
      b.setAttribute('aria-label','清空输入')
      input.after(b)
    }else if(!value)clear?.remove()
    const length=[...value].length
    let limit=this.find('.chat-limit')
    if(length<50)return limit?.remove()
    if(!limit){limit=this.node('text','chat-limit');this.find('.chat-mic').before(limit)}
    limit.classList.toggle('chat-limit-warn',length>=65)
    limit.textContent=length+'/80'
  }
  stopMic(){clearTimeout(this.micTimer);this.listening=false}
  voice() {
    if(this.listening){this.stopMic();this.render();return}
    this.listening=true
    this.typing=false
    this.render()
    this.toast('模拟语音转文字，不会录音')
    this.micTimer=setTimeout(()=>{
      this.listening=false
      this.draft=(this.draft+'我准备好了').slice(0,80)
      this.render()
    },1550)
  }
  choose(el,peek=false) {
    const {type,index,fromDock}=el.dataset
    const item=this.choices[type].find(p=>p.index===Number(index))
    if(!item)return
    if(peek){
      this.peek={...item,detail:item.phraseId?'':faceDetails[item.sticker-1]}
      this.render()
    }else this.send(item.phraseId?phrase(item.phraseId):{sticker:item.sticker},fromDock?'dock':'picker')
  }
  fast() {
    this.quickOpen=!this.quickOpen
    if(this.quickOpen)this.menu()
    this.render()
  }
  toast(text) {
    this.find('.tip')?.remove()
    const el=this.node('div','tip',text)
    el.setAttribute('role','status')
    this.doc.body.append(el)
    setTimeout(()=>el.remove(),1700)
  }
  dialog(title,copy,action) {
    const dialog=this.node('dialog','')
    const ok=this.node('button','',action?'确定':'知道了')
    dialog.append(this.node('b','',title),this.node('p','',copy),ok)
    this.doc.body.append(dialog)
    dialog.onclose=()=>dialog.remove()
    dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
    ok.onclick=()=>{if(!action||action()!==false)dialog.close()}
    dialog.showModal()
    return dialog
  }
  roomAction(el) {
    const {tap,key,i,sheet}=el.dataset
    if(tap==='copy'){
      const text=key==='password'?'5218':'386219'
      return navigator.clipboard?.writeText(text).then(()=>this.toast('已复制 '+text),()=>this.toast(text))??this.toast(text)
    }
    if(tap==='qr'||tap==='share'){
      const dlg=this.dialog('房间码 386 219','预览用邀请码，无法进入真实房间')
      const canvas=this.node('canvas','')
      drawCode(canvas)
      dlg.querySelector('b').after(canvas)
      return
    }
    if(tap==='action'&&this.guest){
      const ready=!this.meData.ready
      for(const phone of [this,this.paired].filter(Boolean)){
        phone.meData.ready=ready
        const button=phone.find('.lobby-hero-btn')
        button.textContent=ready?'已准备 · 点击取消':game==='table'?'准备好了':'准备'
        button.classList.toggle('lobby-btn-share-ready',ready)
        button.classList.toggle('lobby-btn-hero',!ready)
        phone.find('.lobby-section-count').textContent=(ready?3:2)+'/4 已准备'
        phone.find('.lobby-seat-self .lobby-seat-status text').textContent=ready?'已准备':'未准备'
        phone.find('.lobby-seat-self .lobby-seat-dot').classList.toggle('unready',!ready)
        if(phone.open)phone.render()
      }
      return
    }
    if(tap==='rename'){
      const input=this.node('input','')
      input.value=this.meData.name
      input.maxLength=8
      const dlg=this.dialog('修改昵称','',()=>{
        if(!input.value.trim())return false
        for(const phone of [this,this.paired].filter(Boolean)){
          phone.meData.name=input.value.trim()
          phone.find('.lobby-seat-self .lobby-seat-name').textContent=phone.meData.name
          phone.render()
        }
      })
      dlg.querySelector('p').append(input)
      input.focus()
      return
    }
    if(tap==='openChatReactions'&&i!=null&&+i!==this.me){
      const to=this.members[+i].name
      const dlg=this.dialog('与'+to+'互动','')
      const row=dlg.querySelector('p')
      row.className='reactions'
      for(const [id,name,body] of [[2,'比心','向'+to+'比了个心'],[7,'递茶','给'+to+'递了杯茶'],[19,'催一下','催了催'+to],[28,'抓鸡','抓到了'+to+'的小鸡']]){
        const btn=this.node('button','',name)
        btn.prepend(this.face(id))
        btn.onclick=()=>{dlg.close();this.send({sticker:id,text:body,chatTarget:+i,reaction:body},'reaction')}
        row.append(btn)
      }
      return
    }
    if(tap==='openMemberPanel')return this.dialog('成员管理',this.members.map(p=>p.name+' · '+(p.ready?'已准备':'未准备')).join('　'))
    if(sheet==='rules'||tap==='openConfigEntry')return this.dialog('玩法规则',game==='table'?'经典双倍，单次封顶 16 分。每回合 30 秒，满 3 人且全员准备可开局。':'盲注 1 / 2，每人每轮封顶 100 分。满 2 人且全员准备可开局。')
    this.toast(this.table?'牌桌仅供聊天对照':'预览仅模拟本地聊天和房间状态')
  }
  tap(el) {
    if(this.closing||el.disabled)return
    const {tap,id,tab,page,category,text,compose}=el.dataset
    switch(tap){
      case 'noop':return
      case 'openTableChat':return this.show(+id||0,!!compose)
      case 'chatBackdrop':case 'dismissChatQuickDock':case 'clearChatPeek':return this.back()
      case 'dismissTableChat':return this.close()
      case 'openChatQuickDock':return this.fast()
      case 'pickChatItem':return this.choose(el)
      case 'toggleChatAutoClose':this.auto=!this.auto;break
      case 'toggleChatDetail':this.detail=this.detail===+id?0:+id;break
      case 'changeChatTab':
        this.pick=picker(this.choices,tab||(this.pick.chatTab?'':this.lastTab))
        this.lastTab=this.pick.chatTab||this.lastTab
        break
      case 'changeChatPage':this.pick.chatPage=+page;break
      case 'changeChatCategory':this.pick=picker(this.choices,this.pick.chatTab,category);break
      case 'toggleChatPin':{
        const {chatTab,chatCategory}=this.pick
        chatChoices.pinChatChoice(this.profile,this.peek.key)
        this.peek=null
        this.menu()
        this.pick=picker(this.choices,chatTab,chatCategory)
        break
      }
      case 'echoChatMessage':{
        const msg=this.rows.find(r=>r.id===+id)
        if(msg)this.send(msg.phraseId?phrase(msg.phraseId):msg.sticker?{sticker:msg.sticker}:{text:msg.text},'echo')
        return
      }
      case 'chatLatest':this.away=false;break
      case 'chatHistoryTap':if(this.typing)this.back();return
      case 'clearChatDraft':this.edit('');return this.focus()
      case 'tapChatMic':return this.voice()
      case 'insertChatChip':{
        const input=this.find('.chat-input input')
        const value=this.draft.slice(0,input.selectionStart)+text+(text.startsWith('@')?' ':'')+this.draft.slice(input.selectionEnd)
        this.edit(value.slice(0,80))
        return this.focus()
      }
      case 'toggleChatKeyboard':
        this.stopMic()
        this.typing=!this.typing
        this.render()
        if(this.typing)this.focus()
        return
      case 'sendChatText':return this.send({text:this.draft.trim()},'typed')
      default:return this.roomAction(el)
    }
    this.render()
  }
  glance(on) {
    if(on===this.base.classList.contains('looking'))return
    this.base.classList.toggle('looking',on)
    if(on){
      this.find('.chat-mask').append(this.node('view','chat-glance-hint','松开返回聊天'))
    }else this.find('.chat-glance-hint')?.remove()
  }
  events() {
    const doc=this.doc
    doc.defaultView.addEventListener('blur',()=>{clearTimeout(this.holdTimer);this.glance(false)})
    doc.addEventListener('scroll',()=>{if(this.dock&&!this.open)this.placeMessages()},{passive:true})
    doc.addEventListener('input',e=>{if(e.target.matches('.chat-input input'))this.edit(e.target.value)})
    doc.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();this.back()}
      if(e.key==='Enter'&&!e.isComposing){
        if(e.target.matches('.chat-input input'))this.send({text:this.draft.trim()},'typed')
        else if(e.target.matches('[role=button]'))e.target.click()
      }
      if(e.target.matches('.chat-glance-btn')&&e.key===' '&&!e.repeat){e.preventDefault();this.glance(true)}
    })
    doc.addEventListener('keyup',e=>{if(e.key===' ')this.glance(false)})
    doc.addEventListener('click',e=>{
      if(e.target.closest('dialog,input,.chat-glance-btn')||Date.now()<this.skipClick)return
      const el=e.target.closest('[data-tap],button')
      if(el)this.tap(el)
    })
    doc.addEventListener('contextmenu',e=>{if(e.target.closest('[data-hold],.chat-glance-btn'))e.preventDefault()})
    doc.addEventListener('pointerdown',e=>{
      if(e.button!==0||e.target.closest('.chat-latest'))return
      const el=e.target.closest('[data-hold],.chat-glance-btn,.chat-info,.chat-page')
      if(!el)return
      el.setPointerCapture(e.pointerId)
      this.hold={el,x:e.clientX,y:e.clientY}
      if(el.matches('.chat-glance-btn'))this.glance(true)
      if(el.dataset.hold)this.holdTimer=setTimeout(()=>{
        this.hold=null
        this.skipClick=Date.now()+360
        if(el.dataset.hold==='peekChatItem')this.choose(el,true)
        else this.fast()
      },480)
    })
    doc.addEventListener('pointermove',e=>{
      if(this.hold&&Math.hypot(e.clientX-this.hold.x,e.clientY-this.hold.y)>12)clearTimeout(this.holdTimer)
    })
    const release=e=>{
      clearTimeout(this.holdTimer)
      if(!this.hold)return
      const {el,x,y}=this.hold
      this.hold=null
      this.glance(false)
      if(e.type!=='pointerup')return
      const dx=e.clientX-x,dy=e.clientY-y
      if(el.closest('.chat-pages')&&Math.abs(dx)>28){
        const max=this.pick.chatPages.length-1
        this.pick.chatPage=Math.max(0,Math.min(max,this.pick.chatPage-Math.sign(dx)))
      }else if(el.matches('.chat-info')&&Math.abs(dy)>30){
        if(dy>0)return this.close()
        this.pick=picker(this.choices,'')
      }else return
      this.skipClick=Date.now()+300
      this.render()
    }
    doc.addEventListener('pointerup',release)
    doc.addEventListener('pointercancel',release)
  }
}
const phones=[...document.querySelectorAll('section')].map((el,i)=>new Phone(el,i))
function markScreen(phone) {
  const kind=phone.kind==='demo'||phone.kind==='new' ? (phone.open?'new':'demo') : phone.kind
  for(const btn of document.querySelectorAll('[data-screen]'))btn.setAttribute('aria-pressed',btn.dataset.screen===kind)
}
function resize() {
  const small=mobile.matches
  const w=small?Math.min(innerWidth,390):390
  const h=small?Math.max(390,Math.min(800,innerHeight-134)):753
  const scale=small?1:Math.min(1,(Math.max(510,innerHeight-68)-82)/(h+46),(innerWidth-92)/(2*w))
  for(const p of phones){
    p.section.style.width=w*scale+'px'
    p.section.style.height=(small?42:46)+(h+(small?0:46))*scale+'px'
    p.section.querySelector('.phone').style.transform='scale('+scale+')'
    p.frame.style.height=h+'px'
    p.section.classList.toggle('active',screen===p.index)
    p.size()
  }
  markScreen(phones[screen])
}
function reset() {
  arrival=0
  if(!mobile.matches)screen=0
  chatChoices.reset()
  for(const el of document.querySelectorAll('[data-scene]'))el.setAttribute('aria-pressed',el.dataset.scene===scene)
  phones[0].init(scene)
  phones[1].init('new')
  resize()
}
$('#game').onchange=e=>{game=e.target.value;reset()}
$('#role').onchange=e=>{role=e.target.value;reset()}
$('#reset').onclick=()=>{
  if(mobile.matches){scene='demo';screen=0}
  reset()
}
$('#receive').onclick=()=>{phones.forEach(p=>p.receive(arrival));arrival++}
for(const el of document.querySelectorAll('[data-scene]'))el.onclick=()=>{scene=el.dataset.scene;reset()}
for(const el of document.querySelectorAll('[data-screen]'))el.onclick=()=>{
  const kind=el.dataset.screen
  if(el.getAttribute('aria-pressed')==='true'&&kind==='new')return
  screen=kind==='new'?1:0
  if(!screen&&scene!==kind){
    scene=kind
    phones[0].init(scene)
    if(scene==='demo')phones[1].init('new')
    for(const btn of document.querySelectorAll('[data-scene]'))btn.setAttribute('aria-pressed',btn.dataset.scene===scene)
  }
  const p=phones[screen]
  if(kind==='demo'&&p.open)p.close()
  else if(kind!=='demo'&&!p.open)p.show()
  resize()
}
$('#logo').style.backgroundImage='url('+native.urls[art.chat]+')'
window.addEventListener('resize',resize)
window.addEventListener('keydown',e=>{if(e.key==='Escape')phones[screen].back()})
reset()
