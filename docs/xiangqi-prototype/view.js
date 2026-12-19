const shapes = {
  back:'m15.5 3-9 9 9 9', right:'m9 5 7 7-7 7', down:'m5 9 7 7 7-7',
  reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  sun:'M12 1v2m7.78 1.22-1.42 1.42M23 12h-2m-1.22 7.78-1.42-1.42M12 23v-2m-7.78-1.22 1.42-1.42M1 12h2M4.22 4.22l1.42 1.42',
  snow:'M12 1v22M9 3l3 3 3-3M9 21l3-3 3 3M2.5 6.5l19 11M3 10l4-1-1-4M18 19l-1-4 4-1M2.5 17.5l19-11M3 14l4 1-1 4M18 5l-1 4 4 1',
  audio:'M10.6 3.5 5.2 8H2.5A1.5 1.5 0 0 0 1 9.5v5A1.5 1.5 0 0 0 2.5 16h2.7l5.4 4.5a.85.85 0 0 0 1.4-.7V4.2a.85.85 0 0 0-1.4-.7ZM16 8a5.5 5.5 0 0 1 0 8M19 5a9.6 9.6 0 0 1 0 14',
  mute:'M11 3.5 5.2 8H2v8h3.2l5.8 4.5zM16 9l6 6m0-6-6 6',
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
  const solid = ['play','prev','next','pause'].includes(k);
  return `<svg class="icon ${k}" viewBox="0 0 24 24" aria-hidden="true" fill="${solid ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${k === 'more' ? 4.4 : 2.1}" stroke-linecap="round" stroke-linejoin="round">
    ${k === 'sun' ? '<circle cx="12" cy="12" r="5.6" fill="#ffc52d"/>' : ''}
    <path d="${shapes[k]}"/></svg>`;
}
const esc = str => String(str).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn = (action, html, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-act="${action}" ${attrs}>${html}</button>`;
const glyph = (a,k,label,off = false) => btn(a,icon(k),'',`aria-label="${label}" title="${label}" ${off ? 'disabled' : ''}`);
const face = who => `<i class="face ${who}"></i>`;
const fields = {
  title:{label:'房间名称', length:12, hint:'输入本局使用的房间名称'},
  me:{label:'我的昵称', length:32, hint:'仅用于本次房间'},
  password:{label:'房间密码', length:6, hint:'请输入 4～6 位数字，留空不设密码'},
};
const times = { '30':'30 秒', '60':'60 秒', '0':'不限时' };
const firstChoices = { red:'我先手', black:'好友先手', random:'随机' };
function nav(title) {
  return `<nav>${glyph('back','back','返回')}<strong>${title}</strong>
    <div class="capsule">${glyph('menu','more','演示菜单')}${btn('home','<i></i>','','aria-label="返回大厅"')}</div></nav>`;
}
function choices(key, values, current) {
  const keys = key === 'limit' ? ['30','60','0'] : Object.keys(values);
  const root = { filter:'tabs', mode:'mode-tabs' }[key] || 'create-choices';
  const item = { filter:'', mode:'mode-tab' }[key] ?? 'create-choice';
  const thumb = key === 'mode' ? `<i class="mode-tabs-thumb" aria-hidden="true" style="transform:translateX(${current === 'ai' ? 100 : 0}%)"></i>` : '';
  return `<div class="${root}">${thumb}${keys.map(k =>
    btn('choose', values[k], item, `data-field="${key}" data-value="${k}" aria-pressed="${String(current) === k}"`)).join('')}</div>`;
}
function hero(title, copy, trophy = false) {
  return `<div class="banner"><div><h2>${esc(title)}</h2><p>${copy}</p></div><i class="art ${trophy ? 'cup' : 'pieces'}"></i></div>`;
}
function roomInfo(form) {
  if (form.mode === 'ai') return `<div class="create-card create-options">
    <div class="create-heading">对手难度${face('cat')}</div>
    ${choices('level',levels,form.level)}
  </div>`;
  return `<div class="create-card create-info">${Object.entries(fields).map(([key, {label}]) => btn('edit',
    `<span>${label}</span><span class="create-value">
      ${key === 'me' ? '<i class="create-avatar"><i class="create-face face host"></i></i>' : ''}
      <span class="create-text ${key === 'password' && form[key] ? 'create-password' : ''}">${esc(form[key] || '未设置')}</span>
      <i class="create-pen" aria-hidden="true"></i></span>`, 'create-row', `data-field="${key}"`)).join('')}</div>`;
}
function roomEditor(key, value) {
  const spec = fields[key];
  return `<section class="create-sheet" role="dialog" aria-label="${spec.label}">
    <div class="create-handle"></div>
    <div class="create-heading">${spec.label}${btn('close','×','create-close','aria-label="取消编辑"')}</div>
    <div class="create-input-wrap"><input class="create-input" aria-label="${spec.label}" enterkeyhint="done"
      maxlength="${spec.length}" value="${esc(value)}" placeholder="${spec.hint}" ${key === 'password' ? 'inputmode="numeric"' : ''}></div>
    <div class="create-caption" aria-live="polite">${spec.hint}</div>
    ${btn('save','确定','primary-button create-submit')}
  </section>`;
}
function modeCopy(mode) {
  return mode === 'friend'
    ? ['约上好友，来局象棋','红方先行，将死对方就赢','好友先手','创建房间']
    : ['和小橘练一盘棋','随时悔棋，卡住了就点提示','小橘先手','开始对战'];
}
function roomActions(mode) {
  return mode === 'friend'
    ? btn('join','<i class="keyboard"></i>输入房间码加入')+btn('scan','<i class="scan"></i>扫码加入')
    : btn('records',icon('time')+'最近牌局');
}
function entryView(form) {
  const [title,desc,opponentFirst,start] = modeCopy(form.mode);
  return nav('中国象棋') + `<div class="entry mahjong-page entry-theme-general">
    <div class="hero">
      <div class="hero-top"><span class="entry-brand">你的功能盒 / ${modes[form.mode]}</span>
        ${btn('account',`<span class="account-mark">已</span><span>${esc(form.me)}</span>`,'account-link')}</div>
      <div class="hero-content"><div><span class="hero-title">${title}</span><span class="hero-desc">${desc}</span></div>
        <i class="art entry-art" aria-hidden="true"></i></div>
    </div>
    ${choices('mode',modes,form.mode)}
    <div class="room-create">
      ${roomInfo(form)}
      <div class="create-card match-options">
        <div class="option-row"><span>先手设置</span>${choices('first',{...firstChoices,black:opponentFirst},form.first)}</div>
        <div class="option-row"><span>每手用时</span>${choices('limit',times,form.limit)}</div>
      </div>
      <div class="chess-rules"><span>九路十行 · 红方先行</span>${btn('rules','玩法规则'+icon('right'))}</div>
      ${btn('start',start,'primary-button create-submit')}
      <div class="actions">${roomActions(form.mode)}</div>
    </div>
  </div>`;
}

// Keep the sliding thumb and both rows of settings mounted during switches.
function updateMode(entry, form) {
  const [title,desc,opponentFirst,start] = modeCopy(form.mode);
  const find = sel => entry.querySelector(sel);
  find('.mode-tabs-thumb').style.transform = `translateX(${form.mode === 'ai' ? 100 : 0}%)`;
  find('.entry-brand').textContent = '你的功能盒 / '+modes[form.mode];
  find('.hero-title').textContent = title;
  find('.hero-desc').textContent = desc;
  find('.create-card').outerHTML = roomInfo(form);
  find('[data-field="first"][data-value="black"]').textContent = opponentFirst;
  find('[data-act="start"]').textContent = start;
  find('.actions').innerHTML = roomActions(form.mode);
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
    ${choices('filter',{ all:'全部',...modes },filter)}
    <div class="card stats">${[[total,'总局数'],[wins,'胜局'],[rate,'胜率']].map(([n,t]) =>
      `<div><strong>${n}</strong>${t}</div>`).join('')}</div>
    <div class="records">${shown.map(r => btn('replay',`
      <span class="record-head">${face(r.face)}<span><b>${esc(r.name)}</b><small>${modes[r.mode]}</small></span><strong>${outcomes[r.result]}</strong></span>
      <span class="record-foot"><span>执${colorName(r.side)} · ${r.moves.length} 手 · ${formatTime(r.duration)}</span><time>${esc(recordTime(r))}</time><b>复盘${icon('right')}</b></span>`,
      'card record '+r.result,`data-id="${r.id}"`)).join('')}</div>
  </div>`;
}
function roomView(room) {
  const {title, me, first, limit, password} = room.form;
  const ready = room.kind;
  return nav('等待开局') + `<div class="page lobby">
    <div class="card room-ticket">
      <div class="room-info">
        <h2>${esc(title)}</h2>
        <div>房间码 ${btn('copy',room.code + icon('copy'),'code')}</div>
        <div>${password ? '<span>密码</span>'+esc(password) : '无需密码'}</div>
      </div>
      ${ready ? '<i class="art"></i>' : btn('qr',
        '<canvas class="room-qr" aria-label="房间二维码"></canvas><span>放大邀请码</span>',
        'qr-thumb','aria-label="放大邀请码"')}
    </div>
    <div class="card seats">
      <h3>房间成员 · ${ready ? 2 : 1} / 2</h3>
      <div class="pair"><div>${face('host')}<b>${esc(me)}（我）</b><small>房主</small></div><em>VS</em>
      <div>${ready ? face('friend') : glyph('invite','plus','邀请入座')}<b>${ready ? '阿梨' : '等待好友'}</b><small>${ready ? room.kind === 'local' ? '同屏对弈' : '已准备 · 模拟' : '待加入'}</small></div></div>
      <p>${first === 'random' ? '随机先手' : firstChoices[first]} · ${limit ? '每步 ' : ''}${times[limit]} · 红方先行</p>
    </div>
    ${ready ? btn('playRoom','开始对战','primary') :
      '<div class="scan-tip">分享邀请链接，或让好友扫码加入</div>'
      +btn('invite','邀请好友','primary')+btn('sit','两人同屏下棋','soft')}
    ${btn('leave','解散房间','muted')}
  </div>`;
}

