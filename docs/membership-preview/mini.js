'use strict';

// Browser bridge for the actual panel templates. All three tabs share one account.
const overview = matchMedia('(min-width: 1020px)');
let panes=[0,1,2], activeIndex=0;
const paneState = () => ({query:'',category:'all',offsets:[0,0,0],dialog:'',draft:[]});
let ui=[paneState(),paneState(),paneState()];
const phones = () => [left,$('#second'),$('#third')];
const isOverview = () => overview.matches && !current();
const activePhone = () => phones()[isOverview()?activeIndex:0];
const tool = key => wxData.tools.find(row=>row.id===key);
const paneIndex = phone => Math.max(0,phones().indexOf(phone));
function focusPhone(phone) {
  if(!isOverview())return;
  activeIndex=paneIndex(phone);
  s.tab=panes[activeIndex];
}
function resetPanes(focus=0){
  activeIndex=focus;
  panes=[0,1,2];ui=[paneState(),paneState(),paneState()];
}
function returnToPanels(){
  if(overview.matches) activeIndex=Math.max(0,panes.indexOf(s.tab));
}
function switchMiniTab(index,phone){
  const id=paneIndex(phone);
  if(isOverview()){
    panes[id]=index;
    activeIndex=id;
  }
  s.tab=index;
  renderPanel(phone,index,appearance());
  $('#bar').innerHTML=toolbar();
}
function lookSwitcher(inSheet=false) {
  const options=['default',...skinIds];
  const reset=!inSheet && isOverview() && panes.some((v,i)=>v!==i);
  return `<div class="look-switch">
    ${!current()?`<button class="baseline" data-do="baseline" aria-pressed="${!!s.original}">${s.original?'返回新版':'原版对照'}</button>`:''}
    ${options.map(key=>`<button data-do="look" data-value="${key}" aria-pressed="${!s.original&&(key===s.theme||key==='default'&&s.theme==='auto')}" ${skins[key]?.[1]>s.tier?'disabled':''}>
      <i class="color-${key}"></i>${key==='default'?'晴日':skins[key][0]}</button>`).join('')}
    ${reset?'<button data-do="overview">三页归位</button>':''}
    </div>`;
}

// Only the existing public manifest supplies images. Legacy package icons get CSS shapes.
function wxIcon(src, cls) {
  const key=String(src||'').split('/').pop().split('.')[0];
  if (media[key])return img(key,cls);
  if (cls.includes('fb-brand-icon'))return `<i class="${cls} mark" aria-hidden="true"><i>✦</i></i>`;
  if (cls==='avatar')return '<span class="avatar"></span>';
  if (cls.includes('festival-pattern') || cls.includes('role-'))return '';
  return `<i class="${cls} native-icon ico-${esc(key)}" aria-hidden="true"><i></i></i>`;
}

function pageData(tab,state,look) {
  const {theme}=look;
  const {placements,holidayCard,hints,pinnable,roles,festivals}=wxData;
  const featureEntries=[placements.home,placements.discover,placements.profile][tab];
  const pinned=s.pinned||wxData.pinned;
  const draft=state.draft;
  const searchQuery=state.query.trim();
  const searchResults=wxData.tools.filter(item=>placements.discover[item.id]!=='hidden' &&
    [item.title,item.shortLabel,item.desc,...item.keywords].some(field=>field.toLowerCase().includes(searchQuery.toLowerCase())));
  return {
    themeClass:'theme-'+theme,roleTheme:roles[theme]||null,festivalStyle:festivals[theme]||'',festivalId:festivals[theme]?theme:'',
    active:true,homeEntry:tab===0,motionClass:['','motion-light','motion-reduced'][s.motion],
    reduceMotion:reduce.matches||s.motion===2,entryState:'ready',featureEntries,holidayCard,isLoggedIn:true,
    userName:s.name,displayName:s.name,nickname:s.name,avatarPresetKey:'current',initial:s.name[0],
    pointsInfo:{balance:s.points,reward:10,signed:s.signed},registeredAt:'2026 年 6 月加入',maskedUsername:'138****0628',
    showWorkbench:s.admin,themeSummaryLabel:themeName(theme),motionLabel:motions[s.motion],versionLabel:'体验版',
    hasRecordEntries:true,notebookWide:true,discoverEntries:placements.discover,
    canCustomizeHome:true,homePinnedCards:pinned.map(tool),
    customToolsOpen:state.dialog==='custom',customPinnedList:draft.map(tool),
    customAvailableList:pinnable.filter(k=>!draft.includes(k)).map(tool),
    manualJoinOpen:state.dialog==='join',manualKeyboardHeight:0,
    activeCategory:state.category,activeCategoryIndex:['all','life','notes','fun'].indexOf(state.category),
    recentTools:(s.recent||['notebook','memes','threeCard','holidays']).map(tool),
    recentFeatureEntries:placements.recent,searchQuery,searchResults,searchHints:hints,
    toolGroups:{life:true,notes:true,fun:true}
  };
}

