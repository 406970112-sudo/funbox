'use strict';

// Cosmetic choices are independent of the app's feature catalog and admin session.
const levels = ['普通用户', 'VIP', 'SVIP'];
const prices = [0, 500, 1000];
const motions = ['完整', '轻量', '关闭'];
const effects = ['默认', '指尖星光', '流星花雨'];
const frames = ['无头像框', '蜜糖金边', '紫晶星环'];
const skins = {
  sunset:    ['落日海湾', 1, '#ffd4bb','#522310','#fff4e9','#a5430b','#422510','#81563d','#fffdfa','#ffdec1'],
  balloon:   ['云上气球', 1, '#b5dcff','#183756','#edf6ff','#155fc4','#133453','#486884','#fff','#d4ebff'],
  moonlight: ['星月湖畔', 2, '#242247','#faf8ff','#171931','#dbc0ff','#faf6ff','#bec1dc','#2b2a4f','#46396c'],
  windmill:  ['花田风车', 2, '#d9ecd2','#193b27','#f0f8ea','#16613b','#1a3e2c','#4b7057','#fffefa','#e4f1c3']
};
const themes = [
  ['auto','跟随系统'], ['default','默认晴日'],
  ['winter','冬日初雪','#d7e7fb','#172139','#e8f3ff','#2558db','#162641','#566784','#fbfdff','#dfedff'],
  ['new-year','喜羊迎春','#c62219','#fff','#fff7ec','#b82017','#51291f','#865448','#fffdf3','#ffe8c4'],
  ...palettes, ...Object.entries(skins).map(([id,[label,,...colors]])=>[id,label,...colors])
];
const themeName = id => themes.find(t=>t[0]===id)?.[1];
const arrow = '<i class="arrow" aria-hidden="true"></i>';
const gem = '<i class="gem" aria-hidden="true"><i></i></i>';
const crown = '<i class="crown" aria-hidden="true"><i></i></i>';
const shine = '<i class="shine" aria-hidden="true"><i></i></i>';
const icons = ['',gem,crown];
const mark = '<i class="mark" aria-hidden="true"><i>✦</i></i>';
const adminBadge = '<span class="badge admin-badge"><i class="shield"></i>管理员</span>';
const records = [
  ['最近战绩','牌局与游戏','history-entry'],['我的藏图','收藏的表情包合集','meme-entry'],
  ['我的组局','发起与报名的聚会','meetup-entry'],['人情簿','往来礼金与待回礼','gift-ledger-entry'],
  ['我的笔记本','想法、清单与私密加密笔记','notebook-entry']
];
const toolsList = [
  ['僵尸大作战','单人出击、AI 陪练或好友组队','entry'],['五子棋对战','好友联机与人机练习','gomoku'],
  ['中国象棋','好友联机与人机练习','xiangqi'],['德州扑克 · 好友对战','2～6 人联机对战','holdem'],
  ['炸金花 · 好友对战','3～8 人联机对战','battle-cards'],['节假日倒计时','全年放假与调休安排','holiday-entry'],
  ['笔记本','想法、清单与加密笔记','notebook-entry'],['人情簿','收礼送礼与待回礼提醒','gift-ledger-entry'],
  ['表情包','分类搜图与一键配字','meme-entry'],['好友组局','发起邀约、报名与候补','meetup-entry'],
  ['聚会小工具','掷骰子、抽签与转盘','party-entry']
];

