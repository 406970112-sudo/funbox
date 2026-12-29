// The room key already includes both the game and the signed-in user (or guest).
const key = api => api.storage + ".practice";
const choices = {
  mode: ["friend", "ai"], level: ["easy", "medium", "hard"],
  variant: ["dark","open","flip"],
  first: ["host", "guest", "random"], seconds: [0, 30, 60],
};

function options(saved) {
  const out = {};
  for (const field of Object.keys(choices)) {
    if (choices[field].includes(saved?.[field])) out[field] = saved[field];
  }
  return out;
}

const validNumber = n => Number.isSafeInteger(n) && n >= 0;
const pair = a => Array.isArray(a) && a.length === 2 && a.every(validNumber);

function readPractice(api) {
  try {
    const saved = wx.getStorageSync(key(api));
    if (saved?.mode !== "ai" || Object.keys(options(saved)).length !== (saved.variant ? 5 : 4) ||
        ![0, 1].includes(saved.black) || !validNumber(saved.round) || !saved.round ||
        !validNumber(saved.used) || !pair(saved.elapsed) || !pair(saved.score) ||
        !Array.isArray(saved.moves) || saved.moves.length > (saved.variant ? 6000 : 3720) || !saved.moves.every(validNumber)) return null;
    return saved;
  } catch { return null; }
}

function saveProgress(api, game, now) {
  if (game?.mode !== "ai" || game.code || !api?.current()) return;
  if (game.phase === "deploy") return;
  if (game.phase !== "playing") return wx.removeStorageSync(key(api));
  const { black, round, moves, elapsed, score } = game;
  wx.setStorageSync(key(api), {
    ...options(game),
    ...(game.gameType === "junqi" ? { initial: game.frames[0].board.map(p => p && ({ side: p.side, name: p.name })) } : {}),
    black, round, moves: moves.slice(), elapsed: [...elapsed], score: [...score],
    used: Math.max(0, now - game.startedAt), avatarSeed: game.avatarSeed,
  });
}

function restorePractice(api, rules, name, now, defaultSeed) {
  const saved = readPractice(api);
  if (!saved) return null;
  const game = rules.localGame({ ...options(saved), name }, now);
  game.avatarSeed = validNumber(saved.avatarSeed) ? saved.avatarSeed : defaultSeed;
  game.black = saved.black;
  if (rules.restoreStart && !rules.restoreStart(game, saved)) return null;
  // Replay only on explicit resume. Never trust a position or winner from storage.
  for (const point of saved.moves) {
    const count = game.moves.length;
    rules.localAction(game, "move", now, point);
    if (game.moves.length !== count + 1 || game.phase !== "playing") return null;
  }
  return Object.assign(game, {
    score: saved.score.slice(), elapsed: saved.elapsed.slice(), round: saved.round, startedAt: now - saved.used,
  });
}

module.exports = { options, saveProgress, readPractice, restorePractice };
