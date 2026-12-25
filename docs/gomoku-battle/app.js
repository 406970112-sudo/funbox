const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const asset = key => assets[key];

function qrCanvas(canvas, text) {
  const qr = new QRCode(0, QRCode.QRErrorCorrectLevel.M);
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  canvas.width = canvas.height = (count + 8) * 8;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#16221d';
  for (let row = 0; row < count; row++)
    for (let col = 0; col < count; col++)
      if (qr.isDark(row, col)) ctx.fillRect((col + 4) * 8, (row + 4) * 8, 8, 8);
}

const sounds = new Map();
function sound(name) {
  if (!prefs.sound || !navigator.userActivation?.hasBeenActive) return;
  if (!sounds.has(name)) sounds.set(name, new Audio(asset('gomoku/' + name + '.mp3')));
  const effect = sounds.get(name);
  effect.currentTime = 0;
  effect.play().catch(() => {});
}
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  for (const {notice} of panels) {
    notice.textContent = message;
    notice.hidden = !message;
  }
  if (message) toastTimer = setTimeout(() => toast(''), 1750);
}

function act(el, plus) {
  const action = el.dataset.act;
  if (action.startsWith('lobby-')) return lobby.action(action, el, s, plus);
  if (action.startsWith('scene-')) return loadScene(action.slice(6));
  if (action.startsWith('history-')) return showGame(historyGames[Number(action.slice(8))]);
  const g = s.game;
  switch (action) {
    case 'hold': break;
    case 'back':
      if (s.sheet) return closeSheet();
      if (s.phase === 'playing') return openSheet('quit');
      if (s.phase === 'waiting') return openSheet('leave');
      if (s.phase === 'entry') return s.resume ? resumeGame() : loadScene('play');
      return toEntry();
    case 'close': return closeSheet();
    case 'yes': return confirmSheet();
    case 'cancel': s.selected = -1; return render();
    case 'commit': return tap(s.selected, plus);
    case 'undo': if (rules.canUndo(g)) offer('undo'); break;
    case 'draw': return offer('draw');
    case 'hint': return analyze(true);
    case 'zoom': s.zoom = !s.zoom; return render('zoom');
    case 'prev': return seek(s.step - 1);
    case 'next': return seek(s.step + 1);
    case 'end': return seek(g.moves.length);
    case 'again': stopReplay(); return g.mode === 'friend' ? offer('rematch') : beginGame(g);
    case 'replay': return toggleReplay();
    default: openSheet(action);
  }
}

function syncPan(panel, x, y) {
  const {area,root} = panel;
  panel.pan = {
    x: Math.min(0, Math.max(area.width - area.board, x)),
    y: Math.min(0, Math.max(area.height - area.board, y)),
  };
  root.querySelector('.board').style.transform = `translate(${panel.pan.x}px,${panel.pan.y}px)`;
  const viewport = root.querySelector('.viewport');
  const pos = panel.pan;
  viewport.classList.toggle('west', pos.x < -1);
  viewport.classList.toggle('east', pos.x + area.board > area.width + 1);
  viewport.classList.toggle('north', pos.y < -1);
  viewport.classList.toggle('south', pos.y + area.board > area.height + 1);
}

function events(panel) {
  const {plus,shadow,root} = panel;
  let drag = null;
  shadow.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled) act(el, plus);
  });
  shadow.addEventListener('input', e => {
    const el = e.target;
    if (el.type === 'range') return seek(Number(el.value));
    if (el.dataset.pref) {
      const key = el.dataset.pref;
      prefs[key] = el.checked;
      if (key === 'confirm') s.selected = -1;
      if (key === 'sound') {
        if (el.checked) sound('on');
        else for (const effect of sounds.values()) effect.pause();
      }
      render(key === 'showCoords' ? 'zoom' : 'preference');
      return;
    }
    lobby.input(el,s,plus);
  });
  shadow.addEventListener('error', e => {
    if (e.target.tagName === 'IMG') e.target.hidden = true;
  }, true);
  root.addEventListener('pointerdown', e => {
    const target = e.target.closest('[data-point]');
    if (!target || s.sheet || s.phase !== 'playing' || e.button !== 0) return;
    if (!e.isPrimary || drag) { drag = null; return; }
    root.setPointerCapture(e.pointerId);
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, point:Number(target.dataset.point), moved:false, pan:panel.pan};
  });
  root.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx,dy) >= 6) drag.moved = true;
    if (drag.moved && s.zoom) {
      for (const side of panels) if (side.root.clientWidth && side.area)
        syncPan(side, drag.pan.x + dx, drag.pan.y + dy);
    }
  });
  root.addEventListener('pointerup', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const {point, moved, x, y} = drag;
    drag = null;
    if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 6) {
      panel.cursor = point;
      tap(point, plus);
    }
  });
  root.addEventListener('lostpointercapture', () => { drag = null; });
  shadow.addEventListener('keydown', e => {
    const cell = e.target.closest('[data-point]');
    if (!cell || s.phase !== 'playing') return;
    const deltas = {ArrowRight:1, ArrowLeft:-1, ArrowUp:-15, ArrowDown:15};
    const p = Number(cell.dataset.point);
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      tap(p,plus);
      root.querySelector(`[data-point="${p}"]`)?.focus({preventScroll:true});
    } else if (e.key in deltas) {
      e.preventDefault();
      const next = p + deltas[e.key];
      if (!table.cells[next] || Math.abs(p%15 - next%15) > 1) return;
      cell.tabIndex = -1;
      panel.cursor = next;
      const target = root.querySelector(`[data-point="${next}"]`);
      target.tabIndex = 0;
      if (s.zoom) {
        const pos = table.focus(panel.area, [], next, panel.pan);
        syncPan(panel, pos.x, pos.y);
      }
      target.focus({preventScroll:true});
    }
  });
}

