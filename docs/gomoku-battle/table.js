const coord = p => table.cells[p]?.label || '';
const stoneName = index => index % 2 ? '白棋' : '黑棋';
function playerFace(index, mode, name) {
  const key = index === 0 ? 'boy-cap' : mode === 'ai' ? 'cat' : 'girl-braids';
  return `<view class="face" aria-hidden="true">${esc(Array.from(name || '我')[0])}<img alt="" src="${asset('avatars/' + key + '.jpg')}"></view>`;
}
function art(key, fallback) {
  return `<view class="art"><view class="art-placeholder">${fallback}</view><img class="board-art" alt="" src="${asset('gomoku/' + key + '.png')}"></view>`;
}

function players(g, plus) {
  const canPlay = rules.canPlay(g);
  const count = g.moves.length;
  const turn = !canPlay ? g.mode === 'ai' ? '小橘思考中' : copy.table.waiting
    : !plus && s.selected >= 0 ? copy.table.confirm : copy.table.turn;
  const sides = g.members.map(({name}, i) => {
    const level = g.mode === 'ai' && i === 1 ? `<text class="level"> · ${levels[g.level]}</text>` : '';
    return `<view class="side row ${rules.turn(g) === i ? 'active' : ''}">
      <view class="portrait">${playerFace(i, g.mode, name)}<view class="stone ${i === g.black ? 'black' : 'white'}"></view></view>
      <view class="identity"><view class="ellipsis">${esc(name)}${level}</view>
        <view class="time">${plus ? '用时 ' : ''}<text data-time="player${i}"></text></view>
      </view></view>`;
  }).join('');
  const remaining = `<text data-time="remaining"></text>`;
  const progress = g.seconds ? '<view class="turn-track"><view></view></view>' : '';
  return `<view class="top row card">${sides}
    <view class="turn" role="status"><view class="ellipsis ${!canPlay && g.mode === 'ai' ? 'thinking' : ''}">${turn}</view>
    <view class="time">第 ${count + 1} 手${!plus && g.seconds ? ' · ' + remaining : ''}</view></view>${progress}</view>`;
}
function contextRow(g) {
  const count = g.moves.length;
  return `<view class="context row">
    <view class="row"><i class="stone ${g.black ? 'white' : 'black'}"></i>你执${g.black ? '白' : '黑'}</view>
    ${g.seconds ? '<view class="limit">本手剩 <text data-time="remaining"></text></view>' : ''}
    <view>${count ? `上手 ${stoneName(count - 1)} ${coord(g.moves.at(-1))}` : '黑棋先行'}</view></view>`;
}
function decision(g) {
  if (s.selected >= 0) {
    return `<view class="decision row actions"><button class="chosen" data-act="cancel">取消</button>
      <button class="primary" data-act="commit">确认落子<text>${coord(s.selected)}</text></button></view>`;
  }
  const text = !rules.canPlay(g) ? (g.mode === 'ai' ? '小橘正在思考…' : '等待好友落子')
    : s.analyzing ? '正在分析棋局…' : s.hint >= 0 ? `建议落在 ${coord(s.hint)}，轻点虚线圈${prefs.confirm ? '预选' : '落子'}`
    : !prefs.confirm ? '轻点空位直接落子' : s.zoom ? '拖动查看棋盘，轻点空位预选' : '轻点空位预选，确认后落子';
  return `<view class="decision guide" role="status">${text}</view>`;
}
function toolsRow(g) {
  const labels = copy.controls;
  const button = (action, cls, text, disabled = false) =>
    `<button data-act="${action}" ${disabled ? 'disabled' : ''} class="${action === 'zoom' && s.zoom ? 'chosen' : ''}"><view class="${cls}"></view>${text}</button>`;
  const second = g.mode === 'friend' ? button('draw','icon equal',labels.draw) :
    button('hint','icon bulb', s.analyzing ? '分析中…' : labels.hint, !rules.canPlay(g) || s.analyzing);
  const first = s.offer ?
    `<view class="sent">等待回应 · <text data-time="offer"></text> 秒<view class="time">继续走棋将结束本次申请</view></view>` :
    button('undo','icon revert',labels.undo,!rules.canUndo(g)) + second;
  return `<view class="row controls card">${first}
    ${button('zoom', 'icon lens' + (s.zoom ? ' fit' : ''), s.zoom ? labels.fit : labels.zoom)}
    ${button('settings', 'dots', labels.more)}</view>`;
}
function updateTime({root}, time) {
  const update = (key, value) => {
    const node = root.querySelector(`[data-time="${key}"]`);
    if (!node) return;
    if (node.textContent !== value) node.textContent = value;
    if (key === 'remaining') node.classList.toggle('urgent', time.remaining <= 5);
  };
  update('player0', time.times[0]);
  update('player1', time.times[1]);
  update('remaining', time.remaining + ' 秒');
  if (s.offer) update('offer', String(Math.max(0, Math.ceil((s.offer.until - Date.now()) / 1000))));
  const track = root.querySelector('.turn-track');
  if (track) {
    track.classList.toggle('ending', time.remaining <= 5);
    track.firstElementChild.style.width = time.progress + '%';
  }
}

