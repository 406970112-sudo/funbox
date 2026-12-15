const WHEEL_CUSTOM_KEY = "funbox.party.wheel.custom.v1";

const PIP_MAP = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const WHEEL_PRESETS = {
  food: {
    key: "food",
    label: "今天吃什么",
    items: ["重庆火锅", "炭火烧烤", "日式拉面", "韩式烤肉", "麻辣烫", "轻食沙拉", "螺蛳粉", "手作披萨"],
  },
  pay: {
    key: "pay",
    label: "谁来买单",
    items: ["玩家 1 买单", "玩家 2 买单", "玩家 3 买单", "玩家 4 买单", "大家 AA", "幸运免单"],
  },
  punish: {
    key: "punish",
    label: "聚会惩罚",
    items: ["唱两句歌", "夸右边的人", "喝一大口", "学表情包", "发个小红包", "免罚一次"],
  },
};

const WHEEL_COLORS = [
  "#4f7cff",
  "#ff7a6b",
  "#fbbf24",
  "#34d399",
  "#a78bfa",
  "#fb7185",
  "#38bdf8",
  "#fb923c",
  "#2dd4bf",
  "#f472b6",
  "#818cf8",
  "#facc15",
];

const WINDS = ["东", "南", "西", "北"];

function clampInt(val, min, max) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function buildDieFace(value) {
  const v = clampInt(value, 1, 6);
  const active = PIP_MAP[v] || PIP_MAP[1];
  const pips = [];
  for (let i = 0; i < 9; i += 1) {
    const on = active.includes(i);
    pips.push({
      index: i,
      on,
      red: on && (v === 1 || v === 4),
    });
  }
  return { value: v, pips };
}

function analyzeDiceRoll(values) {
  const list = Array.isArray(values) ? values.map((v) => clampInt(v, 1, 6)) : [];
  const total = list.reduce((acc, v) => acc + v, 0);
  const uniq = new Set(list);
  let pattern = "";
  let celebrate = false;

  if (list.length >= 3 && uniq.size === 1) {
    pattern = `豹子！全 ${list[0]}`;
    celebrate = true;
  } else if (list.length === 6 && uniq.size === 6) {
    pattern = "满堂红顺子 1–6！";
    celebrate = true;
  } else if (list.length >= 4 && uniq.size === list.length) {
    const sorted = [...list].sort((a, b) => a - b);
    let consecutive = true;
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i] !== sorted[i - 1] + 1) {
        consecutive = false;
        break;
      }
    }
    if (consecutive) {
      pattern = `${list.length} 连顺子！`;
      celebrate = true;
    }
  } else if (list.length === 2 && uniq.size === 1) {
    pattern = `对子 · 双 ${list[0]}`;
  }

  return {
    values: list,
    dice: list.map(buildDieFace),
    total,
    pattern,
    celebrate,
  };
}

function rollDiceValues(count = 3, rng = Math.random) {
  const n = clampInt(count, 1, 6);
  const values = [];
  for (let i = 0; i < n; i += 1) {
    values.push(Math.floor(rng() * 6) + 1);
  }
  return analyzeDiceRoll(values);
}

const RESTING_SLOTS = {
  1: [{ x: 50, y: 50 }],
  2: [{ x: 34, y: 50 }, { x: 66, y: 50 }],
  3: [{ x: 24, y: 52 }, { x: 50, y: 44 }, { x: 76, y: 54 }],
  4: [{ x: 32, y: 32 }, { x: 68, y: 34 }, { x: 34, y: 68 }, { x: 66, y: 66 }],
  5: [{ x: 24, y: 31 }, { x: 50, y: 29 }, { x: 76, y: 32 }, { x: 36, y: 68 }, { x: 64, y: 68 }],
  6: [{ x: 24, y: 31 }, { x: 50, y: 30 }, { x: 76, y: 31 }, { x: 24, y: 69 }, { x: 50, y: 70 }, { x: 76, y: 69 }],
};

