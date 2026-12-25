// The two previews share the room draft. No WeChat account, camera or room API is used.
const lobby = (() => {
  const code = '683291', password = '666666';
  const fields = {
    title: ['房间名称', '输入本局使用的房间名称', 12],
    name: ['我的昵称', '仅用于本次房间', 32],
    password: ['房间密码', '请输入 4～6 位数字', 6],
  };
  const art = (hero = false) => `<view class="art lobby-art${hero ? ' entry-art' : ''}" aria-hidden="true">
    <view class="art-placeholder">五子棋</view><img class="board-art" alt="" src="${asset('gomoku/pieces.png')}"></view>`;
  const btn = (act, text, cls = '', attrs = '') =>
    `<button class="${cls}" data-act="lobby-${act}" ${attrs}>${text}</button>`;

  function entry(s) {
    const d = s.draft, friend = d.mode === 'friend';
    const { intro, modes, entry } = copy;
    const choices = (key, list) => `<view class="create-choices">${list.map(([val, label]) =>
      btn('choose', label, 'create-choice' + (d[key] === val ? ' create-selected' : ''),
        `data-key="${key}" data-val="${val}" aria-pressed="${d[key] === val}"`)).join('')}</view>`;
    const info = friend ? `<view class="create-card create-info">${Object.keys(fields).map(key =>
      btn('edit', `<text>${fields[key][0]}</text><view class="create-value">
        ${key === 'name' ? `<view class="create-avatar">${playerFace(0, d.mode, d.name)}</view>` : ''}
        <text class="${key === 'password' ? 'create-password' : 'create-text'}">${esc(d[key])}</text>
        <view class="create-pen"></view></view>`, 'create-row', `data-key="${key}"`)).join('')}</view>`
      : `<view class="create-card create-options ai-level">
          <view class="create-heading">${entry.level}${playerFace(1, 'ai', '小橘')}</view>
          ${choices('level', [['easy', '轻松'], ['medium', '进阶'], ['hard', '高手']])}</view>`;
    return `<view class="hero">
      <view class="hero-top"><text class="entry-brand">你的功能盒 / ${modes[d.mode]}</text>
        ${btn('account', '<text class="account-mark">游</text><text>游客</text>', 'account-link')}</view>
      <view class="hero-content"><view><text class="hero-title">${friend ? intro.title : '和小橘练一盘棋'}</text>
        <text class="hero-desc">${friend ? intro.subtitle : '随时悔棋，卡住了就点提示'}</text></view>${art(true)}</view>
      </view>
      <view class="tabs-wrap">
        ${s.resume ? btn('resume', s.resume.mode === 'friend' || s.resume.code ? '继续上次棋局 · ' + code + '　›' : '继续上次练习　›', 'soft resume') : ''}
        <view class="mode-tabs">
          <view class="mode-tabs-thumb" style="transform:translateX(${friend ? 0 : 100}%)"></view>
          ${['friend', 'ai'].map(key => btn('choose', modes[key], 'mode-tab' + (d.mode === key ? ' active' : ''),
            `data-key="mode" data-val="${key}" aria-pressed="${d.mode === key}"`)).join('')}
        </view>
      </view>
      <view class="room-create">${info}
        <view class="create-card match-options">
          <view class="option-row"><view class="first-side">${entry.first}<view class="first-color"><view class="first-dot"></view>黑棋先行</view></view>
            ${choices('first', [['host', '我先手'], ['guest', friend ? '好友先手' : '小橘先手'], ['random', '随机']])}</view>
          <view class="option-row"><text>${entry.limit}</text>${choices('seconds', [[30, '30 秒'], [60, '60 秒'], [0, '不限时']])}</view>
        </view>
        <view class="chess-rules row"><text>15 路棋盘 · 黑棋先行</text>${btn('rules', entry.rules + '<view class="arrow"></view>', 'details')}</view>
        ${btn('start', friend ? entry.create : entry.start, 'primary-button create-submit')}
        ${friend ? `<view class="row secondary">
          ${btn('join', '<i class="lobby-keyboard"></i>' + entry.join, 'link')}
          ${btn('scan', '<i class="lobby-scan"></i>扫码加入', 'link')}</view>` : ''}
        ${btn('history', entry.history + ' ›', 'link records')}
      </view>`;
  }

  function waiting({ draft: d, owner, seats }) {
    const first = { random: '随机先手', host: '房主先手', guest: '好友先手' }[d.first];
    const alone = seats === 1;
    return `<view class="intro ticket card">
      <view><view class="headline">${esc(owner ? d.title : '好友棋局')}</view>
        ${btn('copy', `房间码　<text>${code}</text><text class="copy">${owner ? '复制口令' : '复制'}</text>`, 'room-code row')}
        ${owner ? `<view class="sub">密码　${esc(d.password)}</view>` : ''}</view>
      ${alone ? btn('invite', '<canvas class="qr-small"></canvas><text>放大邀请码</text>', 'qr-thumb') : art()}
      </view>
      <view class="card members">
        <view class="heading">房间成员 · ${seats} / 2</view>
        <view class="row pair"><text class="versus" aria-hidden="true">VS</text>
          ${[d.name, alone ? '等待好友' : '小满'].map((name, i) => `<view class="member">
            ${i && alone ? btn('invite', '＋', 'face empty', 'aria-label="邀请好友入座"') : playerFace(i, 'friend', name)}
            <view class="ellipsis">${esc(name)}${i || name === '我' ? '' : '（我）'}</view>
            <text class="sub">${i === Number(!owner) ? '房主' : alone ? '待加入' : '已准备'}</text></view>`).join('')}
        </view>
        <view class="sub">${first} · ${d.seconds ? '每手 ' + d.seconds + ' 秒' : '不限时'} · 黑棋先行</view>
      </view>
      ${alone ? '<view class="sub waiting">演示房间，邀请后可模拟好友加入</view>' + btn('invite', '邀请好友', 'primary')
        : owner ? btn('play', '开始对战', 'primary')
        : '<view class="sub waiting">已入座，等待房主开局</view>' + btn('play', '模拟房主开局', 'primary')}
      ${btn('leave', owner ? '解散房间' : '退出房间', 'link')}`;
  }

  function sheet(s, plus) {
    const { sheet: id, draft: d, lobbyForm: form, lobbyError: error } = s;
    if (!id?.startsWith('lobby-')) return '';
    const close = btn('close', '<view>×</view>', 'close', 'aria-label="关闭"');
    if (id === 'lobby-edit') {
      const [label, hint, len] = fields[form.key];
      return `<view class="room-create"><view class="create-mask" data-act="lobby-close">
        <view class="create-sheet" role="dialog" aria-label="${label}" data-act="lobby-hold">
          <view class="create-handle"></view>
          <view class="create-heading">${label}${btn('close', '×', 'create-close', 'aria-label="取消编辑"')}</view>
          <view class="create-input-wrap"><input class="create-input" data-lobby="value" maxlength="${len}"
            ${len === 6 ? 'inputmode="numeric"' : ''} aria-label="${label}" value="${esc(form.value)}" placeholder="${hint}"></view>
          <view class="create-caption ${error ? 'create-invalid' : ''}">${error || hint}</view>
          ${btn('save', '确定', 'primary-button create-submit')}</view></view></view>`;
    }
    const join = id === 'lobby-join', scan = id === 'lobby-scan';
    const field = (key, title, note, hint, attrs) => `<label class="field">
      <view class="row">${title}<text>${note}</text></view><input data-lobby="${key}" aria-label="${title}"
        autocomplete="off" ${attrs} value="${esc(form[key])}" placeholder="${hint}"></label>`;
    const title = join ? '输入房间码加入' : scan ? '好友邀请你下五子棋' : '邀请好友';
    const content = !join && !scan ? `<view class="qr-box">演示邀请码，仅供预览<canvas class="qr"></canvas>
      <view class="sub">房间码 <text>${code}</text>　密码 <text>${esc(d.password)}</text></view></view>`
      : `<view class="sheet-page">${join ? `
          ${field('code', '房间码', '6 位数字', plus ? '可粘贴房间码和密码' : '请输入房间码', plus ? 'maxlength="120"' : 'maxlength="6" inputmode="numeric"')}
          ${field('password', '房间密码', '4～6 位数字', '请输入房间密码', 'type="password" maxlength="6" inputmode="numeric"')}`
          : `<view class="invite-tip row">${art()}<view>通过好友邀请加入<view class="sub">模拟扫码成功，确认昵称即可入座。</view></view></view>`}
        ${field('name', '我的昵称', '仅在本局内显示', '填写昵称', 'maxlength="32"')}
        ${error ? `<view class="warning" role="alert">${error}</view>` : ''}
      </view>`;
    return `<view class="shade" data-act="lobby-close">
      <view class="sheet" data-act="lobby-hold" role="dialog" aria-label="${title}">
        <view class="grip"></view><view class="sheet-head row"><view class="sheet-title">${title}</view>${close}</view>
        ${join ? `<view class="description">演示房间码 ${code}，密码 ${password}</view>` : ''}
        <scroll-view class="sheet-body">${content}</scroll-view>
        ${join || scan ? btn('enter', '加入房间', 'primary full') : btn('seat', '模拟好友加入', 'primary full')}
      </view></view>`;
  }

  function action(act, el, s, plus) {
    const d = s.draft, f = s.lobbyForm;
    const { key, val } = el.dataset;
    s.lobbyError = '';
    switch (act) {
      case 'lobby-account': return toast('演示使用游客身份，无需登录');
      case 'lobby-rules': return openSheet('rules');
      case 'lobby-history': return openSheet('history');
      case 'lobby-leave': return openSheet('leave');
      case 'lobby-resume': return resumeGame();
      case 'lobby-copy': {
        const text = s.owner ? `房间码 ${code} 密码 ${d.password}` : code;
        const manual = () => toast('请手动复制 ' + text);
        if (!navigator.clipboard) return manual();
        return navigator.clipboard.writeText(text).then(() => toast(s.owner ? '已复制房间码和密码' : '已复制房间码'), manual);
      }
      case 'lobby-choose': d[key] = key === 'seconds' ? Number(val) : val; break;
      case 'lobby-edit':
        s.lobbyForm = { key, value: d[key] };
        s.lobbyFocus = plus;
        s.sheet = act;
        break;
      case 'lobby-save': {
        const value = f.value.trim();
        if (!value) s.lobbyError = '请填写' + fields[f.key][0];
        else if (f.key === 'password' && !/^\d{4,6}$/.test(value)) s.lobbyError = fields.password[1];
        else { d[f.key] = value; s.sheet = ''; }
        break;
      }
      case 'lobby-start':
        s.owner = true;
        if (d.mode === 'ai') return beginGame();
        s.phase = 'waiting';
        s.seats = 1;
        break;
      case 'lobby-join':
      case 'lobby-scan':
      case 'lobby-invite':
        s.lobbyForm = { code: '', password: '', name: d.name };
        s.sheet = act;
        break;
      case 'lobby-enter':
        if (s.sheet === 'lobby-join' && f.code !== code) s.lobbyError = '请输入演示房间码 ' + code;
        else if (s.sheet === 'lobby-join' && f.password !== password) s.lobbyError = '房间密码不正确';
        else if (!f.name.trim()) s.lobbyError = '请填写我的昵称';
        else {
          d.name = f.name.trim();
          Object.assign(s, { owner: false, phase: 'waiting', seats: 2, sheet: '' });
        }
        break;
      case 'lobby-seat': s.seats = 2; s.sheet = ''; break;
      case 'lobby-play': return beginGame();
      case 'lobby-close': s.sheet = ''; break;
      default: return;
    }
    render();
  }

  // Mirror typing without rerendering or moving the caret in the active pane.
  const panes = new Map();
  function input(el, s, plus) {
    const key = el.dataset.lobby;
    if (!key) return;
    const f = s.lobbyForm;
    f[key] = el.value;
    if (key === 'code' && plus) {
      const pair = el.value.match(/^\D*(\d{6})\D+(\d{4,6})\D*$/);
      if (pair) { f.code = el.value = pair[1]; f.password = pair[2]; }
    }
    for (const root of panes.values()) {
      root.querySelectorAll('input[data-lobby]').forEach(node => {
        if (node !== el) node.value = f[node.dataset.lobby];
      });
    }
  }
  function mounted(root, s, plus) {
    panes.set(plus, root);
    root.querySelectorAll('.qr-small, .qr').forEach(canvas => qrCanvas(canvas, code));
    root.querySelectorAll('.lobby-art img').forEach(img => {
      const loaded = () => img.classList.add('loaded');
      img.addEventListener('load', loaded);
      if (img.naturalWidth) loaded();
    });
    root.querySelectorAll('input[data-lobby]').forEach(el => {
      el.onkeydown = event => {
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          action(s.sheet === 'lobby-edit' ? 'lobby-save' : 'lobby-enter', el, s, plus);
        }
      };
      if (s.sheet === 'lobby-edit' && s.lobbyFocus === plus) { el.focus(); el.select(); }
    });
  }
  return {
    view: (s, plus) => `<scroll-view class="setup">
      <view class="setup-body ${s.phase === 'entry' ? 'mahjong-page entry-theme-general' : ''}">
        ${s.phase === 'entry' ? entry(s) : waiting(s)}
      </view></scroll-view>${sheet(s, plus)}`,
    mounted, input, action,
  };
})();
