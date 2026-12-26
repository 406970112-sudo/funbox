const { chipsFor } = require("./chips");

const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const signed = (n) => (n > 0 ? "+" : "") + n;

// 私看的三张牌只用于本机提示。公开牌型、胜负、分数和坐庄均以服务端快照为准。
function describe(cards) {
  const values = cards.map((card) => ranks.indexOf(card.rank) + 1);
  const courts = values.filter((v) => v > 10).length;
  const high = Math.max(...values);
  const points = values.reduce((sum, v) => sum + (v > 10 ? 0 : v), 0) % 10;
  let kind;
  if (values.every((v) => v === high)) kind = high === 3 ? "333" : courts ? "大三公" : "小三公";
  else if (courts === 3) kind = "混三公";
  else if (courts) kind = ["", "单公", "双公"][courts] + "零一二三四五六七八九"[points];
  else kind = points + "点";
  // 同点数的两张最大牌，取花色大的一张。顺序与服务端 sangongValue 一致。
  const keys = cards.map((card, i) => values[i] * 4 + "♦♣♥♠".indexOf(card.suit));
  const highWithSuit = Math.max(...keys);
  return { kind, points, courts, high, highWithSuit, highIndex: keys.indexOf(highWithSuit) + 1 };
}

function marks(row, hand, courts) {
  if (!courts) return "sg-mark-" + hand.highIndex;
  return row.cards
    .filter((card) => ["J", "Q", "K"].includes(card.rank))
    .map((card) => "sg-mark-" + (card.i + 1))
    .join(" ");
}

function summaryFor({ mine, banker, legacyHand, others }) {
  if (mine.banker) {
    const wins = others.filter((p) => p.net < 0).length;
    const title = wins === others.length ? "通吃" : !wins ? "通赔" : "坐庄";
    return {
      title: mine.kind + " · " + title,
      note: mine.reason || `赢 ${wins} 家 · 输 ${others.length - wins} 家`,
    };
  }
  const win = mine.net > 0;
  const summary = {
    title: win ? mine.kind + "胜出" : "庄家" + banker.kind + "胜",
    note: win ? "庄家 · " + banker.kind : "我的牌 · " + mine.kind,
    formula: legacyHand ? "押 " + mine.wager + " 分" : `${mine.wager} 分 × ${mine.mult} 倍`,
    topic: "比点数",
    tie: false,
  };
  // 九点有亮牌特效，判定时仍属普通点数。两手同类特殊牌直接比最大牌和花色。
  const tier = (row) => row.fx === "nine" ? "" : row.fx;
  if (tier(mine) !== tier(banker)) return { ...summary, topic: "比牌型" };
  const a = describe(mine.cards);
  const b = describe(banker.cards);
  const special = !!tier(mine);
  if (!special && a.points !== b.points) return summary;
  const courts = a.courts !== b.courts;
  const byRank = a.high !== b.high;
  return {
    ...summary,
    tie: true,
    courts,
    note: mine.reason || (courts ? "同点，公牌更多" : byRank ? "最大牌更大" : "最大牌花色更大"),
    topic: (special ? "" : "同点") + (courts ? "比公牌" : byRank ? "比最大牌" : "比花色"),
    mineCount: a.courts,
    bankCount: b.courts,
    mineMark: marks(mine, a, courts),
    bankMark: marks(banker, b, courts),
  };
}

// 牌桌相对坐标随屏幕宽高一起变化，筹码只在每位闲家与庄家之间移动。
function transfers({ mine, others }) {
  const flights = [];
  for (const seat of others) {
    if (!mine.banker && !seat.banker) continue;
    const net = mine.banker ? -seat.net : mine.net;
    const group = chipsFor(Math.abs(net));
    if (!group) continue;
    const peer = [seat.x + "%", `calc(${seat.y}% + var(--fan-y))`];
    const self = ["50%", "calc(97% - var(--hero) * .68)"];
    const [[x, y], [toX, toY]] = net > 0 ? [peer, self] : [self, peer];
    flights.push({
      seat: seat.i, group,
      style: `--from-x:${x};--from-y:${y};--to-x:${toX};--to-y:${toY};--bend:${seat.x < 50 ? -1 : 1};`,
    });
  }
  return flights;
}

