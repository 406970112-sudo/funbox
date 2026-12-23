'use strict';

// Cosmetic choices are independent of the app's feature catalog and admin session.
const levels = ['普通用户', 'VIP', 'SVIP'];
const prices = [0, 500, 1000];
const motions = ['完整', '轻量', '关闭'];
const effects = ['默认', '轻漾', '双涟漪'];
const frames = ['无头像框','甜橙','小鲸','星环','蜜桃'];
// Name, minimum tier, navigation, navigation text, background, accent, ink, secondary, card, wash.
const skins = {
  orange:['橘子汽水',1,'#ffe2b8','#2a2130','#fff9f3','#cc541a','#322338','#805d51','#fff','#ffeed6'],
  sea:   ['海盐假日',1,'#bbedff','#10243d','#f1f9fd','#0077ad','#17283d','#526f89','#fff','#def6ff'],
  orbit: ['星球漫游',2,'#cbdcff','#111b35','#f4f7fc','#2d5bff','#172139','#637292','#fff','#e2eaff'],
  peach: ['桃桃云朵',2,'#ffd6e6','#2d1b37','#fff6fa','#c84071','#352239','#80556e','#fff','#ffe5ee']
};
const skinIds=Object.keys(skins);
const frameTier=id=>id===0?0:skins[skinIds[id-1]][1];
const firstFrame=tier=>tier===2?3:tier;
const themes = [
  ['auto','跟随系统'], ['default','默认晴日'],
  ['winter','冬日初雪','#d7e7fb','#172139','#e8f3ff','#2558db','#162641','#566784','#fbfdff','#dfedff'],
  ['new-year','喜羊迎春','#c62219','#fff','#fff7ec','#b82017','#51291f','#865448','#fffdf3','#ffe8c4'],
  ...palettes, ...Object.entries(skins).map(([id,[label,,...colors]])=>[id,label,...colors])
];
const themeName = id => themes.find(t=>t[0]===id)?.[1];
const arrow = '<i class="arrow" aria-hidden="true"></i>';
const rippleIcon = '<i class="ripple-icon" aria-hidden="true"></i>';
const toy=(name,cls)=>`<canvas aria-hidden="true" class="${cls}" data-toy="${name}"></canvas>`;
const cardIcon = toy('pass','card-icon');
const adminBadge = '<span class="badge admin-badge"><i class="shield"></i>管理员</span>';
function esc(value) {
  return String(value??"").replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
function img(id, cls = '') {
  return `<img class="${cls}" src="https://xwhub.cn/miniprogram/${media[id]}" alt="" draggable="false">`;
}
function badge(tier) {
  return tier ? `<span class="badge rank tier-${tier}">${toy('star','rank-star')}<b>${levels[tier]}</b></span>` : '';
}
function avatar(frame=s.frame, id=s.avatar) {
  return `<span class="portrait frame-${frame}" aria-hidden="true"><span class="avatar">${esc(Array.from(s.name)[0])}${img(id)}</span>${frame?toy(skinIds[frame-1],'pin')+toy('star','corner'):''}</span>`;
}
function toggle(label, field, value) {
  return `<button class="admin" data-do="${field}" aria-label="${label}" role="switch" aria-checked="${value}">${label}<i class="switch ${value?'on':''}"></i></button>`;
}
function segment(options, action, selected) {
  return `<div class="seg">${options.map((option,i)=>`<button data-do="${action}" data-value="${i}" aria-pressed="${selected===i}">${option}</button>`).join('')}</div>`;
}
function toolbar(){
  return `<div class="row">${segment(levels,'preset',s.tier)}${toggle('管理员','admin',s.admin)}</div>
    ${!current() ? lookSwitcher() : ''}
    <div class="row">${s.tier?`<button class="toolbar-btn" data-do="${current()&&current()!=='studio'?'studio':'member'}">${current()&&current()!=='studio'?'我的装扮':'会员中心'}</button>`:''}${!current()&&s.tier?'<button class="toolbar-btn dress-btn" data-do="studio">我的装扮</button>':''}<button class="toolbar-btn" data-do="demo"><i class="sliders"></i>演示设置</button>
    <button class="toolbar-btn restore" data-do="reset"><i class="reset"></i>重置</button></div>`;
}
function navigation(title, back=false) {
  return `<div class="status" aria-hidden="true"><span>9:41</span>
    <div class="network"><span class="signal"><i></i><i></i><i></i><i></i></span><i class="wifi"></i><i class="battery"></i></div></div>
    <div class="native">${back?`<button class="back" data-do="back" aria-label="返回">${arrow}</button>`:''}${title}
    <div class="capsule"><button data-do="demo" aria-label="演示设置" title="演示设置"><i class="dots"></i></button>
    <button data-do="exit" aria-label="回到我的" title="回到我的"><i class="exit"></i></button></div></div>`;
}
function identity(opts=s){
  return `<button class="card identity" data-do="edit" aria-label="编辑个人资料">
    ${skins[opts.theme]? panorama(opts.theme,s.admin||Array.from(s.name).length>3?'compact':'profile'):''}
    ${avatar(opts.frame)}
    <div class="grow"><div class="name"><b class="cut">${esc(s.name)}</b>${s.admin?adminBadge:''}${opts.tier && opts.showBadge?badge(opts.tier):s.admin?'':'<span class="small-tag">已登录</span>'}</div>
    <div class="meta">138****0628</div><div class="date">2026 年 6 月加入</div></div>
    ${skins[opts.theme]?'':'<span class="pill">编辑 '+arrow+'</span>'}</button>`;
}
function memberEntry() {
  return `<button class="card entry members row ${s.tier===2?'premium':''}" data-do="member">
    <span class="entry-icon">${cardIcon}</span>会员中心
    ${s.tier?'':'<span class="entry-note">500 积分起</span>'}
    <span class="entry-go">${s.tier?'我的权益':'去兑换'}${arrow}</span></button>`;
}
function service(title,desc,action='outside') {
  return `<button class="service-row" data-do="${action}" data-value="${title}"><div class="grow">${title}${desc?`<small>${desc}</small>`:''}</div>${arrow}</button>`;
}
function account() {
  return `<div class="account row">${avatar()}
    <div class="grow"><div class="name"><b class="cut">${esc(s.name)}</b>${s.admin?adminBadge:''}</div>
    <div class="account-level">${s.tier?badge(s.tier):levels[0]}</div></div>
    <button class="balance row" data-do="points">${img('coin')}${s.points} 积分 ${arrow}</button></div>`;
}
function planCard(tier) {
  const active = s.plan===tier;
  const sky=panorama(tier===1?'orange':'orbit','plan');
  const label = tier===s.tier?'当前等级':tier<s.tier?'已包含':s.tier===1?'补 500 积分':prices[tier]+' 积分';
  return `<button class="plan tier-${tier}" data-do="plan" data-value="${tier}" aria-pressed="${active}">
    <span class="landscape">${sky}</span>
    <span class="plan-label">${badge(tier)}</span>
    <span class="price">${label}</span><i class="radio"></i></button>`;
}
function benefit(key,title,desc,art,after='') {
  return `<button class="benefit row" data-do="benefit" data-value="${key}">
    <span class="sample centered">${art}</span><div class="grow"><b>${title}</b><p>${desc}</p></div>
    ${after}${arrow}</button>`;
}
function centerPage() {
  const vip = s.plan===1;
  return `<div class="membership">${account()}
    <div class="plans">${planCard(1)}${planCard(2)}</div>
    <div class="caption">${s.tier===2?'永久有效 · 已包含全部 VIP 权益':s.tier===1?'VIP 永久有效 · 再补 500 积分升级 SVIP':'一次兑换，永久有效 · 升级只补差价'}</div>
    <div class="spread benefit-title"><h2>${levels[s.plan]} 权益</h2>
    <button class="blue" data-do="compare">权益对比 ${arrow}</button></div>
    <div class="benefits card tier-${s.plan}">
      ${benefit('showBadge','身份标识','在首页和个人名片展示，可隐藏',badge(s.plan))}
      ${benefit('theme','专属主题',vip?'橘子汽水、海盐假日':'另含星球漫游、桃桃云朵',panorama(vip?'sea':'orbit'))}
      ${benefit('frame','头像框',vip?'甜橙、小鲸':'另含星环、蜜桃',avatar(firstFrame(s.plan)))}
      ${benefit('effect','轻触动效',vip?'轻漾，一圈水纹轻轻散开':'双涟漪，两圈水纹依次淡出',rippleIcon,'<span class="blue">试一试</span>')}
    </div>
    <div class="caption policy">所有功能对普通用户同样开放</div></div>`;
}
function primary(action,text,value='') {
  return `<button class="cta" data-do="${action}" data-value="${value}">${text}</button>`;
}
function redeemButton() {
  const cost=prices[s.plan]-prices[s.tier];
  if(cost<=0) return primary('dress','管理我的装扮');
  if(cost>s.points) return primary('short','还差 '+(cost-s.points)+' 积分，去赚积分');
  return primary('confirm',s.tier?'补 500 积分升级 SVIP':`${cost} 积分兑换 ${levels[s.plan]}`);
}
function pointsPage() {
  const days = [10,10,10,10,10,10,30];
  return `<div class="points-page">
    <div class="wallet">${img('gift')}<button data-do="rules">可用积分 ⓘ</button>
      <div class="row">${s.points}${img('coin')}</div><button class="blue" data-do="ledger">积分明细 ${arrow}</button></div>
    <div class="card daily">
      <div class="spread"><h2>每日签到</h2><span>本轮已签 <b class="blue">${s.signed?4:3}</b> 天</span></div>
      <div class="days">${days.map((num,i)=>{
        const done=i<3 || i===3&&s.signed;
        return `<div class="${i===3?'today':''}"><div class="reward">${img(done?'signed':i===6?'gift':'coin')}${done?'已签':'+'+num}</div>${i===3?'今天':'第'+(i+1)+'天'}</div>`;
      }).join('')}</div>
      ${s.signed?'<button disabled class="cta">今日已签到 · 明天再来</button>':primary('sign','立即签到 +10 积分')}
    </div>
    <div class="card service">${service('会员中心',s.tier===2?'管理 SVIP 装扮':s.tier===1?'补 500 积分升级 SVIP':'VIP 500 积分 · SVIP 1000 积分','member')}
    ${service('权益商城','单独兑换的主题和道具继续保留','themes')}</div>
    <button class="card ledger" data-do="ledger"><h2>最近明细</h2>${transactions(s.log.slice(0,3))}</button></div>`;
}
function transactions(log) {
  return log.map(([name,delta,when])=>`<div class="row transaction">${img(delta>0?'coin':'gift')}<div class="grow">${name}<p class="sub">${when}</p></div><b class="${delta>0?'blue':''}">${delta>0?'+':''}${delta}</b></div>`).join('');
}
function prefsPage() {
  return `<div class="prefs">
    <button class="row card theme-link" data-do="themes">
    ${skins[s.theme]?panorama(s.theme):img('balloon')}<b class="grow">外观主题</b><span class="sub cut">${themeName(s.theme)}</span>${arrow}</button>
    <div class="card daily"><h2>动效强度</h2>
      ${segment(motions,'motion',s.motion)}
      <p class="sub">${['显示分数变化、卡片切换、主题特效和游戏动画。','减少节日特效和飘雪，保留轻触和短过渡。','关闭主题特效和页面动画，保留文字提示、主题配色与长按确认。'][s.motion]}</p></div>
    <div class="card service">${service('会员装扮',s.tier?frames[s.frame]+' · '+effects[s.effect]:'预览头像框、轻触动效和身份标识',s.tier?'dress':'member')}
    ${[['操作震动','点选、提交成功和炸金花倒计时最后 3 秒提供触感反馈'],['游戏轮次提醒','炸金花轮到我时单独震动一次'],['庆祝特效','完整动效下，在结算和完成清单时展示彩纸']].map(([name,hint],i)=>
      `<button class="service-row" data-do="option" data-value="${i}" role="switch" aria-checked="${s.options[i]}"><div class="grow">${name}<small>${hint}</small></div><i class="switch ${s.options[i]?'on':''}"></i></button>`).join('')}</div>
    <button class="cta soft" data-do="sample">${s.done?'已完成 · 点击重置预览':'试试完成清单的效果'}</button>
    <p class="caption">主题与交互偏好保存在本机。</p></div>`;
}

function studioPage(){
  const {theme,frame,paired}=outfit;

  const tag=min=>min>s.tier?'<span class="exclusive">SVIP</span>':'';
  return `<div class="studio">
    <div class="hero-look" data-look="${theme}">
      <button class="peek" data-do="peek">预览首页 ${arrow}</button>
      ${skins[theme]?panorama(theme,'studio'):''}
      ${avatar(frame)}<div class="hero-name cut">${esc(s.name)}</div>
      ${s.showBadge?badge(s.tier):''}
    </div>
    <div class="studio-title spread"><h2>专属主题</h2>${toggle('整套试穿','pair',paired)}</div>
    <div class="gallery">${skinIds.map(id=>`<button class="skin-pick" data-look="${id}" data-do="wearTheme" data-value="${id}" aria-pressed="${id===theme}">
      ${panorama(id)}<b>${skins[id][0]}</b>${tag(skins[id][1])}<i class="radio"></i></button>`).join('')}</div>
    <div class="studio-title spread"><h2>头像框</h2><button data-do="wearFrame" data-value="0" class="sub" ${frame?'':'disabled'}>${frame?'取下头像框':'未佩戴'}</button></div>
    <div class="frame-rail">${skinIds.map((id,i)=>`<button data-do="wearFrame" data-value="${i+1}" aria-pressed="${i+1===frame}">
      <span class="frame-swatch">${avatar(i+1)}${tag(frameTier(i+1))}<i class="radio"></i></span>
      <span>${frames[i+1]}</span></button>`).join('')}</div>
  </div>`;
}
function studioAction(){
  return outfitTier()>s.tier ? primary('viewPlan','查看 SVIP 兑换方案',2) : primary('saveOutfit','保存装扮');
}
