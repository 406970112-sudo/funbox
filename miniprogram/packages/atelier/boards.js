// Isolated single-move samples. Never submit moves or use the viewer's room history for previews.
const { layout, travel } = require("../../utils/junqi-board");

// Use the same 1:1 stage as the landscape preview. Rebuilding its geometry on
// rotation must not select another piece or reset the already opened cells.
function armyLayout(size) {
  const info = { windowWidth: 375, windowHeight: 680, ...wx.getWindowInfo?.(), ...size };
  const { windowWidth: w, windowHeight: h, safeArea, screenHeight } = info;
  const inset = Math.max(0, safeArea && screenHeight ? screenHeight - safeArea.bottom : 24);
  const stage = w > h ? Math.min(h - inset - 44, w * .47, 400) : Math.min(w, h * (h <= 520 ? .48 : .55));
  return layout(info, { replayWidth: Math.floor(Math.max(64, stage * .704)) });
}
function army(scan, active, previous, point) {
  const area = previous?.area || armyLayout();
  const side = ["地雷","军旗","排长","连长","地雷","营长","团长","炸弹","工兵","地雷","连长","","炸弹","","旅长",
    "师长","旅长","","司令","军长","工兵","","排长","","工兵","团长","连长","营长","排长","师长"];
  const cells = side.concat([...side].reverse()).map((glyph, i) => glyph ?
    { glyph, side: i < 30 ? "blue" : "red", hidden: scan } : null);
  if (scan) {
    const seen = previous?.seen || [];
    const next = cells[point] && !seen.includes(point) ? point : cells.findIndex((c, i) => c && !seen.includes(i));
    const opened = next < 0 ? [] : previous ? [...seen, next] : [];
    for (const [i, cell] of cells.entries()) {
      if (!cell) continue;
      if (opened.includes(i)) cell.hidden = false;
      else cell.side = "neutral";
    }
    return { cells, area, seen: opened, last: previous ? next : -1, effect: "uncover" };
  }
  cells[32].glyph = "师长";
  if (active) { cells[27] = cells[32]; cells[32] = null; }
  return { cells, area, last: active ? 27 : -1, effect: "win", slide: travel(area, 32, 27) };
}

function chess(seal, active) {
  const pieces = { 0:"車", 3:"士", 4:"将", 5:"士", 19:"砲", 20:"象", 26:"馬", 35:"卒",
    49:"兵", 54:"兵", 62:"兵", 65:"炮", 73:"马", 83:"相", 84:"仕", 85:"帅", 86:"仕", 89:"车" };
  const move = seal ? [24, 22] : [65, 67];
  delete pieces[65];
  const to = move[active ? 1 : 0];
  pieces[to] = seal ? "车" : "炮";
  return { last: active ? to : -1, cells: Array.from({ length: 90 }, (_, id) => ({
    id, glyph: pieces[id] || "", side: id === to || id >= 45 ? "red" : "black", mark: id === to ? "last" : "",
    danger: id === 4 && active,
  })) };
}

function gomoku(active) {
  const axis = Array.from({ length: 15 }, (_, i) => (i + .5) * 100 / 15);
  const moves = [112,111,96,113,128,98,80,127];
  if (active) moves.push(144);
  return { axis, stones: moves.map((id, i) => ({
    id, side: i % 2 ? "white" : "black", x: axis[id % 15], y: axis[Math.floor(id / 15)],
  })) };
}

function tiles(ice, active) {
  const ranks = ice ? [1,1,3,3,5,5,8,8,12,12,16,16,19] : [2,3,4,6,7,8,11,11,11,16,17,18,19];
  if (active) ranks.push(19);
  return { tiles: ranks.map(n => ({ x: n % 10 - 1, y: Math.floor(n / 10) })) };
}

function board(p, active = false, previous, point) {
  switch (p?.key) {
    case "junqi": return army(p.id.endsWith("-scan"), active, previous, point);
    case "xiangqi": return chess(p.id.endsWith("-seal"), active);
    case "gomoku": return gomoku(active);
    case "sichuan": return tiles(p.id.endsWith("-ice"), active);
    default: return null;
  }
}
board.resizeArmy = (previous, size) => {
  const area = armyLayout(size);
  return { ...previous, area, slide: previous.slide ? travel(area, 32, 27) : "" };
};
module.exports = board;
