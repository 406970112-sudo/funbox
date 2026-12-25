const { shouldCelebrate } = require("./ui-motion");

const format = ms => [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60]
  .map(x => String(x).padStart(2, "0")).join(":");

function timing(g, now, rules) {
  const { elapsed, remaining } = rules.clocks(g, now);
  return {
    times: [format(elapsed[g.me]), format(elapsed[1 - g.me])],
    duration: format(elapsed[0] + elapsed[1]), remaining,
    progress: g.seconds ? Math.min(100, 100 * remaining / g.seconds) : 0,
    offerSeconds: g.offer ? Math.max(0, Math.ceil((g.offer.until - now) / 1000)) : 0,
  };
}

function proposal(g, rules) {
  if (!g.offer) return null;
  const { action, by } = g.offer;
  const title = { undo: "悔棋", draw: "和棋", rematch: "再来一局" }[action];
  return {
    ...g.offer, title, mine: by === g.me,
    accept: action === "rematch" ? "接受邀请" : "同意" + title,
    undoSteps: action === "undo" ? (rules.turn(g) === by ? 2 : 1) : 0,
  };
}

// Compare the displayed step, since local practice mutates the game in place.
function matchView(page, g, players, rules, board) {
  const { game, data } = page;
  const same = game?.round === g.round && data.phase === g.phase && game?.code === g.code &&
    (!!g.code || game === g);
  const result = g.phase === "result";
  const step = same && result ? data.step : g.moves.length;
  const patch = {
    phase: g.phase, players, seats: g.members.length, version: g.version || 0,
    online: !!g.code, offer: proposal(g, rules), ended: false,
    selected: -1, hint: -1, resultNotice: "", celebrate: false,
  };
  if (!same) patch.turnNotice = "";
  const unchanged = same && g.phase === "playing" && step === data.step &&
    g.moves.every((move, i) => move === game.moves[i]);
  if (unchanged && data.sheet === "confirm") {
    // A proposal changes the room version, but does not change the position.
    patch.confirmation = { ...data.confirmation, version: patch.version };
  } else if (!same || g.phase === "waiting" || data.sheet === "confirm") {
    Object.assign(patch, { sheet: "", confirmation: null });
  }
  if (g.phase === "waiting") return { same, step, patch };

  const won = g.winner === g.me;
  const now = Date.now() + (g.code ? page.clockOffset || 0 : 0);
  const append = same && !result && board.advance && step === data.step + 1 &&
    (!g.code || game.moves.every((point, i) => point === g.moves[i]));
  const diagram = unchanged ? { selected: data.selected, hint: data.hint }
    : append ? board.advance(g, step) : board.diagram(g, step);
  Object.assign(patch, diagram, timing(g, now, rules), {
    step, count: g.moves.length, limit: g.seconds, active: rules.turn(g) === g.me ? 0 : 1,
    canUndo: rules.canUndo(g), canPlay: rules.canPlay(g),
    won, outcome: g.winner === -1 ? "和棋" : won ? "你赢了！" : "对方获胜",
    reason: g.reason || "", score: g.score[g.me] + " : " + g.score[1 - g.me],
    celebrate: result && data.phase === "playing" && won && shouldCelebrate(),
  });
  if (patch.celebrate) patch.celebrateNonce = data.celebrateNonce + 1;
  if (result) {
    const first = data.chess ? 1 - g.black : g.black;
    patch.nextFirst = g.first === "random" ? "下局随机先手" :
      first !== g.me ? "下局我先手" : g.code ? "下局好友先手" : "下局小橘先手";
  }
  if (same && game.offer && !g.offer && game.moves.length === g.moves.length) {
    const expired = g.now >= game.offer.until;
    const mine = game.offer.by === g.me;
    if (result && (mine || expired)) {
      patch.resultNotice = expired ? "邀请已过期" : players[1].name + "暂时不想再来一局";
    } else if (!result && (mine || expired)) {
      page.offerNotice(expired ? "申请已过期" : "好友拒绝了申请");
    }
  }
  return { same, step, patch };
}

// Reserve the card heights and minimum gaps from board-ui.wxss before sizing
// the touch surface. Keep the same replay size as invitations come and go.
function boardHeight(info, g, chess, notationOpen = false, propTray = false, zoom = false, liveReview = false) {
  const safe = info.safeArea && info.screenHeight ? info.screenHeight - info.safeArea.bottom : 0;
  const compact = info.windowHeight <= 700;
  const gomoku = !chess && g.phase === "playing";
  const short = gomoku && info.windowHeight <= 500;
  const smallChess = chess && g.phase === "playing" && !propTray && info.windowHeight <= 640;
  const gap = short ? 4 : compact ? 6 : 8;
  const top = short ? 3 : gomoku && !zoom && info.windowHeight >= 690 ? 22 : gap;
  const reply = compact ? 132 : 142;
  const controls = short ? 48 : smallChess ? 50 : compact ? 56 : 74;
  const tools = propTray ? (compact ? 146 : 164) : controls;
  let cards;
  if (g.phase === "result" || liveReview) {
    const summary = liveReview ? 54 : compact ? 56 : 76;
    const list = info.windowHeight <= 525 ? 36 : info.windowHeight <= 640 ? 70 : 104;
    const replay = (compact ? 82 : 90) + (notationOpen || liveReview ? list : 0);
    const actions = liveReview ? 0 : g.code ? (compact ? 116 : 129) : 48;
    cards = summary + replay + actions + gap * (liveReview ? 2 : 3);
    if (liveReview && g.code && g.voiceEpoch != null) cards += gap + (compact ? 50 : 58);
  } else {
    const incoming = g.offer && g.offer.by !== g.me;
    const shortPlayers = smallChess && (!incoming || info.windowHeight <= 525);
    const players = chess ? 2 * (shortPlayers ? 49 : compact ? 56 : incoming ? 62 : 70) : compact ? 56 : 84;
    cards = players + (incoming ? reply : tools) + gap * (chess ? 3 : 2);
    if (gomoku) {
      // The guide and confirmation buttons occupy the same slot. Opening the
      // prop tray replaces it, without discarding the selected intersection.
      cards += gap + (short ? 22 : compact ? 28 : 34);
      if (!propTray) cards += gap + (compact ? 44 : 48);
    }
    // On short screens the already blocked chat bar yields to the incoming request.
    const hideTalk = propTray || (gomoku && incoming && info.windowHeight <= 540);
    if (g.code && g.voiceEpoch != null && !hideTalk) cards += gap + (compact ? 50 : 58);
  }
  return Math.max(160, info.windowHeight - Math.max(10, safe) - top - cards);
}

module.exports = { timing, matchView, boardHeight };
