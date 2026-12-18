// Both transports use this state machine. Never serialize raw rooms over the network.
const FriendRooms = (() => {
  const engine = typeof module === 'undefined' ? FriendHand : require('./hand');
  const ledger = typeof module === 'undefined' ? FriendLedger : require('./ledger');
  const avatars = ['boy-cap','girl-braids','boy-glasses','girl-sundress','boy-shirt','girl-earmuffs','panda','cat'];
  const nicknames = ['小北','小芸','阿哲','小满','小宇','安安','团子','橘子'];
  function requireThat(condition, message) {
    if (!condition) throw new Error(message);
  }
  function clean(value, limit, field) {
    requireThat(typeof value === 'string' && value.trim() && value.trim().length <= limit &&
      !/[<>&"'\x00-\x1f]/.test(value), field + '需为 1～' + limit + ' 个字，请避免特殊符号');
    return value.trim();
  }
  function canStart(members) {
    return members.length >= 3 && members.every(m => m.ready);
  }
  function summary(room) {
    const {title, code, limit, members, version} = room;
    return {title,code,limit,version,cap:room.cap, members:members.map(({pid,name,avatar,ready})=>({pid,name,avatar,ready}))};
  }
  function snapshot(room, index, now) {
    const data = {...summary(room),me:index,serverNow:now,records:room.records.slice()};
    if(room.final) return {...data,final:room.final};
    if(index===0) {
      data.invite=room.invite;
      data.password=room.password;
    }
    if (room.last) {
      const lastIndex=room.last.seats.indexOf(room.members[index].token);
      if (lastIndex!==-1) data.previous={...room.last.record,me:lastIndex};
    }
    const game = room.game;
    if (game) {
      data.game = {...game, players:game.players.map(({cards, ...p})=>({
        ...p, cards: (p.id === index && (p.seen || game.result)) || (game.result && !p.out) ? cards : null
      }))};
    }
    return data;
  }

  // 按上一局的席位凭证匹配，换座后也不会错领别人的记录。
  function archive(room) {
    const {players,events,transfers,number}=room.game;
    room.last={seats:room.members.map(m=>m.token),winner:room.game.result.winners[0],record:{number,events,transfers,
      players:players.map(({name,balance,bonus,paid,share})=>({name,balance,bonus,paid,share}))}};
  }

  function dealNext(room,random,now) {
    let starter=0;
    if (room.last) {
      const {seats,winner}=room.last;
      for (let offset=1;offset<=seats.length;offset++) {
        const token=seats[(winner+offset)%seats.length];
        const seat=room.members.findIndex(m=>m.token===token);
        if(seat!==-1) {starter=seat;break;}
      }
    }
    room.game=engine.begin(++room.hand,random,room.members,room.cap,now,starter);
  }

  function createStore(random, secret, sampleCode, clock=Date.now) {
    const rooms = new Map();
    const invitations = new Map();
    function request(msg) {
      const now=clock();
      const {action,token} = msg;
      const code=msg.code ?? (['preview','join'].includes(action)?invitations.get(msg.invite):undefined);
      if (action === 'create') {
        requireThat(Number.isInteger(msg.limit) && msg.limit >= 3 && msg.limit <= 8, '请设置 3～8 人的房间');
        const cap = msg.cap ?? 10;
        requireThat(Number.isInteger(cap) && cap>=2 && cap<=999, '封顶请填 2～999 的整数');
        const title = clean(msg.title,12,'房间名');
        const name = clean(msg.name,6,'昵称');
        requireThat(typeof msg.password==='string' && /^\d{4,6}$/.test(msg.password),'房间密码需为 4～6 位数字');
        let id = sampleCode;
        sampleCode = null;
        while (!id || rooms.has(id)) id = String(Math.floor(random()*900000)+100000);
        const host = {pid:1,name, avatar:avatars[0], ready:true, token:secret()};
        const room = {title, cap, code:id, password:msg.password,invite:secret(),limit:msg.limit, version:1, hand:0, members:[host],records:[],nextPid:2};
        rooms.set(id,room);
        invitations.set(room.invite,id);
        return {...snapshot(room,0,now), token:host.token};
      }
      const r = rooms.get(code);
      requireThat(r, '房间不存在或已解散，请核对房间码');
      requireThat(!r.final || action==='sync','房间已结算，不能再修改或加入');
      if (action === 'preview' || action === 'join') {
        requireThat(msg.invite===r.invite || msg.password===r.password,
          msg.invite?'邀请无效，请向好友获取新链接':'房间码或密码不正确');
        const direct=action==='join' && msg.fromShare===true;
        if(direct) {
          requireThat(msg.invite===r.invite,'邀请无效');
          const seated=r.members.findIndex(m=>m.token===token);
          if(seated>=0) {
            if(r.game && engine.expire(r.game,now)) {ledger.record(r);r.version++;}
            return {...snapshot(r,seated,now),token};
          }
        }
        requireThat(!r.game, '牌局已开始，请等下一局再加入');
        requireThat(r.members.length < r.limit, '房间已满，暂时无法加入');
        if (action === 'preview') return summary(r);
        const available=name=>!r.members.some(m=>m.name===name);
        const name=direct && (!msg.name || !available(msg.name)) ?
          nicknames.find(available) : clean(msg.name,6,'昵称');
        requireThat(!r.members.some(m=>m.name === name), '昵称已被使用，请换一个');
        const avatar = avatars.find(a=>!r.members.some(m=>m.avatar === a));
        const member = {pid:r.nextPid++,name,avatar,ready:false,token:secret()};
        r.members.push(member);
        r.version++;
        return {...snapshot(r,r.members.length-1,now),token:member.token};
      }
      const i = r.members.findIndex(m=>m.token === token);
      requireThat(i>=0, '已离开房间，请重新加入');
      if (r.game && engine.expire(r.game,now)) {
        ledger.record(r);
        r.version++;
      }
      if (action === 'sync') return snapshot(r,i,now);
      if(action==='settle') {
        requireThat(i===0 && r.records.length,'仅房主可结算已完成的牌局');
        requireThat(msg.version===r.version,'牌局有变化，请重新核对战绩');
        r.final={...ledger.calculate(r.records,msg.rate),settledAt:now,excluded:r.game&&!r.game.result?r.game.number:null};
        invitations.delete(r.invite);
        r.game=null;
        r.version++;
        return snapshot(r,i,now);
      }
      if (action === 'close') {
        requireThat(i === 0,'仅房主可解散');
        requireThat(!r.records.length,'已有战绩，请先核对并结算');
        invitations.delete(r.invite);
        rooms.delete(code);
        return {left:true};
      }
      if (action === 'move') {
        const validVersion = msg.move==='vote' ? r.game?.vote && msg.voteVersion===r.game.vote.version : r.version===msg.version;
        requireThat(r.game && validVersion && engine.act(r.game,i,msg.move,msg.value,now),
          '当前不能这样行动，请查看最新牌局');
        if (msg.move==='propose') r.game.vote.version=r.version+1;
        ledger.record(r);
      } else if (action === 'rematch') {
        requireThat(i===0 && r.game?.result && !r.game.rematch && msg.version===r.version,
          '本局结束后由房主发起下一局');
        r.game.rematch={version:r.version+1,yes:[0],declined:null};
      } else if (action === 'respond') {
        const poll=r.game?.rematch;
        requireThat(poll && msg.rematchVersion===poll.version && poll.declined===null &&
          !poll.yes.includes(i) && typeof msg.value==='boolean','续局邀请已处理或已结束');
        if (!msg.value) poll.declined=i;
        else {
          poll.yes.push(i);
          if (poll.yes.length===r.members.length) {
            archive(r);
            dealNext(r,random,now);
          }
        }
      } else if (action === 'return') {
        requireThat(i===0 && r.game?.result && msg.version===r.version,'请等待房主返回房间');
        archive(r);
        r.game = null;
        for (const [index, member] of r.members.entries()) member.ready = index===0;
      } else {
        requireThat(!r.game,'牌局已开始，座位已锁定');
        if (action === 'leave') {
          requireThat(i>0,'房主请解散房间');
          r.members.splice(i,1);
          r.version++;
          return {left:true};
        }
        if(action==='rename') {
          requireThat(!r.hand,'首局开始后不能修改昵称');
          const name=clean(msg.name,6,'昵称');
          requireThat(!r.members.some((m,k)=>k!==i && m.name===name),'昵称已被使用，请换一个');
          r.members[i].name=name;
        } else if (action === 'ready') {
          requireThat(i>0 && typeof msg.ready === 'boolean','仅好友可切换准备状态');
          r.members[i].ready = msg.ready;
        } else if (action === 'start') {
          requireThat(i===0,'仅房主可开局');
          requireThat(canStart(r.members),'至少 3 人，且所有好友须准备');
          requireThat(r.version===msg.version,'成员状态有变化，确认名单后再开始');
          dealNext(r,random,now);
        } else throw new Error('不支持的操作');
      }
      r.version++;
      return snapshot(r,i,now);
    }
    return request;
  }
  return {createStore,canStart,avatars,nicknames};
})();
if (typeof module !== 'undefined') module.exports=FriendRooms;