function esc(value) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
function img(id, cls = '') {
  return `<img class="${cls}" src="https://xwhub.cn/miniprogram/${media[id]}" alt="" draggable="false">`;
}
function badge(tier) {
  return tier ? `<span class="badge tier-${tier}">${icons[tier]}${levels[tier]}</span>` : '';
}
function avatar(frame=s.frame, id=s.avatar) {
  return `<span class="portrait frame-${frame}" aria-hidden="true"><span class="avatar">${esc(Array.from(s.name)[0])}${img(id)}</span>${frame ? icons[frame] : ''}</span>`;
}
function toggle(label, field, value) {
  return `<button class="admin" data-do="${field}" aria-label="${label}" role="switch" aria-checked="${value}">${label}<i class="switch ${value?'on':''}"></i></button>`;
}
function segment(options, action, selected, symbols=[]) {
  return `<div class="seg">${options.map((option,i)=>`<button data-do="${action}" data-value="${i}" aria-pressed="${selected===i}">${symbols[i]||''}${option}</button>`).join('')}</div>`;
}
function toolbar(){
  return `<div class="row">${segment(levels,'preset',s.tier,icons)}${toggle('管理员','admin',s.admin)}</div>
    <div class="row"><button class="toolbar-btn" data-do="demo"><i class="sliders"></i>演示设置</button>
    <button class="toolbar-btn" data-do="reset"><i class="reset"></i>重置</button></div>`;
}
function navigation(title, back=false) {
  return `<div class="status" aria-hidden="true"><span>9:41</span>
    <div class="network"><span class="signal"><i></i><i></i><i></i><i></i></span><i class="wifi"></i><i class="battery"></i></div></div>
    <div class="native">${back?`<button class="back" data-do="back" aria-label="返回">${arrow}</button>`:''}${title}
    <div class="capsule"><button data-do="demo" aria-label="演示设置" title="演示设置"><i class="dots"></i></button>
    <button data-do="exit" aria-label="回到我的" title="回到我的"><i class="exit"></i></button></div></div>`;
}
function navTabs() {
  return `<nav class="tabs">${['首页','发现','我的'].map((title,i)=>
    `<button data-do="tab" data-value="${i}" ${s.tab===i?'aria-current="page"':''}>
    <i class="tab-icon tab-${['home','discover','profile'][i]}"></i>${title}</button>`).join('')}</nav>`;
}
function brand(label) {
  return `<div class="brand">${mark}<b>你的功能盒</b><span class="brand-tag">${label}</span></div>`;
}
function heading(title, note='') {
  return `<div class="spread heading"><b>${title}</b><small>${note}</small></div>`;
}
function identity(opts=s){
  return `<button class="card identity" data-do="edit" aria-label="编辑个人资料">
    ${skins[opts.theme]? img(opts.theme,'identity-art'):''}
    ${avatar(opts.frame)}
    <div class="grow"><div class="name"><b class="cut">${esc(s.name)}</b>${s.admin?adminBadge:''}${opts.tier && opts.showBadge?badge(opts.tier):s.admin?'':'<span class="small-tag">已登录</span>'}</div>
    <div class="meta">138****0628</div><div class="date">2026 年 6 月加入</div></div>
    ${skins[opts.theme]?'':'<span class="pill">编辑 '+arrow+'</span>'}</button>`;
}
function pointsEntry() {
  return `<button class="card entry row" data-do="points"><span class="entry-icon">★</span>积分中心
    <span class="entry-note">${s.points} 积分</span><span class="entry-go">${s.signed?'今日已签':'签到 +10'}${arrow}</span></button>`;
}
function memberEntry() {
  return `<button class="card entry members row ${s.tier===2?'premium':''}" data-do="member">
    <span class="entry-icon">${icons[s.tier||1]}</span>会员中心
    ${s.tier?badge(s.tier):'<span class="entry-note">500 积分起</span>'}
    <span class="entry-go">${s.tier?'我的权益':'去兑换'}${arrow}</span></button>`;
}
function tile([title,desc,art],wide=false) {
  return `<button class="card ${wide?'wide':''}" data-do="outside" data-value="${title}">
    <div class="grow"><b class="cut">${title}</b><small class="cut">${desc}</small></div>${img(art,'tile-img')}${wide?arrow:''}</button>`;
}
function service(title,desc,action='outside') {
  return `<button class="service-row" data-do="${action}" data-value="${title}"><div class="grow">${title}${desc?`<small>${desc}</small>`:''}</div>${arrow}</button>`;
}
function profile() {
  return `<div class="spread topbar">${brand('个人中心')}<button class="pill" data-do="edit">账号设置 ${arrow}</button></div>
    ${identity(trial?{...s,theme:trial}:s)}${pointsEntry()}${memberEntry()}
    ${heading('我的记录','战绩、组局、人情与笔记都在这里')}
    <div class="profile-grid">${records.map((row,i)=>tile(row,i===4)).join('')}</div>
    ${heading('服务与支持','遇到问题随时告诉我们')}
    <button class="feedback card" data-do="outside" data-value="功能反馈"><div class="grow"><b>功能反馈</b>
    <small>上传截图，帮助我们把体验打磨更好</small></div>${img('feedback-entry')}${arrow}</button>
    <div class="service card">
      ${service('交互偏好',`主题 · ${themeName(s.theme)}　动效 · ${motions[s.motion]}`,'prefs')}
      ${s.admin?service('管理工作台','管理小程序功能、默认主题与用户反馈','workbench'):''}
      ${service('个人资料与账号','更换头像、昵称或退出登录','edit')}
      ${service('用户协议') + service('隐私政策')}
      <div class="service-row spread">当前版本<small>体验版</small></div>
    </div><p class="slogan">你的功能盒 · 相聚记分，日常顺手。</p>`;
}
function home() {
  return `<div class="spread topbar">${brand('相聚记分 · 日常顺手')}<button class="pill cut" data-do="tab" data-value="2">${s.showBadge?badge(s.tier):''}${esc(s.name)} ${arrow}</button></div>
    <div class="quick"><button data-do="outside" data-value="扫一扫入桌">扫一扫入桌</button><button data-do="outside" data-value="输码加入">输码加入</button></div>
    ${heading('开一局','每局都算数，散场好结算')}
    <button class="mahjong card spread" data-do="outside" data-value="麻将记分">
      <div class="grow"><span class="small-tag">热门 · 4 人牌局</span><h2>麻将记分</h2><p class="sub">快捷给分 · 换人交接 · 自动算账</p></div>
      <div class="atlas">${img('tabletop-atlas')}</div></button>
    <div class="profile-grid">${tile(['炸金花记分','线下牌局 · 结算','battle-cards'])}${tile(['通用记分','任意玩法 · 给分','general-score'])}</div>
    ${heading('发现更多',`<button data-do="tab" data-value="1" class="blue">全部工具 ${arrow}</button>`)}
    <div class="profile-grid">${[0,4,3,9,1,2].map(i=>tile(toolsList[i],true)).join('')}</div>`;
}
function discover(){
  return `${brand('工具箱')}<h2 class="headline">实用小工具，<span>顺手用起来。</span></h2><small>生活查询、记录灵感与趣味互动，持续上新中</small>
    <input type="search" class="card search" placeholder="搜索工具或用途，如 随礼、骰子、调休" aria-label="搜索实用工具">
    ${heading('全部工具')}<div id="results" class="profile-grid">${toolResults('')}</div>`;
}
function toolResults(q) {
  return toolsList.filter(([name,desc])=>(name+desc).includes(q)).map(item=>tile(item,true)).join('') || '<p class="sub">没有匹配的工具</p>';
}
function account() {
  return `<div class="account row">${avatar()}
    <div class="grow"><div class="name"><b class="cut">${esc(s.name)}</b>${s.admin?adminBadge:''}</div>
    <div class="account-level">${s.tier?badge(s.tier):levels[0]}</div></div>
    <button class="balance row" data-do="points">${img('coin')}${s.points} 积分 ${arrow}</button></div>`;
}
function planCard(tier) {
  const active = s.plan===tier;
  const sky = img(tier===1?'sunset':'moonlight');
  const label = tier===s.tier?'当前等级':tier<s.tier?'已包含':s.tier===1?'补 500 积分':prices[tier]+' 积分';
  return `<button class="plan tier-${tier}" data-do="plan" data-value="${tier}" aria-pressed="${active}">
    <span class="landscape"><span class="scene"><i>${sky}</i>${sky}<i>${sky}</i></span></span>
    <span class="plan-label">${icons[tier]}${levels[tier]}</span>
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
      ${benefit('showBadge','身份标识',vip?'昵称旁展示金色钻石':'昵称旁展示紫晶皇冠',icons[s.plan],badge(s.plan))}
      ${benefit('theme','专属主题',vip?'落日海湾、云上气球':'新增星月湖畔、花田风车',img(vip?'balloon':'moonlight'))}
      ${benefit('frame','头像框',vip?'蜜糖金边':'新增紫晶星环',avatar(s.plan))}
      ${benefit('effect','轻触动效',vip?'指尖绽放小星星':'新增流星花雨',shine,'<span class="blue">试一试</span>')}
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
    ${img(skins[s.theme]?s.theme:'balloon')}<b class="grow">外观主题</b><span class="sub cut">${themeName(s.theme)}</span>${arrow}</button>
    <div class="card daily"><h2>动效强度</h2>
      ${segment(motions,'motion',s.motion)}
      <p class="sub">${['显示分数变化、卡片切换、主题特效和游戏动画。','减少节日特效和飘雪，保留轻触和短过渡。','关闭主题特效和页面动画，保留文字提示、主题配色与长按确认。'][s.motion]}</p></div>
    <div class="card service">${service('会员装扮',s.tier?frames[s.frame]+' · '+effects[s.effect]:'预览头像框、轻触动效和身份标识',s.tier?'dress':'member')}
    ${[['操作震动','点选、提交成功和炸金花倒计时最后 3 秒提供触感反馈'],['游戏轮次提醒','炸金花轮到我时单独震动一次'],['庆祝特效','完整动效下，在结算和完成清单时展示彩纸']].map(([name,hint],i)=>
      `<button class="service-row" data-do="option" data-value="${i}" role="switch" aria-checked="${s.options[i]}"><div class="grow">${name}<small>${hint}</small></div><i class="switch ${s.options[i]?'on':''}"></i></button>`).join('')}</div>
    <button class="cta soft" data-do="sample">${s.done?'已完成 · 点击重置预览':'试试完成清单的效果'}</button>
    <p class="caption">主题与交互偏好保存在本机。</p></div>`;
}
