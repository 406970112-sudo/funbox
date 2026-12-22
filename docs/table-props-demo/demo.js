'use strict'
const $ = selector => document.querySelector(selector)
const stage = $('#stage'), frame = $('#game'), surface = $('#surface'), notice = $('#notice')
const titles = ['炸金花','德州扑克','五子棋','中国象棋']
const quickDefaults = {
  cards:['heart','hurry','tomato','rose','egg','cheers'],
  board:['tomato','rose','egg','cheers']
}
const favorites = {
  cards:['heart','hurry','slipper','pan','award','egg'],
  board:['salute','fan','seal','scroll']
}
const state={game:0,mode:'quick',target:1,chosen:'',tab:'全部',balance:100,owned:new Set(),log:[],
  reply:null,receipt:null,playing:false,muted:false,auto:true,positions:{},edit:null,previous:'quick'}
const board=()=>state.game>=2
const group=()=>board()?'board':'cards'
const quick=()=>favorites[group()]
const person=()=>playerNames[state.target]
const locked=p=>p.unlock && !state.owned.has(p.id)
const cost=p=>locked(p)?p.unlock:p.price
const pts=n=>n?n+' 积分':'免费'
const fee=p=>locked(p)?p.unlock+' 积分解锁':pts(p.price)
const all=()=>board()?catalog.filter(p=>p.art<56 || (state.reply?.to==='heart'&&p.id==='heart')).sort((a,b)=>(b.tab==='棋局')-(a.tab==='棋局')):catalog
const categories=()=>['全部','免费','友好','搞怪',...(board()?['棋局','牌桌']:['牌桌','棋局'])]
const filtered=tab=>all().filter(p=>tab==='全部'||(tab==='免费'?!cost(p):p.tab===tab))
const recipeFor=id=>recipes.find(r=>r.from===id || (id==='catch'&&r.from==='chicken'))
const seat=n=>frame.contentDocument?.querySelector('[data-prop-seat="'+n+'"]')
const rect=n=>seat(n)?.getBoundingClientRect()
const front=()=>['quick','reply','result'].includes(state.mode)
const selected=()=>props[state.chosen]
const comboTab=()=>state.mode==='all'&&state.tab==='组合技'
let toastTimer, lastSent, hold, consumedClick=0, cooldown=0, reviewing=-1
let openReview=new URLSearchParams(location.search).get('review')
function toast(msg,cls='',ms=1600){
  clearTimeout(toastTimer)
  notice.textContent=msg
  notice.className=cls
  toastTimer=setTimeout(()=>{notice.textContent=''},ms)
}
// 媒体失败后仍可点选。回复、切换和积分模拟均不依赖图片加载。
document.addEventListener('error',e=>{
  const el=e.target
  if(el.tagName!=='IMG')return
  el.closest('.prop-icon')?.classList.add('unavailable')
  el.remove()
},true)
function imageFallback(el){
  const replacement=el.ownerDocument.createElement('view')
  replacement.className=el.className
  if(el.matches('.felt,.h-felt')){
    replacement.style.cssText='border-radius:47%;background:radial-gradient(ellipse,#3287ec,#1746a4);box-shadow:inset 0 0 0 5px #133780'
  }else if(el.dataset.media?.startsWith('avatars/')){
    replacement.style.cssText='display:grid;place-items:center;color:#28447b;background:#e0edff;font-weight:700;border-radius:50%'
    replacement.textContent=playerNames[photos.indexOf(el.dataset.media)]?.[0]||'友'
  }else if(el.classList.contains('card')){
    replacement.style.background='repeating-linear-gradient(45deg,#224896 0 2px,#3263ba 2px 4px)'
  }else return el.remove()
  el.replaceWith(replacement)
  return replacement
}
function changeGame(index){
  cancelMotion()
  reviewing=-1
  Object.assign(state,{game:index,mode:'quick',target:1,tab:'全部',chosen:'',reply:null,receipt:null,positions:{},edit:null,log:[]})
  const page=nativePages[index]
  $('#title').textContent=page.title
  // 独立 viewport 使 rpx、vh、媒体查询完全按手机可用空间计算。
  const compat='body{margin:0;user-select:none;overflow:hidden}page,view,movable-area,movable-view,button{display:block}movable-area{position:relative}button{font-family:inherit}button,[data-prop-seat]:not([data-prop-seat="0"]){cursor:pointer}img{pointer-events:none}img[data-fit=aspectFit]{object-fit:contain}img[data-fit=aspectFill]{object-fit:cover}*{-webkit-tap-highlight-color:transparent}'
  frame.onload=()=>{
    const doc=frame.contentDocument
    // 先建立座位和点击区域，在线图片加载完成后再逐个显示。
    for(const img of [...doc.images]){
      if(img.matches('.felt,.h-felt,.card,[data-media^="avatars/"]')){
        const placeholder=imageFallback(img)
        img.onload=()=>placeholder.replaceWith(img)
      }else img.onerror=()=>imageFallback(img)
      img.src=media(img.dataset.media)
    }
    doc.querySelectorAll('[data-prop-seat]').forEach(el=>{
      const id=Number(el.dataset.propSeat)
      if(!id)return
      el.setAttribute('role','button')
      el.setAttribute('aria-label','与'+playerNames[id]+'互动')
      el.tabIndex=0
      el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choosePlayer(id)}}
    })
    doc.onclick=handleGame
    doc.onkeydown=e=>{if(e.key==='Escape')back()}
    syncGame()
    const start=openReview
    openReview=null
    if(start==='all'){go('all','','全部');review(0)}
    if(start==='combos')watch('all')
  }
  frame.srcdoc='<!doctype html><html lang="zh"><meta charset="utf-8"><style>'+compat+page.css+
    '.prop-focus .h-role{top:65%}.xiangqi .player:first-child .prop-anchor{margin-right:2px}</style><body>'+
    page.content+'</body></html>'
  render()
}
function syncGame(){
  const doc=frame.contentDocument
  if(!doc?.querySelector('page'))return
  doc.querySelector('.dock,.match')?.classList.toggle('prop-open',front())
  doc.querySelectorAll('[data-prop-seat]').forEach(el=>{
    const focus=Number(el.dataset.propSeat)===state.target && state.mode!=='idle'
    el.classList.toggle('prop-focus',focus)
    el.setAttribute('aria-pressed',String(focus))
  })
  if(!board()||!doc.querySelector('.viewport'))return
  const w=frame.clientWidth,h=frame.clientHeight,xq=state.game===3,compact=h<=700,gap=compact?6:8
  const tools=front()?(compact?146:164):(compact?66:74)
  const players=xq?2*(compact?56:70):compact?56:84
  const room=h-10-players-tools-gap*(xq?4:3)
  const width=Math.floor(Math.min(w-(xq?16:8),room/(xq?1.065:1)))
  const vp=doc.querySelector('.viewport')
  Object.assign(vp.style,{width:width+'px',height:Math.round(width*(xq?1.065:1))+'px'})
  if(xq)vp.style.fontSize=width*.064+'px'
  else Object.assign(doc.querySelector('movable-view').style,{width:width+'px',height:width+'px'})
}
function choosePlayer(id){
  if(state.target===id && state.mode==='quick')return go('idle')
  state.target=id
  go('quick')
}
function handleGame(e){
  const el=e.target.closest('[data-prop-seat],button,.h-seat,.seat')
  const hit=el?.closest('[data-prop-seat]')||el?.querySelector('[data-prop-seat]')
  if(hit?.dataset.propSeat>0)return choosePlayer(+hit.dataset.propSeat)
  if(el?.matches('.bar-more,[data-sheet=settings]'))return menu()
  if(el?.matches('.chat-entry,[data-sheet=history],[data-sheet=log]'))return go('history')
  if(el?.matches('.chat-quick-trigger'))return go('quick')
  if(el?.matches('.bar-scores'))return go('scores')
  if(el?.matches('button'))return toast('本稿仅演示好友互动，点头像送道具')
  if(state.mode!=='idle')go('idle')
  else toast('点对手头像，打开互动道具')
}
function btn(action,label,cls='',v='',disabled=false,attrs=''){
  return '<button type="button" data-act="'+action+'" data-v="'+v+'" class="'+cls+'" '+(disabled?'disabled ':'')+attrs+'>'+label+'</button>'
}
function row(content,cls=''){return '<div class="row '+cls+'">'+content+'</div>'}
const closeBtn=()=>btn('close','×','x','',false,'aria-label="收起互动"')
function heading(title,right='',left='返回'){
  return row(btn('back',left,'heading-side', '',false,'style="text-align:left"')+'<span>'+title+'</span>'+
    (right||'<span class="heading-side"></span>'),'heading')
}
const sheet=html=>'<div class="shade"><div class="sheet">'+html+'</div></div>'
const tray=html=>'<div class="tray">'+html+'</div>'
function address(total){
  const photo='<span class="face">'+person()[0]+'<img alt="" class="photo" src="'+media(photos[state.target])+'"></span>'
  const info=photo+'<span class="who">发给 '+person()+'</span><span class="grow">可用 '+state.balance+' 积分</span>'
  return row(info+(total==null?btn('all','全部 ›','link tool')+closeBtn():'<span>'+total+'</span>'),'recipient')
}
function tile(id,kind='cell',act='pick'){
  const p=props[id],small=kind==='pick',chosen=act==='pick'&&state.chosen===id
  const saved=kind==='cell' && act==='pick'&&!chosen&&quick().includes(id)
  const label=small&&locked(p)?'需解锁':fee(p)
  const name=small&&p.name.length>4?({cappuccino:'咖啡',fish:'咸鱼'}[p.id]||p.name.slice(-3)):p.name
  return btn(act,(saved?'<span class="star">★</span>':'')+icon(id)+'<span class="name">'+name+'</span>'+
    '<span class="cost '+(locked(p)?'locked':!p.price?'green':'')+'">'+label+'</span>'+
    (!small&&locked(p)?'<span class="cost locked">'+p.price+' 积分/次</span>':''),
    kind+(chosen?' selected':'')+(!cost(p)?' free':''),id,false,'aria-label="'+p.name+'，'+label+'" aria-pressed="'+chosen+'"')
}
function tabs(current,edit=false){
  return row((edit?categories():[...categories(),'组合技']).map(t=>btn(edit?'editTab':'tab',t,'tab'+(current===t?' on':''),t,false,'aria-pressed="'+(t===current)+'"')).join(''),'categories')
}
function payment(p){
  if(!p)return {label:'请选择道具',detail:'点选试看 · 长按加入常用'}
  const left=state.balance-cost(p)
  if(left<0)return {label:'换免费',detail:'还差 '+(-left)+' 积分'}
  if(locked(p))return {label:(state.mode==='quick'?'查看解锁详情':'只解锁 · '+pts(p.unlock)),detail:'解锁后余 '+left+' 积分 · 发送 '+p.price+' 积分/次'}
  const receipt=state.receipt
  return {label:(receipt?'再送一次':state.reply?'回敬'+person():'发给'+person())+' · '+pts(p.price),
    detail:receipt?(p.price?'扣 '+p.price+'，余 '+state.balance+' 积分':'免费 · 不扣积分'):p.price?state.balance+' → '+left+' 积分':'免费 · 不扣积分'}
}
function quickTray(){
  const p=selected(),pay=payment(p),r=state.receipt
  const foot=p?'<div class="grow"><div class="'+(r?'green':'strong')+' cut">'+(r?'已发给'+person()+(r.count>1?' ×'+r.count:''):p.name)+'</div><div class="cut">'+pay.detail+'</div></div>'+btn('send',pay.label,'primary'):
    '<span>免费直接发，花积分需确认</span>'+btn('combos','组合技 ›','tool link')+btn('edit','编辑常用 ›','tool link')
  return tray(address()+'<div class="picks">'+quick().map(id=>tile(id,'pick')).join('')+'</div>'+row(foot,'foot'))
}
function pair(r){
  return '<span class="pair">'+icon(r.from)+'+'+icon(r.to)+'</span>'
}
function library(){
  const head=heading(state.reply?'回敬道具':'全部互动',btn('edit','编辑常用','link heading-side'))
  if(comboTab()){
    const rows=recipes.map(r=>'<div class="recipe">'+
      btn('watch',pair(r)+'<span><span class="strong">'+r.name+'</span><small>'+props[r.from].name+' + '+props[r.to].name+'</small></span>','grow row',r.id)+
      btn('receive','我来回敬','soft',r.id)+'</div>').join('')
    return sheet(head+address('共 8 组')+tabs(state.tab)+'<div class="catalog combo-list">'+rows+'</div>'+
      '<div class="blurb">点名称试看组合动画，或选「我来回敬」接招</div>'+row(btn('watch','试看全部 8 组','primary','all'),'send'))
  }
  const list=filtered(state.tab),p=selected(),pay=payment(p)
  const saved=quick().includes(p?.id)
  const grid='<div class="catalog '+(list.length<=8?'short':'')+'"><div class="grid">'+list.map(p=>tile(p.id)).join('')+'</div></div>'
  const summary=row((p?'<span class="strong">'+p.name+'</span>':'')+'<span class="detail">'+pay.detail+'</span>','summary')
  const hint=state.reply?'<div class="hint">收到「'+props[state.reply.from].name+'」，回敬「'+props[state.reply.to].name+'」触发'+state.reply.name+'</div>':''
  if(reviewing>=0){
    const nav=btn('review','上一个','soft',reviewing-1,!reviewing)+
      btn('stopReview','停止连播','primary')+btn('review','下一个','soft',reviewing+1,reviewing===list.length-1)
    return sheet(head+address((reviewing+1)+' / '+list.length)+tabs(state.tab)+grid+summary+row(nav,'send review-nav'))
  }
  const count=state.reply?'共 '+list.length+' 个':btn('review','连播 '+list.length+' 个','link tool',0)
  return sheet(head+address(count)+hint+tabs(state.tab)+grid+summary+
    row(btn('preview','<span class="play"></span>试看','soft tool-button','',!p)+
      btn('pin','<span class="save-icon">'+(saved?'★':'☆')+'</span>'+(saved?'已常用':'加常用'),'soft tool-button'+(saved?' saved':''),'',!p||saved)+
      btn('send',pay.label,'primary','',!p),'send'))
}
function replacement(){
  return sheet(heading('替换常用','', '取消')+row(icon(state.chosen)+'<span class="swap-title">把「'+selected().name+'」加入常用</span>','swap')+
    '<div class="desc">常用栏已满，点一个要替换的动作。不会扣积分。</div><div class="slots">'+quick().map(id=>tile(id,'cell','replace')).join('')+'</div>')
}
function editor(){
  const {index,ids,pending,tab,undo}=state.edit
  const slots=Array.from({length:6},(_,i)=>{
    const p=props[ids[i]]
    if(!p)return btn('vacant','＋ 添加','vacant',i)
    return '<div class="slot '+(index===i?'selected':'')+'">'+btn('slot',icon(p.id)+'<div class="name">'+p.name+'</div>','',i)+btn('remove','−','remove',i,false,'aria-label="移除'+p.name+'"')+'</div>'
  }).join('')
  const choices=filtered(tab).filter(p=>!ids.includes(p.id)).map(p=>tile(p.id,'cell'+(pending===p.id?' selected':''),'add')).join('')
  return sheet(heading('编辑常用',btn('save','保存','link heading-side','',!ids.length),'取消')+
    '<div class="hint">'+(board()?'五子棋与象棋':'炸金花与德州')+'共用 · 编辑不扣积分</div>'+
    row(['默认组合','友好互动','趣味互怼','只用免费'].map((label,i)=>btn('preset',label,'preset-option',i)).join(''),'presets')+
    row('我的常用 · '+ids.length+'/6'+btn('undo','↶ 撤销',undo.length?'link':'dim','',!undo.length),'sub')+
    '<div class="slots">'+slots+'</div>'+row('<span class="grow">'+(pending?'点上方要替换的动作':index<0?'拖动排序，或点选后替换':'已选 '+props[ids[index]].name)+'</span>'+
      btn('move','← 前移',index>0?'link':'dim',-1,index<=0)+btn('move','后移 →',index>=0&&index<ids.length-1?'link':'dim',1,index<0||index>=ids.length-1),'arrange')+
    tabs(tab,true)+'<div class="edit-list"><div class="grid">'+choices+'</div>'+(!choices?'<div class="empty">这类道具都已加入常用</div>':'')+'</div>')
}
function menuView(){
  return sheet(heading('体验设置')+'<div class="menu-games">'+titles.map((name,i)=>btn('game',name,i===state.game?'primary':'soft',i)).join('')+'</div>'+
    btn('all','全部互动 <b>›</b>','menu-row')+btn('combos','组合技 <b>8 组 ›</b>','menu-row')+
    btn('history','互动记录 <b>'+state.log.length+' 条 ›</b>','menu-row')+
    btn('auto','模拟好友组合回敬 <b>'+(state.auto?'已开启':'已关闭')+'</b>','menu-row')+
    btn('mute','本局静音 <b>'+(state.muted?'已开启':'已关闭')+'</b>','menu-row')+
    btn('reset','重置试玩 <b>↻</b>','menu-row')+'<div class="hint">交互稿使用模拟对局和积分，不会联系好友或产生消费。</div>')
}
function historyView(){
  const scores=['我　96','小满　95','阿衡　98','栗子　94']
  const history=state.mode==='scores'?scores:state.log
  return sheet(heading(state.mode==='scores'?'战绩':'互动记录')+'<div class="history">'+
    (history.map(text=>'<div>'+text+'</div>').join('')||'<p class="empty">还没有互动记录</p>')+'</div>'+
    row(btn('all','全部互动','soft')+btn('combos','体验组合回敬','primary'),'send'))
}

