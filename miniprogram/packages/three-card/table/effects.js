const { nextSeat } = require("./view");
const { isPayment, pile } = require("./chips");

// Everything below is derived from the public hand ledger. Coordinates are
// board percentages; --u, --fan-y and --hero are resolved by WXSS on each phone.
const units = (n) => "var(--u) * " + n.toFixed(3);
const coordinate = (base, delta) => "calc(" + base + " + " + units(delta) + ")";
const at = (x, y) => "left:" + x + ";top:" + y + ";";
const potPoint = (chip) => [coordinate("50%", chip.x), coordinate("var(--pool-y)", chip.y)];
const dealStep = (n) => (n < 5 ? 145 : n <= 6 ? 118 : 97);
const dealDelay = (n, j) => 210 + j * dealStep(n);
const dealDuration = (n) => 940 + (3 * n - 1) * dealStep(n);
const chipLanding = 580;

function position(hand, i, portrait = false) {
  const p = hand.others.find((p) => p.i === i);
  if (!p) return ["50%", "calc(97% - var(--hero) * 0.68)"];
  return [p.x + "%", "calc(" + p.y + "% + " + (portrait ? "var(--size) * 0.5" : "var(--fan-y)") + ")"];
}

function path(from, to, delay, duration, extra = "") {
  const origin = `--sx:${from[0]};--sy:${from[1]};`;
  const destination = `--tx:${to[0]};--ty:${to[1]};`;
  return origin + destination + `--wait:${delay}ms;--flight:${duration}ms;` + extra;
}

function deal(hand, fx) {
  const n = hand.players.length;
  const dealer = hand.dealer;
  const p = hand.others.find((p) => p.i === dealer);
  const source = p ? [p.x + (50 - p.x) * 0.29 + "%", "calc(" + p.y + "% + var(--fan-y))"] : ["50%", "78%"];
  fx.deck = at(...source);
  fx.dealerName = hand.players[dealer].name;
  let seat = dealer;
  for (let j = 0; j < n * 3; j++) {
    seat = nextSeat(seat, n);
    const mine = seat === hand.mine.i,
      slot = Math.floor(j / n) - 1;
    const [x, y] = position(hand, seat);
    const width = mine ? "var(--hero)" : "var(--mini)";
    const to = [
      "calc(" + x + " + " + width + " * " + slot * (mine ? 0.86 : 0.74) + ")",
      slot ? "calc(" + y + " + " + width + " * 0.095)" : y,
    ];
    fx.cards.push({
      seat,
      slot,
      style: path(
        source,
        to,
        dealDelay(n, j),
        390,
        "--end:" + width + ";--angle:" + slot * 15 + "deg;z-index:" + (slot ? 1 : 2) + ";",
      ),
    });
  }
}

function pay(hand, notice, fx) {
  fx.before = Math.max(0, notice.pot - notice.amount);
  const from = position(hand, notice.seat, true);
  const targets = fx.chips.filter((chip) => chip.event === notice.index);
  const n = targets.length;
  if (!n) return;
  const order = targets.slice().sort((a, b) => a.x - b.x);
  const step = Math.min(85, 340 / Math.max(1, n - 1));
  const spread = Math.min(4.8, 24 / Math.max(1, n - 1));
  const lift = fx.hitCap ? 17 : notice.kind === "raise" ? 13 : 7;
  targets.forEach((chip, i) => {
    const side = (order.indexOf(chip) - (n - 1) / 2) * spread;
    const spin = (i % 2 ? -1 : 1) * (11 + (i % 4) * 3);
    const arc = `--lift:${lift};--side:${side};--spin:${spin}deg;--tilt:${chip.tilt}deg;--diameter:${chip.size};`;
    fx.flights.push({
      face: chip.face,
      value: chip.value,
      style: path(from, potPoint(chip), 80 + i * step, 500, arc),
    });
    chip.arrive = true;
    chip.style += "--land:" + (chipLanding + i * step) + "ms;";
  });
  fx.hit = chipLanding + (n - 1) * step;
}

