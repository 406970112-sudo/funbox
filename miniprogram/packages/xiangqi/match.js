const engine = require("../../utils/xiangqi-engine");
const { color, encode, position, legal } = require("../../utils/xiangqi-board");

const turn = game => (1 - game.black + game.moves.length) % 2;
const canPlay = game => game.phase === "playing" && (game.mode === "local" || turn(game) === game.me);
const canUndo = game => game.phase === "playing" &&
  game.moves.length > (game.mode === "local" || game.me !== game.black ? 0 : 1);

function localGame(form, now, previous) {
  const red = form.first === "random" ? Math.floor(Math.random() * 2) : Number(form.first === "guest");
  const mode = previous?.mode === "local" || form.mode === "local" ? "local" : "ai";
  return {
    gameType: "xiangqi", phase: "playing", mode, seconds: form.seconds, level: form.level,
    round: previous ? previous.round + 1 : 1, score: previous ? [...previous.score] : [0, 0],
    members: [{ name: form.name || "我" }, { name: mode === "ai" ? "小橘" : "同屏好友" }],
    me: 0, black: 1 - red, moves: [], elapsed: [0, 0], startedAt: now, winner: -1,
  };
}

function suggest(game, level) {
  const move = engine.chooseXiangqiAiMove(position(game.moves), color(game.moves.length), level, { timeBudgetMs: 160 });
  return move ? encode(move) : -1;
}

function clocks(game, now) {
  const elapsed = [...game.elapsed];
  const limit = game.seconds * 1000;
  const used = game.phase === "playing" ? Math.max(0, now - game.startedAt) : 0;
  elapsed[turn(game)] += limit ? Math.min(used, limit) : used;
  return { elapsed, remaining: Math.max(0, Math.ceil((limit - used) / 1000)) };
}

function charge(game, now) {
  game.elapsed = clocks(game, now).elapsed;
  game.startedAt = now;
}

function finish(game, winner, reason) {
  game.winner = winner;
  game.reason = reason;
  game.phase = "result";
  if (winner >= 0) game.score[winner]++;
}

function expire(game, now) {
  if (game.phase !== "playing" || !game.seconds || now < game.startedAt + game.seconds * 1000) return false;
  charge(game, now);
  finish(game, 1 - turn(game), "超时");
  return true;
}

// Local games are the only ones mutated here. A friend match uses server snapshots.
function localAction(game, action, now, point) {
  if (game.code || game.phase !== "playing" || expire(game, now)) return;
  const side = turn(game);
  if (action === "resign") {
    charge(game, now);
    finish(game, 1 - (game.mode === "local" ? side : game.me), "认输");
  } else if (action === "draw" && game.mode === "local") {
    charge(game, now);
    finish(game, -1, "双方同意和棋");
  } else if (action === "undo" && canUndo(game)) {
    charge(game, now);
    game.moves.splice(game.mode === "local" || side !== game.me ? -1 : -2);
  } else if (action === "move" && legal(position(game.moves), game.moves.length).includes(point)) {
    charge(game, now);
    game.moves.push(point);
    const board = position(game.moves);
    const next = color(game.moves.length);
    if (!engine.generateXiangqiLegalMoves(board, next).length) {
      finish(game, side, engine.isXiangqiInCheck(board, next) ? "将死" : "困毙");
    }
  }
}

module.exports = { color, turn, canPlay, canUndo, localGame, clocks, localAction, expire, suggest };