function resultHeader(g) {
  const title = g.winner === -1 ? '和棋' : g.winner === 0 ? '你赢了！' : '对方获胜';
  const duration = clockView.timing(g, Date.now(), rules).duration;
  return `<view class="row summary card">${g.winner === 0 ? art('cup', '胜') : art('pieces', '棋')}
    <view class="summary-text"><view class="outcome">${title}</view>
      <view class="time">${g.reason} · ${g.moves.length} 手 · ${duration}</view></view>
    <view class="score">${g.score.join(' : ')}<view class="time">本场比分</view></view></view>`;
}
function review(g, plus) {
  const total = g.moves.length;
  const label = !plus ? '对局回放' : !s.step ? '开局' : `第 ${s.step} 手 · ${stoneName(s.step - 1)} ${coord(g.moves[s.step - 1])}`;
  const end = plus && s.step !== total;
  return `<view class="review card">
    <view class="review-head row"><text>${label}</text>
      <button class="link" data-act="${end ? 'end' : 'history'}">${end ? '回到终局' : copy.entry.history}<view class="arrow"></view></button>
    </view><view class="row transport">
    <button aria-label="上一步" data-act="prev" ${!s.step ? 'disabled' : ''}><view class="arrow prev"></view></button>
    <button aria-label="${s.replaying ? '暂停' : '回放'}" data-act="replay" ${!total ? 'disabled' : ''}><view class="play-circle"><view class="${s.replaying ? 'pause' : 'play'}"></view></view></button>
    <button aria-label="下一步" data-act="next" ${s.step >= total ? 'disabled' : ''}><view class="arrow"></view></button>
    <input type="range" aria-label="回放手数" min="0" max="${total || 1}" value="${s.step}" ${!total ? 'disabled' : ''}>
    <text>${s.step} / ${total}</text></view></view>`;
}
function endActions(g) {
  const next = g.first === 'random' ? '随机' : g.black === 1 ? '我' : g.mode === 'ai' ? '小橘' : '好友';
  return `<view class="end-actions"><view class="row actions">
    <button class="neutral" data-act="back">${copy.result.back}</button>
    <button class="primary" data-act="again" ${s.offer ? 'disabled' : ''}><view>${s.offer ? '等待好友回应' : copy.result.again}
    <view class="again-note">下局${next}先手</view></view></button>
    </view></view>`;
}

const grid = table.axis.map(at => `<view class="line vertical" style="left:${at}%"></view><view class="line horizontal" style="top:${at}%"></view>`).join('');
const labels = table.axis.map((at, i) => `<text class="coord coord-x" style="left:${at}%">${table.cells[i].file}</text><text class="coord coord-y" style="top:${at}%">${i+1}</text>`).join('');

