const { chipsFor } = require("./chips");

// 与炸金花 bonus.wxss 的翻牌、滚分、落筹帧对齐。普通牌只保留翻面。
const levels = [
  { fx: "", label: "", tier: "run", duration: 2010, hit: 535, arrival: 1120, sparks: 0 },
  { fx: "nine", label: "九点", tier: "run", duration: 2400, hit: 580, arrival: 1280, sparks: 14 },
  { fx: "mixed", label: "混三公", tier: "run", duration: 2520, hit: 660, arrival: 1330, sparks: 17 },
  { fx: "small", label: "小三公", tier: "trips", duration: 2680, hit: 760, arrival: 1460, sparks: 19 },
  { fx: "big", label: "大三公", tier: "trips", duration: 2850, hit: 805, arrival: 1520, sparks: 24 },
  { fx: "boom", label: "至尊三公", tier: "aces", duration: 3500, hit: 975, arrival: 1760, sparks: 36 },
];

function visible(row) {
  return (
    row?.seen !== false && row?.cards?.length === 3 && row.cards.every((c) => c?.face && c.rank && c.suit)
  );
}

function portrait(row) {
  const { id, i, name, image, photo, avatarUrl, presetKey, fallbackImage } = row;
  return { id, i, name, image, photo, avatarUrl, presetKey, fallbackImage };
}

function publicCards(row) {
  return row.cards.map(({ rank, suit, red }, i) => ({ i, rank, suit, red, face: true }));
}

function shorten(name, limit) {
  const chars = Array.from(name);
  return chars.length > limit ? chars.slice(0, limit - 1).join("") + "…" : name;
}

// others 已按当前观看者的位置排座，不能用服务端座位号下标直接取屏幕坐标。
function origin(others, seat) {
  const p = others.find((player) => player.i === seat);
  if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    return { x: "-41vw", y: "calc(39vh - env(safe-area-inset-bottom))" };
  return { x: p.x - 50 + "vw", y: (-33 + p.y * 0.71).toFixed(2) + "vh" };
}

function sparks(count) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * 137.5 * Math.PI) / 180;
    const x = (Math.cos(angle) * (36 + ((i * 7) % 24))).toFixed(1);
    const y = (Math.sin(angle) * (45 + ((i * 13) % 38))).toFixed(1);
    return {
      i,
      gold: i % 3 !== 0,
      style: `--x:${x};--y:${y};--delay:${(i * 179) % 950}ms;--spin:${(i * 71) % 360}deg;`,
    };
  });
}

const signed = (n) => (n > 0 ? "+" + n : String(n));

function rollingScores(net, score) {
  if (!score) return [];
  const scores = Array.from({ length: 10 }, (_, i) =>
    signed(Math.sign(net) * Math.floor(Math.abs(net) * (1 - (1 - i / 10) ** 3))),
  );
  scores.push(score);
  return scores;
}

// 闲家只收庄家的分。庄家全赢才把各闲家的整组筹码全部收回。
// 回看庄家有输有赢的牌局，只展示实际净得，不把其它闲家的收益也计入。
function transfers(leader, players, net) {
  if (!Number.isSafeInteger(net) || net <= 0) return [];
  if (!leader.banker) {
    const dealer = players.find((p) => p.banker);
    return dealer ? [{ seat: dealer.i, value: net }] : [];
  }
  const receipts = players.filter((p) => !p.banker && p.net < 0).map((p) => ({ seat: p.i, value: -p.net }));
  return receipts.reduce((n, r) => n + r.value, 0) === net ? receipts : [{ seat: -1, value: net }];
}