// 普通牌没有遮罩。单次结算只启动一条时间线，同版本同步不重播。
const comparisonMethods = {
  compareHands(patch, finish) {
    const { mine, summary, players, others } = patch;
    if (!this.data.motion || this.data.motionClass || !players.every((p) => p.seen)) return;
    const run = (this._comparison = { timers: [], finish });
    const at = (delay, fn) => {
      const timer = setTimeout(() => {
        if (this._comparison === run && this.live()) fn();
      }, delay);
      run.timers.push(timer);
    };
    const paidAt = mine.banker ? 1100 : summary.tie ? 1005 : 444;
    const duration = mine.banker ? 2400 : summary.tie ? 1800 : 1200;
    // 积分赛中上一帧是可用余额（含预留扣减），不能直接用结算余额减去净分。
    const from = this.data.players.map((p) => Number(p.totalText));
    const balances = (t) => players.map((p) => {
      const end = Number(p.totalText);
      const n = Math.round(from[p.i] + (end - from[p.i]) * t);
      return this.room.match ? String(n) : signed(n);
    });
    patch.compare = {
      judged: 0,
      verdict: false,
      paying: false,
      rolling: false,
      net: "",
      totals: balances(0),
      flights: transfers(patch),
    };
    if (mine.banker) {
      others.forEach((_, i) => {
        at(110 + Math.floor((950 * i) / others.length), () => {
          this.setData({ "compare.judged": i + 1 });
          if (i % 2 === 0) this.audio?.effect?.("flip", 0, 0.23);
        });
      });
    } else {
      at(summary.tie ? 625 : 250, () => this.setData({ "compare.verdict": true }));
    }
    at(paidAt, () => {
      this.setData({ "compare.paying": true });
      this.audio?.effect?.("collect", 0, 0.42);
    });
    for (let i = 1; i <= 7; i++) {
      at(paidAt + 424 + i * 34, () => {
        if (i === 1 && mine.net > 0) this.audio?.effect?.("win", 0, 0.38);
        const t = 1 - (1 - i / 7) ** 2;
        this.setData({
          "compare.rolling": true,
          "compare.net": signed(Math.sign(mine.net) * Math.ceil(Math.abs(mine.net) * t)),
          "compare.totals": balances(t),
        });
      });
    }
    at(duration, () => {
      this.skipCompare();
      if (!finish) this.handoffDealer();
    });
  },
  handoffDealer() {
    const { done, canNext, nextDealer, motion, motionClass, poll, me, banker } = this.data;
    if (!done || !canNext || !nextDealer || nextDealer.stayed || !motion || motionClass || poll) return;
    // 复用发牌时测量的头像位置，坐标始终相对牌桌。自己坐庄时使用底栏头像。
    const [board, seats, , , portraits, self] = this._sgBoxes || [];
    if (!board || !seats || !portraits) return;
    const portrait = (i) => i === me ? self : portraits[seats.findIndex((s) => +s.dataset.seat === i)];
    const from = portrait(banker.i);
    const to = portrait(this.room.hand.sangong.nextDealer);
    if (!from?.width || !to?.width) return;
    const x = (box) => box.left + box.width / 2 - board.left;
    const y = (box) => box.top + box.height / 4 - board.top;
    this.setData({
      dealerFlight: `left:${x(from)}px;top:${y(from)}px;` +
        `--dx:${x(to) - x(from)}px;--dy:${y(to) - y(from)}px;`,
    });
  },
  skipCompare() {
    const finish = this._comparison?.finish;
    this.clearCompare();
    finish?.();
  },
  clearCompare() {
    if (!this._comparison) return;
    for (const timer of this._comparison.timers) clearTimeout(timer);
    this._comparison = null;
    this.setData({ compare: null });
  },
};

module.exports = { describe, summaryFor, comparisonMethods };