function replyTray(){
  const r=state.reply,p=props[r.to]
  return tray(row('<b class="grow cut strong">'+person()+' 对你使用了「'+props[r.from].name+'」</b>'+btn('mute','本局静音','tool')+closeBtn(),'reply-head')+
    row(icon(p.id)+'<span class="grow">用'+p.name+'回敬，触发「'+r.name+'」</span>','combo-row')+
    row(btn('counter','换个道具','soft')+btn('counter','回敬'+p.name+' · '+(locked(p)?'需解锁':pts(p.price)),'primary',r.to),'reply-actions'))
}
function resultTray(){
  const r=state.result
  return tray(row('<span class="strong grow">'+(state.playing?'组合中':'组合技')+' · '+r.name+'</span>'+btn('combos','全部组合 ›','link tool')+closeBtn(),'reply-head')+
    row(icon(r.from)+'＋'+icon(r.to)+'<span class="grow">'+(state.playing?state.progress:r.line)+'</span>','combo-row')+
    row(state.playing?btn('combos','结束试看','soft'):btn('watch','再看一次','soft',r.id)+btn('receive','我来回敬','primary',r.id),'reply-actions'))
}
const views={quick:quickTray,all:library,idle:()=>'',edit:editor,replace:replacement,menu:menuView,
  history:historyView,scores:historyView,reply:replyTray,result:resultTray}
