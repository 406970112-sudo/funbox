const { chipFace } = require("./chips");

// 一笔喜钱对应一段完整的动画。时间单位为 ms，和 bonus.wxss 的亮牌、落筹帧对齐。
const tiers = {
  顺金: { tier: "run", duration: 2400, hit: 580, arrival: 1280 },
  豹子: { tier: "trips", duration: 2850, hit: 805, arrival: 1520 },
  AAA: { tier: "aces", duration: 3500, hit: 975, arrival: 1760 },
};

// 舞台中心位于屏幕 (50vw, 47vh)，座位在顶栏和操作区之间的牌桌内。
function origin(hand, seat) {
  const p = hand.others.find((other) => other.i === seat);
  if (!p) return { x: "-41vw", y: "calc(39vh - env(safe-area-inset-bottom))" };
  return { x: p.x - 50 + "vw", y: (-33 + p.y * 0.71).toFixed(2) + "vh" };
}

// 固定轨迹让重放和不同客户端的亮牌帧一致。粒子仅由 WXSS 驱动。
function sparks(count) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * 137.5 * Math.PI) / 180;
    const x = (Math.cos(angle) * (36 + (i * 7) % 24)).toFixed(1);
    const y = (Math.sin(angle) * (45 + (i * 13) % 38)).toFixed(1);
    return {
      i, gold: i % 3 !== 0,
      style: `--x:${x};--y:${y};--delay:${(i * 179) % 950}ms;--spin:${(i * 71) % 360}deg;`,
    };
  });
}

function bonusEffect(hand, event) {
  const spec = tiers[event.bonus];
  const count = hand.players.length - 1;
  if (!hand.ended || !spec?.tier || count < 1 || !(event.amount > 0)) return null;

  // 以该笔公开流水为准。多人同时得喜时，玩家的净喜钱还扣除了给其他人的份额。
  const each = event.amount / count;
  const target = origin(hand, event.seat);
  const mine = hand.mine.i === event.seat;
  const handY = mine ? "calc(24vh - env(safe-area-inset-bottom))" : "calc(" + target.y + " + 12vh)";
  const style = `--hit:${spec.hit}ms;--arrive:${spec.arrival}ms;--length:${spec.duration}ms;` +
    `--tx:${target.x};--ty:${target.y};--hand-x:${mine ? "0vw" : target.x};--hand-y:${handY};`;
  const flights = [];
  for (let seat = 0; seat < hand.players.length; seat++) {
    if (seat === event.seat) continue;
    const value = event.payments ? event.payments[seat] : each;
    if (!value) continue;
    const from = origin(hand, seat);
    const i = flights.length;
    const side = i % 2 ? 1 : -1;
    const layer = Math.floor(i / 2);
    flights.push({
      seat,
      value,
      face: chipFace(value, i % 6),
      style: `--sx:${from.x};--sy:${from.y};--side:${side};--layer:${layer};--delay:${i * 26}ms;`,
    });
  }
  // 只在视图层滚动数字，最后一格保留服务端下发的半分和大额分数。
  const scores = Array.from({ length: 10 }, (_, i) => Math.floor(event.amount * (1 - (1 - i / 10) ** 3)));
  scores.push(event.amount);
  const player = hand.players[event.seat];
  const cards = player.kind && player.cards?.every(card => card.face) && player.cards.length === 3
    ? player.cards : [0, 1, 2].map(i => ({ i, face: false }));
  const particles = sparks(spec.tier === "run" ? 15 : spec.tier === "trips" ? 24 : 36);
  return { ...spec, style, flights, scores, each, count, cards, sparks: particles, varied: !!event.payments };
}

module.exports = { bonusEffect };