function createPanel(device, i) {
  const shadow = device.attachShadow({mode:'open'});
  shadow.append(document.getElementById('phone').content.cloneNode(true));
  const root = shadow.querySelector('.board-game');
  const panel = {shadow, root, plus: !!i, cursor:112, notice:shadow.querySelector('.toast'),
    caption:device.parentNode.querySelector('.caption span')};
  root.classList.toggle('plus',panel.plus);
  events(panel);
  return panel;
}
const panels = Array.from(document.querySelectorAll('.device'),createPanel);
const compact = document.querySelector('select');
function caption(plus) {
  const text = {
    entry: ['好友对战与人机练习','支持粘贴整段房间口令'],
    waiting: ['好友房演示','邀请和入座均为本地模拟'],
    playing: ['再点一次蓝框落子','可换点，也可在棋盘下方确认'],
    result: ['拖动进度条回放','逐手看坐标，一键回终局'],
  };
  if (s.phase === 'playing') {
    if (s.game.mode === 'friend') return plus ? '悔棋和求和由模拟好友回应' : '好友操作为本地模拟';
    if (s.game.seconds) return plus ? '单独标出每手剩余用时' : '每手 ' + s.game.seconds + ' 秒';
    if (!prefs.confirm) return '已开启单击落子';
    if (!rules.canPlay(s.game)) return '等待小橘落子';
    if (s.selected < 0) return plus ? '预选后可用下方按钮确认' : '轻点空位预选';
  }
  return text[s.phase][Number(plus)];
}

function currentScene() {
  if (!s.game) return 'entry';
  if (s.phase === 'result') return 'result';
  return s.game.mode === 'friend' ? 'friend' : s.game.seconds ? 'timer' : 'play';
}
function render(motion = '') {
  const scene = currentScene();
  compact.value = scene;
  document.querySelectorAll('[data-scene]').forEach(btn => btn.setAttribute('aria-pressed',btn.dataset.scene === scene));
  const time = s.game && clockView.timing(s.game, Date.now(), rules);
  for (const panel of panels) {
    const {root,plus,shadow} = panel;
    if (!root.clientWidth) continue;
    panel.caption.textContent = caption(plus);
    const setup = !s.game;
    const scroll = root.querySelector('.setup')?.scrollTop || 0;
    const previousSheet = panel.sheet;
    const scrollSheet = previousSheet === s.sheet ? root.querySelector('.sheet-body')?.scrollTop || 0 : 0;
    const previousFocus = shadow.activeElement;
    panel.sheet = s.sheet;
    root.classList.toggle('keep-sheet', !!s.sheet && s.sheet === previousSheet);
    root.classList.toggle('picking', motion === 'pick');
    // A range input must retain pointer capture while scrubbing either preview.
    const range = motion === 'seek' ? root.querySelector('[type=range]') : null;
    const body = setup ? lobby.view(s,plus) : matchHtml(panel,motion);
    if (range) {
      const temp = document.createElement('div');
      temp.innerHTML = body;
      for (const selector of ['.viewport', '.review-head', '[data-act=prev]',
        '[data-act=replay]', '[data-act=next]', '.transport > text']) {
        root.querySelector(selector).replaceWith(temp.querySelector(selector));
      }
      range.value = s.step;
    } else root.innerHTML = body + sheetHtml(plus);
    if (setup) {
      root.querySelector('.setup').scrollTop = scroll;
      lobby.mounted(root,s,plus);
    } else {
      updateTime(panel,time);
      if (s.zoom) syncPan(panel,panel.pan.x,panel.pan.y);
      root.querySelectorAll('.summary .art img').forEach(img => {
        const show = () => { img.previousElementSibling.hidden = true; };
        img.addEventListener('load',show);
        if (img.naturalWidth) show();
      });
    }
    const sheetBody = root.querySelector('.sheet-body');
    if (sheetBody) sheetBody.scrollTop = scrollSheet;
    const main = root.querySelector('.match,.setup');
    main.inert = !!s.sheet;
    if (previousFocus?.dataset.pref) root.querySelector(`[data-pref="${previousFocus.dataset.pref}"]`)?.focus({preventScroll:true});
  }
}
function switchMode(mode) {
  document.body.dataset.mode = mode;
  document.querySelectorAll('.variants button').forEach(btn => btn.setAttribute('aria-pressed',btn.dataset.mode === mode));
  if (s.phase) render();
}

document.querySelector('header').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.mode) return switchMode(btn.dataset.mode);
  const scene = btn.dataset.scene || currentScene();
  if (btn.id === 'reset') Object.assign(prefs,{confirm:true,showCoords:false,order:false});
  loadScene(scene);
});
compact.addEventListener('change', () => loadScene(compact.value));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (s.sheet) closeSheet();
    else if (s.selected !== -1) { s.selected = -1; render(); }
    else if (s.zoom) { s.zoom = false; render(); }
  }
});
const params = new URLSearchParams(location.search);
switchMode(params.get('mode') === 'base' ? 'base' : 'plus');
loadScene(['entry','play','timer','friend','result'].includes(params.get('scene')) ? params.get('scene') : 'play');
let resizeFrame;
window.addEventListener('resize', () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => render('zoom'));
});
setInterval(tick, 250);
