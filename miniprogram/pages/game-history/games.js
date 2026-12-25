const { listGameHistory } = require("../../utils/score-api");
const xiangqi = require("../../utils/xiangqi-board");
const { listPractice } = require("../../utils/gomoku-practice");
const { formatHistoryTime, formatCNY } = require("../../utils/score-format");

const labels = { win: "胜", loss: "负", draw: "和" };
const axis = Array.from({ length: 15 }, (_, i) => (i + 0.5) * 100 / 15);

function pointsStatus(exit, reason) {
  const status = { timeout: "超时退赛", out: "破产离场", leave: "已退赛" }[exit];
  return "积分赛 · " + (status || (reason === "idle" ? "自动结算" : "已结算"));
}

function battleDetails(details, reason, gameType) {
  const sichuan = gameType === "sichuan", sangong = gameType === "sangong";
  const gameName = sichuan ? "四川麻将" : sangong ? "比三公" : "炸金花";
  const signed = value => (value > 0 ? "+" : "") + value;
  const pointsMatch = !!details.pointsMatch;
  const names = {};
  let rank = 0;
  const rows = details.rows.map((p, i) => {
    const player = { id: p.id, name: p.name, mine: p.id === details.memberId,
      count: p.count, wins: p.wins, netText: signed(p.net) };
    if (sichuan) {
      // Normal tables are sorted by net score. Points matches rank by final balance.
      if (pointsMatch) rank = p.rank;
      else if (!i || details.rows[i - 1].net !== p.net) rank = i + 1;
      return { ...player, rank, amountText: rank === 1 ? "第 1 名 · 雀神" : "第 " + rank + " 名" };
    }
    names[p.id] = p.name;
    const amountText = pointsMatch ? "第 " + p.rank + " 名" : (p.amount > 0 ? "+" : "") + formatCNY(p.amount);
    if (sangong) {
      // 普通场沿用牌桌首位，积分赛按最终余额并列，提前离场仅显示当时名次。
      const champion = pointsMatch ? !details.exit && p.rank === 1 : i === 0 && p.net > 0;
      return { ...player, amountText, champion };
    }
    return { ...p, ...player, bonusText: signed(p.bonus), amountText };
  });
  const me = rows.find(p => p.mine);
  if (sichuan || pointsMatch) {
    return {
      gameName, moves: [],
      ended: pointsMatch ? pointsStatus(details.exit, reason) : reason === "idle" ? "自动结算" : "房主结算",
      reason: me.netText + " 分", hands: me.count, amountText: me.amountText,
      statement: { pointsMatch, exited: !!details.exit, completed: details.completed, excluded: details.excluded || 0, rows, transfers: [] },
    };
  }
  const transfers = (details.transfers || []).map(t => ({
    fromName: names[t.fromParticipantId], toName: names[t.toParticipantId], amountText: formatCNY(t.amountCents),
  }));
  return {
    gameName, moves: [], ended: reason === "idle" ? "自动结算" : "房主结算",
    reason: me.netText + " 分", hands: me.count, amountText: me.amountText,
    statement: { completed: details.completed, excluded: details.excluded || 0, rateText: formatCNY(details.cents), rows, transfers },
  };
}

