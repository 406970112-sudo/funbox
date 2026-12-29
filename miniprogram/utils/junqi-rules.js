// 双人陆战棋。红方在下，索引由左上角开始，按行递增。
const rank = { 工兵: 1, 排长: 2, 连长: 3, 营长: 4, 团长: 5, 旅长: 6, 师长: 7, 军长: 8, 司令: 9 };
const troops = [
  "司令", "军长", "师长", "师长", "旅长", "旅长", "团长", "团长", "营长", "营长",
  "连长", "连长", "连长", "排长", "排长", "排长", "工兵", "工兵", "工兵",
];
const army = [...troops,"军旗","炸弹","炸弹","地雷","地雷","地雷"];
const enemy = side => side === "red" ? "blue" : "red";
const valid = i => Number.isInteger(i) && i >= 0 && i < 60;
const isCamp = i => [11, 13, 17, 21, 23, 36, 38, 42, 46, 48].includes(i);
const isHQ = i => [1, 3, 56, 58].includes(i);
const edges = [];
const roads = Array.from({ length: 60 }, () => []);
const tracks = Array.from({ length: 60 }, () => []);

function connect(a, b, rail) {
  edges.push({ a, b, rail });
  roads[a].push(b);
  roads[b].push(a);
  if (rail) {
    tracks[a].push(b);
    tracks[b].push(a);
  }
}

for (let i = 0; i < 60; i++) {
  const x = i % 5, y = Math.floor(i / 5);
  if (x < 4) connect(i, i + 1, [1, 5, 6, 10].includes(y));
  if (y === 11) continue;
  // 山界只有左、中、右三条铁路可以通行。
  if (y === 5 && x % 2) continue;
  connect(i, i + 5, y === 5 || (y >= 1 && y <= 9 && (x === 0 || x === 4)));
  if (x > 0 && (isCamp(i) || isCamp(i + 4))) connect(i, i + 4, false);
  if (x < 4 && (isCamp(i) || isCamp(i + 6))) connect(i, i + 6, false);
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

// 先放军旗，再从合法位置抽取雷、炸弹，避免重试到碰巧满足布阵限制。
function formation() {
  const names = Array(30).fill("");
  names[Math.random() < 0.5 ? 1 : 3] = "军旗";
  const free = shuffle(names.map((_, i) => i).filter(i => !isCamp(i) && !names[i]));
  free.filter(i => i < 10).slice(0, 3).forEach(i => { names[i] = "地雷"; });
  free.filter(i => i < 25 && !names[i]).slice(0, 2).forEach(i => { names[i] = "炸弹"; });
  const rest = shuffle(troops.slice());
  free.forEach(i => { if (!names[i]) names[i] = rest.pop(); });
  return names;
}

function create(mode = "dark") {
  const board = Array(60).fill(null);
  for (const side of ["blue", "red"]) {
    formation().forEach((name, i) => {
      if (!name) return;
      const pos = side === "blue" ? i : 59 - i;
      // hidden 是本机红方看到的牌背，revealed 表示双方都知道身份。
      board[pos] = {
        id: pos, side, name, revealed: mode === "open",
        hidden: mode === "flip" || (mode === "dark" && side === "blue"),
      };
    });
  }
  if (mode === "flip") {
    const bag = shuffle(board.filter(Boolean));
    board.forEach((p, i) => { if (p) board[i] = { ...bag.pop(), id: i }; });
  }
  return { mode, board, turn: "red", winner: "", reason: "", ply: 0, quiet: 0, last: null };
}

function legalSetup(name, pos) {
  if (name === "军旗") return isHQ(pos);
  if (name === "地雷") return pos >= 50;
  if (name === "炸弹") return pos >= 35;
  return true;
}

function swap(state, a, b) {
  if (state.winner || state.ply || state.mode === "flip" || !valid(a) || !valid(b) ||
    a === b || a < 30 || b < 30 || isCamp(a) || isCamp(b)) return null;
  const p = state.board[a], q = state.board[b];
  if (!p || !q || p.side !== "red" || q.side !== "red" ||
    !legalSetup(p.name, b) || !legalSetup(q.name, a)) return null;
  const board = state.board.slice();
  board[a] = q;
  board[b] = p;
  return { ...state, board };
}

function targets(state, from) {
  const { mode, board, turn } = state;
  const p = valid(from) && board[from];
  if (state.winner || !p || (mode === "flip" ? p.hidden : isHQ(from)) ||
    p.side !== turn || p.name === "地雷" || p.name === "军旗") return [];
  const destinations = new Set(roads[from]);
  // 铁路上工兵可转弯，其余棋子保持最初的方向。占位会截断整段路线。
  const visited = new Set([from]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const pos = queue[i];
    for (const to of tracks[pos]) {
      if (visited.has(to)) continue;
      if (p.name !== "工兵" && to % 5 !== from % 5 && Math.floor(to / 5) !== Math.floor(from / 5)) continue;
      visited.add(to);
      destinations.add(to);
      if (!board[to]) queue.push(to);
    }
  }
  return Array.from(destinations).filter(i => {
    const q = board[i];
    if (!q) return true;
    if (isCamp(i) || (mode === "flip" && q.hidden)) return false;
    return q.side !== turn;
  });
}

function battle(a, b) {
  if (!b) return "move";
  if (b === "军旗") return "flag";
  if (a === "炸弹" || b === "炸弹" || a === b) return "both";
  if (b === "地雷") return a === "工兵" ? "win" : "lose";
  return rank[a] > rank[b] ? "win" : "lose";
}

function canAct(state) {
  return state.board.some((p, i) => p && ((state.mode === "flip" && p.hidden) ||
    (p.side === state.turn && targets(state, i).length > 0)));
}

const reveal = p => ({ ...p, hidden: false, revealed: true });

function play(state, move) {
  if (state.winner || !move || !valid(move.to)) return null;
  const { from, to } = move;
  const board = state.board.slice();
  const defender = board[to];
  const flags = [];
  let kind;
  if (from === -1) {
    if (state.mode !== "flip" || !defender || !defender.hidden) return null;
    kind = "flip";
    board[to] = reveal(defender);
  } else {
    if (!targets(state, from).includes(to)) return null;
    const attacker = board[from];
    kind = battle(attacker.name, defender && defender.name);
    board[from] = null;
    if (kind === "move") board[to] = attacker;
    else if (kind === "both") board[to] = null;
    else board[to] = reveal(kind === "lose" ? defender : attacker);
    for (const p of [attacker, defender]) {
      if (!p || p.name !== "司令" || (board[to] && board[to].id === p.id)) continue;
      const flag = board.findIndex(q => q && q.side === p.side && q.name === "军旗" && !q.revealed);
      if (flag >= 0) {
        board[flag] = reveal(board[flag]);
        flags.push(p.side);
      }
    }
  }
  const next = {
    ...state, board, turn: enemy(state.turn), ply: state.ply + 1,
    quiet: kind === "move" ? (state.quiet || 0) + 1 : 0,
    last: { from, to, kind, flags },
  };
  if (kind === "flag" || !canAct(next)) {
    next.winner = state.turn;
    next.reason = kind === "flag" ? "夺取军旗" : "无棋可走";
  } else if (next.quiet >= 60) {
    next.winner = "draw";
    next.reason = "连续 60 手未交战";
  }
  return next;
}

module.exports = { army, create, targets, play, swap, isCamp, isHQ, edges, rank, battle, enemy, legalSetup };
