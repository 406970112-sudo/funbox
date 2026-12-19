let winter = false;
let audio;
const screens = [];
const rooms = new Map();
const wide = matchMedia('(min-width:980px)');
function overview(on, focus) {
  document.body.classList.toggle('overview', on && wide.matches);
  if (focus) {
    for (const screen of screens) screen.el.classList.toggle('focused', focus === screen);
  }
}
function theme() {
  document.body.classList.toggle('winter', winter);
  document.querySelector('#tools').innerHTML = `<label>${icon(winter ? 'snow':'sun')}
    <select aria-label="小程序主题"><option value="sun">默认晴日</option><option value="snow" ${winter ? 'selected' : ''}>冬日初雪</option></select>
    ${icon('down')}</label>${btn('reset',icon('restart')+'重置演示')}${btn('focus',icon('fit')+'单屏试玩')}`;
}
function sound() {
  if (!audio || audio.state !== 'running') return;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, audio.currentTime);
  osc.frequency.exponentialRampToValueAtTime(385, audio.currentTime + .055);
  gain.gain.setValueAtTime(.14, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .09);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + .1);
}
function roomCode() {
  let id;
  do { id = String(100000 + Math.floor(Math.random() * 900000)); } while (rooms.has(id));
  return id;
}
function resetAll() {
  rooms.clear();
  rooms.set('683291', { ...makeForm(), password: '666666', first: 0 });
  for (const screen of screens) screen.reset();
}

