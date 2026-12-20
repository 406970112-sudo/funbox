const { nextSeat } = require("./view");

// Everything below is derived from the public hand ledger. Coordinates are
// board percentages; --u, --fan-y and --hero are resolved by WXSS on each phone.
const columns = [
  [0, -0.45, 1, "red"],
  [-5.32, 3.74, 4, "blue"],
  [5.52, 4.12, 5, "gold"],
  [-14.25, 0.5, 2, "gold"],
  [14.12, 0.7, 3, "red"],
  [-0.3, 7.21, 8, "red"],
  [-10.6, 6.7, 6, "blue"],
  [10.6, 6.52, 7, "gold"],
];
const firstChips = [
  0, 1, 2, 0, 1, 0, 2, 0, 1, 2, 0, 1, 3, 4, 2, 3, 4, 1, 2, 3, 4, 0, 1, 3, 4, 2, 0, 3, 4, 1, 5, 6, 7, 5, 7, 6, 4, 5, 6,
  7, 3, 2, 5, 6, 7, 4, 5, 6, 7, 3, 5, 6, 7, 5, 6, 7,
];
const repeat = [0, 3, 4, 2, 1, 7, 6, 5];
const colors = { call: "blue", raise: "red", startDuel: "gold" };
const units = (n) => "var(--u) * " + n.toFixed(3);
const coordinate = (base, delta) => "calc(" + base + " + " + units(delta) + ")";
const at = (x, y) => "left:" + x + ";top:" + y + ";";
const potPoint = (chip) => [coordinate("50%", chip.x), coordinate("var(--pool-y)", chip.y)];
const dealStep = (n) => (n < 5 ? 145 : n <= 6 ? 118 : 97);
const dealDelay = (n, j) => 210 + j * dealStep(n);
const dealDuration = (n) => 940 + (3 * n - 1) * dealStep(n);
const chipLanding = 580;

function pile(pot, events, end) {
  // Keep at most 144 visible chips even with 999-point raises and
  // unlimited rounds. The full value, including a half-point, stays exact.
  const count = Math.ceil(pot),
    start = Math.max(0, count - 144);
  const stacks = columns.map(() => []);
  let cursor = end;
  for (let k = count - 1; k >= start; k--) {
    const col = k < firstChips.length ? firstChips[k] : repeat[(k - firstChips.length) % 8];
    while (cursor >= 0) {
      const e = events[cursor];
      if (colors[e.kind] && e.pot > k && e.amount > 0 && e.pot - e.amount < k + 1) break;
      cursor--;
    }
    const e = events[cursor];
    stacks[col].push({ k, color: e ? colors[e.kind] : columns[col][3] });
  }
  const chips = [];
  const spread = 1 + 0.108 * (1 - Math.exp(-Math.max(0, count - 55) / 90));
  stacks.forEach((stack, col) => {
    const [x, y, z] = columns[col],
      levels = stack.length - 1;
    const height =
      levels <= 6 ? levels * 1.85 : 11.1 + (2.4 * (levels - 6)) / (levels - 3) + (2 * start) / (start + 500);
    stack.reverse().forEach((chip, row) => {
      const k = chip.k;
      chip.x = x * spread + (((k * 13 + 7) % 11) - 5) * 0.059;
      chip.y = y - row * (levels ? height / levels : 0);
      chip.half = k + 1 > pot;
      chip.style =
        at(coordinate("50%", chip.x), coordinate("50%", chip.y)) +
        "z-index:" +
        (32 * z + row) +
        ";--tilt:" +
        (((k * 7) % 9) - 4) +
        "deg;";
      chips.push(chip);
    });
  });
  return chips;
}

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
  const targets = fx.chips.filter((c) => c.k >= Math.floor(fx.before)).sort((a, b) => a.k - b.k);
  const n = Math.min(10, Math.ceil(notice.amount), targets.length);
  const step = Math.min(85, 340 / Math.max(1, n - 1));
  if (!targets.length || !n) return;
  const lift = fx.hitCap ? 17 : notice.kind === "raise" ? 13 : 7;
  for (let i = 0; i < n; i++) {
    const chip = targets[Math.floor(((i + 1) * targets.length) / n) - 1];
    fx.flights.push({
      color: colors[notice.kind],
      style: path(from, potPoint(chip), 80 + i * step, 500, "--lift:" + lift + ";"),
    });
  }
  targets.forEach((chip, i) => {
    const when = chipLanding + Math.floor((i * n) / targets.length) * step;
    chip.arrive = true;
    chip.style += "--land:" + when + "ms;";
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
      color: chip.color,
      style: path(potPoint(chip), position(hand, seat, true), 70 + (i * 420) / n, 510),
    });
  }
  pieces.forEach(
    (piece, i) => (piece.style += "--leave:" + (70 + (Math.floor((i * n) / pieces.length) * 420) / n) + "ms;"),
  );
}

// The latest snapshot drives controls and deadlines. Unwind later payments for
// the displayed balances so the result can't give away a pending showdown.
function seatFrame(hand, events, end, finished, reveal) {
  const seats = hand.players.map((p) => ({
    balance: p.balance - (hand.ended && !finished ? p.share + p.bonus : 0),
    paid: p.paid,
    status: reveal && !p.out && !hand.rematch ? "" : p.status,
    seen: p.seen,
  }));
  for (let i = events.length - 1; i > end; i--) {
    const e = events[i],
      seat = seats[e.seat];
    if (!seat) continue;
    if (e.kind === "look") {
      seat.seen = false;
      seat.status = "";
    }
    if (colors[e.kind]) {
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
  const reveal = finished || kind === "pot";
  const seats = seatFrame(hand, events, end, finished, reveal);
  const tableCap = hand.mine.seen ? hand.max : hand.max * 2;
  const actorCap = seats[notice?.seat]?.seen ? tableCap : tableCap * 0.5;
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
  if (!notice || reduced) return fx;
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
