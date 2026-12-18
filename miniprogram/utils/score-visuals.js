// 记分房的结算明细按入座顺序返回。只对战绩展示排序，同分保留原顺序。
function rankedSettlementRows(gameType, rows) {
  if (gameType !== "mahjong" && gameType !== "zhajinhua") return rows;
  const field = rows.some(row => row.totalPoints != null) ? "totalPoints" : "amountCents";
  return rows.slice().sort((a, b) => (Number(b[field]) || 0) - (Number(a[field]) || 0));
}

function computeLeaderId(participants) {
  const list = Array.isArray(participants) ? participants : [];
  let best = null;
  for (const p of list) {
    const pts = Number(p && p.totalPoints) || 0;
    if (pts > 0 && (!best || pts > best.pts)) {
      best = { id: p.id, name: p.displayName || "玩家", pts };
    }
  }
  return best;
}

function buildMahjongTableSeats(participants, selfId) {
  const list = Array.isArray(participants) ? participants.slice(0, 4) : [];
  if (!list.length) return [];
  const ordered = [...list].sort((a, b) => (Number(a.seatOrder) || 0) - (Number(b.seatOrder) || 0));
  const selfIdx = Math.max(0, ordered.findIndex((p) => p.id === selfId || p.isSelf));
  const rotated = ordered.map((_, idx) => ordered[(selfIdx + idx) % ordered.length]);
  const posByCount = {
    1: ["bottom"],
    2: ["bottom", "top"],
    3: ["bottom", "right", "left"],
    4: ["bottom", "right", "top", "left"],
  };
  const slots = posByCount[rotated.length] || posByCount[4];
  const leader = computeLeaderId(ordered);

  return rotated.map((p, idx) => ({
    id: p.id,
    displayName: p.displayName || "玩家",
    seatMark: p.seatMark || String(idx + 1),
    totalPoints: Number(p.totalPoints) || 0,
    scoreText: p.scoreText || String(p.totalPoints || 0),
    isSelf: Boolean(p.isSelf || p.id === selfId),
    isLeader: Boolean(leader && leader.id === p.id),
    pos: slots[idx] || "top",
  }));
}

function attachTugBars(participants) {
  const list = Array.isArray(participants) ? participants : [];
  const maxAbs = Math.max(1, ...list.map((p) => Math.abs(Number(p && p.totalPoints) || 0)));
  const hasAnyScore = list.some((p) => (Number(p && p.totalPoints) || 0) !== 0);
  const leader = computeLeaderId(list);
  return list.map((p, idx) => {
    const pts = Number(p && p.totalPoints) || 0;
    const rank = Number(p && p.rank) || idx + 1;
    const widthPct = pts === 0 ? 0 : Math.max(1, Math.round((Math.abs(pts) / maxAbs) * 50));
    const isPos = pts >= 0;
    const podiumTier = !hasAnyScore ? 0
      : rank === 1 && pts > 0 ? 1
      : rank === 2 ? 2
      : rank === 3 ? 3
      : 0;
    return {
      ...p,
      isLeader: Boolean(leader && leader.id === p.id),
      podiumTier,
      tugWidthPct: widthPct,
      tugLeftPct: isPos ? 50 : 50 - widthPct,
      tugPositive: isPos,
    };
  });
}

function buildPokerChipStacks(potPoints, antePoints = 1) {
  const pot = Math.max(0, Number(potPoints) || 0);
  const unit = Math.max(1, Number(antePoints) || 1);
  const ratio = pot / unit;
  const totalDiscs = pot === 0 ? 0 : Math.min(18, Math.max(2, Math.round(Math.log2(ratio + 1) * 3.4)));
  const colors = ["red", "blue", "gold"];
  const cols = [[], [], []];
  for (let i = 0; i < totalDiscs; i += 1) {
    const colIdx = i % 3;
    const tier = i >= 12 ? "gold" : i >= 6 ? "blue" : colors[colIdx];
    cols[colIdx].push({ key: `${colIdx}-${i}`, color: tier });
  }
  return cols;
}

function buildHistorySparkline(rooms) {
  // History returns newest first. The chart runs oldest to newest; keep its
  // room IDs alongside the values even if a transferred seat has no settlement.
  const roomIds = [], values = [];
  for (const room of Array.isArray(rooms) ? rooms.slice().reverse() : []) {
    const self = room?.participants?.find(p => p.id === room.selfParticipantId);
    if (room?.gameType === "mahjong" && self?.status === "left" && Number.isSafeInteger(self.leftAtPoints)) continue;
    const cents = self?.amountCents ?? room?.selfAmountCents ?? room?.amountCents;
    if (!Number.isSafeInteger(cents)) continue;
    roomIds.push(room.id);
    values.push(cents);
  }
  const winCount = values.filter(value => value > 0).length;
  const maxAbs = Math.max(1, ...values.map(Math.abs));
  return {
    count: values.length,
    winCount,
    winRate: values.length ? Math.round((winCount / values.length) * 100) : 0,
    netCents: values.reduce((total, value) => total + value, 0),
    maxAbs,
    roomIds,
    values,
  };
}

module.exports = {
  rankedSettlementRows,
  computeLeaderId,
  buildMahjongTableSeats,
  attachTugBars,
  buildPokerChipStacks,
  buildHistorySparkline,
};