function render(){
  stage.innerHTML=views[state.mode]()
  const list=$('.catalog')
  if(list)list.scrollTop=state.positions[state.tab]||0
  syncGame()
}
function remember(){
  const list=$('.catalog')
  if(list)state.positions[state.tab]=list.scrollTop
}
function go(mode,chosen='',tab=state.tab,reply=null){
  reviewing=-1
  const returning=state.mode==='all'&&state.reply===reply
  remember()
  cancelMotion()
  Object.assign(state,{mode,chosen,receipt:null,reply,tab,playing:false})
  render()
  if(mode==='reply'&&reply)combo(reply,state.target,0,{hold:true,resume:returning})
  if(mode==='all'&&chosen)$('.catalog .selected')?.scrollIntoView({block:'nearest'})
}
function menu(){
  if(state.mode==='menu')return back()
  state.previous=state.mode==='all'?'all':'quick'
  go('menu')
}
function back(){
  switch(state.mode){
    case 'idle':return menu()
    case 'menu':return go(state.previous)
    case 'quick':return go('idle')
    case 'result':case 'reply':return go('all','','组合技')
    case 'replace':return go('all',state.chosen)
    case 'edit':return go(state.edit.returnTo)
    case 'all':return state.reply?go('reply','','组合技',state.reply):go('quick')
    default:return go('quick')
  }
}
function pick(id){
  reviewing=-1
  remember()
  cancelMotion()
  state.chosen=id
  state.receipt=null
  if(state.mode==='quick'&&!cost(selected()))return send()
  if(state.mode==='quick'&&locked(selected())){go('all',id,selected().tab);return preview(id)}
  render()
  if(state.mode==='all')preview(id)
}
function review(index){
  const list=filtered(state.tab)
  if(index>=list.length)return go('all',state.chosen)
  remember()
  cancelMotion()
  reviewing=index
  state.chosen=list[index].id
  render()
  $('.catalog .selected')?.scrollIntoView({block:'nearest'})
  preview(state.chosen)
  later(2330,()=>review(index+1))
}
function pin(){
  if(!selected()||quick().includes(state.chosen))return toast('已在常用栏中')
  if(quick().length===6)return go('replace',state.chosen)
  quick().push(state.chosen)
  remember()
  render()
  toast('已加入常用')
}
function editAction(act,v){
  if(act==='edit'){
    state.edit={ids:quick().slice(),index:-1,undo:[],pending:'',tab:'全部',returnTo:state.mode}
    return go('edit')
  }
  const e=state.edit
  const scroll=$('.edit-list')?.scrollTop
  function change(){
    e.undo.push(e.ids.slice())
    e.pending=''
  }
  const n=Number(v)
  switch(act){
    case 'editTab':e.tab=v;break
    case 'vacant':e.index=-1;toast('点下方道具加入常用');break
    case 'save':favorites[group()]=e.ids.slice();go(e.returnTo);toast('常用已保存');return
    case 'undo':if(e.undo.length)e.ids=e.undo.pop();e.index=-1;e.pending='';break
    case 'preset':
      change()
      e.ids=[quickDefaults[group()],['clap','rose','boba','hug','koi','cheers'],
        ['slipper','pan','storm','egg','tomato','glove'],filtered('免费').map(p=>p.id)][n].slice(0,6)
      e.index=-1
      break
    case 'remove':change();e.ids.splice(n,1);e.index=-1;break
    case 'slot':
      if(!e.pending)e.index=e.index===n?-1:n
      else {const id=e.pending;change();e.ids[n]=id;e.index=-1}
      break
    case 'move':
      change()
      e.ids.splice(e.index+n,0,e.ids.splice(e.index,1)[0])
      e.index+=n
      break
    case 'add':
      if(e.index===-1&&e.ids.length===6){e.pending=v;break}
      change()
      if(e.index===-1)e.ids.push(v)
      else e.ids[e.index]=v
      e.index=-1
      break
  }
  render()
  if(act!=='editTab')$('.edit-list').scrollTop=scroll
}
function onAction(act,v){
  switch(act){
    case 'game':state.muted=false;return changeGame(+v)
    case 'close':return go('idle')
    case 'back':return back()
    case 'menu':return menu()
    case 'history':return go('history')
    case 'all':return go('all','',state.tab==='组合技'?'全部':state.tab)
    case 'combos':return go('all','','组合技')
    case 'tab':return go('all','',v,v==='组合技'?null:state.reply)
    case 'pick':return pick(v)
    case 'preview':return preview(state.chosen)
    case 'review':return review(Number(v))
    case 'stopReview':return go('all',state.chosen)
    case 'pin':return pin()
    case 'replace':
      quick()[quick().indexOf(v)]=state.chosen
      go('all',state.chosen);return toast('已替换常用')
    case 'send':return send()
    case 'watch':return watch(v)
    case 'receive':return receive(recipes[+v])
    case 'counter':return go('all',v,v?props[v].tab:'全部',state.reply)
    case 'auto':state.auto=!state.auto;return render()
    case 'mute':
      state.muted=!state.muted
      if(state.mode!=='menu')go('quick')
      render();return toast(state.muted?'已静音，仍保留互动记录':'已恢复互动特效')
    case 'reset':
      state.muted=false;state.auto=true;state.balance=100;state.owned.clear()
      Object.assign(favorites,structuredClone(firstOrder))
      lastSent=null;cooldown=0;changeGame(0);return toast('已重置试玩')
    default:return editAction(act,v)
  }
}
document.addEventListener('click',e=>{
  if(consumedClick>Date.now()){consumedClick=0;return}
  const btn=e.target.closest('button[data-act]')
  if(btn&&!btn.disabled)onAction(btn.dataset.act,btn.dataset.v)
  else if(e.target.classList.contains('shade'))back()
})
let drag=null
function stopHold(){clearTimeout(hold)}
stage.addEventListener('pointerdown',e=>{
  stopHold()
  const slot=e.target.closest('[data-act="slot"]')
  if(slot){
    slot.setPointerCapture(e.pointerId)
    drag={slot:slot.parentElement,x:e.clientX,y:e.clientY,from:+slot.dataset.v}
    return
  }
  const target=e.target.closest('[data-act=pick]')
  if(!target||reviewing>=0)return
  hold=setTimeout(()=>{
    consumedClick=Date.now()+450
    if(state.mode==='quick')editAction('edit')
    else {state.chosen=target.dataset.v;pin()}
  },550)
})
document.addEventListener('pointermove',e=>{
  stopHold()
  if(!drag||!drag.slot.isConnected)return
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y
  if(!drag.moving && Math.hypot(dx,dy)<6)return
  drag.moving=true
  drag.slot.classList.add('moving')
  Object.assign(drag.slot.style,{transform:'translate('+dx+'px,'+dy+'px)',pointerEvents:'none'})
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.slot')
  drag.to=target?+target.firstElementChild.dataset.v:drag.from
  stage.querySelectorAll('.slot').forEach(el=>el.classList.toggle('selected',el===target))
})
function finishDrag(e){
  stopHold()
  const d=drag
  drag=null
  if(!d?.moving||!d.slot.isConnected)return
  consumedClick=Date.now()+150
  if(e.type==='pointerup'&&d.from!==d.to){
    state.edit.index=d.from
    editAction('move',d.to-d.from)
  }else render()
}
document.addEventListener('pointerup',finishDrag)
document.addEventListener('pointercancel',finishDrag)
stage.addEventListener('contextmenu',e=>e.preventDefault())
document.addEventListener('keydown',e=>{if(e.key==='Escape')back()})
new ResizeObserver(syncGame).observe(surface)
const firstOrder=structuredClone(favorites)
changeGame(0)