class Preview {
  constructor(initial) {
    this.initial = initial;
    this.el = document.createElement('article');
    this.el.className = 'screen preview-' + initial + (initial === 'game' ? ' focused' : '');
    this.el.setAttribute('aria-label', {entry:'开局预览', game:'对战预览', result:'复盘预览'}[initial]);
    document.querySelector('main').append(this.el);
    this.el.innerHTML = '<section class="content"></section><div class="overlay" hidden></div><div class="toast" role="status" hidden></div>';
    this.content = this.$('.content');
    this.overlay = this.$('.overlay');
    this.el.addEventListener('click', e => {
      if (e.target === this.overlay) return this.close();
      const button = e.target.closest('[data-act]');
      if (!button || button.disabled) return;
      if (this.prefs.sound && !audio && window.AudioContext) audio = new AudioContext();
      if (audio?.state === 'suspended') audio.resume().catch(() => {});
      this.action(button.dataset.act, button.dataset);
    });
    this.el.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.close();
      if (e.key === 'Enter' && e.target.matches('.sheet input')) {
        e.preventDefault();
        this.$('.sheet .primary')?.click();
      }
      if (e.target.hasAttribute('data-cell') && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const { row, col } = point(+e.target.dataset.cell);
        const fit = n => Math.max(0, Math.min(size-1,n));
        const index = getBoardIndex(fit(row + (e.key==='ArrowDown') - (e.key==='ArrowUp')),
          fit(col + (e.key==='ArrowRight') - (e.key==='ArrowLeft')));
        this.$(`[data-cell="${index}"]`).focus();
      }
    });
    this.el.addEventListener('input', e => {
      if (e.target.type === 'range') this.seek(+e.target.value);
    });
    new ResizeObserver(() => {
      if (this.zoomed && this.el.clientWidth) this.centerPoint(true);
    }).observe(this.el);
    this.el.addEventListener('pointerdown', e => {
      const area = e.target.closest('.zoomed .arena');
      if (!area || e.button !== 0 || !e.isPrimary) return;
      const { clientX, clientY, pointerId } = e;
      const { scrollLeft, scrollTop } = area;
      const drag = move => {
        if (move.pointerId !== pointerId) return;
        const dx = clientX - move.clientX, dy = clientY - move.clientY;
        if (!area.hasPointerCapture(pointerId)) {
          if (Math.hypot(dx, dy) < 6) return;
          // After a drag the click goes to the viewport, never the intersection.
          area.setPointerCapture(pointerId);
        }
        area.scrollTo(scrollLeft + dx, scrollTop + dy);
      };
      const release = up => {
        if (up.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', drag);
        window.removeEventListener('pointerup', release);
        window.removeEventListener('pointercancel', release);
      };
      window.addEventListener('pointermove', drag);
      window.addEventListener('pointerup', release);
      window.addEventListener('pointercancel', release);
    });
  }
  $(selector) { return this.el.querySelector(selector); }
  reset(scene = this.initial) {
    this.stop();
    this.close();
    this.room = null;
    this.match = null;
    this.form = makeForm();
    this.prefs = { sound: true, order: false };
    if (scene === 'entry') return this.show('entry');
    this.sample(scene);
  }
  sample(scene, mode = scene === 'result' ? 'friend' : 'ai') {
    this.form = { ...this.form, mode, first: 0, seconds: 0 };
    this.match = new Match(this.form, [0,0], scene);
    this.step = this.match.moves.length;
    this.show(scene);
  }
  stop() {
    clearTimeout(this.aiTimer);
    clearInterval(this.player);
    this.player = null;
    this.$('.toast').hidden = true;
    clearTimeout(this.settle);
  }
  show(scene) {
    this.stop();
    this.close();
    this.zoomed = false;
    if (scene !== 'lobby' && this.room && !this.room.guest) rooms.delete(this.room.code);
    if (scene !== 'lobby') this.room = null;
    this.scene = scene;
    this.render();
    this.content.scrollTop = 0;
    if (scene === 'game') {
      this.lastTime = performance.now();
      this.scheduleMove();
    }
  }
  render() {
    const y = this.content.scrollTop;
    if (this.scene === 'entry') this.content.innerHTML = entryView(this.form);
    if (this.scene === 'lobby') this.content.innerHTML = lobbyView(this.room);
    if (this.scene === 'game') {
      const old = this.$('.arena');
      const left = old?.scrollLeft, top = old?.scrollTop;
      this.content.innerHTML = gameView(this.match,this.prefs,this.zoomed);
      if (this.zoomed) {
        this.$('.arena').scrollTo(left, top);
        this.centerPoint(false);
      }
    }
    if (this.scene === 'result') {
      this.content.innerHTML = resultView(this.match,this.step);
      this.updateReplay();
    }
    this.content.scrollTop = y;
  }
  centerPoint(force) {
    const area = this.$('.arena');
    const indicated = this.$('.selected, .suggested');
    const target = indicated || this.$('.last') || this.$('[data-cell="112"]');
    if (!area || !target) return;
    const rect = area.getBoundingClientRect(), cell = target.getBoundingClientRect();
    if (!force && cell.left >= rect.left && cell.right <= rect.right &&
        cell.top >= rect.top && cell.bottom <= rect.bottom) return;
    // On zoom, keep the whole skirmish visible when it fits. An explicit selection wins.
    const cluster = force && !indicated && this.match.moves.length
      ? this.match.moves.map(pos => this.$(`[data-cell="${gridIndex(pos)}"]`).getBoundingClientRect()) : [cell];
    function shift(start, end) {
      const min = Math.min(...cluster.map(r => r[start]));
      const max = Math.max(...cluster.map(r => r[end]));
      const center = max - min <= rect[end] - rect[start] ? (max + min)/2 : (cell[start]+cell[end])/2;
      return center - (rect[start] + rect[end])/2;
    }
    area.scrollBy(shift('left','right'),shift('top','bottom'));
  }
  zoom() {
    this.zoomed = !this.zoomed;
    this.$('.game').classList.toggle('zoomed', this.zoomed);
    const button = this.$('[data-act=zoom]');
    button.setAttribute('aria-pressed', this.zoomed);
    button.innerHTML = zoomLabel(this.zoomed);
    if (this.zoomed) this.centerPoint(true);
  }
  toast(text) {
    clearTimeout(this.hide);
    const toast = this.$('.toast');
    toast.textContent = text;
    toast.hidden = false;
    this.hide = setTimeout(() => toast.hidden = true, 1750);
  }
  close() {
    this.overlay.hidden = true;
    this.overlay.innerHTML = '';
    this.content.inert = false;
    this.lastTime = performance.now();
    if (this.restore?.isConnected) this.restore.focus({preventScroll:true});
    this.restore = null;
  }
  sheet(title, body, ok, action, danger = false) {
    if (this.player) this.seek(this.step);
    if (this.overlay.hidden) this.restore = document.activeElement;
    this.overlay.hidden = false;
    this.content.inert = true;
    this.overlay.innerHTML = `<div class="sheet" role="dialog" aria-label="${title}">
      <div class="handle"></div><div class="sheet-head"><h2>${title}</h2>${glyph('close','close','关闭')}</div>
      ${body}
      <div class="error" role="alert"></div>
      ${ok ? btn(action,ok,'primary'+(danger?' danger':'')) : ''}</div>`;
    const input = this.$('.sheet input');
    (input || this.$('.sheet [data-act="close"]')).focus({preventScroll:true});
    input?.select();
  }
  menu() {
    const row = (act, label) => btn(act,label+icon('right'),'row');
    const all = document.body.classList.contains('overview');
    this.sheet('演示菜单', (wide.matches ? row('overview',all ? '单屏试玩' : '三屏对照') : '') +
      row('entry','对战大厅')+row('sample','中盘试玩')+
      row('result','结算与复盘')+row('theme',winter?'切换到默认晴日':'切换到冬日初雪')+
      row('rules','玩法规则')+'<p>各屏可独立操作，切换场景会重置本屏。好友邀请和对手回合均为本地模拟。</p>');
  }
  settings() {
    const choices = {order:'显示手数', sound:'落子音效'};
    const toggles = Object.entries(choices).map(([key,title]) =>
      btn('toggle-pref', `${title}<i class="switch"></i>`, 'row',
        `data-key="${key}" role="switch" aria-checked="${this.prefs[key]}"`)).join('');
    this.sheet('对局设置', toggles + btn('rules','玩法规则'+icon('right'),'row') +
      btn('restart','重新开局'+icon('right'),'row') +
      btn('home','返回大厅'+icon('right'),'row') +
      btn('resign','认输'+icon('resign'),'row resign-row',this.match.auto ? 'disabled' : ''));
  }
  askLeave() {
    if (this.scene === 'lobby') {
      this.sheet(this.room.guest?'退出房间':'解散房间','<p>退出后将返回对战大厅。</p>', '确认退出','entry');
    } else if (this.scene === 'game' && this.match.moves.length) {
      this.sheet('返回大厅','<p>当前棋局不会保留，确定要离开吗？</p>', '离开对局','entry',true);
    } else this.show('entry');
  }
  join() {
    this.sheet('输入房间码加入',`<p>演示房间码 683291，密码 666666。也可以输入本页等待中的房间码，体验模拟加入。</p>
      <label>房间码<input inputmode="numeric" maxlength="6" name="code" placeholder="6 位房间码"></label>
      <label>房间密码<input inputmode="numeric" maxlength="6" name="password" placeholder="4～6 位数字密码"></label>`, '加入房间','join-room');
  }
  play(score = [0,0]) {
    this.match = new Match(this.form, score);
    this.show('game');
  }
  tick() {
    const m = this.match;
    if (this.scene !== 'game' || m.finished) return;
    const now = performance.now();
    const delta = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!this.overlay.hidden || !this.el.clientWidth || document.hidden) return;
    m.tick(delta);
    if (m.finished) return this.finish();
    const t = this.$(`time[data-side="${m.side}"]`);
    const value = clock(m.elapsed[m.side]);
    if (t.textContent !== value) t.textContent = value;
    if (m.form.seconds) {
      const remaining = this.$('.remaining');
      remaining.textContent = m.remaining + ' 秒';
      remaining.classList.toggle('urgent', m.remaining <= 5);
    }
  }
  scheduleMove() {
    clearTimeout(this.aiTimer);
    const m = this.match;
    if (this.scene !== 'game' || !m.auto || m.finished) return;
    this.aiTimer = setTimeout(() => {
      if (!this.overlay.hidden || !this.el.clientWidth || document.hidden) return this.scheduleMove();
      this.tick();
      if (!m.finished && m.place(m.suggest(m.form.mode === 'friend' ? 'medium' : m.form.level))) this.afterMove();
    }, m.form.mode === 'friend' ? 850 : 450);
  }
  afterMove() {
    if (this.prefs.sound) sound();
    if (this.match.finished) this.zoomed = false;
    this.lastTime = performance.now();
    this.render();
    if (this.match.finished) return this.finish();
    this.scheduleMove();
  }
  finish() {
    this.stop();
    this.close();
    this.step = this.match.moves.length;
    if (this.match.line.length) {
      this.content.inert = true;
      this.$('.status b').textContent = '五子连线！';
      this.$('.status span').textContent = `第 ${this.step} 手`;
      this.settle = setTimeout(() => this.show('result'), 850);
    } else this.show('result');
  }
  select(i) {
    const m = this.match;
    if (m.auto || m.finished) return;
    if (m.board[i]) return this.toast('这里已有棋子');
    if (m.tap(i)) return this.afterMove();
    // Leave the intersection in place so the next tap lands on the same element.
    this.$('.suggested')?.classList.remove('suggested');
    const previous = this.$('.selected');
    if (previous) {
      previous.replaceChildren();
      previous.classList.remove('selected');
      previous.setAttribute('aria-pressed','false');
    }
    this.$('.cell[tabindex="0"]').tabIndex = -1;
    const current = this.$(`[data-cell="${i}"]`);
    current.tabIndex = 0;
    current.classList.add('selected');
    current.setAttribute('aria-pressed','true');
    current.innerHTML = previewStone(m);
    this.$('.status b').textContent = m.label;
  }
  updateReplay() {
    const total = this.match.moves.length;
    this.$('.record').innerHTML = boardView(this.match,this.step,false,this.prefs.order);
    this.$('.step').textContent = `第 ${this.step} / ${total} 手`;
    this.$('.transport').innerHTML = replayButtons(this.step,total,this.player);
    const slider = this.$('input[type=range]');
    slider.value = this.step;
    slider.style.setProperty('--progress', `${total ? this.step*100/total : 0}%`);
  }
  seek(step, auto = false) {
    clearInterval(this.player);
    this.step = Math.max(0,Math.min(step,this.match.moves.length));
    this.player = auto && this.step < this.match.moves.length
      ? setInterval(() => this.seek(this.step + 1, true), 550) : null;
    this.updateReplay();
  }
  action(act, data) {
    const m = this.match, f = this.form;
    const invalid = text => {this.$('.error').textContent = text;};
    switch (act) {
      case 'close': return this.close();
      case 'back': case 'home': return this.scene === 'entry' ? this.menu() : this.askLeave();
      case 'entry': return this.show('entry');
      case 'practice': return this.sample('game', f.mode);
      case 'result': case 'sample':
        this.stop();
        return this.sample(act === 'result' ? 'result' : 'game');
      case 'menu': return this.menu();
      case 'overview':
        this.close();
        overview(!document.body.classList.contains('overview'), this);
        return;
      case 'zoom': return this.zoom();
      case 'theme': winter = !winter; theme(); return this.close();
      case 'rules':
        return this.sheet('玩法规则',`<p><b>黑棋先行</b><br>在 15 × 15 的棋盘交叉点上轮流落子。横、竖或斜向连续五子及以上即获胜，无禁手。棋盘下满仍无胜者为和棋。</p>
          <p><b>选点与落子</b><br>第一次点空位选中位置，再点同一处落子。点其他空位可以换位置。提示只会标出建议位置。放大后可以拖动棋盘，点「全盘」恢复。</p>
          <p><b>计时和悔棋</b><br>限时局每手重新计时，超时判负。人机悔棋回到上次自己落子前。好友局悔棋或求和需要双方同意。</p>`,'知道了','close');
      case 'set':
        if (data.field === 'mode' && f.mode === data.value) return;
        f[data.field] = ['seconds','first'].includes(data.field) && data.value !== 'random' ? Number(data.value) : data.value;
        this.render();
        if (data.field === 'mode') this.$('.tabs').classList.add('sliding');
        return;
      case 'edit': {
        this.field = data.field;
        const pass = this.field === 'password';
        return this.sheet(fields[this.field],`<input aria-label="${fields[this.field]}" maxlength="${pass ? 6 : this.field === 'title' ? 12 : 32}"
          value="${safe(f[this.field])}" ${pass ? 'inputmode="numeric"' : ''}>${pass ? '<p>请输入 4～6 位数字</p>' : ''}`,'确定','save');
      }
      case 'save': {
        const value = this.$('.sheet input').value.trim();
        if (!value) return invalid('请填写'+fields[this.field]);
        if (this.field === 'password' && !/^\d{4,6}$/.test(value)) return invalid('密码需要 4～6 位数字');
        f[this.field] = value;
        this.close();
        return this.render();
      }
      case 'start':
        if (f.mode !== 'friend') return this.play();
        this.room = { form: f, code: roomCode() };
        rooms.set(this.room.code, { ...f });
        return this.show('lobby');
      case 'join': return this.join();
      case 'scan':
        return this.sheet('扫码加入', '<p>模拟扫描到朋友的五子棋邀请码，确认后进入演示房间。</p>', '模拟扫码加入', 'join-scanned');
      case 'join-scanned': case 'join-room': {
        const code = act === 'join-scanned' ? '683291' : this.$('[name=code]').value.trim();
        if (!rooms.has(code)) return invalid('房间码无效，请检查后重试');
        const room = rooms.get(code);
        if (act === 'join-room' && room.password !== this.$('[name=password]').value) return invalid('房间密码不正确');
        this.form = { ...room, name: f.name, first: room.first === 'random' ? 'random' : 1-room.first };
        this.room = { form: this.form, code, guest:true, joined:true };
        return this.show('lobby');
      }
      case 'invite':
        return this.sheet('邀请好友', `<p>来【你的功能盒】下五子棋，点击免密加入「${safe(f.title)}」</p>
          <p>这里模拟微信邀请，不会发送消息。让小满入座后就能开局。</p>`,'模拟好友加入','accept');
      case 'accept': this.room.joined = true; this.close(); return this.render();
      case 'play': return this.play();
      case 'cell': return this.select(Number(data.cell));
      case 'hint': {
        if (m.auto) return;
        m.showHint();
        return this.render();
      }
      case 'undo':
        if (m.form.mode === 'friend') return this.sheet('申请悔棋','<p>回到你上一手落子前。本次演示模拟好友同意。</p>','确认申请','undo-ok');
        return this.action('undo-ok');
      case 'undo-ok':
        this.close();
        m.undo();
        this.render();
        this.scheduleMove();
        return this.toast('已悔棋');
      case 'draw':
        return this.sheet('向好友求和','<p>本次演示模拟好友同意，双方都不计胜场。</p>', '确认求和','draw-ok');
      case 'draw-ok': m.finish(-1,'双方同意和棋'); return this.finish();
      case 'resign': return this.sheet('确认认输？', `<p>${stoneName[colorAt(m.turn)]}认输后，本局将由对方获胜。</p>`,'确认认输','resign-ok',true);
      case 'resign-ok': m.finish(1-m.side, '认输'); return this.finish();
      case 'settings': return this.settings();
      case 'toggle-pref':
        this.prefs[data.key] = !this.prefs[data.key];
        this.$(`[data-key="${data.key}"]`).setAttribute('aria-checked',this.prefs[data.key]);
        return this.render();
      case 'restart': return this.sheet('重新开局','<p>本局不计入比分，保留当前对局设置。</p>', '重新开局','rematch');
      case 'rematch': return this.play(m.score);
      case 'prev': return this.seek(this.step-1);
      case 'next': return this.seek(this.step+1);
      case 'toggle':
        return this.player ? this.seek(this.step) : this.seek(this.step === m.moves.length ? 0 : this.step, true);
    }
  }
}

for (const scene of ['entry','game','result']) screens.push(new Preview(scene));
theme();
overview(false);
wide.addEventListener('change', () => overview(false));
resetAll();
document.querySelector('#tools').addEventListener('change',e => {winter = e.target.value === 'snow'; theme();});
document.querySelector('#tools').addEventListener('click',e => {
  if (e.target.closest('[data-act=reset]')) resetAll();
  if (e.target.closest('[data-act=focus]')) overview(false);
});
setInterval(() => screens.forEach(view => view.tick()), 200);
document.addEventListener('visibilitychange',() => {
  for (const view of screens) view.lastTime = performance.now();
});
