const rules = require("../../utils/xiangqi-rules");
const ai = require("./ai");
const { color, encode, position, legalFrom } = require("../../utils/xiangqi-board");

const turn = game => (1 - game.black + game.moves.length) % 2;
const canPlay = game => game.phase === "playing" && turn(game) === game.me;
const canUndo = game => game.phase === "playing" &&
  game.moves.length > (game.me !== game.black ? 0 : 1);

function localGame(form, now, previous, restart = false) {
  const first = previous?.first || form.first || "host";
  let black = Number(first === "host");
  if (restart && previous) black = previous.black;
  else if (first === "random") black = 1 - Math.floor(Math.random() * 2);
  else if (previous) black = 1 - previous.black;
  return {
    gameType: "xiangqi", phase: "playing", mode: "ai", seconds: form.seconds, level: form.level, first,
    round: previous ? previous.round + (restart ? 0 : 1) : 1, score: previous ? [...previous.score] : [0, 0],
    members: [{ name: form.name || "我" }, { name: "小橘" }],
    me: 0, black, moves: [], elapsed: [0, 0], startedAt: now, winner: -1,
  };
}

function suggest(game, level) {
  const move = ai.chooseXiangqiAiMove(position(game.moves), color(game.moves.length), level);
  return move ? encode(move) : -1;
}

async function suggestAsync(game, level, isCurrent) {
  if (!isCurrent()) return -1;
  const move = await ai.chooseXiangqiAiMoveAsync(position(game.moves), color(game.moves.length), level, isCurrent);
  return move && isCurrent() ? encode(move) : -1;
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

// Only AI games are mutated here. A friend match uses server snapshots.
function localAction(game, action, now, point) {
  if (game.mode !== "ai" || game.code || game.phase !== "playing" || expire(game, now)) return;
  const side = turn(game);
  if (action === "resign") {
    charge(game, now);
    finish(game, 1 - game.me, "认输");
  } else if (action === "undo" && canUndo(game)) {
    charge(game, now);
    game.moves.splice(side !== game.me ? -1 : -2);
  } else if (action === "move") {
    const from = Math.floor(point / 100);
    if (!legalFrom(position(game.moves), from, game.moves.length).includes(point)) return;
    charge(game, now);
    game.moves.push(point);
    const { winner, reason } = rules.getXiangqiOutcome(position(game.moves), color(game.moves.length));
    if (reason) finish(game, winner ? side : -1, reason);
  }
}

module.exports = { color, turn, canPlay, canUndo, localGame, clocks, localAction, expire, suggest, suggestAsync };