function payoutFlights(leader, net, players, others, stakes) {
  const flights = transfers(leader, players, net).map(({ seat, value }, index) => {
    const marker = stakes.find((p) => p.seat === seat);
    let from = seat < 0 ? { x: "0px", y: "0px" } : origin(others, seat);
    if (Number.isFinite(marker?.x) && Number.isFinite(marker?.y)) {
      from = { x: `calc(${marker.x}px - 50vw)`, y: `calc(${marker.y}px - var(--sg-stage-y))` };
    }
    return {
      seat,
      value,
      group: marker?.amount === value ? marker.group : chipsFor(value),
      style: `--sx:${from.x};--sy:${from.y};--delay:${index * 26}ms;`,
    };
  });
  // 按每笔筹码组实际宽高排在净分两侧，最多七笔；缩放时保留组内的面值与排列。
  for (const side of [-1, 1]) {
    const lane = flights.filter((_, i) => (i % 2 ? 1 : -1) === side);
    if (!lane.length) continue;
    const widths = lane.map(({ group }) => (group.pieces.length === 1 ? 11 : lane.length === 1 ? 21 : 17.5));
    const gap = 1.1;
    const height = widths.reduce((total, w, i) => total + w * lane[i].group.ratio, 0);
    const gaps = (lane.length - 1) * gap;
    const scale = Math.min(1, (30.3 - gaps) / height);
    let y = 30 - (height * scale + gaps) / 2;
    lane.forEach((flight, i) => {
      const w = widths[i] * scale;
      const h = w * flight.group.ratio;
      const x = side * (lane.length === 1 ? 33.7 : 36 - (i % 2 ? 2 : 0));
      flight.style += `--side:${side};--fxw:${w.toFixed(3)};--fxy:${(y + h / 2).toFixed(3)};--fxx:${x};`;
      y += h + gap;
    });
  }
  return flights;
}

function revealPlan({
  leader,
  mine,
  me,
  peers = [],
  players = [],
  others = [],
  stakes = [],
  replay = false,
  quiet = false,
  celebrate = true,
  elapsed = 0,
}) {
  if (!visible(leader)) return null;
  const level = Math.max(
    0,
    levels.findIndex((s) => s.fx === leader.fx),
  );
  const spec = levels[level];
  // 原牌组的动画从第一次亮牌起算，新增的分数与筹码从结算到达时起算。
  const advance = Math.min(elapsed, spec.hit - 110);
  const duration = quiet ? Math.max(1650, spec.duration - 850) : spec.duration - advance;
  const receipt = elapsed
    ? `--hit:${spec.hit - advance}ms;--arrive:${spec.arrival - advance}ms;--length:${duration}ms;`
    : "";
  const own = leader.i === me;
  const target = origin(others, leader.i);
  const handY = own ? "calc(24vh - env(safe-area-inset-bottom))" : "calc(" + target.y + " + 12vh)";
  const style =
    `--hit:${spec.hit}ms;--arrive:${spec.arrival}ms;--length:${duration + elapsed}ms;` +
    `--tx:${target.x};--ty:${target.y};--hand-x:${own ? "0vw" : target.x};--hand-y:${handY};`;
  // 未结算时视图模型的 net 为 0，netText 为空，不能在此期间显示“打平”或推算输赢。
  const score = leader.netText ?? (Number.isFinite(leader.net) ? signed(leader.net) : "");
  const net = Number(score);
  const decorate = !!(spec.fx && !quiet && celebrate);
  return {
    level,
    duration,
    hit: spec.hit,
    arrival: spec.arrival - advance,
    quiet,
    replay,
    person: portrait(leader),
    owner: leader.name + (own ? "（我）" : ""),
    fx: spec.fx,
    label: spec.label || leader.kind,
    detail: spec.fx === "boom" ? "全场最大" : spec.fx === "nine" && leader.kind !== "9点" ? leader.kind : "",
    score,
    amount: Math.abs(net),
    loss: net < 0,
    netName: own ? "我的净分" : shorten(leader.name, leader.mult > 1 ? 3 : 6) + "的净分",
    multiplier:
      score && leader.mult > 1 ? (leader.banker ? "" : leader.wager + " 分 × ") + leader.mult + " 倍" : "",
    cards: publicCards(leader),
    mine:
      !own && visible(mine)
        ? { cards: publicCards(mine), kind: mine.kind, netText: mine.netText || "" }
        : null,
    peers: peers
      .filter((p) => p.i !== me && p.i !== leader.i && p.fx && visible(p))
      .map((p, i) => ({
        ...portrait(p),
        kind: p.kind,
        delay: "--order:" + i,
        shortName: shorten(p.name, 5),
      })),
    flare: {
      tier: spec.tier,
      style,
      receipt,
      decorate,
      scores: rollingScores(net, score),
      strikes: spec.fx === "big" ? [0, 1, 2] : [0, 2],
      sparks: decorate ? sparks(spec.sparks) : [],
      flights: decorate ? payoutFlights(leader, net, players, others, replay ? [] : stakes) : [],
    },
  };
}

module.exports = { revealPlan };
