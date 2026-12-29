const E = require('./engine');
const ACTS = ['初登舞台', '星光返场', '压轴好戏'];
const TIPS = ['每手 +18', '同点 ×1.5', '新灯 +15', '少牌 +30', '末手 ×2', '亮齐 +28', '全黑 ×2', '大牌 +25'];
const roster = E.JOKERS.map((j,i) => ({...j,tip:TIPS[i]}));
const art = j => roster.find(r => r.id === j.id);

function view(s, ids, sort) {
  const hand = s.hand.slice();
  const rank = (a,b) => b.value - a.value;
  const suit = (a,b) => E.SUITS.indexOf(a.suit) - E.SUITS.indexOf(b.suit);
  hand.sort((a,b) => sort === 'suit' ? suit(a,b) || rank(a,b) : rank(a,b) || suit(a,b));
  const peek = E.preview(s, ids);
  const cards = hand.map((c,i) => ({
    ...c, selected:ids.includes(c.id), counted:!!peek && peek.counted.includes(c.id),
    offset:(i - 3) * (i - 3), angle:(i - 3) * 2.3,
  }));
  const lamps = E.SUITS.map((suit,i) => ({
    suit, red:i % 2 === 1, lit:s.lit.includes(suit), fresh:!!peek && peek.fresh.includes(suit),
  }));
  const team = s.jokers.map(j => ({
    ...art(j), active:!!peek && peek.steps.some(step => step.id === j.id)
  }));
  const deck = E.SUITS.map(suit => ({
    suit, ranks:s.deck.filter(c => c.suit === suit).sort(rank).map(c => c.rank).join(' ')
  }));
  const pct = Math.min(100, 100 * s.score / s.target);
  const ghost = Math.min(100, 100 * (s.score + (peek ? peek.gain : 0)) / s.target);
  return { s, cards, team, deck, peek, lamps, pct, ghost, ids, sort, actTitle:ACTS[s.act-1] };
}

function makeRun(seed, difficulty, versus = 0) {
  return { id: String(Date.now()), state: E.create(seed, difficulty), versus, log: [], seq: 0 };
}

// Solo actions and the server's acknowledged moves use exactly the same reducer.
function advance(run, move) {
  const s = run.state;
  let state;
  switch (move.kind) {
    case 'play': state = E.play(s, move.ids); break;
    case 'swap': state = E.swap(s, move.ids); break;
    case 'move': state = E.move(s, move.from, move.to); break;
    case 'buy': state = E.buy(s, move.id, move.replace); break;
    case 'refresh': state = E.refresh(s); break;
    case 'next': state = E.next(s); break;
    default: return run;
  }
  if (s === state) return run;
  let log = run.log;
  if (move.kind === 'play' || move.kind === 'swap') {
    const p = state.last;
    const row = {
      act: s.act, n: log.length, cards: s.hand.filter(c => move.ids.includes(c.id)),
      name: p ? p.name : '换牌', gain: p ? p.gain : 0, total: state.total, detail: p,
    };
    log = [row, ...log];
  }
  return { ...run, state, log, seq: run.seq + 1 };
}

function standings(battle, players) {
  const scores = new Map(battle.joker.players.map(p => [p.id, p]));
  const ordered = players.map((p, seat) => {
    const score = scores.get(p.id);
    const note = { won:'三幕通关', lost:'已结束', left:'已退赛', shop:'幕间商店' }[score.phase];
    return {
      ...p, seat, mine:seat === battle.me, total:score.total, left:score.phase === 'left',
      note:note || '第 ' + score.act + ' 幕', delta:(score.delta > 0 ? '+' : '') + (score.delta || 0),
    };
  }).sort((a,b) => b.total - a.total || Number(a.left) - Number(b.left) || a.seat - b.seat);
  let rank = 0;
  ordered.forEach((p, i) => {
    if (!i || ordered[i-1].total !== p.total) rank = i + 1;
    p.rank = p.left ? '–' : rank;
  });
  return ordered;
}

// Never derive a friend's score, a match payout or the local seat from an array position.
function matchRun(battle, players, previous) {
  const { seed, moves = [], phase } = battle.joker;
  const me = battle.joker.players.find(p => p.id === battle.members[battle.me].id);
  const id = 'room-' + seed + '-' + me.id;
  const same = previous && previous.id === id;
  if (same && previous.seq > moves.length) return previous;
  let run = same ? previous : { ...makeRun(seed, 'standard'), id };
  for (let i = run.seq; i < moves.length; i++) {
    const next = advance(run, moves[i]);
    if (moves[i].seq !== i + 1 || next === run) throw Error('巡演记录无法还原');
    run = next;
  }
  const match = { points: Boolean(battle.match || battle.pointsMatch), done:phase === 'finished' };
  if (me.phase === 'left') {
    run = { ...run, state:{ ...run.state, total:0, phase:'left' } };
  } else if (me.total !== run.state.total || me.phase !== run.state.phase) {
    throw Error('巡演进度不一致');
  }
  return { ...run, match, standings:standings(battle,players) };
}

function summary(run) {
  const s = run.state;
  const date = new Date();
  const two = n => (n < 10 ? '0' : '') + n;
  // Do not persist live seat credentials, avatar paths or networking state.
  const rows = (run.standings || []).map(({ name, mine, seat, note, total, rank, delta, presetKey }) =>
    ({ name, mine, seat, note, total, rank, delta, presetKey }));
  return {
    id:run.id, versus:run.versus || 0, date:(date.getMonth()+1) + '月' + date.getDate() + '日 ' + two(date.getHours()) + ':' + two(date.getMinutes()),
    finishedAt:date.getTime(), won:s.phase === 'won', left:s.phase === 'left', act:s.act, total:s.total, best:s.best, seed:s.seed, difficulty:s.difficulty,
    mode:run.match ? (run.match.points ? '积分赛' : '好友场') : s.difficulty === 'standard' ? '标准' : '练习',
    standings:rows, points:!!run.match?.points, log:run.log, team:s.jokers,
  };
}
module.exports = { view, makeRun, advance, matchRun, summary, roster, ACTS };
