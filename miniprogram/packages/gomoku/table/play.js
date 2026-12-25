const rules = require("../match");
const { boardPlay } = require("../../../utils/board-play");
const board = require("./board");
const haptics = require("../../../utils/haptics");

function windowInfo() {
  return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
}

function edges(area, { x, y }) {
  return [x < -1 && "west", x + area.board > area.width + 1 && "east",
    y < -1 && "north", y + area.board > area.height + 1 && "south"].filter(Boolean).join(" ");
}

// Both confirmation gestures must see the same turn, network and clock guards.
function canChoose(page) {
  const { game, data } = page;
  return page.live() && game && rules.canPlay(game) && !page.propInterrupted && !data.propTray &&
    !data.sheet && !data.busy && !data.disconnected && data.pendingPoint < 0 &&
    (!game.seconds || rules.clocks(game, page.now()).remaining > 0);
}

function submit(page, point) {
  haptics.tapMedium();
  if (page.game.code) return page.command("move", { point });
  page.local("move", point);
}

const play = {
  ...boardPlay(rules, board),

  updateBoard(g, patch, same) {
    patch.next = rules.color(g.moves.length);
    patch.area = board.area(windowInfo(), same && this.data.zoom, g, this.data.showCoords, this.data.propTray);
    if (!same || !this.data.area) {
      patch.zoom = false;
      patch.x = patch.y = 0;
      this.dragged = false;
      this.pan = null;
      this.focusTask = null;
    } else if (this.data.zoom && (patch.step !== this.data.step || patch.area.height !== this.data.area.height)) {
      this.position(patch, patch.area, patch.selected, this.pan);
    }
  },

  position(patch, area, selected, pan) {
    const target = board.focus(area, this.game.moves, selected, pan);
    const actual = this.pan;
    const task = this.focusTask = {};
    const { x, y } = this.data;
    if (actual && ((actual.x !== target.x && x === target.x) || (actual.y !== target.y && y === target.y))) {
      // Dragging changes the native view without updating its x/y bindings.
      // Commit the real position first so an identical target still generates a diff.
      const game = this.game;
      this.setData({ x: actual.x, y: actual.y }, () => {
        if (this.live() && this.game === game && this.focusTask === task) this.setData(target);
      });
    } else if (!pan || target.x !== pan.x || target.y !== pan.y) Object.assign(patch, target);
    patch.panEdges = edges(area, target);
    this.pan = target;
  },

  layoutBoard(zoom) {
    if (!this.game || this.game.phase === "waiting") return;
    const area = board.area(windowInfo(), zoom, this.game, this.data.showCoords, this.data.propTray);
    const patch = { area, zoom };
    this.position(patch, area, Math.max(this.data.selected, this.data.hint), null);
    this.setData(patch);
  },
  onResize() { this.layoutBoard(this.data.zoom); },
  zoomBoard() { this.layoutBoard(!this.data.zoom); },
  onPan(e) {
    if (!this.data.zoom) return;
    const { x, y, source } = e.detail;
    this.pan = { x, y };
    const panEdges = edges(this.data.area, this.pan);
    if (panEdges !== this.data.panEdges) this.setData({ panEdges });
    if (source) this.focusTask = null;
    if (source === "friction") this.inertiaUntil = Date.now() + 90;
  },

  touchStart(e) {
    this.touch = e.touches[0];
    this.dragged = e.touches.length !== 1 || (this.data.zoom && Date.now() < this.inertiaUntil);
  },
  touchMove(e) {
    const p = e.touches[0], start = this.touch;
    if (!start || !p || e.touches.length !== 1 ||
        Math.hypot(p.clientX - start.clientX, p.clientY - start.clientY) >= 6) this.dragged = true;
  },
  cancelTouch() { this.dragged = true; },
  tapCell(e) {
    if (this.dragged || !canChoose(this)) return;
    const point = Number(e.currentTarget.dataset.point);
    if (!board.cells[point]) return;
    if (this.game.moves.includes(point)) return this.toast("这里已有棋子，请换一个交点");
    this.cancelAnalysis();
    if (this.data.confirm && point !== this.data.selected) {
      this.setData({ selected: point, hint: -1 });
      this.playSound("pick");
      haptics.tapLight();
      return;
    }
    return submit(this, point);
  },
  confirmMove(e) {
    const { selected, confirm } = this.data;
    // A queued tap on the old button must never commit a newer selection.
    if (!confirm || selected < 0 || Number(e.currentTarget.dataset.point) !== selected ||
        !canChoose(this) || this.game.moves.includes(selected)) return;
    this.cancelAnalysis();
    return submit(this, selected);
  },
  cancelSelection(e) {
    if (!canChoose(this) || Number(e.currentTarget.dataset.point) !== this.data.selected) return;
    this.cancelAnalysis();
    this.setData({ selected: -1 });
    haptics.tapLight();
  },
  backToEnd() {
    if (!this.live() || this.game?.phase !== "result") return;
    this.stopReplay();
    this.seek(this.game.moves.length);
  },
  displayHint(hint) {
    const patch = { hint, selected: -1 };
    if (this.data.zoom) this.position(patch, this.data.area, hint, this.pan);
    this.setData(patch);
  },
};

module.exports = { play };
