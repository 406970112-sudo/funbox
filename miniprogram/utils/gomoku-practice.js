// Practice stays on this device. Never attach a guest game to a later login.
const LIMIT = 100;
const storageKey = id => "funbox.gomoku.practice.v1." + id;

function listPractice(id, from) {
  if (!id) return [];
  const since = from ? Date.parse(from) : 0;
  const saved = wx.getStorageSync(storageKey(id));
  return Array.isArray(saved) ? saved.slice(0, LIMIT).filter(m => m && Number.isFinite(m.finishedAt) &&
    m.finishedAt >= since && ["win", "loss", "draw"].includes(m.outcome) && Array.isArray(m.details?.moves)) : [];
}

function savePractice(id, game, finishedAt) {
  if (!id || !["ai", "local"].includes(game.mode) || game.phase !== "result") return;
  const chess = game.gameType === "xiangqi";
  const record = {
    id: (chess ? "local-xq-" : "local-") + finishedAt, gameType: chess ? "xiangqi" : "gomoku", finishedAt,
    outcome: game.winner < 0 ? "draw" : game.me === game.winner ? "win" : "loss",
    opponent: game.members[1 - game.me].name, reason: game.reason,
    durationMs: game.elapsed[0] + game.elapsed[1],
    details: { ...(chess ? { mode: game.mode, level: game.level } : {}), black: game.black === game.me, moves: game.moves.slice() },
  };
  wx.setStorageSync(storageKey(id), [record, ...listPractice(id)].slice(0, LIMIT));
}

module.exports = { savePractice, listPractice, LIMIT };
