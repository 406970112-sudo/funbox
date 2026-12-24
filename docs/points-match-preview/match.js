// 固定牌例用于复核界面。仅模拟本机及其他座位的行动，不连接房间服务。
const zjh=modules['table/view'], texas=modules['holdem/view'], bets=modules['table/betting']
const signed=texas.sign, chat=modules['table/chat-choices']
const sample=[
  ['小北','girl-beret',68],['阿南','boy-cap',62],['小满','fox',74],['可乐','girl-braids',56],
  ['木木','boy-glasses',65],['阿橙','bear',68],['西柚','puppy',76],['南风','panda',64]
]
const art=Object.fromEntries(Object.entries({
  card:'card',chip:'chip',chips:'chips',felt:'blue-table',pot:'pot',dealer:'dealer-crown',look:'look-eye',champion:'champion',
  alarm:'turn-alarm',hammer:'turn-hammer',digits:'turn-digits',tools:'voice-tools',icons:'voice-icons',
  chat:'chat',chatShock:'shocked-cat',chatFaces:'chat-faces',chatBluff:'chat-bluff'
}).map(([name,key])=>[name,asset('three-card/'+key+'.png')]))
let holdem=false, host=true, draft, entrants, members, records, hand, spending, poll, ui, view
let pollSequence=0
const favoriteGain=500
let favorite
function resetAccount(){
  favorite={added:false,claimed:false}
}
// 只接收模拟服务端本次确认的增量。迟到的回执留在账户，不能追改结算或加到别桌。
function applyFavoriteReward(gain,seat=members[0]){
  if(favorite.claimed||gain!==favoriteGain)return false
  favorite.claimed=true
  if(seat!==members[0]||ui.mode!=='table'||ui.exited||!hand)return false
  seat.reward=gain
  seat.balance+=gain
  return true
}
function defaults() {
  draft={title:'周末好友局',name:'小北',password:'6628',limit:4,cap:10,betRule:'classic',bigBlind:2,turnSeconds:30}
}
function newUI(mode='table') {
  return {mode,tab:'create',sheet:'',scoreTab:'players',resultPanel:'',propTarget:-1,anonymous:false,matchMode:true,
    propPrefs:{receive:true,keep:true},chatBubbles:{},left:30,expandedRule:0,moreOpen:false,exited:false}
}
function resetMatch(mode='table') {
  entrants=sample.slice(0,draft.limit).map(([name,img,base],id)=>{
    const initial=base+(!id&&favorite.claimed?favoriteGain:0)
    return {id,name:id?name:draft.name,initial,balance:initial,reward:0,presetKey:'avatars/'+img+'.jpg',ready:true}
  })
  members=entrants.slice()
  records=[];spending=[];poll=null;hand=null;ui=newUI(mode)
  if(mode==='lobby'&&!host) members[0].ready=false
  if(mode==='table') deal()
}
// entrants 按固定玩家 ID 保存整场战绩，members 只表示当前一局的座次。
const activePlayers=()=>entrants.filter(p=>!p.exit&&p.balance>0)
function beginPoll(deadline,pending=[host?members.at(-1).id:0]){
  if(!hand||hand.turn>=0||ui.mode!=='table'||records.length>=10||activePlayers().length<2)return
  const yes=activePlayers().filter(p=>!pending.includes(p.id)).map(p=>p.id)
  poll={id:++pollSequence,no:-1,yes,deadline}
  ui.sheet=holdem?'poll':'result'
  ui.resultPanel=''
  return poll
}
function resolvePoll(invite,now,reply){
  if(!invite||poll!==invite||ui.mode!=='table')return
  const remaining=activePlayers()
  const expired=now>=invite.deadline
  if(!expired&&reply==='cancel'){
    poll=null
    ui.sheet='result';ui.left=30
    return 'cancelled'
  }
  if(!expired){
    if(reply==='all'&&host)invite.yes=remaining.map(p=>p.id)
    else if(reply==='yes'&&!host&&!invite.yes.includes(0))invite.yes.push(0)
    if(remaining.some(p=>!invite.yes.includes(p.id)))return
  }
  // 到期与确认可能同时发生。先锁定本次名单，再判断能否开局，最后才收底注。
  poll=null
  for(const p of remaining){
    if(invite.yes.includes(p.id))continue
    p.exit='timeout'
    p.exitHand=records.length
  }
  const exited=!!entrants[0].exit
  const ended=activePlayers().length<2
  if(exited||ended){
    ui={...newUI('final'),anonymous:ui.anonymous,exited,endedByCount:ended}
    return exited?'exited':'finished'
  }
  deal()
  return expired?'reduced':'continued'
}
function deal() {
  if(entrants[0].exit||activePlayers().length<2||poll)return
  poll=null
  members=activePlayers()
  ui={...newUI(),anonymous:ui.anonymous}
  const n=members.length, big=draft.bigBlind
  const players=members.map((p,i)=>({...p,paid:0,streetPaid:0,bonus:0,net:0,handNet:0,award:0,share:0,refund:0,
    totalNet:gameNet(p.id),last:'',out:'',seen:false,eligible:false,
    hole:holdem&&!i?['Ah','Kh']:[]}))
  hand={number:records.length+1,players,turn:0,round:1,level:1,pot:0,events:[],winners:[],street:'preflop',
    board:[],highest:big,dealer:n===2?0:n-3,smallBlind:n===2?0:n-2,bigBlind:n-1}
  if(holdem){
    pay(hand.smallBlind,big/2,'smallBlind')
    pay(hand.bigBlind,big,'bigBlind')
  }else{
    players.forEach((p,i)=>pay(i,1,'ante'))
    log('ante','每人投入 1 分底注')
  }
}
const spent=()=>spending.reduce((sum,x)=>sum+x.cost,0)
// 战绩只加总每局输赢，和收藏奖励、道具收支分开核算。
const playerHistory=id=>records.flatMap(h=>h.players.filter(p=>p.id===id))
const gameNet=id=>playerHistory(id).reduce((sum,p)=>sum+p.net,0)
const available=i=>members[i].balance-(hand?.turn>=0 ? hand.players[i].paid : 0)
function spend(name,cost,target='') {
  if (ui.mode==='final'||members[0].exit||cost<0 || !Number.isInteger(cost) || cost>available(0)) return false
  if (cost>0) spending.push({name,cost,target,number:hand?.number||0})
  members[0].balance-=cost
  return available(0)
}
const unit=()=>holdem?'手':'局'
function log(kind,text,seat=0,extra={}) {
  hand.events.push({kind,text,seat,round:hand.round,pot:hand.pot,street:hand.street,potAfter:hand.pot,...extra})
}
function pay(i,amount,kind) {
  const p=hand.players[i]
  const cost=Math.min(available(i),amount)
  p.paid+=cost;p.streetPaid+=cost;p.net=-p.paid;hand.pot+=cost
  if(holdem){
    p.last=kind
    log(kind,'',i,{paidDelta:cost,to:p.streetPaid})
  }else if(kind!=='ante'){
    p.last=({raise:'加注',call:'跟注',startDuel:'比牌扣分'})[kind]+' '+cost
    log(kind,p.name+' '+(p.seen?'看牌':'闷牌')+p.last+' 分',i,{amount:cost})
    if(hand.round===1&&!p.seen)p.eligible=true
  }
}
function place(price,kind='call') {
  const p=hand.players[0]
  if(holdem) {
    const to=price??hand.highest
    hand.players.forEach((q,i)=>pay(i,Math.max(0,to-q.streetPaid),i?(to===q.streetPaid?'check':'call'):kind))
    const stage=['preflop','flop','turn','river'].indexOf(hand.street)
    if(stage===3)return settleHand(0)
    hand.street=['flop','turn','river'][stage]
    hand.board=['Qh','Jh','4s','9d','Th'].slice(0,stage+3)
    hand.highest=0
    hand.players.forEach(q=>{q.streetPaid=0;q.last=''})
    p.best=[...p.hole,...hand.board.slice(0,2),hand.board.at(-1)]
    p.kind=stage===2?'皇家同花顺':'高牌'
    return
  }
  const cost=price??(p.seen?bets.betView(draft.betRule,draft.cap,hand.level,true).cost:hand.level)
  if(kind==='raise') hand.level=p.seen?(draft.betRule==='classic'?cost/2:hand.level+view.hand.raises.indexOf(cost)+1):cost
  pay(0,cost,kind)
  hand.players.forEach((other,i)=>{if(i&&!other.out)pay(i,hand.level,'call')})
  if(hand.round>=2)return settleHand(0)
  hand.round++
  if(hand.level===bets.betLimits(draft.betRule,draft.cap).blindMax)hand.capRound=1
}
function reveal() {
  const p=hand.players[0]
  p.seen=true;p.cards=[23,24,25];p.kind='顺金'
  log('look',p.name+' 已看牌')
}
function fold() {
  const p=hand.players[0]
  p.folded=true;p.out='弃牌';p.foldStreet=hand.street
  log('fold',p.name+' 弃牌')
  settleHand(1)
}
function settleHand(winner) {
  if(hand.turn<0)return
  hand.winners=[winner]
  hand.turn=-1
  if(holdem){
    hand.board=['Qh','Jh','4s','9d','Th']
    hand.reason='showdown'
  }else{
    hand.reason='比牌结束'
    log('pot',members[winner].name+' 赢得底池 '+hand.pot+' 分',winner)
  }
  const suits=[[23,24,25],[8,21,10],[2,15,30],[3,7,14],[4,17,19],[5,16,39],[6,20,26],[9,27,44]]
  for(const p of hand.players){
    const i=p.id
    p.won=p===hand.players[winner]
    p.award=p.share=p.won?hand.pot:0
    if(holdem){
      p.hole=[['Ah','Kh'],['Qs','Qd'],['Ac','Ad'],['4d','3c'],['8s','8d'],['6s','6h']][i]
      p.kind=['皇家同花顺','三条','一对','一对','一对','一对'][i]
      p.best=p.folded?[]:[...p.hole,'Qh','Jh',i===0?'Th':i===3?'4s':'Th']
    }else{
      p.cards=suits[i]
      p.kind=i===0?'顺金':i===1||i===2||i===4?'对子':'单张'
    }
    p.net=p.share-p.paid
  }
  // 牌例中仅本人有顺金。分池后支付喜钱，余额不足时按实际支付逐笔记录。
  const mine=hand.players[0]
  if(!holdem&&mine.eligible){
    const transfers=[]
    for(const p of hand.players.slice(1)){
      const amount=Math.min(Math.floor(draft.cap/2),entrants[p.id].balance+p.net)
      p.bonus-=amount;mine.bonus+=amount
      transfers.push({name:p.name,amount})
    }
    log('bonus',mine.name+' 获得顺金喜钱，共 +'+mine.bonus+' 分',0,{bonus:'顺金',amount:mine.bonus})
    transfers.forEach(t=>log('transfer',t.name+' → '+mine.name+' · 顺金喜钱 '+t.amount+' 分'))
  }
  for(const p of hand.players){
    p.net+=p.bonus;p.handNet=p.net;p.totalNet+=p.net
    entrants[p.id].balance+=p.net
  }
  records.push(hand)
}
function example(){
  if(holdem){for(let i=0;i<4;i++)place(undefined,i?'check':'call')}
  else{place();reveal();place()}
}
function ranking() {
  const rows=entrants.map(p=>{
    const net=gameNet(p.id)
    const history=playerHistory(p.id)
    const bonus=history.reduce((n,r)=>n+r.bonus,0)
    return {...p,net,totalNet:net,netText:signed(net),mine:!p.id,bonus,bonusText:signed(bonus),baseText:signed(net-bonus),
      count:history.length,splits:0,wins:history.filter(q=>q.won).length,bestNet:Math.max(0,...history.map(q=>q.net))}
  }).sort((a,b)=>b.balance-a.balance||a.id-b.id)
  rows.forEach((p,i)=>{
    p.rank=i&&rows[i-1].balance===p.balance?rows[i-1].rank:i+1
    p.champion=!!records.length && p.rank===1 && !ui.exited
  })
  return rows
}
const titles={
  look:'现在看牌？',manual:'输入房间码',rules:'玩法规则',settings:'对局设置',raise:'加注',propose:'申请全场比牌？',
  result:'本局结果',history:'给分记录',scores:'总战绩',person:'个人战绩',detail:'逐局明细',rate:'总结算'
}
const htitles={...titles,options:'盲注与计时',raise:'加注至',fold:'确认弃牌？',pot:'底池明细',log:'行动记录',best:'我的牌型',
  person:'牌友详情',more:'更多',settings:'牌桌设置',poll:'续局邀请',scores:'本桌战绩',result:'本手结果',records:'逐手记录',detail:'本手明细'}
