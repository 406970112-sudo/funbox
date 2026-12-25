const { chipFace } = require("../table/chips");

// 只使用炸金花图集中的整数面值。普通房间 1～20 分最多四枚，逐枚展示。
// 大额押注优先合并同面值，仍超过四组时改用百、十、个位并标出每组数量。
function chipsFor(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  function split(values) {
    let rest = amount;
    const groups = [];
    for (const value of values) {
      const count = Math.floor(rest / value);
      if (count) groups.push({ value, count });
      rest %= value;
    }
    return groups;
  }
  let chips = split([100, 50, 20, 10, 5, 2, 1]);
  if (chips.reduce((n, c) => n + c.count, 0) <= 4)
    chips = chips.flatMap(({ value, count }) => Array.from({ length: count }, () => ({ value, count: 1 })));
  else if (chips.length > 4) chips = split([100, 10, 1]);

  const packed = chips.some((c) => c.count > 1);
  const row = packed ? 0.8 : 0.555;
  const coords = [
    [],
    [[0, 0]],
    [
      [0, 0],
      [0.765, packed ? 0.045 : 0.178],
    ],
    [
      [0.412, 0],
      [0, packed ? 0.79 : 0.528],
      [0.824, packed ? 0.79 : 0.528],
    ],
    [
      [0, 0],
      [0.848, 0],
      [0, row],
      [0.848, row],
    ],
  ][chips.length];
  const width = 1 + Math.max(...coords.map(([x]) => x));
  const height = 0.75 + Math.max(...coords.map(([, y]) => y)) + (packed ? 0.132 : 0);
  const pieces = chips.map(({ value, count }, index) => {
    const [x, y] = coords[index];
    return {
      index,
      value,
      count,
      face: chipFace(value, (index * 2 + value) % 6),
      style: "left:" + ((100 * x) / width).toFixed(3) + "%;top:" + ((100 * y) / height).toFixed(3) + "%;",
    };
  });
  return {
    pieces,
    packed,
    ratio: height / width,
    style: "--units:" + width + ";--rows:" + height + ";",
    summary: pieces.map((c) => c.value + (c.count > 1 ? "×" + c.count : "")).join(" + "),
  };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const px = (x) => x.toFixed(2) + "px";

// 从本人两侧各取一到两个侧座，剩余座位都在桌面上方。
const sideSeats = { 3: 0, 4: 1, 5: 1, 6: 2, 7: 2, 8: 2 };
const topInset = { 3: 0.32, 5: 0.107, 7: 0.2, 8: 0.37 };

// 以牌桌为坐标系，落点跟随屏幕上的牌扇和头像，不能用服务端座位号判断左右。
function stakeMarkers(data, boxes = [], flying = []) {
  if (data.mode !== "table" || data.done) return [];
  const { me, count: n, others, players } = data;
  const [board, seats, backs, own, portraits, self] = boxes;
  const measured = !!(
    board?.width &&
    board.height &&
    seats?.length === n - 1 &&
    backs?.length === 3 * (n - 1) &&
    own?.length === 3
  );
  const w = measured ? board.width : 390;
  // 首帧还没有牌扇尺寸时，按接近正方形的矮桌预留空间。
  const h = measured ? board.height : w;
  const ownTop =
    measured && own.every((c) => c?.width && c.height && Number.isFinite(c.top))
      ? Math.min(...own.map((c) => c.top)) - board.top
      : null;
  const compact = n >= 7;
  const diameter = Math.max(29, Math.min(w * (compact ? 0.101 : 0.111), h * (compact ? 0.091 : 0.105), 49));
  const stride = Math.round(250 / Math.max(4, n - 2));
  const markers = [];
  for (const p of players) {
    if (p.banker || !p.wager) continue;
    const group = chipsFor(p.wager);
    if (!group) continue;
    const mine = p.i === me;
    const index = others.findIndex((q) => q.i === p.i);
    const slot = index + 1;
    const side = !mine && Math.min(slot, n - slot) <= sideSeats[n];
    const seat = others[index];
    const width =
      group.pieces.length > 1
        ? Math.min(w * (mine ? 0.184 : compact ? 0.14 : 0.149), diameter * (mine ? 1.84 : 1.405))
        : diameter * (mine ? 1.1 : 1);
    // 多排带倍数的筹码较高，矮屏上预留桌心提示和自己牌扇的空间。
    const heightLimit = h * (mine ? 0.157 : 0.1);
    // 4、5 人桌的侧座与本人的落点接近同一高度，给双方的叠筹留缝。
    const widthLimit =
      mine && group.packed && (n === 4 || n === 5)
        ? 0.148 * w
        : side
          ? (group.packed ? (n >= 6 ? 0.11 : 0.122) : 0.135) * w
          : w;
    const d = group.packed || !measured ? Math.min(width, heightLimit / group.ratio, widthLimit) : width;
    const tall = d * group.ratio;
    const k = !mine && measured ? seats.findIndex((el) => Number(el.dataset?.seat) === p.i) : -1;
    const cards = measured && (mine || k >= 0) ? (mine ? own : backs.slice(3 * k, 3 * k + 3)) : [];
    const portrait = measured && (mine ? self : portraits?.[k]);
    let ox = mine ? 0.09 * w : (seat.x * w) / 100;
    let oy = mine ? h * 1.08 : (seat.y * h) / 100 + h * 0.052;
    if (portrait?.width) {
      ox = portrait.left + portrait.width / 2 - board.left;
      oy = portrait.top + portrait.height / 2 - board.top;
    }
    let x = mine ? w / 2 : (seat.x * w) / 100,
      y = mine ? 0.725 * h - tall / 2 : (seat.y * h) / 100 + (compact ? 0.185 : 0.212) * h;
    const fan = cards[1];
    const valid = fan?.width && cards.every((c) => c?.width && c.height);
    if (valid) {
      x = fan.left + fan.width / 2 - board.left;
      y = fan.top + fan.height / 2 - board.top;
    }
    if (mine) {
      if (ownTop !== null) y = ownTop - tall / 2 - clamp(h * 0.038, 12, 24);
    } else if (!side) {
      x += (w / 2 - x) * (topInset[n] ?? 0.19);
      const bottom = valid
        ? Math.max(...cards.map((c) => c.top + c.height)) - board.top
        : h * (seat.y / 100 + (n === 3 ? 0.36 : compact ? 0.26 : 0.3));
      y = bottom + tall / 2 + clamp(h * (n === 6 || n === 8 ? 0.019 : 0.028), 7, 17);
    } else {
      const near = x < w / 2;
      const gap = Math.min(0.016 * w, 8);
      const inset = (compact ? 0.292 : 0.308) * w + (valid ? 0 : gap);
      x = near ? inset : w - inset;
      if (valid) {
        const region = seats[k];
        const left = Math.min(region.left, ...cards.map((c) => c.left)) - board.left;
        const right =
          Math.max(region.left + region.width, ...cards.map((c) => c.left + c.width)) - board.left;
        x = near ? Math.max(x, right + d / 2 + gap) : Math.min(x, left - d / 2 - gap);
      }
      if (compact) y += !valid && seat.y < 50 ? 0.04 * h : -0.021 * h;
      else if (n === 6) y += y > h * 0.5 ? -h * 0.006 : Math.min(h * 0.039, d * 0.44);
      else y = Math.max(y - h * 0.005, h / 2 + Math.min(0.06 * w, 0.035 * h) + tall / 2 + 8);
      if (group.packed && n === 6 && y < h / 2) y = Math.min(y, h * 0.43 - tall / 2);
      if (compact && ownTop !== null && y > h / 2) y = Math.min(y, ownTop - tall / 2 - gap);
    }
    const order = flying.indexOf(p.i);
    const delay = order < 0 ? 0 : 48 + order * stride;
    const pos = measured
      ? "--x:" +
        px(x) +
        ";--y:" +
        px(y) +
        ";--d:" +
        px(d) +
        ";--tall:" +
        px(tall) +
        ";--ox:" +
        px(ox - x) +
        ";--oy:" +
        px(oy - y) +
        ";"
      : "--x:" +
        (x * 100) / w +
        "%;--y:" +
        (y * 100) / h +
        "%;--d:" +
        (d * 100) / w +
        "vw;--tall:" +
        (tall * 100) / w +
        "vw;--ox:" +
        ((ox - x) * 100) / w +
        "vw;--oy:" +
        ((oy - y) * 0.71 * 100) / h +
        "vh;";
    const marker = {
      seat: p.i,
      mine,
      owner: mine ? "我" : p.name,
      amount: p.wager,
      group,
      fly: order >= 0,
      delay,
      style: pos + "--tilt:" + (!mine && slot < n / 2 ? -1 : 1) + ";",
    };
    if (measured) Object.assign(marker, { x: x + board.left, y: y + board.top });
    markers.push(marker);
  }
  return markers;
}

module.exports = { chipsFor, stakeMarkers };
