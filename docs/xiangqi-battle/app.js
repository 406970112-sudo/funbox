(() => {
  'use strict';
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));
  const stage = $('#stage'), notes = $('#notes'), picker = $('.picker select');
  const views = $$('.device').map((device,i) => {
    device.append($('#phone').content.cloneNode(true));
    return {
      device, improved:!!i, root:$('.board-game',device), body:$('.game-view',device),
      layer:$('.layer',device), lobby:$('.lobby',device), coords:false, toast:$('.toast',device)
    };
  });
  for (const [key,file] of [['wood','gomoku/maple.jpg'],['disks','xiangqi/disks.png']]) {
    stage.style.setProperty('--'+key, 'url("'+assetUrl(file)+'")');
  }
  const prefs = {sound:true,receive:true,keep:true,muted:false};
  const draft = { mode:'friend',level:'medium',first:'host',seconds:30,name:'弈秋',title:'好友象棋局',password:'',phase:'entry',resume:false };
  const seeds = {
    play: [7067,120,8869,724],
    pick: [],
    check:[8871,1922,6051,3140,5849,4049],
    replay:[7067,118,6731,726,6437,2736,3740]
  };
  const scenes = $$('.scenes button');
  for (const b of scenes) picker.add(new Option(b.textContent,b.dataset.scene));
  picker.onchange = () => scene(picker.value);
  const cache = {};
  function sound(kind) {
    if (!prefs.sound) return;
    const set = ['check','capture'].includes(kind) ? 'xiangqi':'gomoku';
    const audio = cache[kind] ||= new Audio(assetUrl(set+'/'+kind+'.mp3'));
    audio.currentTime=0;
    audio.play().catch(()=>{});
  }
  const history = [];
  let g, saved, sceneKey, entry, search=0;
  let computer, replay, offer;
  const now = () => performance.now();
  const current = () => g.moves.length%2 ? 'black':'red';
  const clock = () => g.elapsed + (g.reason?0:Math.max(0,now()-g.since));
  function announce(v, message) {
    clearTimeout(v.hide);
    v.toast.textContent=message;
    v.toast.hidden=false;
    v.hide=setTimeout(()=>v.toast.hidden=true,1900);
  }
  function scale() {
    const remaining = innerHeight - $('.toolbar').offsetHeight -
      $('h2',views[1].device).offsetHeight - parseFloat(getComputedStyle(stage).paddingBottom) - 2;
    const space = (innerWidth - parseFloat(getComputedStyle(stage).columnGap) - 32)/2;
    stage.style.setProperty('--scale',Math.max(.61,Math.min(remaining/848,space/417,1.16)));
  }
  // Mirror utils/board-view.boardHeight. Reserve the extra strip only in the proposal.
  function size(v) {
    const viewport=$('.viewport',v.body);
    if (!viewport || !v.root.clientWidth) return;
    const match=viewport.parentNode, compact=v.root.clientHeight<=700;
    const gap=compact?6:8;
    const reserve = Array.from(match.children).reduce((sum,c) =>
      sum + (c!==viewport && c.offsetHeight ? c.offsetHeight + gap:0),0);
    const h=v.root.clientHeight - parseFloat(getComputedStyle(match).paddingBottom) - gap - reserve;
    const w=Math.floor(Math.min(560,v.root.clientWidth-16,Math.max(160,h)/1.065));
    Object.assign(viewport.style,{width:w+'px',height:Math.round(w*1.065)+'px',fontSize:w*.064+'px'});
  }
  const observer=new ResizeObserver(()=>views.forEach(size));
  views.forEach(v=>observer.observe(v.root));
  window.addEventListener('resize',scale);
  function draw(v,animate=false) {
    if (entry) return;
    const oldScroll=$('.notation-list',v.body)?.scrollTop || 0;
    v.body.innerHTML=UI.match(g,v,prefs,animate);
    if (animate && matchMedia('(prefers-reduced-motion:reduce)').matches) {
      const badge=$('.xq-flash',v.body);
      if(badge) setTimeout(()=>badge.remove(),760);
    }
    size(v);
    const list=$('.notation-list',v.body);
    if (list) {
      list.scrollTop=oldScroll;
      const item=$('.chosen',list);
      if (item) {
        const r=item.getBoundingClientRect(), l=list.getBoundingClientRect();
        const offset=Math.max(0,Math.floor((list.clientHeight-34)/68))*34;
        if (r.bottom>l.bottom || r.top<l.top) list.scrollTop=item.parentNode.offsetTop-list.firstElementChild.offsetTop-offset;
      }
    }
  }
  function repaint(animate=false) {
    views.forEach(v=>draw(v,animate));
    updateClock();
  }
  function updateClock() {
    if(entry || !g || g.reason) return;
    const sec=Math.max(0,Math.ceil(g.seconds-(now()-g.since)/1000));
    const total=UI.time(clock());
    for (const v of views) {
      $$('[data-clock]',v.body).forEach(el=>{ if(el.textContent!==total) el.textContent=total; });
      $$('[data-left]',v.body).forEach(el=>{
        el.classList.toggle('urgent',sec<=5);
        el.textContent=sec+' 秒';
      });
      const track=$('.turn-track',v.body);
      if (track) {
        track.classList.toggle('ending',sec<=5);
        track.firstElementChild.style.width=(100*sec/g.seconds)+'%';
      }
      const wait=$('[data-offer]',v.body);
      if (wait) wait.textContent=Math.max(1,Math.ceil((g.offerUntil-now())/1000));
    }
    if (g.seconds && sec===0) return finish(UI.opposite(current()),'超时');
    if (g.seconds && sec<=5 && sec!==g.prev && current()===g.me) sound('tick');
    g.prev=sec;
  }
  setInterval(updateClock,200);
  function clearPick(v) {
    clearTimeout(v.notice);
    Object.assign(v,{selected:-1,hint:-1,invalid:-1,message:'',rescue:false});
  }
  function stopReplay() {
    clearInterval(replay);
    if (g) g.auto=false;
    views.forEach(v=>v.auto=false);
  }
  function clearActions() {
    search++;
    clearTimeout(computer);
    clearTimeout(offer);
    if (g) { g.analyzing=false; g.offer=''; }
    stopReplay();
    for(const v of views) {
      clearPick(v);
      v.review=null;
    }
  }
  function close(v) {
    v.sheet='';
    v.layer.replaceChildren();
    v.body.inert=false;
    v.lobby.inert=false;
  }
  function flag(key) {
    sceneKey=key;
    entry=key==='entry';
    stage.classList.toggle('entry',entry);
    document.body.classList.toggle('in-lobby',entry);
    views[1].device.querySelector('h2').textContent=entry?'对战大厅':'优化版';
    scenes.forEach(b=>b.setAttribute('aria-pressed',b.dataset.scene===key));
    picker.value=key;
    for (const v of views) {
      close(v);
      Talk.close(v.root);
      clearTimeout(v.collapse);
      v.tray=false; v.gift=null; v.all=false;
      v.toast.hidden=true;
      v.lobby.hidden=!entry;
      v.body.hidden=entry;
      if (!entry) v.lobby.replaceChildren();
      else v.body.replaceChildren();
    }
    scale();
  }
  function show(key) {
    stage.dataset.show=key;
    $$('[data-show]', $('.versions')).forEach(b=>b.setAttribute('aria-pressed',b.dataset.show===key));
    views.forEach(size);
  }
  function start(cfg, key='play') {
    clearActions();
    flag(key);
    g={mode:'ai',level:'medium',name:'弈秋',seconds:0,first:'host',me:'red',moves:[],score:[0,0],
      elapsed:0,reason:'',since:now(),...cfg};
    g.step=g.moves.length;
    views.forEach(v=>{
      v.list=!!g.reason && v.improved && v.root.clientHeight>=620;
      if(key==='pick') v.selected=70;
    });
    repaint(key==='check');
    schedule();
  }
  function scene(key) {
    if(notes.open) show('new');
    notes.close();
    if (key==='entry') return lobby();
    if (!(key in seeds)) return;
    const data={moves:[...seeds[key]],elapsed:({play:84000,pick:0,check:109000,replay:127000})[key]};
    if(key==='replay') Object.assign(data,{winner:'red',reason:'将死',score:[1,0]});
    start(data,key);
  }
  function fresh(restart) {
    const me=restart?g.me:g.first==='random'?(Math.random()<.5?'red':'black'):UI.opposite(g.me);
    start({mode:g.mode,name:g.name,level:g.level,seconds:g.seconds,first:g.first,score:[...g.score],me});
    sound('start');
  }
  function lobby() {
    if(!entry && g && !g.reason && g.mode==='ai') {
      saved={...g,elapsed:clock(),moves:[...g.moves],analyzing:false,auto:false};
    }
    clearActions();
    flag('entry');
    draft.phase='entry';
    draft.resume=!!saved;
    const v=views[1];
    window.renderLobby(v.lobby,draft,{
      start(first) {
        const {mode,level,seconds,name}=draft;
        if (mode==='ai') saved=null;
        const me=first==='random'?(Math.random()<.5?'red':'black'):first==='host'?'red':'black';
        start({mode,level,first,seconds,name,me});
        sound('start');

      },
      resume() { if(saved) { start({...saved,since:now()}); saved=null; } },
      rules:()=>sheet(v,'rules'), history:()=>sheet(v,'history'),
      toast:msg=>announce(v,msg), home:()=>scene('play')
    });
  }
  function finish(winner,reason) {
    g.elapsed=clock();
    clearActions();
    Object.assign(g,{winner,reason,step:g.moves.length});
    if (winner) g.score[Number(winner!==g.me)]++;
    history.unshift({...g,score:[...g.score],moves:[...g.moves]});
    history.splice(12);
    if (g.mode==='ai') saved=null;
    flag('replay');
    views.forEach(v=>v.list=false);
    repaint();
    sound(!winner?'draw':winner===g.me?'win':'loss');
  }
  function expired() {
    if(!g.seconds || now()-g.since<g.seconds*1000) return false;
    finish(UI.opposite(current()),'超时');
    return true;
  }
  function move(from,to) {
    if(expired() || !XQ.move(g.moves,from,to)) return;
    clearActions();
    g.elapsed=clock();
    g.since=now();
    const next=XQ.frame(g.moves);
    if(next.reason) return finish(next.winner,next.reason);
    sound(next.check?'check':next.captured?'capture':'move');
    repaint(true);
    schedule();
  }
  async function analyze(hint) {
    const token=++search;
    const active=()=>token===search && !entry && !g.reason && (current()===g.me)===hint;
    if(hint) { g.analyzing=true; repaint(); }
    const result=await XQ.suggest(g.moves,hint?'hard':g.level,active);
    if(!active()) return;
    g.analyzing=false;
    if(!result) {
      const f=XQ.frame(g.moves);
      if(f.reason) return finish(f.winner,f.reason);
      return repaint();
    }
    if(!hint) return move(result.from,result.to);
    views.forEach(v=>{ clearPick(v); v.selected=result.from; v.hint=result.to; });
    sound('hint');
    repaint();
  }
  function schedule() {
    clearTimeout(computer);
    if(!g.reason && current()!==g.me) computer=setTimeout(()=>analyze(false),g.mode==='friend'?1200:550);
  }
  function pick(v,id) {
    if(v.tray) return action(v,'props');
    if(entry || g.reason || v.review!=null || current()!==g.me || expired()) return;
    search++;
    g.analyzing=false;
    const from=v.selected;
    if(from===id) {
      views.forEach(clearPick);
    } else if(XQ.position(g.moves)[id]?.color===g.me) {
      views.forEach(x=>{ clearPick(x); x.selected=id; });
      sound('pick');
    } else if(from>=0 && XQ.targets(g.moves,from).includes(id)) {
      return move(from,id);
    } else {
      // The baseline silently cancels the selection. Keep it only in the proposed view.
      const [old,next]=views;
      clearPick(old);
      if(from>=0 || next.selected<0) {
        const reason=XQ.explain(g.moves,from,id);
        clearPick(next);
        next.selected=from; next.invalid=id; next.message=reason;
        next.notice=setTimeout(()=>{ next.message=''; next.invalid=-1; draw(next); updateClock(); },2000);
      }
    }
    repaint();
  }
  function undo() {
    if(!XQ.undo(g.moves,g.me)) return;
    clearActions();
    g.elapsed=clock(); g.since=now();
    repaint();
    sound('undo');
  }
  function propose(action) {
    g.offer=action;
    g.offerUntil=now()+15000;
    repaint();
    offer=setTimeout(()=>{
      g.offer='';
      if(action==='draw') finish(null,'双方同意和棋');
      else { undo(); views.forEach(v=>announce(v,'好友已同意悔棋')); }
    },1150);
  }
  function jump(v,n,auto=false) {
    if(!auto) stopReplay();
    n=Math.max(0,Math.min(g.moves.length,n));
    if(n===g.moves.length) stopReplay();
    if(g.reason) { g.step=n; repaint(); }
    else { v.review=n; draw(v); updateClock(); }
  }
  function play(v) {
    const running=g.reason?g.auto:v.auto;
    const index=()=>g.reason?g.step:v.review;
    stopReplay();
    if(running) return repaint();
    if(index()>=g.moves.length) jump(v,0);
    if(g.reason) g.auto=true; else v.auto=true;
    repaint();
    replay=setInterval(()=>jump(v,index()+1,true),650);
  }
  const ruleText = [
    ['选子与走棋','点自己的棋子查看落点，再点目标走棋。点另一枚己方棋子可改选。'],
    ['棋子走法','车走直线，马走日，相走田，炮隔一子吃子。马腿、象眼被堵则不能走，相不能过河。兵卒过河可横走，不能后退。'],
    ['将军与胜负','将帅和仕士只能在九宫内活动，将帅不能照面。被将军时须先应将。被将死或无棋可走均判负。'],
    ['简化判和','同一局面且轮到同一方行棋，第三次出现时判和。连续 120 手（60 回合）没有吃子也判和。末手将死或困毙优先，不单独裁决长将、长捉。'],
    ['计时与申请','限时局每手重新计时，超时判负。好友局的悔棋、求和和再来一局需对方同意，申请期间计时继续。'],
    ['再来一局','固定先手的对局轮换先手，随机先手每局重新抽取。重新开局保留当前先手。']
  ];
  function sheet(v,kind) {
    const old=v.sheet;
    v.sheet=kind;
    const option=(action,icon,text)=>`<button data-do="${action}"><div class="${icon}"></div>${text}<div class="arrow"></div></button>`;
    const toggle=(key,icon,label,on)=>`<label><div class="${icon}"></div>${label}<input type="checkbox" role="switch" data-toggle="${key}" ${on?'checked':''}></label>`;
    let title, body, description='', footer='', confirm=false;
    const ai=g?.mode!=='friend';
    const done='<button data-do="close" class="primary full">知道了</button>';
    if(kind==='more') {
      title='对局设置';
      description='中国象棋 · '+(ai?'人机练习':'好友对战');
      body=`<div class="fields">${toggle('coords','axis-icon','显示坐标',v.coords)}
        ${ai?'':toggle('receive','sample-pick','接收互动道具特效',prefs.receive)+toggle('muted','speaker mute','本局静音',prefs.muted)+toggle('keep','list-icon','发送后保留面板 3 秒',prefs.keep)}
        ${toggle('sound','speaker','落子音效',prefs.sound)}${option('rules','book-icon','玩法规则')}</div>
        <div class="fields">${ai?option('restart','icon revert','重新开局'):''}${option('quit','exit-icon','返回大厅')}</div>`;
      footer='<button class="full risk" data-do="resign"><div class="flag-icon"></div>认输</button>'+done;
    } else if(kind==='rules') {
      title='玩法规则';
      description='中国象棋 · 红方先行';
      body='<div class="rules"><div class="legend row"><div class="dot"></div>可走<div class="ring"></div>可吃<div class="dash"></div>建议</div>'+
        ruleText.map(([h,p])=>`<div class="chapter">${h}</div>${p}`).join('')+'</div>';
      footer=old==='more'?'<button class="primary full" data-do="more">返回设置</button>':done;
    } else if(kind==='history') {
      title='历史棋局';
      description='本次预览中结束的棋局与示例棋局';
      const records=[...history,{mode:'ai',name:'弈秋',moves:seeds.replay,reason:'将死',me:'red',winner:'red',elapsed:127000}];
      body=records.map((item,i)=>`<button class="history-row" data-record="${i}">
        <div>${item.mode==='ai'?'人机练习':'好友对战'} · ${UI.name(item)}${i===history.length?'（示例）':''}
        <span class="time">${item.reason} · ${item.moves.length} 手 · ${UI.time(item.elapsed)}</span></div>
        <strong>${!item.winner?'和棋':item.me===item.winner?'胜':'负'}</strong><i class="arrow"></i></button>`).join('');
      footer=done;
    } else if(kind==='menu') {
      title='中国象棋';
      body='<div class="fields">'+option('rules','book-icon','玩法规则')+option('history','list-icon','历史棋局')+
        option('notes','icon bulb','优化说明')+'</div>';
      footer='<button data-do="close" class="full cancel">取消</button>';
    } else {
      const options={
        resign:['确认认输？',`认输后，本局由 <span>${UI.name(g)}</span> 获胜。`,'确认认输'],
        restart:['重新开局？','将覆盖当前进度，保留先手和比分。','重新开局'],
        quit:['返回大厅？',ai?'本次预览将保留练习进度，可从大厅继续。':'返回大厅将结束本次好友模拟对局。','返回大厅']
      };
      if(!options[kind]) return;
      confirm=true;
      const [heading,content,button]=options[kind];
      title=heading;
      body='<div class="confirm-copy">'+content+'</div>';
      footer=`<button class="full danger" data-do="confirm">${button}</button>
        <button class="full cancel" data-do="close">继续对局</button>`;
    }
    v.body.inert=true;
    v.lobby.inert=true;
    v.layer.innerHTML=`<div class="shade">
      <div class="sheet" role="dialog" aria-label="${title}">
        <div class="grip"></div><div class="sheet-head row">
        ${confirm?'<div class="risk-icon"><div class="flag-icon"></div></div>':''}
        <div class="sheet-title">${title}</div>
        <button class="close" data-do="close" aria-label="关闭"><div>×</div></button></div>
        ${description?'<div class="description">'+description+'</div>':''}
        <div class="sheet-body"><div class="sheet-page">${body}</div></div>${footer}
      </div></div>`;
    $('.close',v.layer).focus({preventScroll:true});
  }
  function setSound(enabled) {
    prefs.sound=enabled;
    if(enabled) sound('on');
    else Object.values(cache).forEach(a=>a.pause());
    for(const v of views) {
      const el=$('[data-toggle=sound]',v.layer);
      if(el) el.checked=enabled;
    }
    repaint();
  }
  function back(v) {
    if(Talk.close(v.root)) return;
    if(v.sheet) return close(v);
    if(v.tray) return action(v,'props');
    if(entry) {
      const dismiss=$('[data-lobby=close]',v.lobby);
      if(dismiss) return dismiss.click();
      if(draft.phase==='waiting') return $('[data-lobby=leave]',v.lobby)?.click();
      if(saved) { start({...saved,since:now()}); saved=null; }
      else scene('play');
    } else if(v.review!=null) {
      stopReplay(); v.review=null; repaint();
    } else if(g.reason) lobby();
    else sheet(v,'quit');
  }
  function action(v,key) {
    if(key==='notes') {
      if (v) close(v);
      return notes.showModal();
    }
    if(key==='closeNotes') return notes.close();
    if(key==='reset') return scene(sceneKey);
    const at=g?.reason?g.step:v.review;
    switch(key) {
      case 'props':
        clearTimeout(v.collapse);
        v.tray=!v.tray; v.all=false; v.gift=null;
        draw(v); updateClock(); break;
      case 'all':
        clearTimeout(v.collapse);
        v.all=!v.all; draw(v); updateClock(); break;
      case 'close': close(v); break;
      case 'back': back(v); break;
      case 'menu': case 'rules': case 'history': case 'more':
      case 'resign': case 'restart': case 'quit': sheet(v,key); break;
      case 'confirm': {
        const kind=v.sheet;
        close(v);
        if(kind==='resign') finish(UI.opposite(g.me),'认输');
        if(kind==='restart') fresh(true);
        if(kind==='quit') lobby();
        break;
      }
      case 'undo': if(g.mode==='friend') propose('undo'); else undo(); break;
      case 'draw': propose('draw'); break;
      case 'hint': analyze(true); break;
      case 'rescue': {
        const wasVisible=v.rescue;
        clearPick(v);
        v.rescue=!wasVisible;
        draw(v); updateClock(); break;
      }
      case 'sound': setSound(!prefs.sound); break;
      case 'last': draw(v,true); updateClock(); break;
      case 'log':
        if(!g.moves.length) return announce(v,'走出第一步后，这里会记录每手棋');
        v.review=g.moves.length; draw(v); updateClock(); break;
      case 'live': stopReplay(); v.review=null; repaint(); break;
      case 'notation':
        v.list=!v.list;
        draw(v);
        break;
      case 'prev': jump(v,at-1); break;
      case 'next': jump(v,at+1); break;
      case 'auto': play(v); break;
      case 'again': fresh(false); break;
      case 'entry': lobby(); break;
    }
  }
  const owner = el => views.find(v=>v.device.contains(el));
  document.addEventListener('click',event=>{
    const el=event.target;
    const v=owner(el);
    if(el===notes) {
      const rect=notes.getBoundingClientRect();
      if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom) notes.close();
      return;
    }
    if(el.matches('.shade')) return close(v);
    const b=el.closest('button,[data-cell]');
    if(!b || b.disabled) return;
    const data=b.dataset;
    if(data.talk) return Talk.open(v.root,data.talk);
    if(data.gift!==undefined) {
      const i=Number(data.gift);
      v.gift=i;
      if(!prefs.muted) sound('pick');
      if(!prefs.keep) v.tray=false;
      draw(v); updateClock();
      clearTimeout(v.collapse);
      if(v.tray) v.collapse=setTimeout(()=>{ if(v.tray) action(v,'props'); },3000);
      if(prefs.receive) {
        const face=$('.avatar-action',v.body);
        if(face) {
          face.insertAdjacentHTML('beforeend',UI.giftIcon(i));
          const gift=$('.gift',face);
          setTimeout(()=>gift.remove(),1050);
        }
      }
      return;
    }
    if(data.scene) return scene(data.scene);
    if(data.show) return show(data.show);
    if(data.cell!==undefined) return pick(v,+data.cell);
    if(data.jump) return jump(v,+data.jump);
    if(data.record!==undefined) {
      const rec=history[+data.record];
      return rec?start({...rec,moves:[...rec.moves],score:[...rec.score]},'replay'):scene('replay');
    }
    if(data.do) action(v,data.do);
  });
  document.addEventListener('change',({target})=>{
    const key=target.dataset.toggle;
    if(key==='coords') {
      for(const v of views) {
        v.coords=target.checked;
        const el=$('[data-toggle=coords]',v.layer);
        if(el) el.checked=v.coords;
      }
      repaint();
    } else if(key==='sound') setSound(target.checked);
    else if (['receive','muted','keep'].includes(key)) {
      prefs[key]=target.checked;
      document.querySelectorAll('[data-toggle="'+key+'"]').forEach(el=>el.checked=prefs[key]);
    }
    if(target.type==='range') jump(owner(target),Number(target.value));
  });
  document.addEventListener('input',({target})=>{
    if(target.type!=='range') return;
    // Keep the native range mounted while dragging, so pointer capture survives.
    const v=owner(target);
    stopReplay();
    if(g.reason) g.step=Number(target.value);
    else v.review=Number(target.value);
    const temp=document.createElement('div');
    for (const view of (g.reason?views:[v])) {
      temp.innerHTML=UI.match(g,view,prefs);
      for(const part of ['.viewport','.review-head','.transport span','.notation-list']) {
        const old=$(part,view.body), next=$(part,temp);
        if(old && next) old.replaceWith(next);
      }
      $('input[type=range]',view.body).value=target.value;
      size(view);
    }
  });
  document.addEventListener('keydown',e=>{
    if(notes.open) return;
    const v=owner(e.target);
    if(e.key==='Escape') {
      if(views.some(x=>x.sheet)) views.forEach(close);
      else if(!entry) { views.forEach(clearPick); repaint(); }
    } else if((e.key==='Enter'||e.key===' ') && e.target.hasAttribute('data-cell')) {
      e.preventDefault(); pick(v,+e.target.dataset.cell);
    } else if(v && !entry && (g.reason||v.review!=null) && !v.sheet && e.target.tagName!=='INPUT' &&
      (e.key==='ArrowLeft'||e.key==='ArrowRight')) {
      action(v,e.key==='ArrowLeft'?'prev':'next');
    }
  });
  show('new');
  function openScene() {
    scene(scenes.some(b=>b.dataset.scene===location.hash.slice(1))?location.hash.slice(1):'play');
  }
  addEventListener('hashchange',openScene);
  openScene();
})();
