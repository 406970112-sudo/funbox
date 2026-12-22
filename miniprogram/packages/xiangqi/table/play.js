const rules = require("../match");
const board = require("../../../utils/xiangqi-board");
const { boardPlay } = require("../../../utils/board-play");
const { boardHeight } = require("../../../utils/board-view");
const haptics = require("../../../utils/haptics");

function area(game, notationOpen, propTray) {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const width = Math.floor(Math.min(560, info.windowWidth - 16, boardHeight(info, game, true, notationOpen, propTray) / 1.065));
  return { width, height: Math.round(width * 1.065) };
}

// Leave 3 px of clearance on both sides of the 86 px check badge.
function riverClear(cells, width) {
  const file = width * 0.86 / 8;
  return !cells.slice(36, 54).some((cell, i) =>
    cell.glyph && (Math.abs(i % 9 - 4) - 0.5) * file < 46);
}

const play = {
  ...boardPlay(rules, board),

  updateBoard(g, patch, same, advanced) {
    patch.area = area(g, same && this.data.notationOpen, this.data.propTray);
    if (same && patch.step === this.data.step) return;
    clearTimeout(this.effectTimer);
    patch.flash = "";
    patch.slideTo = -1;
    if (!advanced) return;
    const move = g.moves[patch.step - 1];
    const from = Math.floor(move / 100), to = move % 100;
    if (patch.check && !this.data.motionClass.includes("motion-off")) {
      patch.flash = "将军";
      patch.flashEdge = !riverClear(patch.cells, patch.area.width);
    }
    if (!this.data.motionClass && patch.step === this.data.step + 1) {
      const sign = g.me === g.black ? -100 : 100;
      const dx = (from % 9 - to % 9) * sign;
      const dy = (Math.floor(from / 9) - Math.floor(to / 9)) * sign;
      patch.slideTo = to;
      patch.slideStyle = "--dx:" + dx + "%;--dy:" + dy + "%";
    }
    if (patch.flash || patch.slideTo >= 0) this.effectTimer = setTimeout(() => {
      if (this.live()) this.setData({ flash: "", slideTo: -1 });
    }, 760);
  },

  layoutBoard() {
    if (!this.game || this.game.phase === "waiting") return;
    const patch = { area: area(this.game, this.data.notationOpen, this.data.propTray) };
    if (this.data.flash) patch.flashEdge = !riverClear(this.data.cells, patch.area.width);
    this.setData(patch);
  },
  onResize() { this.layoutBoard(); },

  tapCell(e) {
    if (this.propInterrupted) return;
    const g = this.game;
    if (!this.live() || !g || !rules.canPlay(g) || this.data.busy || this.data.disconnected || this.data.sheet ||
        this.data.pendingPoint >= 0 || (g.seconds && !rules.clocks(g, this.now()).remaining)) return;
    const id = Number(e.currentTarget.dataset.point);
    if (!Number.isInteger(id) || id < 0 || id >= 90) return;
    this.cancelAnalysis();
    const selected = this.data.selected;
    const position = board.position(g.moves);
    const point = selected * 100 + id;
    if (selected >= 0 && board.legalFrom(position, selected, g.moves.length).includes(point)) {
      if (!position[id]) haptics.tapMedium();
      if (g.code) return this.command("move", { point });
      return this.local("move", point);
    }
    if (id !== selected && position[id]?.color === rules.color(g.moves.length)) {
      this.setData(board.selection(g, this.data.cells, id));
      this.playSound("pick");
      haptics.tapLight();
    } else if (selected >= 0) this.setData(board.selection(g, this.data.cells));
  },
  displayHint(hint) {
    this.setData(board.selection(this.game, this.data.cells, Math.floor(hint / 100), hint % 100));
  },
  toggleNotation() {
    const g = this.game;
    if (g?.phase !== "result") return;
    const notationOpen = !this.data.notationOpen;
    const patch = { notationOpen, area: area(g, notationOpen) };
    if (notationOpen && !this.data.notationRows.length) {
      const moves = board.notations(g.moves);
      patch.notationRows = [];
      for (let i = 0; i < moves.length; i += 2) {
        patch.notationRows.push({ move: i + 1, number: i / 2 + 1, red: moves[i], black: moves[i + 1] || "" });
      }
    }
    this.setData(patch);
  },
  jumpMove(e) {
    this.stopReplay();
    this.seek(Number(e.currentTarget.dataset.step));
  },
};

module.exports = { play };
