// State shared by the two presentations. Match and timer rules come from the mini program.
const sample = 'H8 H9 G7 I9 H7 H6 I8 K6 F9 F8 G8 G6 E6 G11 J6 F7 H10 I7 F10 J7 J8 J9'
  .split(' ').map(label => table.cells.findIndex(cell => cell.label === label));
const finishPoint = table.cells.findIndex(cell => cell.label === 'K8');
const levels = { easy: '轻松', medium: '进阶', hard: '高手' };
const prefs = { confirm: true, sound: true, showCoords: false, order: false };
const historyGames = [];
const s = {};
let analysis, replayTimer, offerTimer;

function initialDraft() {
  return { name: '我', title: '好友棋局', password: '666666', first: 'random', mode: 'friend', level: 'medium', seconds: 0 };
}

function prepareGame(draft, previous, restart = false) {
  const game = rules.localGame(draft, Date.now(), previous, restart);
  if (draft.mode === 'friend') {
    // No room service. Keep the local game shape so legal moves, timing and scoring
    // use the same code as practice, and simulate only the other player's actions.
    game.mode = 'friend';
    game.members[1].name = '小满';
    if (!previous && !s.owner && draft.first !== 'random') game.black = 1 - game.black;
  }
  return game;
}

function example(scene) {
  const game = prepareGame({ ...initialDraft(), first: 'host',
    mode: scene === 'friend' ? 'friend' : 'ai', seconds: scene === 'timer' ? 30 : 0 });
  game.elapsed = [86000, 48000];
  game.moves = [...sample];
  if (scene === 'result') rules.localAction(game, 'move', game.startedAt, finishPoint);
  return game;
}

function loadScene(scene) {
  toast('');
  stopActivity();
  Object.assign(s, {
    phase: 'entry', game: null, resume: null, selected: -1, hint: -1,
    draft: initialDraft(), sheet: '', seats: 1, owner: true, zoom: false, step: 0,
  });
  if (scene === 'entry') return render();
  const game = example(scene);
  Object.assign(s.draft, { mode: game.mode, seconds: game.seconds, first: game.first });
  showGame(game, scene === 'play' && prefs.confirm ? finishPoint : -1);
}

function stopReplay() {
  clearInterval(replayTimer);
  s.replaying = false;
}
function cancelAnalysis() {
  clearTimeout(analysis?.timer);
  analysis = null;
  s.analyzing = false;
}
function stopActivity() {
  stopReplay();
  cancelAnalysis();
  clearTimeout(offerTimer);
  s.offer = null;
}

function showGame(game, selected = -1) {
  toast('');
  stopActivity();
  Object.assign(s, { phase: game.phase, game, sheet: '', selected, hint: -1, zoom: false, step: game.moves.length });
  if (game.phase === 'playing') s.resume = null;
  render();
  scheduleOpponent();
}
function beginGame(previous, restart = false) {
  if (!previous && s.resume && s.draft.mode === 'ai' && s.resume.mode === 'ai') return openSheet('overwrite');
  const game = prepareGame(previous ? { ...s.draft, ...previous, name: previous.members[0].name } : s.draft, previous, restart);
  showGame(game);
  sound('start');
}
function toEntry(save = false) {
  toast('');
  stopActivity();
  if (save && s.phase === 'playing') {
    s.resume = s.game;
    s.pausedAt = Date.now();
  }
  Object.assign(s, { phase: 'entry', game: null, sheet: '', zoom: false, owner: true, seats: 1 });
  render();
}
function resumeGame() {
  if (!s.resume) return;
  const g = s.resume;
  if (g.mode === 'ai') g.startedAt += Date.now() - s.pausedAt;
  showGame(g);
  tick();
}

function resolveAction(action, point) {
  const g = s.game;
  if (!g || g.phase !== 'playing') return;
  stopActivity();
  if (action === 'draw') {
    g.elapsed = rules.clocks(g, Date.now()).elapsed;
    g.phase = 'result';
    g.reason = '双方同意';
    g.winner = -1;
  } else rules.localAction(g, action, Date.now(), point);
  if (g.phase === 'result') {
    historyGames.unshift(g);
    sound(g.winner === -1 ? 'draw' : g.winner === 0 ? 'win' : 'loss');
    return showGame(g);
  }
  Object.assign(s, { selected: -1, hint: -1, step: g.moves.length });
  sound(action === 'undo' ? 'undo' : 'move');
  render(action === 'move' ? 'last' : '');
  scheduleOpponent();
}
function expired() {
  if (s.phase !== 'playing' || !s.game.seconds || rules.clocks(s.game, Date.now()).remaining) return false;
  resolveAction('timeout');
  return true;
}
function tap(point, plus) {
  const g = s.game;
  if (s.sheet || !g || !rules.canPlay(g) || expired() || !table.cells[point]) return;
  if (g.moves.includes(point)) {
    if (plus) toast('这里已有棋子，请换一个交点');
    return;
  }
  if (!prefs.confirm || point === s.selected) return resolveAction('move', point);
  cancelAnalysis();
  s.selected = point;
  s.hint = -1;
  sound('pick');
  render('pick');
}

function scheduleOpponent() {
  const g = s.game;
  if (!g || g.phase !== 'playing' || rules.canPlay(g)) return;
  analyze(false);
}
function analyze(hint) {
  const g = s.game;
  if (!g || s.analyzing || g.phase !== 'playing' || rules.canPlay(g) !== hint) return;
  cancelAnalysis();
  const task = analysis = {};
  const current = () => analysis === task && g === s.game && g.phase === 'playing';
  if (hint) {
    s.analyzing = true;
    render();
  }
  task.timer = setTimeout(async () => {
    const point = await rules.suggestAsync(g, hint ? 'hard' : g.level, current);
    if (!current() || expired()) return;
    cancelAnalysis();
    if (point < 0) return render();
    if (!hint) return resolveAction('move', point);
    s.selected = -1;
    s.hint = point;
    sound('hint');
    render('hint');
  }, hint ? 60 : g.mode === 'friend' ? 1200 : 400);
}

function offer(action) {
  if (s.offer || expired()) return;
  if (s.game.mode === 'ai') return resolveAction(action);
  // The simulated friend answers the request before playing their next stone.
  cancelAnalysis();
  s.offer = { action, until: Date.now() + 30000 };
  render();
  offerTimer = setTimeout(() => {
    if (expired()) return;
    s.offer = null;
    if (action === 'rematch') return beginGame(s.game);
    resolveAction(action);
    toast(action === 'undo' ? '好友已同意悔棋' : '好友已同意和棋');
  }, 2400);
}
function seek(step, auto = false) {
  if (s.phase !== 'result') return;
  s.step = Math.max(0, Math.min(s.game.moves.length, step));
  if (!auto || s.step === s.game.moves.length) stopReplay();
  render('seek');
}
function toggleReplay() {
  if (s.replaying) return seek(s.step);
  if (s.step >= s.game.moves.length) s.step = 0;
  s.replaying = true;
  render('seek');
  replayTimer = setInterval(() => seek(s.step + 1, true), 650);
}
function tick() {
  if (!s.game || expired()) return;
  if (s.phase === 'playing' || s.offer) {
    const time = clockView.timing(s.game, Date.now(), rules);
    if (time.remaining && time.remaining <= 5 && s.remaining !== time.remaining && rules.canPlay(s.game)) sound('tick');
    s.remaining = time.remaining;
    for (const panel of panels) updateTime(panel, time);
  }
}
