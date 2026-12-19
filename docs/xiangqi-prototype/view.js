const shapes = {
  back:'m15.5 3-9 9 9 9', right:'m9 5 7 7-7 7', down:'m5 9 7 7 7-7',
  reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  sun:'M12 1v2m7.78 1.22-1.42 1.42M23 12h-2m-1.22 7.78-1.42-1.42M12 23v-2m-7.78-1.22 1.42-1.42M1 12h2M4.22 4.22l1.42 1.42',
  snow:'M12 1v22M9 3l3 3 3-3M9 21l3-3 3 3M2.5 6.5l19 11M3 10l4-1-1-4M18 19l-1-4 4-1M2.5 17.5l19-11M3 14l4 1-1 4M18 5l-1 4 4 1',
  audio:'M10.6 3.5 5.2 8H2.5A1.5 1.5 0 0 0 1 9.5v5A1.5 1.5 0 0 0 2.5 16h2.7l5.4 4.5a.85.85 0 0 0 1.4-.7V4.2a.85.85 0 0 0-1.4-.7ZM16 8a5.5 5.5 0 0 1 0 8M19 5a9.6 9.6 0 0 1 0 14',
  mute:'M11 3.5 5.2 8H2v8h3.2l5.8 4.5zM16 9l6 6m0-6-6 6',
  friend:'M8.3 3A4.3 4.3 0 1 1 8.29 3M.5 19.8c0-4.1 3.5-6.6 7.8-6.6s7.9 2.5 7.9 6.6c0 .8-.7 1.2-1.4 1.2H1.9Q.5 21 .5 19.8M14 4.2a4 4 0 1 1-.1 6.5A6 6 0 0 0 14 4.2m.7 9c5-.6 9 2.5 9 6.1q0 1.1-1.5 1.1H18c.2-3.3-1.3-5.6-3.3-7.2',
  ai:'M12 6V3m0-1h.01M6 6h12q3 0 3 3v9q0 3-3 3H6q-3 0-3-3V9q0-3 3-3M1 12v4m22-4v4M8.5 12v1m7-1v1M10 17h4',
  qr:'M2 2h8v8H2zm12 0h8v8h-8zM2 14h8v8H2zm12 0h3v3h-3zm7 0v4m-7 3h3m4 0h.1',
  time:'M12 2a10 10 0 1 0 .01 0M12 6.5V12l4 2.7',
  undo:'m8 3-6 5 6 5M3 8h11.5a6 6 0 0 1 0 12H9',
  hint:'M9 18c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9zM10 21.5h4',
  more:'M4 12h.1m7.85 0h.1m7.85 0h.1',
  draw:'M3 9h18M3 15h18', close:'M6 6l12 12M6 18 18 6',
  prev:'M5 5v14M18 5l-10 7 10 7z', play:'M6 4v16l13-8z', pause:'M7 5h2v14H7zm8 0h2v14h-2z', next:'M19 5v14M6 5l10 7-10 7z',
  plus:'M5 12h14M12 5v14', copy:'M9 8h11v13H9zM5 16H3V3h12v2',
  list:'M3 5h1m5 0h12M3 12h1m5 0h12M3 19h1m5 0h12',
};
function icon(k) {
  const solid = ['friend','play','prev','next','pause'].includes(k);
  return `<svg class="icon ${k}" viewBox="0 0 24 24" aria-hidden="true" fill="${solid ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${k === 'friend' ? 0 : k === 'more' ? 4.4 : 2.1}" stroke-linecap="round" stroke-linejoin="round">
    ${k === 'sun' ? '<circle cx="12" cy="12" r="5.6" fill="#ffc52d"/>' : ''}
    <path d="${shapes[k]}"/></svg>`;
}
const esc = str => String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn = (action, html, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-act="${action}" ${attrs}>${html}</button>`;
const glyph = (a,k,label,off = false) => btn(a,icon(k),'',`aria-label="${label}" title="${label}" ${off ? 'disabled' : ''}`);
const face = who => `<i class="face ${who}"></i>`;
const section = (label, html) => `<div class="setting"><b>${label}</b>${html}</div>`;
const fields = { title:'房间名称', me:'我的昵称', password:'房间密码' };
const times = { '30':'30 秒', '60':'60 秒', '0':'不限时' };
const firstChoices = { red:'我执红', black:'好友执红', random:'随机' };
function nav(title) {
  return `<nav>${glyph('back','back','返回')}<strong>${title}</strong>
    <div class="capsule">${glyph('menu','more','演示菜单')}${btn('home','<i></i>','','aria-label="返回大厅"')}</div></nav>`;
}
function choices(key, values, current, tabs = false) {
  const keys = key === 'limit' ? ['30','60','0'] : Object.keys(values);
  return `<div class="${tabs ? 'tabs' : 'choices'}">${keys.map(k =>
    btn('choose', (key === 'mode' ? icon(k) : '') + values[k], '', `data-field="${key}" data-value="${k}" aria-pressed="${String(current) === k}"`)).join('')}</div>`;
}
function hero(title, copy, trophy = false) {
  return `<div class="hero"><div><h2>${esc(title)}</h2><p>${copy}</p></div><i class="art ${trophy ? 'cup' : 'pieces'}"></i></div>`;
}
function entryView(form) {
  const friend = form.mode === 'friend';
  const profile = Object.entries(fields).map(([key, label]) => btn('edit',
    `<b>${label}</b><span>${key === 'me' ? face('host') : ''}<em>${esc(form[key] || '未设置')}</em>${icon('right')}</span>`,
    'field', `data-field="${key}"`)).join('');
  const info = friend ? profile : `<div class="opponent">${face('cat')}<div><b>小橘</b><p>${{
    easy:'熟悉走法，轻松开局',medium:'练习攻防，留意丢子',hard:'多看一步，小心反击',
  }[form.level]}</p></div></div>${choices('level',levels,form.level)}`;
  return nav('中国象棋') + `<div class="entry page">
    ${friend ? hero('来一局象棋','楚河汉界，等你来战') : hero('和小橘对弈','能悔棋，也能看提示')}
    ${choices('mode',modes,form.mode,true)}
    <div class="card profile ${friend ? '' : 'difficulty'}">${info}</div>
    <div class="card settings">
      ${section('先手',choices('first',friend ? firstChoices : {...firstChoices,black:'小橘执红'},form.first))}
      ${section('步时',choices('limit',times,form.limit))}
    </div>
    ${btn('rules',`红方先行<span>对局规则 ${icon('right')}</span>`,'card rules')}
    ${btn('start',friend ? '创建房间' : '开始对战','primary')}
    <div class="actions">${friend ? btn('join',icon('qr')+'房间码加入') : btn('puzzle',icon('hint')+'一步绝杀')}${btn('records',icon('time')+'最近牌局')}</div>
  </div>`;
}

function recordTime(r) {
  if (!r.date || r.date === new Date().toDateString()) return r.time;
  const d = new Date(r.date);
  return (d.getMonth()+1)+'月'+d.getDate()+'日';
}
function historyView(records, filter) {
  const {shown, total, wins, rate} = summary(records, filter);
  return nav('最近牌局') + `<div class="page history">
    ${hero('象棋战绩','每一步都可以回看',true)}
    ${choices('filter',{ all:'全部',...modes },filter,true)}
    <div class="card stats">${[[total,'总局数'],[wins,'胜局'],[rate,'胜率']].map(([n,t]) =>
      `<div><strong>${n}</strong>${t}</div>`).join('')}</div>
    <div class="records">${shown.map(r => btn('replay',`
      <span class="record-head">${face(r.face)}<span><b>${esc(r.name)}</b><small>${modes[r.mode]} ${r.puzzle ? '· 一步绝杀' : ''}</small></span><strong>${outcomes[r.result]}</strong></span>
      <span class="record-foot"><span>执${colorName(r.side)} · ${r.moves.length} 手 · ${formatTime(r.duration)}</span><time>${esc(recordTime(r))}</time><b>复盘${icon('right')}</b></span>`,
      'card record '+r.result,`data-id="${r.id}"`)).join('')}</div>
  </div>`;
}
function roomView(room) {
  const {title, me, first, limit, password} = room.form;
  const ready = room.kind;
  return nav('等待开局') + `<div class="page lobby">
    ${hero(title,`房间码 ${btn('copy',room.code + icon('copy'),'code')}`)}
    <div class="card seats">
      <h3>房间成员 · ${ready ? 2 : 1} / 2</h3>
      <div class="pair"><div>${face('host')}<b>${esc(me)}（我）</b><small>房主</small></div><em>VS</em>
      <div>${ready ? face('friend') : glyph('invite','plus','邀请入座')}<b>${ready ? '阿梨' : '等待好友'}</b><small>${ready ? room.kind === 'local' ? '同屏对弈' : '已准备 · 模拟' : '待加入'}</small></div></div>
      <p>${first === 'random' ? '随机先手' : firstChoices[first]} · ${limit ? '每步 ' : ''}${times[limit]}${password ? ' · 密码 '+esc(password) : ''}</p>
    </div>
    ${ready ? btn('playRoom','开始对战','primary') :
      btn('invite','邀请好友','primary')+btn('sit','两人同屏下棋','soft')}
    ${btn('leave','解散房间','muted')}
  </div>`;
}

const lines = XIANGQI_GRID_LINES.map(l => `M${l.x1} ${l.y1}L${l.x2} ${l.y2}`).join('');
const coordinate = (i, flip) => flip ? 89 - i : i;
function boardView(board, side, last, sel = -1, hint = -1, targets = [], check, replay = false) {
  const cells = board.map((_, order) => {
    const i = coordinate(order, side === 'black'), p = board[i];
    const active = i === sel;
    const dest = targets.includes(i);
    const label = p ? colorName(p.color) + glyphOf(p) : '空位';
    const state = [active && 'picked', dest && (p ? 'take' : 'legal'), i === hint && 'suggest',
      last?.[0] === i && 'origin', last?.[1] === i && 'landed',
      p?.type === 'K' && p.color === check && 'danger'].filter(Boolean).join(' ');
    const piece = p ? `<span class="disk ${p.color}">${glyphOf(p)}</span>` : '';
    const marks = active || (dest && p) || (!active && last?.[1] === i) ? '<i class="corners"></i>' : '';
    return btn('cell',piece+marks,'cell '+state,`data-i="${i}" aria-label="${label} ${Math.floor(order/9)+1}行${order%9+1}列${dest ? ' 可走' : ''}" ${replay ? 'disabled' : ''}`);
  });
  return `<div class="board" aria-label="象棋棋盘">
    <svg class="grid" viewBox="0 0 8 9" preserveAspectRatio="none" aria-hidden="true"><path d="${lines}" fill="none" stroke="currentColor" stroke-width=".025"/></svg>
    <div class="river"><span>楚河</span><span>汉界</span></div>
    <div class="cells">${cells.join('')}</div>
  </div>`;
}
const player = (name, photo, side, status) => `<div class="player card">${face(photo)}<div>
    <b>${esc(name)}</b><small class="${side}">${colorName(side)}方</small></div>${status}</div>`;
function gameView(g, selected, hint) {
  const turn = turnAt(g.moves.length);
  const targets = g.legal.filter(m => m[0] === selected).map(m => m[1]);
  const status = g.finished ? outcomes[g.finished.result]
    : g.local ? colorName(turn)+'方走棋'
    : turn === g.side ? (g.check ? '请应将' : '轮到你走') : g.mode === 'ai' ? '小橘思考中' : '等待好友';
  const tool = (a, k, label, off) => btn(a,icon(k)+label,'',off ? 'disabled' : '');
  const clock = `<span class="clock">${icon('time')}<time>${formatTime(g.elapsed())}</time></span>`;
  return nav(g.puzzle ? '一步绝杀' : modes[g.mode]) + `<div class="table">
    ${player(g.name,g.face,other(g.side),clock)}
    ${boardView(g.board,g.side,g.moves.at(-1),selected,hint,targets,g.check && turn)}
    ${player(g.me+'（我）',g.guest ? 'friend' : 'host',g.side,`<strong class="turn">${status}<time></time></strong>`)}
    ${g.finished ? `<div class="buttons">${btn('review','查看复盘','soft')}${btn('more','对局结果','primary')}</div>` : `<div class="card bar">
      ${tool('undo','undo','悔棋',!g.canUndo())}
      ${g.mode === 'ai' ? tool('hint','hint','提示',turn !== g.side) : tool('draw','draw','求和')}
      ${tool('sound',soundOn ? 'audio' : 'mute',soundOn ? '音效' : '静音')}
      ${tool('more','more','更多')}
    </div>`}
  </div>`;
}
function replayView(r, frames, step, playing) {
  const n = r.moves.length;
  const last = r.moves[step-1];
  const label = step ? notation(frames[step-1],last) : '初始局面';
  return nav('棋局复盘') + `<div class="table replay">
    <div class="card replay-head ${r.result}">${face(r.face)}<div><b>${esc(r.me)} vs ${esc(r.name)}</b>
      <small>${esc(r.reason)} · ${n} 手 · ${formatTime(r.duration)}</small></div><strong>${outcomes[r.result]}</strong></div>
    ${boardView(frames[step], r.side, last, -1, -1, [], checked(frames[step],turnAt(step)) && turnAt(step), true)}
    <div class="card player-controls">
      <div>${glyph('prev','prev','上一步',!step)}${glyph('toggle',playing?'pause':'play',playing?'暂停':'回放',!n)}${glyph('next','next','下一步',step===n)}
      ${btn('moves',label+icon('list'),'move-list')}</div>
      <div><input type="range" aria-label="复盘进度" min="0" max="${n || 1}" value="${step}" ${!n ? 'disabled' : ''}><small>${step} / ${n}</small></div>
    </div>
    <div class="buttons">${btn('records','最近牌局','soft')}${btn('again','再来一局','primary')}</div>
  </div>`;
}
