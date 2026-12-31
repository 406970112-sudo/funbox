const { dealDuration } = require("./effects");
const { bonusEffect } = require("./bonus");

// 取男女声中较长的 MP3 时长并预留起播时间。比牌只在确定对手后播报一次。
const spokenActions = {
  call: { name: "call", ms: 630 },
  raise: { name: "raise", ms: 580 },
  look: { name: "look", ms: 650 },
  fold: { name: "fold", ms: 750 },
  challenge: { name: "compare", ms: 680 },
  timeout: { name: "timeout", ms: 1060 },
  proposal: { name: "all", ms: 940 },
  vote: { name: "yes", ms: 560 },
  resume: { name: "no", ms: 780 },
  cancel: { name: "cancel", ms: 1010 },
};

// The server's append-only hand ledger is the ordering source. Never infer a
// player's identity or a price by parsing a nickname or comparing pot totals.
const actions = {
  call: ["跟注", 1200],
  raise: ["加注至", 1500],
  startDuel: ["比牌扣分", 1200],
  look: ["已看牌", 2100],
  fold: ["弃牌", 1200],
  timeout: ["超时自动弃牌", 1500],
  choiceTimeout: ["选人超时，已过", 1500],
  cancel: ["取消比牌", 1200],
  challenge: ["发起比牌", 1500],
  duel: ["获胜", 2000],
  bonus: ["喜钱", 3000],
  proposal: ["申请全场比牌", 1500],
  vote: ["同意全场比牌", 1200],
  pollTimeout: ["表决超时", 1500],
  resume: ["不同意比牌", 1500],
  deal: ["发牌"],
  pot: ["赢得底池", 1870],
};

function potPayouts(hand) {
  return hand.winners.map(seat => {
    // 按实际分池份额扣除个人投入，喜钱由后续事件单独播报。
    const { name, share, paid } = hand.players[seat];
    const gain = share - paid;
    const text = gain === 0 ? "持平" : (gain > 0 ? "净赢 " : "净输 ") + Math.abs(gain) + " 分";
    return { seat, name, text };
  });
}

function announcements(hand, events, start, celebrate = true) {
  const list = [];
  for (let index = start; index < events.length; index++) {
    const event = events[index];
    // 一条服务端事件分成两帧。先提示封顶，再公开牌面，最后由 pot 分池。
    if (event.kind === "autoShow" && hand.ended) {
      const key = hand.number + "-" + index;
      const frame = { index, at: event.at || 0, pot: event.pot ?? hand.pot, seat: -1, foldSeat: -1, showdown: true };
      list.push(
        { ...frame, key, kind: "autoShow", duration: 2250 },
        { ...frame, key: key + "-reveal", kind: "reveal", duration: 1680 },
      );
      continue;
    }
    const action = actions[event.kind];
    const seat = event.kind === "pot" ? hand.winners[0] : event.kind === "deal" ? hand.dealer : event.seat;
    const player = hand.players[seat];
    if (!action || !player) continue;
    const { kind, amount, target } = event;
    if (kind === "bonus" && !hand.ended) continue;
    const flare = kind === "bonus" && celebrate ? bonusEffect(hand, event) : null;
    const opponent = hand.players[target];
    const duel = kind === "challenge" || kind === "duel";
    if (duel && !opponent) continue;
    const paid = kind === "call" || kind === "raise" || kind === "startDuel";
    const label = kind === "challenge" && target === hand.mine.i ? "向你发起比牌" : action[0];
    const previous = events[index - 1];
    const reversed = kind === "duel" && previous?.kind === "challenge" && previous.seat === target;
    const foldSeat = kind === "duel" ? target : kind === "fold" || kind === "timeout" ? seat : -1;
    list.push({
      key: hand.number + "-" + index,
      index,
      at: event.at || 0,
      pot: event.pot ?? hand.pot,
      amount: amount || 0,
      kind,
      showdown: kind === "pot" && hand.autoShow,
      seat,
      target,
      label,
      duration: flare ? flare.duration : kind === "deal" ? dealDuration(hand.players.length) : action[1],
      flare,
      reversed,
      foldSeat,
      paid,
      duel,
      animated: !!flare || paid || duel || foldSeat >= 0 || ["deal", "pot"].includes(kind),
      name: kind === "pot" ? hand.result.winner : player.name,
      ...(kind === "pot" ? { payouts: potPayouts(hand) } : {}),
      targetName: opponent ? opponent.name : "",
      value: amount ? (kind === "bonus" ? "+" : "") + amount + " 分" : "",
      bonus: event.bonus || "",
      round: hand.number,
    });
  }
  return list;
}

