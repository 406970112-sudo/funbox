// 好友房的规则独立于早期单机练习桌，只共享洗牌和三张牌比较。
const FriendHand = (() => {
  const cards = typeof module === 'undefined' ? ThreeCard : require('../zhajinhua-game-v1/engine');
  const {active, evaluate, compare} = cards;
  const duration = 30000;

  function begin(number, random, members, cap, now, starter=0) {
    const g = cards.deal(number, random, members);
    Object.assign(g, {cap, starter, turn:starter, phase:'turn', vote:null, proposed:false, deadline:now+duration, transfers:[]});
    g.events[0].text+='，'+g.players[starter].name+' 先行动';
    for (const p of g.players) {
      p.blindFirst = false;
      p.bonus = 0;
      p.share = 0;
    }
    return g;
  }

  function log(g, text, info={}) {
    g.events.push({round:g.round, pot:g.pot, text, ...info});
  }

  function award(p, cap) {
    if (!p.blindFirst) return null;
    const [type, point] = evaluate(p.cards).key;
    if (type===5 && point===14) return {kind:'AAA', each:cap*2};
    if (type===5) return {kind:'豹子', each:cap};
    if (type===4) return {kind:'顺金', each:cap/2};
    return null;
  }

  // 喜钱只看首轮闷牌与牌型，局末按开局名单结算，与底池胜负、是否出局无关。
  function settleAwards(g) {
    for (const receiver of g.players) {
      const reward = award(receiver,g.cap);
      if (!reward) continue;
      const {kind,each} = reward;
      for (const payer of g.players) {
        if (payer === receiver) continue;
        payer.balance -= each;
        payer.bonus -= each;
        receiver.balance += each;
        receiver.bonus += each;
        g.transfers.push({from:payer.id,to:receiver.id,kind,amount:each});
      }
      const total = each*(g.players.length-1);
      log(g, receiver.name+' 获得'+kind+'喜钱，其他每人给 '+each+' 分，合计 +'+total,
        {type:'bonus', receiver:receiver.id,kind,each,total});
    }
  }

  function settle(g, reason) {
    const remaining = active(g);
    let best = [remaining[0]];
    for (const p of remaining.slice(1)) {
      const diff = compare(p.cards,best[0].cards);
      if (diff>0) best = [p];
      else if (diff===0) best.push(p);
    }
    const amount = g.pot;
    best.forEach((p,i)=>{
      p.share = (Math.floor(amount*2/best.length)+Number(i<(amount*2)%best.length))/2;
      p.balance += p.share;
    });
    log(g, reason+'，'+best.map(p=>p.name).join('、')+'赢得底池 '+amount+' 分',{type:'pot'});
    settleAwards(g);
    g.result = {amount,reason,winners:best.map(p=>p.id)};
    g.pot=0;
    g.turn=-1;
    g.deadline=null;
    g.vote=null;
    g.phase='done';
  }

  function advance(g,now) {
    const remaining=active(g);
    if (remaining.length===1) return settle(g,'其余玩家已出局');
    // 跨过本局首位才算新一轮，即使首位已出局也保留这个分界点。
    do {
      g.turn=(g.turn+1)%g.players.length;
      if (g.turn===g.starter) g.round++;
    } while (g.players[g.turn].out);
    g.phase='turn';
    g.proposed=false;
    g.deadline=now+duration;
  }

  function duel(g,actor,id,now) {
    const other=g.players[id];
    if (!Number.isInteger(id) || !other || other===actor || other.out) return false;
    const result=compare(actor.cards,other.cards);
    const [winner,loser]=result>0?[actor,other]:[other,actor];
    const pair={from:actor.id,to:id};
    log(g,actor.name+' 向 '+other.name+' 发起比牌',{type:'challenge',...pair});
    loser.out='比牌出局';
    winner.last='比牌胜';
    log(g,(result===0?'同牌，发起方负。':'')+winner.name+' 获胜，'+loser.name+' 出局',
      {type:'duel',...pair,winner:winner.id,loser:loser.id,tied:result===0});
    advance(g,now);
    return true;
  }

  function resume(g,reason,now) {
    log(g,reason+'，继续当前回合',{type:'rejected'});
    g.deadline=now+g.vote.remaining;
    g.vote=null;
  }
  function vote(g,p,consent,now) {
    if (typeof consent!=='boolean' || g.vote.yes.includes(p.id)) return false;
    if (!consent) resume(g,p.name+' 不同意全场比牌',now);
    else {
      g.vote.yes.push(p.id);
      log(g,p.name+' 同意全场比牌');
      if (g.vote.yes.length===active(g).length) settle(g,'全员同意，全场比牌');
    }
    return true;
  }

  const rate = p => p.seen ? 2 : 1;
  const cost = (g,p=g.players[g.turn]) => g.level*rate(p);
  const maxCost = (g,p=g.players[g.turn]) => g.cap/2*rate(p);
  const capped = g => g.level*2===g.cap;
  const canPropose = g => g.round>1 && capped(g) && g.phase==='turn' && !g.vote && !g.proposed;

  // 服务端和本地演示都在读取、提交前推进过期时钟。看牌和跟注不续时。
  function expire(g,now) {
    let changed=false;
    while (!g.result && g.deadline<=now) {
      changed=true;
      const at=g.deadline;
      if (g.vote) {
        resume(g,'表决超时，未获全员同意',at);
        continue;
      }
      const p=g.players[g.turn];
      if (g.phase==='choosing') log(g,p.name+' 选择对手超时，保留已投入的分数',{type:'timeout'});
      else {
        p.out='超时弃牌';
        log(g,p.name+' 超时弃牌',{type:'timeout'});
      }
      advance(g,at);
    }
    return changed;
  }

  function act(g,id,action,value,now) {
    const p=g.players[id];
    if (g.result || !p || p.out || now>=g.deadline) return false;
    if (g.vote) return action==='vote' && vote(g,p,value,now);
    if (id!==g.turn) return false;
    if (action==='propose' && canPropose(g)) {
      g.vote={yes:[id],remaining:g.deadline-now};
      g.proposed=true;
      g.deadline=now+duration;
      log(g,p.name+' 申请全场比牌',{type:'proposal'});
      return true;
    }
    if (g.phase==='choosing') {
      if (action==='compare') return duel(g,p,value,now);
      if (action!=='cancelDuel') return false;
      log(g,p.name+' 取消比牌，已扣分数留在底池');
      advance(g,now);
      return true;
    }
    if (action==='look' && !p.seen) {
      p.seen=true;
      p.last='已看牌';
      log(g,p.name+' 看牌',{type:'look',actor:id});
      return true;
    }
    if (action==='fold') {
      p.out='弃牌';
      log(g,p.name+' 弃牌');
      advance(g,now);
      return true;
    }
    const choosing=action==='startDuel';
    if (choosing ? g.round<2 : action!=='call' && action!=='raise') return false;
    const price=action==='raise'?value:cost(g,p);
    if (action==='raise' && (!Number.isFinite(price) || price<=cost(g,p) ||
        price>maxCost(g,p) || !Number.isInteger(price*2/rate(p)))) return false;
    g.level=price/rate(p);
    p.paid+=price;
    p.balance-=price;
    g.pot+=price;
    if (g.round===1 && !p.seen) p.blindFirst=true;
    p.last=(choosing?'比牌扣分 ':action==='raise'?'加注 ':'跟注 ')+price;
    log(g,p.name+' '+(p.seen?'看牌':'闷牌')+p.last+' 分',{type:action,actor:id,price});
    if (choosing) g.phase='choosing';
    else advance(g,now);
    return true;
  }

  return {begin,act,expire,cost,maxCost,capped,canPropose,award,duration};
})();
if (typeof module!=='undefined') module.exports=FriendHand;
