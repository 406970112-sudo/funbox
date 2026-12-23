'use strict';

// This prototype keeps the demo account and wallet in memory only.
const $ = selector => document.querySelector(selector);
const left = $('#left'), right = $('#right');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
function initial() {
  return {
    tier:0, plan:1, admin:false, points:1280, signed:false, tab:2,
    showBadge:true, theme:'auto', frame:0, effect:0, motion:0,
    name:'小橘', avatar:'cat', options:[true,true,true], done:false,
    log:[['每日签到',10,'昨天'],['每日签到',10,'前天'],['每日签到',10,'3 天前']]
  };
}
let s = initial();
let historyStack = ['member'];
let sheet = '', draft = {}, returnTo = '', toastTimer;
let trial = null;
const titles = {member:'会员中心',points:'积分中心',prefs:'交互偏好'};
const pageViews = {member:centerPage,points:pointsPage,prefs:prefsPage};
const current = () => historyStack.at(-1);
const surface = () => current()?right:left;
const cost = () => Math.max(0, prices[s.plan]-prices[s.tier]);
const newSkin = id => Boolean(skins[id]);

function applyPalette(target, id) {
  const [, ,top,topInk,canvas,primary,ink,muted,card,tint] = themes.find(t=>t[0]===id);
  const role=id.startsWith('role-'), custom=newSkin(id);
  target.classList.toggle('skin',!!top);
  target.classList.toggle('role',role);
  target.classList.toggle('member-skin',custom);
  const palette = top ? {
    top,'top-ink':topInk,canvas,primary,ink,muted,sub:muted,card,tint,
    tone:topInk, line:'color-mix(in srgb,'+muted+' 16%, '+card+')'
  } : {};
  target.removeAttribute('style');
  for (const [k,v] of Object.entries(palette)) target.style.setProperty('--'+k,v);
}
function renderMain(resetScroll=false) {
  const y=left.querySelector('.scroll')?.scrollTop||0;
  applyPalette(left,trial||s.theme);
  left.innerHTML=navigation(['你的功能盒','发现','我的'][s.tab])+
    `<div class="scroll"><div class="panel">${[home,discover,profile][s.tab]()}</div></div>`+navTabs();
  left.querySelector('.scroll').scrollTop=resetScroll?0:y;
}
function render(resetScroll=false) {
  $('#bar').innerHTML=toolbar();
  document.body.classList.toggle('detail',!!current());
  document.body.classList.toggle('no-motion',s.motion===2);
  renderMain();
  const y=right.querySelector('.scroll')?.scrollTop||0;
  const page=current();
  right.innerHTML=page?navigation(titles[page],true)+
    `<div class="scroll">${pageViews[page]()}</div>`+
    (page==='member'?`<div class="footer">${redeemButton()}</div>`:''):'';
  if (page) right.querySelector('.scroll').scrollTop=resetScroll?0:y;
  if(sheet) paintSheet();
}
function go(page) {
  closeSheet();
  const index=historyStack.indexOf(page);
  if(index>=0) historyStack=historyStack.slice(0,index+1);
  else historyStack.push(page);
  render(true);
  if(!reduce.matches && s.motion!==2) right.animate([{opacity:.75,translate:'0 5px'},{opacity:1,translate:'0 0'}],{duration:185});
}
function back() {
  if(sheet) return closeSheet();
  historyStack.pop();
  render(true);
}
function exit() {
  closeSheet();
  s.tab=2; historyStack=[]; render(true); renderMain(true);
}
function toast(text,target=surface()) {
  const el=$('#toast');
  const box=target.getBoundingClientRect();
  el.textContent=text;
  el.style.left=(box.left+box.width/2)+'px';
  el.style.top=(box.top+box.height*.68)+'px';
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>el.classList.remove('show'),1850);
}
function closeSheet(){
  const restore=trial!==null;
  sheet=''; trial=null; returnTo=''; draft={};
  $('.overlay')?.remove();
  if(restore) renderMain();
}
function openSheet(key,data={},previous='') {
  closeSheet();
  sheet=key; draft=data; returnTo=previous;
  paintSheet();
}
function paintSheet() {
  const [title,content] = sheetContent();
  let overlay=$('.overlay');
  if(!overlay) {
    overlay=document.createElement('div');
    overlay.className='overlay';
    surface().append(overlay);
  }
  overlay.innerHTML=`<section class="sheet" role="dialog" aria-modal="true" aria-label="${title}">
    <div class="sheet-title"><h2>${title}</h2><button class="close" data-do="close" aria-label="关闭"></button></div>
    ${content}</section>`;
  const preview=overlay.querySelector('.try-on');
  if(preview) applyPalette(preview,draft.type==='theme'?draft.id:s.theme);
  overlay.querySelector('.close').focus({preventScroll:true});
}
function pair(label,value) {
  return `<div class="pair spread"><span>${label}</span><b>${value}</b></div>`;
}
function note(text) {return `<p class="note">${text}</p>`}
function compare(){
  const rows=[
    ['永久兑换','免费','500 分','1000 分'],
    ['昵称标识','默认',badge(1),badge(2)],
    ['新增主题','—','2 款','4 款'],
    ['头像框','—','蜜糖金边','另含紫晶星环'],
    ['轻触动效','默认','指尖星光','另含流星花雨']
  ];
  return `<table><thead><tr><th>权益</th><th>普通用户</th><th>VIP</th><th>SVIP</th></tr></thead>
    <tbody>${rows.map(row=>'<tr>'+row.map(c=>`<td>${c}</td>`).join('')+'</tr>').join('')}</tbody></table>
    ${note('SVIP 包含全部 VIP 装扮。先兑 VIP 再升级，只补 500 积分。等级永久有效，无需续费。')}
    ${note('会员只增加装扮。普通用户照常使用工具、游戏和交互设置，已有主题和道具都保留。管理员由工作台单独授权。')}
    ${primary('close','我知道了')}`;
}
function themeOptions(selected) {
  const groups = [['基础主题',themes.slice(0,4)],['节日主题',themes.slice(4,21)],['角色主题',themes.filter(t=>t[0].startsWith('role-'))],
    ['会员主题',themes.filter(t=>newSkin(t[0])&&skins[t[0]][1]<=s.tier)]];
  return groups.map(([title,items])=>items.length?
    `<optgroup label="${title}">${items.map(([id,name])=>`<option value="${id}" ${id===selected?'selected':''}>${name}</option>`).join('')}</optgroup>`:'').join('');
}
function demoContent(){
  return `<p class="sub">模拟身份</p>${segment(levels,'preset',s.tier,icons)}
    ${toggle('管理员','admin',s.admin)}
    ${note('管理员与会员等级独立。开启后可在「我的」看到管理工作台。')}
    <label class="form-line">可用积分<input id="balance" type="number" min="0" max="999999" step="1" value="${s.points}" inputmode="numeric"></label>
    <div class="chips">${[0,490,500,1000,1280].map(v=>`<button data-do="setPoints" data-value="${v}">${v}</button>`).join('')}</div>
    <label class="form-line">入口底色<select id="background">${themeOptions(s.theme)}</select></label>
    ${note('可切换现有主题底色检查入口。数据仅在本次演示中有效，不会扣除真实积分。')}
    <div class="actions"><button class="cta soft" data-do="reset">重置</button>${primary('applyDemo','完成')}</div>`;
}
function dress(){
  return `<div class="setting-list">${service('身份标识',s.showBadge?'已展示':'已隐藏','dressBadge')}
    ${service('专属主题',themeName(s.theme),'dressTheme')}
    ${service('头像框',frames[s.frame],'dressFrame')}
    ${service('轻触动效',effects[s.effect],'dressEffect')}</div>
    ${note('装扮随时可换。隐藏昵称标识不会改变会员等级。')}
    ${primary('exit','去「我的」查看')}`;
}
const names={showBadge:'身份标识',theme:'专属主题',frame:'头像框',effect:'轻触动效'};
function choiceSet(type) {
  if(type==='theme') {
    return [['default','默认晴日',0], ...Object.entries(skins).map(([id,[name,min]])=>[id,name,min]).filter(item=>item[2]<=s.plan)];
  }
  if(type==='showBadge') return [['0','隐藏标识',s.plan], ['1',levels[s.plan]+' 标识',s.plan]];
  return (type==='frame'?frames:effects).slice(0,s.plan+1).map((label,i)=>[String(i),label,i]);
}
function selectBenefit(type,fromDress=false) {
  if((fromDress && s.plan!==s.tier) || (type==='showBadge' && s.tier>s.plan)) {
    closeSheet();s.plan=s.tier;render();
  }
  const items=choiceSet(type);
  const currentItem = type==='showBadge'?String(Number(s.showBadge)):String(s[type]);
  const initialItem = fromDress && items.some(([id])=>id===currentItem)?currentItem:type==='showBadge'?'1':items.find(row=>row[2]===s.plan)[0];
  openSheet('benefit',{type,id:initialItem},fromDress?'dress':'');
  previewChoice();
}
function previewChoice() {
  if(draft.type==='theme') {
    trial=draft.id;
    renderMain(true);
  }
  if(draft.type==='effect') burst($('.test-zone'),+draft.id);
}
function benefitContent() {
  const {type,id}=draft;
  const options=choiceSet(type);
  const [,label,min]=options.find(item=>item[0]===id);
  const canApply=s.tier>=min && (s.tier>0 || type==='theme');
  let scene='';
  if(type==='effect'){
    scene=`<button class="test-zone" data-do="play"><span>${shine}</span>${s.motion===2||reduce.matches?'当前动效已关闭':'点这里试试'}</button>`;
  } else {
    const preview={...s, tier:type==='showBadge'?s.plan:s.tier,showBadge:type==='showBadge'?id==='1':s.showBadge};
    if(type==='theme') preview.theme=id;
    if(type==='frame') preview.frame=+id;
    scene=`<div class="try-on" inert>${identity(preview)}</div>`;
  }
  const hint={
    theme:'只改变外观，单独兑换过的主题继续保留。',
    frame:'显示在个人资料和「我的」，随时可以取下。',
    effect:'仅在自己点按时出现。动效强度设为「关闭」后不播放。',
    showBadge:'显示在「我的」和首页昵称旁。管理员标识独立展示。'
  }[type];
  return `${scene}
    <div class="choices">${options.map(([value,name])=>`<button data-do="choice" data-value="${value}" aria-pressed="${id===value}">
      ${type==='theme'&&skins[value]?img(value):''}${name}</button>`).join('')}</div>
    ${note(hint)}${canApply?primary('applyChoice','应用「'+label+'」'):note('当前仅预览，尚未扣除积分。')+primary('viewPlan','查看 '+levels[min||s.plan]+' 兑换方案',min||s.plan)}
    ${returnTo?'<button class="minor" data-do="dress">返回我的装扮</button>':''}`;
}
function sheetContent() {
  const rank=levels[s.plan];
  switch(sheet) {
    case 'demo': return ['演示设置',demoContent()];
    case 'compare': return ['权益对比',compare()];
    case 'confirm': return [s.tier?'确认升级 SVIP':'确认兑换 '+rank,
      `<div class="bill">${pair('会员等级',rank+' · 永久有效')+pair('可用积分',s.points)+pair('本次扣除','−'+cost())+pair('兑换后剩余',s.points-cost()+' 积分')}</div>
      ${note(s.tier?'VIP 已抵扣 500 积分，原来的装扮会保留。':'立即生效，无需续费。主题和动效由你选择是否启用。')}
      <div class="actions"><button data-do="close" class="cta soft">取消</button>${primary('redeem',s.tier?'确认升级':'确认兑换')}</div>`];
    case 'success':return [draft.upgrade?'升级成功':'兑换成功',
      `<div class="success">${badge(s.tier)}<h2>${levels[s.tier]} 已永久解锁</h2><p class="sub">已扣除 ${draft.paid} 积分，剩余 ${s.points} 积分</p></div>
      ${primary('dress','选择我的装扮')}<button class="minor" data-do="close">完成</button>`];
    case 'short':return ['积分不足',pair('可用积分',s.points)+pair('还差',cost()-s.points+' 积分')+
      note(s.signed?'今日已签到，明天可以继续领取。':'今天还可以签到领取 10 积分。')+primary('points','去积分中心')];
    case 'dress':return ['我的装扮',dress()];
    case 'benefit':return [names[draft.type],benefitContent()];
    case 'ledger':return ['积分明细',pair('可用积分',s.points)+transactions(s.log)];
    case 'rules':return ['签到规则',note('每天北京时间 0 点刷新。每轮前 6 天各领 10 积分，第 7 天领 30 积分，漏签保留进度。积分长期有效，与牌局记分独立。')+primary('close','我知道了')];
    case 'themes':return ['外观主题',`<label class="form-line">当前主题<select id="theme">${themeOptions(s.theme)}</select></label>
      ${note('原型可预览系统、节日和角色主题底色，已有主题的获取方式保持不变。')}
      ${primary('applyTheme','应用主题')}<button class="minor" data-do="member">查看会员主题 ${arrow}</button>`];
    case 'workbench':return ['管理工作台',pair('当前角色',adminBadge)+pair('会员等级',levels[s.tier])+note('管理权限由工作台单独授权，积分兑换不会授予或移除管理权限。')+primary('close','我知道了')];
    case 'edit':return ['个人资料',`<div class="centered presets">${['cat','fox','panda','bunny'].map((id,i)=>`<button data-do="avatar" aria-label="${['橘猫','赤狐','熊猫','白兔'][i]}" aria-pressed="${draft.avatar===id}" data-value="${id}">${avatar(s.frame,id)}</button>`).join('')}</div>
      <label class="form-line">昵称<input id="nickname" value="${esc(draft.name)}" maxlength="12" placeholder="输入昵称"></label>
      ${pair('会员等级',levels[s.tier])}${s.admin?pair('管理身份',adminBadge):''}${primary('saveProfile','保存资料')}`];
  }
}
function preset(tier){
  const theme=skins[s.theme]?.[1]>tier?'auto':s.theme;
  Object.assign(s,{tier,plan:tier||1,theme,frame:tier,effect:tier,showBadge:true});
}
function redeem() {
  const paid=cost();
  if(sheet!=='confirm'||paid<=0||paid>s.points) return;
  const upgrade=s.tier===1;
  s.points-=paid;
  s.tier=s.plan;
  s.log.unshift([(upgrade?'升级 ':'兑换 ')+levels[s.tier],-paid,'刚刚']);
  closeSheet();render(true);renderMain(true);
  openSheet('success',{paid,upgrade});
  if(s.options[2]) burst($('.success .badge'),s.tier,18);
}
function applyChoice() {
  const {type,id}=draft;
  const item=choiceSet(type).find(row=>row[0]===id);
  if(!item || s.tier<item[2] || (!s.tier && type!=='theme')) return;
  s[type]=type==='theme'?id:type==='showBadge'?id==='1':+id;
  const manager=returnTo;
  closeSheet(); render(); renderMain(true);
  if(manager) openSheet('dress');
  toast(item[1]+' · 已应用');
}
function burst(target,kind,count=10,point=null) {
  if(!kind || reduce.matches || s.motion===2 || !target) return;
  const box=target.getBoundingClientRect();
  const x=point?.clientX??(box.left+box.width/2),y=point?.clientY??(box.top+box.height/2);
  const colors=kind===1?['#ffa619','#ffcf32','#ff8935']:['#b472ff','#ff92c5','#7993ff'];
  if(s.motion===1) count=4;
  for(let i=0;i<count;i++) {
    const star=document.createElement('i');
    if(kind===2 && i%2===1) star.className='petal';
    const rad=i*2*Math.PI/count,dist=(Math.random()*.65+.5)*(count>12?108:57);
    const dx=Math.cos(rad)*dist,dy=Math.sin(rad)*dist;
    const finalX = kind===2 ? dx-24 : dx;
    star.style.cssText=`left:${x}px;top:${y}px;background:${colors[i%3]};width:${6+Math.random()*10}px`;
    $('#particles').append(star);
    const anim=star.animate([
      {transform:'translate(-50%,-50%) scale(.2)',opacity:0},
      {transform:`translate(${dx*.63}px,${dy*.63-14}px) rotate(40deg)`,opacity:1,offset:.38},
      {transform:`translate(${finalX}px,${dy+(kind===2?57:0)}px) rotate(${kind===2?230:105}deg) scale(.3)`,opacity:0}
    ],{duration:(s.motion===1?270:kind===2?850:570)+Math.random()*165,easing:'ease-out'});
    anim.onfinish=()=>star.remove();
  }
}