function collect(hand, fx) {
  const winners = hand.winners.map((i) => hand.players[i]);
  fx.winner = winners.map((p) => p.name).join("、");
  // Divide the outbound trails by the actual shares, retaining the server's
  // seat order (also used for split-pot remainders and the next dealer).
  const pieces = fx.chips.slice().sort((a, b) => b.k - a.k);
  const n = Math.min(24, pieces.length);
  if (!n || !winners.length) return;
  let owner = 0,
    boundary = winners[0].share;
  for (let i = 0; i < n; i++) {
    while (owner < winners.length - 1 && (i * fx.total) / n >= boundary) boundary += winners[++owner].share;
    const chip = pieces[Math.floor((i * pieces.length) / n)];
    const seat = winners[owner].i;
    fx.flights.push({
      seat,
      face: chip.face,
      value: chip.value,
      style: path(potPoint(chip), position(hand, seat, true), 70 + (i * 420) / n, 510, `--diameter:${chip.size};`),
    });
  }
  pieces.forEach(
    (piece, i) => (piece.style += "--leave:" + (70 + (Math.floor((i * n) / pieces.length) * 420) / n) + "ms;"),
  );
}

// The latest snapshot drives controls and deadlines. Unwind later payments for
// the displayed balances so the result can't give away a pending showdown.
function seatFrame(hand, events, end, finished, reveal) {
  const seats = hand.players.map((p) => {
    // 出局者先收牌，局末仅亮出服务端向当前玩家返回的手牌。
    const hideHand = !!p.out && (hand.autoShow || !(reveal && p.kind));
    return {
      balance: p.balance - (hand.ended && !finished ? p.share + p.bonus : 0),
      paid: p.paid,
      hideHand,
      status: reveal && !hideHand && !hand.rematch ? "" : p.status,
      seen: p.seen,
    };
  });
  for (let i = events.length - 1; i > end; i--) {
    const e = events[i],
      seat = seats[e.seat];
    if (!seat) continue;
    if (isPayment(e.kind)) {
      seat.balance += e.amount;
      seat.paid -= e.amount;
      seat.status = "";
    }
  }
  return seats;
}

function boardEffect(hand, events, notice, reduced) {
  const end = notice ? notice.index : events.length - 1;
  const total = notice?.pot ?? hand.pot;
  const kind = notice?.kind || "";
  const finished = hand.ended && (!notice || kind === "bonus" || (kind === "pot" && reduced));
  const opening = kind === "autoShow";
  const comparing = kind === "reveal";
  const reveal = finished || comparing || kind === "pot";
  const seats = seatFrame(hand, events, end, finished, reveal);
  const actorCap = seats[notice?.seat]?.seen ? hand.seenMax : hand.blindMax;
  const hitCap = !reduced && kind === "raise" && !!notice?.amount && actorCap > 0 && notice.amount >= actorCap;
  const winnerSeats = {};
  if (!reduced && kind === "pot") {
    for (const seat of hand.winners) winnerSeats[seat] = true;
  }
  const fx = {
    total,
    chips: finished ? [] : pile(total, events, end),
    cards: [],
    flights: [],
    seats,
    opening,
    comparing,
    reveal,
    kind: reduced ? "" : kind,
    hitCap,
    winnerSeats,
    finished,
    winner: finished ? hand.result.winner : "",
    lag: notice?.elapsed || 0,
    pace: notice?.pace || 1,
    hit: 0,
  };
  if (!notice || reduced || opening || comparing) return fx;
  const i = notice.foldSeat >= 0 ? notice.foldSeat : notice.seat;
  const mine = i === hand.mine.i;
  const point = position(hand, i);
  fx.label = at(point[0], mine ? "calc(97% - var(--hero) * 1.63)" : point[1]);
  if (kind === "deal") deal(hand, fx);
  if (notice.paid) pay(hand, notice, fx);
  if (kind === "pot") collect(hand, fx);
  if (notice.foldSeat >= 0) {
    fx.foldSeat = i;
    const x = parseFloat(point[0]) > 50 ? "65%" : "35%";
    for (let k = -1; k <= 1; k++) {
      const width = mine ? "var(--hero)" : "var(--mini)";
      const from = ["calc(" + point[0] + " + " + width + " * " + k * (mine ? 0.86 : 0.74) + ")", point[1]];
      fx.cards.push({
        seat: i,
        slot: k,
        style: path(
          from,
          [x, "58%"],
          (kind === "duel" ? 680 : 230) + k * 34,
          610,
          "--end:" + width + ";--angle:" + k * 15 + "deg;",
        ),
      });
    }
  }
  fx.cards.forEach((card, i) => (card.index = i));
  fx.flights.forEach((flight, i) => (flight.index = i));
  return fx;
}

module.exports = { boardEffect, dealDuration, dealDelay, chipLanding };
