const { formatCNY, formatScore } = require('./score-format');

function pokerSettings(data) {
  function integer(key, min) {
    const value = Number(data[key]);
    if (!/^\d+$/.test(String(data[key])) || !Number.isSafeInteger(value) || value < min || value > 1000000) {
      throw new Error('请检查规则整数范围。');
    }
    return value;
  }
  const antePoints = integer('antePoints', 1);
  return {
    rulesVersion: 2, antePoints,
    maxBetPoints: integer('maxBetPoints', antePoints),
    baoziBonusPoints: integer('baoziBonusPoints', 0),
    shunjinBonusPoints: integer('shunjinBonusPoints', 0),
  };
}

function createPokerInput(data) {
  return {
    name: data.roomName.trim(), displayName: data.hostNickname.trim(), password: data.roomPassword,
    scene: 'generic', gameType: 'zhajinhua', maxPlayers: 0,
    zhaJinHuaSettings: pokerSettings(data),
  };
}

function derivePoker(room, selfId, flags = {}) {
  const hand = room.currentZhaJinHuaHand || null;
  const settings = hand?.settings || room.zhaJinHuaSettings || {};
  const phase = hand?.phase || '';
  const participants = room.participants || [];
  const byId = new Map(participants.map(p => [p.id, p]));
  const self = byId.get(selfId);
  const isHost = self?.role === 'host';
  const settled = room.status === 'settled';
  const ended = settled || room.status === 'cancelled';
  const betweenHands = !ended && (!hand || phase === 'finished' || hand.status === 'cancelled');
  const opening = betweenHands ? room.nextZhaJinHuaOpening : hand;
  // The room settings stay at version 2. Only an already dealt hand keeps its old rules.
  const legacyHand = !betweenHands && hand?.rulesVersion === 2;
  const isPotCapped = !!hand && hand.currentBetPoints === settings.maxBetPoints;
  const hasBonuses = !!(settings.baoziBonusPoints || settings.shunjinBonusPoints);
  const players = hand?.players || [];
  const live = players.filter(p => p.status === 'active');
  const own = live.find(p => p.participantId === selfId);
  const locked = !!flags.offline || !!flags.busy || ended;
  const canAct = !locked && phase === 'betting' && !!own && hand.currentTurnParticipantId === selfId;
  const canCompare = canAct && hand.circleNumber >= 2;
  const vote = phase === 'voting' && hand.showdownVote;
  const agreed = new Set(vote?.agreedParticipantIds || []);
  const actor = byId.get(hand?.currentTurnParticipantId);
  const row = p => {
    const member = byId.get(p.participantId) || {};
    const stateText = p.status === 'folded' ? '已弃牌' : p.status === 'eliminated' ? '比牌出局'
      : vote ? (agreed.has(p.participantId) ? '已同意' : '待表态') : p.seen ? '已看牌' : '闷牌';
    return {
      ...member, ...p, id: p.participantId, name: member.displayName || '玩家',
      isSelf: p.participantId === selfId, isActor: !vote && p.participantId === hand?.currentTurnParticipantId,
      stateText, deltaText: formatScore(p.deltaPoints), bonusText: formatScore(p.bonusPoints), gameText: formatScore(p.gamePoints),
    };
  };
  const seated = betweenHands && opening?.seatParticipantIds
    ? opening.seatParticipantIds.map(id => byId.get(id)).filter(Boolean)
    : participants.filter(p => (p.seatStatus || 'seated') === 'seated' && p.status !== 'left' && p.status !== 'removed');
  const seats = betweenHands ? seated.map((p, i) => ({
    ...p, name: p.displayName, position: i + 1, isSelf: p.id === selfId, stateText: '已入座', scoreText: formatScore(p.totalPoints),
  })) : players.map(p => ({...row(p), isDealer: p.participantId === hand.dealerParticipantId}));
  const history = room.zhaJinHuaHands || [];
  const latestFinishedHand = history.filter(h => h.phase === 'finished' || h.status === 'finished')
    .sort((a, b) => b.number - a.number)[0] || (phase === 'finished' ? hand : null);
  const activeOrder = live.slice().sort((a, b) => legacyHand ? a.position - b.position : b.position - a.position);
  const actorIndex = activeOrder.findIndex(p => p.participantId === hand?.currentTurnParticipantId);
  const opponents = actorIndex < 0 ? [] : activeOrder.slice(actorIndex + 1).concat(activeOrder.slice(0, actorIndex));
  const nextSeat = opponents[0];
  const pendingMembers = participants.filter(p => p.seatStatus === 'pending');
  const canManage = betweenHands && isHost && !locked;
  const bonusPlayers = players.filter(p => legacyHand || p.bonusEligible).map(row);
  return {
    hand, phase, settings, self, isHost, betweenHands, ended, seats, pendingMembers,
    legacyHand, isPotCapped, hasBonuses,
    dealerName: byId.get(opening?.dealerParticipantId)?.displayName || '',
    starterName: byId.get(opening?.starterParticipantId)?.displayName || '',
    winnerName: byId.get(hand?.winnerParticipantId)?.displayName || '',
    seatNotice: !ended && ['left', 'pending'].includes(self?.seatStatus) ? self.seatStatus : '',
    showAdmissionNotice: !ended && isHost && pendingMembers.length > 0,
    actorPosition: activeOrder[actorIndex]?.position, actorName: actor?.displayName || '玩家',
    nextActorPosition: nextSeat?.position, nextActorName: byId.get(nextSeat?.participantId)?.displayName || '',
    latestFinishedHand, resultPlayers: (latestFinishedHand?.players || []).map(row),
    nextHandNumber: Math.max(0, ...history.map(h => h.number), hand?.number || 0) + 1,
    canAct, canLook: canAct && !own.seen, canRaise: canAct && hand.currentBetPoints < settings.maxBetPoints,
    canCompare, canPropose: canCompare && (legacyHand || isPotCapped) && !hand.showdownProposed,
    canVote: !locked && !!vote && !!own && !agreed.has(selfId), agreedCount: agreed.size,
    comparePending: !locked && phase === 'comparing' && hand.pendingComparison?.actorParticipantId === selfId,
    compareTargets: hand?.currentTurnParticipantId === selfId ? opponents.map(row) : [],
    bonusPlayers, canRegisterBonus: phase === 'bonus' && hasBonuses && bonusPlayers.length > 0,
    warnLookBonus: canAct && !legacyHand && hasBonuses && hand.circleNumber === 1 && !own.seen,
    showdownPlayers: live.map(row), seatColumns: flags.width >= 600 ? 3 : 2,
    liveCount: live.length, followPoints: (hand?.currentBetPoints || 0) * (own?.seen ? 2 : 1),
    rateMoney: settled ? formatCNY(room.centsPerPoint) : '',
    canManage, canStart: canManage && seated.length >= 2,
    canAcceptHost: betweenHands && !locked && room.pendingHostParticipantId === selfId,
    canLeave: betweenHands && !locked && !!self && (self.seatStatus || 'seated') === 'seated' && !isHost,
    canRejoin: betweenHands && !locked && self?.seatStatus === 'left',
    members: participants.map(p => ({
      ...p, scoreText: formatScore(p.totalPoints), money: settled ? formatCNY(p.amountCents) : '',
      seatLabel: p.status === 'removed' ? '已移出' : p.seatStatus === 'pending' ? '待入座' : p.seatStatus === 'left' ? '已离场' : '已入座',
    })),
    ledger: history.slice().reverse().map(h => ({ ...h, rows: (h.players || []).map(row) })),
  };
}

