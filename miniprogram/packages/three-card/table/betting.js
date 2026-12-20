// The room stores a blind price, even when a seen player raises.
const betRules = [
  {
    id: "classic", label: "经典双倍",
    hint: "闷牌可加半分，看牌跟注是闷牌的 2 倍",
    description: "闷牌从 1 分起，可加半分。看牌按闷牌的 2 倍跟注，按整数加注。封顶 16 分时，闷牌最多 8 分，看牌最多 16 分。",
  },
  {
    id: "tiered", label: "档位跟注",
    hint: "闷牌只用整数，闷 1、2、3 分对应看 2、5、8 分",
    description: "闷牌只能用整数，看牌只能选对应档位。闷 1、2、3、4 分，分别对应看 2、5、8、10 分。双方都可以跨档加注。闷牌每增加 4 分，看牌就增加 10 分。例如闷 18 分，看牌跟 45 分。",
  },
];

// Missing on rooms created before the two rules were introduced.
const ruleFor = id => betRules.find(rule => rule.id === id) || betRules[0];
const offsets = [0, 2, 5, 8];
const seenPrice = level => Math.floor(level / 4) * 10 + offsets[level % 4];

function betLimits(rule, cap) {
  if (rule !== "tiered") return { blindMax: cap / 2, seenMax: cap };
  const blindMax = Math.floor(cap / 10) * 4 + offsets.filter(n => n <= cap % 10).length - 1;
  return { blindMax, seenMax: seenPrice(blindMax) };
}

function betView(rule, cap, level, seen) {
  const tiered = rule === "tiered";
  const { blindMax, seenMax } = betLimits(rule, cap);
  const seenCost = tiered ? seenPrice(level) : level * 2;
  const cost = seen ? seenCost : level;
  const max = seen ? seenMax : blindMax;
  const raises = [];
  if (tiered) {
    for (let n = level + 1; n <= blindMax; n++) raises.push(seen ? seenPrice(n) : n);
  } else {
    for (let v = Math.floor(cost) + 1; v < max && raises.length < 10; v++) raises.push(v);
    if (max > cost) raises.push(max);
  }
  return { tiered, blindMax, seenMax, cost, max, seenCost, raises, capped: level === blindMax };
}

function validRaise(hand, price) {
  if (!hand || !(price > hand.cost && price <= hand.max)) return false;
  if (hand.tiered) return hand.raises.includes(price);
  return Number.isInteger(price * (hand.mine.seen ? 1 : 2));
}

function raiseSelection(hand, price) {
  if (!validRaise(hand, price)) return { price: 0 };
  if (!hand.tiered) return { price };
  const nextBlind = hand.level + 1 + hand.raises.indexOf(price);
  return { price, nextBlind, nextSeen: seenPrice(nextBlind) };
}

module.exports = { betRules, ruleFor, betLimits, betView, validRaise, raiseSelection };