function personalize(root,tab,look) {
  const q=sel=>root.querySelector(sel);
  const marked=look.tier && look.showBadge;
  if(tab===0){
    if(marked)q('.account-dot').outerHTML=badge(look.tier);
    if(skins[look.theme]){
      const label=q('.brand-tag');
      label.textContent=themeName(look.theme);
      label.dataset.mini='outfits';label.tabIndex=0;label.setAttribute('role','button');
      label.title='我的装扮';
    }
  }
  if(tab===2){
    const head=q('.identity-head');
    if(marked||s.admin&&!look.original)q('.identity-badge').remove();
    head.insertAdjacentHTML('beforeend',(s.admin&&!look.original?adminBadge:'')+(marked?badge(s.tier):''));
    q('.identity-card .avatar').outerHTML=avatar(look.frame);
    if(!look.original)q('.points-row').insertAdjacentHTML('afterend',memberEntry());
  }
  if(!skins[look.theme])return;
  // One illustration per page. Never move the live icon, label or hit target.
  const host=q(['.mahjong-card','.discover-hero','.identity-card'][tab]);
  if(host){
    host.classList.add('illustrated');
    const compact=tab===2 && (host.classList.contains('double-id') || Array.from(s.name).length>3);
    host.insertAdjacentHTML('afterbegin',panorama(look.theme,compact?'compact':['home','search','profile'][tab]));
  }
}