function boardHtml(panel, g, playing, motion) {
  const {area, pan} = panel;
  const {stones, stroke, last} = table.diagram(g, s.step);
  const cells = table.cells.map(({id, label, star}) => {
    const stone = stones[id];
    const selected = playing && id === s.selected;
    const content = star ? '<view class="star"></view>' : '';
    let mark = '', description = '空位';
    if (stone) {
      description = stoneName(stone.order - 1);
      if (last === id && prefs.order) mark += '<view class="last-corners"></view>';
      mark += `<view class="stone ${stone.color} ${last === id && motion === 'last' ? 'last' : ''}">
        ${prefs.order ? `<text style="font-size:${area.board * .022}px">${stone.order}</text>` : last === id ? '<view class="red-dot"></view>' : ''}</view>`;
    } else if (selected) {
      mark = `<view class="pick"><view class="stone ${rules.color(s.step)}"></view></view>`;
      description = '已预选';
    } else if (id === s.hint) {
      mark = '<view class="suggest"></view>';
      description = '建议';
    }
    return `<view role="button" tabindex="${playing && id === panel.cursor ? '0' : '-1'}" class="cell ${stone?.winning ? 'winning' : ''}" data-point="${id}" aria-label="${label} ${description}">${content}${mark}</view>`;
  }).join('');
  return `<view class="viewport" style="width:${area.width}px;height:${area.height}px">
    <view class="board" style="width:${area.board}px;height:${area.board}px;transform:translate(${pan.x}px,${pan.y}px)">
      <view class="maple" style="background-image:url('${asset('gomoku/maple.jpg')}')"></view>
      <view class="board-grid" style="inset:${area.inset}px">${prefs.showCoords ? labels : ''}${grid}
      <view class="cells">${cells}</view>${stroke ? `<view class="win-line" style="${stroke}"></view>` : ''}
      </view></view></view>`;
}
function originalArea(info, zoom, edge) {
  const width = info.windowWidth - 8;
  const reserve = info.windowHeight <= 700 ? 56 + 66 + 3 * 6 : 84 + 74 + 3 * 8;
  const height = Math.max(160, info.windowHeight - reserve - Math.max(10, edge));
  const full = Math.min(width, height);
  return zoom ? {width, height, board: Math.max(height, Math.round(width * 1.8)), inset: 0}
    : {width: full, height: full, board: full, inset: 0};
}
function matchHtml(panel, motion) {
  const {root,plus} = panel;
  const g = s.game, playing = s.phase === 'playing';
  const info = {windowWidth: root.clientWidth, windowHeight: root.clientHeight};
  const edge = parseFloat(getComputedStyle(root).getPropertyValue('--safe-bottom')) || 0;
  info.screenHeight = edge;
  info.safeArea = { bottom: 0 };
  // The original playing view had only a player card and a toolbar.
  const area = plus || !playing ? table.area(info, s.zoom, g, prefs.showCoords)
    : originalArea(info, s.zoom, edge);
  if (!plus && prefs.showCoords) area.inset = Math.round(area.board * .034);
  const target = Math.max(s.selected, s.hint);
  const resized = panel.area?.board !== area.board || panel.area?.height !== area.height;
  if (!s.zoom) panel.pan = {x: 0, y: 0};
  else if (resized || motion === 'last' || motion === 'hint' || motion === 'zoom') {
    panel.pan = table.focus(area, g.moves, target, resized || motion === 'zoom' ? null : panel.pan);
  }
  panel.area = area;
  return `<view class="match ${s.phase} ${s.zoom ? 'zoom' : ''}">
    ${playing ? players(g, plus) : resultHeader(g)}
    ${plus && playing ? contextRow(g) : ''}
    ${boardHtml(panel, g, playing, motion)}
    ${playing ? (plus ? decision(g) : '') + toolsRow(g) : review(g, plus) + endActions(g)}
  </view>`;
}
