// Build a classic script so the prototype can run from file:// without a server.
const fs = require("node:fs");
const path = require("node:path");

// The UI owns a single array of moves, each encoded as from * 100 + to.
// IDs always use a red-at-bottom board, including when viewed from black.
function createModel(rules, board, ai) {
  const { position, notations, color } = board;
  const valid = id => Number.isInteger(id) && id >= 0 && id < 90;
  const decode = point => ({ from: Math.floor(point / 100), to: point % 100 });
  const ended = moves => !!rules.getXiangqiOutcome(position(moves), color(moves.length)).reason;

  function frame(moves = [], step = moves.length, selected = -1, hint = -1, flipped = false) {
    step = Math.min(moves.length, Math.max(0, Math.trunc(step) || 0));
    const turn = color(step);
    const { winner, reason } = rules.getXiangqiOutcome(position(moves, step), turn);
    const game = { moves, me: 0, black: flipped ? 0 : 1 };
    return {
      ...board.diagram(game, step, reason ? -1 : selected, reason ? -1 : hint),
      ...decode(step ? moves[step - 1] : -1),
      turn, winner, reason, draw: !winner && !!reason,
    };
  }

  function targets(moves, from) {
    if (!valid(from) || ended(moves)) return [];
    return board.legalFrom(position(moves), from, moves.length).map(point => point % 100);
  }

  // These messages only explain rejections. The mini-program decides legality.
  function explain(moves, from, to) {
    if (ended(moves)) return "本局已结束";
    if (!valid(from) || !valid(to)) return "请点棋盘上的交叉点";
    const pos = position(moves);
    const side = color(moves.length);
    const piece = pos[from];
    if (piece?.color !== side) return side === "red" ? "请先选红方棋子" : "请先选黑方棋子";
    if (pos[to]?.color === side) return "这里已有己方棋子";
    if (targets(moves, from).includes(to)) return "";
    const start = { row: Math.floor(from / 9), col: from % 9 };
    const candidate = rules.generateXiangqiPseudoMoves(pos, start).find(m => rules.square(m) === to);
    if (candidate) {
      const next = rules.applyXiangqiMove(pos, candidate);
      const red = rules.getXiangqiKing(next, "red");
      const black = rules.getXiangqiKing(next, "black");
      if (red.col === black.col) {
        let id = rules.square(black) + 9;
        while (id < rules.square(red) && !next[id]) id += 9;
        if (id === rules.square(red)) return "将帅不能照面";
      }
      if (rules.isXiangqiInCheck(pos, side)) return "正在被将军，请先应将";
      return side === "red" ? "这样走会让帅被将军" : "这样走会让将被将军";
    }
    const dx = Math.abs(to % 9 - start.col);
    const row = Math.floor(to / 9);
    const dy = Math.abs(row - start.row);
    const red = side === "red";
    switch (piece.type) {
      case "H": return dx * dy === 2 ? "马腿被挡住了" : "马走日字";
      case "E":
        if (red ? row < 5 : row >= 5) return "相和象不能过河";
        return dx === 2 && dy === 2 ? "象眼被挡住了" : "相和象走田字";
      case "R": return dx && dy ? "车只能横走或竖走" : "车不能越过其他棋子";
      case "C":
        if (dx && dy) return "炮只能横走或竖走";
        return pos[to] ? "炮吃子要隔一枚棋子" : "炮不吃子时不能越子";
      case "P": {
        if (red ? row > start.row : row < start.row) return "兵卒不能后退";
        const crossed = red ? start.row < 5 : start.row >= 5;
        return crossed ? "兵卒每次只能走一步" : "未过河，只能向前一步";
      }
      case "A": return "士和仕只能在九宫内斜走一步";
      case "K": return "将帅只能在九宫内横走或竖走一步";
    }
  }

  function move(moves, from, to) {
    if (!targets(moves, from).includes(to)) return false;
    moves.push(from * 100 + to);
    return true;
  }

  function undo(moves, side = "red") {
    const count = color(moves.length) === side ? 2 : 1;
    if (moves.length < count) return false;
    moves.splice(-count);
    return true;
  }

  async function suggest(moves, level = "medium", isCurrent = () => true) {
    if (!isCurrent() || ended(moves)) return null;
    const start = position(moves);
    const active = () => isCurrent() && position(moves) === start;
    const choice = await ai.chooseXiangqiAiMoveAsync(start, color(moves.length), level, active);
    return choice && active() ? decode(board.encode(choice)) : null;
  }

  return { frame, targets, explain, move, undo, suggest, notations, position };
}

function build() {
  const source = file => fs.readFileSync(path.join(__dirname, "../../miniprogram", file), "utf8");
  // Each module has exactly one dependency at most. Supply the same rules
  // instance to the diagram and the search so they share repetition history.
  return `// Built from the current mini-program chess rules and AI.
globalThis.XQ = (() => {
  function load(init) {
    const module = { exports: {} };
    init(module, module.exports, name => {
      if (name.endsWith("/xiangqi-rules")) return rules;
      throw new Error("Unknown module " + name);
    });
    return module.exports;
  }
  const rules = load((module, exports, require) => {
${source("utils/xiangqi-rules.js")}
  });
  const board = load((module, exports, require) => {
${source("utils/xiangqi-board.js")}
  });
  const ai = load((module, exports, require) => {
${source("packages/xiangqi/ai.js")}
  });
  return (${createModel})(rules, board, ai);
})();
`;
}

module.exports = { build };
