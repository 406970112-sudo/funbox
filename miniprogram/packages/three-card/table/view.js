const { formatCNY } = require("../../../utils/score-format");
const { seatAvatar } = require("./avatars");
const { betView, ruleFor } = require("./betting");
const { assetUrl } = require("../../../utils/online-assets");
const { turnClock } = require("../shared/turn-reminder");
const seats = {
  2: [[50, 3]],
  3: [
    [22, 4],
    [78, 4],
  ],
  4: [
    [16, 33],
    [50, 2],
    [84, 33],
  ],
  5: [
    [15, 40],
    [29, 3],
    [71, 3],
    [85, 40],
  ],
  6: [
    [15, 44],
    [16, 12],
    [50, 2],
    [84, 12],
    [85, 44],
  ],
  7: [
    [14, 53],
    [14, 27],
    [32, 2],
    [68, 2],
    [86, 27],
    [86, 53],
  ],
  8: [
    [14, 53],
    [14, 28],
    [19, 3],
    [50, 1],
    [81, 3],
    [86, 28],
    [86, 53],
  ],
  // A full eight-player table can still be visible to a former candidate.
  9: [[14, 56], [14, 30], [14, 3], [38, 1], [62, 1], [86, 3], [86, 30], [86, 56]],
};
// 座位从本人左侧顺时针排列，逆时针下家在本人右侧。
const nextSeat = (seat, count) => (seat + count - 1) % count;
const signed = (n) => (n > 0 ? "+" : "") + n;
const money = (n) => (n > 0 ? "+" : "") + formatCNY(n);
const ranks = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
function cards(values) {
  if (!values) return [0, 1, 2].map((i) => ({ i, face: false }));
  const ordered = values.slice().sort((a, b) => (a % 13) - (b % 13));
  // A 仅在 A23 中作最小牌，QKA 和其他手牌仍按 A 最大排列。
  if (ordered[0] % 13 === 0 && ordered[1] % 13 === 1 && ordered[2] % 13 === 12)
    ordered.unshift(ordered.pop());
  return ordered.map((n, i) => ({
    i,
    face: true,
    red: Math.floor(n / 13) % 2 === 1,
    rank: ranks[n % 13],
    suit: "♠♥♣♦"[Math.floor(n / 13)],
  }));
}
function score(p) {
  return {
    ...p,
    ...seatAvatar(p),
    netText: signed(p.net),
    bonusText: signed(p.bonus),
    baseText: signed(p.net - p.bonus),
    amountText: money(p.amount || 0),
    scoreText: signed(p.net),
  };
}
// 沿用净分降序、同分按入座顺序的首位。金额可能因分币取整为零。
function rankedScore(p, index) {
  return { ...score(p), champion: index === 0 && p.net > 0 };
}
function summarize(records, members, departedNames) {
  const list = new Map();
  for (const hand of records)
    for (const p of hand.players) {
      if (!list.has(p.id))
        list.set(p.id, {
          // A candidate may receive an ID several hands before their first seat.
          seatOrder: list.size, count: 0, wins: 0, net: 0, bonus: 0,
        });
      const row = list.get(p.id);
      row.last = p;
      row.net += p.net;
      row.bonus += p.bonus;
      row.count++;
      row.wins += Number(p.won);
    }
  // 玩家可能在最后一局之后改名或回房。汇总用最新昵称，逐局明细保留当局昵称。
  return Array.from(list.values(), ({ last, ...total }) => {
    const member = members.find(m => m.id === last.id);
    const { id, avatar, avatarPreset, avatarUrl } = member || last;
    const name = member?.name || departedNames?.[id] || last.name;
    return { id, name, avatar, avatarPreset, avatarUrl, ...total };
  })
    .sort((a, b) => b.net - a.net || a.seatOrder - b.seatOrder)
    .map(rankedScore);
}
function preview(totals, cents) {
  const rows = totals.map((p) => ({ ...p, amount: Math.floor(p.net * cents) }));
  let spare = -rows.reduce((sum, p) => sum + p.amount, 0);
  const halves = rows.filter((p) => p.amount !== p.net * cents)
    .sort((a, b) => (a.seatOrder ?? a.id) - (b.seatOrder ?? b.id));
  for (const row of halves)
    if (spare > 0) {
      row.amount++;
      spare--;
    }
  return rows.map(rankedScore);
}
function resultData(r) {
  const names = {};
  const rows = r.final.rows.map((p, index) => {
    const name = p.name + (r.members.some((m) => m.id === p.id) ? "" : "·已离桌");
    names[p.id] = name;
    return { ...rankedScore(p, index), name, totalPoints: p.net, amountCents: p.amount };
  });
  const transfers = (r.final.transfers || []).map((t) => ({
    fromName: names[t.fromParticipantId],
    toName: names[t.toParticipantId],
    amountText: formatCNY(t.amountCents),
  }));
  const rateText = formatCNY(r.final.cents);
  const idle = r.final.reason === "idle";
  const statement = [
    r.title + " · " + r.records.length + " 局 · 每分 " + rateText + (idle ? " · 自动结算" : ""),
    ...rows.map((p) => p.name + "  净分 " + p.netText + (r.sangong ? " " : "（含喜钱 " + p.bonusText + "） ") + p.amountText),
    ...transfers.map((t) => t.fromName + " → " + t.toName + " " + t.amountText),
    "战绩和积分流向仅供核对",
  ].join("\n");
  return {
    idle,
    rows,
    transfers,
    rateText,
    statement,
    personal: rows.find((p) => p.id === r.members[r.me].id) || null,
    posterRoom: {
      gameType: r.sangong ? "sangong" : "zhajinhua",
      battle: {
        frame: assetUrl("three-card/champion.png"),
        avatar: rows[0]?.image || "",
        fallback: rows[0]?.fallbackImage || "",
      },
      name: r.title,
      settledAt: r.final.settledAt,
      rounds: r.records.map((h) => h.number),
    },
  };
}
function roundDetail(h) {
  return {
    number: h.number,
    pot: h.pot,
    reason: h.reason,
    players: h.players.map(score),
    winner: h.winners.map((i) => h.players[i].name).join("、"),
    bonuses: h.events.filter((e) => e.kind === "bonus" || e.kind === "transfer"),
  };
}
function handResult(h) {
  const result = roundDetail(h);
  // 一局可以发多份喜钱，收付相抵后个人喜钱甚至为零。按发放事件逐笔展示，净分沿用服务端结算。
  result.awards = result.bonuses
    .filter(e => e.kind === "bonus" && e.amount > 0 && h.players[e.seat] && h.players.length > 1)
    .map(e => ({
      kind: e.bonus, name: h.players[e.seat].name, amount: e.amount, each: e.amount / (h.players.length - 1),
      ...(e.payments ? { varied: true } : {}),
    }));
  result.transfers = result.bonuses.filter(e => e.kind === "transfer");
  return result;
}