class BroadcastQueue {
  constructor(show, now = Date.now) {
    this.show = show;
    this.now = now;
    this.items = [];
  }
  enqueue(items, patch) {
    if (!items.length) return;
    this.items.push(...items);
    if (!this.current) this.next(patch);
  }
  next(patch) {
    const item = this.items.shift();
    this.current = item;
    if (item) {
      // 分池和喜钱同时写入。局末没有行动倒计时，每笔喜钱都从头播完，
      // 避免分池的 1870ms 把后面的动画都压缩至 35%。
      // 连续开牌帧也共用最后一次行动的时间戳，必须留足读提示和看牌的时间。
      const at = item.flare || item.showdown ? 0 : item.at;
      const start = Math.max(this.until || 0, at || 0);
      // Base compression on the event times, not the number of messages a
      // particular socket received. A batch and individual pushes then match.
      const backlog = at ? start - at : 0;
      const pace = backlog > 1800 ? 0.35 : backlog > 650 ? 0.65 : 1;
      const duration = item.duration * pace;
      const lag = at ? Math.max(0, this.now() - start) : 0;
      this.until = start + duration;
      item.pace = lag > duration * 0.55 ? 0.35 : pace;
      item.elapsed = lag > duration * 0.55 ? 0 : lag;
      // 追赶积压事件时只加快动画。所有座位的语音都用原速，给整句留足时间。
      const line = spokenActions[item.kind];
      const remaining = item.duration * item.pace - item.elapsed;
      const wait = line ? Math.max(remaining, line.ms) : remaining;
      this.timer = item.flare ? null : setTimeout(() => this.next(), wait);
    } else {
      this.timer = null;
      this.until = 0;
    }
    this.show(item || null, patch);
  }
  bonusRendered(item) {
    // 正常由整层动画结束事件推进。渲染完成后才开始计时，给丢失的回调留一秒余量。
    if (item !== this.current) return;
    this.timer = setTimeout(() => this.next(), item.duration + 1000);
  }
  skip() {
    if (!this.current) return;
    clearTimeout(this.timer);
    this.next();
  }
  stop() {
    clearTimeout(this.timer);
    this.current = null;
    this.timer = null;
    this.until = 0;
    this.items = [];
  }
}

// Looks use the event cursor but never queue behind a bet, or hold up the next one.
// Expire each seat separately, including when several events arrive in one sync.
function lookFrame(hand, previous, looks, now) {
  if (!hand || hand.ended || hand.vote) return null;
  const entries = (previous?.entries || []).concat(looks.map(({ seat, at, duration }) => ({
    seat, until: (at || now) + duration,
  }))).filter(({ seat, until }) => until > now && hand.players[seat]?.seen && !hand.players[seat].out);
  if (!entries.length) return null;
  const peers = entries.filter(e => e.seat !== hand.mine.i);
  const names = peers.slice(0, 3).map(e => {
    const name = Array.from(hand.players[e.seat].name);
    return name.length > 5 ? name.slice(0, 4).join("") + "…" : name.join("");
  });
  const message = peers.length ? names.join("、") + (peers.length > 3 ? "等" + peers.length + "人" : "") + "已看牌" : "";
  const highlight = {};
  for (const { seat } of peers) highlight[seat] = true;
  return {
    entries, highlight, message,
    long: Array.from(message).length > 12,
    until: Math.min(...entries.map(e => e.until)),
    mine: peers.length < entries.length,
    seat: peers.length === 1 && hand.players.length === 4 && hand.mine.i >= 0 ? peers[0].seat : -1,
  };
}

module.exports = { announcements, BroadcastQueue, spokenActions, lookFrame };