function renderPanel(phone,tab,look,reset=false) {
  const i=paneIndex(phone),state=ui[i];
  const old=phone.querySelector('.mini>.scroll');
  if(old)state.offsets[Number(old.dataset.page)]=old.scrollTop;
  const data=pageData(tab,state,look),name=['home','discover','profile'][tab];
  applyPalette(phone,look.theme);
  const nav=wxViews.tabs({...data,selected:tab,list:wxData.tabs,isWinter:look.theme==='winter',roleStyle:data.roleTheme?.style});
  const title=wxData.tabs[tab].title||wxData.tabs[tab].text;
  phone.innerHTML=navigation(title)+`<div class="mini mini-${name} mini-tabs">
      <div class="scroll" data-page="${tab}">${wxViews[name](data)}</div>${nav}</div>`;
  if(peeking)phone.querySelector('.native').insertAdjacentHTML('afterbegin','<button class="unpeek" data-do="unpeek">‹ 返回装扮</button>');
  const root=phone.querySelector('.mini');
  root.querySelectorAll('.category-seg-item').forEach(el=>el.setAttribute('aria-selected',el.dataset.category===state.category));
  const mask=root.querySelector('.manual-mask');
  if(mask)root.append(mask);
  root.querySelector('[data-mini="openSettings"].identity-card')?.classList.toggle('double-id',s.admin && look.showBadge && look.tier>0);
  personalize(root,tab,look);
  if(skins[look.theme])phone.insertAdjacentHTML('afterbegin',`<canvas aria-hidden="true" class="sky-header" data-trim="${look.theme}"></canvas>`);
  paintDetails(phone);
  root.querySelector('.scroll').scrollTop=reset?0:state.offsets[tab];
  if(state.dialog)root.querySelector('.manual-sheet .sheet-close')?.focus({preventScroll:true});
}
function renderPanels(look,reset){
  const triple=isOverview();
  document.body.classList.toggle('triple',triple);
  phones().forEach((phone,i)=>{
    if(!triple && i){phone.replaceChildren();return}
    renderPanel(phone,triple?panes[i]:s.tab,look,reset);
  });
}
function closeMiniDialog(){
  const phone=activePhone(),state=ui[paneIndex(phone)];
  if(!state.dialog)return false;
  state.dialog='';
  renderPanel(phone,s.tab,appearance());
  return true;
}
function miniTap(target,event){
  const action=target.dataset.mini;
  const phone=target.closest('.phone');
  const state=ui[paneIndex(phone)], d=target.dataset;
  const draw=()=>renderPanel(phone,s.tab,appearance());
  if(action==='noop')return;
  if(sheet)closeSheet();
  if(!s.original && s.effect && event.detail)ripple(target,s.effect,event);
  switch(action){
    case 'outfits':return handle('studio','',target);
    case 'switchTab':return switchMiniTab(+d.index,phone);
    case 'openDiscover':return switchMiniTab(1,phone);
    case 'openProfile':return switchMiniTab(2,phone);
    case 'openSettings':return handle('edit','',target);
    case 'openPoints':return go('points');
    case 'openInteractions':return go('prefs');
    case 'openWorkbench':return openSheet('workbench');
    case 'selectCategory':state.category=d.category;return draw();
    case 'clearSearch':case 'applySearchHint':state.query=d.hint||'';draw();return phone.querySelector('input').focus({preventScroll:true});
    case 'openManualJoin':state.dialog='join';return draw();
    case 'joinByCode':return toast('演示模式下不会加入真实房间',phone);
    case 'openCustomTools':state.draft=[...(s.pinned||wxData.pinned)];state.dialog='custom';return draw();
    case 'movePinnedTool':{
      const index=+d.index, other=index+Number(d.delta);
      if(other<0 || other>=state.draft.length)return;
      [state.draft[index],state.draft[other]]=[state.draft[other],state.draft[index]];
      return draw();
    }
    case 'addPinnedTool':state.draft.push(d.id);return draw();
    case 'removePinnedTool':
      if(state.draft.length===1)return toast('至少保留一个常用工具',phone);
      state.draft=state.draft.filter(k=>k!==d.id);return draw();
    case 'resetCustomTools':state.draft=[...wxData.pinned];return draw();
    case 'saveCustomTools':
      s.pinned=[...state.draft];state.dialog='';renderMain();return toast('常用工具已更新',phone);
    case 'closeManualJoin':case 'closeCustomTools':return closeMiniDialog();
  }
  const id=d.id||({openNotebook:'notebook',openMemes:'memes',openGiftLedger:'giftLedger',openHolidays:'holidays',openParty:'party',openMeetups:'meetups',openBattle:'threeCard',openHoldem:'holdem',openGomoku:'gomoku',openXiangqi:'xiangqi',openZombie:'zombie'})[action];
  if(id && tool(id)){
    s.recent=[id,...(s.recent||['notebook','memes','threeCard','holidays']).filter(k=>k!==id)].slice(0,4);
    if(isOverview())phones().forEach((p,i)=>{if(panes[i]===1)renderPanel(p,1,appearance())});
  }
  toast((tool(id)?.title||target.innerText.trim().split('\n')[0])+' · 仅预览入口',phone);
}

document.addEventListener('keydown',event=>{
  if(event.target.matches('[data-mini]:not(button)') && ['Enter',' '].includes(event.key)){
    event.preventDefault();event.target.click();
  }
});
function searchInput(e){
  if(e.isComposing || !e.target.matches('.discover-search-input'))return;
  const phone=e.target.closest('.phone');
  const state=ui[paneIndex(phone)];
  state.query=e.target.value;
  const data=pageData(1,state,appearance());
  // Preserve the real input node and IME while replacing only the result list.
  const original=e.target.closest('.discover-search');
  const body=phone.querySelector('.discover-page');
  const staged=document.createElement('div');
  staged.innerHTML=wxViews.discover(data);
  original.querySelector('.discover-search-clear')?.remove();
  const clear=staged.querySelector('.discover-search-clear');
  if(clear)original.append(clear);
  while(original.nextElementSibling)original.nextElementSibling.remove();
  const placeholder=staged.querySelector('.discover-search');
  while(placeholder.nextElementSibling)body.append(placeholder.nextElementSibling);
  const lead=body.querySelector('.discover-hero');
  lead.querySelector('.panorama')?.remove();
  body.querySelectorAll('.category-seg-item').forEach(el=>el.setAttribute('aria-selected',el.dataset.category===state.category));
  personalize(body,1,appearance());
  paintDetails(body);
}
document.addEventListener('input',searchInput);
document.addEventListener('compositionend',searchInput);
overview.addEventListener('change',()=>render());