function handle(action,value,target) {
  const n=Number(value);
  switch(action){
    case 'back':return back();
    case 'exit':return exit();
    case 'close':return closeSheet();
    case 'reset':
      closeSheet();s=initial(); historyStack=['member']; render(true); renderMain(true);
      return toast('已重置演示');
    case 'demo':return openSheet('demo');
    case 'preset':
    case 'admin':{
      const demo=sheet==='demo';
      const points=$('#balance')?.value, theme=$('#background')?.value;
      closeSheet();
      if(action==='admin') s.admin=!s.admin;
      else preset(n);
      if(!demo) historyStack=['member'];
      render(true); renderMain(true);
      if(demo) {
        openSheet('demo'); $('#balance').value=points;
        if(themes.some(t=>t[0]===theme) && !(skins[theme]?.[1]>s.tier)) $('#background').value=theme;
      }
      return;
    }
    case 'setPoints':$('#balance').value=n;return;
    case 'applyDemo':{
      const field=$('#balance');
      if(!field.value||!field.checkValidity()) return toast('请输入 0 到 999999 的整数');
      s.points=field.valueAsNumber; s.theme=$('#background').value;
      closeSheet(); render(); renderMain(true);return;
    }
    case 'tab':closeSheet();s.tab=n;renderMain(true);return;
    case 'outside':return toast(value+' · 本稿仅演示会员相关流程',target.closest('.phone'));
    case 'member':case 'points':case 'prefs':
      if(action==='member' && target.closest('#left')) s.plan=s.tier||1;
      return go(action);
    case 'plan':s.plan=n;render();return;
    case 'edit':return openSheet('edit',{avatar:s.avatar,name:s.name});
    case 'avatar':draft.name=$('#nickname').value;draft.avatar=value;paintSheet();return;
    case 'saveProfile':{
      const name=$('#nickname').value.trim();
      if(!name) return toast('请输入昵称');
      s.name=name; s.avatar=draft.avatar;
      closeSheet();render();return toast('资料已更新');
    }
    case 'compare':case 'confirm':case 'short':case 'ledger':case 'rules':case 'workbench':case 'themes':
      return openSheet(action);
    case 'redeem':return redeem();
    case 'sign':
      if(s.signed) return;
      s.points+=10; s.signed=true;
      s.log.unshift(['每日签到',10,'刚刚']);
      render();toast('+10 积分已到账'); if(s.options[2]) burst($('.wallet .row img'),1); return;
    case 'benefit':return selectBenefit(value);
    case 'choice':draft.id=value;paintSheet();previewChoice();return;
    case 'play':
      if(s.motion===2||reduce.matches) return toast('当前动效已关闭');
      if(!+draft.id) return toast('默认轻触反馈');
      return burst(target,+draft.id);
    case 'applyChoice':return applyChoice();
    case 'viewPlan':s.plan=n;go('member');return;
    case 'dress':return openSheet('dress');
    case 'dressBadge':return selectBenefit('showBadge',true);
    case 'dressTheme':return selectBenefit('theme',true);
    case 'dressFrame':return selectBenefit('frame',true);
    case 'dressEffect':return selectBenefit('effect',true);
    case 'motion':s.motion=n;$('#particles').replaceChildren();render();return;
    case 'option':s.options[n]=!s.options[n];render();return;
    case 'sample':
      s.done=!s.done; render();
      if(s.done && s.motion===0 && s.options[2]) burst($('.prefs .cta'),s.effect||1,17);
      return;
    case 'applyTheme':s.theme=$('#theme').value;closeSheet();render();renderMain(true);return toast('已应用'+themeName(s.theme));
  }
}
document.addEventListener('click',event=>{
  if(event.target.classList.contains('overlay')) return closeSheet();
  const target=event.target.closest('button[data-do]');
  if(!target || target.disabled || (sheet==='success' && event.detail>1)) return;
  if(sheet && !target.closest('.overlay')) closeSheet();
  if(target.closest('#left') && !target.closest('.sheet') && s.effect && event.detail) burst(target,s.effect,8,event);
  handle(target.dataset.do,target.dataset.value,target);
});
document.addEventListener('input',e=>{
  if(e.target.matches('.search')) $('#results').innerHTML=toolResults(e.target.value.trim());
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape') {back();return}
  if(e.key==='Tab' && sheet) {
    const nodes=$('.sheet').querySelectorAll('button:not([disabled]),select,input');
    const edge=e.shiftKey?nodes[0]:nodes[nodes.length-1];
    if(document.activeElement===edge) {
      e.preventDefault();
      (e.shiftKey?nodes[nodes.length-1]:nodes[0]).focus();
    }
  }
});
document.addEventListener('error',event=>{
  if(event.target.tagName==='IMG') event.target.hidden=true;
},true);
window.addEventListener('online',()=>{
  document.querySelectorAll('img[hidden]').forEach(el=>{el.hidden=false;el.src=el.src});
});
render();
