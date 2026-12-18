(() => {
  const $ = s => document.querySelector(s);
  const {avatars,nicknames,canStart} = FriendRooms;
  const {active,evaluate,label,suit,symbol} = ThreeCard;
  const {cost,maxCost,capped,canPropose} = FriendHand;
  const live = document.querySelector('meta[name="room-service"]') !== null;
  const push = !!document.querySelector('meta[name="room-notifications"]');
  const sampleCode = '683291';
  let local,sample,access;
  const randomPassword=()=>String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000);
  const screen = $('#screen'), panel = $('#panel'), overlay = $('#overlay');
  const demoTokens = new Map();
  let draft = {title:'周末好友局',name:'小北',limit:6,cap:10,password:randomPassword(),code:'',joinPassword:'',guest:'',rename:''};
  let state,token,preview,page='create',sheet='',busy=false,timer,choice,focusBefore;
  const icons = {
    receipt:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6"/>',
    chart:'<path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M2 20h20"/>',
    send:'<path d="M3 10 21 3l-7 18-3-8-8-3Zm8 3L21 3"/>',
    scan:'<path d="M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3M8 21H5q-2 0-2-2v-3M5 12h14"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3M12 15v2"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    duel:'<path d="m4 3 4 1 11 12-3 3L4 7zM14 20l6-6m-2 4 3 3M14 7l3-3 4-1-1 4-3 3M4 14l6 6m-4-2-3 3m5-8-3 3"/>',
    team:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1a6 6 0 0 1 6-5h2a6 6 0 0 1 6 5v1m0-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5v1"/>',
    chips:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12a8 3 0 0 0 16 0V6m0 6a8 3 0 0 1-16 0"/>',
    back:'<path d="m15 5-7 7 7 7"/>',next:'<path d="m9 5 7 7-7 7"/>',
    pen:'<path d="m4 16-1 5 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0ZM15 5l4 4"/>',
    copy:'<rect x="3" y="7" width="14" height="14" rx="3"/><path d="M7 3h11q3 0 3 3v11"/>',
    plus:'<path d="M12 4v16M4 12h16"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',

    swap:'<path d="M3 7h17l-4-4M21 17H4l4 4"/>',
    eye:'<path d="M2 12q10-16 20 0-10 16-20 0"/><circle cx="12" cy="12" r="3"/>'
  };
  const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[key]+'</svg>';
  const btn = (id,text,style='',disabled=false,attr='') =>
    '<button data-do="'+id+'" class="'+style+'" '+(disabled?'disabled ':'')+attr+'>'+text+'</button>';
  const act = (id,text,style='primary',disabled=false)=>btn(id,text,'action '+style,disabled);
  const row = (...content) => '<div class="pair">'+content.join('')+'</div>';
  const cancel = () => act('dismiss','取消','');
  const photo = name => '<img class="avatar" src="../../miniprogram/assets/avatars/'+name+'.jpg" alt="">';
  const hero = '<img class="art" src="art/cards.webp" alt="">';
  const fmt = code => code.slice(0,3)+' '+code.slice(3);
  const esc = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
  const input = (key,max,placeholder,numeric=false) => '<input name="'+key+'" value="'+esc(draft[key])+
    '" maxlength="'+max+'" placeholder="'+placeholder+'" '+(numeric?'inputmode="numeric" ':'')+'autocomplete="off">';
  const rules = () => btn('rules','玩法规则 <span>封顶 '+roomCap()+' 分 · 每回合 30 秒 '+icon('next')+'</span>','box rule-link');
  const foot = (html,hint='') => '<div class="bottom">'+(hint?'<div class="hint">'+hint+'</div>':'')+'<div>'+html+'</div></div>';
  const freeName = r => nicknames.find(n=>!r.members.some(m=>m.name===n)) || '新朋友';
  const freeAvatar = r => avatars.find(a=>!r.members.some(m=>m.avatar===a));
  const mine = () => state.members[state.me];
  const host = () => state.me === 0;
  const inviteURL = () => FriendInvites.link(state);

  function notify(text) {
    const el=$('#notice');
    el.textContent=text;
    el.hidden=false;
    clearTimeout(timer);
    timer=setTimeout(()=>el.hidden=true,2400);
  }

  function header(title,back=true) {
    const settle=(page==='table'||page==='lobby') && host() && (page==='table'||state.records.length);
    const left=page==='final'?btn('home',icon('back'),'',false,'aria-label="返回首页"'):
      back?btn('back',icon('back'),'',false, 'aria-label="返回"'):'<span></span>';
    $('header').innerHTML=left+'<h1>'+title+'</h1>'+(settle?
      btn('rate',icon('receipt')+'总结算','quick-settle'+(state.records.length?'':' muted')):
      btn('info','<img src="../../miniprogram/assets/icons/wechat.png" alt="">','wechat',false,'aria-label="原型说明"'));
  }

  function entry() {
    const create=page==='create';
    header('炸金花',false);
    return '<div class="page entry"><div class="banner"><div><h2>好友对战</h2><p>3～8 人 · 邀请好友一起玩</p></div>'+hero+'</div>'+
      '<div class="tabs">'+btn('createTab','创建房间',create?'on':'')+btn('joinTab','加入房间',create?'':'on')+'</div>'+
      (create ?
        '<div class="box fields"><label>房间名称<span>'+input('title',12,'输入房间名称')+icon('pen')+'</span></label>'+
        '<label>我的昵称<span>'+photo(avatars[0])+input('name',6,'输入昵称')+icon('pen')+'</span></label>'+
        '<label>房间密码<span>'+input('password',6,'4～6 位数字',true)+icon('pen')+'</span></label></div>'+
        '<div class="box limits"><h3>人数上限</h3><div class="numbers">'+
        [3,4,5,6,7,8].map(n=>btn('limit',n+'人',n===draft.limit?'on':'',false,'data-n="'+n+'" aria-pressed="'+(n===draft.limit)+'"')).join('')+
        '</div><p>满 3 人且全员准备即可开局</p></div>'+
        '<div class="box cap-row"><label>单次封顶<input name="cap" type="number" min="2" max="999" value="'+draft.cap+'"> 分</label>'+
        '<span id="caps">闷牌 ≤ '+draft.cap/2+' · 看牌 ≤ '+draft.cap+'</span></div>'+rules()+
        foot((live?'':act('ruleDemo','规则演示',''))+act('create','创建房间')):
        '<div class="box scan-entry"><img class="scanner-art" src="../../miniprogram/assets/icons/scan-clay.png" alt="">'+
        '<h3>扫一扫，加入好友牌局</h3><p>扫描房主出示的房间邀请码</p>'+
        act('scan',icon('scan')+'扫码加入')+'<small>扫码后确认昵称即可入桌</small></div>'+
        btn('manual','<img src="../../miniprogram/assets/icons/keyboard-clay.png" alt="">输入房间码加入'+icon('next'),'box join-method secondary')+
        '<div class="join-note">收到好友邀请？点击微信里的小程序卡片即可加入<small>游客也可加入，无需注册</small></div>'
      )+'</div>';
  }

  function invitation(r) {
    return '<div class="banner invitation"><img class="art" src="art/share.webp" alt=""><div><h3>'+r.title+
      '</h3><p>炸金花 · '+r.limit+' 人房</p><span>等待加入</span></div></div>';
  }
  function guestPage() {
    header('好友邀请');
    return '<div class="page guest"><div class="box welcome">'+photo(preview.members[0].avatar)+
      '<h3>'+preview.members[0].name+' 邀请你一起玩炸金花</h3>'+invitation(preview)+
      '<div class="verified">'+icon('check')+'邀请已验证，无需房间码和密码</div>'+
      '<div class="mini-people">'+preview.members.map(m=>photo(m.avatar)).join('')+'<span>'+preview.members.length+' / '+preview.limit+' 人已入座</span></div></div>'+
      '<div class="box fields"><label>我的昵称<span>'+photo(freeAvatar(preview))+input('guest',6,'输入昵称')+icon('pen')+'</span></label></div>'+
      rules()+foot(act('join','确认加入'),'确认后进入房间')+'</div>';
  }

  function lobby() {
    const {members,limit,code,title}=state;
    const n=members.length,ready=members.filter(m=>m.ready).length,full=n===limit;
    const unready=members.filter(m=>!m.ready);
    header('等待开局');
    const seats=Array.from({length:limit},(_,i)=>{
      const m=members[i];
      if(!m) return host()?btn('share','<span class="empty">'+icon('plus')+'</span>点此喊人','member vacant'):
        '<div class="member vacant"><span class="empty"></span>等牌友入座</div>';
      const status=i===0?'房主':m.ready?'已准备':'未准备';
      const editable=i===state.me && !state.records.length;
      const person=photo(m.avatar)+'<b>'+m.name+(i===state.me?' (我)':'')+(editable?icon('pen'):'')+'</b>'+
        '<small class="'+(i===0?'owner':m.ready?'yes':'no')+'">'+status+'</small>';
      return editable?btn('rename',person,'member',false,'aria-label="修改昵称"'):'<div class="member">'+person+'</div>';
    }).join('');
    const hint=n<3?'还需 '+(3-n)+' 位好友入座':unready.length?
      (unready.length===1?'等待'+unready[0].name+'准备':'还有 '+unready.length+' 位好友未准备'):
      (host()?'全员已准备，可以开局了':'全员已准备，等待房主开局');
    const previous=state.records.length?btn('scores',icon('chart')+'总战绩 · '+state.records.length+' 局','link'):'';
    const demo=!live?'<div class="demo">'+btn('views',icon('swap')+' 切换视角','link')+previous+
      (host() && !full ? btn('fill',n<3?'模拟好友入座':'模拟坐满','link'):'')+
      (host() && unready.length?btn('readyAll','模拟全员准备','link'):'')+'</div>':previous;
    const start=host()?act('start','开始游戏','primary',!canStart(members)):
      act('ready',mine().ready?'取消准备':'准备',mine().ready?'':'primary');
    return '<div class="page lobby"><div class="banner"><div><h2>'+title+'</h2>'+
      btn('copy','房间码 <strong>'+fmt(code)+'</strong> '+icon('copy'),'room-code')+
      (host()?btn('copyPassword',icon('lock')+'密码 '+state.password+' '+icon('copy'),'room-password'):'')+'</div>'+
      (host()&&!full?btn('invite','<canvas id="ticket" aria-label="放大邀请二维码"></canvas><small>点击放大</small>','ticket'):hero)+'</div>'+
      '<section class="box members"><div class="heading"><h3>房间成员 '+n+'/'+limit+'</h3><span>'+ready+' 人已准备</span></div>'+
      '<div class="grid '+(limit===4 || limit>6?'four':'')+'">'+seats+'</div></section>'+rules()+demo+
      foot((full||!host()?'':act('share',icon('send')+'分享邀请',!canStart(members)?'primary':''))+start,hint)+'</div>';
  }
  const positions={
    3:[[23,23.6],[77,23.6]],
    4:[[16.5,40],[50,20],[83.5,40]],
    5:[[15,44],[30,21],[70,21],[85,44]],
    6:[[16,48],[17.5,26.5],[50,19.8],[82.5,26.5],[84,48]],
    7:[[14,52],[14,34.8],[33,19.8],[67,19.8],[86,34.8],[86,52]],
    8:[[14,52.4],[14,36.4],[21,20.4],[50,19.8],[79,20.4],[86,36.4],[86,52.4]]
  };
  const backs='<div class="fan">'+'<div class="card back"></div>'.repeat(3)+'</div>';
  const red=c=>suit(c)%2?'red':'';
  const signed=n=>(n>0?'+':'')+n;
  const roomCap = () => page==='guest'?preview.cap:state?.cap || draft.cap;
  const clockBar = '<div class="timebar"><span></span></div>';
  const counter = '<span class="clock"></span>';
  function nextHandAction(g) {
    const poll=g.rematch;
    if (poll) return act('continuePanel',poll.declined!==null?'续局未成':
      poll.yes.includes(state.me)?'续局进度 '+poll.yes.length+'/'+g.players.length:'回应续局邀请');
    if (host()) return act('rematch','发起下一局');
    return live?act('dismiss','等待房主发起','',true):act('switchHost','切回房主');
  }
  function controls(g,me) {
    if (g.result) return act('result','本局结果','')+nextHandAction(g);
    if (g.vote) return act('poll','全场比牌 · '+g.vote.yes.length+'/'+active(g).length);
    if (me!==g.turn) return !live?act('switchTurn','切到'+g.players[g.turn].name+'的视角'):
      act('history','等待'+g.players[g.turn].name+'行动 · 查看记录','');
    const available=g.round>1;
    const compare=act('duels',icon(available?'duel':'lock')+'比牌','duels'+(available?' available':''));
    if (g.phase==='choosing') return '<span class="paid-note">'+icon('check')+'已扣 '+cost(g)+' 分</span>'+
      act('cancelDuel','不比了','')+act('compare','继续选对手');
    return act('fold','弃牌','danger')+compare+act('bet','跟注 '+cost(g)+' 分');
  }
  function table() {
    const {me,game:g}=state;
    const p=g.players[me], n=g.players.length, end=g.result, turn=g.turn===me;
    const player=g.players[g.turn];
    header('炸金花');
    $('main').dataset.size=n;
    const seats=positions[n].map(([x,y],idx)=>{
      const m=g.players[(idx+me+1)%n],playing=!g.vote && g.turn===m.id;
      const tag=g.rematch?replyLabel(g.rematch,m.id):m.out || (g.vote ? g.vote.yes.includes(m.id)?'同意':'待表决':playing?'行动中 '+counter:m.last);
      return '<div style="left:'+x+'%;top:'+y+'%" class="seat '+(playing?'playing':m.out&&!g.rematch?'out':'')+'">'+
        '<div class="portrait">'+photo(m.avatar)+'<span class="seen '+(m.seen?'open':'')+'">'+(m.seen?'已看':'闷牌')+'</span></div>'+
        '<div class="label"><b>'+m.name+'</b><strong class="points">'+m.balance+'</strong></div>'+
        '<div class="holding">'+backs+(tag?'<span class="tag">'+tag+'</span>':'')+'</div></div>';
    }).join('');
    const hand=p.cards?'<div class="fan">'+p.cards.map(c=>'<div class="card face '+red(c)+'"><b>'+label(c)+
      '<small>'+symbol(c)+'</small></b><span>'+symbol(c)+'</span></div>').join('')+'</div><span class="type">'+evaluate(p.cards).type+'</span>':
      turn && !g.vote && g.phase!=='choosing'?btn('look',backs+'<span class="look">'+icon('eye')+'看牌</span>'):backs;
    const status=end?'本局结束':g.vote?'表决中':turn?'轮到你了':player.name+'行动中';
    return '<div id="bar"><span>封顶 '+g.cap+' · 闷 '+g.level+' / 看 '+(g.level*2)+'</span>'+
      (!live?btn('views',icon('swap')+' '+p.name,'link'):'<span>'+p.name+'</span>')+'</div>'+
      '<nav><strong>第 '+g.number+' 局 · 第 '+g.round+' 轮</strong>'+btn('rules','玩法')+'<i></i>'+btn('history','记录')+'<i></i>'+btn('scores',icon('chart')+'总战绩','link')+'</nav>'+
      '<img class="board" src="art/blue-table.svg" alt="">'+seats+
      '<div class="pot"><img src="../zhajinhua-game-v2/art/pot.webp" alt="">本局底池<strong>'+ (end?end.amount:g.pot)+'</strong>'+
      (!end && capped(g)?'<small>已封顶</small>':'')+'</div>'+
      '<div id="hand">'+hand+'</div><div class="dock">'+(end?'':clockBar)+
      '<div id="profile" class="'+(turn&&!g.vote?'playing':'')+'"><div class="portrait">'+photo(p.avatar)+'</div><div>我 · '+(p.seen?'已看':'闷牌')+'<strong class="points">'+p.balance+'</strong></div></div>'+
      '<div id="status"><b>'+status+'</b>'+(end?'':counter)+'</div>'+
      '<div id="paid">'+(end?'净分 '+signed(p.balance-100):'已投入 '+p.paid+'<small>'+(p.blindFirst?'已闷一轮':p.seen||p.out?'无喜钱资格':'首轮闷牌才有资格')+'</small>')+
      '</div><footer>'+controls(g,me)+'</footer></div>';
  }

  function actionLog(g) {
    return '<h3>行动记录</h3><p>从新到旧 · 右侧为当时底池</p>'+
      g.events.slice().reverse().map(e=>'<div class="line event"><small>第'+e.round+
        '轮</small><span>'+e.text+'</span><em class="end">'+e.pot+'</em></div>').join('');
  }

  function ledger(g,me) {
    const p=g.players[me];
    const rewards=g.events.filter(e=>e.type==='bonus');
    return '<div class="breakdown"><strong>我的净分 '+signed(p.balance-100)+'</strong><p>投入 −'+p.paid+'　分池 +'+p.share+'　喜钱 '+signed(p.bonus)+'</p></div>'+
      bonusRows(g,me,rewards);
  }
  function bonusRows(g,me,rewards) {
    return (rewards.length?'<h3>喜钱明细</h3>'+rewards.map(e=>'<div class="reward"><b>'+g.players[e.receiver].name+' · '+e.kind+'</b><em>+'+e.total+
        ' 分</em><small>首轮闷牌 · 每人 '+e.each+' × '+(g.players.length-1)+' 人</small>'+
        (g.players[e.receiver].share===0?'<small>未赢得底池，仍可领取喜钱</small>':'')+'</div>'+
        g.transfers.filter(t=>t.to===e.receiver).map(t=>'<div class="transfer '+([t.from,t.to].includes(me)?'related':'')+'">'+
          '<span>'+g.players[t.from].name+(me===t.from?'（我）':'')+' −'+t.amount+'</span>'+icon('next')+
          '<span>'+g.players[t.to].name+(me===t.to?'（我）':'')+' +'+t.amount+'</span></div>').join('')).join(''):
        '<p>本局无人满足喜钱条件。</p>');
  }

  let detailId,detailRound,scoreTab='players',roundBack='scores',rate='1',checkedVersion;
  const {totals,formatCNY,calculate}=FriendLedger;
  const tint=num=>num>0?'gain-text':num<0?'loss-text':'flat-text';
  const points=num=>'<b class="'+tint(num)+'">'+signed(num)+'</b>';
  const money=cents=>(cents>0?'+':'')+formatCNY(cents);
  const historyArt='<img src="../../miniprogram/assets/illustrations/history-entry.png" alt="">';
  const selectRow=(action,id,html,style)=>btn(action,html,style,false,'data-n="'+id+'"');
  function person(p) {
    const left=!state.members.some(m=>m.pid===p.pid);
    const note=left?'已离桌':p.pid===mine().pid?'我':'';
    return '<span class="person">'+photo(p.avatar)+'<span>'+p.name+
      (note?'<small>'+note+'</small>':'')+'</span></span>';
  }
  function scoreHero(list,final=false) {
    const me=list.find(p=>p.pid===mine().pid);
    return '<section class="score-hero"><div><small>'+state.title+' · '+state.records.length+' 局</small>'+
      '<strong>'+(me?(final?money(me.amount):signed(me.net)+' 分'):'未参局')+'</strong>'+
      '<span>'+(me?(final?'我的总分 '+signed(me.net)+' · 每分 '+formatCNY(state.final.cents):
        '我的累计 · 牌局 '+signed(me.base)+'　喜钱 '+signed(me.bonus)):'本桌共 '+list.length+' 人参与')+
      '</span></div>'+historyArt+'</section>';
  }
  const scoreHead=title=>'<div class="stat-line stat-head"><span>'+title+'</span><span>牌局</span><span>喜钱</span><span>净分</span><i></i></div>';
  const cells=p=>points(p.base)+points(p.bonus)+points(p.net)+icon('next');
  function standings(list) {
    return scoreHead('玩家')+list.map(p=>selectRow('playerScore',p.pid,person(p)+cells(p),'stat-line')).join('');
  }
  function byRound() {
    return state.records.slice().reverse().map(r=>{
      const winners=r.players.filter(p=>p.won).map(p=>p.name).join('、');
      const me=r.players.find(p=>p.pid===mine().pid);
      return selectRow('roundScore',r.number,'<span><b>第 '+r.number+' 局</b><small>'+winners+' 赢得底池 '+r.pot+' 分</small></span>'+
        (r.bonuses.length?'<span class="bonus-label">'+r.bonuses.map(b=>b.kind).join(' / ')+'</span>':'')+
        '<span class="round-mine"><small>我的净分</small>'+(me?points(me.net):'未参与')+'</span>'+icon('next'),'round-line');
    }).join('');
  }
  function scoreDialog() {
    const list=totals(state.records);
    if(!list.length) return ['总战绩','<p>第一局结束后，这里会显示所有玩家的牌局输赢和喜钱。</p>'+row(act('dismiss','知道了'))];
    const body=scoreHero(list)+'<div class="tabs report-tabs">'+
      btn('byPlayer','玩家汇总',scoreTab==='players'?'on':'')+btn('byRound','逐局明细',scoreTab==='rounds'?'on':'')+'</div>'+
      (scoreTab==='players'?standings(list)+'<p class="report-note">牌局分为分得的底池减去投入，净分已含喜钱。</p>':byRound());
    const settle=host()&&!state.final&&(!state.game || state.game.result);
    return ['总战绩',body+(settle?row(act('dismiss','返回',''),act('rate','总结算')):'')];
  }
  function playerDialog() {
    const player=totals(state.records).find(p=>p.pid===detailId);
    return [player.name+'的战绩','<div class="personal">'+photo(player.avatar)+'<div>参与 '+player.count+' 局 · 赢得底池 '+player.wins+' 次'+
      '<small>牌局 '+signed(player.base)+'　喜钱 '+signed(player.bonus)+'</small></div>'+points(player.net)+'</div>'+
      scoreHead('局次')+state.records.slice().reverse().map(r=>{
        const p=r.players.find(item=>item.pid===detailId);
        return p?selectRow('roundScore',r.number,'<span>第 '+r.number+' 局</span>'+cells(p),'stat-line'):'';
      }).join('')+row(act('backScores','返回总战绩',''))];
  }
  function roundDialog() {
    const r=state.records.find(item=>item.number===detailRound);
    const focus=roundBack==='playerScore'?detailId:mine().pid;
    const me=r.players.findIndex(p=>p.pid===mine().pid);
    return ['第 '+r.number+' 局明细','<p>底池 '+r.pot+' 分 · '+r.players.filter(p=>p.won).map(p=>p.name).join('、')+' 胜出</p>'+
      scoreHead('玩家')+r.players.map(p=>'<div class="stat-line '+(p.pid===focus?'focused':'')+'">'+person(p)+
      points(p.base)+points(p.bonus)+points(p.net)+'</div>').join('')+
      '<div class="round-bonus">'+bonusRows(r,me,r.bonuses)+'</div>'+
      row(act(roundBack,roundBack==='playerScore'?'返回个人战绩':'返回总战绩',''))];
  }
  function amountTable(list,final) {
    return '<div class="amount-row stat-head"><span>玩家</span><span>累计净分</span><span>'+(final?'结算金额':'预计金额')+'</span></div>'+
      list.map(p=>'<div class="amount-row">'+person(p)+points(p.net)+'<b class="'+tint(p.amount)+'">'+
        (p.amount===undefined?'—':money(p.amount))+'</b></div>').join('');
  }
  const rounding='<p class="report-note">有不足一分钱的尾差，按入座顺序分配，合计为零。</p>';
  function updateRate() {
    let preview,error='';
    try {preview=calculate(state.records,rate);} catch(e) {error=e.message;}
    $('#rateError').textContent=error;
    $('#estimate').innerHTML=amountTable(preview?.rows || totals(state.records),false)+(preview?.rounded?rounding:'');
    $('[data-do="review"]').disabled=!!error;
    panel.querySelectorAll('[data-do="setRate"]').forEach(el=>el.classList.toggle('on',!!preview && Number(el.dataset.n)===preview.cents));
  }
  function rateDialog() {
    const unfinished=state.game&&!state.game.result;
    return ['总结算','<p>已完成 '+state.records.length+' 局 · 仅房主可设置每分金额</p>'+
      '<label class="unit-input">每分金额<span>¥</span><input inputmode="decimal" name="rate" maxlength="8" value="'+esc(rate)+'" placeholder="1" aria-label="每分金额">元 / 分</label>'+
      '<div class="rates">'+[10,50,100,200].map(v=>selectRow('setRate',v,v/100+' 元','')).join('')+'</div>'+
      '<div id="rateError" role="alert"></div><div id="estimate"></div>'+
      '<p class="warn-note">'+(unfinished?'第 '+state.game.number+' 局尚未结束，散房将舍弃本局。':'')+
      '确认后全桌只读，金额仅供核对。</p>'+row(cancel(),act('review','核对并结算'))];
  }
  function finalPage() {
    header('总结算',false);
    const {rows,rounded,excluded,cents}=state.final;
    return '<div class="page final-page">'+scoreHero(rows,true)+
      '<section class="box final-list"><div class="heading"><h3>全桌结算</h3><span>'+rows.length+' 人 · 已散房</span></div>'+
      amountTable(rows,true)+'</section>'+
      (rounded?rounding:'')+(excluded?'<p class="report-note">第 '+excluded+' 局未完成，未计入本次结算。</p>':'')+
      btn('scores','查看总战绩与喜钱明细 '+icon('next'),'box rule-link')+
      foot(act('copyFinal',icon('copy')+'复制结算单','')+act('poster',icon('send')+'分享战绩'),'每分 '+formatCNY(cents)+' · 仅作记录，未发起付款')+'</div>';
  }
  let reportData,reportOptions;
  const brand=new Image();
  brand.src="../../miniprogram/assets/icons/funbox-logo.png";
  function drawPoster() {
    const logo=brand.complete && brand.naturalWidth && (brand.src.startsWith('data:') || location.protocol!=='file:');
    FriendPoster.draw($('#posterCanvas'),reportData,reportOptions,logo?brand:null);
  }
  brand.onload=()=>{if(sheet==='poster')drawPoster();};
  function posterDialog() {
    const themes=Object.values(ScorePoster.POSTER_THEMES).map(({key,label},i)=>
      btn('theme',label,key===reportOptions.theme?'on':'',false,'data-n="'+i+'" aria-pressed="'+(key===reportOptions.theme)+'"')).join('');
    const toggle=(id,text,disabled=false)=>btn(id,text+'<i></i>','poster-toggle',disabled,
      'role="switch" aria-checked="'+(!disabled && reportOptions[id])+'"');
    return ['分享战绩','<div class="themes">'+themes+'</div>'+
      '<div class="poster-scroll"><canvas id="posterCanvas" role="img"></canvas></div>'+
      '<div class="poster-settings">'+toggle('showMoney','显示金额')+
      (reportData.settlementTransfers?toggle('showTransfers','转账建议',!reportOptions.showMoney):'')+'</div>'+
      row(act('savePoster','保存图片',''),act('sharePoster',icon('send')+'发给好友 / 微信群'))];
  }
  async function exportPoster(share) {
    // 保留本次点击的用户手势，避免异步编码结束后系统分享菜单被拦截。
    const png=$('#posterCanvas').toDataURL('image/png');
    if(!png.startsWith('data:image/png')) throw Error('战报生成失败，请重试');
    const name='好友对战战报.png';
    if(share && navigator.share && navigator.canShare) {
      const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
      const files=[new File([bytes],name,{type:'image/png'})];
      try {if(navigator.canShare({files})) {await navigator.share({files});return;}}
      catch(e) {if(e.name==='AbortError')return;}
    }
    const a=document.createElement('a');
    a.href=png;
    a.download=name;
    a.click();
    notify(share?'当前浏览器无法直接分享，已下载战报，可转发到微信':'已下载战报图片');
  }

  function statementText() {
    const {rows,cents}=state.final;
    return [state.title+' · 总结算',state.records.length+' 局 · 每分 '+formatCNY(cents),...rows.map(p=>
      p.name+(state.members.some(m=>m.pid===p.pid)?'':'（已离桌）')+'　牌局 '+signed(p.base)+'　喜钱 '+signed(p.bonus)+
      '　净分 '+signed(p.net)+'　'+money(p.amount)),'仅作记录，未发起付款'].join('\n');
  }

  function replyLabel(poll,id) {
    if(poll.declined===id) return '不继续';
    if(poll.yes.includes(id)) return id===poll.yes[0]?'已发起':'已同意';
    return poll.declined==null?'待回应':'已结束';
  }

  function responseList(players,poll) {
    const demo=!live && poll.declined==null;
    const seats=players.map(p=>{
      const agreed=poll.yes.includes(p.id);
      const decision=(id,label)=>btn(id,label,'',false,'data-n="'+p.id+'" aria-label="'+p.name+' '+label+'"');
      const body=demo&&!agreed?
        decision('simulateNo','不同意')+decision('simulateYes','同意'):
        '<small class="'+(agreed?'agreed':poll.declined===p.id?'refused':'')+'">'+replyLabel(poll,p.id)+'</small>';
      return '<div class="reply">'+photo(p.avatar)+'<b>'+p.name+(p.id===state.me?'（我）':'')+'</b>'+body+'</div>';
    }).join('');
    return (demo?'<div class="preview-label">单机演示 · 可任选玩家回应</div>':'')+
      '<div class="replies'+(demo?' simulated':'')+'">'+seats+'</div>';
  }

  function poll(g) {
    const remaining=active(g);
    const canVote=!g.players[state.me].out && !g.vote.yes.includes(state.me);
    return ['全场比牌 '+g.vote.yes.length+'/'+remaining.length,
      '<p>'+g.players[g.turn].name+' 申请立即开牌。在局玩家可同时表决，全员同意才开牌。一人拒绝或超时，继续原回合。</p>'+
      responseList(remaining,g.vote)+(!live?row(act('simulateAll','模拟全员同意')):
        canVote?row(act('no','不同意',''),act('yes','同意开牌')):
        '<p>等待其他玩家表决</p>')];
  }
  function continuePanel(g) {
    const poll=g.rematch;
    const stopped=poll.declined!==null;
    const waiting=poll.yes.includes(state.me);
    const title=stopped?'本次续局已结束':host()?'等待好友回应':waiting?'已同意继续':'一起再来一局？';
    const hint=stopped?g.players[poll.declined].name+' 选择不继续，本局结果已保留。':
      g.players[0].name+' 已邀请全桌好友。大家可同时回应，全员同意后自动发牌。';
    let actions;
    if(!live && !stopped) actions=row(host()?act('return','取消并回房',''):act('result','本局结果',''),act('simulateAll','模拟全员同意'));
    else if(!stopped && !waiting) actions=row(act('decline','不继续',''),act('accept','同意继续'));
    else actions=row(host()?act('return',stopped?'返回房间':'取消并回房',''):act('result','本局结果',''),
      host()?act('result','本局结果'):!live?act('switchHost','切回房主'):act('dismiss','回到牌桌'));
    const starter=g.players[(g.result.winners[0]+1)%g.players.length];
    const summary=stopped?'第 '+g.number+' 局已结算':'第 '+(g.number+1)+' 局 · '+starter.name+' 先行动';
    return [title,'<p>'+hint+'</p><div class="rematch-info"><b>'+summary+'</b>'+
      '<em>'+poll.yes.length+' / '+g.players.length+' 同意</em></div>'+responseList(g.players,poll)+actions];
  }

  function betOptions(g) {
    const min=cost(g),max=maxCost(g);
    const regular=choice===null || choice===min;
    const pick=(price,text,style,selected)=>btn('pick',text,style+(selected?' chosen':''),false,
      'data-n="'+price+'" aria-pressed="'+selected+'"');
    const items=[];
    for(let price=Math.floor(min)+1;price<=max;price++) items.push(price);
    if (max>min && !items.includes(max)) items.push(max);
    const shortcut=items.length>16;
    if(shortcut) items.pop();
    return ['选择跟注方式',
      pick(min,'<span class="radio">'+(regular?icon('check'):'')+'</span>普通跟注<span class="end">'+min+' 分</span>','line choice regular',regular)+
      (items.length?'<div class="raise-label"><b>加注</b><small>本次给分总数 · '+(g.players[state.me].seen?'看牌':'闷牌')+'上限 '+max+' 分</small></div>'+
        (shortcut?'<div class="raised-limit">'+pick(max,'直接封顶 · '+max+' 分','',choice===max)+'</div>':'')+
        '<div class="raise-grid">'+items.map(price=>pick(price,price+' 分','',choice===price)).join('')+'</div>'+
        '<p class="bet-hint">确认后直接轮到下一位。</p>':
        '<p class="bet-hint">已封顶，确认跟注后直接轮到下一位。</p>')+
      row(cancel(),act('submitBet',regular?'确认跟注 '+min+' 分':'确认加注 '+choice+' 分'))];
  }
  function route(id,symbol,title,hint,locked=false,amount='') {
    return btn(id,'<span class="route-icon">'+icon(symbol)+'</span><span>'+title+'<small>'+hint+'</small></span>'+
      (amount?'<strong class="duel-cost">'+amount+'</strong>':'')+
      icon(locked?'lock':'next'),'route',locked);
  }
  function duelOptions(g) {
    const locked=g.round===1;
    const mode=g.players[state.me].seen?'已看牌':'闷牌';
    const hint=locked?'第二轮起可发起':mode+' · 点击扣分后选对手';
    const canVote=canPropose(g);
    const voteHint=locked?(capped(g)?'已封顶，需等首轮结束':'首轮结束且封顶后可申请'):
      g.proposed?'本回合已申请过全场比牌':canVote?'已封顶，需所有在局玩家同意':'达到封顶后可申请';
    return ['选择比牌方式',
      route('compare','duel','一对一比牌',hint,locked,locked?'':cost(g)+' 分')+
      route('propose','team','全场比牌',voteHint,!canVote)+
      (locked?row(act('dismiss','返回牌桌','')):'')];
  }

  function render() {
    const prev=screen.scrollTop;
    $('main').dataset.page=page;
    screen.innerHTML=page==='final'?finalPage():page==='table'?table():page==='lobby'?lobby():page==='guest'?guestPage():entry();
    if($('#ticket')) FriendInvites.draw($('#ticket'),inviteURL());
    screen.scrollTop=prev;
    updateClock();
  }
  function options(items,submit) {
    return '<div class="'+(items.length>=5?'targets':'options')+'">'+items.map(([i,text])=>
      btn('pick',text+'<span class="end">'+(i===choice?'✓':'')+'</span>','line choice '+(i===choice?'chosen':''),false,'data-n="'+i+'"')
    ).join('')+'</div>'+row(act('dismiss','回牌桌',''),act('confirm',submit,'primary',choice==null));
  }
  function dialog() {
    const g=state?.game;
    switch(sheet) {
      case 'poster':return posterDialog();
      case 'scores':return scoreDialog();
      case 'roundScore':return roundDialog();
      case 'playerScore':return playerDialog();
      case 'rate':return rateDialog();
      case 'confirmFinal':return ['确认结算并解散？','<p>按每分 '+formatCNY(FriendLedger.parseYuanToCents(rate))+
        ' 汇总 '+state.records.length+' 局。'+(g&&!g.result?'正在进行的第 '+g.number+' 局将舍弃。':'')+
        '结算后房间结束，所有人只能查看，无法再修改。</p>'+row(act('editRate','再看看',''),act('settle','确认并结算','danger'))];
      case 'ruleDemo':return ['选择演示场景',
        '<div class="demo-sizes"><b>蓝色牌桌 · 选择人数直接入座</b><div class="numbers">'+
          [3,4,5,6,7,8].map(n=>selectRow('demoTable',n,n+' 人','')).join('')+'</div></div>'+
        route('demoReport','chart','总战绩与总结算','4 人 · 6 局 · 查看喜钱、分享战绩')+
        route('demoBet','chips','跟注、加注与一对一比牌','第二轮 · 闷牌 1 分，已看牌 2 分')+
        route('demoCap','duel','封顶与全场比牌','第二轮 · 已封顶，可发起全场表决')+
        route('demoNext','team','牌桌续局','小芸获胜 · 下一局由阿哲先行动')];
      case 'info':return ['好友对战原型',live?
        '<p>本机联调中，点击模拟的微信消息卡片会打开好友窗口。每个窗口代表一位好友。</p>':
        '<p>当前为单机演示。可以模拟好友加入，也可以切换视角逐个准备和出牌。刷新会清空房间，邀请不会发送到微信。</p>'];
      case 'share':return ['好友收到的邀请',
        '<div class="mock-chat">'+photo(mine().avatar)+'<div><small>'+mine().name+'</small>'+
        btn('openCard','<span class="card-brand"><i>盒</i>你的功能盒</span>'+
          '<strong>邀请你加入「'+state.title+'」</strong>'+
          '<span class="card-cover"><span>炸金花<small>'+state.members.length+' / '+state.limit+' 人已入座</small></span>'+hero+'</span>'+
          '<span class="card-source">小程序</span>','message-card')+'</div></div>'+
        '<p class="report-note">微信消息模拟 · 点卡片直接入座</p>'];
      case 'rename':return ['修改昵称','<div class="join manual">'+input('rename',6,'输入昵称')+'</div>'+row(cancel(),act('saveName','保存'))];
      case 'invite':return ['扫码邀请','<div class="invite-card"><h3>'+state.title+'</h3>'+
        '<p>'+state.members.length+' / '+state.limit+' 人 · 封顶 '+state.cap+' 分</p>'+
        '<canvas id="qr" aria-label="房间邀请二维码"></canvas><b>扫码加入，无需输入密码</b>'+
        '<p>'+(live?'本机联调 · 仅限这台电脑上的窗口':'本页模拟邀请 · 不会发送给微信好友')+'</p></div>'+
        '<div class="stack">'+act('saveQR','保存二维码','outline')+
          (live?'':act('readQR','模拟扫码入房'))+'</div>'];
      case 'manual':return ['输入房间码加入','<p>没有邀请码时，也可以手动加入</p>'+
        '<div class="join manual"><label>房间码'+input('code',6,'输入 6 位房间码',true)+'</label>'+
        '<label>房间密码<input type="password" inputmode="numeric" name="joinPassword" value="'+esc(draft.joinPassword)+'" maxlength="6" placeholder="输入 4～6 位数字密码" autocomplete="off"></label>'+
        '<label>你的昵称'+input('guest',6,'输入本局昵称')+'</label></div>'+
        (!live?btn('fillExample','填入演示房间信息','link'):'')+row(cancel(),act('manualJoin','立即加入'))];
      case 'scan':return ['扫码加入','<div class="scan-box"><video id="camera" autoplay playsinline muted hidden></video>'+
        (live?'<img src="../../miniprogram/assets/icons/scan-clay.png" alt="">':'<canvas id="qr" aria-label="演示邀请二维码"></canvas>')+
        '<p id="scanHint">'+(live?'对准好友的邀请二维码，或从相册选择图片':'可识别上方演示房间的二维码')+'</p></div>'+
        '<input hidden type="file" accept="image/*" id="qrFile">'+
        '<div class="stack">'+act('camera','打开相机')+act('album','从相册选二维码','outline')+'</div>'+
        (!live?btn('readQR','识别演示二维码','link access-copy'):'')];
      case 'views':return ['切换演示视角','<p>选择一位成员，体验他的操作界面。</p>'+
        state.members.map((m,i)=>btn('switch',photo(m.avatar)+m.name+'<small>'+(i?'好友':'房主')+'</small><em class="end">'+(i===state.me?'当前视角':g?g.turn===i?'行动中':'':m.ready?'已准备':'未准备')+'</em>','line',false,'data-n="'+i+'"')).join('')];
      case 'exit':return host()?['解散房间？','<p>还没有已完成的牌局。解散后，所有成员将退出房间。</p>'+row(cancel(),act('close','解散房间','danger'))]:
        g?['牌局进行中','<p>开局后座位锁定，房主返回等待房间后即可离开。</p>'+row(act('dismiss','回到牌桌'))]:
        ['离开房间？','<p>离开后，若还有空位，可通过原房间码再次加入。</p>'+row(cancel(),act('leave','确认离开'))];
      case 'rules': {
        const cap=roomCap();
        return ['玩法规则',[
          ['开局','3～8 人。满三人且全员准备后由房主开局。每局 100 分，先各投入 1 分。局内分数可为负，不计入账户。'],
          ['跟注','闷牌从 1 分起，已看牌按两倍给分。闷牌最多 '+cap/2+' 分，看牌最多 '+cap+' 分。跟注或加注后直接轮到下一位。'],
          ['喜钱','首轮闷牌跟注或加注，且牌型符合，局末就能领喜钱。输牌或之后弃牌也能领。按开局名单，其余每人给 AAA '+cap*2+' 分、普通豹子 '+cap+' 分、顺金 '+cap/2+' 分。'],
          ['单挑','第二轮起，点一对一比牌即按卡片分数扣分，再选对手。取消比牌后分数留在底池。对手不能拒绝，同牌发起者负。只结束发起方回合。'],
          ['全场','首轮结束且跟注已封顶，轮到你时才可申请全场比牌。所有仍在局的玩家都同意才开牌。拒绝或 30 秒未表态，恢复原回合剩余时间。每回合最多申请一次。'],
          ['倒计时','每回合 30 秒，看牌和选对手不续时。超时自动弃牌，已扣分等待比牌则只结束行动。'],
          ['结算','不限轮数。只剩一人或在局玩家全员同意比牌时结算。并列者平分底池，余分从房主起按座位顺序分配。'],
          ['续局','房主发起，原桌全员同意后直接发牌。上局赢家顺时针下一位先行动，并列时按从房主起的座次取首位赢家。沿用座位和封顶，每局重新计分。'],
          ['牌型','豹子 ＞ 顺金 ＞ 金花 ＞ 顺子 ＞ 对子 ＞ 单张。QKA 最大顺，A23 最小顺。花色不分大小。']
        ].map(([k,v])=>'<div class="line rule"><em>'+k+'</em><p>'+v+'</p></div>').join('')+row(act('dismiss','知道了'))];
      }
      case 'fold':return ['确认弃牌？','<p>已投入的 '+g.players[state.me].paid+' 分留在底池。'+
        (g.players[state.me].blindFirst?'已闷首轮，弃牌后符合牌型仍能领喜钱。':'弃牌后仍需向符合条件的玩家支付喜钱。')+'</p>'+row(cancel(),act('giveup','确认弃牌','danger'))];
      case 'compare':return ['选择比牌对手','<div class="duel-receipt">'+icon('check')+'已扣 '+cost(g)+' 分，确认比牌不再扣分</div>'+
        '<p>对手不能拒绝，牌一样大时发起方出局。</p>'+options(active(g).filter(p=>p.id!==state.me).map(p=>
        [p.id,photo(p.avatar)+p.name+'<small>'+(p.seen?'已看牌':'闷牌')+'</small>']),'确认比牌')];
      case 'bet':return betOptions(g);
      case 'duels':return duelOptions(g);
      case 'propose':return ['申请全场比牌？','<p>你将投同意票。其他在局玩家全部同意才会开牌，否则继续你的回合。</p>'+row(cancel(),act('requestVote','发起表决'))];
      case 'poll':return poll(g);
      case 'continuePanel':return continuePanel(g);
      case 'previous':return ['第 '+state.previous.number+' 局记录',ledger(state.previous,state.previous.me)+actionLog(state.previous)];
      case 'history':return ['第 '+g.number+' 局记录',
        (state.previous?btn('previous','查看上局记录 '+icon('next'),'link'):'')+
        (g.result?ledger(g,state.me):'')+actionLog(g)];
      case 'result':return [g.result.winners.length>1?'平分底池':g.players[g.result.winners[0]].name+'获胜',
        '<div class="result-heading"><p>'+g.result.reason+' · 底池 '+g.result.amount+' 分</p>'+btn('history','给分记录','link')+'</div>'+g.players.map(p=>'<div class="line result">'+photo(p.avatar)+
        '<span class="name">'+p.name+'</span>'+(p.cards?'<div class="cards">'+p.cards.map(c=>'<b class="'+red(c)+'">'+label(c)+symbol(c)+'</b>').join('')+
        '</div>'+evaluate(p.cards).type:'<small>手牌未公开</small>')+'<small>'+(p.out || (g.result.winners.includes(p.id)?'胜出':'落败'))+
        '</small><em class="end">'+signed(p.balance-100)+'</em></div>').join('')+ledger(g,state.me)+
        '<div class="records-bar">'+btn('scores',icon('chart')+'总战绩 · '+state.records.length+' 局','link')+
        (host()&&!g.rematch?btn('return','返回房间 '+icon('next'),'link'):'')+'</div>'+
        row(host()?act('rate',icon('receipt')+'总结算','settle-action'):act('dismiss','回到牌桌',''),nextHandAction(g))];
    }
  }
  function open(key,keep=false) {
    if(key==='poll' || key==='continuePanel') $('#notice').hidden=true;
    const keepGrid=keep?panel.querySelector('.raise-grid')?.scrollTop:0;
    if (!sheet) focusBefore=document.activeElement;
    if (!keep) choice=null;
    sheet=key;
    const [title,body]=dialog();
    // 其他玩家回应时只更新进度，避免在本人的触摸过程中替换同意按钮。
    if(live && keep && (key==='poll' || key==='continuePanel')) {
      const update=document.createElement('div');
      update.innerHTML=body;
      panel.querySelector('.replies').replaceWith(update.querySelector('.replies'));
      if(key==='poll') $('#title').firstChild.textContent=title+' ';
      else panel.querySelector('.rematch-info').replaceWith(update.querySelector('.rematch-info'));
      return;
    }
    const top=keep?panel.scrollTop:0;
    panel.dataset.view=key;
    panel.innerHTML='<h2 id="title">'+title+(state?.game && !state.game.result?' '+counter:'')+'</h2>'+btn('dismiss',icon('close'),'close',false,'aria-label="关闭"')+body;
    if(key==='rate') updateRate();
    if(key==='poster') drawPoster();
    if($('#qr')) FriendInvites.draw($('#qr'),FriendInvites.link(key==='invite'?state:sample));
    overlay.hidden=false;
    screen.inert=$('header').inert=true;
    panel.scrollTop=top;
    if(keepGrid && panel.querySelector('.raise-grid')) panel.querySelector('.raise-grid').scrollTop=keepGrid;
    updateClock();
    (panel.querySelector('.chosen')||panel.querySelector('button')).focus({preventScroll:true});
  }
  function dismiss() {
    if(sheet==='scan') FriendInvites.stop();
    overlay.hidden=true;
    panel.innerHTML='';
    screen.inert=$('header').inert=false;
    sheet='';
    focusBefore?.focus({preventScroll:true});
    focusBefore=null;
  }

  async function request(action,fields={}) {
    const msg={action,token,code:state?.code,version:state?.version,...fields};
    if (!live) return structuredClone(local(msg));
    const response=await fetch('/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(msg),signal:AbortSignal.timeout(5000)});
    const data=await response.json();
    if (data.error) throw new Error(data.error);
    return data;
  }

  let clockOffset=0;
  const seconds = g=>Math.max(0,Math.ceil((g.deadline-Date.now()-clockOffset)/1000));
  function updateClock() {
    const g=state?.game;
    if(!g || g.result) return;
    const remaining=Math.max(0,g.deadline-Date.now()-clockOffset);
    const left=Math.ceil(remaining/1000);
    $('main').style.setProperty('--time-left',Math.min(1,remaining/FriendHand.duration)*100+'%');
    $('main').dataset.urgency=left<=5?'last':left<=10?'warn':'normal';
    document.querySelectorAll('.clock').forEach(el=>{el.textContent=left+' 秒';});
  }

  const effects=$('#effects');
  let removeEffect;
  function flash(html,style,ms=2200) {
    clearTimeout(removeEffect);
    $('#notice').hidden=true;
    effects.className=style;
    effects.innerHTML=html;
    removeEffect=setTimeout(()=>effects.replaceChildren(),ms);
  }
  function animateUpdates(before,data) {
    const g=data.game;
    if (!g) { effects.replaceChildren(); return; }
    const same=before?.game?.number===g.number && before.code===data.code;
    const changes=g.events.slice(same?before.game.events.length:0);
    if(!same) effects.replaceChildren();
    if(!same && !g.result) $('main').classList.add('dealing');
    else $('main').classList.remove('dealing');
    const duel=changes.find(e=>e.type==='duel');
    const bonuses=changes.filter(e=>e.type==='bonus');
    const last=changes.at(-1);
    const paid=changes.find(e=>e.type==='call' || e.type==='raise' || e.type==='startDuel');
    if(paid) {
      $('.pot strong').classList.add('changed');
      const point=document.createElement('span');
      point.className='gain';
      point.textContent='+'+paid.price;
      $('.pot').append(point);
    }
    if(changes.some(e=>e.type==='look' && e.actor===data.me)) $('#hand').classList.add('reveal');
    if(duel) {
      const a=g.players[duel.from], b=g.players[duel.to];
      const intro=duel.to===data.me?a.name+' 向你发起比牌':a.name+' 向 '+b.name+' 发起比牌';
      flash('<div><small>'+intro+'</small><b>'+duel.text+'</b></div>','duel-effect',2600);
    } else if(last && ['timeout','rejected'].includes(last.type)) notify(last.text);
    if(bonuses.length) {
      const celebrate=()=>{
        if(state?.code!==data.code || state?.game?.number!==g.number || state.game.rematch) return;
        flash('<div><small>闷满首轮 · 全桌喜钱</small>'+bonuses.map(e=>'<b>'+g.players[e.receiver].name+' · '+e.kind+' +'+e.total+
          '</b><small>其余 '+(g.players.length-1)+' 人每人 −'+e.each+' 分</small>').join('')+'</div>'+
          Array.from({length:22},(_,i)=>'<i style="left:'+(i*37%100)+'%;animation-delay:'+(i%6)*.1+'s"></i>').join(''),
          'bonus-effect',3600);
      };
      if(duel) setTimeout(celebrate,2550);
      else celebrate();
    }
  }

  function receive(data,force=false) {
    if(data.left) return reset();
    if(!live && data.token) demoTokens.set(data.token,data.code);
    if(data.token) token=data.token;
    clockOffset=data.serverNow-Date.now();
    const changed=!state || state.version!==data.version || state.me!==data.me || state.code!==data.code;
    if(!changed && !force) return;
    const prior=state;
    const g=data.game,old=prior?.game;
    const result=g?.result && (!old?.result || prior.me!==data.me);
    const next=data.final?'final':g?'table':'lobby';
    const expired=old && g && (g.turn!==old.turn || g.round!==old.round);
    if((sheet==='rate'||sheet==='confirmFinal') && data.version!==checkedVersion) {dismiss();if(!data.final)notify('房间有变化，请重新核对战绩');}
    if(force || page!==next || result || expired || old?.vote && !g?.vote ||
       ['share','invite'].includes(sheet) && data.members.length===data.limit) dismiss();
    state=live?data:structuredClone(data);
    if(page!==next) screen.scrollTop=0;
    page=next;
    if(live) {
      sessionStorage.setItem('friend-room',JSON.stringify({code:data.code,token}));
      sessionStorage.setItem('friend-name',mine().name);
    }
    subscribe();
    render();
    if(g?.rematch && (force || !old?.rematch || old.rematch.declined!==g.rematch.declined || sheet==='continuePanel')) {
      effects.replaceChildren();
      open('continuePanel',sheet==='continuePanel' && old?.rematch?.declined===g.rematch.declined);
    } else if(result) open('result');
    else if(g?.vote && (force || !old?.vote || sheet==='poll')) open('poll',sheet==='poll');
    else if(sheet==='duels') open('duels',true);
    else if(sheet==='result') open('result',true);
    else if(sheet==='history') open('history',true);
    if(!g?.rematch) animateUpdates(prior,data);
  }

  // 仅单文件演示使用固定洗牌序列。联调服务没有选牌或更换随机源的命令。
  function ruleDemo(scene,size) {
    if(live)return;
    const report=scene==='demoReport';
    let seed=report?18703:1652;
    const draw=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
    demoTokens.clear();
    local=FriendRooms.createStore(draw,()=>crypto.randomUUID(),'888888');
    let data=local({action:'create',name:'小北',title:report?'周末好友局':'规则演示',limit:scene==='demoTable'?size:report?4:3,cap:10,password:'666666'});
    const {code,invite}=data;
    const keys=[data.token];
    for(const name of nicknames.slice(1,data.limit)) {
      const guest=local({action:'join',code,name,invite});
      keys.push(guest.token);
      data=local({action:'ready',code,token:guest.token,ready:true});
    }
    for(const key of keys) demoTokens.set(key,code);
    token=keys[0];
    data=local({action:'start',code,token,version:data.version});
    if(scene==='demoTable') return receive(data,true);
    if(report) {
      const send=(i,action,fields={})=>{data=local({action,code,token:keys[i],version:data.version,...fields});};
      for(let round=1;round<=6;round++) {
        if(round>1) {
          send(0,'rematch');
          const rematchVersion=data.version;
          for(let i=1;i<4;i++) send(i,'respond',{rematchVersion,value:true});
        }
        for(let i=0;i<4;i++) {
          const actor=data.game.turn;
          if(i===2 && round===4) send(actor,'move',{move:'look'});
          send(actor,'move',{move:i===0?'raise':'call',value:5});
        }
        send(data.game.turn,'move',{move:'propose'});
        const voteVersion=data.version, starter=data.game.turn;
        for(let i=0;i<4;i++) if(i!==starter) send(i,'move',{move:'vote',voteVersion,value:true});
      }
      receive(local({action:'sync',code,token}),true);
      effects.replaceChildren();
      scoreTab='players';open('scores');
      return;
    }
    const moves=scene==='demoNext'?['fold','call','fold']:[scene==='demoCap'?'raise':'call','call','call'];
    moves.forEach((move,i)=>{
      data=local({action:'move',code,token:keys[i],version:data.version,move,value:5});
    });
    receive(local({action:'sync',code,token}),true);
    if(scene==='demoCap') notify('演示局 · 已闷满一轮，点看牌查看 AAA');
  }
  function reset() {
    connection?.close();
    $('#notice').hidden=true;
    connection=null;
    effects.replaceChildren();
    state=preview=token=null;
    if(live) sessionStorage.removeItem('friend-room');
    page='create';
    draft.code=draft.joinPassword=draft.guest=draft.rename='';
    draft.password=randomPassword();access=null;
    dismiss(); render();
  }

  async function openInvitation(text) {
    const {invite}=FriendInvites.parse(text);
    preview=await request('preview',{code:undefined,invite});
    $('#notice').hidden=true;
    access={invite};
    draft.guest=freeName(preview);
    dismiss();
    page='guest';
    render();
  }
  // 模拟好友从微信消息进入。只传邀请凭证，不沿用发送者的房主身份。
  async function acceptCard(text) {
    const {invite}=FriendInvites.parse(text);
    const saved=live?JSON.parse(sessionStorage.getItem('friend-room') || 'null'):null;
    const data=await request('join',{code:undefined,invite,fromShare:true,token:saved?.token,
      name:live?sessionStorage.getItem('friend-name'):undefined});
    receive(data,true);
  }
  function scanFailure(message) {
    if(sheet==='scan') {
      $('#camera').hidden=true;
      $('#scanHint').textContent=message;
    }
  }
  async function scanned(text) {
    if(sheet!=='scan') return;
    try { await openInvitation(text); } catch(e){ scanFailure(e.message); }
  }
  document.addEventListener('change',async e=>{
    if(e.target.id!=='qrFile' || !e.target.files[0]) return;
    FriendInvites.stop();
    try {await scanned(await FriendInvites.fromFile(e.target.files[0]));}
    catch {scanFailure('未识别到二维码，请换一张清晰图片');}
    e.target.value='';
  });
  function switchTo(i) {
    if(live) return;
    const candidates=[...demoTokens].filter(([,code])=>code===state.code);
    for(const [key] of candidates) {
      const data=structuredClone(local({action:'sync',code:state.code,token:key}));
      if(data.me===i) { token=key; return receive(data,true); }
    }
  }
  function simulate(fill) {
    const code=state.code;
    if(fill) {
      const count=state.members.length<3?3:state.limit;
      let data=state;
      while(data.members.length<count) {
        data=local({action:'join',code,invite:state.invite,name:freeName(data)});
        demoTokens.set(data.token,code);
      }
    } else {
      for(const [key,id] of demoTokens) {
        if(id===code && key!==token) local({action:'ready',code,token:key,ready:true});
      }
    }
    receive(local({action:'sync',code,token}),true);
  }
  // 单机演示共用同一次邀请的版本，回应不切换当前玩家视角。
  function simulateResponse(id,n) {
    if(live) return;
    const {game:g,code,version}=state;
    const ballot=g.rematch || g.vote;
    const seats=g.rematch?g.players:active(g);
    const targets=seats.filter(p=>!ballot.yes.includes(p.id) && (id==='simulateAll'||p.id===n));
    const value=id!=='simulateNo';
    const command=g.rematch?{action:'respond',rematchVersion:ballot.version}:
      {action:'move',move:'vote',voteVersion:ballot.version};
    const keys=new Map();
    for(const [key,room] of demoTokens) {
      if(room===code) keys.set(local({action:'sync',code,token:key}).me,key);
    }
    for (const p of targets) local({...command,code,version,value,token:keys.get(p.id)});
    receive(local({action:'sync',code,token}));
  }
  async function copy(value,what) {
    try { await navigator.clipboard.writeText(value); notify(what+'已复制'); }
    catch { window.prompt('请复制'+what,value); }
  }

  async function dispatch(id,n) {
    switch(id) {
      case 'scores':case 'byPlayer':scoreTab='players';return open('scores');
      case 'byRound':scoreTab='rounds';return open('scores');
      case 'backScores':return open('scores');
      case 'playerScore':if(Number.isInteger(n))detailId=n;return open('playerScore');
      case 'roundScore':detailRound=n;roundBack=sheet;return open('roundScore');
      case 'rate':
        if(!state.records.length) return notify('首局结束后即可总结算');
        rate='1';checkedVersion=state.version;return open('rate');
      case 'setRate':rate=String(n/100);$('[name="rate"]').value=rate;return updateRate();
      case 'review':calculate(state.records,rate);return open('confirmFinal');
      case 'editRate':return open('rate');
      case 'settle':return receive(await request('settle',{rate,version:checkedVersion}),true);
      case 'copyFinal':return copy(statementText(),'结算单');
      case 'poster':
        reportData=FriendPoster.prepare(state);
        reportOptions={theme:'blue',showMoney:true,showTransfers:!!reportData.settlementTransfers};
        return open('poster');
      case 'theme':reportOptions.theme=Object.keys(ScorePoster.POSTER_THEMES)[n];return open('poster',true);
      case 'showMoney':case 'showTransfers':
        reportOptions[id]=!reportOptions[id];return open('poster',true);
      case 'sharePoster':case 'savePoster':return exportPoster(id==='sharePoster');
      case 'home':reset();if(!live)createExample();return;
      case 'copyPassword':return copy(state.password,'密码');
      case 'createTab':case 'joinTab':page=id==='createTab'?'create':'join';return render();
      case 'limit':draft.limit=n;return render();
      case 'demoTable':case 'demoReport':case 'demoBet':case 'demoCap':case 'demoNext':return ruleDemo(id,n);
      case 'create':{
        const {name,title,limit,password,cap}=draft;
        return receive(await request('create',{name,title,limit,password,cap}),true);
      }
      case 'fillExample':draft.code=sampleCode;draft.joinPassword=sample.password;draft.guest=freeName(sample);return open('manual');
      case 'manualJoin':
        if(!/^\d{6}$/.test(draft.code)) throw Error('请输入 6 位数字房间码');
        if(!/^\d{4,6}$/.test(draft.joinPassword)) throw Error('请输入 4～6 位数字密码');
        if(!draft.guest.trim()) throw Error('请输入本局昵称');
        return receive(await request('join',{code:draft.code,password:draft.joinPassword,name:draft.guest}),true);
      case 'rename':draft.rename=mine().name;return open('rename');
      case 'saveName':return receive(await request('rename',{name:draft.rename}),true);
      case 'readQR':return openInvitation(FriendInvites.decode($('#qr')) || '');
      case 'camera':{
        const video=$('#camera');
        video.hidden=false;
        $('#scanHint').textContent='请将好友邀请二维码放入画面';
        FriendInvites.camera(video,scanned,scanFailure);
        return;
      }
      case 'album':$('#qrFile').click();return;
      case 'saveQR':{
        const a=document.createElement('a');
        a.download='好友房邀请.png';a.href=$('#qr').toDataURL();a.click();return;
      }
      case 'join':return receive(await request('join',{code:preview.code,...access,name:draft.guest}),true);
      case 'dismiss':return dismiss();
      case 'back':
        if(state && page!=='guest' && host() && state.records.length) return dispatch('rate');
        if(page!=='guest') return open('exit');
        page=state?'lobby':'join';return render();
      case 'copy':return copy(state.code,'房间码');
      case 'openCard':
        if(!live) return acceptCard(inviteURL());
        window.open(inviteURL(),'_blank','noopener');
        return dismiss();
      case 'switch':return switchTo(n);
      case 'switchHost':return switchTo(0);
      case 'switchTurn':return switchTo(state.game.turn);
      case 'readyAll':case 'fill':if(!live && host())simulate(id==='fill');return;
      case 'leave':case 'close':{
        const old=token;
        const data=await request(id);
        demoTokens.delete(old);
        if(!live && id==='close') {
          for(const [key,code] of demoTokens) if(code===state.code)demoTokens.delete(key);
          if(state.code===sampleCode || state.code==='888888') createExample();
        }
        if(!live && id==='leave') return switchTo(0);
        return receive(data,true);
      }
      case 'start':case 'return':case 'rematch':return receive(await request(id),true);
      case 'simulateAll':case 'simulateYes':case 'simulateNo':return simulateResponse(id,n);
      case 'accept':case 'decline':return receive(await request('respond',{
        value:id==='accept',rematchVersion:state.game.rematch.version}),true);
      case 'ready':return receive(await request(id,{ready:!mine().ready}),true);
      case 'yes':case 'no':return receive(await request('move',{move:'vote',voteVersion:state.game.vote.version,value:id==='yes'}),true);
      case 'requestVote':return receive(await request('move',{move:'propose'}),true);
      case 'compare':{
        const g=state.game;
        if(g.round===1 || g.turn!==state.me || g.vote) return;
        if(g.phase==='turn') receive(await request('move',{move:'startDuel'}),true);
        if(state.game.phase==='choosing') open('compare');
        return;
      }
      case 'submitBet':{
        const raise=choice!=null && choice>cost(state.game);
        return receive(await request('move',{move:raise?'raise':'call',value:raise?choice:null}),true);
      }
      case 'look':case 'giveup':case 'cancelDuel':case 'confirm':{
        const move=id==='giveup'?'fold':id==='confirm'?'compare':id;
        return receive(await request('move',{move,value:choice}),true);
      }
      case 'pick':choice=n;return open(sheet,true);
      default:return open(id);
    }
  }
  document.addEventListener('input',e=>{
    const el=e.target;
    if(el.name==='rate'){rate=el.value;return updateRate();}
    if(!el.name) return;
    if(['code','password','joinPassword'].includes(el.name)) el.value=el.value.replace(/\D/g,'');
    if(el.name==='cap') {
      draft.cap=Number(el.value);
      const valid=Number.isInteger(draft.cap) && draft.cap>=2 && draft.cap<=999;
      $('#caps').textContent=valid?'闷牌 ≤ '+draft.cap/2+' · 看牌 ≤ '+draft.cap:'请输入 2～999 的整数';
      $('.rule-link').outerHTML=rules();
      return;
    }
    draft[el.name]=el.value;
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && sheet)dismiss()});
  $('main').addEventListener('click',async e=>{
    if(busy)return;
    if(e.target===overlay)return dismiss();
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    busy=true;
    try {await dispatch(button.dataset.do,Number(button.dataset.n));}
    catch(err) { notify(err.message); if(state?.game) setTimeout(sync,0); }
    finally {busy=false; flushNotification();}
  });

  let syncing=false,offline=false,connection=null,pending=false;
  function subscribe() {
    if(!push || connection || !state) return;
    const socket=new WebSocket('ws://'+location.host+'/events');
    connection=socket;
    socket.onopen=()=>{if(socket===connection) socket.send(JSON.stringify({code:state.code,token}));};
    socket.onmessage=event=>{
      if(socket!==connection || !state) return;
      const {version}=JSON.parse(event.data);
      if(version!==null && version<=state.version) return;
      pending=true;
      flushNotification();
    };
    socket.onclose=()=>{
      if(connection!==socket) return;
      connection=null;
      setTimeout(subscribe,1500);
    };
  }
  function flushNotification() {
    if(!pending || busy || syncing) return;
    pending=false;
    sync(true);
  }
  async function sync(immediate=false) {
    if (!state||busy||(document.hidden && immediate!==true)||syncing)return;
    syncing=true;
    const start=state;
    try {
      const next=await request('sync');
      if (start===state && !busy) receive(next);
      if(offline) notify('已恢复同步');
      offline=false;
    } catch(e) {
      if(start!==state||busy)return;
      if(e.message.includes('房间')) {reset();notify(e.message);}
      else if(!offline) {offline=true;notify('同步中断，正在重试');}
    } finally {syncing=false; flushNotification();}
  }
  function createExample() {
      demoTokens.clear();
      local=FriendRooms.createStore(Math.random,()=>crypto.randomUUID(),sampleCode);
      // A second, pre-seated room makes code entry testable even before a room is created.
      const demo=sample=local({action:'create',title:'周五小聚',name:'小宇',limit:6,password:'666666'});
      demoTokens.set(demo.token,demo.code);
      const guest=local({action:'join',code:demo.code,name:'小满',invite:demo.invite});
      demoTokens.set(guest.token,demo.code);
      local({action:'ready',code:demo.code,token:guest.token,ready:true});
  }
  async function init() {
    render();
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden && sheet==='scan' && !$('#camera').hidden) {
        FriendInvites.stop();
        scanFailure('相机已暂停，可重新打开相机');
      }
    });
    setInterval(()=>{
      updateClock();
      if(state?.game && !state.game.result && seconds(state.game)===0) sync();
    },250);
    if (!live) return createExample();
    const fromCard=new URLSearchParams(location.search).has('invite');
    const saved=sessionStorage.getItem('friend-room');
    try {
      if(fromCard) {
        const url=location.href;
        history.replaceState(null,'','/');
        header('好友邀请',false);
        screen.innerHTML='<div class="page"><p class="report-note">正在加入牌局…</p></div>';
        await acceptCard(url);
      } else if(saved) {
        const last=JSON.parse(saved);
        token=last.token;
        receive(await request('sync',{code:last.code}),true);
      }
    } catch(e) {if(!fromCard) reset();else {page='join';render();}notify(e.message);}
    setInterval(sync,500);
    document.addEventListener('visibilitychange',sync);
  }
  init();
})();
