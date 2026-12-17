const $ = selector => document.querySelector(selector)
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`
const asset = '../../miniprogram/assets/'
const coin = '<img class="coin" src="art/coin.webp" alt="">'
const themes = holidayCatalog.map(([id,name,desc,tint,bg]) => ({
  id,name,desc,tint,bg,src:asset+'festivals/'+(id==='new-year'?'present':id)+'.png',points:10,cash:.1,term:'永久'
}))
const roles = roleCatalog.map(([id,name,sub,bg,tint])=>({
  id,name,desc:'鬼灭之刃 · '+sub,tint,bg,src:asset+'roles/'+id.slice(5)+'.jpg',points:50,role:true,term:'永久'
}))
const products = [...themes,...roles]
const samples = ['meetup','notebook'].map((id,i)=>({src:asset+'illustrations/'+id+'-entry.png',entry:i?'笔记本':'我的组局'}))
const find = id => products.find(p => p.id === id)
const rewards = [10,10,10,10,10,10,30]
const dialog = $('dialog')
const compact = () => document.documentElement.clientWidth < 980
const dateLabel = offset => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n => String(n).padStart(2,'0')).join('-')
}
function initial() {
  return {
    balance:40, days:4, signed:false, owned:[], current:null, method:'points', selected:themes[0],
    history:[-1,-2,-3,-4].map(offset => ({name:'每日签到奖励',delta:10,date:dateLabel(offset)})),
    page:'points', returnAfterSign:false, preview:false
  }
}
let state = initial()
function fit() {
  const zoom = document.documentElement.clientWidth <= 460 ? document.documentElement.clientWidth / 390 : compact() ?
    Math.min(1.15,(document.documentElement.clientWidth-20)/398,Math.max(.9,innerHeight/858)) :
    Math.min(1.25,(document.documentElement.clientWidth-42)/1234,Math.max(.84,innerHeight/866))
  $('#board').style.zoom = zoom
}
window.addEventListener('resize',fit)
fit()

function bar(title,back) {
  return `<div class="status" aria-hidden="true">9:41${icon('signal')}</div>
    <nav><button class="back" data-act="${back}" aria-label="返回">${icon('prev')}</button>${title}
      <div class="capsule"><button data-act="guide" aria-label="更多"><span class="dots"></span></button><i></i>
        <button data-act="profile" aria-label="回到我的"><span class="ring"></span></button></div>
    </nav>`
}
function records(limit) {
  return state.history.slice(0,limit).map(r => `<div class="record">
    <span class="stamp ${r.delta<0?'minus':''}">${r.delta<0?'<img src="art/bags.webp" alt="">':icon('cal')}</span>
    <div class="grow"><b>${r.name}</b><small>${r.date} 09:41</small></div>
    <strong class="${r.delta>0?'blue':''}">${r.delta>0?'+':''}${r.delta}</strong></div>`).join('')
}
function center() {
  const {days,signed,balance} = state
  const today = signed ? days-1 : days
  return bar('积分中心','profile')+`
    <div class="hero">
      <img src="art/box.webp" alt="">
      <button class="line" data-act="rules" aria-label="可用积分与签到规则">可用积分 ${icon('help')}</button>
      <div class="balance">${balance}${coin}</div>
      <button class="link" data-act="history">积分明细${icon('next')}</button>
    </div>
    <section class="checkin">
      <div class="row"><h2>每日签到</h2><span>本轮已签 <b class="blue">${days}</b> 天</span></div>
      <div class="days">${rewards.map((reward,i) => `<div class="day ${i<days?'done':''} ${i===today?'today':''}">
        <b>${i<days?icon('check')+'<span hidden>已签</span>':(i===6?'<img src="art/gift.webp" alt="">':coin)+'+'+reward}</b>
        ${i===today?'今天':`第${i+1}天`}</div>`).join('')}</div>
      <button class="cta" data-act="sign" ${signed?'disabled':''}>${signed?'今日已签到 · 明天再来':`立即签到 +${rewards[today]} 积分`}</button>
    </section>
    <button class="entry" data-act="store"><img src="art/bags.webp" alt=""><div class="grow">
      <strong>权益商城</strong><small>兑换主题和高级功能</small></div>${icon('next')}</button>
    <section class="recent"><h3>最近明细</h3>${records(2)}</section>`
}
function art(p,cls) {
  return `<img class="${cls} ${p.role?'role':p.bg?'holiday':''}" style="--sky:${p.bg||"white"};--bg:${p.role?p.bg:p.tint||'white'}" src="${p.src}" alt="">`
}
const owns = p => state.owned.some(o => o.id===p.id)
function store() {
  const tool = state.tools
  return bar('权益商城','points')+`
    <div class="wallet"><button class="line" data-act="points">${coin}<b>${state.balance}</b>积分</button>
      <button data-act="owned">我的权益${icon('next')}</button></div>
    <div class="tabs">${['外观主题','高级功能'].map((name,i) => `<button data-act="category" data-id="${i}" class="${!!i===!!tool?'on':''}" aria-pressed="${!!i===!!tool}">${name}</button>`).join('')}</div>
    ${tool?'<div class="soon"><img src="art/bags.webp" alt="">高级功能即将开放</div>':
      '<div class="filters"><button data-act="category" data-id="0">节日主题</button><button data-act="category" data-id="2">鬼灭之刃</button></div>'}
    <section class="grid">${(tool?[]:state.selected.role?roles:themes).map(p => `
      <button class="product" data-act="product" data-id="${p.id}" aria-pressed="${p===state.selected}">
        ${art(p,'art')}<div class="info"><h3>${p.name}</h3><small>${p.term}</small>
        <div class="price">${owns(p)?`<b>${p.id===state.current?'使用中':'已拥有'}</b>`:
          `${coin}<b>${p.points} 积分</b>${p.cash?' 或 ¥0.10':''}`}</div></div>
      </button>`).join('')}</section>`
}
function checkout(p) {
  const usePoints = !p.cash || state.method==='points'
  const gap = p.points-state.balance
  let hint = `兑换后剩余 ${-gap} 积分`
  let button = '确认兑换', action = 'confirm'
  if (!usePoints) {
    hint = '模拟支付，不会扣款或消耗积分'
    button = `微信支付 ¥${p.cash.toFixed(2)}`
  } else if (gap>0) {
    hint = `还差 ${gap} 积分${state.signed?'，明天可领 10 积分':`<button class="link" data-act="earn">去签到${icon('next')}</button>`}`
    button = state.signed?'查看签到进度':'去签到攒积分'
    action = 'earn'
  }
  return `<h3>解锁方式</h3>
    <button class="option" data-act="method" data-id="points" aria-pressed="${usePoints}">
      ${coin}<span class="grow">积分兑换</span><strong>${p.points} 积分</strong></button>
    ${p.cash?`<button class="option" data-act="method" data-id="cash" aria-pressed="${!usePoints}">
      <img class="wechat" src="${asset}icons/wechat.png" alt=""><span class="grow">微信支付</span><strong>¥${p.cash.toFixed(2)}</strong></button>`:'<p class=desc>本主题仅支持积分兑换</p>'}
    <div class="hint">${hint}</div><button class="cta" data-act="${action}">${button}</button>`
}
function entitlement(p) {
  const active = state.current===p.id
  return `<div class="owned"><h3>${active?'正在使用':'已永久解锁'}</h3>
    <p>${'可在「我的 → 外观主题」随时切换。'}</p></div>
    <button class="cta" data-act="${active?'default':'apply'}">${active?'恢复默认主题':'使用主题'}</button>
    <button class="link more" data-act="owned">我的权益${icon('next')}</button>`
}
function detail() {
  const p = state.selected
  $('#detail').classList.toggle('dark',true)
  if (state.tools) return bar('高级功能','store')+'<div class="soon"><img src="art/bags.webp" alt="">敬请期待</div>'
  if (state.preview) return preview(p)
  return art(p,'cover')+bar('','store')+`<section class="sheet">
    <div class="row"><h2>${p.name}<span class="tag">${p.term}</span></h2>
    <button class="link" data-act="${'preview'}">${icon('eye')}${'预览'}</button></div>
    <p class="desc">${p.desc}</p>${owns(p)?entitlement(p):checkout(p)}</section>`
}
function preview(p) {
  return art(p,'cover')+bar('','exitPreview')+`<section class="sample" style="--accent:${p.tint}">
    <div class="sampleHome">
      <h2><img src="${asset}icons/funbox-logo.png" alt="">你的功能盒</h2>
      <h3>开一局</h3>
      <div class="row"><b>麻将记分</b><b>炸金花</b><b>通用记分</b></div>
      <h3>发现更多</h3>
      ${samples.map(p=>`<div class="record">${art(p,'thumb')}<b>${p.entry}</b></div>`).join('')}
    </div>
    <div class="row"><strong>${p.name} · 首页预览</strong><button class="link" data-act="exitPreview">退出预览</button></div>
    <button class="cta" data-act="${!owns(p)?'exitPreview':state.current===p.id?'exitPreview':'apply'}">${!owns(p)?'查看解锁方式':state.current===p.id?'完成':'使用主题'}</button>
    </section>`
}
function render() {
  $('#points').innerHTML = center()
  const scroll = $('#store .grid')?.scrollTop||0
  $('#store').innerHTML = store()
  $('#store .grid').scrollTop=scroll
  $('#detail').innerHTML = detail()
  document.querySelectorAll('article').forEach(el=>el.classList.toggle('active',state.page===el.id))
}
function navigate(page) {
  state.page=page
  state.preview=false
  render()
  if(compact()) window.scrollTo(0,0)
  else {
    const el = $('#'+page)
    el.classList.remove('flash')
    void el.offsetWidth
    el.classList.add('flash')
  }
}
let timer
function toast(message) {
  clearTimeout(timer)
  $('#toast').textContent=message
  timer=setTimeout(()=>$('#toast').textContent='',2100)
}
function modal(title,body) {
  $('#toast').textContent=''
  dialog.innerHTML=`<div class="row"><h2 id="dialogTitle">${title}</h2><button class="close" data-act="close" aria-label="关闭">${icon('close')}</button></div>${body}`
  if(!dialog.open) dialog.showModal()
  dialog.scrollTop=0
}
function showOwned() {
  modal('我的权益',state.owned.length ? state.owned.map(o=>{
    const p=find(o.id)
    return `<button class="record" style="width:100%" data-act="product" data-id="${p.id}">${art(p,'thumb')}
      <div class="grow"><b>${p.name}</b><small>${o.method==='cash'?'微信购买':'积分兑换'} · ${'永久'}</small></div>
      <span class="link">${p.id===state.current?'使用中':'查看'}${icon('next')}</span></button>`
  }).join('') : '<p>还没有已解锁的权益。兑换或购买后，可在这里查看使用期限和切换主题。</p><button class="cta" data-act="store">逛逛商城</button>')
}
function confirmOrder(p) {
  const pay = !!p.cash && state.method==='cash'
  modal(pay?'确认模拟支付':'确认兑换',`<div class="record">${art(p,'thumb')}<div class="grow"><b>${p.name}</b><small>${'永久使用权'}</small></div>
    <strong>${pay?'¥'+p.cash.toFixed(2):p.points+' 积分'}</strong></div>
    <p>${pay?'演示微信支付流程，不会真实扣款，积分余额不变。':`当前 ${state.balance} 积分，兑换后剩余 ${state.balance-p.points} 积分。`}</p>
    <div class="actions"><button class="cta secondary" data-act="close">取消</button>
    <button class="cta" data-act="finish">${pay?'模拟支付':'确认扣除 '+p.points+' 积分'}</button></div>`)
}
function finish(p) {
  const pay = !!p.cash && state.method==='cash'
  if(owns(p)||(!pay && state.balance<p.points)) return
  if(!pay) {
    state.balance-=p.points
    state.history.unshift({name:'兑换 · '+p.name,date:dateLabel(0),delta:-p.points})
  }
  state.owned.unshift({id:p.id,method:state.method})
  render()
  modal(pay?'模拟支付成功':'兑换成功',`<div class="record">${art(p,'thumb')}<div class="grow"><b>${p.name}</b>
    <small>${'已永久解锁'}</small></div></div>
    <p>${pay?'未实际扣款，积分余额不变。':'剩余 '+state.balance+' 积分。'}已加入「我的权益」。</p>
    <div class="actions"><button class="cta secondary" data-act="owned">我的权益</button>
    <button class="cta" data-act="${'apply'}">${'立即使用'}</button></div>`)
}
const rules = `<h3>累计 7 天，最多领 90 积分</h3>
  <p>每天可签到一次，前 6 次各领 10 积分，第 7 次领 30 积分。漏签保留进度，完成一轮后次日开启新一轮。</p>
  <h3>积分能换什么</h3><p>积分长期有效，可兑换外观主题，不能转让、提现，也不会影响牌局记分。积分和微信支付二选一。</p>`
function guide() {
  modal('签到与积分 · 设计说明',`<h3>从「我的」进入积分中心</h3>
    <p>点积分中心的返回键可查看入口。桌面三屏联动，手机按页面逐步操作。试试先签到，再兑换「鬼灭之刃」。</p>
    ${rules}<h3>先看效果，再决定是否解锁</h3>
    <p>主题可免费预览，解锁后永久使用。节日主题每款 10 积分或 0.10 元，鬼灭之刃每款限 50 积分兑换。高级功能暂未开放。已拥有的权益不重复收费。</p>
    <h3>原型体验</h3><p>价格、奖励和商品均为示例。支付仅模拟，刷新或重置将清空本次体验。</p>
    <button class="cta" data-act="close">知道了</button>`)
}
function profile() {
  modal('我的',`<div class="record"><img class="thumb" src="${asset}icons/funbox-logo.png" alt=""><div><b>功能盒体验用户</b><small>已登录</small></div></div>
    <button class="entry" data-act="points">${coin}<div class="grow"><strong>积分中心</strong><small>可用积分 ${state.balance}</small></div>
    <b class="blue">${state.signed?'已签到':'签到 +10'}</b>${icon('next')}</button>
    <button class="record full" data-act="owned"><b class="grow">我的权益</b>${icon('next')}</button>
    <button class="record full" data-act="themes"><b class="grow">外观主题</b><small>${find(state.current)?.name||'默认晴日'}</small>${icon('next')}</button>`)
}
function sign() {
  if(state.signed) return
  const delta=rewards[state.days]
  state.signed=true
  state.days++
  state.balance+=delta
  state.history.unshift({name:'每日签到奖励',date:dateLabel(0),delta})
  if(state.returnAfterSign) navigate('detail')
  else render()
  state.returnAfterSign=false
  toast(`签到成功 +${delta} 积分 · 余额 ${state.balance}${state.page==='detail' && state.balance<state.selected.points?'，还差 '+(state.selected.points-state.balance)+' 积分':''}`)
}
function choose(p) {
  state.tools=false
  state.selected=p
  state.method='points'
  state.returnAfterSign=false
  navigate('detail')
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-act]')
  if(!button) return
  const {act,id}=button.dataset
  const p=state.selected
  if(dialog.open) dialog.close()
  switch(act) {
    case 'close':break
    case 'guide':guide();break
    case 'reset':state=initial();navigate('points');toast('已恢复初始体验');break
    case 'profile':profile();break
    case 'rules':modal('积分规则',rules+'<button class="cta" data-act="close">知道了</button>');break
    case 'history':modal('积分明细',`<p>当前可用 ${state.balance} 积分 · 近期记录</p>${records()}`);break
    case 'owned':showOwned();break
    case 'points':case 'store':state.returnAfterSign=false;navigate(act);break
    case 'earn':
      if(state.signed) modal('签到进度',`<p>本轮已签 ${state.days} 天，明天可再领 10 积分。</p>${rules}<button class="cta" data-act="close">知道了</button>`)
      else { state.returnAfterSign=true;navigate('points') }
      break
    case 'sign':sign();break
    case 'themes':case 'category':
      state.tools=id==='1'
      if(!state.tools) state.selected=id==='2'?roles[0]:themes[0]
      state.method='points'
      state.returnAfterSign=false
      navigate('store')
      $('#store .grid').scrollTop=0
      break
    case 'product':choose(find(id));break
    case 'method':
      state.method=id
      state.page='detail'
      render()
      $('#detail [aria-pressed="true"]').focus({preventScroll:true})
      break
    case 'preview':case 'exitPreview':
      state.preview=act==='preview'
      state.page='detail'
      render()
      break
    case 'confirm':confirmOrder(p);break
    case 'finish':finish(p);break
    case 'apply':case 'default':
      state.current=act==='apply'?p.id:null
      state.preview=!!state.current
      state.page='detail'
      render()
      toast(state.current?'已应用「'+p.name+'」':'已恢复默认晴日')
      break

  }
})
dialog.addEventListener('click',event=>{
  if(event.target!==dialog) return
  const r=dialog.getBoundingClientRect()
  if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) dialog.close()
})
render()
