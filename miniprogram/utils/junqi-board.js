const { edges, isHQ, isCamp } = require("./junqi-rules");

const variantName = { dark: "暗棋", open: "明棋", flip: "翻棋" };
const colorName = { red: "红方", blue: "蓝方" };
const column = i => "ABCDE"[i % 5];
const row = i => 12 - Math.floor(i / 5);
const at = i => column(i) + row(i);
const xy = (i, dx, dy) => [i % 5 * dx, (12 - row(i) + (i >= 30 ? .63 : 0)) * dy];
const px = x => x.toFixed(2) + "px";
const position = (x, y) => "left:" + px(x) + ";top:" + px(y) + ";";

// Match the heights of the native player, toolbar and replay cards. The rail
// endpoints and the touch targets use the same coordinates at every size.
function layout(info, { phase, online, notationOpen, liveReview, showCoords, talkEnabled, incoming, replayWidth }) {
  const { windowHeight: h, windowWidth: w, safeArea, screenHeight } = info;
  const foot = Math.max(10, (safeArea && screenHeight - safeArea.bottom) || 0);
  const small = h <= 640, compact = h <= 700, brief = online || h < 690;
  const gap = compact ? 6 : 8;
  const player = small ? 49 : compact ? 56 : 62;
  const toolbar = small ? 50 : compact ? 56 : 62;
  // 短屏收到申请时，已禁用的聊天栏临时让位给回复按钮。
  const hideTalk = incoming && h <= 590;
  const extra = online && talkEnabled && !hideTalk ? (compact ? 50 : 58) : brief ? 0 : 39;
  let cards = player * 2 + toolbar + extra + gap * (extra ? 4 : 3);
  if (phase === "deploy") cards = player * 2 + 48 + 3 * gap;
  if (phase === "result" || liveReview) {
    const list = h <= 525 ? 36 : small ? 70 : 104;
    cards = (liveReview ? 54 : compact ? 56 : 76) + (compact ? 82 : 90) +
      (liveReview || notationOpen ? list : 0) + (liveReview ? 0 : 48 + gap) + gap * 2;
  }
  if (online && phase === "result") cards += compact ? 68 : 81;
  if (incoming && phase === "playing") cards += (h <= 525 ? 108 : compact ? 132 : 142) - toolbar;
  if (liveReview && online && talkEnabled) cards += extra + gap;
  const width = replayWidth || Math.min(560, w - (w < 375 ? 18 : 28));
  const height = replayWidth ? Math.round(width * 1.35) : Math.max(263, Math.min(width * 1.52, Math.floor(h - foot - gap - cards - 3)));
  const inset = showCoords ? 14 : 7;
  const dx = (width - 2 * inset) / 5, dy = (height - 2 * inset) / 12.63;
  const size = Math.min(dx * .266, dy * .49, 23);
  const points = Array.from({ length: 60 }, (_, i) => {
    const [x, y] = xy(i, dx, dy);
    return { i, label: at(i), camp: isCamp(i), hq: isHQ(i),
      col: i < 5 ? column(i) : "", row: i % 5 === 0 ? row(i) : "",
      style: position(x, y) };
  });
  const paths = edges.map(({ a, b, rail }, index) => {
    const [x, y] = xy(a, dx, dy), [u, v] = xy(b, dx, dy);
    const length = Math.sqrt((x-u)**2 + (y-v)**2);
    return { index, rail, style: position(x + dx / 2, y + dy / 2) +
      "width:" + px(length) + ";transform:rotate(" + Math.atan2(v-y, u-x) + "rad);" };
  });
  return {
    width, height, brief, points, paths, dx, dy,
    style: "width:" + width + "px;height:" + height + "px;font-size:" + px(size) +
      ";--dx:" + px(dx) + ";--dy:" + px(dy) + ";--inset:" + inset + "px;",
  };
}

function sideOf(side, first) {
  return first ? side : side === "red" ? "blue" : "red";
}

// Only send visible information to WXML, even when reading the move log.
function diagram(state, first, reveal = false) {
  return state.board.map(p => {
    if (!p) return null;
    const hidden = p.hidden && !reveal;
    const side = hidden && state.mode === "flip" ? "neutral" : sideOf(p.side, first);
    return { side, hidden, glyph: hidden ? "" : p.name };
  });
}

function describe(prev, next, first) {
  const { from, to, kind, flags } = next.last;
  const officer = next.last.attacker || prev.board[from], guard = next.last.defender || prev.board[to];
  const end = at(to), flip = kind === "flip";
  const combat = !!guard && !flip;
  const color = colorName[sideOf(prev.turn, first)];
  const name = flip ? guard.name : officer.hidden && !combat ? "暗子" : officer.name;
  const actor = flip ? colorName[sideOf(guard.side, first)] + name : name;
  const note = flip ? "翻出" + actor : name + " " + at(from) + " → " + end;
  let clash = "";
  if (combat) {
    if (kind === "flag") clash = "夺取军旗";
    else if (kind === "both") clash = name + "与" + guard.name + "同归于尽";
    else if (kind === "win" && guard.name === "地雷") clash = "工兵排雷";
    else if (kind === "win") clash = name + "吃掉" + guard.name;
    else clash = name + "不敌" + guard.name;
  }
  const announcement = flags.length ? (flags.length > 1 ? "双方" : colorName[sideOf(flags[0], first)]) + "亮旗" : "";
  return { combat, note, clash, announcement, full: color + " · " + (clash || note), text: clash || note };
}

function travel(area, from, to) {
  const a = xy(from, area.dx, area.dy), b = xy(to, area.dx, area.dy);
  return "--tx:" + px(a[0]-b[0]) + ";--ty:" + px(a[1]-b[1]) + ";";
}

module.exports = { layout, at, variantName, colorName, diagram, describe, sideOf, travel };
