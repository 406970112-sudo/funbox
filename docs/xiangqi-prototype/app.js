const storeKey = 'funbox-xiangqi-review-v1';
const defaults = () => ({
  mode:'friend', title:'好友象棋局', me:'小明', password:String(Math.floor(100000 + Math.random()*900000)),
  first:'red', limit:30, level:'medium',
});
const screens = [];
const rooms = new Map();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let winter = false;
let saved = [];
try {
  const past = JSON.parse(localStorage.getItem(storeKey));
  if (Array.isArray(past)) saved = past;
} catch { /* Sandboxed previews can still play in memory. */ }
const fixtures = samples();
// Keep old practice puzzles in storage, outside the match list and totals.
const historyItems = () => [...saved.filter(record => !record.puzzle), ...fixtures];
function save(record) {
  saved = [record, ...saved].slice(0, 50);
  try { localStorage.setItem(storeKey, JSON.stringify(saved)); } catch { /* In-memory only. */ }
  refreshHistory(record);
}
function refreshHistory(record) {
  for (const s of screens) if (s.page === 'history') {
    if (s.filter !== record.mode) s.filter = 'all';
    s.render();
    s.content.scrollTop = 0;
  }
}
window.addEventListener('storage',e => {
  if (e.key !== storeKey || !e.newValue) return;
  const records = JSON.parse(e.newValue);
  if (!Array.isArray(records) || !records.length) return;
  saved = records;
  refreshHistory(saved[0]);
});
function toolsView() {
  document.body.classList.toggle('winter', winter);
  document.querySelector('#tools').innerHTML = `<label>${icon(winter?'snow':'sun')}
    <select aria-label="小程序主题"><option value="sun">晴日</option><option value="winter" ${winter?'selected':''}>冬日初雪</option></select>${icon('down')}</label>
    ${btn('sound',icon(soundOn?'audio':'mute')+(soundOn?'音效开':'音效关'))}${btn('reset',icon('reset')+'重置')}`;
}
function toggleSound() {
  soundOn = !soundOn;
  if (soundOn) { wakeAudio(); cue('on'); }
  toolsView();
  for (const s of screens) if (s.page === 'game') s.render();
}
function deal(side) { return side === 'random' ? (Math.random() < .5 ? 'red' : 'black') : side; }
function clearTasks(s) {
  clearTimeout(s.submitTimer);
  s.submitTimer = null;
  clearTimeout(s.autoPlay);
  clearTimeout(s.notice);
  clearTimeout(s.replayTimer);
  clearTimeout(s.finishTimer);
  s.playing = false;
  s.toast.hidden = true;
}
function showOffer(receiver,sender,action) {
  const name = action === 'draw' ? '求和' : '悔棋';
  receiver.ask('对方申请'+name,'同意后将'+(action === 'draw' ? '以和棋结束本局。' : '撤回对方的上一手。'),'accept'+action,'同意');
  receiver.pending = {sender,name};
}
function disconnectScreens() {
  for (const s of screens) {
    s.room?.withdraw?.();
    if (s.room) s.room.withdraw = null;
    s.peer?.disconnect?.();
    s.pending = null;
    s.visit?.close();
    s.visit = null;
  }
}
function resetScreens() {
  disconnectScreens();
  rooms.clear();
  const narrow = matchMedia('(max-width:979px)').matches;
  const token = invitationToken(location.hash);
  document.body.classList.toggle('guest-view',!!token);
  for (const s of screens) {
    clearTasks(s);
    s.form = defaults();
    s.game = s.peer = s.room = null;
    s.filter = 'all';
    if (token && s.slot === 1) {
      s.show('entry');
      openInvitation(s,token);
    } else if (location.hash === '#room' && s.slot === (narrow ? 1 : 0)) s.createRoom();
    else if (s.slot === 1 && (location.hash === '#room' || (location.hash === '#entry' && narrow))) s.show('entry');
    else if (s.slot === 1) s.start({...defaults(),mode:'ai',limit:0},'demo');
    else s.show(s.slot === 0 ? 'entry' : 'history');
  }
  toolsView();
}

