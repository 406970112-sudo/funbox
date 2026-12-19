const paths = {
  back: 'M15.5 3 6.5 12l9 9',
  right: 'm9 5 7 7-7 7',
  down: 'm5 9 7 7 7-7',
  restart: 'M3 10a9 9 0 0 1 15.3-4.3L21 9m0-6v6h-6m6 5a9 9 0 0 1-15.3 4.3L3 15m0 6v-6h6',
  sun: 'M12 1v2m7.78 1.22-1.42 1.42M23 12h-2m-1.22 7.78-1.42-1.42M12 23v-2m-7.78-1.22 1.42-1.42M1 12h2M4.22 4.22l1.42 1.42',
  snow: 'M12 1v22M9 3l3 3 3-3M9 21l3-3 3 3M2.5 6.5l19 11M3 10l4-1-1-4M18 19l-1-4 4-1M2.5 17.5l19-11M3 14l4 1-1 4M18 5l-1 4 4 1',
  edit: 'M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM14 5l5 5M4 15l5 5',
  zoom: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5.5 5.5M7.5 10.5h6m-3-3v6',
  fit: 'M3 9V4a1 1 0 0 1 1-1h5m6 0h5a1 1 0 0 1 1 1v5M3 15v5a1 1 0 0 0 1 1h5m6 0h5a1 1 0 0 0 1-1v-5M8 8h8v8H8z',
  more: 'M4 12h.1m7.85 0h.1m7.85 0h.1',
  undo: 'M8 3 3 8l5 5M3 8h11.5a6 6 0 0 1 0 12H9',
  hint: 'M9 18c0-4-4-4.5-4-9A7 7 0 1 1 19 9c0 4.5-4 5-4 9zM10 21.5h4',
  resign: 'M4 22V3c5-4 10 4 16 0v12c-6 4-11-4-16 0',
  close: 'M6 6l12 12M6 18 18 6',
  prev: 'M5 5v14M18 5l-10 7 10 7z',
  play: 'M6 4v16l13-8z',
  pause: 'M7 5h2v14H7zm8 0h2v14h-2z',
  next: 'M19 5v14M6 5l10 7-10 7z',
  plus: 'M5 12h14M12 5v14',
};
function icon(name) {
  const fill = ['play', 'prev', 'next', 'pause'].includes(name) ? 'currentColor' : 'none';
  return `<svg aria-hidden="true" class="icon ${name}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    ${name === 'sun' ? '<circle cx="12" cy="12" r="6" fill="#ffbf20"/>' : ''}
    <path d="${paths[name]}"/></svg>`;
}
function safe(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}
const btn = (action, content, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-act="${action}" ${attrs}>${content}</button>`;
const glyph = (action, symbol, label, cls = '', disabled = false) =>
  btn(action, icon(symbol), cls, `aria-label="${label}" title="${label}" ${disabled ? 'disabled' : ''}`);
const avatar = (who, stone) =>
  `<span class="face ${who}">${stone ? `<i class="piece ${stone}"></i>` : ''}</span>`;

function nav(title) {
  return `<nav>${glyph('back','back','返回')}<strong>${title}</strong>
    <div class="capsule">${btn('menu','<i></i>', '', 'aria-label="演示菜单"')}
    ${btn('home','<b></b>', '', 'aria-label="返回大厅"')}</div></nav>`;
}
function options(field, items, value, cls = '') {
  const keys = field === 'seconds' ? ['30','60','0'] : Object.keys(items);
  return `<div class="choices ${cls}">${keys.map(id =>
    btn('set', items[id], '', `data-field="${field}" data-value="${id}" aria-pressed="${String(value) === id}"`)
  ).join('')}</div>`;
}
function optionRow(title, contents) {
  return `<div class="option"><h3>${title}</h3>${contents}</div>`;
}
const fields = { title: '房间名称', name: '我的昵称', password: '房间密码' };
const limits = { '30': '30 秒', '60': '60 秒', '0': '不限时' };
function entryView(form) {
  const { mode, name } = form;
  const friend = mode === 'friend';
  const [title, desc] = {
    friend: ['约上好友，来局五子棋','黑棋先行，先连成五子就赢'],
    ai: ['和小橘练一盘棋','随时悔棋，卡住了就点提示'],
    local: ['一部手机，两人对弈','面对面坐好，轮流执黑白棋'],
  }[mode];
  const profile = Object.entries(fields).map(([key, label]) =>
    btn('edit', `${label}<span>${key === 'name' ? avatar('host') : ''}<b>${safe(form[key])}</b>${icon('edit')}</span>`,
      'row', `data-field="${key}"`)).join('');
  const first = mode === 'local' ? [name.length > 3 ? '左方先手' : safe(name)+'先手', '小满先手'] : ['我先手', friend ? '好友先手' : '小橘先手'];
  return nav('五子棋') + `<div class="page entry">
    <div class="intro">
      <div class="entry-head">你的功能盒 / ${modes[mode]}
        ${btn('edit', `<i>已</i><span>${safe(name)}</span>`, 'account','data-field="name" aria-label="修改昵称"')}</div>
      <div class="hero"><div><h2>${title}</h2><p>${desc}</p></div><i class="art board-icon"></i></div>
    </div>
    ${options('mode', modes, mode, 'tabs')}
    ${friend ? `<div class="card info">${profile}</div>` :
      `<div class="card intro-players">
        ${avatar('host')}<b>${safe(name)}</b><em>VS</em><b>${mode === 'ai' ? '小橘 AI' : '小满'}</b>
        ${avatar(mode === 'ai' ? 'cat' : 'friend')}</div>`}
    <div class="card settings">
      ${mode === 'ai' ? optionRow('对手难度', options('level', levels, form.level)) : ''}
      ${optionRow('先手设置', options('first', { 0: first[0], 1: first[1], random: '随机' }, form.first))}
      ${optionRow('每手用时', options('seconds', limits, form.seconds))}
    </div>
    <div class="entry-links">${btn('rules','玩法规则'+icon('right'),'rules')}</div>
    ${btn('start', friend ? '创建房间' : '开始对战','primary')}
    ${friend ? btn('join','输入房间码加入','link join') : btn('practice','体验中盘对局','link join')}
  </div>`;
}
function lobbyView(room) {
  const { form, joined, guest, code } = room;
  return nav('等待开局') + `<div class="page lobby">
    <div class="ticket">
      <h2>${safe(form.title)}</h2><p>房间码 <b>${code}</b></p>
      <span>密码　${form.password}</span><i class="art board-icon"></i>
    </div>
    <div class="card seats"><h3>房间成员　${joined ? '2' : '1'} / 2</h3>
      <div class="pair">
        <div>${avatar('host')}<b>${safe(form.name)} (我)</b><small>${guest ? '已准备' : '房主'}</small></div>
        <em>VS</em>
        <div>${joined ? avatar('friend') : glyph('invite','plus','邀请好友','seat')}
          <b>${joined ? '小满' : '等待好友'}</b><small>${guest ? '房主' : joined ? '已准备' : '待加入'}</small></div>
      </div>
    </div>
    ${btn('rules',`玩法规则 <span>${['我先手','好友先手','随机先手'][form.first] || '随机先手'} · ${limits[form.seconds]}${icon('right')}</span>`,'card row')}
    <p class="notice">本地演示，好友由电脑模拟，房间码仅在本页有效。</p>
    ${joined ? btn('play','开始对战','primary') : btn('invite','邀请好友','primary')}
    ${btn('home',guest ? '退出房间' : '解散房间','link')}
  </div>`;
}

// Grid and hit targets share the same 15 equal intervals. The outer lines are half a cell from the edge.
const grid = `<svg class="grid" aria-hidden="true" viewBox="0 0 300 300">
  <path d="${Array.from({ length: size }, (_, i) => `M${10+20*i} 10v280M10 ${10+20*i}h280`).join('')}" />
  ${[[3,3],[11,3],[7,7],[3,11],[11,11]].map(([x,y]) =>
    `<circle cx="${10+x*20}" cy="${10+y*20}" r="2.9"/>`).join('')}</svg>`;
function boardView(m, count, live, showOrder) {
  const moves = m.moves.slice(0, count);
  const cells = new Map(moves.map((pos, i) => [gridIndex(pos), i]));
  const line = count === m.moves.length && m.line.length ? m.line : null;
  const coordinate = pos => `${10+20*pos.col},${10+20*pos.row}`;
  const win = line ? `<svg class="win" aria-hidden="true" viewBox="0 0 300 300">
    <path d="M${coordinate(line[0])}L${coordinate(line.at(-1))}"/></svg>` : '';
  const content = Array.from({ length: size * size }, (_, i) => {
    const n = cells.get(i);
    const chosen = live && m.selected === i;
    const suggested = live && m.hint === i;
    const stone = n == null ? '' : moves[n].stone;
    const last = n === count - 1 && !line;
    const disk = stone ? `<i class="piece ${stone} ${last ? 'last' : ''}">${showOrder ? n + 1 : ''}</i>`
      : chosen ? previewStone(m) : '';
    if (!live) return `<div class="cell">${disk}</div>`;
    const pos = point(i);
    const label = String.fromCharCode(65 + pos.col) + (pos.row + 1);
    return btn('cell', disk, `cell ${chosen ? 'selected' : ''} ${suggested ? 'suggested' : ''}`,
      `data-cell="${i}" aria-label="${label}${stone ? ' '+stoneName[stone] : ''}" tabindex="${i === (m.selected ?? 112) ? '0' : '-1'}" aria-pressed="${chosen}"`);
  }).join('');
  return `<div class="wood"><div class="board ${live ? 'live' : ''}" role="group" aria-label="15 × 15 五子棋盘">
    ${grid}${content}${win}</div></div>`;
}
function players(m) {
  const side = index => {
    const ai = m.form.mode === 'ai';
    const label = index && ai ? `小橘<span class="level"> · ${levels[m.form.level]}</span>` : safe(m.names[index]);
    const color = colorAt(index === 0 ? m.me : 1-m.me);
    return `<div class="player ${m.side === index && !m.finished ? 'active' : ''}" aria-label="${safe(m.names[index])}，${stoneName[color]}">
      ${avatar(index === 0 ? 'host' : ai ? 'cat' : 'friend', color)}
      <div><b>${label}</b><time data-side="${index}">${clock(m.elapsed[index])}</time></div>
    </div>`;
  };
  return `<div class="players">${side(0)}
    <div class="status" role="status"><b>${m.label}</b>
      <div><span>第 ${m.moves.length + 1} 手</span>${m.form.seconds ? `<time class="remaining">${m.remaining} 秒</time>` : ''}</div>
    </div>
    ${side(1)}</div>`;
}
function previewStone(m) {
  return `<i class="piece ${colorAt(m.turn)} ghost"></i>`;
}
function zoomLabel(zoomed) {
  return zoomed ? icon('fit') + '全盘' : icon('zoom') + '放大';
}
function gameView(m, prefs, zoomed) {
  const { mode } = m.form;
  const wait = m.auto ? 'disabled' : '';
  const title = { friend:'五子棋 · 模拟好友', ai:'五子棋', local:'五子棋 · 同屏' }[mode];
  return nav(title) + `<div class="page game ${zoomed ? 'zoomed' : ''}">
    ${players(m)}
    <div class="arena">${boardView(m, m.moves.length, true, prefs.order)}</div>
    <div class="actions card">
      ${btn('undo',icon('undo')+'悔棋','', m.canUndo ? '' : 'disabled')}
      ${mode === 'friend' ? btn('draw','求和') : btn('hint',icon('hint')+'提示','',wait)}
      ${btn('zoom', zoomLabel(zoomed), '', `aria-pressed="${zoomed}"`)}
      ${btn('settings',icon('more')+'更多')}
    </div>
  </div>`;
}
function resultView(m, step) {
  const draw = m.winner === -1, win = m.winner === 0;
  const title = draw ? '本局和棋' : m.form.mode === 'local' ?
    stoneName[colorAt(m.winner === 0 ? m.me : 1-m.me)]+'获胜！' : win ? '你赢了！' : '惜败一局';
  const message = draw ? m.reason : m.reason === '五连' ? stoneName[m.moves.at(-1).stone]+'五连'
    : (m.form.mode === 'local' ? safe(m.names[1-m.winner]) : win ? '对方' : '我方')+m.reason;
  return nav('棋局复盘') + `<div class="page result">
    <div class="banner ${win || (!draw && m.form.mode === 'local') ? '' : 'neutral'}">
      <i class="art ${win || (!draw && m.form.mode === 'local') ? 'trophy' : 'board-icon'}"></i>
      <div><h2>${title}</h2><p>${message} · ${clock(m.total)}</p></div>
      <div class="score" aria-label="${safe(m.names.join(' 对 '))}">
        ${avatar('host')}<strong>${m.score.join(' : ')}</strong>${avatar(m.form.mode === 'ai' ? 'cat' : 'friend')}
      </div>
    </div>
    <div class="record"></div>
    <div class="replay">
      <div class="transport"></div>
      <input type="range" aria-label="复盘手数" min="0" max="${m.moves.length}" value="${step}" ${m.moves.length ? '' : 'disabled'}>
      <span class="step"></span>
    </div>
    <div class="pair">
      ${btn('home','返回大厅','soft')+btn('rematch','再来一局','primary')}
    </div>
  </div>`;
}
function replayButtons(step, total, playing) {
  return glyph('prev', 'prev', '上一手', '', step === 0) +
    glyph('toggle', playing ? 'pause':'play', playing ? '暂停':'播放棋局', 'primary', !total) +
    glyph('next', 'next', '下一手', '', step === total);
}