function shouldRemind(previous,next,selfId){return !!previous&&!!next.currentZhaJinHuaHand&&next.currentZhaJinHuaHand.phase==='betting'&&next.currentZhaJinHuaHand.currentTurnParticipantId===selfId&&(!previous.currentZhaJinHuaHand||previous.currentZhaJinHuaHand.id!==next.currentZhaJinHuaHand.id||previous.currentZhaJinHuaHand.currentTurnParticipantId!==selfId);}
module.exports = { createPokerInput, pokerSettings, derivePoker, shouldRemind };

function potPointBand(points) {
  if (points < 200) return 'small';
  return points < 500 ? 'medium' : 'large';
}

function potChangeFeedback(previous, next, preferences = {}) {
  if (!previous || !next || previous.id !== next.id || preferences.reducedMotion || preferences.potMotion === false) return null;
  const deltaPoints = next.potPoints - previous.potPoints;
  if (deltaPoints <= 0) return null;
  return {
    band: potPointBand(next.potPoints),
    deltaPoints,
  };
}

function derivePokerMotion(previousRoom, nextRoom, preferences = {}) {
  if (!previousRoom || !nextRoom || previousRoom.id !== nextRoom.id ||
      previousRoom.status !== 'active' || nextRoom.status !== 'active' ||
      Number(nextRoom.version) !== Number(previousRoom.version) + 1) return null;
  const previous = previousRoom.currentZhaJinHuaHand;
  const next = nextRoom.currentZhaJinHuaHand;
  if (!previous || !next || previous.id !== next.id || preferences.reducedMotion) return null;

  // Catch-up snapshots can cover several moves. Only attribute a deposit when
  // the server gives us one new action and that actor's matching contribution.
  const previousActions = previous.actions || [];
  const actions = next.actions || [];
  const action = actions[previousActions.length];
  const actorId = action?.actorParticipantId;
  if (!actorId || actorId !== previous.currentTurnParticipantId ||
      actions.length !== previousActions.length + 1 || action.sequence !== actions.length) return null;

  const nextPlayers = next.players || [];
  const nextActorId = next.phase === 'betting' && next.currentTurnParticipantId !== actorId &&
      nextPlayers.some(player => player.participantId === next.currentTurnParticipantId && player.status === 'active')
    ? next.currentTurnParticipantId : '';
  const isDeposit = ['follow', 'raise', 'compare_pay'].includes(action.actionType);
  const feedback = isDeposit && potChangeFeedback(previous, next, preferences);
  const source = nextPlayers.find(player => player.participantId === actorId);
  const previousSource = (previous.players || []).find(player => player.participantId === actorId);
  const pot = feedback && source && previousSource &&
    source.contributionPoints - previousSource.contributionPoints === feedback.deltaPoints ? feedback : null;
  if (!pot && !nextActorId) return null;
  return {key: `${next.id}:${action.sequence}`, actorId, actionType: action.actionType, sourcePosition: source?.position, nextActorId, pot};
}

Object.assign(module.exports, { potPointBand, potChangeFeedback, derivePokerMotion });