const rules=[
  ['开局与计时','满 3 人且全员准备后开赛。每人投入 1 分，行动时间 30 秒。'],
  ['牌型大小','豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。QKA 最大顺，A23 最小顺。'],
  ['跟注与加注','积分赛采用整数。经典双倍看牌按闷牌的两倍跟注，档位跟注按对应档位计分。'],
  ['比牌','第二轮起，点「比牌」选择对手。确认后按当前跟注分数扣分，同牌时发起人负。'],
  ['喜钱与结算','首轮先闷跟或闷加一次就保留资格。AAA 每人给封顶的两倍，普通豹子给封顶，顺金给一半并向下取整。即使之后弃牌也能领取，付款以分池后的剩余分为限。'],
  ['续局','房主发起邀请，30 秒内未确认的玩家自动退赛，按已完成的牌局结算。确认继续的玩家满 2 人即可发牌，否则整桌结算。'],
].map(([label,text])=>({label,paragraphs:[text]}))
function data(){
  const match={players:entrants,completed:records.length}
  // 炸金花模板使用座位序号标识投票人，德州扑克模板使用玩家 ID。
  const rematch=poll&&!holdem?{...poll,yes:members.flatMap((p,i)=>poll.yes.includes(p.id)?[i]:[])}:poll
  const room={members,hand,records,rematch,match,me:0,memberId:0,code:'682913',title:draft.title,limit:draft.limit,cap:draft.cap,
    betRule:draft.betRule,completed:records.length,rules:draft}
  if(holdem&&hand?.turn>=0){
    const p=hand.players[0], callBy=hand.highest-p.streetPaid, min=hand.highest+draft.bigBlind, max=Math.min(draft.cap,available(0)+p.streetPaid)
    hand.legal={callBy,shortBy:Math.max(0,callBy-available(0)),fold:true,minRaiseTo:min,maxRaiseTo:max>=min?max:0}
  }else if(holdem&&hand)hand.legal=null
  const d=(holdem?texas:zjh).project(room)
  const h=d.hand, rows=ranking(), personal=rows.find(p=>p.mine)
  if(h&&!holdem){
    h.warnLook=h.canLook&&hand.round===1&&!hand.players[0].eligible
    if(h.result?.awards.length){
      const paid=hand.players.slice(1).map(p=>-p.bonus)
      h.result.awards[0].varied=paid.some(n=>n!==paid[0])
    }
    d.raiseButtons=h.raises
    d.lookLow=h.canLook&&available(0)<h.seenCost
  }
  const playerRows=rows.map(p=>({...p,net:p.netText}))
  const statement={rows:playerRows,mine:playerRows.find(p=>p.mine),played:entrants.length,completed:records.length}
  const timedOut=entrants.filter(p=>p.exit==='timeout')
  const exitSummary=timedOut.map(p=>p.name+'（第 '+p.exitHand+' '+unit()+'后）').join('、')
  const layout=bundle.views[+holdem]
  const betRule=draft.betRule, cap=draft.cap
  const limits=bets.betLimits(betRule,betRule==='classic'&&ui.matchMode?cap-cap%2:cap)
  const fx=h?{kind:'rest',pace:1,hit:0,lag:0,total:hand.pot,finished:h.ended,reveal:h.ended,flights:[],seats:hand.players,
    chips:h.ended?[]:modules['table/chips'].pile(hand.pot,hand.events,hand.events.length-1),winner:h.ended?h.players[hand.winners[0]]?.name:''}:{}
  const choices=chat.quick.slice(0,6).map((p,index)=>({...p,index}))
  const faces=chat.stickers.slice(0,6).map((text,i)=>({text,short:text,sticker:i+1,index:i}))
  const banners=ui.award?[{key:1,animated:true,flare:modules['table/bonus'].bonusEffect(h,ui.award),...ui.award,name:draft.name}]:[]
  return {...d,holdem,host,draft,matchMode:true,match:ui.matchMode?match:null,matchMine:members[0],art,fx,banners,online:true,unit:unit(),
    sheetTitles:holdem?htitles:titles,rules:holdem?draft:rules,capOptions:[10,20,50,100],sizes:holdem?[2,3,4,5,6]:[3,4,5,6,7,8],
    blinds:[2,4,10],seconds:[0,30,60],betRules:bets.betRules,activeRule:bets.ruleFor(betRule),
    draftBets:{...limits,hint:ui.matchMode&&betRule==='classic'?'闷牌按整数加注，看牌跟注是闷牌的 2 倍':bets.ruleFor(betRule).hint},
    matchBalance:members[0].initial,accountName:draft.name,accountInitial:draft.name[0],signedIn:true,avatarUrl:asset(members[0].presetKey),
    matchLeft:Object.fromEntries(members.map((p,i)=>[p.id,available(i)])),exitSummary,
    password:draft.password,formattedCode:'682 913',canInvite:false,canSettle:host&&ui.mode==='table'&&hand?.turn<0&&!poll,
    statement,totals:rows,personal,spentTotal:spent(),spentText:signed(-spent()),deltaText:signed(personal.balance-personal.initial),completed:records.length,
    history:holdem?records.map(r=>texas.describe(r,0)).reverse():[],events:holdem&&hand?texas.eventsOf(hand):[],hints:true,
    final:ui.mode==='final'?statement:null,progress:100*ui.left/30,urgency:'normal',tplReady:true,defaultIntro:layout[0],
    tpl:{layout,sections:Object.fromEntries(layout.map(b=>[b.type,b]))},
    voiceAvailable:true,voice:{count:0,speaking:{}},chatReady:true,chatDockPhrases:choices,chatDockStickers:faces,
    chatUnread:0,chatStickers:chat.stickers,chatAutoClose:true,chatTab:'quick',chatPages:[{items:ui.chatTab==='stickers'?faces:choices,key:1}],
    chatPulse:{unit:unit(),myTurn:!!h?.mine.acting},...ui}
}
