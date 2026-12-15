const { formatScore } = require('./score-format');
const { computeLeaderId } = require('./score-visuals');
const { getInteractionPreferences, motionClass, setReduceMotionEnabled } = require('./ui-motion');
const ROW_HEIGHT = 108;
const LEADER_HEIGHT = 140;
const ROW_GAP = 14;
const BOARD_PAD_Y = 24;

function rowOffset(rank, hasLeader) {
  if (rank <= 1) return 0;
  const firstH = hasLeader ? LEADER_HEIGHT : ROW_HEIGHT;
  return firstH + ROW_GAP + (rank - 2) * (ROW_HEIGHT + ROW_GAP);
}

function rowCenter(rank, hasLeader) {
  const height = rank === 1 && hasLeader ? LEADER_HEIGHT : ROW_HEIGHT;
  return rowOffset(rank, hasLeader) + height / 2;
}

function boardHeight(count, hasLeader) {
  if (count <= 0) return BOARD_PAD_Y;
  const firstH = hasLeader ? LEADER_HEIGHT : ROW_HEIGHT;
  return firstH + (count - 1) * (ROW_HEIGHT + ROW_GAP) + BOARD_PAD_Y;
}

// Only adjacent, newer snapshots can describe a new event. Initial loads are
// baselines, including reopening a room whose ledger already contains gifts.
function deriveMahjongMotion(previous, next) {
  if (!previous || !next || next.gameType !== 'mahjong' || previous.id !== next.id ||
      Number(next.version) !== Number(previous.version) + 1) return null;
  const prevActive = previous.participants.filter(p => p.status === 'active');
  const old = new Map(previous.participants.map(p => [p.id, p]));
  const active = next.participants.filter(p => p.status === 'active');
  const oldBatches = new Set((previous.giftBatches || []).map(b => b.id));
  const prevLeader = previous.status === 'active' ? computeLeaderId(prevActive) : null;
  const nextLeader = next.status === 'active' ? computeLeaderId(active) : null;
  const throneSwap = previous.status === 'active' && next.status === 'active' && nextLeader
    ? (prevLeader && prevLeader.id !== nextLeader.id
      ? { kind: 'swap', fromId: prevLeader.id, toId: nextLeader.id, toName: nextLeader.name, toPts: nextLeader.pts }
      : !prevLeader
        ? { kind: 'crown', fromId: '', toId: nextLeader.id, toName: nextLeader.name, toPts: nextLeader.pts }
        : null)
    : null;
  return {
    joined: next.status === 'waiting' ? active.filter(p => !old.has(p.id)) : [],
    started: previous.status === 'waiting' && next.status === 'active',
    settled: previous.status === 'active' && next.status === 'settled',
    changes: next.status === 'active' && previous.status === 'active'
      ? active.filter(p => old.has(p.id) && p.totalPoints !== old.get(p.id).totalPoints)
        .map(p => ({ id: p.id, from: old.get(p.id).totalPoints, to: p.totalPoints, delta: p.totalPoints - old.get(p.id).totalPoints })) : [],
    transfers: next.status === 'active' && previous.status === 'active'
      ? (next.giftBatches || []).filter(b => !oldBatches.has(b.id)).flatMap(b => b.gifts || []) : [],
    throneSwap,
  };
}

const motionData = {
  reducedMotion: false,
  motionClass: '',
  motionLevel: 'full',
  motionSeatDeltas: {},
  motionScene: '',
  motionNotice: '',
  motionScoreRows: [],
  motionBoardHeight: BOARD_PAD_Y,
  motionTransfers: [],
  motionTransferSummary: '',
  motionQueshenSwap: null,
  motionEpoch: 0,
  motionJoinedIds: [], motionJoined: {},
  motionTiles: ['東', '南', '西', '北'],
  roomCodeCopied: false,
};

