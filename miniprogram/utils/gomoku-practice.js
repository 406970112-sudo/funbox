// Practice stays on this device. Never attach a guest game to a later login.
const LIMIT = 100;
const storageKey = (id, type) => "funbox." + type + ".practice.v2." + id;

function records(id, type) {
  let saved = wx.getStorageSync(storageKey(id, type));
  // Read the shared v1 list until this game has been written to its own key.
  if (!Array.isArray(saved)) saved = wx.getStorageSync("funbox.gomoku.practice.v1." + id);
  return Array.isArray(saved) ? saved.filter(m => m && (m.gameType || "gomoku") === type &&
    Number.isFinite(m.finishedAt) && ["win", "loss", "draw"].includes(m.outcome) &&
    Array.isArray(m.details?.moves)).slice(0, LIMIT) : [];
}

function listPractice(id, from) {
  if (!id) return [];
  const since = from ? Date.parse(from) : 0;
  return [...records(id, "gomoku"), ...records(id, "xiangqi"), ...records(id, "junqi")]
    .filter(m => m.finishedAt >= since).sort((a, b) => b.finishedAt - a.finishedAt);
}

function savePractice(id, game, finishedAt) {
  if (!id || game.mode !== "ai" || game.phase !== "result") return;
  const junqi = game.gameType === "junqi";
  const chess = game.gameType === "xiangqi" || junqi;
  const record = {
    id: (junqi ? "local-jq-" : chess ? "local-xq-" : "local-") + finishedAt, gameType: chess ? game.gameType : "gomoku", finishedAt,
    outcome: game.winner < 0 ? "draw" : game.me === game.winner ? "win" : "loss",
    opponent: game.members[1 - game.me].name, reason: game.reason,
    durationMs: game.elapsed[0] + game.elapsed[1],
    details: { ...(junqi ? {variant:game.variant, junqi:require("./junqi-replay").history(game)} : {}),
      ...(chess ? { mode: game.mode, level: game.level } : {}), black: game.black === game.me, moves: game.moves.slice() },
  };
  const next = [record, ...records(id, record.gameType)].slice(0, LIMIT);
  if (junqi) {
    // 军棋还记录初盘和每次亮子事件，为单个存储键的容量留出余量。
    let size = 0;
    for (let i = 0; i < next.length; i++) {
      size += JSON.stringify(next[i]).length;
      if (i && size > 650000) {
        next.length = i;
        break;
      }
    }
  }
  wx.setStorageSync(storageKey(id, record.gameType), next);
}

module.exports = { savePractice, listPractice, LIMIT };
