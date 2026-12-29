// 巡演的全部局内状态均可直接存档。操作返回新状态，非法操作保持原对象。
const SUITS = ["♠", "♥", "♣", "♦"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const DECK = [];
SUITS.forEach((suit, i) => RANKS.forEach((rank, j) => {
  const value = j + 2;
  DECK.push({
    id: "SHCD"[i] + rank, suit, rank, value, red: i === 1 || i === 3,
    pips: value === 14 ? 11 : Math.min(value, 10),
  });
}));

const HANDS = [
  { name: "高牌", base: 6, desc: "只计点数最高的一张" },
  { name: "一对", base: 22, desc: "两张点数相同" },
  { name: "两对", base: 44, desc: "两组不同的对子" },
  { name: "三条", base: 58, desc: "三张点数相同" },
  { name: "顺子", base: 85, desc: "五张连号，A 可接 2 或 K" },
  { name: "同花", base: 96, desc: "五张同花色" },
  { name: "葫芦", base: 124, desc: "三条加一对" },
  { name: "四条", base: 152, desc: "四张点数相同" },
  { name: "同花顺", base: 220, desc: "同花色的五张连号" },
];
const JOKERS = [
  { id: "drum", name: "鼓点", desc: "每手 +18 分", cost: 3 },
  { id: "echo", name: "叠影", desc: "有相同点数 ×1.5", cost: 4 },
  { id: "lantern", name: "提灯", desc: "每盏新灯 +15 分", cost: 3 },
  { id: "magpie", name: "喜鹊", desc: "出 1～2 张牌 +30 分", cost: 3 },
  { id: "rocket", name: "火箭", desc: "本幕最后一次出牌 ×2", cost: 3 },
  { id: "flower", name: "花匠", desc: "四灯亮齐后每手 +28 分，含当手", cost: 4 },
  { id: "moon", name: "月牙", desc: "出的牌全为黑色 ×2", cost: 4 },
  { id: "crown", name: "王冠", desc: "含 J、Q、K 或 A 时 +25 分", cost: 4 },
];

// 分开洗牌与商店的种子。即使对手购买、刷新不同，下一幕仍从相同的牌组开场。
function shuffled(list, key) {
  let seed = 1;
  for (let i = 0; i < key.length; i++) seed = (seed * 131 + key.charCodeAt(i)) % 2147483647;
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    seed = ((seed || 1) * 48271) % 2147483647;
    const j = Math.floor(seed / 2147483647 * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function targets(difficulty) {
  return difficulty === "practice" ? [240, 330, 420] : [300, 420, 510];
}

function deal(state, act) {
  // 开幕确保可凑两对、四灯，方便首次上手。后续各幕保留一对起步。
  let deck;
  for (let i = 0; i < 100; i++) {
    deck = shuffled(DECK, state.seed + "/deck/" + act + "/" + i);
    const hand = deck.slice(0, 7);
    const pairs = new Set(hand.filter((c, j) => hand.some((h, k) => j < k && c.rank === h.rank)).map(c => c.rank));
    if (act > 1 ? pairs.size > 0 : pairs.size >= 2 && new Set(hand.map(c => c.suit)).size === 4) break;
  }
  const easy = state.difficulty === "practice";
  return {
    ...state, act, target: targets(state.difficulty)[act - 1], score: 0, phase: "play",
    hand: deck.slice(0, 7), deck: deck.slice(7), plays: easy ? 5 : 4, swaps: easy ? 3 : 2,
    lit: [], last: null, reward: 0, offers: [], refreshes: 0,
  };
}

function create(seed = Date.now(), difficulty = "standard") {
  return deal({ seed, difficulty, total: 0, best: 0, coins: 0, jokers: JOKERS.slice(0, 2) }, 1);
}

function classify(cards) {
  const groups = {};
  for (const c of cards) (groups[c.value] || (groups[c.value] = [])).push(c);
  const ranks = Object.keys(groups).map(Number).sort((a, b) => a - b);
  const same = n => ranks.filter(r => groups[r].length === n);
  const flush = cards.length === 5 && cards.every(c => c.suit === cards[0].suit);
  const straight = ranks.length === 5 && (ranks[4] - ranks[0] === 4 ||
    (ranks[4] === 14 && ranks[3] === 5));
  let type;
  let counted = cards;
  if (flush && straight) type = 8;
  else if (same(4).length) {
    type = 7;
    counted = groups[same(4)[0]];
  } else if (same(3).length && same(2).length) type = 6;
  else if (flush) type = 5;
  else if (straight) type = 4;
  else if (ranks.length < cards.length) {
    type = same(3).length ? 3 : same(2).length;
    counted = cards.filter(c => groups[c.value].length > 1);
  } else {
    type = 0;
    counted = groups[ranks[ranks.length - 1]];
  }
  const { name, base } = HANDS[type];
  return { name, base, counted: counted.map(c => c.id), pips: counted.reduce((n, c) => n + c.pips, 0) };
}

function selection(state, ids) {
  if (state.phase !== "play" || !Array.isArray(ids) || !ids.length || ids.length > 5) return null;
  const cards = state.hand.filter(c => ids.includes(c.id));
  return cards.length === ids.length ? cards : null;
}

function scoreCards(state, cards) {
  const hand = classify(cards);
  const fresh = SUITS.filter(s => !state.lit.includes(s) && cards.some(c => c.suit === s));
  const full = state.lit.length + fresh.length === 4;
  const bonus = full && fresh.length ? 80 : 0;
  const steps = [];
  let score = hand.base + hand.pips;
  for (const { id, name } of state.jokers) {
    let add = 0, multiply = 1;
    switch (id) {
      case "drum": add = 18; break;
      case "echo": if (new Set(cards.map(c => c.value)).size < cards.length) multiply = 1.5; break;
      case "lantern": add = fresh.length * 15; break;
      case "magpie": if (cards.length <= 2) add = 30; break;
      case "rocket": if (state.plays === 1) multiply = 2; break;
      case "flower": if (full) add = 28; break;
      case "moon": if (cards.every(c => !c.red)) multiply = 2; break;
      case "crown": if (cards.some(c => c.value >= 11)) add = 25; break;
    }
    if (!add && multiply === 1) continue;
    score = Math.floor((score + add) * multiply);
    steps.push({ id, name, text: add ? "+" + add : "×" + multiply, score });
  }
  return { ...hand, cards, fresh, bonus, steps, gain: score + bonus };
}

function preview(state, ids) {
  const cards = selection(state, ids);
  return cards && scoreCards(state, cards);
}

// 最多检查 119 个组合，同分时尽量多点灯、少用手牌。
function hint(state) {
  if (state.phase !== "play") return [];
  let best = null;
  for (let mask = 1; mask < (1 << state.hand.length); mask++) {
    const cards = state.hand.filter((_, i) => mask & (1 << i));
    if (cards.length > 5) continue;
    const p = scoreCards(state, cards);
    if (!best || p.gain > best.gain || (p.gain === best.gain && (p.fresh.length > best.fresh.length ||
      (p.fresh.length === best.fresh.length && cards.length < best.cards.length)))) best = p;
  }
  return best ? best.cards.map(c => c.id) : [];
}

function draw(state, ids) {
  return {
    hand: state.hand.filter(c => !ids.includes(c.id)).concat(state.deck.slice(0, ids.length)),
    deck: state.deck.slice(ids.length),
  };
}

function swap(state, ids) {
  if (!state.swaps || !selection(state, ids)) return state;
  return { ...state, ...draw(state, ids), swaps: state.swaps - 1, last: null };
}

function offersFor(state) {
  const pool = JOKERS.filter(j => !state.jokers.some(active => active.id === j.id));
  const order = shuffled(pool, state.seed + "/shop/" + state.act + "/" + state.refreshes);
  const seen = card => state.offers.some(o => o.id === card.id);
  return [...order.filter(c => !seen(c)), ...order.filter(seen)].slice(0, 3);
}

function play(state, ids) {
  const last = preview(state, ids);
  if (!last) return state;
  const s = {
    ...state, ...draw(state, ids), last, lit: state.lit.concat(last.fresh),
    score: state.score + last.gain, plays: state.plays - 1,
    best: Math.max(state.best, last.gain), total: state.total + last.gain,
  };
  if (s.score >= s.target) {
    s.phase = s.act === 3 ? "won" : "shop";
    if (s.phase === "shop") {
      s.reward = 4 + s.plays;
      s.coins += s.reward;
      s.offers = offersFor(s);
    }
  } else if (!s.plays) s.phase = "lost";
  return s;
}

function refresh(state) {
  if (state.phase !== "shop" || !state.coins) return state;
  const s = { ...state, coins: state.coins - 1, refreshes: state.refreshes + 1 };
  return { ...s, offers: offersFor(s) };
}

function validIndex(state, i) {
  return Number.isInteger(i) && i >= 0 && i < state.jokers.length;
}

function move(state, from, to) {
  if ((state.phase !== "play" && state.phase !== "shop") ||
      !validIndex(state, from) || !validIndex(state, to) || from === to) return state;
  const jokers = state.jokers.slice();
  jokers.splice(to, 0, jokers.splice(from, 1)[0]);
  return { ...state, jokers };
}

function buy(state, jokerId, replaceIndex) {
  const card = state.offers.find(o => o.id === jokerId);
  if (state.phase !== "shop" || !card || state.coins < card.cost) return state;
  const jokers = state.jokers.slice();
  if (jokers.length < 3) jokers.push(card);
  else if (validIndex(state, replaceIndex)) jokers[replaceIndex] = card;
  else return state;
  return { ...state, jokers, coins: state.coins - card.cost, offers: state.offers.filter(o => o.id !== jokerId) };
}

function next(state) {
  return state.phase === "shop" ? deal(state, state.act + 1) : state;
}

module.exports = { SUITS, JOKERS, HANDS, targets, create, preview, hint, play, swap, buy, refresh, move, next };
