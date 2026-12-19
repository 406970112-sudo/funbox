// Same-origin preview tabs. No server, persisted invitation or shared password.
const inviteChannel = token => new BroadcastChannel('xiangqi-invite-' + token);

function offerSeat(room) {
  if (!window.BroadcastChannel) return;
  const channel = inviteChannel(room.invite);
  channel.onmessage = ({data}) => {
    if (!data || room.kind || rooms.get(room.code) !== room) return;
    const {host,form,code} = room;
    const {me,title,limit} = form;
    if (data.type === 'preview') {
      channel.postMessage({type:'details',guest:data.guest,me,title,limit,code});
    } else if (data.type === 'join' && typeof data.name === 'string') {
      const name = data.name.trim().slice(0,32);
      if (!name) return;
      const first = deal(form.first);
      const session = newInvite();
      const peer = new TabPlayer(host,session,name);
      channel.postMessage({type:'accepted',guest:data.guest,session,me,name,limit,first:other(first)});
      host.start({...form,first},'pair',peer);
    }
  };
  return () => {
    channel.postMessage({type:'expired'});
    channel.close();
  };
}

function openInvitation(screen,token) {
  const unavailable = () => screen.sheet('邀请已失效',
    '<p>房间已满、已解散，或房主不在当前浏览器中。请让房主重新分享链接。</p>'
    +btn('close','回到大厅','primary'));
  if (!window.BroadcastChannel) return unavailable();
  const channel = inviteChannel(token);
  const guest = newInvite();
  let timer;
  const expire = () => {
    screen.close();
    unavailable();
  };
  screen.sheet('加入象棋房间','<p>正在确认房间信息…</p>');
  screen.visit = {
    join(name) {
      if (!name) return screen.message('请填写昵称');
      channel.postMessage({type:'join',guest,name});
      clearTimeout(timer);
      timer = setTimeout(expire,4000);
    },
    close() {
      channel.onmessage = null;
      channel.close();
      clearTimeout(timer);
    },
  };
  channel.onmessage = ({data}) => {
    if (data.type === 'details' && data.guest === guest) {
      clearTimeout(timer);
      screen.sheet('好友邀请你下象棋',`<div class="ticket">
        <b>${esc(data.title)}</b><small>房主 ${esc(data.me)} · 房间码 ${esc(data.code)} · ${times[data.limit]}</small></div>
        <label>我的昵称<input class="text" maxlength="32" aria-label="我的昵称" value="${esc(screen.form.me === data.me ? '阿梨' : screen.form.me)}"></label>
        ${btn('joinLink','加入房间','primary')}`);
    } else if (data.type === 'accepted' && data.guest === guest) {
      screen.form.me = data.name;
      const peer = new TabPlayer(screen,data.session,data.me);
      screen.start({...screen.form,mode:'friend',first:data.first,limit:data.limit},'pair',peer,true);
    } else if (data.type === 'expired') expire();
  };
  timer = setTimeout(expire,3000);
  channel.postMessage({type:'preview',guest});
}

// Mirror only game actions. Each tab renders and checks its own board.
class TabPlayer {
  constructor(screen,session,me) {
    this.form = {me};
    this.screen = screen;
    this.channel = new BroadcastChannel('xiangqi-match-' + session);
    this.channel.onmessage = ({data}) => {
      const g = screen.game;
      if (screen.peer !== this || !g || g.finished) return;
      switch (data.type) {
        case 'move': {
          const move = g.legal.find(([a,b]) => a === data.from && b === data.to);
          if (move && !screen.canPlay() && data.ply === g.moves.length) {
            cue(g.board[data.to] ? 'capture' : 'move');
            screen.move(move,true);
          }
          break;
        }
        case 'undo':
          if ([1,2].includes(data.count) && data.count <= g.moves.length) screen.undo(data.count);
          break;
        case 'offer':
          if (!screen.layer.hidden || this.pending) return this.message('对方正在操作，请稍后再试');
          if (data.action === 'draw' || data.action === 'undo') showOffer(screen,this,data.action);
          break;
        case 'accept':
          if (!this.pending || this.pending.action !== data.action) return;
          this.pending = null;
          screen.act('do'+data.action);
          break;
        case 'decline':
          this.pending = null;
          screen.message(data.message);
          break;
        case 'finish': screen.finish(data.winner,data.reason,data.delay,true); break;
        case 'leave': screen.finish(g.side,'对方已离开',false,true); break;
      }
    };
  }
  move([from,to]) { this.channel.postMessage({type:'move',from,to,ply:this.screen.game.moves.length-1}); }
  undo(count) { this.channel.postMessage({type:'undo',count}); }
  finish(winner,reason,delay) { this.channel.postMessage({type:'finish',winner,reason,delay}); }
  request(action) {
    this.pending = {action};
    this.channel.postMessage({type:'offer',action});
  }
  accept(action) { this.channel.postMessage({type:'accept',action}); }
  message(message) { this.channel.postMessage({type:'decline',message}); }
  disconnect(leaving = true) {
    if (!this.channel) return;
    if (leaving) this.channel.postMessage({type:'leave'});
    this.channel.onmessage = null;
    this.channel.close();
    this.channel = null;
  }
}
