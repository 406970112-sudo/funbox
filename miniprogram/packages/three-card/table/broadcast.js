const { dealDuration } = require("./effects");
const { bonusEffect } = require("./bonus");

// Allow for the longer V3 voice on each line, plus local playback startup. Only the confirmed
// challenge speaks, so payment, opponent selection and verdict don't repeat it.
const spokenActions = {
  call: { name: "call", ms: 570 },
  raise: { name: "raise", ms: 600 },
  look: { name: "look", ms: 760 },
  fold: { name: "fold", ms: 680 },
  challenge: { name: "compare", ms: 580 },
  timeout: { name: "timeout", ms: 1000 },
  proposal: { name: "all", ms: 1000 },
  vote: { name: "yes", ms: 580 },
  resume: { name: "no", ms: 790 },
  cancel: { name: "cancel", ms: 1000 },
};
const catchUpRate = 1.3;

// The server's append-only hand ledger is the ordering source. Never infer a
// player's identity or a price by parsing a nickname or comparing pot totals.
const actions = {
  call: ["跟注", 1200],
  raise: ["加注至", 1500],
  startDuel: ["比牌扣分", 1200],
  look: ["已看牌", 1200],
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

function announcements(hand, events, start, celebrate = true) {
  const list = [];
  for (let index = start; index < events.length; index++) {
    const event = events[index];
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
      seat,
      target,
      label,
      duration: flare ? flare.duration : kind === "deal" ? dealDuration(hand.players.length) : action[1],
      flare,
      reversed,
      foldSeat,
      paid,
      duel,
      animated: !!flare || paid || duel || foldSeat >= 0 || ["deal", "pot", "look"].includes(kind),
      name: kind === "pot" ? hand.result.winner : player.name,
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
    if (!this.timer) this.next(patch);
  }
  next(patch) {
    const item = this.items.shift();
    if (item) {
      // 分池和喜钱同时写入。局末没有行动倒计时，每笔喜钱都从头播完，
      // 避免分池的 1870ms 把后面的动画都压缩至 35%。
      const at = item.flare ? 0 : item.at;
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
      // Keep the last syllable audible even when several turns arrive together.
      const line = spokenActions[item.kind];
      const remaining = item.duration * item.pace - item.elapsed;
      item.speechRate = line && remaining < line.ms ? catchUpRate : 1;
      const wait = line ? Math.max(remaining, line.ms / item.speechRate) : remaining;
      this.timer = setTimeout(() => this.next(), wait);
    } else {
      this.timer = null;
      this.until = 0;
    }
    this.show(item || null, patch);
  }
  skip() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.next();
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
    this.until = 0;
    this.items = [];
  }
}

module.exports = { announcements, BroadcastQueue, spokenActions };
