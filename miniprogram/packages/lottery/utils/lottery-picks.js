const { getGameMeta, getCheckerConfig, evaluateTicket } = require("./lottery-format");

const PICKS_STORAGE_KEY = "funbox.lottery.picks.v1";
const MAX_PICKS_PER_GAME = 20;

function padTwo(val) {
  const n = Number(String(val || "").trim());
  if (!Number.isFinite(n)) return String(val || "").trim();
  return String(n).padStart(2, "0");
}

function normDigit(val) {
  const n = Number(String(val || "").trim());
  if (!Number.isFinite(n)) return String(val || "").trim();
  return String(n);
}

function sampleUnique(pool, count, rng = Math.random) {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count).sort((a, b) => Number(a) - Number(b));
}

function generateRandomSelection(game, rng = Math.random) {
  const config = getCheckerConfig(game);
  if (config.mode === "pool") {
    return {
      front: sampleUnique(config.frontNumbers, config.frontCount, rng),
      back: config.backCount > 0 ? sampleUnique(config.backNumbers, config.backCount, rng) : [],
    };
  }
  const positions = config.positions.map(() => {
    const idx = Math.floor(rng() * config.digitNumbers.length);
    return config.digitNumbers[idx];
  });
  if (config.mode === "qxc") {
    const backIdx = Math.floor(rng() * config.backNumbers.length);
    return { positions, back: [config.backNumbers[backIdx]] };
  }
  return { positions };
}

function normalizeSelection(game, selection = {}) {
  const config = getCheckerConfig(game);
  if (config.mode === "pool") {
    const front = Array.from(new Set((selection.front || []).map(padTwo))).sort((a, b) => Number(a) - Number(b));
    const back = Array.from(new Set((selection.back || []).map(padTwo))).sort((a, b) => Number(a) - Number(b));
    return { front, back };
  }
  const positions = config.positions.map((_, idx) => {
    const v = selection.positions && selection.positions[idx];
    return v !== undefined && v !== null && String(v).trim() !== "" ? normDigit(v) : "";
  });
  if (config.mode === "qxc") {
    const b = selection.back && selection.back[0];
    return { positions, back: b !== undefined && b !== null && String(b).trim() !== "" ? [normDigit(b)] : [] };
  }
  return { positions };
}

function isSelectionComplete(game, selection = {}) {
  const config = getCheckerConfig(game);
  const norm = normalizeSelection(game, selection);
  if (config.mode === "pool") {
    return norm.front.length === config.frontCount && norm.back.length === config.backCount;
  }
  const posDone = norm.positions.length === config.positions.length && norm.positions.every((v) => v !== "");
  if (config.mode === "qxc") {
    return posDone && norm.back.length === 1;
  }
  return posDone;
}

function selectionKey(game, selection = {}) {
  const config = getCheckerConfig(game);
  const norm = normalizeSelection(game, selection);
  if (config.mode === "pool") {
    return `${norm.front.join(",")}|${norm.back.join(",")}`;
  }
  if (config.mode === "qxc") {
    return `${norm.positions.join(",")}|${norm.back.join(",")}`;
  }
  return norm.positions.join(",");
}

function formatSelectionText(game, selection = {}) {
  const config = getCheckerConfig(game);
  const norm = normalizeSelection(game, selection);
  if (config.mode === "pool") {
    const f = norm.front.join(" ");
    return norm.back.length ? `${f} + ${norm.back.join(" ")}` : f;
  }
  const p = norm.positions.join(" ");
  if (config.mode === "qxc" && norm.back.length) {
    return `${p} + ${norm.back[0]}`;
  }
  return p;
}

function readAllVault() {
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return {};
    const raw = wx.getStorageSync(PICKS_STORAGE_KEY);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch (error) {
    return {};
  }
}

function writeAllVault(map) {
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(PICKS_STORAGE_KEY, map);
    }
  } catch (error) {
    // Ignore storage write errors on restricted runtimes.
  }
}

function loadSavedPicks(game) {
  const meta = getGameMeta(game);
  const all = readAllVault();
  const list = Array.isArray(all[meta.game]) ? all[meta.game] : [];
  return list.filter((item) => item && item.id && item.selection);
}