class Screen {
  constructor(slot) {
    this.slot = slot;
    this.el = document.createElement('article');
    this.el.className = 'screen';
    this.el.innerHTML = '<section class="content"></section><div class="layer" hidden></div><div class="toast" role="status" hidden></div>';
    document.querySelector('main').append(this.el);
    this.content = this.$('.content');
    this.layer = this.$('.layer');
    this.toast = this.$('.toast');
    this.el.addEventListener('click', e => {
      if (e.target === this.layer) return this.close();
      const button = e.target.closest('button');
      if (!button || button.disabled || this.submitTimer) return;
      if (soundOn) wakeAudio();
      this.act(button.dataset.act,button.dataset);
    });
    this.el.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !this.layer.hidden) this.close();
      if (e.key === 'Enter' && !e.isComposing && e.target.matches('.layer input')) {
        e.preventDefault();
        this.$('.layer .primary, .layer .create-submit')?.click();
      }
    });
    this.el.addEventListener('input', e => {
      if (e.target.type === 'range') this.seek(+e.target.value, false, true);
      if (e.target.matches('.create-input')) this.editorError('');
    });
    this.el.addEventListener('change', async e => {
      const input = e.target;
      if (input.type !== 'file' || !input.files.length) return;
      const file = input.files[0];
      input.value = '';
      try {
        const data = await readInviteFile(file);
        if (this.layer.contains(input)) this.scanResult(data);
      } catch {
        if (this.layer.contains(input)) this.message('图片无法读取，请重新选择');
      }
    });
  }
  $(q) { return this.el.querySelector(q); }
  message(text) {
    clearTimeout(this.notice);
    this.toast.textContent = text;
    this.toast.hidden = false;
    this.notice = setTimeout(() => this.toast.hidden = true, 1700);
  }
  close() {
    this.visit?.close();
    this.visit = null;
    if (this.pending) {
      this.pending.sender.message('对方拒绝了'+this.pending.name);
      this.pending = null;
    }
    this.layer.hidden = true;
    this.layer.classList.remove('room-create');
    this.layer.innerHTML = '';
    this.content.inert = false;
  }
  editorError(message) {
    const caption = this.$('.create-caption');
    caption.classList.toggle('create-invalid', !!message);
    caption.textContent = message || fields[this.field].hint;
    this.$('.create-input').setAttribute('aria-invalid', String(!!message));
  }
  sheet(title, html) {
    if (this.playing) this.seek(this.step);
    this.content.inert = true;
    this.layer.innerHTML = `<section role="dialog" aria-label="${esc(title)}" class="sheet"><div class="sheet-head">
      <h3>${title}</h3>${glyph('close','close','关闭')}</div>${html}</section>`;
    this.layer.hidden = false;
    this.$('.sheet input:not([hidden],[readonly])')?.focus({preventScroll:true});
  }
  ask(title, info, action, label) {
    this.sheet(title,`<p>${info}</p><div class="buttons">${btn('close','取消','soft')}${btn(action,label,'primary')}</div>`);
  }
  show(page) {
    clearTasks(this);
    this.close();
    this.page = page;
    this.render();
    this.content.scrollTop = 0;
  }
  render() {
    const g = this.game;
    const pageViews = {
      entry:()=>entryView(this.form), room:()=>roomView(this.room),
      game:()=>gameView(g,this.selected,this.hint),
      history:()=>historyView(historyItems(),this.filter),
      replay:()=>replayView(this.record,this.frames,this.step,this.playing),
    };
    this.content.innerHTML = pageViews[this.page]();
    const qr = this.$('.room-qr');
    if (qr) drawInvite(qr,this.room.invite);
    this.el.setAttribute('aria-label',this.$('nav strong').textContent);
    if (this.page === 'game') this.tick();
  }
  home() {
    this.room?.withdraw?.();
    if (this.room) rooms.delete(this.room.code);
    this.room = this.game = this.peer = null;
    this.show('entry');
  }
  back() {
    if (this.page === 'replay') return this.history(true);
    if (this.page === 'entry') return this.act('menu');
    if (this.page === 'room') return this.act('leave');
    if (this.page === 'game' && this.game.finished) return this.result();
    if (this.page === 'game' && (this.game.moves.length || this.peer)) {
      return this.ask('退出本局？','退出将按认输结算，棋谱会保存到最近牌局。','exit','认输并退出');
    }
    this.home();
  }
  history(restore = false) {
    if (!restore || !this.historyPosition) this.filter = 'all';
    this.show('history');
    if (restore && this.historyPosition) {
      this.$('.records').scrollTop = this.historyPosition.list;
      this.content.scrollTop = this.historyPosition.page;
    }
  }
  createRoom() {
    let code;
    do { code = String(100000 + Math.floor(Math.random()*900000)); } while (rooms.has(code) || code === '683291');
    this.room = { code, invite:newInvite(), form:{...this.form}, host:this };
    rooms.set(code,this.room);
    this.room.withdraw = offerSeat(this.room);
    this.show('room');
  }
  async shareRoom(systemShare = matchMedia('(pointer: coarse)').matches) {
    const room = this.room;
    const url = systemShare ? await shareInvitation(room) : inviteUrl(room.invite);
    if (url && this.room === room && !room.kind) this.sheet('分享邀请链接',shareView(room,url));
  }
  async copyLink() {
    const field = this.$('.invite-link');
    try {
      await navigator.clipboard.writeText(field.value);
      this.message('邀请链接已复制');
    } catch {
      field.select();
      this.message('请复制选中的邀请链接');
    }
  }
  join() {
    const id = this.$('#roomCode').value.trim();
    const password = this.$('#roomPass').value.trim();
    if (id === '683291') {
      if (password) return this.message('示例房间无需密码');
      return this.start({...this.form, mode:'friend', first:'black',limit:60},'sim');
    }
    const room = rooms.get(id);
    if (!room || room.kind || room.host === this) return this.message('房间不存在或已满');
    if (room.form.password !== password) return this.message('房间密码不正确');
    this.enterRoom(room);
  }
  scanResult(data) {
    if (!data) return this.message('未识别到二维码，请换一张清晰的图片');
    const room = findInvite(rooms,data);
    if (!room && /^[a-f0-9]{24}$/.test(data)) return openInvitation(this,data);
    if (!room || room.host === this) return this.message('请使用本页有效的象棋邀请码');
    const {me,title,limit} = room.form;
    cue('pick');
    this.sheet('好友邀请你下象棋',`<div class="ticket"><b>${esc(title)}</b>
      <small>房间码 ${room.code} · ${times[limit]}</small></div>
      <p>房主 ${esc(me)} 邀请你加入本局，无需输入密码。</p>
      ${btn('confirmQr','加入房间','primary',`data-invite="${room.invite}"`)}`);
  }
  enterRoom(room) {
    const host = room.host;
    rooms.delete(room.code);
    const first = deal(room.form.first);
    this.form.me = this.form.me === room.form.me ? '阿梨' : this.form.me;
    host.start({...room.form,first},'pair',this);
    this.start({...room.form,first:other(first),me:this.form.me},'pair',host,true);
  }

  start(form, kind = 'ai', peer = null, guest = false) {
    this.room?.withdraw?.();
    if (this.room) rooms.delete(this.room.code);
    this.room = null;
    this.peer = peer;
    const ai = form.mode === 'ai';
    const side = deal(form.first);
    const board = initial();
    const now = Date.now();
    this.game = {
      mode:form.mode, me:form.me, level:form.level, kind, side, moves:[], board,
      name:ai ? '小橘 · '+levels[form.level] : peer ? peer.form.me : '阿梨',
      face:ai ? 'cat' : guest ? 'host' : 'friend', guest, local:kind === 'local',
      check:false, legal:legal(board,'red'), limit:form.limit,
      started:now, since:now, elapsed() { return this.finished?.duration ?? Math.floor((Date.now()-this.started)/1000); },
      canUndo() {
        const n = this.moves.length;
        return !this.finished && (this.local ? n > 0 : n > (this.side === 'black' ? 1 : 0));
      },
    };
    this.selected = kind === 'demo' ? 64 : -1;
    this.hint = -1;
    this.show('game');
    if (kind !== 'demo' && (!peer || side === 'red')) cue('start');
    this.schedule();
  }
  schedule() {
    clearTimeout(this.autoPlay);
    const g = this.game;
    const turn = turnAt(g.moves.length);
    if (g.local || this.peer || turn === g.side || g.finished) return;
    this.autoPlay = setTimeout(() => {
      if (this.game !== g || g.finished || this.page !== 'game') return;
      const move = recommend(g.board,turn,g.mode === 'ai' ? g.level : 'medium');
      if (move) this.move(move);
    },g.check ? 1180 : 760);
  }
  tick() {
    const g = this.game;
    if (this.page !== 'game' || !g || g.finished) return;
    this.$('.clock time').textContent = formatTime(g.elapsed());
    if (!g.limit) return;
    const left = Math.ceil(g.limit - (Date.now()-g.since)/1000);
    const el = this.$('.turn time');
    el.textContent = Math.max(left,0)+'s';
    el.classList.toggle('urgent',left <= 5);
    if (left <= 0) this.finish(other(turnAt(g.moves.length)), '超时');
    else if (left <= 5 && left !== g.lastTick && this.canPlay()) cue('tick');
    g.lastTick = left;
  }
  canPlay() {
    const g = this.game;
    return !g.finished && (g.local || turnAt(g.moves.length) === g.side);
  }
  tap(i) {
    const g = this.game;
    this.tick();
    if (this.peer?.pending) return this.message('正在等待对方答复');
    if (!this.canPlay()) return this.message(g.finished ? '本局已结束' : '请等对方走棋');
    if (this.selected === i) { this.selected = this.hint = -1; return this.render(); }
    const move = g.legal.find(m => m[0] === this.selected && m[1] === i);
    if (move) return this.move(move);
    const p = g.board[i];
    if (p?.color === turnAt(g.moves.length)) {
      if (!g.legal.some(m => m[0] === i)) return this.message(g.check ? '请先应将' : '这枚棋子暂时不能走');
      this.selected = i;
      this.hint = -1;
      cue('pick');
      this.render();
    } else if (this.selected !== -1) this.message('请走到蓝点或吃掉红框里的棋子');
    else this.message('先选择'+colorName(turnAt(g.moves.length))+'方棋子');
  }
  move(move, mirror = false) {
    const g = this.game;
    const [from,to] = move;
    const capture = !!g.board[to];
    g.board = after(g.board,move);
    g.moves.push(move);
    const turn = turnAt(g.moves.length);
    g.since = Date.now();
    g.check = checked(g.board,turn);
    g.legal = legal(g.board,turn);
    this.hint = this.selected = -1;
    if (this.peer && !mirror) this.peer.move(move,true);
    this.render();
    this.animateMove(from,to,capture);
    if (!mirror) cue(capture ? 'capture' : 'move');
    if (g.check || !g.legal.length) {
      this.flash(!g.legal.length ? g.check ? '绝杀' : '困毙' : '将军');
      if (!mirror) cue('check');
    }
    if (!g.legal.length && !mirror) return this.finish(other(turn),g.check ? '将死' : '困毙',true);
    this.schedule();
  }
  animateMove(from,to,capture) {
    if (reduced.matches) return;
    const src = this.$(`[data-i="${from}"]`).getBoundingClientRect();
    const cell = this.$(`[data-i="${to}"]`);
    const dst = cell.getBoundingClientRect();
    const disk = cell.querySelector('.disk');
    disk.animate([
      {transform:`translate(${src.x-dst.x}px,${src.y-dst.y}px) scale(1.09)`,zIndex:4},
      {transform:'translateY(-3%) scale(.92)',offset:.78,zIndex:4},
      {transform:'translateY(-3%) scale(1)',zIndex:4},
    ],{duration:245,easing:'ease-out'});
    if (capture) for (let i=0; i<12; i++) {
      const a = Math.PI*i/6;
      const s = document.createElement('i');
      s.className = 'spark';
      cell.append(s);
      s.animate([{opacity:1},{transform:`translate(${Math.cos(a)*dst.width}px,${Math.sin(a)*dst.width}px)`,opacity:0}],
        {duration:380,delay:115,easing:'ease-out',fill:'both'}).onfinish = () => s.remove();
    }
  }
  flash(label) {
    const el = document.createElement('strong');
    el.className = 'flash';
    el.textContent = label;
    this.$('.board').append(el);
    setTimeout(()=>el.remove(),950);
  }
  undo(count) {
    const g = this.game;
    clearTimeout(this.autoPlay);
    const n = count || (g.local || !this.canPlay() ? 1 : 2);
    if (this.peer && !count) this.peer.undo(n);
    g.moves.splice(-n);
    g.board = trajectory(g.moves).at(-1);
    g.since = Date.now();
    const turn = turnAt(g.moves.length);
    g.check = checked(g.board,turn);
    g.legal = legal(g.board,turn);
    this.selected = this.hint = -1;
    this.close();
    this.render();
    if (!count) cue('undo');
    this.message('已悔棋');
  }
  finish(winner, reason, delay = false, mirror = false) {
    const g = this.game;
    if (!g || g.finished) return;
    clearTimeout(this.autoPlay);
    this.close();
    const result = !winner ? 'draw' : winner === g.side ? 'win' : 'loss';
    const now = new Date();
    const time = '今天 ' + now.toTimeString().slice(0,5);
    const record = {
      id:String(now.getTime())+'-'+this.slot, time, date:now.toDateString(),
      me:g.me, name:g.name, mode:g.mode, side:g.side, face:g.face, level:g.level,
      duration:Math.max(1,g.elapsed()), moves:g.moves.slice(), result, reason,
      limit:g.limit, local:g.local, guest:g.guest, kind:g.kind,
    };
    g.finished = record;
    if (!mirror && this.peer) this.peer.finish(winner,reason,delay,true);
    if (this.peer instanceof TabPlayer) {
      this.peer.disconnect(false);
      if (!g.guest || reason === '对方已离开') save(record);
    } else if (!mirror) {
      const primary = this.peer && g.guest ? this.peer.game.finished : record;
      save(primary);
    }
    this.finishTimer = setTimeout(() => {
      if (this.game !== g || this.page !== 'game') return;
      if (!mirror) cue(result);
      this.render();
      this.result();
    }, delay ? 920 : 0);
  }
  result() {
    const g = this.game;
    const r = g.finished;
    this.sheet('对局结束',`<div class="result ${r.result}">
      <i class="art ${r.result === 'win' ? 'cup':'pieces'}"></i>
      <h2>${r.result === 'win' ? '你赢了' : r.result === 'draw' ? '握手言和' : '惜败'}</h2>
      <p>${r.reason} · ${r.moves.length} 手 · ${formatTime(r.duration)}</p>
      <small>已保存到最近牌局</small></div>
      <div class="buttons">${btn('review','查看复盘','soft')}${btn('again','再来一局','primary')}</div>
      ${btn('records','最近牌局','muted')}`);
  }
  replay(record) {
    this.historyPosition = this.page === 'history'
      ? {list:this.$('.records').scrollTop, page:this.content.scrollTop}
      : null;
    this.record = record;
    this.frames = trajectory(record.moves);
    this.step = record.moves.length;
    this.show('replay');
  }
  seek(n, playing = false, drag = false) {
    clearTimeout(this.replayTimer);
    const end = this.record.moves.length;
    const prev = this.step;
    this.step = Math.min(end,Math.max(0,n));
    this.playing = playing && this.step < end;
    const slider = this.$('input[type=range]');
    const active = document.activeElement === slider;
    // Keep the active input attached while dragging or using arrow keys.
    if (drag) {
      const last = this.record.moves[this.step-1];
      const board = this.frames[this.step];
      const side = turnAt(this.step);
      this.$('.board').outerHTML = boardView(board,this.record.side,last,-1,-1,[],checked(board,side) && side,true);
      const temp = document.createElement('div');
      temp.innerHTML = replayView(this.record,this.frames,this.step,false);
      this.$('.player-controls>div').innerHTML = temp.querySelector('.player-controls>div').innerHTML;
      this.$('.player-controls small').textContent = this.step+' / '+end;
    } else this.render();
    if (active && !drag) this.$('input[type=range]').focus();
    if (this.step === prev+1 && !drag) {
      const [from,to] = this.record.moves[prev];
      const capture = !!this.frames[prev][to];
      this.animateMove(from,to,capture);
      cue(capture ? 'capture' : 'move');
    }
    if (this.playing) this.replayTimer = setTimeout(()=>this.seek(this.step+1,true),860);
  }
  again() {
    const g = this.page === 'game' ? this.game : this.record;
    const side = g.mode === 'friend' ? other(g.side) : g.side;
    const form = {...this.form,mode:g.mode,me:g.me,level:g.level || 'medium',first:side,limit:g.limit || 0};
    const lastGame = this.page === 'game' || this.game?.finished?.id === g.id;
    if (lastGame && this.peer?.page === 'game' && this.peer.peer === this && this.peer.game.finished) {
      const peer = this.peer;
      peer.start({...form,me:peer.game.me,first:other(side)},'pair',this,!g.guest);
      return this.start(form,'pair',peer,g.guest);
    }
    if (g.kind === 'sim') return this.start(form,'sim');
    if (g.mode === 'friend' && !g.local) {
      this.form = form;
      return this.createRoom();
    }
    this.start(form,g.local?'local':'ai');
  }
  act(a,d = {}) {
    const g = this.game;
    switch (a) {
      case 'close': return this.close();
      case 'back': case 'home': return this.back();
      case 'choose': {
        const {field,value} = d;
        if (field === 'filter') {
          this.filter = value;
          cue('pick');
          return this.render();
        }
        if (String(this.form[field]) === value) return;
        this.form[field] = field === 'limit' ? Number(value) : value;
        for (const option of this.content.querySelectorAll(`[data-field="${field}"]`)) {
          option.setAttribute('aria-pressed',String(option.dataset.value === value));
        }
        if (field === 'mode') updateMode(this.$('.entry'),this.form);
        cue('pick');
        return;
      }
      case 'account':
        return this.sheet('我的',btn('edit','<span>我的昵称 · '+esc(this.form.me)+'</span>'+icon('right'),'row','data-field="me"')
          +btn('records','最近牌局'+icon('right'),'row'));
      case 'edit': {
        this.field = d.field;
        this.content.inert = true;
        this.layer.classList.add('room-create');
        this.layer.innerHTML = roomEditor(this.field,this.form[this.field]);
        this.layer.hidden = false;
        this.$('.create-input').focus();
        return;
      }
      case 'save': {
        const v = this.$('.create-input').value.trim();
        if (this.field === 'password') {
          if (v && !/^\d{4,6}$/.test(v)) return this.editorError('请输入 4～6 位数字');
        } else if (!v) return this.editorError('请填写'+fields[this.field].label);
        this.form[this.field] = v;
        this.close();
        this.$('.account-link span:last-child').textContent = this.form.me;
        this.$('.create-card').outerHTML = roomInfo(this.form);
        return;
      }
      case 'start': {
        const button = this.$('.entry .create-submit');
        button.classList.add('motion-pressed');
        this.submitTimer = setTimeout(() => {
          if (this.form.mode === 'friend') this.createRoom();
          else this.start(this.form);
        },reduced.matches ? 0 : 120);
        return;
      }
      case 'scan':
        return this.sheet('扫码加入',scanView([...rooms.values()].filter(room => !room.kind && room.host !== this)));
      case 'photo': return this.$('.scan-source input[capture]').click();
      case 'album': return this.$('.scan-source input:not([capture])').click();
      case 'readQr': {
        const room = rooms.get(d.code);
        const canvas = room?.host.$('.room-qr');
        if (!canvas) return this.message('该房间已关闭或已满');
        return this.scanResult(readInvite(canvas));
      }
      case 'confirmQr': {
        const room = findInvite(rooms,d.invite);
        if (!room || room.host === this) {
          this.close();
          return this.message('邀请码已失效，请重新扫码');
        }
        return this.enterRoom(room);
      }
      case 'scanned': return this.start({...this.form,mode:'friend',first:'black',limit:60},'sim');
      case 'join':
        return this.sheet('房间码加入',`<p>输入本页另一个窗口创建的房间码，或用 683291 体验模拟对战。</p>
          <input id="roomCode" class="text" aria-label="房间码" inputmode="numeric" maxlength="6" placeholder="6 位房间码">
          <input id="roomPass" class="text" aria-label="房间密码" inputmode="numeric" maxlength="6" placeholder="房间密码（选填）">
          ${btn('enter','加入房间','primary')}`);
      case 'enter': return this.join();
      case 'invite': return this.shareRoom();
      case 'systemShare': return this.shareRoom(true);
      case 'copyLink': return this.copyLink();
      case 'joinLink': return this.visit.join(this.$('.sheet input').value.trim());
      case 'qr':
        this.sheet('房间邀请码',qrView(this.room));
        return drawInvite(this.$('.large-qr'),this.room.invite);
      case 'saveQr': {
        const link = document.createElement('a');
        link.download = 'xiangqi-'+this.room.code+'.png';
        link.href = this.$('.large-qr').toDataURL('image/png');
        return link.click();
      }
      case 'copy': {
        const code = this.room.code;
        if (!navigator.clipboard) return this.message('房间码 '+code);
        return navigator.clipboard.writeText(code).then(()=>this.message('房间码已复制'),()=>this.message('房间码 '+code));
      }
      case 'simulate': case 'sit':
        if (a === 'simulate' && readInvite(this.$('.large-qr')) !== this.room.invite) {
          return this.message('邀请码读取失败，请重新打开');
        }
        this.room.withdraw?.();
        this.room.withdraw = null;
        this.room.kind = a === 'sit' ? 'local' : 'sim';
        this.close(); cue('on'); return this.render();
      case 'playRoom': return this.start(this.room.form,this.room.kind);
      case 'leave': return this.ask('解散房间？','解散后，当前房间码将失效。','quit','解散');
      case 'quit': return this.home();
      case 'cell': return this.tap(+d.i);
      case 'sound': return toggleSound();
      case 'hint': {
        if (!this.canPlay()) return;
        const m = recommend(g.board,g.side,'hard');
        if (!m) return;
        [this.selected,this.hint] = m;
        this.render();
        this.message('建议走 '+notation(g.board,m));
        cue('hint'); return;
      }
      case 'undo': case 'draw': {
        if (g.finished || (a === 'undo' && !g.canUndo())) return;
        if (a === 'undo' && g.mode === 'ai') return this.undo();
        const name = a === 'draw' ? '求和' : '悔棋';
        if (this.peer) {
          if (this.peer.pending || this.peer.layer?.hidden === false) return this.message('对方正在操作，请稍后再试');
          if (this.peer instanceof TabPlayer) this.peer.request(a);
          else showOffer(this.peer,this,a);
          this.message('已向好友申请'+name);
          return;
        }
        return this.ask('申请'+name+'？',g.local ? '请对方确认是否同意。' : '本地演示中好友会同意这次申请。', 'do'+a,g.local?'同意':'确认');
      }
      case 'acceptundo': case 'acceptdraw': {
        this.pending = null;
        this.close();
        if (this.peer instanceof TabPlayer) return this.peer.accept(a === 'acceptundo' ? 'undo' : 'draw');
        if (this.peer) this.peer.act(a === 'acceptundo' ? 'doundo' : 'dodraw');
        return;
      }
      case 'doundo': if (g.canUndo()) this.undo(); return;
      case 'dodraw': return this.finish(null,'双方同意和棋');
      case 'resign': return this.ask('确认认输？','本局将计入最近牌局，结束后可以回看棋谱。','resigned','确认认输');
      case 'exit': case 'resigned': {
        const loser = g.local ? turnAt(g.moves.length) : g.side;
        this.finish(other(loser),colorName(loser)+'方认输');
        if (a === 'exit') this.home();
        return;
      }
      case 'review': return this.replay(g.finished);
      case 'records': return this.history(this.page === 'replay');
      case 'replay': return this.replay(historyItems().find(r => r.id === d.id));
      case 'prev': return this.seek(this.step-1);
      case 'next': return this.seek(this.step+1);
      case 'toggle': return this.seek(this.step === this.record.moves.length ? 0 : this.step,!this.playing);
      case 'step': this.close(); return this.seek(+d.i);
      case 'moves':
        this.sheet('棋谱',`<div class="moves">${this.record.moves.map((m,i) =>
          btn('step',(i+1)+'　'+notation(this.frames[i],m),this.step === i+1 ? 'chosen' : '',`data-i="${i+1}"`)).join('')}</div>`);
        this.$('.moves .chosen')?.scrollIntoView({block:'nearest'});
        return;
      case 'again': return this.again();
      case 'rules': return this.sheet('对局规则',`
        <h4>怎么走棋</h4><p>红先黑后。点己方棋子，蓝点表示可以走，红框表示可以吃。再点一次原棋子取消选择。</p>
        <h4>棋子走法</h4><p>车走直线，马走日，象走田，士走斜线。蹩马腿、塞象眼时不能走。炮隔一子吃，兵卒过河后可以横走，不能后退。</p>
        <h4>胜负判定</h4><p>将帅在九宫内走一格，不可照面。被将军时必须应将。将死、困毙、认输或超时判负，双方同意可和棋。</p>
        ${btn('close','知道了','primary')}`);
      case 'more':
        if (g.finished) return this.result();
        return this.sheet('对局设置',`<p>第 ${g.moves.length+1} 手 · ${times[g.limit]}${g.moves.length ? ' · 上一步 '+notation(trajectory(g.moves.slice(0,-1)).at(-1),g.moves.at(-1)) : ''}</p>
          ${btn('rules','对局规则'+icon('right'),'row')}
          ${!g.moves.length && !this.peer ? btn('lobby','返回大厅'+icon('right'),'row') : ''}
          ${btn('resign',(g.local ? colorName(turnAt(g.moves.length))+'方' : '')+'认输','row warning')}`);
      case 'menu':
        return this.sheet('演示菜单',`
          ${btn('lobby','象棋大厅'+icon('right'),'row')}
          ${btn('openHistory','最近牌局'+icon('right'),'row')}
          ${btn('theme','主题 · '+(winter?'冬日初雪':'晴日')+icon(winter?'snow':'sun'),'row')}
          ${btn('sound','音效 · '+(soundOn?'开启':'关闭')+icon(soundOn?'audio':'mute'),'row')}
          ${btn('reset','重置演示'+icon('reset'),'row')}`);
      case 'theme': winter = !winter; toolsView(); return this.close();
      case 'lobby': case 'openHistory':
        if (this.page === 'game' && !g.finished && (g.moves.length || this.peer)) {
          if (this.peer) return this.message('请先结束好友对局');
          return this.ask('切换演示？','将退出当前棋局，不计入战绩。','go'+a,'继续');
        }
        if (this.page === 'room') return this.message('请先解散房间');
        return this.act('go'+a);
      case 'golobby': return this.home();
      case 'goopenHistory': return this.history();
      case 'reset': return this.ask('重置演示？','将恢复初始画面，保留已完成的棋局和战绩。','resetNow','重置');
      case 'resetNow': return resetScreens();
    }
  }
}

for (let i=0;i<3;i++) screens.push(new Screen(i));
document.querySelector('#tools').addEventListener('change',e => { winter = e.target.value === 'winter'; toolsView(); });
document.querySelector('#tools').addEventListener('click',e => {
  const a = e.target.closest('button')?.dataset.act;
  if (a === 'sound') toggleSound();
  if (a === 'reset') screens[1].act('reset');
});
setInterval(() => { for(const s of screens) s.tick(); }, 250);
window.addEventListener('pagehide',disconnectScreens);
window.addEventListener('pageshow',e => { if (e.persisted) resetScreens(); });
resetScreens();
