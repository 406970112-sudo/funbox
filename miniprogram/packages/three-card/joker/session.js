const legacy = require('./engine');
const tour = require('./tour');
const { SUITS } = require('./cards');
const LEGACY_ACTS = ['初登舞台', '星光返场', '压轴好戏'];
const TIPS = ['每手 +18', '同点 ×1.5', '新灯 +15', '少牌 +30', '末手 ×2', '亮齐 +28', '全黑 ×2', '大牌 +25'];
const legacyRoster = legacy.JOKERS.map((j, i) => ({ ...j, tip: TIPS[i] }));
const ACTS = ['浅海剧场', '珊瑚剧场', '深海剧场'];
const roster = tour.JOKERS;
const rulesFor = (s) => (s?.rules === 2 ? tour : legacy);
const tourMode = (difficulty) => (difficulty === 'standard' ? '三幕' : '单幕');
const modeLabel = (s) =>
  s.rules === 2 ? tourMode(s.difficulty) : s.difficulty === 'standard' ? '标准' : '练习';

const effects = {
  drum: ['每次出牌', '倍率 +2'],
  echo: ['打出两对', '倍率 +5'],
  crown: ['每张红色计分牌', '筹码 +10'],
  lantern: ['计分的 J、Q、K', '每张倍率 +4'],
  flower: ['每剩 1 次弃牌', '筹码 +15'],
  magpie: ['本轮重复同一牌型', '倍率 ×2'],
  rocket: ['本轮最后一次出牌', '倍率 ×3'],
  moon: ['计分牌全为黑色', '倍率 ×2'],
  surf: ['选中的散牌', '也计分并触发加成'],
  reef: ['顺子或同花顺', '倍率 ×3'],
  dive: ['牌堆每剩 1 张牌', '筹码 +1'],
  anchor: ['只出 1 或 2 张牌', '倍率 +12'],
  tide: ['本轮每出 1 手牌', '累计倍率 +2'],
  boat: ['同花或同花顺', '倍率 ×3'],
  star: ['打出 5 张牌', '倍率 ×2'],
  ray: ['每位在场伙伴', '倍率 +2'],
  shell: ['计分的 2、4、6、8、10', '每张倍率 +3'],
  coral: ['计分牌有红有黑', '倍率 ×2'],
  sail: ['顺子、同花、同花顺', '只需 4 张即可成型'],
  whale: ['复制右侧伙伴', '只复制计分效果'],
};
function view(s, ids, sort) {
  const engine = rulesFor(s);
  const modern = engine === tour;
  const list = modern ? roster : legacyRoster;
  const hand = s.hand.slice();
  const center = (hand.length - 1) / 2;
  const rank = (a, b) => b.value - a.value;
  const suit = (a, b) => SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
  hand.sort((a, b) => (sort === 'suit' ? suit(a, b) || rank(a, b) : rank(a, b) || suit(a, b)));
  const peek = engine.preview(s, ids);
  const cards = hand.map((c, i) => ({
    ...c,
    selected: ids.includes(c.id),
    counted: !!peek && peek.counted.includes(c.id),
    offset: (i - center) * (i - center),
    angle: (i - center) * 2.3,
  }));
  const lamps = modern
    ? []
    : SUITS.map((suit, i) => ({
        suit,
        red: i % 2 === 1,
        lit: s.lit.includes(suit),
        fresh: !!peek && peek.fresh.includes(suit),
      }));
  const team = s.jokers.map((j) => ({
    ...list.find((item) => item.id === j.id),
    active: !!peek && peek.steps.some((step) => step.id === j.id),
  }));
  const deck = SUITS.map((suit) => ({
    suit,
    ranks: s.deck
      .filter((c) => c.suit === suit)
      .sort(rank)
      .map((c) => c.rank)
      .join(' '),
  }));
  const pct = Math.min(100, (100 * s.score) / s.target);
  const ghost = Math.min(100, (100 * (s.score + (peek ? peek.gain : 0))) / s.target);
  return {
    s,
    cards,
    team,
    deck,
    peek,
    lamps,
    pct,
    ghost,
    ids,
    sort,
    percent: Math.round(pct),
    actTitle: (modern ? ACTS : LEGACY_ACTS)[s.act - 1],
    roster: list,
    hands: engine.HANDS.slice().reverse(),
    vacant: modern ? [1, 2, 3, 4, 5, 6].slice(team.length) : [],
    nextTarget: modern ? tour.nextTarget(s) : legacy.targets(s.difficulty)[s.act] || 0,
    nextBoss: modern ? tour.nextBoss(s) : '',
  };
}

function makeRun(seed, difficulty, versus = 0, rules = 2) {
  const E = rules === 2 ? tour : legacy;
  return { id: String(Date.now()), state: E.create(seed, difficulty), versus, log: [], seq: 0 };
}