function pollStatus(poll, i, rematch) {
  if (poll.yes.includes(i)) return "已同意";
  if (poll.no === i) return rematch ? "不继续" : "不同意";
  return rematch && poll.no >= 0 ? "未回应" : "待回应";
}

function waitingView(room, totals) {
  const { viewer, rematch } = room;
  const people = (room.waiting || []).map((p, i) => ({ ...p, ...seatAvatar(p), order: i + 1 }));
  const nextSeats = (room.nextSeats || []).map(p => ({ ...p, ...seatAvatar(p) }));
  const nextSeat = nextSeats.some(p => p.id === viewer?.id);
  const open = room.limit - room.members.length - nextSeats.length;
  const invited = people.filter(p => rematch?.invited?.includes(p.id)).map(p => ({
    ...p, status: rematch.accepted?.includes(p.id) ? "已同意" : "待回应",
  }));
  const queued = people.some(p => p.id === viewer?.id);
  const invitedMe = invited.some(p => p.id === viewer?.id);
  const ready = invitedMe && !!rematch.accepted?.includes(viewer.id);
  let tip = "本局已开始，可候补下一局";
  if (nextSeat) tip = viewer.ready ? "已准备，下一局一起开始" : "已入座，准备后参加下一局";
  else if (!open) tip = "牌桌已满";
  else if (invitedMe) tip = ready ? "已确认，等待发牌" : "房主邀请你下一局入座";
  else if (queued) tip = room.hand?.turn < 0 ? "本局结束，等待房主邀请" : "已加入候补，等待房主邀请";
  return {
    viewer: !!viewer, people, nextSeats, nextSeat, open, queued, invited, invitedMe, ready, tip,
    pending: rematch?.no < 0,
    returning: !!viewer && totals.some(p => p.id === viewer.id),
  };
}
// 发道具的扣分回执可能先于房间快照到达，两条路径必须使用相同的下注限制。
function betControls(room, mine, targets, available) {
  const h = room.hand;
  const bets = betView(room.betRule, room.cap, h.level, mine.seen, available);
  const restricted = bets.shortBy > 0 || bets.exact;
  const canLook = !restricted && mine.i >= 0 && h.turn >= 0 && !mine.out && !mine.seen && !h.vote && !(mine.acting && h.choosing);
  const canCompare = !restricted && mine.acting && !mine.out && h.round > 1 && targets.length > 0;
  return {
    ...bets,
    canLook,
    warnLook: canLook && h.round === 1 && !mine.eligible,
    lookLow: canLook && available !== null && available < bets.seenCost,
    canCompare,
    canVote: canCompare && !h.choosing && bets.capped && !h.proposed && (h.capRound || 0) < 10,
  };
}
function project(room) {
  const { me, members, hand: h, rematch } = room;
  const rule = ruleFor(room.betRule);
  const totals = summarize(room.records, members, room.departedNames);
  const wait = waitingView(room, totals);
  const data = {
    mode: room.final ? "final" : h ? "table" : "lobby",
    canRename: !room.final && !h && !wait.viewer,
    host: me === 0,
    me,
    title: room.title,
    code: room.code,
    cap: room.cap,
    betRule: rule.id,
    betRuleLabel: rule.label,
    limit: room.limit,
    count: members.length,
    totals,
    rounds: room.records
      .map((h) => ({ number: h.number, winner: h.winners.map((i) => h.players[i].name).join("、"), pot: h.pot }))
      .reverse(),
    members: members.map((m, i) => ({ ...m, i, ...seatAvatar(m) })),
    self: wait.viewer ? { ...room.viewer, ...seatAvatar(room.viewer) } : members[me],
    wait,
    hand: null,
    final: room.final ? { ...resultData(room), excluded: room.final.excluded, rounded: room.final.rounded } : null,
  };
  if (!h) {
    data.readyCount = members.filter((m) => m.ready).length;
    data.canStart = members.length >= 3 && data.readyCount === members.length;
    data.empty = Array.from({ length: room.limit - members.length }, (_, i) => i);
    return data;
  }
  const poll = h.vote || rematch;
  const ended = h.turn < 0;
  // 局末战绩已包含本局，只有进行中的牌局需要另加实时净分。
  const settledNet = new Map(totals.map((p) => [p.id, p.net]));
  const players = h.players.map((p, i) => ({
    ...score(p),
    i,
    cards: cards(p.cards),
    balance: (settledNet.get(p.id) || 0) + (ended ? 0 : p.net),
    acting: !h.vote && h.turn === i,
    status: rematch && room.match?.players[p.id]?.exit ? "已离开" :
      poll && !(h.vote && p.out) ? pollStatus(poll, i, rematch) : p.out || p.last,
  }));
  const mine = wait.viewer ? { i: -1, seen: false, acting: false, out: "" } : players[me];
  mine.tier = mine.kind === "豹子" || mine.kind === "顺金" ? "gold" : mine.kind === "金花" ? "jade" : "";
  const active = players.filter((p) => !p.out);
  const capRound = h.capRound || 0;
  const available = room.match ? room.match.players[mine.id].balance - (ended ? 0 : mine.paid) : null;
  const positions = seats[members.length + (wait.viewer ? 1 : 0)];
  const others = positions.map(([x, y], i) => ({ ...players[(i + me + 1) % players.length], x, y }));
  // 可比名单只用于选人和提交校验，所有玩家始终沿用本局座位。
  const targets = wait.viewer ? [] : others.filter((p) => !p.out);
  // Seat indices can change in the lobby. Match the first pot winner by member ID.
  const previous = room.records.find((record) => record.number === h.number - 1);
  const dealerId = previous?.players[previous.winners[0]]?.id;
  const dealer = Math.max(0, players.findIndex((player) => player.id === dealerId));
  const prepared = rematch ? wait.nextSeats.filter(p => p.ready).map(p => ({ ...p, status: "已准备" })) : [];
  const guests = wait.invited.concat(prepared);
  const responders = rematch ? players.filter(p=>!room.match?.players[p.id]?.exit).concat(guests) : active;
  data.hand = {
    number: h.number,
    dealer,
    winners: h.winners || [],
    turn: h.turn,
    round: h.round,
    capRound,
    capDue: !ended && capRound === 10 ? h.capDue || 0 : 0,
    autoShow: ended && h.events.some(e => e.kind === "autoShow"),
    activeCount: active.length,
    pot: h.pot,
    level: h.level,
    choosing: h.choosing,
    ended,
    others,
    mine,
    players,
    ...betControls(room, mine, targets, available),
    proposed: h.proposed,
    targets,
    status: ended ? "本局结束" : h.vote ? "全场表决" : h.turn === me ? "轮到你了" : players[h.turn].name + "行动中",
    result: ended ? handResult(h) : null,
    next: ended ? players[nextSeat(h.winners[0], players.length)].name : "",
    vote: !!h.vote,
    rematch: !!rematch,
    events: h.events.slice().reverse(),
    poll: poll
      ? {
          id: poll.id,
          deadline: poll.deadline || 0,
          yes: poll.yes.length + (rematch?.accepted?.length || 0) + prepared.length,
          total: responders.length,
          people: responders,
          guests,
          declined: poll.no >= 0 ? players[poll.no].name : "",
          canReply: wait.viewer
            ? wait.invitedMe && !wait.ready
            : poll.no < 0 && !poll.yes.includes(me) && (!!rematch || !mine.out),
        }
      : null,
  };
  return data;
}
function countdown(deadline, now) {
  const { left, progress } = turnClock(deadline, now);
  return {
    left, progress,
    urgency: !left ? "expired" : left <= 3 ? "last" : left <= 6 ? "warn" : left <= 10 ? "steady" : "normal",
  };
}
module.exports = { project, preview, roundDetail, countdown, score, nextSeat, seats, summarize, resultData, betControls };