function savePick(game, selection, note = "") {
  const meta = getGameMeta(game);
  if (!isSelectionComplete(meta.game, selection)) {
    return { ok: false, reason: "incomplete", picks: loadSavedPicks(meta.game) };
  }
  const norm = normalizeSelection(meta.game, selection);
  const key = selectionKey(meta.game, norm);
  const all = readAllVault();
  const current = Array.isArray(all[meta.game]) ? all[meta.game] : [];

  if (current.some((item) => item && item.key === key)) {
    return { ok: false, reason: "duplicate", picks: current };
  }

  const now = Date.now();
  const cleanNote = String(note || "").trim().slice(0, 14) || `守号 #${current.length + 1}`;
  const entry = {
    id: `${meta.game}-${now}-${Math.floor(Math.random() * 1000)}`,
    key,
    note: cleanNote,
    selection: norm,
    createdAt: now,
    updatedAt: now,
  };
  const next = [entry, ...current].slice(0, MAX_PICKS_PER_GAME);
  all[meta.game] = next;
  writeAllVault(all);
  return { ok: true, entry, picks: next };
}

function removePick(game, id) {
  const meta = getGameMeta(game);
  const all = readAllVault();
  const current = Array.isArray(all[meta.game]) ? all[meta.game] : [];
  const next = current.filter((item) => item && item.id !== id);
  all[meta.game] = next;
  writeAllVault(all);
  return next;
}

function buildSavedPickBalls(game, selection, draw) {
  const meta = getGameMeta(game);
  const config = getCheckerConfig(meta.game);
  const norm = normalizeSelection(meta.game, selection);
  const balls = [];

  if (config.mode === "pool") {
    const drawFront = new Set((draw && draw.front || []).map(padTwo));
    const drawBack = new Set((draw && draw.back || []).map(padTwo));
    norm.front.forEach((n, idx) => {
      const hit = Boolean(draw) && (drawFront.has(n) || (meta.game === "qlc" && drawBack.has(n)));
      balls.push({
        key: `f-${idx}`,
        n,
        kind: draw ? (hit ? meta.frontKind : "dim") : meta.frontKind,
        hit,
      });
    });
    if (norm.back.length) {
      balls.push({ key: "sep", sep: true });
      norm.back.forEach((n, idx) => {
        const hit = Boolean(draw) && drawBack.has(n);
        balls.push({
          key: `b-${idx}`,
          n,
          kind: draw ? (hit ? meta.backKind : "dim") : meta.backKind,
          hit,
        });
      });
    }
    return balls;
  }

  const drawFront = (draw && draw.front || []).map(normDigit);
  norm.positions.forEach((n, idx) => {
    const hit = Boolean(draw) && n !== "" && n === drawFront[idx];
    balls.push({
      key: `p-${idx}`,
      n: n || "?",
      kind: draw ? (hit ? meta.frontKind : "dim") : meta.frontKind,
      hit,
    });
  });

  if (config.mode === "qxc" && norm.back.length) {
    const drawBack = normDigit(draw && draw.back && draw.back[0]);
    const hit = Boolean(draw) && norm.back[0] === drawBack;
    balls.push({ key: "sep", sep: true });
    balls.push({
      key: "b-0",
      n: norm.back[0],
      kind: draw ? (hit ? meta.backKind : "dim") : meta.backKind,
      hit,
    });
  }
  return balls;
}

function evaluateSavedPicks(game, draw, picks) {
  const list = Array.isArray(picks) ? picks : loadSavedPicks(game);
  let wonCount = 0;
  const items = list.map((item) => {
    const evalResult = evaluateTicket(game, draw, item.selection);
    if (evalResult && evalResult.won) wonCount += 1;
    return {
      ...item,
      text: formatSelectionText(game, item.selection),
      balls: buildSavedPickBalls(game, item.selection, draw),
      evalResult,
      won: Boolean(evalResult && evalResult.won),
    };
  });
  return {
    items,
    total: items.length,
    wonCount,
  };
}

function summarizeVaultForDraw(game, draw) {
  const picks = loadSavedPicks(game);
  if (!picks.length) return { count: 0, wonCount: 0, badgeText: "", won: false };
  const evaluated = evaluateSavedPicks(game, draw, picks);
  return {
    count: evaluated.total,
    wonCount: evaluated.wonCount,
    won: evaluated.wonCount > 0,
    badgeText: evaluated.wonCount > 0 ? `守号命中 ${evaluated.wonCount} 注` : `守号 ${evaluated.total} 注`,
  };
}

module.exports = {
  MAX_PICKS_PER_GAME,
  generateRandomSelection,
  normalizeSelection,
  isSelectionComplete,
  selectionKey,
  formatSelectionText,
  loadSavedPicks,
  savePick,
  removePick,
  evaluateSavedPicks,
  summarizeVaultForDraw,
};
