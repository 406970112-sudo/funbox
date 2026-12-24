const scenes=[
  ['entry','创建房间','M3 10L12 3l9 7v10H3z M9 20v-7h6v7'],
  ['table','首轮看牌','M2 12Q12-3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0'],
  ['props','互动道具','M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C0 8 8-4 12 8C16-4 24 8 12 8'],
  ['favorite','收藏奖励','M12 2.5l3 6.1 6.7 1-4.8 4.7 1.1 6.7-6-3.15L6 21l1.1-6.7-4.8-4.7 6.7-1z'],
  ['result','本局结果','M5 4h14v17l-3-2-4 2-4-2-3 2z M9 9h6 M9 14h4'],
  ['poll','续局确认','M21 12a9 9 0 1 1-9-9h3 M8 12l3 3L21 4'],
  ['final','总结算','M8 20h8M12 16v4M6 4h12v5a6 6 0 0 1-12 0Z M6 6H2q0 6 5 6 M18 6h4q0 6-5 6'],
  ['poster','分享战绩','M5 11v10h14V11 M12 15V2 M7 7l5-5 5 5']
]
const sceneButtons=new Map()
for(const [id,label,path] of scenes){
  const el=document.createElement('button')
  el.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg><span>'+label+'</span>'
  el.onclick=()=>{navigate(id);tools(false)}
  $('nav').append(el)
  sceneButtons.set(id,el)
}
const tools=open=>document.body.classList.toggle('tools',open)
$('#shade').onclick=$('#closeTools').onclick=()=>tools(false)
function chooseScene(){
  if(matchMedia('(max-width:598px)').matches)tools(true)
  else dialog('切换演示场景','左侧可切换牌种、场景和房主或玩家视角。')
}
let rewardTimer, refreshPropBalance
const menu=$('#wxMenu')
function openMenu(){
  $('#rewardReceipt').hidden=true
  $('#wxAdd').setAttribute('aria-pressed',favorite.added)
  $('#wxAdd span').textContent=favorite.added?'从我的小程序中移除':'添加到我的小程序'
  menu.hidden=false
  frame.inert=true
  $('.wx-panel').focus({preventScroll:true})
  updateTools()
}
function hideMenu(){
  menu.hidden=true
  frame.inert=false
}
function cancelMenu(){
  hideMenu()
  updateTools()
  $('#tools').focus({preventScroll:true})
}
$('#tools').onclick=()=>ui.mode==='table'&&hand?openMenu():chooseScene()
$('#wxCancel').onclick=cancelMenu
menu.onclick=e=>{if(e.target===menu)cancelMenu()}
$('#wxScenes').onclick=()=>{cancelMenu();chooseScene()}
$('#wxAdd').onclick=()=>{
  if(menu.hidden)return
  hideMenu()
  favorite.added=!favorite.added
  if(!favorite.added){
    updateTools()
    return toast('已移除，已到账的积分保留')
  }
  const before=available(0)
  // 演示账号在本次会话先检测到未添加。模拟服务端对首次有效添加返回的 gain。
  if(!applyFavoriteReward(favorite.claimed?0:favoriteGain)){
    updateTools()
    return toast('已添加，收藏奖励已领取过')
  }
  inner('toast').hidden=true
  if(ui.propTarget>0)refreshPropBalance?.(available(0))
  if(ui.sheet==='raise'&&holdem)ui.raise=texas.raiseOptions(data().hand,ui.raise.value)
  render()
  $('#rewardCoin').src=asset('points/coin.png')
  $('#rewardGain').textContent='+'+favoriteGain+' 积分'
  $('#rewardBalance').textContent='桌上可用 '+before+' → '+available(0)+' 分'
  $('#rewardReceipt').hidden=false
  clearTimeout(rewardTimer)
  rewardTimer=setTimeout(()=>$('#rewardReceipt').hidden=true,3000)
}
$('#home').onclick=()=>navigate('entry')
$('#back').onclick=goBack
$('#reset').onclick=()=>{resetAccount();defaults();navigate('table',true);tools(false)}
Array.from($('#games').children).forEach((el,i)=>el.onclick=()=>{
  const dest=scene()
  if(holdem!==!!i){holdem=!!i;defaults();navigate(dest,true)}
  tools(false)
})
Array.from($('#roles').children).forEach((el,i)=>el.onclick=()=>{
  if (host===!!i) {
    host=!i
    if(poll&&Date.now()>=poll.deadline)processPoll(poll)
    else if(poll)invite(poll.deadline)
    else if(ui.mode==='entry')navigate('entry')
    else render()
  }
  tools(false)
})
function scene(){
  if(!menu.hidden)return 'favorite'
  if(inner('poster').childElementCount)return 'poster'
  if(ui.mode==='final')return 'final'
  if(ui.propTarget>0)return 'props'
  if(poll)return 'poll'
  if(hand?.turn<0)return 'result'
  if(ui.mode==='entry'||ui.mode==='lobby')return 'entry'
  return 'table'
}
function updateTools() {
  const id=scene()
  const icon=asset('points/'+(holdem?'holdem':'battle-cards')+'.png')
  if ($('#brand').src!==icon) $('#brand').src=icon
  Array.from($('#games').children).forEach((el,i)=>el.setAttribute('aria-pressed',holdem===!!i))
  Array.from($('#roles').children).forEach((el,i)=>el.setAttribute('aria-pressed',host===!i))
  for(const [key,el] of sceneButtons)el.setAttribute('aria-pressed',key===id)
  sceneButtons.get('table').lastChild.textContent=holdem?'牌桌对局':'首轮看牌'
  sceneButtons.get('result').lastChild.textContent='本'+unit()+'结果'
  sceneButtons.get('favorite').lastChild.textContent=favorite.claimed?'收藏奖励 · 已到账':'收藏奖励'
  const tips={
    entry:'按账户余额带入积分。演示牌友已准备，可直接开局。',
    table:holdem?'点头像发送互动道具，跟注后可继续体验翻牌、转牌和河牌。':hand?.players[0].eligible?'已保留喜钱资格。现在看牌或比牌，结算时可查看喜钱明细。':hand?.players[0].seen?'本局已放弃喜钱。继续跟注，查看本局结果。':'直接看牌会放弃喜钱。也可以先闷跟一次，再看牌对比。',
    props:'点道具试发。费用从桌上剩余积分扣除，可切换头像选择其他牌友。',
    favorite:favorite.claimed?'这个账号已领过奖励。移除后再次添加，桌上积分不会重复增加。':'点「添加到我的小程序」。模拟首次收藏成功，500 积分自动加到本桌，当前牌局继续。',
    result:host?'点「发起下一'+unit()+'」邀请牌友，或点「总结算」查看整桌战绩。':'等房主邀请续局，或点下方按钮模拟收到邀请。',
    poll:host?'未确认的玩家到时自动退赛。确认满 2 人继续发牌，否则整桌结算。':'30 秒内未确认将自动退赛，按已完成的牌局结算。关闭面板不会暂停倒计时。',
    final:'牌局净分包含喜钱，互动消费和收藏奖励单列。分享只展示名次和净分。',
    poster:'选择海报主题，切换匿名模式，或将战报保存为高清图片。'
  }
  const previousTimeout=members.length<entrants.length&&hand&&entrants.filter(p=>p.exit==='timeout'&&p.exitHand===hand.number-1)
  if(id==='table'&&previousTimeout?.length)tips.table=previousTimeout.map(p=>p.name).join('、')+' 已超时退赛。第 '+hand.number+' '+unit()+'仅给 '+members.length+' 位已确认的玩家发牌。'
  if(id==='final'&&holdem)tips.final='牌局净分、道具消费和收藏奖励分开核对。分享只展示名次和净分。'
  if(id==='final'&&ui.endedByCount)tips.final='确认继续的玩家不足 2 人，本场已自动结算。'
  if(id==='final'&&members[0].exit==='timeout')tips.final='未在 30 秒内确认续局，已自动退赛。未参与下一'+unit()+'，不会再扣底注或盲注。'
  $('#tip').textContent=tips[id]
  const area=$('#context')
  const state=[id,host,holdem,ui.propTarget,members[0].reward,hand?.number,ui.exited,ui.endedByCount].join('/')
  if(area.dataset.state===state)return
  area.dataset.state=state
  area.replaceChildren()
  function shortcut(text,fn){
    const b=document.createElement('button')
    b.textContent=text
    b.onclick=()=>{fn();tools(false)}
    area.append(b)
  }
  if(members[0].reward&&['table','props','result'].includes(id))shortcut('查看积分明细',ledger)
  if(id==='poll'){
    if(host)shortcut('模拟全员同意',accept)
    shortcut('模拟超时',()=>processPoll(poll,'timeout'))
  }else if(id==='result'&&!host)shortcut('模拟房主邀请',invite)
  else if(id==='table'&&!holdem)shortcut('重试首轮',()=>navigate('table',true))
  else if(id==='props')shortcut('试试只剩 1 分',()=>{
    const target=ui.propTarget
    navigate('table',true)
    members[0].initial=members[0].balance=10
    spend('此前互动',available(0)-1)
    openProps(target)
  })
  else if(id==='final'){
    shortcut('查看积分明细',ledger)
    if(ui.exited||ui.endedByCount)shortcut('重试续局',()=>navigate('poll',true))
  }
  area.hidden=!area.childElementCount
}
let lastMode, lastSheet, awardTimer, voteTimer
function render(){
  view=data()
  const root=routes[+holdem](view,{}, {})
  patch(inner('app'),[root])
  if(view.mode!==lastMode)frame.contentWindow.scrollTo(0,0)
  if(view.sheet!==lastSheet)doc.querySelector('.sheet .body')?.scrollTo(0,0)
  lastMode=view.mode;lastSheet=view.sheet
  doc.body.style.overflow=(view.sheet||view.matchRules||inner('poster').childElementCount)?'hidden':''
  updateTools()
}
function clearPanels(){
  hideMenu()
  $('#rewardReceipt').hidden=true
  clearTimeout(awardTimer);clearInterval(voteTimer)
  for(const id of ['props','poster','dialog'])inner(id).replaceChildren()
  inner('toast').hidden=true
}
function navigate(dest,fresh=false) {
  if(!fresh&&poll&&['poll','result'].includes(dest)){
    hideMenu()
    return openSheet(holdem?'poll':'result')
  }
  if(!fresh&&ui.mode==='final'&&(dest==='poster'||dest==='final')){
    clearPanels()
    render()
    if(dest==='poster')poster()
    return
  }
  if(!fresh&&ui.mode==='final'&&(ui.exited||ui.endedByCount)&&dest!=='entry'){
    return toast('本场已结算，可点「重试续局」重新体验')
  }
  if(dest==='favorite'){
    if(fresh||ui.mode!=='table'||!hand)navigate('table',true)
    return openMenu()
  }
  clearPanels()
  if(dest==='entry'){
    resetMatch('entry')
    ui.tab=host?'create':'join'
  }else if(dest==='table'||dest==='props'){
    if(!fresh&&ui.mode==='lobby')deal()
    else if(fresh||!hand||hand.turn<0||ui.mode!=='table')resetMatch()
    ui.sheet='';ui.moreOpen=false;ui.propTarget=-1
  }else{
    if(!fresh&&ui.mode==='lobby')deal()
    else if(!hand||fresh)resetMatch()
    if(hand.turn>=0){
      const current=data().hand
      if(current.shortBy||current.legal?.shortBy)fold()
      else if(holdem){while(hand.turn>=0)place(undefined,hand.highest?'call':'check')}
      else if(hand.round===1&&!hand.players[0].seen)example()
      else {if(hand.round===1)place();place()}
    }
    poll=null
    const anonymous=ui.anonymous
    ui={...newUI(),anonymous,sheet:'result'}
    if(dest==='poll')return invite()
    if(dest==='final'||dest==='poster'){ui.mode='final';ui.sheet=''}
  }
  render()
  if(dest==='props')openProps(1)
  if(dest==='poster')poster()
}
function openProps(i) {
  if(!i)return ledger()
  if(ui.mode!=='lobby'&&(!hand||hand.turn<0))return toast('开局后可与牌友互动')
  if(ui.duel)return select(i)
  ui.moreOpen=false;ui.chatQuickOpen=false;ui.propTarget=i
  render()
  refreshPropBalance=window.mountProps({doc,root:inner('props'),balance:available(0),target:members[i],holdem,asset,toast,
    onClose:closeProps,onSend:({name,cost})=>{
      if(spend(name,cost,members[i].name)===false){toast('桌上积分不足');return false}
      inner("toast").hidden=true
      render()
      return available(0)
    }})
}
function closeProps(){inner('props').replaceChildren();ui.propTarget=-1;render()}
doc.addEventListener('pointerdown',e=>{
  $('#rewardReceipt').hidden=true
  if(ui.propTarget>=0&&!e.target.closest('#props,[data-prop-seat]'))closeProps()
},true)
function ledger(){
  const p=ranking().find(x=>x.mine)
  const charges=spending.map(x=>(x.number?'第 '+x.number+' '+unit():'开赛前')+' · '+x.name+(x.target?' → '+x.target:'')+'  −'+x.cost).join('\n')
  dialog('我的积分明细','入场 '+p.initial+' 分'+(p.reward?'\n收藏奖励 +'+p.reward+' 分':'')+'\n牌局净分 '+p.netText+' 分'+
    (!holdem?'\n其中喜钱 '+p.bonusText+' 分':'')+'\n互动消耗 '+spent()+' 分'+(charges?'\n'+charges:'')+
    (hand?.turn>=0?'\n本'+unit()+'已投入 '+hand.players[0].paid+' 分':'')+'\n\n当前剩余 '+available(0)+' 积分')
}
function poster(){
  const rows=ranking()
  window.mountPoster({doc,root:inner('poster'),rows,holdem,completed:records.length,title:ui.exited?'离场战绩':draft.title,
    anonymous:ui.anonymous,exited:ui.exited,asset,toast,onClose:hidden=>{ui.anonymous=hidden;inner('poster').replaceChildren();render()}})
  doc.body.style.overflow='hidden'
  updateTools()
}
async function copy(text){
  try{await navigator.clipboard.writeText(text);toast('已复制')}
  catch{dialog('长按或选中复制',text)}
}
function copyStatement(){
  const s=[(ui.anonymous?'好友对战':draft.title)+' · '+(holdem?'德州扑克':'炸金花')+'积分赛 · '+records.length+' '+unit(),ui.exited?'离场时排名':'全桌结算']
  ranking().forEach((p,i)=>s.push('第 '+p.rank+' 名　'+(ui.anonymous?'玩家 '+(i+1):p.name)+'　净分 '+p.netText))
  return copy(s.join('\n'))
}
function goBack(){
  if(inner('dialog').childElementCount)return inner('dialog').replaceChildren()
  if(inner('poster').childElementCount)return doc.querySelector('#poster .poster-close-btn')?.click()
  if(ui.propTarget>=0)return closeProps()
  if(ui.editingField)ui.editingField=''
  else if(ui.matchRules)ui.matchRules=false
  else if(ui.sheet==='detail'||ui.sheet==='person'||ui.sheet==='records')return openSheet('scores')
  else if(ui.sheet||ui.moreOpen||ui.chatOpen||ui.chatQuickOpen)return dismiss()
  else if(ui.mode==='entry')return navigate('table',true)
  else return navigate('entry')
  render()
}
function dismiss(){
  ui.sheet='';ui.moreOpen=false;ui.chatOpen=false;ui.chatQuickOpen=false;ui.resultPanel=''
  render()
}
function openSheet(name,ds={}) {
  if(name==='rate'&&(!host||!(hand?.turn<0)||poll))return toast('仅房主可在局间结算')
  if(name==='rate')return dialog('确认总结算？','已完成 '+records.length+' '+unit()+'，按剩余积分排名。结算后本场结束。','确认结算',()=>finish())
  if(name==='person'&&holdem)ui.person=members[+ds.i]
  if(name==='raise'){
    if(holdem)ui.raise=texas.raiseOptions(view.hand)
    else {ui.price=view.hand.raises[0];Object.assign(ui,bets.raiseSelection(view.hand,ui.price))}
  }
  ui.moreOpen=false
  ui.sheet=name
  ui.resultPanel=''
  render()
}
function finish(exited=false) {
  clearPanels()
  poll=null
  ui={...newUI('final'),exited,anonymous:ui.anonymous}
  render()
}
function invite(deadline=Date.now()+30000) {
  if(!hand||hand.turn>=0||ui.mode!=='table')return
  if(records.length>=10||activePlayers().length<2||!members[0].balance)return finish()
  clearPanels()
  const current=beginPoll(deadline)
  ui.left=Math.max(0,Math.ceil((deadline-Date.now())/1000))
  if(!ui.left)return processPoll(current)
  render()
  voteTimer=setInterval(()=>tickPoll(current),250)
}
function tickPoll(current){
  if(!current||current!==poll)return
  const left=Math.ceil((current.deadline-Date.now())/1000)
  if(left<=0)return processPoll(current)
  if(left!==ui.left){ui.left=left;render()}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tickPoll(poll)})
