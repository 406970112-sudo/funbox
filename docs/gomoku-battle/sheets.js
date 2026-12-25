function openSheet(id) {
  if (s.replaying) stopReplay();
  s.from = s.sheet === 'settings' && id === 'rules' ? 'settings' : '';
  s.sheet = id;
  render();
}
function closeSheet() {
  s.sheet = s.sheet === 'rules' && s.from === 'settings' ? 'settings' : '';
  s.from = '';
  render();
}

const settingLine = (key, icon, text) => `<label><view class="${icon}"></view>${text}
  <input type="checkbox" role="switch" data-pref="${key}" ${prefs[key] ? 'checked' : ''}></label>`;
const item = (action, icon, text) => `<button data-act="${action}">${icon ? `<view class="${icon}"></view>` : ''}${text}<view class="arrow"></view></button>`;
const fullButton = (action, cls, text) => `<button class="full ${cls}" data-act="${action}">${text}</button>`;
function settings(plus) {
  return `<view class="fields">
    ${settingLine('order','list-icon','显示手数')}
    ${settingLine('confirm','sample-pick',plus ? '落子前先确认' : '二次点击确认落子')}
    ${settingLine('showCoords','axis-icon','显示坐标')}
    ${settingLine('sound','speaker','落子音效')}
    ${item('rules','book-icon',copy.entry.rules)}
    </view><view class="fields">
    ${s.game.mode === 'ai' ? item('restart','icon revert','重新开局') : ''}
    ${item('quit','exit-icon','返回大厅')}</view>`;
}
function instructions(plus) {
  return `<view class="rules">
    <view class="legend row"><view class="sample-pick"></view>预选<view class="dot last-dot"></view>末手<view class="dash"></view>建议</view>
    <view class="chapter">预选与落子</view>${plus
      ? '点空位预选，再点同一位置或按「确认落子」。点其他空位可以换位置。关闭「落子前先确认」后，点一次直接落子。'
      : '默认点空位预选，再点同一位置落子。点其他空位可以换位置。关闭「二次点击确认落子」后，点一次直接落子。'}
    <view class="chapter">放大棋盘</view>点「放大」后可拖动棋盘，点「全盘」恢复。
    <view class="chapter">五连与胜负</view>双方轮流在 15 × 15 个交叉点上落子。横、竖、斜线连续五子及以上获胜，无禁手。棋盘下满无人获胜则和棋。
    <view class="chapter">计时与申请</view>限时局每手重新计时，超时判负。好友局的悔棋、求和和再来一局需对方同意，申请期间计时继续。
    <view class="chapter">再来一局</view>固定先手的对局轮换先手，随机先手每局重新抽取。重新开局保留当前先手。</view>`;
}
function sheetHtml(plus) {
  const id = s.sheet;
  if (!id || id.startsWith('lobby-')) return '';
  const g = s.game;
  const friend = g?.mode === 'friend';
  let title, desc = '', body, footer = fullButton('close', 'primary', '知道了');
  if (id === 'settings') {
    title = '对局设置';
    desc = '五子棋 · ' + copy.modes[g.mode];
    body = settings(plus);
    footer = fullButton('resign', 'risk', '<view class="flag-icon"></view>认输');
  } else if (id === 'rules') {
    title = copy.entry.rules;
    desc = '五子棋 · 黑棋先行';
    body = instructions(plus);
    if (s.from === 'settings') footer = fullButton('close','primary','返回设置');
  } else if (id === 'history') {
    title = copy.entry.history;
    desc = '本次预览的棋局';
    body = `<view class="fields">${historyGames.map((game, i) => item('history-' + i, '',
      esc(game.members[1].name) + ' · ' + ['和棋','胜','负'][game.winner + 1] + ' · ' + game.moves.length + ' 手')).join('')}
      ${item('scene-result', '', '示例棋局 · 五连胜 · 23 手')}</view>`;
    footer = fullButton('close', 'primary', '返回');
  } else if (id === 'menu') {
    title = '切换场景';
    desc = '切换后将重置棋局。好友操作均为本地模拟。';
    body = `<view class="fields">${Object.entries({entry:'对战大厅', play:'人机对局', timer:'限时对局', friend:'好友对局', result:'终局复盘'})
      .map(([key,label]) => item('scene-' + key,'',label)).join('')}</view>`;
    footer = fullButton('close','primary','取消');
  } else {
    const messages = {
      resign: ['确认认输？', `认输后，本局由 <text>${esc(g?.members[1].name)}</text> 获胜。`, '确认认输'],
      restart: ['重新开局？', '将覆盖当前进度，保留先手和比分。', '重新开局'],
      quit: ['返回大厅？', friend ? (g.seconds ? '离开后计时仍会继续，超时判负。可从大厅回到棋局。' : '离开不会认输，可从大厅回到棋局。') : '练习进度将保存在本机，可从大厅继续。', '返回大厅'],
      leave: s.owner ? ['解散房间？', '解散后，好友将无法加入这个房间。', '解散房间'] : ['退出房间？', '退出后，房主仍会留在房间内。', '退出房间'],
      overwrite: ['开始新练习？', '上次练习还没结束，开始新局会覆盖原进度。', '开始新练习'],
    };
    const [question, explanation, confirm] = messages[id];
    title = question;
    body = `<view class="confirm-copy">${explanation}</view>`;
    footer = fullButton('yes', 'danger', confirm) + fullButton('close', 'cancel', s.phase === 'playing' ? '继续对局' : '取消');
  }
  return `<view class="shade" data-act="close"><view class="sheet" data-act="hold" role="dialog" aria-modal="true" aria-label="${title}">
    <view class="grip"></view><view class="sheet-head row">
      ${body.includes('confirm-copy') ? '<view class="risk-icon"><view class="flag-icon"></view></view>' : ''}
      <view class="sheet-title">${title}</view><button class="close" data-act="close" aria-label="关闭"><view>×</view></button></view>
    ${desc ? `<view class="description">${desc}</view>` : ''}
    <scroll-view class="sheet-body"><view class="sheet-page">${body}</view></scroll-view>
    ${footer}</view></view>`;
}

function confirmSheet() {
  if (expired()) return;
  switch (s.sheet) {
    case 'quit': return toEntry(true);
    case 'leave': return toEntry();
    case 'restart': return beginGame(s.game, true);
    case 'overwrite': s.resume = null; return beginGame();
    case 'resign': return resolveAction('resign');
  }
}
