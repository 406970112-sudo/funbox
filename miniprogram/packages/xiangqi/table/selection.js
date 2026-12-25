const match = require("../match");
const board = require("../../../utils/xiangqi-board");
const rules = require("../../../utils/xiangqi-rules");
const haptics = require("../../../utils/haptics");
const { trace } = require("./trace");

function emptySelection() {
  return {
    selectionTitle: "", selectionHelp: "", invalidReason: "", invalidPoint: -1,
    rescue: false, rescuePoints: [], hintTrace: "",
  };
}

function canSelect(page) {
  const { game, data } = page;
  return !page.propInterrupted && page.live() && game && match.canPlay(game) &&
    !data.liveReview && !data.propTray && !data.busy && !data.disconnected && !data.sheet && data.pendingPoint < 0 &&
    (!game.seconds || match.clocks(game, page.now()).remaining > 0);
}

function picked(pos, step, id, check) {
  const targets = board.legalFrom(pos, id, step);
  if (!targets.length) return { selectionTitle: "这枚棋子暂时不能走", selectionHelp: "点其他棋子改选" };
  const { color, type } = pos[id];
  const glyph = rules.XIANGQI_LABELS[color][type];
  const captures = targets.filter(point => pos[point % 100]).length;
  return {
    selectionTitle: check ? "点标记位置应将" : glyph + " · 可走 " + targets.length + " 处",
    selectionHelp: !captures ? "点蓝点走棋" : captures === targets.length ? "点红圈吃子" : "蓝点可走，红圈可吃",
  };
}

function facing(pos) {
  const red = rules.getXiangqiKing(pos, "red");
  const black = rules.getXiangqiKing(pos, "black");
  if (!red || !black || red.col !== black.col) return false;
  for (let row = black.row + 1; row < red.row; row++) {
    if (pos[row * 9 + red.col]) return false;
  }
  return true;
}

// Called only after legalFrom has rejected the move. A geometrically valid
// move must have exposed our general, including the two generals facing.
function rejected(pos, side, from, to, check) {
  const red = side === "red";
  if (!pos[from]) return red ? "请先选红方棋子" : "请先选黑方棋子";
  const start = { row: Math.floor(from / 9), col: from % 9 };
  const move = rules.generateXiangqiPseudoMoves(pos, start).find(m => rules.square(m) === to);
  if (move) {
    if (facing(rules.applyXiangqiMove(pos, move))) return "将帅不能照面";
    if (check) return "正在被将军，请先应将";
    return red ? "这样走会让帅被将军" : "这样走会让将被将军";
  }
  const row = Math.floor(to / 9);
  const dx = Math.abs(to % 9 - start.col), dy = Math.abs(row - start.row);
  switch (pos[from].type) {
    case "H": return dx * dy === 2 ? "马腿被挡住了" : "马走日字";
    case "E":
      if (red ? row < 5 : row >= 5) return "相和象不能过河";
      return dx === 2 && dy === 2 ? "象眼被挡住了" : "相和象走田字";
    case "R": return dx && dy ? "车只能横走或竖走" : "车不能越过其他棋子";
    case "C":
      if (dx && dy) return "炮只能横走或竖走";
      return pos[to] ? "炮吃子要隔一枚棋子" : "炮不吃子时不能越子";
    case "P":
      if (red ? row > start.row : row < start.row) return "兵卒不能后退";
      return (red ? start.row < 5 : start.row >= 5) ? "兵卒每次只能走一步" : "未过河，只能向前一步";
    case "A": return "士仕在九宫内斜走一步";
    case "K": return "将帅在九宫内直走一步";
  }
}

function hintTitle(pos, side, move, check) {
  const next = rules.applyXiangqiMove(pos, move);
  const other = rules.opponent(side);
  const { reason } = rules.getXiangqiOutcome(next, other);
  const taken = pos[rules.square(move)];
  const why = reason || (check ? "解将" : rules.isXiangqiInCheck(next, other) ? "将军" :
    taken ? "吃" + rules.XIANGQI_LABELS[taken.color][taken.type] : "");
  return rules.getXiangqiMoveNotation(pos, move) + (why ? " · " + why : "");
}

const selection = {
  tapCell(e) {
    if (e.mark?.review || !canSelect(this)) return;
    const id = Number(e.currentTarget.dataset.point);
    if (!Number.isInteger(id) || id < 0 || id >= 90) return;
    this.cancelAnalysis();
    clearTimeout(this.invalidTimer);
    const { game, data } = this;
    const { selected, cells, check } = data;
    const pos = board.position(game.moves), step = game.moves.length;
    const side = board.color(step);
    if (id === selected) {
      return this.setData({ ...emptySelection(), ...board.selection(game, cells) });
    }
    if (pos[id]?.color === side) {
      this.setData({ ...emptySelection(), ...board.selection(game, cells, id), ...picked(pos, step, id, check) });
      this.playSound("pick");
      haptics.tapLight();
      return;
    }
    const point = selected * 100 + id;
    if (selected >= 0 && board.legalFrom(pos, selected, step).includes(point)) {
      if (data.invalidReason) this.setData({ invalidReason: "", invalidPoint: -1 });
      if (!pos[id]) haptics.tapMedium();
      if (game.code) return this.command("move", { point });
      return this.local("move", point);
    }
    // Keep the piece, its legal destinations and any hint through a mistap.
    this.setData({ invalidPoint: id, invalidReason: rejected(pos, side, selected, id, check) });
    this.invalidTimer = setTimeout(() => {
      if (this.live()) this.setData({ invalidReason: "", invalidPoint: -1 });
    }, 2000);
  },

  displayHint(hint) {
    if (!canSelect(this) || this.game.mode !== "ai" || !Number.isInteger(hint) || hint < 0) return;
    const { game, data } = this;
    const pos = board.position(game.moves), side = board.color(game.moves.length);
    const fromId = Math.floor(hint / 100);
    const move = rules.generateXiangqiLegalMoves(pos, side, { fromId }).find(m => board.encode(m) === hint);
    if (!move) return;
    clearTimeout(this.invalidTimer);
    this.setData({
      ...emptySelection(), ...board.selection(game, data.cells, fromId, hint % 100),
      selectionTitle: hintTitle(pos, side, move, data.check), selectionHelp: "点箭头处落子",
      hintTrace: trace(fromId, hint % 100, game.me === game.black, data.area?.width),
    });
  },

  toggleRescue() {
    if (!canSelect(this) || !this.data.check) return;
    this.cancelAnalysis();
    clearTimeout(this.invalidTimer);
    const { game, data } = this;
    const patch = { ...emptySelection(), ...board.selection(game, data.cells) };
    if (!data.rescue) {
      patch.rescue = true;
      // Logical IDs stay fixed even when the black player's cells are reversed.
      patch.rescuePoints = Array(90).fill(false);
      for (const point of board.legal(board.position(game.moves), game.moves.length)) {
        patch.rescuePoints[Math.floor(point / 100)] = true;
      }
    }
    this.setData(patch);
  },
};

module.exports = { selection, emptySelection };