function shareView(room,url) {
  return `<div class="ticket"><b>${esc(room.form.title)}</b>
    <small>房间码 ${room.code} · 好友点开链接即可免密加入</small></div>
    <input class="text invite-link" aria-label="邀请链接" readonly value="${esc(url)}">
    <small>本地试玩时，请在同一浏览器的新标签页中打开。</small>
    <div class="buttons">
      ${navigator.share && /^https?:/.test(url) ? btn('systemShare','系统分享','soft') : ''}
      ${btn('copyLink','复制邀请链接','primary')}
    </div>
    <a class="muted try-link" href="${esc(url)}" target="_blank" rel="noopener">以好友身份打开</a>`;
}

function qrView(room) {
  return `<div class="invite-preview">
    <b>${esc(room.form.title)}</b>
    <canvas class="large-qr" aria-label="本局邀请码"></canvas>
    <p>让好友在象棋大厅点「扫码加入」</p>
    <small>房间码 ${room.code} · 本机试玩有效</small>
    ${btn('saveQr','保存二维码','soft')}
    ${btn('simulate','模拟好友扫码加入','primary')}
  </div>`;
}

function scanView(available) {
  return `<p>扫描房主等待页上的二维码，或选择保存的二维码图片。</p>
    <div class="scan-source">
      <input type="file" accept="image/*" capture="environment" hidden aria-label="拍照扫码">
      <input type="file" accept="image/*" hidden aria-label="选择二维码图片">
      ${btn('photo','拍照扫码','soft')}${btn('album','从相册选择','soft')}
    </div>
    <small>图片仅在本机识别，邀请码限同一浏览器使用。</small>
    ${available.length ? available.map(room => btn('readQr','识别本页邀请码 · '+room.code,
        'primary',`data-code="${room.code}"`)).join('') :
      btn('scanned','体验示例房间 · 683291','primary')}
    ${btn('join','输入房间码加入','muted')}`;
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
  return nav(modes[g.mode]) + `<div class="table">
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