// Solo actions and the server's acknowledged moves use exactly the same reducer.
function advance(run, move) {
  const s = run.state;
  const E = rulesFor(s);
  let state;
  switch (move.kind) {
    case 'play':
      state = E.play(s, move.ids);
      break;
    case 'swap':
      state = E.swap(s, move.ids);
      break;
    case 'move':
      state = E.move(s, move.from, move.to);
      break;
    case 'buy':
      state = E.buy(s, move.id, move.replace);
      break;
    case 'sell':
      if (E !== tour) return run;
      state = tour.sell(s, move.from);
      break;
    case 'openPack':
      if (E !== tour) return run;
      state = tour.openPack(s);
      break;
    case 'pickPack':
      if (E !== tour) return run;
      state = tour.pickPack(s, move.id);
      break;
    case 'refresh':
      state = E.refresh(s);
      break;
    case 'next':
      state = E.next(s);
      break;
    default:
      return run;
  }
  if (s === state) return run;
  let log = run.log;
  if (move.kind === 'play' || move.kind === 'swap') {
    const p = state.last;
    const row = {
      act: s.act,
      ...(s.round && { round: s.round }),
      n: log.length,
      cards: s.hand.filter((c) => move.ids.includes(c.id)),
      name: p ? p.name : s.rules === 2 ? '弃牌' : '换牌',
      gain: p ? p.gain : 0,
      total: state.total,
      detail: p,
    };
    log = [row, ...log];
  }
  return { ...run, state, log, seq: run.seq + 1 };
}

function standings(battle, players) {
  const scores = new Map(battle.joker.players.map((p) => [p.id, p]));
  const ordered = players
    .map((p, seat) => {
      const score = scores.get(p.id);
      const note = { won: '巡演通关', lost: '已结束', left: '已退赛', shop: '幕间商店' }[score.phase];
      return {
        ...p,
        seat,
        mine: seat === battle.me,
        total: score.total,
        left: score.phase === 'left',
        note: note || (score.round ? '第 ' + score.round + ' 轮' : '第 ' + score.act + ' 幕'),
        delta: (score.delta > 0 ? '+' : '') + (score.delta || 0),
      };
    })
    .sort((a, b) => b.total - a.total || Number(a.left) - Number(b.left) || a.seat - b.seat);
  let rank = 0;
  ordered.forEach((p, i) => {
    if (!i || ordered[i - 1].total !== p.total) rank = i + 1;
    p.rank = p.left ? '–' : rank;
  });
  return ordered;
}

// Never derive a friend's score, a match payout or the local seat from an array position.
function matchRun(battle, players, previous) {
  const { seed, moves = [], phase, rules = 1 } = battle.joker;
  const me = battle.joker.players.find((p) => p.id === battle.members[battle.me].id);
  if (rules !== 1 && rules !== 2) throw Error('未知巡演规则');
  const id = 'room-' + seed + '-' + me.id;
  const same = previous && previous.id === id && (previous.state.rules || 1) === rules;
  if (same && previous.seq > moves.length) return previous;
  let run = same ? previous : { ...makeRun(seed, rules === 2 ? 'practice' : 'standard', 0, rules), id };
  for (let i = run.seq; i < moves.length; i++) {
    const next = advance(run, moves[i]);
    if (moves[i].seq !== i + 1 || next === run) throw Error('巡演记录无法还原');
    run = next;
  }
  const match = { points: Boolean(battle.match || battle.pointsMatch), done: phase === 'finished' };
  if (me.phase === 'left') {
    run = { ...run, state: { ...run.state, total: 0, phase: 'left' } };
  } else if (
    me.total !== run.state.total ||
    me.phase !== run.state.phase ||
    (rules === 2 && (me.best !== run.state.best || me.round !== run.state.round))
  ) {
    throw Error('巡演进度不一致');
  }
  return { ...run, match, standings: standings(battle, players) };
}

function summary(run) {
  const s = run.state;
  const date = new Date();
  const two = (n) => (n < 10 ? '0' : '') + n;
  // Do not persist live seat credentials, avatar paths or networking state.
  const rows = (run.standings || []).map(({ name, mine, seat, note, total, rank, delta, presetKey }) => ({
    name,
    mine,
    seat,
    note,
    total,
    rank,
    delta,
    presetKey,
  }));
  return {
    id: run.id,
    versus: run.versus || 0,
    date:
      date.getMonth() + 1 + '月' + date.getDate() + '日 ' + two(date.getHours()) + ':' + two(date.getMinutes()),
    rules: s.rules || 1,
    round: s.round || 0,
    length: s.length || 3,
    finishedAt: date.getTime(),
    won: s.phase === 'won',
    left: s.phase === 'left',
    act: s.act,
    total: s.total,
    best: s.best,
    seed: s.seed,
    difficulty: s.difficulty,
    mode: run.match ? (run.match.points ? '积分赛' : '好友场') : modeLabel(s),
    standings: rows,
    points: !!run.match?.points,
    log: run.log,
    team: s.jokers,
  };
}
module.exports = {
  view,
  makeRun,
  advance,
  matchRun,
  summary,
  roster,
  effects,
  ACTS,
  LEGACY_ACTS,
  rulesFor,
  modeLabel,
};
