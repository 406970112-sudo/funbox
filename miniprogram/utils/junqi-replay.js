// 线上坐标始终红方在下。规则局面按本机视角排列，red 是己方，blue 是对方。
const { battle, enemy } = require("./junqi-rules");
const { diagram, describe, sideOf } = require("./junqi-board");
const mineFirst = g => g.me !== g.black;
const rotate = (i, first) => first ? i : 59 - i;
const encode = ({from, to}, first) => (from < 0 ? 60 : rotate(from, first)) * 100 + rotate(to, first);
function decode(point, first) {
  const from = Math.floor(point / 100);
  return { from: from === 60 ? -1 : rotate(from, first), to: rotate(point % 100, first) };
}

function piece(key, first, id) {
  if (!key) return null;
  const side = key === "?" ? "" : sideOf(key[0] === "r" ? "red" : "blue", first);
  return { id, side, name: key.slice(1), hidden: key.length === 1, revealed: key.length > 1 };
}

// 每步只应用服务端公开的事件。不从未知军衔推断战果，也不向早期盘面回填后续情报。
function playback(g, step = g.moves.length) {
  const first = mineFirst(g);
  const initial = g.junqi.start.map((key, i) => piece(key, first, i));
  if (!first) initial.reverse();
  const frames = [{ board: initial, ply: 0, mode: g.variant, turn: first ? "red" : "blue", last: null }];
  for (let i = 0; i < step; i++) {
    const prev = frames[i], board = prev.board.slice();
    const { from, to } = decode(g.moves[i], first);
    const reveal = g.junqi.reveals?.[i] || {};
    const attacker = piece(reveal.attacker, first, board[from]?.id) || board[from];
    const defender = piece(reveal.defender, first, board[to]?.id) || board[to];
    const flags = [];
    const kind = from < 0 ? "flip" : battle(attacker.name, defender?.name);
    if (from >= 0) board[from] = null;
    board[to] = kind === "both" ? null : kind === "lose" || kind === "flip" ? defender : attacker;
    for (const [point, key] of Object.entries(reveal.flags || {})) {
      const index = rotate(Number(point), first);
      board[index] = piece(key, first, board[index]?.id);
      flags.push(board[index].side);
    }
    frames.push({ mode:g.variant, turn:enemy(prev.turn), ply:i+1, board, last:{ from,to,kind,flags,attacker,defender } });
  }
  return frames;
}

function history(g) {
  // 人机局也只向战绩页提供当时已知的信息。
  const first = mineFirst(g);
  const key = p => p ? (sideOf(p.side, first) === "red" ? "r" : "b") + p.name : "";
  const start = g.frames[0].board.map(p => !p?.hidden ? key(p) : g.variant === "flip" ? "?" : key(p)[0]);
  if (!first) start.reverse();
  const reveals = g.frames.slice(1).map((next,i) => {
    const {from,to,kind,flags} = next.last;
    const board = g.frames[i].board;
    if (kind === "move") return {};
    const event = { defender:key(board[to]) };
    if (from >= 0) event.attacker = key(board[from]);
    if (flags.length) {
      event.flags = {};
      next.board.forEach((p,j) => {
        if (p?.name === "军旗" && flags.includes(p.side)) event.flags[rotate(j,first)] = key(p);
      });
    }
    return event;
  });
  return { start, reveals };
}

function frame(g, step) {
  const state = g.frames[step], first = mineFirst(g);
  const move = step ? describe(g.frames[step-1], state, first) : null;
  return {
    step, cells:diagram(state, first), notation:move?.full || "开局", lastNote:move?.text || "",
    captured:!!move?.combat, lastTo:state.last?.to ?? -1, lastFrom:state.last?.from ?? -1,
  };
}

function rows(g) {
  const list = [];
  for (let i=1; i<g.frames.length; i++) {
    const note = describe(g.frames[i-1], g.frames[i], mineFirst(g)).note;
    if (i % 2) list.push({ move:i, number:(i+1)/2, red:note });
    else list[list.length-1].black = note;
  }
  return list;
}

module.exports = { mineFirst, encode, decode, playback, history, frame, rows };
