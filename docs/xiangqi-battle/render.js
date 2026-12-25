// Browser equivalents of xiangqi-board.wxml, board-turn.wxml and board-actions.wxml.
const UI = (() => {
  const txt = value => String(value).replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const levels = { easy:'轻松', medium:'进阶', hard:'高手' };
  const name = g => g.mode === 'ai' ? '小橘' : '林间风';
  const side = s => s === 'red' ? '红方' : '黑方';
  const opposite = s => s === 'red' ? 'black' : 'red';
  const time = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
    .map(x => String(x).padStart(2, '0')).join(':');
  const each = (n, cb) => Array.from({length:n}, (_, i) => cb(i)).join('');
  const asset = (key, label, cl = 'face') =>
    `<div class="${cl}"><span>${txt(label)}</span><img alt="" src="${assetUrl(key)}" onload="this.previousElementSibling.hidden=true" onerror="this.hidden=true"></div>`;
  const pos = (i, flip) => {
    const id = flip ? 89-i : i;
    return [id % 9 * 12.5, Math.floor(id / 9) * 100 / 9];
  };
  const glyphs = '一二三四五六七八九';
  const grid = each(10, i => `<div class="xq-rank" style="top:${i * 100/9}%"></div>`) +
    each(9, i => `<div class="xq-file ${i === 0 || i === 8 ? 'xq-edge':''}" style="left:${i * 12.5}%"></div>`) +
    '<div class="xq-palace"></div><div class="xq-palace xq-bottom"></div><div class="xq-river"><span>楚 河</span><span>汉 界</span></div>';
  const ticks = [19,25,27,29,31,33,35,54,56,58,60,62,64,70].map(id => {
    const [x,y] = pos(id,false);
    return `<div class="points" style="left:${x}%;top:${y}%">${x ? '<i></i><i></i>' : ''}${x < 100 ? '<b></b><b></b>' : ''}</div>`;
  }).join('');
  function path(from, to, flip, hint) {
    if (from < 0 || to < 0) return '';
    const [x,y] = pos(from, flip), [u,v] = pos(to, flip);
    return `<svg class="move-path ${hint ? 'guide' : ''}" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M${x} ${y} L${u} ${v}"/><circle cx="${x}" cy="${y}" r="1.35"/>
    </svg>`;
  }
  function board(g, f, v, anim, active) {
    const flip = g.me === 'black', improved = v.improved;
    const coords = v.coords ? each(9, i => `<span class="xq-label xq-north" style="left:${7+i*10.75}%">${flip?glyphs[i]:i+1}</span>
      <span class="xq-label xq-south" style="right:${7+i*10.75}%">${flip?i+1:glyphs[i]}</span>`) : '';
    const edge = f.cells.slice(36,54).some((c,i) => c.glyph && Math.abs(i%9-4)<2);
    const line = !improved ? '' : f.hint >= 0 ? path(f.selected,f.hint,flip,true)
      : f.selected < 0 ? path(f.from,f.to,flip,false) : '';
    const cells = f.cells.map(({id,glyph,side:color,mark,danger}) => {
      const slide = anim && id === f.to;
      const dx = (f.from % 9 - id % 9) * (flip ? -100 : 100);
      const dy = (Math.floor(f.from/9) - Math.floor(id/9)) * (flip ? -100 : 100);
      const canAct = active && f.turn === g.me;
      const canSave = improved && v.rescue && color === g.me && XQ.targets(g.moves,id).length;
      const label = (color ? side(color) + glyph : '空位') +
        (mark === 'target' ? (glyph ? ' 可吃' : ' 可走') : mark === 'picked' ? ' 已选中' : mark === 'hint' ? ' 建议落点' : '');
      const cl = ['xq-cell','xq-'+mark,danger?'xq-danger':'',slide?'xq-slide':'',slide&&f.captured?'xq-take':'',
        canSave?'can-save':'',v.invalid===id?'wrong':''].join(' ');
      return `<div class="${cl}" role="button" tabindex="${canAct && (color===g.me || mark==='target' || mark==='hint')?0:-1}"
        data-cell="${id}" aria-label="${label} 第${Math.floor(id/9)+1}行第${id%9+1}列" aria-disabled="${!canAct}"
        ${slide ? `style="--dx:${dx}%;--dy:${dy}%"` : ''}>
        ${mark==='last' || danger ? '<div class="xq-corners"></div>' : ''}
        ${mark==='hint' ? '<div class="xq-tip"></div>' : ''}
        ${glyph ? `<div class="xq-disk xq-${color}"><div class="xq-sprite"></div><span>${glyph}</span></div>` : ''}
      </div>`;
    }).join('');
    return `<div class="viewport">
      <div class="xq-board xq-live ${anim && f.check && edge ? 'xq-warning':''}">
        <div class="xq-maple"></div><div class="xq-surface ${v.coords?'xq-numbered':''}">
          ${coords}<div class="xq-grid" aria-hidden="true">${grid}${improved?ticks:''}${line}</div><div class="xq-cells">${cells}</div>
        </div>
      </div>
      ${anim && f.check && active ? `<div class="xq-flash ${edge?'xq-flash-edge':''}" role="alert"><div class="xq-badge"><i class="xq-sword"></i><i class="xq-sword"></i></div>将军</div>` : ''}
    </div>`;
  }
  const icon = {
    undo:'<path d="m8 3-5 5 5 5M3 8h11a6 6 0 0 1 0 12H7"/>',
    hint:'<path d="M9 18h6c0-4 4-4 4-9a7 7 0 1 0-14 0c0 5 4 5 4 9ZM10 22h4"/>',
    sound:'<path d="M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q6 7 0 14"/>',
    mute:'<path d="M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m0-5-5 5"/>',
    draw:'<path d="M4 8h16M4 16h16"/>',
    more:'<g fill="currentColor" stroke="none"><circle cx="4" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="20" cy="12" r="2"/></g>',
    list:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1"/>'
  };
  const svg = key => `<svg viewBox="0 0 24 24" aria-hidden="true">${icon[key]}</svg>`;
  function status(g, f, v) {
    const me = f.turn === g.me;
    if (v.message) return `<div class="why">${txt(v.message)}</div>`;
    if (v.improved && f.hint >= 0) {
      const next = [...g.moves, f.selected*100+f.hint];
      const nf = XQ.frame(next);
      const why = nf.winner ? '将死' : f.check ? '解将' : nf.check ? '将军' : nf.captured ? '吃'+nf.capturedGlyph : '';
      return nf.notation + (why ? ' · ' + why : '');
    }
    if (f.check) {
      if (v.improved && me && f.selected >= 0) return '点标记位置应将';
      return me ? '<div class="row check-title"><div class="info-sign">!</div>被将军，请应将</div>' : '已将军';
    }
    if (f.selected >= 0) {
      if (!v.improved) return f.hint >= 0 ? '试试箭头处' : '点击标记位置走棋';
      const n = XQ.targets(g.moves,f.selected).length;
      const piece=f.cells.find(c=>c.id===f.selected).glyph;
      return n ? `${piece} · 可走 ${n} 处` : '这枚棋子暂时不能走';
    }
    if (me) return '轮到你走棋';
    return g.mode==='ai' ? '<div class="thinking">小橘思考中</div>' : '等待好友走棋';
  }
  function player(g,f,v,self) {
    const i = self ? 0 : 1;
    const color = self ? g.me : opposite(g.me), active = f.turn === color;
    const improved = v.improved;
    const who = self ? txt(g.name) + '（我）' : name(g) + (g.mode==='ai' ? `<span class="level"> · ${levels[g.level]}</span>` : '');
    const photo = self?'boy-shirt':g.mode==='ai'?'cat':'girl-bow';
    const avatar=asset('avatars/'+photo+'.jpg',self?Array.from(g.name)[0]:g.mode==='ai'?'橘':'林');
    const cap = f.eaten[i] ? ' · 吃'+f.eaten[i] : '';
    const balance = f.material[i] > 0 ? ' +'+f.material[i] : '';
    const notation = f.notation + (f.capturedGlyph ? ' · 吃'+f.capturedGlyph : '');
    const total = '<div class="row"><div class="dial"></div><span data-clock></span></div>';
    const digits = g.seconds ? '<span class="step-time" data-left></span>' : '';
    const step = '第 '+(f.step+1)+' 手';
    let right;
    if (!improved) {
      right = self
        ? `<div class="turn"><div aria-live="polite">${status(g,f,v)}</div><div class="time">${step}${digits?' · '+digits:''}</div></div>`
        : `<div class="clock">${total}<div class="time">${notation}</div></div>`;
    } else if (active) {
      const canShow = self && f.check && f.selected < 0;
      const help = canShow ? `<button data-do="rescue" aria-pressed="${v.rescue}" class="help-check">${v.rescue?'蓝圈内的棋子可应将':'查看应将 ›'}</button>` :
        f.hint>=0 ? '点箭头处落子' : f.selected>=0 ? (XQ.targets(g.moves,f.selected).length ? (f.cells.some(c=>c.mark==='target' && c.glyph)?'蓝点可走，红圈可吃':'点蓝点走棋') : '点其他棋子改选') : '不限时';
      right = `<div class="turn"><div aria-live="polite">${status(g,f,v)}</div><div class="time">
        ${digits && !canShow ? '本手剩余 '+digits : help}${digits && canShow?' · '+digits:''}</div></div>`;
    } else {
      right = `<button class="last-move" data-do="last" ${f.step?'':'disabled'} aria-label="重看上一步 ${notation}">
        ${f.step?'<span class="previous">上一步</span>':''}
        <span class="brief-time">${step} · <span data-clock></span></span><strong>${notation}</strong></button>`;
    }
    return `<div class="row player card ${active?'active':''} ${f.check && active?'in-check':''}">
      ${active && g.seconds?'<div class="turn-track"><div></div></div>':''}
      ${!self && g.mode==='friend'?`<button class="avatar-action" data-do="props" aria-label="与林间风互动">${avatar}</button>`:avatar}
      <div class="identity"><div class="ellipsis">${who}</div><div class="camp ellipsis ${color}">${side(color)}${cap}${balance}</div></div>
      ${right}</div>`;
  }
  const gifts = ['砸番茄','咖啡','献玫瑰','扔鸡蛋','泼冷水','小炸弹','干杯碰杯','抓小鸡'];
  const giftIcon = i => `<i class="gift" style="background-image:url('${assetUrl('table-props/props-icons.png')}');background-position:${(i%4)*100/3}% ${i<4?0:100}%"></i>`;
  function tray(v) {
    const items = v.all ? [0,1,2,3,4,5,6,7] : [0,2,3,6,1,4];
    return `<div class="props">
      <div class="row"><strong>发给 林间风</strong><span>本地演示</span><button data-do="all" class="link">${v.all?'收起':'全部 ›'}</button><button data-do="props" aria-label="收起互动">×</button></div>
      <div class="picks">${items.map(i=>`<button data-gift="${i}" class="${v.gift===i?'chosen':''}">${giftIcon(i)}<span>${gifts[i]}</span></button>`).join('')}</div>
      <div class="row foot"><span>${v.gift!=null?'已发给林间风 · '+gifts[v.gift]:'点击道具，预览互动效果'}</span><span>不扣积分</span></div>
    </div>`;
  }
  function tools(g,f,v,prefs) {
    const btn = (action,title,cl,disabled=false) =>
      `<button data-do="${action}" ${disabled?'disabled':''} ${action==='sound'?'aria-pressed="'+prefs.sound+'"':''}>
        ${v.improved ? svg(action==='sound'&&!prefs.sound?'mute':action) : '<div class="'+cl+'"></div>'}${title}</button>`;
    return `<div class="row controls card">
      ${g.offer ? '<div class="sent">等待回应 · <span data-offer></span> 秒<div class="time">继续走棋将结束本次申请</div></div>' :
        btn('undo','悔棋','icon revert',g.moves.length <= Number(g.me==='black')) +
        (g.mode==='friend' ? btn('draw','求和','icon equal') : btn('hint',g.analyzing?'分析中…':'提示','icon bulb',g.analyzing || f.turn!==g.me))}
      ${btn('sound',prefs.sound?'音效':'静音',prefs.sound?'speaker':'speaker mute')}
      ${v.improved?'<button class="short-log" data-do="log">'+svg('list')+'棋谱</button>':''}
      ${btn('more','更多','dots')}</div>`;
  }
  function notationRows(g, step) {
    const list = XQ.notations(g.moves);
    const cell = i => list[i] ? `<button data-jump="${i+1}" class="${step===i+1?'chosen':''}">${list[i]}</button>` : '';
    return `<div class="notation-list">${each(Math.ceil(list.length/2),i=>
      `<div class="row notation-row"><span>${i+1}.</span>${cell(2*i)}${cell(2*i+1)}</div>`)}
      ${list.length ? '' : '<p class="empty-log">走出第一步后，这里会记录每手棋。</p>'}</div>`;
  }
  function review(g,f,v,live) {
    const n = g.moves.length, step=f.step, playing = live ? v.auto : g.auto;
    return `<div class="review card">
      <div class="review-head row"><span>${f.notation}${v.improved && f.capturedGlyph?' · 吃'+f.capturedGlyph:''}</span>
      ${n && !live ? `<button class="link notation-toggle" aria-expanded="${v.list}" data-do="notation">${v.list?'收起棋谱':'棋谱'}<div class="arrow"></div></button>` : ''}
      ${live ? '<button class="link" data-do="live">返回对局<div class="arrow"></div></button>' : '<button class="link" data-do="history">历史棋局<div class="arrow"></div></button>'}</div>
      <div class="row transport">
        <button aria-label="上一步" data-do="prev" ${step?'':'disabled'}><div class="arrow prev"></div></button>
        <button aria-label="${playing?'暂停':'回放'}" data-do="auto" ${n?'':'disabled'}><div class="play-circle"><div class="${playing?'pause':'play'}"></div></div></button>
        <button aria-label="下一步" data-do="next" ${step<n?'':'disabled'}><div class="arrow"></div></button>
        <input type="range" min="0" max="${n||1}" value="${step}" aria-label="回放进度" ${n?'':'disabled'}><span>${step} / ${n}</span>
      </div>${(v.list || live) && n ? notationRows(g,step) : ''}
    </div>`;
  }
  function summary(g) {
    const won = g.winner === g.me;
    const outcome = !g.winner?'和棋':won?'你赢了！':'对方获胜';
    return `<div class="row summary card">
      ${asset('xiangqi/'+(won?'cup':'pieces')+'.png',won?'胜':'棋','art result-art')}
      <div class="summary-text"><div class="outcome">${outcome}</div><div class="time">${g.reason} · ${g.moves.length} 手 · ${time(g.elapsed)}</div></div>
      <div class="score">${g.score.join(' : ')}<div class="time">本场比分</div></div></div>`;
  }
  function match(g,v,prefs,anim=false) {
    const done = !!g.reason, live = !done && v.review != null;
    const step = done ? g.step : live ? v.review : g.moves.length;
    const f = XQ.frame(g.moves,step,live||done?-1:v.selected,live||done?-1:v.hint,g.me==='black');
    const row = v.improved ? `<div class="move-info row card"><span>第 ${step+1} 手</span>
      <span class="row"><i class="dial"></i><span data-clock></span></span>
      <button data-do="log">${svg('list')}棋谱<i class="arrow"></i></button></div>` : '';
    const next = g.first==='random' ? '下局随机先手' : g.me==='red' ? (g.mode==='ai'?'下局小橘先手':'下局好友先手') : '下局我先手';
    const head = done ? summary(g) : live ? `<div class="row card log-title"><strong>对局棋谱</strong><span>${g.seconds?'本手剩余 <b data-left></b>':'共 '+g.moves.length+' 手'}</span></div>` : player(g,f,v,false);
    const panel = done || live ? review(g,f,v,live) : v.tray ? tray(v) :
      row + (g.mode==='friend'?Talk.bar(false):'') + tools(g,f,v,prefs);
    const foot = done || live ? panel : player(g,f,v,true) + panel;
    const actions = done ? `<div class="end-actions"><div class="row actions"><button class="neutral" data-do="entry">返回大厅</button>
      <button class="primary" data-do="again"><div>再来一局<div class="again-note">${next}</div></div></button></div></div>` : '';
    return `<div class="match ${g.mode} ${done?'result':live?'logging':'playing'}">${head}${board(g,f,v,anim,!done&&!live)}${foot}${actions}</div>`;
  }
  return { txt, name, side, time, opposite, match, giftIcon };
})();