function gameDetails({ gameType, outcome, reason, details }) {
  if (["three-card", "sichuan", "sangong"].includes(gameType) && details?.rows?.some(p => p.id === details.memberId)) {
    return battleDetails(details, reason, gameType);
  }
  if (gameType === "sangong") return { gameName: "比三公", moves: [], reason: "" };
  if (gameType === "sichuan") return { gameName: "四川麻将", moves: [], reason: "" };
  if (gameType === "holdem" && details) {
    const net = Number(details.totalNet) || 0;
    return { gameName: "德州扑克", moves: [], holdemID: details.roomId, opponent: details.title,
      reason: (net > 0 ? "+" : "") + net + " 分", hands: details.count,
      ended: details.pointsMatch ? pointsStatus(details.exit, reason) : reason === "idle" ? "闲置结束" : "已结算" };
  }
  const chess = gameType === "xiangqi";
  if (!chess && gameType !== "gomoku") return { gameName: gameType, reason, moves: [] };
  if (reason === "认输" || reason === "超时") reason = (outcome === "win" ? "对手" : "我方") + reason;
  else if (reason === "五连") reason = outcome === "win" ? "我方五连" : "对手五连";
  else if (reason === "和棋" && !chess) reason = "满盘和棋";
  if (chess) {
    const level = { easy: "轻松", medium: "进阶", hard: "高手" }[details.level];
    const mode = details.mode === "ai" ? "人机" + (level ? " · " + level : "") : details.mode === "local" ? "同屏" : "好友";
    return { gameName: "中国象棋", mode, reason, black: details.black, moves: details.moves };
  }
  return { gameName: "五子棋", reason, black: details.black, moves: details.moves };
}

function formatMatch(m) {
  const seconds = Math.floor(m.durationMs / 1000);
  return {
    id: m.id, gameType: m.gameType, opponent: m.opponent,
    outcome: m.outcome, label: labels[m.outcome], time: formatHistoryTime(m.finishedAt),
    duration: [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":"),
    ...gameDetails(m),
  };
}

async function loadGames(userId, { from, offset, limit }) {
  const local = listPractice(userId, from);
  // At most local.length server results can be displaced before this page.
  // Fetch that overlap so interleaved results appear exactly once across pages.
  const overlap = Math.min(offset, local.length);
  let remote;
  try {
    remote = await listGameHistory({ from, offset: offset - overlap, limit: limit + overlap });
  } catch (error) {
    if (!local.length || !error.isNetworkError) throw error;
    remote = { matches: [], wins: 0, losses: 0, draws: 0, total: 0, partial: true };
  }
  const total = remote.total + local.length;
  const wins = remote.wins + local.filter(m => m.outcome === "win").length;
  const losses = remote.losses + local.filter(m => m.outcome === "loss").length;
  const draws = total - wins - losses;
  const start = remote.partial ? offset : overlap;
  const matches = [...remote.matches, ...local]
    .sort((a, b) => b.finishedAt - a.finishedAt)
    .slice(start, start + limit).map(formatMatch);
  return {
    total, matches, partial: !!remote.partial,
    stats: total ? { wins, losses, draws, rate: Math.round(wins * 100 / total) + "%" } : null,
  };
}

// History is a separate subpackage. Identify the terminal run once without loading the AI.
function winningPoints(moves) {
  const last = moves[moves.length - 1];
  const side = new Set(moves.filter((_, i) => (moves.length - i) % 2 === 1));
  for (const [dx, dy] of [[1,0],[0,1],[1,1],[1,-1]]) {
    const line = [last];
    for (const sign of [-1,1]) {
      let x = last % 15, y = Math.floor(last / 15);
      while (true) {
        x += dx * sign;
        y += dy * sign;
        if (x < 0 || x >= 15 || y < 0 || y >= 15 || !side.has(y * 15 + x)) break;
        line.push(y * 15 + x);
      }
    }
    if (line.length >= 5) return line;
  }
  return [];
}

function replayBoard(match, step = match.moves.length) {
  if (match.gameType === "xiangqi") {
    const { cells, notation } = xiangqi.diagram({ me: 0, black: match.black ? 0 : 1, moves: match.moves }, step);
    return { id: match.id, cells, notation, step };
  }
  const location = point => ({ point, x: axis[point % 15], y: axis[Math.floor(point / 15)] });
  const stars = [48, 56, 112, 168, 176].map(location);
  const line = winningPoints(match.moves);
  const stones = match.moves.map((point, index) => ({
    ...location(point), black: index % 2 === 0, winning: line.includes(point),
  }));
  return { id: match.id, axis, stars, stones, step };
}

module.exports = { loadGames, replayBoard };
