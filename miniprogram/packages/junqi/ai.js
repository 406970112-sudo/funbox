const { targets, rank, battle, enemy, isCamp, isHQ } = require("../../utils/junqi-rules");

// AI 和走棋提示共用当前执棋方的视野。翻棋牌背连颜色也不可见。
function visibleState(state) {
  const board = state.board.map(p => {
    if (!p) return null;
    if (state.mode === "flip" && p.hidden) return { hidden: true };
    if (state.mode === "dark" && p.side !== state.turn && !p.revealed) return { side: p.side, name: "未知" };
    return p;
  });
  return { ...state, board };
}

const value = { 工兵: 4, 排长: 2, 连长: 3, 营长: 4, 团长: 5, 旅长: 6, 师长: 8,
  军长: 10, 司令: 13, 炸弹: 7, 地雷: 4, 军旗: 1000, 未知: 5 };

function gain(a, b, to) {
  if (!b) return 0;
  if (b === "军旗") return value.军旗;
  if (b === "未知") {
    if (isHQ(to)) return 14;
    if (to < 10 || to >= 50) return a === "工兵" ? 3.5 : 0.8 - value[a] / 5;
    return a === "炸弹" ? -1 : (rank[a] || 4) * 0.43 - 0.5;
  }
  if (a === "未知") return value[b] * 0.45;
  const kind = battle(a, b);
  if (kind === "win") return value[b];
  if (kind === "both") return value[b] - value[a];
  return -value[a];
}

// 高级难度试算对方最有利的吃子回应。未知棋按普通可动棋估算。
function replyRisk(state, from, to) {
  const board = state.board.slice();
  const a = board[from], b = board[to];
  const kind = b && b.name !== "未知" ? battle(a.name, b.name) : "move";
  board[from] = null;
  board[to] = kind === "both" ? null : kind === "lose" ? b : a;
  const reply = { ...state, board, turn: enemy(state.turn) };
  let risk = 0;
  board.forEach((p, i) => {
    if (!p || p.side !== reply.turn) return;
    for (const j of targets(reply, i)) {
      if (board[j]) risk = Math.max(risk, gain(p.name, board[j].name, j));
    }
  });
  return risk;
}

function choose(state, level = 2) {
  if (state.winner) return null;
  const view = visibleState(state);
  const { board, mode, turn } = view;
  const flag = board.findIndex(p => p && p.side !== turn && p.name === "军旗");
  const goal = flag < 0 ? (turn === "red" ? 2 : 57) : flag;
  const distance = i => Math.abs(Math.floor(goal / 5) - Math.floor(i / 5)) + Math.abs(goal % 5 - i % 5);
  let best = null, top = -Infinity;
  function consider(from, to, score) {
    // 入门保留较大的随机性；同分时也避免固定选择第一枚棋子。
    score += Math.random() * (level === 1 ? 8 : level === 2 ? 1.3 : 0.5);
    if (score > top) {
      best = { from, to };
      top = score;
    }
  }
  board.forEach((p, from) => {
    if (!p) return;
    if (mode === "flip" && p.hidden) return consider(-1, from, 1.1);
    if (p.side !== turn) return;
    for (const to of targets(view, from)) {
      const q = board[to];
      const advance = (distance(from) - distance(to)) * (flag < 0 ? 0.17 : 0.38);
      let score = advance + gain(p.name, q && q.name, to);
      if (isCamp(to)) score += 0.45;
      if (mode !== "flip" && isHQ(to) && !q) score -= value[p.name];
      if (level >= 3 && score < 500) score -= replyRisk(view, from, to) * 0.9;
      consider(from, to, score);
    }
  });
  return best;
}

module.exports = { choose };
