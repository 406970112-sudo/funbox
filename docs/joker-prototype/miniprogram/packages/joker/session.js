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

// Other seats play the same deal locally. Log one actual action per turn, with distinct play styles.
function simulate(seed, index) {
  let s = E.create(seed);
  const rounds = [];
  while (s.phase === 'play') {
    let chosen = E.hint(s);
    if ((rounds.length + index) % 4 === 2) {
      const alternative = chosen.slice(0,-1);
      if (alternative.length) chosen = alternative;
    }
    s = E.play(s,chosen);
    rounds.push({act:s.act, total:s.total, name:s.last.name, gain:s.last.gain});
    if (s.phase === 'shop') {
      const pick = s.offers[index % s.offers.length];
      if (s.jokers.length < 3) s = E.buy(s,pick.id);
      s = E.next(s);
    }
  }
  return rounds;
}
function rankings(run) {
  const finished = ['won','lost'].includes(run.state.phase);
  const turns = run.log.filter(l => l.gain).length;
  const result = run.match.players.map((player,i) => {
    const track = i ? run.tracks[i-1] : null;
    const last = track && track[Math.min(finished ? Infinity : turns, track.length)-1];
    return {
      ...player, mine:i === 0, seat:i, total:i ? (last ? last.total : 0) : run.state.total,
      note:i ? (last ? last.name + ' +' + last.gain : '等待出牌') : '我',
    };
  }).sort((a,b) => b.total - a.total || a.seat - b.seat);
  const tie = result[0].total === result[1].total;
  return result.map((p,i) => ({...p, delta: !finished || tie ? '0' : i ? '−10' : '+' + (result.length-1)*10}));
}
function makeRun(seed, difficulty, match = null, versus = 0) {
  return {
    id:String(Date.now()), state:E.create(seed,difficulty), log:[], match, versus,
    tracks:match ? match.players.slice(1).map((_,i) => simulate(seed,i+1)) : [],
  };
}
function summary(run) {
  const s = run.state;
  const standings = run.match ? rankings(run) : [];
  const date = new Date();
  const two = n => (n < 10 ? '0' : '') + n;
  return {
    id:run.id, versus:run.versus || 0, date:(date.getMonth()+1) + '月' + date.getDate() + '日 ' + two(date.getHours()) + ':' + two(date.getMinutes()),
    won:s.phase === 'won', act:s.act, total:s.total, best:s.best, seed:s.seed, difficulty:s.difficulty,
    mode:run.match ? (run.match.points ? '积分赛' : '好友场') : s.difficulty === 'standard' ? '标准' : '练习',
    standings, points:!!(run.match && run.match.points), log:run.log, team:s.jokers,
  };
}
module.exports = { view, makeRun, rankings, summary, roster, ACTS };
