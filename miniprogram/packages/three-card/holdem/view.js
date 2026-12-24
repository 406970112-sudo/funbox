const { seatAvatar } = require("../table/avatars");
const { battleRoster } = require("../../../utils/room-members");
const { formatRoomCode } = require("../../../utils/score-qr");

const layouts = {
  2: [[50, 4]], 3: [[23, 5], [77, 5]], 4: [[15, 10], [50, 2], [85, 10]],
  5: [[15, 59], [24, 5], [76, 5], [85, 59]],
  6: [[15, 59], [15.5, 9], [50, 2], [84.5, 9], [85, 59]],
};
const streets = { preflop: "翻牌前", flop: "翻牌", turn: "转牌", river: "河牌" };
const actions = {
  smallBlind: "小盲", bigBlind: "大盲", call: "跟注", check: "过牌", bet: "下注",
  fold: "弃牌", raise: "加至", refund: "退回",
};
const sign = n => n > 0 ? "+" + n : String(n || 0);
const symbols = { h: "♥", d: "♦", s: "♠", c: "♣" };
function faces(cards = [], best = [], length) {
  return Array.from({ length: length || cards?.length || 0 }, (_, i) => {
    const c = cards?.[i];
    return c ? { i, rank: c[0] === "T" ? "10" : c[0], suit: symbols[c[1]],
      red: /[dh]/.test(c[1]), best: !!best?.includes(c) } : { i };
  });
}
function describe(h, memberId) {
  const winners = (h.winners || []).map(i => h.players[i]);
  const mine = h.players.find(p => p.id === memberId);
  const reason = h.reason === "fold" ? "其他玩家均已弃牌" :
    winners.length > 1 ? "平分底池" : winners[0]?.kind || "摊牌";
  return {
    number: h.number, pot: h.pot, name: winners.map(p => p.name).join("、"), reason, split: winners.length > 1,
    board: faces(h.board, winners[0]?.best), net: sign(mine?.handNet), win: mine?.award > 0,
    rows: h.players.map((p, i) => ({
      id: p.id, name: p.name, mine: p.id === memberId, winner: h.winners?.includes(i) || false,
      hole: faces(p.hole, p.best), best: faces(p.best), paid: p.paid, refund: p.refund,
      award: p.award, net: sign(p.handNet), total: sign(p.totalNet),
      kind: p.folded ? streets[p.foldStreet] + "弃牌" : p.kind || "未摊牌",
    })),
    events: eventsOf(h),
  };
}
function eventsOf(h) {
  return (h.events || []).map((e, index) => ({
    index, name: h.players[e.seat].name, street: streets[e.street],
    showStreet: !index || e.street !== h.events[index - 1].street,
    text: (e.auto ? "自动" : "") + actions[e.kind] + (e.paidDelta ? " " + (e.kind === "raise" ? e.to : Math.abs(e.paidDelta)) : ""),
    delta: sign(e.paidDelta), pot: e.potAfter,
  }));
}
function standings(statement, myID) {
  if (!statement) return null;
  const source = statement.rows || [], names = new Map();
  for (const row of source) names.set(row.name, (names.get(row.name) || 0) + 1);
  const rows = source.map(row => ({
    ...row, ...seatAvatar(row), mine: row.id === myID, net: sign(row.totalNet), champion: row.rank === 1,
    // Prefix the number so canvas truncation never hides the distinction.
    name: names.get(row.name) > 1 ? "#" + (row.firstSeat || row.id) + " " + row.name : row.name,
  }));
  return { ...statement, rows, mine: rows.find(p => p.mine) || null, played: rows.filter(p => p.count).length };
}
function dealer(h, i) {
  if (i === h.dealer) return i === h.smallBlind ? "庄 / 小盲" : "庄家";
  return i === h.bigBlind ? "大盲" : i === h.smallBlind ? "小盲" : "";
}
function table(h, me, memberId, cap) {
  if (!h) return null;
  const n = h.players.length, ended = h.turn < 0;
  const players = h.players.map((p, i) => {
    const slot = (i + n - Math.max(me, 0)) % n;
    const [x, y] = slot ? layouts[n][slot - 1] : [50, 71];
    const acting = i === h.turn, winner = !!h.winners?.includes(i);
    const last = p.last;
    const status = p.folded ? "已弃牌" : acting ? "行动中" : winner ? "胜出" :
      (actions[last] || "") + (p.streetPaid && last !== "check" ? " " + p.streetPaid : "");
    return { i, x, y, id: p.id, name: p.name, hole: faces(p.hole, p.best), tag: dealer(h, i),
      kind: p.kind || "", net: sign(p.handNet), total: sign(p.totalNet), best: faces(p.best),
      paid: p.paid, refund: p.refund, award: p.award, streetPaid: p.streetPaid,
      folded: p.folded, status, winner, acting };
  });
  const mine = players[me] || null;
  const legal = h.legal || null;
  const capped = h.highest >= cap;
  return {
    number: h.number, street: ended ? "已结束" : streets[h.street], pot: h.pot, ended, players,
    mine, turn: h.turn, highest: h.highest, capped, cap, legal, board: faces(h.board, h.mine?.best, 5),
    extra: legal?.shortBy ? "积分不足，仅可弃牌" : ended ? (mine?.winner ? "赢得底池" : "本手结束") : legal ?
      (legal.callBy ? "跟注需补 " + legal.callBy + " 分" : "可以过牌") : players[h.turn].name + " 行动中",
    result: ended ? describe(h, memberId) : null,
  };
}
function project(room) {
  const { me, memberId, rules, hand: h, rematch: poll, completed, code, title, limit } = room;
  const members = (room.members || []).map((p, i) => ({ ...p, ...seatAvatar(p), i, initial: Array.from(p.name)[0] }));
  const count = members.length, readyCount = members.filter(p => p.ready).length;
  const viewer = me < 0, host = me === 0 && !room.final;
  const hand = table(h, me, memberId, rules.cap);
  const waiting = room.waiting || [];
  const roster = host ? battleRoster(room, {
    members, totals: (hand?.players || []).map(p => ({ id: p.id, netText: p.total })),
  }) : null;
  if (roster) roster.minPlayers = 2;
  let vote = null;
  if (poll) {
    const invited = poll.invited || [], yes = [...(poll.yes || []), ...(poll.accepted || [])];
    const skipped = poll.declined || [];
    vote = { id: poll.id, canReply: !yes.includes(memberId) && !skipped.includes(memberId) &&
      (!viewer || invited.includes(memberId)),
      people: [...members.filter(p=>!room.match?.players[p.id]?.exit), ...waiting.filter(p => invited.includes(p.id))].map(p => ({
        id: p.id, name: p.name, state: yes.includes(p.id) ? "已同意" : skipped.includes(p.id) ? "继续候补" : "待回应",
        guest: invited.includes(p.id), yes: yes.includes(p.id),
      })),
    };
  }
  return {
    mode: room.final ? "final" : h ? "table" : "lobby", code, title, count, limit, completed,
    formattedCode: formatRoomCode(code), memberList: roster, members, me, host, self: members[me] || null,
    rules, readyCount, canStart: host && count >= 2 && readyCount === count,
    canInvite: host && count < limit, empty: Array.from({length: limit - count}, (_, i) => i + 1),
    hand, vote, viewer, waiting, queued: waiting.some(p => p.id === memberId), queueClosed: room.phase === "rematch",
    canSettle: host && !poll && !room.settleAfterHand && !!(h || completed),
    leaving: !!room.leaving?.includes(memberId), settling: !!room.settleAfterHand,
    final: standings(room.final, memberId), quickOnly: !!room.quickOnly,
  };
}

// All buttons and the numeric editor refer to a target, never an additional amount.
function raiseOptions(hand, input) {
  const { minRaiseTo: min, maxRaiseTo: max, callBy } = hand.legal;
  const { streetPaid: paid } = hand.mine;
  const choices = new Map([[min, "最小"]]);
  for (const [ratio, label] of [[1 / 3, "1/3 池"], [0.5, "半池"], [1, "满池"]]) {
    const to = hand.highest + Math.round((hand.pot + callBy) * ratio);
    if (to > min && to < max && !choices.has(to)) choices.set(to, label);
  }
  choices.set(max, max < hand.cap ? "最高" : "封顶");
  const to = input == null ? min : Number(input);
  const valid = min > 0 && /^\d+$/.test(input ?? min) && Number.isSafeInteger(to) && to >= min && to <= max;
  return { min, max, paid, value: String(input ?? min), valid, extra: valid ? to - paid : 0,
    options: Array.from(choices, ([n, label]) => ({ n, label })) };
}
module.exports = { project, describe, eventsOf, standings, raiseOptions, sign, faces };