const motionPage = {
  initMahjongMotion() {
    const preferences = getInteractionPreferences();
    this.setData({
      reducedMotion: preferences.motion !== 'full',
      motionLevel: preferences.motion,
      motionClass: motionClass(preferences),
      vibrate: preferences.turnReminder,
    });
  },

  toggleMahjongMotion() {
    const reducedMotion = !this.data.reducedMotion;
    setReduceMotionEnabled(reducedMotion);
    this.clearMahjongMotion();
    this.initMahjongMotion();
    this.setData({overtakeBanner: null, giveTotalBumping: false});
  },

  playSettlementMotion() {
    if (this.motionEndTimer) clearTimeout(this.motionEndTimer);
    this.setData({motionScene: 'settle'});
    this.motionEndTimer = setTimeout(() => {
      this.motionEndTimer = null;
      this.setData({motionScene: ''});
    }, 950);
  },

  clearMahjongMotion() {
    if (this.motionScoreTimer) clearTimeout(this.motionScoreTimer);
    if (this.motionEndTimer) clearTimeout(this.motionEndTimer);
    this.motionScoreTimer = null;
    this.motionEndTimer = null;
    this.setData({
      motionScene: '', motionNotice: '', motionTransfers: [], motionTransferSummary: '', motionQueshenSwap: null, motionJoinedIds: [], motionJoined: {}, roomCodeCopied: false, motionSeatDeltas: {},
      motionScoreRows: this.data.motionScoreRows.map(p => ({ ...p, displayScoreText: formatScore(p.totalPoints), deltaText: '' })),
    });
  },

  showMahjongNotice(text, patch = {}, duration = 1400) {
    if (this.pageVisible === false || this.pageActive === false || this.data.isGeneral || this.data.room?.gameType === 'zhajinhua') return;
    if (this.motionEndTimer) clearTimeout(this.motionEndTimer);
    this.setData({ motionNotice: text, ...patch });
    this.motionEndTimer = setTimeout(() => {
      this.motionEndTimer = null;
      if (this.pageVisible === false || this.pageActive === false) return;
      this.setData({ motionScene: '', motionNotice: '', motionJoinedIds: [], motionJoined: {}, motionTransfers: [], motionTransferSummary: '', motionQueshenSwap: null, roomCodeCopied: false, motionSeatDeltas: {},
        motionScoreRows: this.data.motionScoreRows.map(p => ({ ...p, deltaText: '' })) });
    }, duration);
  },

  updateMahjongMotion(previous, room, participants) {
    if (room.gameType !== 'mahjong') return;
    // Repeated polls must not interrupt an in-flight tween either.
    if (previous && previous.id === room.id && previous.version === room.version && !this.motionResuming) return;
    this.clearMahjongMotion();
    const play = !this.data.reducedMotion && !this.motionResuming && !this.data.offline && !this.data.networkSyncing && !this.realtimeMotionBaseline && this.pageVisible !== false && this.pageActive !== false;
    if (this.pageVisible !== false && this.pageActive !== false) this.motionResuming = false;
    const event = play ? deriveMahjongMotion(previous, room) : null;
    const changes = new Map((event?.changes || []).map(p => [p.id, p]));
    const leader = computeLeaderId(participants);
    const leaderId = leader ? leader.id : '';
    const hasLeader = Boolean(leaderId);
    const epoch = this.data.motionEpoch + 1;
    const scoreRows = participants.slice().sort((a, b) => String(a.id).localeCompare(String(b.id))).map(p => {
      const isQueshen = p.id === leaderId;
      return {
        ...p,
        isQueshen,
        motionY: rowOffset(p.rank, hasLeader),
        motionHeight: isQueshen ? LEADER_HEIGHT : ROW_HEIGHT,
        displayScoreText: formatScore(changes.has(p.id) ? changes.get(p.id).from : p.totalPoints),
        deltaText: changes.has(p.id) ? formatScore(changes.get(p.id).delta) : '',
        deltaClass: changes.get(p.id)?.delta > 0 ? 'gain' : 'loss',
        effectKey: `${epoch}-${p.id}`,
      };
    });
    this.setData({ motionScoreRows: scoreRows, motionBoardHeight: boardHeight(scoreRows.length, hasLeader), motionEpoch: epoch });
    if (!event) return;
    if (event.settled) {
      this.playSettlementMotion();
    } else if (event.started) {
      this.showMahjongNotice('牌局已开始', { motionScene: 'start' }, 740);
    } else if (event.joined.length) {
      this.showMahjongNotice(`${event.joined.map(p => p.displayName).join('、')}已入座`, { motionJoinedIds: event.joined.map(p => p.id), motionJoined: Object.fromEntries(event.joined.map(p => [p.id, true])) });
    } else if (event.changes.length) {
      const byId = new Map(participants.map(p => [p.id, p]));
      const transfers = event.transfers.filter(g => byId.has(g.fromParticipantId) && byId.has(g.toParticipantId)).slice(0, 3).map((g, index) => {
        const fromRank = byId.get(g.fromParticipantId).rank;
        const toRank = byId.get(g.toParticipantId).rank;
        return {
          key: `${epoch}-${index}`, from: byId.get(g.fromParticipantId).displayName, to: byId.get(g.toParticipantId).displayName,
          points: g.points, fromY: rowCenter(fromRank, hasLeader) + 12,
          travelY: rowCenter(toRank, hasLeader) - rowCenter(fromRank, hasLeader),
        };
      });
      const motionSeatDeltas = Object.fromEntries(event.changes.map(change => [change.id, formatScore(change.delta)]));
      let motionQueshenSwap = null;
      if (event.throneSwap) {
        const oldRank = event.throneSwap.fromId ? (byId.get(event.throneSwap.fromId)?.rank || 2) : 0;
        motionQueshenSwap = {
          key: `${epoch}-${event.throneSwap.toId}`,
          kind: event.throneSwap.kind,
          fromId: event.throneSwap.fromId,
          toId: event.throneSwap.toId,
          fromY: oldRank ? rowOffset(oldRank, hasLeader) + 28 : 0,
        };
      }
      this.showMahjongNotice(
        '分数已更新',
        { motionSeatDeltas, motionTransfers: transfers, motionQueshenSwap, motionTransferSummary: transfers.map(g => `${g.from} → ${g.to} ${g.points}分`).join(' · ') },
        motionQueshenSwap ? 1280 : 1100
      );
      const began = Date.now();
      const tick = () => {
        if (this.pageVisible === false || this.pageActive === false || this.data.reducedMotion) return;
        const progress = Math.min(1, (Date.now() - began) / 420);
        const eased = 1 - Math.pow(1 - progress, 3);
        this.setData({ motionScoreRows: scoreRows.map(p => {
          const change = changes.get(p.id);
          return { ...p, displayScoreText: change ? formatScore(Math.round(change.from + change.delta * eased)) : formatScore(p.totalPoints) };
        }) });
        this.motionScoreTimer = progress < 1 ? setTimeout(tick, 45) : null;
      };
      this.motionScoreTimer = setTimeout(tick, 45);
    }
  },
};

module.exports = { deriveMahjongMotion, motionPage, motionData };
