const { GOMOKU_BOARD_SIZE: size, createEmptyGomokuBoard, chooseAiMove, chooseAiMoveAsync, getWinningLine } = require("./engine");

const color = index => index % 2 === 0 ? "black" : "white";
const turn = game => (game.black + game.moves.length) % 2;
const canPlay = game => game.phase === "playing" && turn(game) === game.me;
const canUndo = game => game.phase === "playing" && game.moves.length > (game.me === game.black ? 0 : 1);

function localGame(form, now, previous, restart = false) {
  const first = previous?.first || form.first || "host";
  let black = Number(first === "guest");
  if (restart && previous) black = previous.black;
  else if (first === "random") black = Math.floor(Math.random() * 2);
  else if (previous) black = 1 - previous.black;
  return {
    phase: "playing", mode: "ai", seconds: form.seconds, level: form.level, first,
    round: previous ? previous.round + (restart ? 0 : 1) : 1, score: previous ? [...previous.score] : [0, 0],
    members: [{ name: form.name || "我" }, { name: "小橘" }],
    me: 0, black, moves: [], elapsed: [0, 0], startedAt: now, winner: -1,
  };
}

function board(game) {
  const cells = createEmptyGomokuBoard();
  game.moves.forEach((point, index) => { cells[point] = color(index); });
  return cells;
}

function suggest(game, level) {
  const p = chooseAiMove(board(game), level, { aiStone: color(game.moves.length) });
  return p ? p.row * size + p.col : -1;
}

async function suggestAsync(game, level, isCurrent) {
  if (!isCurrent()) return -1;
  const p = await chooseAiMoveAsync(board(game), level, { aiStone: color(game.moves.length), isCurrent });
  return p && isCurrent() ? p.row * size + p.col : -1;
}

function winningLine(game) {
  if (!game.moves.length) return [];
  const last = game.moves[game.moves.length - 1];
  return getWinningLine(board(game), { row: Math.floor(last / size), col: last % size })
    .map(p => p.row * size + p.col);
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
    finish(game, 1 - game.me, "认输");
  } else if (action === "undo" && canUndo(game)) {
    charge(game, now);
    game.moves.splice(side === game.me ? -2 : -1);
  } else if (action === "move" && Number.isInteger(point) && point >= 0 && point < size * size && !game.moves.includes(point)) {
    charge(game, now);
    game.moves.push(point);
    if (winningLine(game).length) finish(game, side, "五连");
    else if (game.moves.length === size * size) finish(game, -1, "和棋");
  }
}

module.exports = { size, color, turn, canPlay, canUndo, localGame, clocks, localAction, expire, suggest, suggestAsync, winningLine };
