// Each row in chips.png has six orientations of the same printed value.
const values = [100, 50, 20, 10, 5, 2, 1, 0.5];
const maxLayers = 18;
function chipFace(value, column) {
  const row = values.indexOf(value);
  return row < 0 ? "" : `left:${-100 * column}%;top:${-100 * row}%;`;
}
const layouts = [
  [[0, 2.7]],
  [[-4.6, -0.1], [5.3, 4.6]],
  [[0.1, -2.2], [-7.5, 4.4], [5.4, 5.2]],
  [[0, -3], [-10.4, 2.2], [10.8, 1.7], [0.8, 5.85]],
  [[-1.1, -1.65], [-11.9, 2.75], [10.8, -1.68], [0.7, 5.73], [13.5, 5.72]],
  [[-1.1, -1.65], [-11.4, 1.55], [10.8, -1.98], [0.4, 5.85], [13.05, 5.32], [-15.75, 6.15]],
  [[-0.65, -2.63], [-10.8, 0.02], [10.15, -2.55], [5.6, 6.43], [16.47, 4.6], [-16.53, 5.43], [-5.76, 6.18]],
  [[-4.65, -2.2], [-14.85, 0.68], [5.33, -2.65], [5.55, 6.37], [16.38, 5.7], [-16.57, 5.76], [-5.38, 6.03], [15.59, -3.36]],
];

function isPayment(kind) {
  return kind === "call" || kind === "raise" || kind === "startDuel";
}

// The height of a layer depends on its own index, never on how many chips
// landed after it. Taper the spacing near the top to clear the players' cards.
function elevation(layer, limit) {
  const regular = Math.floor(limit * 0.36);
  if (layer <= regular) return layer * 2.06;
  const remaining = limit - regular * 2.06;
  return limit - remaining * Math.exp((-2.06 * (layer - regular)) / remaining);
}

function stackLimit(slot, count) {
  if (slot === 0) return 13;
  if (slot === 7) return 5.35;
  if (slot < 3) return count === 8 ? 8.55 : 11.6;
  return count > 6 ? 6.25 : 6.95;
}

const offset = (n) => "calc(50% + var(--u) * " + n.toFixed(3) + ")";

function pile(pot, events, end) {
  const stacks = new Map();
  let serial = 0;
  function add(value, count, event) {
    if (!stacks.has(value)) stacks.set(value, []);
    const stack = stacks.get(value);
    // Preserve stable keys even when older layers are no longer drawn.
    const first = serial;
    serial += count;
    for (let k = Math.max(first, serial - maxLayers); k < serial; k++) {
      if (stack.length === maxLayers) stack.shift();
      stack.push({ k, event, value });
    }
  }

  function split(amount, event) {
    let units = Math.round(amount * 2);
    for (const value of values) {
      const count = Math.floor(units / (value * 2));
      if (count > 0) add(value, count, event);
      units -= count * value * 2;
      if (!units) break;
    }
  }

  // Keep one ante per player. A snapshot without the full ledger can also
  // contain an earlier balance, which must never join the current flight.
  let opening = pot;
  for (let i = 0; i <= end; i++) {
    if (isPayment(events[i].kind)) opening -= events[i].amount;
  }
  if (opening > 0 && opening <= 8 && Number.isInteger(opening)) add(1, opening, -1);
  else if (opening > 0) split(opening, -1);
  for (let i = 0; i <= end; i++) {
    if (isPayment(events[i].kind)) split(events[i].amount, i);
  }

  const order = [5, 10, 1, 20, 50];
  for (const value of stacks.keys()) {
    if (!order.includes(value)) order.push(value);
  }
  const count = stacks.size;
  const size = count === 8 ? 11.05 : count === 7 ? 11.94 : count === 6 ? 12.73 : 13.09;
  const chips = [];
  order.filter(value => stacks.has(value)).forEach((value, slot) => {
    const [x, y] = layouts[count - 1][slot];
    const edge = slot === 4 || slot === 5;
    const limit = stackLimit(slot, count);
    stacks.get(value).forEach((chip, layer) => {
      const k = chip.k;
      const column = (k * 5 + Math.floor(k / 3) + 1) % 6;
      const loose = edge && !layer;
      const z = 60 * Math.round((y + 10) * 10) + layer;
      chip.face = chipFace(value, column);
      chip.x = x + (layer ? (((k * 13 + 7) % 19) - 9) / 35 : 0);
      chip.y = y - elevation(layer, limit) - (edge ? 0.7 : 0);
      chip.tilt = loose ? (slot === 4 ? -16 : 8) : (((k * 11 + 2) % 7) - 3) * 0.45;
      chip.size = size;
      chip.group = layer ? "above" : "foot";
      chip.style = `left:${offset(chip.x)};top:${offset(chip.y)};z-index:${z};` +
        `--tilt:${chip.tilt}deg;--diameter:${size};--rest:${loose ? 1.095 : 1};`;
      chips.push(chip);
    });
  });
  return chips.sort((a, b) => a.k - b.k);
}

module.exports = { isPayment, pile, chipFace };
