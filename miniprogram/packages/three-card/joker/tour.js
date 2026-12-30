// 第二版巡演。每轮重新洗牌，商店随机序列独立；好友对战由服务端按相同种子复算。
const { SUITS, DECK, shuffled, selection, draw, move, validIndex } = require('./cards');

const HANDS = [
  ['高牌', 5, 1, '只计点数最高的一张'],
  ['一对', 10, 2, '两张点数相同'],
  ['两对', 20, 2, '两组不同的对子'],
  ['三条', 30, 3, '三张点数相同'],
  ['顺子', 30, 4, '五张连号，A 可接 2 或 K'],
  ['同花', 35, 4, '五张同花色'],
  ['葫芦', 40, 4, '三条加一对'],
  ['四条', 60, 7, '四张点数相同'],
  ['同花顺', 100, 8, '同花色的五张连号'],
].map(([name, base, mult, desc]) => ({ name, base, mult, desc }));
const JOKERS = [
  ['drum', '鼓点', 2, '倍率 +2', '每次出牌，倍率 +2'],
  ['echo', '叠影', 3, '两对 +5', '打出两对时，倍率 +5'],
  ['crown', '王冠', 4, '红牌 +10', '每张红色计分牌，筹码 +10'],
  ['lantern', '提灯', 5, '花牌 +4', '每张计分的 J、Q、K，倍率 +4'],
  ['flower', '花匠', 4, '弃牌 +15', '每剩一次弃牌，筹码 +15'],
  ['magpie', '喜鹊', 6, '重现 ×2', '本轮已打过相同牌型时，倍率 ×2'],
  ['rocket', '火箭', 5, '末手 ×3', '本轮最后一次出牌，倍率 ×3'],
  ['moon', '月牙', 5, '黑牌 ×2', '计分牌均为黑色时，倍率 ×2'],
  ['surf', '浪花', 3, '全部计分', '选中的散牌也计入点数并触发加成', 'flower'],
  ['reef', '珊瑚', 5, '顺子 ×3', '顺子或同花顺的倍率 ×3', 'lantern'],
  ['dive', '下潜', 4, '余牌 +1', '牌堆每剩一张牌，筹码 +1', 'magpie'],
  ['anchor', '船锚', 5, '少牌 +12', '只出一张或两张牌时，倍率 +12', 'moon'],
  ['tide', '潮汐', 6, '每手 +2', '本轮每出一手牌，倍率加成累积 +2，含本手', 'echo'],
  ['boat', '帆船', 5, '同花 ×3', '同花或同花顺的倍率 ×3', 'rocket'],
  ['star', '海星', 7, '五星 ×2', '打出五张牌时，倍率 ×2', 'crown'],
  ['ray', '流光', 6, '伙伴 +2', '每位在场伙伴提供 +2 倍率，包括自己', 'drum'],
  ['shell', '海贝', 5, '偶数 +3', '每张计分的 2、4、6、8、10，倍率 +3', 'flower'],
  ['coral', '红礁', 6, '异色 ×2', '计分牌同时有红色和黑色时，倍率 ×2', 'lantern'],
  ['sail', '领航', 5, '四张成型', '四张牌就能组成顺子、同花或同花顺', 'magpie'],
  ['whale', '鲸歌', 8, '跟随右侧', '复制右侧紧邻伙伴的计分效果，不能复制成型规则', 'moon'],
].map(([id, name, cost, tip, desc, art]) => ({
  id,
  name,
  cost,
  tip,
  desc,
  art: art || id,
  sell: Math.max(1, Math.floor(cost / 2)),
}));
const ROUTE = [300, 600, 1000, 1300, 2000, 3000, 4200, 5600, 8000];
const BOSSES = ['暗流 · 本轮只有 2 次弃牌', '逆流 · 红桃不计点数', '深潜 · 重复牌型不得分'];
function targets(level) {
  return level === 'practice' ? ROUTE.slice(0, 3) : [1000, 3000, 8000];
}
function deal(s, n) {
  const act = Math.floor(n / 3) + 1,
    round = (n % 3) + 1,
    boss = round === 3 ? BOSSES[act - 1] : '';
  const pile = shuffled(DECK, s.seed + '/table/' + n);
  return {
    ...s,
    n,
    act,
    round,
    boss,
    target: ROUTE[n],
    hand: pile.slice(0, 8),
    deck: pile.slice(8),
    plays: 4,
    swaps: n === 2 ? 2 : 4,
    score: 0,
    phase: 'play',
    last: null,
    used: [],
    offers: [],
    pack: null,
    fee: 2,
    refreshes: 0,
    bounty: round + 2,
    interest: 0,
    reward: 0,
  };
}
function create(seed = Date.now(), difficulty = 'practice') {
  return deal(
    {
      rules: 2,
      seed,
      difficulty,
      length: difficulty === 'practice' ? 1 : 3,
      total: 0,
      best: 0,
      coins: 4,
      jokers: JOKERS.slice(0, 2),
    },
    0,
  );
}
function classify(cards, short) {
  const sorted = cards.slice().sort((a, b) => b.value - a.value);
  const groups = [];
  for (const c of sorted) {
    const group = groups.find((g) => g[0].value === c.value);
    if (group) group.push(c);
    else groups.push([c]);
  }
  groups.sort((a, b) => b.length - a.length);
  const [a, b] = groups;
  let type = 0,
    counted = [sorted[0]];
  const flush = (cs) => cs.every((c) => c.suit === cs[0].suit);
  const straight = (cs) =>
    new Set(cs.map((c) => c.rank)).size === cs.length &&
    (cs[0].value - cs[cs.length - 1].value === cs.length - 1 ||
      (cs[0].value === 14 && cs[1].value === cs.length && cs[cs.length - 1].value === 2));
  if (a.length === 4) {
    type = 7;
    counted = a;
  } else if (a.length === 3 && b && b.length === 2) {
    type = 6;
    counted = sorted;
  } else if (a.length === 3) {
    type = 3;
    counted = a;
  } else if (a.length === 2 && b && b.length === 2) {
    type = 2;
    counted = [...a, ...b];
  } else if (a.length === 2) {
    type = 1;
    counted = a;
  }
  const check = (cs) => {
    const f = flush(cs),
      t = straight(cs);
    const val = f && t ? 8 : f ? 5 : t ? 4 : 0;
    if (val > type) {
      type = val;
      counted = cs;
    }
  };
  // 领航允许从五张中选出四张成型。同牌型先取点数较高的组合。
  if (cards.length === 5) check(sorted);
  if (short && sorted.length === 4) check(sorted);
  if (short && sorted.length === 5) for (let i = 4; i >= 0; i--) check(sorted.filter((_, k) => i !== k));
  return { ...HANDS[type], counted };
}
function scoreCards(s, cards) {
  const has = (id) => s.jokers.some((j) => j.id === id);
  const h = classify(cards, has('sail'));
  const included = has('surf') ? cards : h.counted;
  const pips = included.reduce((n, c) => n + (s.n === 5 && c.suit === '♥' ? 0 : c.pips), 0);
  const seen = s.used.includes(h.name);
  const blocked = s.n === 8 && seen;
  const steps = [];
  const red = included.filter((c) => c.red).length;
  let chips = h.base + pips,
    mult = h.mult;
  const startMult = mult;
  s.jokers.forEach((j, i) => {
    let add = 0,
      boost = 0,
      times = 1;
    const id = j.id === 'whale' ? (s.jokers[i + 1] || {}).id : j.id;
    switch (id) {
      case 'drum':
        boost = 2;
        break;
      case 'crown':
        add = 10 * red;
        break;
      case 'echo':
        if (h.name === '两对') boost = 5;
        break;
      case 'lantern':
        boost = 4 * included.filter((c) => c.value > 10 && c.value < 14).length;
        break;
      case 'flower':
        add = 15 * s.swaps;
        break;
      case 'magpie':
        if (seen) times = 2;
        break;
      case 'rocket':
        if (s.plays === 1) times = 3;
        break;
      case 'moon':
        if (!red) times = 2;
        break;
      case 'reef':
        if (h.name === '顺子' || h.name === '同花顺') times = 3;
        break;
      case 'dive':
        add = s.deck.length;
        break;
      case 'anchor':
        if (cards.length <= 2) boost = 12;
        break;
      case 'tide':
        boost = 2 * (s.used.length + 1);
        break;
      case 'boat':
        if (h.name.includes('同花')) times = 3;
        break;
      case 'star':
        if (cards.length === 5) times = 2;
        break;
      case 'ray':
        boost = s.jokers.length * 2;
        break;
      case 'shell':
        boost = included.filter((c) => c.value <= 10 && !(c.value % 2)).length * 3;
        break;
      case 'coral':
        if (red && red < included.length) times = 2;
        break;
    }
    if (add || boost || times !== 1) {
      chips += add;
      mult = (mult + boost) * times;
      steps.push({
        id: j.id,
        name: j.name,
        text: add ? '筹码 +' + add : boost ? '倍率 +' + boost : '倍率 ×' + times,
        score: chips * mult,
      });
    }
  });
  if (blocked) {
    mult = 0;
    steps.push({ id: 'deep', name: '深潜', text: '重复牌型 ×0', score: 0 });
  }
  return {
    ...h,
    startMult,
    pips,
    steps,
    chips,
    mult,
    blocked,
    cards,
    counted: included.map((c) => c.id),
    gain: chips * mult,
  };
}
function preview(s, ids) {
  const cards = selection(s, ids);
  return cards && scoreCards(s, cards);
}
function hint(s) {
  if (s.phase !== 'play') return [];
  let best = null;
  for (let mask = 1; mask < 1 << s.hand.length; mask++) {
    const cards = s.hand.filter((c, i) => mask & (1 << i));
    if (cards.length > 5) continue;
    const p = scoreCards(s, cards);
    if (!best || p.gain > best.gain || (p.gain === best.gain && cards.length < best.cards.length)) best = p;
  }
  return best ? best.cards.map((c) => c.id) : [];
}
function swap(s, ids) {
  if (!s.swaps || !selection(s, ids) || !s.deck.length) return s;
  return { ...s, ...draw(s, ids), swaps: s.swaps - 1, last: null };
}
function pool(s, skip = []) {
  return shuffled(
    JOKERS.filter((j) => !s.jokers.concat(skip).some((k) => k.id === j.id)),
    s.seed + '/store/' + s.n + '/' + s.refreshes,
  );
}
function play(state, ids) {
  const last = preview(state, ids);
  if (!last) return state;
  const s = {
    ...state,
    ...draw(state, ids),
    score: state.score + last.gain,
    total: state.total + last.gain,
    used: state.used.concat(last.name),
    best: Math.max(last.gain, state.best),
    last,
    plays: state.plays - 1,
  };
  if (s.score >= s.target) {
    s.phase = s.n + 1 === 3 * s.length ? 'won' : 'shop';
    s.interest = Math.min(5, Math.floor(s.coins / 5));
    s.reward = s.bounty + s.plays + s.interest;
    s.coins += s.reward;
    if (s.phase === 'shop') {
      const tier = [0, 1, 2, 1, 2, 0, 1, 2][s.n] || 0;
      const choices = pool(s);
      // 首店优先展示能强化红牌或花牌的伙伴。
      if (s.n === 0)
        choices.sort((a, b) => ['crown', 'lantern'].includes(b.id) - ['crown', 'lantern'].includes(a.id));
      s.offers = choices.slice(0, 2);
      s.pack = {
        name: ['双选包', '三选包', '豪华包'][tier],
        cost: 4 + 2 * tier,
        cards: choices.slice(2, 4 + tier),
        pick: tier === 2 ? 2 : 1,
        opened: false,
      };
    }
  } else if (!s.plays || !s.hand.length) s.phase = 'lost';
  return s;
}
function refresh(state) {
  if (state.phase !== 'shop' || state.coins < state.fee) return state;
  const s = { ...state, coins: state.coins - state.fee, fee: state.fee + 1, refreshes: state.refreshes + 1 };
  s.offers = pool(s, s.offers.concat(s.pack ? s.pack.cards : [])).slice(0, 2);
  return s;
}
function buy(s, id) {
  const card = s.offers.find((c) => c.id === id);
  if (s.phase !== 'shop' || !card || s.coins < card.cost || s.jokers.length >= 6) return s;
  return {
    ...s,
    coins: s.coins - card.cost,
    jokers: s.jokers.concat(card),
    offers: s.offers.filter((c) => c.id !== id),
  };
}
function sell(s, i) {
  if (s.phase !== 'shop' || !validIndex(s, i)) return s;
  return { ...s, coins: s.coins + s.jokers[i].sell, jokers: s.jokers.filter((_, k) => i !== k) };
}
function openPack(s) {
  if (s.phase !== 'shop' || s.jokers.length >= 6 || !s.pack || s.pack.opened || s.coins < s.pack.cost) return s;
  return { ...s, coins: s.coins - s.pack.cost, pack: { ...s.pack, opened: true } };
}
function pickPack(s, id) {
  if (s.phase !== 'shop' || !s.pack || !s.pack.opened || s.jokers.length >= 6) return s;
  const card = s.pack.cards.find((c) => c.id === id);
  if (!card) return s;
  return {
    ...s,
    jokers: s.jokers.concat(card),
    pack:
      s.pack.pick === 1
        ? null
        : { ...s.pack, pick: s.pack.pick - 1, cards: s.pack.cards.filter((c) => c.id !== id) },
  };
}
function next(s) {
  return s.phase === 'shop' && !s.pack?.opened ? deal(s, s.n + 1) : s;
}
function nextTarget(s) {
  return ROUTE[s.n + 1] || 0;
}
function nextBoss(s) {
  return s.round === 2 ? BOSSES[s.act - 1] : '';
}
module.exports = {
  SUITS,
  JOKERS,
  HANDS,
  targets,
  create,
  preview,
  hint,
  play,
  swap,
  buy,
  refresh,
  move,
  next,
  sell,
  openPack,
  pickPack,
  nextBoss,
  nextTarget,
};