function processPoll(current,reply){
  if(!current||current!==poll)return
  const now=reply==='timeout'?current.deadline:Date.now()
  const outcome=resolvePoll(current,now,reply)
  if(!outcome)return render()
  clearPanels()
  render()
  if(outcome==='cancelled')return toast('续局邀请已取消')
  if(outcome==='continued')return toast('全员已同意，第 '+hand.number+' '+unit()+'开始')
  if(outcome==='reduced'){
    const names=entrants.filter(p=>p.exit==='timeout'&&p.exitHand===records.length).map(p=>p.name)
    toast(names.join('、')+' 超时，已自动退赛\n'+members.length+' 人继续第 '+hand.number+' '+unit())
  }
}
function accept(){
  processPoll(poll,host?'all':'yes')
}
function leave(){
  const leaving=hand?.turn>=0
  const current=poll
  dialog(poll?'确定不继续吗？':'确认退赛？',(leaving?'本'+unit()+'将弃牌，结算后自动离场。':'将按已完成的牌局和互动消费结算。')+'退出后无法重新加入本场。','确认退出',()=>{
    if(current!==poll)return
    if(current&&Date.now()>=current.deadline)return processPoll(current)
    if(leaving)fold()
    finish(true)
  },true,poll?'返回邀请':'取消')
}
function result() {
  ui.award=null
  if(records.length>=10||activePlayers().length<2||!members[0].balance)return finish()
  ui.sheet='result';render()
}
function played() {
  ui.duel=null;ui.sheet='';ui.left=30;ui.moreOpen=false;ui.lookFlash=null
  if(hand.turn>=0)return render()
  const reward=hand.events.find(e=>e.kind==='bonus')
  if(reward&&hand.players.slice(1).every(p=>p.bonus===hand.players[1].bonus)){
    ui.award=reward
    render()
    awardTimer=setTimeout(result,2450)
  }else result()
}
function select(i){
  if(!view.hand.canCompare)return i?openProps(i):toast('第二轮起可以比牌')
  ui.duel=i?{target:i,name:members[i].name}:{target:-1}
  render()
}
function action(name){
  switch(name){
    case 'look':
      if(view.hand.warnLook||view.lookLow)return openSheet('look')
      return act('confirmLook')
    case 'call':case 'check': place(undefined,name);return played()
    case 'fold':fold();return played()
    case 'rematch':return invite()
    case 'cancelRematch':return processPoll(poll,'cancel')
    case 'propose':return dialog('申请全场比牌','模拟在局玩家全部同意，立即开牌。','开始比牌',()=>{settleHand(0);played()})
    case 'start':case 'ready':return act('startRoom')
    case 'leave':return hand?leave():navigate('entry')
    default:return toast('当前为本地模拟牌局')
  }
}
function editField(field) {
  const hints={cap:'请输入 2～999 的整数',title:'请输入房间名',name:'请输入昵称',password:'请输入 4～6 位数字'}
  ui.editingField=field
  ui.roomEditor={keyboard:0,label:{cap:'自定义封顶',name:'我的昵称',title:'房间名称',password:'房间密码'}[field],
    value:String(draft[field]),type:['cap','password'].includes(field)?'number':'text',
    length:field==='cap'?3:field==='password'?6:12,hint:hints[field]}
  render()
}
function act(name,d={},el){
  switch(name){
    case 'open':return openSheet(d.sheet,d)
    case 'action':return action(d.action)
    case 'danger':return d.action==='fold'?openSheet('fold'):action(d.action)
    case 'dismiss':case 'dismissTableChat':case 'chatBackdrop':case 'dismissChatQuickDock':return dismiss()
    case 'toggleMore':ui.moreOpen=!ui.moreOpen;break
    case 'openChatReactions':return openProps(+d.i)
    case 'loginProps':case 'openMatchWallet':return ledger()
    case 'confirmLook':
      reveal();ui.sheet='';ui.lookFlash={mine:true};render()
      setTimeout(()=>{if(ui.lookFlash){ui.lookFlash=null;render()}},700);return
    case 'confirmFold':return action('fold')
    case 'pick':Object.assign(ui,bets.raiseSelection(view.hand,+d.n));break
    case 'customRaise':
      if(holdem)ui.raise=texas.raiseOptions(view.hand,el.value)
      else{ui.customPrice=el.value;Object.assign(ui,bets.raiseSelection(view.hand,+el.value))}
      break
    case 'pickRaise':ui.raise=texas.raiseOptions(view.hand,d.n||(+ui.raise.value+Number(d.step)));break
    case 'confirmRaise':place(holdem?Number(ui.raise.value):ui.price,'raise');return played()
    case 'selectOpponent':return select(+d.n||0)
    case 'cancelCompare':ui.duel=null;break
    case 'compare':
      pay(0,view.hand.cost,'startDuel')
      log('duel',draft.name+' 胜，'+ui.duel.name+' 出局')
      hand.players[ui.duel.target].out='比牌出局'
      settleHand(0);return played()
    case 'skipBonus':clearTimeout(awardTimer);return result()
    case 'toggleResult':ui.resultPanel=ui.resultPanel===d.panel?'':d.panel;break
    case 'scoreTab':ui.scoreTab=d.tab;break
    case 'player':
      ui.person=ranking().find(p=>p.id===+d.id)
      ui.details=records.flatMap(h=>h.players.filter(p=>p.id===+d.id).map(p=>({...zjh.score(p),number:h.number})))
      return openSheet('person')
    case 'detail':case 'openDetail':{
      const r=records[Number(d.n)-1]
      ui.detail=holdem?texas.describe(r,0):{...zjh.roundDetail(r),events:r.events}
      return openSheet('detail')
    }
    case 'records':case 'backToHistory':return openSheet(holdem?'records':'scores')
    case 'goBack':return goBack()
    case 'respond':return d.reply==='yes'||d.yes==='true'?accept():leave()
    case 'poster':return poster()
    case 'copyStatement':return copyStatement()
    case 'copy':return copy(d.key==='password'?draft.password:'682913')
    case 'ledger':return ledger()
    case 'preference':ui[d.key]=el.checked;break
    case 'propSetting':if(d.prop==='muted')ui.propMuted=el.checked;else ui.propPrefs[d.prop]=el.checked;break
    case 'leaveMatch':return leave()
    case 'goHome':case 'cancelRoom':case 'openConfigEntry':return navigate('entry')
    case 'again':host=true;return navigate('entry')
    case 'openMatchRules':ui.sheet='';ui.moreOpen=false;ui.matchRules=true;break
    case 'closeMatchRules':ui.matchRules=false;break
    case 'toggleRule':ui.expandedRule=ui.expandedRule===+d.index?-1:+d.index;break
    case 'selectMatch':ui.matchMode=d.mode==='points';break
    case 'switchMode':ui.tab=d.mode;host=d.mode==='create';break
    case 'beginInlineEdit':return editField(d.field)
    case 'endInlineEdit':ui.editingField='';break
    case 'editCreateValue':ui.roomEditor.value=el.value;return
    case 'saveCreateValue':{
      const f=ui.editingField, v=ui.roomEditor.value.trim()
      if(!v||(f==='cap'&&(!/^\d+$/.test(v)||+v<2||+v>999))||(f==='password'&&!/^\d{4,6}$/.test(v)))return toast(ui.roomEditor.hint)
      draft[f]=f==='cap'?+v:v
      if(f==='cap')ui.customCap=true
      ui.editingField=''
      break
    }
    case 'chooseBetRule':draft.betRule=d.rule;break
    case 'chooseCap':draft.cap=+d.n;ui.customCap=false;break
    case 'chooseLimit':draft.limit=+d.n;break
    case 'choose':draft[d.key]=+d.n;break
    case 'create':
      if(!ui.matchMode)return dialog('普通场','普通场只记录输赢，不结算账户积分。本稿演示积分赛。','切换积分赛',()=>{ui.matchMode=true;render()})
      host=true;resetMatch('lobby');break
    case 'scan':case 'manual':case 'join':host=false;resetMatch('lobby');break
    case 'edit':draft[d.key]=el.value;return
    case 'startRoom':
      if(available(0)<1)return toast('桌上积分已用完，请离场结算')
      deal();break
    case 'openMemberPanel':return dialog('牌局成员',members.map(p=>p.name+'　已准备').join('\n'))
    case 'openTableChat':ui.chatOpen=true;ui.chatQuickOpen=false;break
    case 'openChatQuickDock':ui.chatQuickOpen=!ui.chatQuickOpen;break
    case 'changeChatTab':ui.chatTab=d.tab||'quick';break
    case 'editChat':ui.chatDraft=el.value;ui.chatCanSend=!!el.value;break
    case 'pickChatItem':case 'sendChatText':
      ui.chatBubbles={0:{text:name==='sendChatText'?ui.chatDraft:d.type==='quick'?chat.quick[+d.index].text:'',sticker:d.type==='stickers'?+d.sticker:0,side:'right',slot:0}}
      ui.chatDraft='';ui.chatCanSend=false
      setTimeout(()=>{ui.chatBubbles={};render()},2400);return dismiss()
    case 'voiceMain':case 'enterVoice':return toast('预览不会连接语音房间')
    case 'togglePeek':ui.peekEnabled=el.checked;break
    default:return toast('本稿仅模拟积分赛相关流程')
  }
  render()
}
window.addEventListener('keydown',e=>{if(e.key==='Escape')menu.hidden?tools(false):cancelMenu()})
doc.addEventListener('keydown',e=>{if(e.key==='Escape')goBack()})
resetAccount()
function start(){
  const [game,dest,role]=location.hash.slice(1).split('/')
  holdem=game==='holdem';host=role!=='guest'
  defaults()
  navigate(sceneButtons.has(dest)?dest:'table',true)
}
window.addEventListener('hashchange',start)
start()