function attachDiceCoords(dice, mode = "rest", prevDice = [], rng = Math.random) {
  const list = Array.isArray(dice) ? dice : [];
  const count = clampInt(list.length || 1, 1, 6);
  const slots = RESTING_SLOTS[count] || RESTING_SLOTS[3];

  if (mode === "roll") {
    // Scatter dice broadly inside the bounded arena [17..83]% x [20..80]% with spinning momentum
    return list.map((die, idx) => {
      const prev = prevDice[idx] || {};
      const prevRot = Number(prev.rot) || 0;
      const dir = (idx % 2 === 0 ? 1 : -1) * (rng() > 0.35 ? 1 : -1);
      const spin = dir * Math.round(135 + rng() * 195);
      // Use sector bias + wide jitter so dice bounce all over the box without piling on one spot
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const baseX = count <= 2 ? 24 + idx * 52 : 20 + col * 30;
      const baseY = count <= 3 ? 50 : 28 + row * 44;
      const jitterX = (rng() - 0.5) * 44;
      const jitterY = (rng() - 0.5) * 44;
      const x = Math.max(15, Math.min(85, Math.round(baseX + jitterX)));
      const y = Math.max(19, Math.min(81, Math.round(baseY + jitterY)));
      const scale = Number((0.92 + rng() * 0.22).toFixed(2));
      return { ...die, x, y, rot: prevRot + spin, scale };
    });
  }

  return list.map((die, idx) => {
    const slot = slots[idx] || { x: 50, y: 50 };
    const prev = prevDice[idx] || {};
    const prevRot = Number(prev.rot) || 0;
    // Settle to nearest full 360 turn plus slight natural tilt (-11..+11 deg)
    const baseTurn = Math.round(prevRot / 360) * 360;
    const naturalTilt = Math.round((rng() - 0.5) * 22);
    const x = Math.max(16, Math.min(84, Math.round(slot.x + (rng() - 0.5) * 5)));
    const y = Math.max(22, Math.min(78, Math.round(slot.y + (rng() - 0.5) * 5)));
    return { ...die, x, y, rot: baseTurn + naturalTilt, scale: 1 };
  });
}

function spinWheelTarget(items, currentAngle = 0, rng = Math.random) {
  const list = Array.isArray(items) ? items : [];
  if (list.length < 2) return null;
  const hitIndex = Math.floor(rng() * list.length);
  const sliceDeg = 360 / list.length;
  const targetMod = (360 - (hitIndex * sliceDeg + sliceDeg / 2)) % 360;
  const currentMod = ((currentAngle % 360) + 360) % 360;
  const delta = (targetMod - currentMod + 360) % 360;
  const nextAngle = currentAngle + 360 * 5 + delta;
  return {
    hitIndex,
    hitLabel: list[hitIndex],
    nextAngle,
  };
}

function normalizePlayerNames(names, count) {
  const n = clampInt(count, 2, 6);
  const src = Array.isArray(names) ? names : [];
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const raw = String(src[i] == null ? "" : src[i]).trim();
    out.push(raw || `玩家 ${i + 1}`);
  }
  return out;
}

function drawSeats(names, count = 4, rng = Math.random) {
  const list = normalizePlayerNames(names, count);
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  const useWinds = list.length === 4;
  return list.map((name, idx) => ({
    order: idx + 1,
    seatMark: useWinds ? WINDS[idx] : String(idx + 1),
    seatLabel: useWinds ? `${WINDS[idx]}位` : `${idx + 1}号位`,
    name,
    isDealer: idx === 0,
  }));
}

function formatSeatsCopyText(seats) {
  if (!Array.isArray(seats) || !seats.length) return "";
  const lines = ["你的功能盒 · 聚会抽签定庄结果："];
  seats.forEach((seat) => {
    lines.push(`${seat.seatLabel}：${seat.name}${seat.isDealer ? "（本局庄家 / 先手）" : ""}`);
  });
  return lines.join("\n");
}

function loadCustomWheelItems() {
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return null;
    const saved = wx.getStorageSync(WHEEL_CUSTOM_KEY);
    if (Array.isArray(saved) && saved.length >= 2) {
      return saved.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 12);
    }
  } catch (error) {
    // Ignore storage read errors.
  }
  return null;
}

function saveCustomWheelItems(items) {
  try {
    if (typeof wx === "undefined" || typeof wx.setStorageSync !== "function") return;
    if (Array.isArray(items) && items.length >= 2) {
      wx.setStorageSync(WHEEL_CUSTOM_KEY, items.slice(0, 12));
    }
  } catch (error) {
    // Ignore storage write errors.
  }
}

module.exports = {
  WHEEL_PRESETS,
  WHEEL_COLORS,
  buildDieFace,
  analyzeDiceRoll,
  rollDiceValues,
  attachDiceCoords,
  spinWheelTarget,
  normalizePlayerNames,
  drawSeats,
  formatSeatsCopyText,
  loadCustomWheelItems,
  saveCustomWheelItems,
};