function showCombo(r,index){
  state.result=r
  state.progress=(index==null?'':(index+1)+' / 8 · ')+props[r.from].name+' ＋ '+props[r.to].name
  state.playing=true
  render()
  combo(r,state.target,0)
  later(2830,()=>{
    if(index!=null && index<7)showCombo(recipes[index+1],index+1)
    else {state.playing=false;render()}
  })
}
function watch(v){
  const all=v==='all'
  state.result=recipes[all?0:+v]
  go('result')
  showCombo(state.result,all?0:null)
}
function receive(r){
  if(state.muted){toast('本局已静音，可在右上角「···」恢复');return}
  go('reply','','组合技',r)
  state.log.unshift(person()+' 对我使用了「'+props[r.from].name+'」')
}
function send(){
  const p=selected()
  if(!p)return
  const target=state.target,now=Date.now()
  if(cost(p)>state.balance)return go('all','','免费',state.reply)
  if(locked(p)){
    if(state.mode==='quick')return go('all',p.id,p.tab)
    remember()
    cancelMotion()
    state.balance-=p.unlock
    state.owned.add(p.id)
    state.log.unshift('解锁「'+p.name+'」 · −'+p.unlock+' 积分')
    render()
    return toast('已解锁「'+p.name+'」，尚未发送')
  }
  if(now<cooldown)return toast('发得太快了，稍等一下')
  cooldown=now+800
  const reply=state.reply
  const r=reply?.to===p.id?reply:null
  const auto=!reply&&!state.muted&&state.auto?recipeFor(p.id):null
  const count=lastSent?.id===p.id&&lastSent.target===target&&now-lastSent.time<3000?lastSent.count+1:1
  lastSent={id:p.id,target,count,time:now}
  state.balance-=p.price
  state.log.unshift('我对'+person()+'使用了「'+p.name+'」 · '+(p.price?'−'+pts(p.price):'免费'))
  go('quick',p.id)
  state.receipt={count}
  render()
  state.progress=''
  const effect=r||auto
  if(!effect)return single(p.id,0,target)
  if(!r)state.log.unshift(person()+' 回敬了「'+props[effect.to].name+'」')
  state.log.unshift('触发组合技「'+effect.name+'」')
  state.progress=(r?'我':person())+' 回敬了'+props[effect.to].name
  if(!state.muted)combo(effect,r?target:0,r?0:target,{resume:!!r})
}
