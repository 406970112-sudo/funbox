const { seats, summarize, resultData } = require("../table/view");
const { seatAvatar } = require("../table/avatars");
const { formatRoomCode } = require("../../../utils/score-qr");
const { battleRoster } = require("../../../utils/room-members");
const { rateDraft, maxRate, settlement, title: multiplierTitle } = require("./multipliers");

const banks = [
  { key: "nine", name: "九点坐庄", hint: "房主首庄，无人九点则连庄，九点最大者接庄。" },
  { key: "rotate", name: "轮流坐庄", hint: "首局房主坐庄，之后每局按座位顺序轮换。" },
];
const caps = [10, 20, 50, 100];
const kinds = [
  ["3♠ 3♥ 3♦", "全场最大的牌型"],
  ["K♦ K♠ K♥", "三张相同的公牌"],
  ["8♦ 8♠ 8♥", "其他三张相同的牌"],
  ["K♠ Q♥ J♣", "三张公牌，非三条"],
  ["K♣ 4♦ 5♠", "点数为 9"],
  ["2♦ J♠ 5♣", "0 至 8 点"],
].map(([s, note], i) => ({
  cards: s.split(" ").map((v, i) => ({ i, rank: v.slice(0, -1), suit: v.slice(-1), red: /[♦♥]/.test(v) })),
  kind: ["333", "大三公", "小三公", "混三公", "九点", "普通点"][i],
  note,
}));
const rules = [
  {
    title: "怎么算点数？",
    body: "A 算 1 点，2 到 9 按牌面算。10、J、Q、K 都是 0 点，只有 J、Q、K 是公牌。三张相加取个位，9 点最大。顺子、同花没有额外加成。",
  },
  {
    title: "同点时怎么比？",
    body: "先比公牌张数，再比最大单张（K 最大，A 最小），最后比这张牌的花色，黑桃 ＞ 红桃 ＞ 梅花 ＞ 方块。比如 K、Q、9 和 J、2、7 都是 9 点，前者有两张公牌，胜出。",
  },
  {
    title: "谁来坐庄？",
    body: "两种玩法首局都由房主坐庄。九点坐庄时，全桌无人九点就由原庄连庄，有人九点则下局由最大的九点坐庄。双公九大于单公九，单公九大于无公九。公牌数相同时按同点规则比较。333 是最大特殊牌型，不计入九点。轮流坐庄时，每局按座位顺序换庄。",
  },
  {
    title: "怎么押注和亮牌？",
    body: "闲家各押 1 分到封顶之间的整数，庄家不用押注。从庄家起逆时针发三圈。点「看牌」后向右搓开、向左推回，轻点可逐张看。「全开」仅自己可见，「亮牌」向全桌公开。发完牌 6 秒后自动亮牌，全员提前亮牌则立即结算。",
  },
  {
    title: "每局怎么计分？",
    body: "每位闲家单独跟庄家比牌，押注分数乘以胜方牌型的倍率。押注封顶只限制押注分数。庄家净分是各闲家输赢合计的相反数。倍率相同也按牌型比大小，大三公胜小三公。",
  },
];

const signed = (n) => (n > 0 ? "+" + n : String(n));
const bankFor = (key) => banks.find((b) => b.key === key) || banks[0];

function quickStakes(cap) {
  if (!Number.isInteger(cap) || cap < 1) return [];
  return [...new Set([0, 1, 2, 3, 4].map((i) => 1 + Math.round(((cap - 1) * i) / 4)))];
}

function betFields(value, max) {
  const betInput = String(value);
  const validBet = /^\d+$/.test(betInput) && +betInput >= 1 && +betInput <= max;
  return { betInput, validBet, betValue: validBet ? Number(value) : 0 };
}

// 公开牌组与本机看牌分开。未公开的座位只保留供测量发牌落点的三个占位。
function faceCards(cards) {
  return [0, 1, 2].map((i) => {
    if (cards?.length !== 3) return { i, face: false };
    const v = cards[i],
      suit = Math.floor(v / 13);
    return {
      i,
      rank: ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"][v % 13],
      suit: "♠♥♣♦"[suit],
      red: suit % 2 === 1,
      face: true,
    };
  });
}

function playersOf(h, selfId, totals = [], match) {
  const done = h.sangong.phase === "done";
  const rows = h.players.map((p, i) => {
    const banker = i === h.starter,
      seen = p.seen && p.cards?.length === 3;
    const net = done ? p.net : 0;
    const account = match?.players[p.id];
    const total = account
      ? account.balance - (done ? 0 : p.reserved || 0)
      : (totals.find((row) => row.id === p.id)?.net ?? 0);
    return {
      i,
      id: p.id,
      name: p.name,
      ...seatAvatar(p),
      mine: p.id === selfId,
      banker,
      seen: !!seen,
      wager: p.paid,
      paid: p.paid,
      cards: faceCards(seen ? p.cards : null),
      fx: seen ? p.fx || "" : "",
      kind: seen ? p.kind : "",
      tier: !seen ? "" : ["boom", "big", "small"].includes(p.fx) ? "gold" : p.fx ? "jade" : "",
      net,
      netText: done ? signed(net) : "",
      totalText: account ? String(total) : signed(total),
      reason: p.last || "",
      readyFlag: banker || p.paid > 0,
      status: seen ? p.kind : banker ? "庄家" : p.paid ? "押 " + p.paid + " 分" : "押注中",
    };
  });
  if (done) settlement(h, rows);
  return rows;
}

function detailFor(h, selfId, canNext = false, match) {
  const rows = playersOf(h, selfId, [], match),
    dealer = h.starter;
  const next = h.sangong.nextDealer,
    nines = rows.filter((p) => p.fx === "nine");
  const note = !rows[next]
    ? ""
    : h.sangong.bank === "rotate"
      ? "轮流坐庄，按座位顺序换庄"
      : !nines.length
        ? "无人九点，庄家连庄"
        : (nines.length === 1 ? "全桌唯一九点" : nines.length + " 家九点，取最大") + " · " + rows[next].kind;
  return {
    n: h.number,
    dealer,
    bank: rows[dealer].name,
    cap: h.sangong.cap,
    xTitle: h.sangong.xs?.length === 6 ? multiplierTitle(h.sangong.xMode) : "",
    rows,
    wide: rows.some((row) => row.netText.length > 5),
    personal: rows.find((p) => p.mine) || null,
    next: rows[next] ? { name: rows[next].name, stayed: next === dealer, note } : null,
    canNext: canNext && !!rows[next],
    lines: rows
      .filter((p) => !p.banker)
      .map((p) => ({
        i: p.i,
        name: p.name,
        reason: p.reason,
        calculation: p.calculation,
      })),
  };
}

function historyView(records, members, selfId, departedNames) {
  const totals = summarize(records, members, departedNames);
  const ranking = totals.map((p, i) => ({
    ...p,
    rank: i + 1,
    i,
    mine: p.id === selfId,
    total: p.net,
    totalText: p.netText,
  }));
  const rounds = records
    .map((h) => {
      const mine = h.players.find((p) => p.id === selfId);
      return {
        n: h.number,
        bank: h.players[h.starter].name,
        mine: mine ? { netText: signed(mine.net) } : null,
      };
    })
    .reverse();
  return { totals, rounds, ranking, completed: records.length };
}

function profileFor(id, records, standings, members) {
  const who = standings.find((p) => p.id === id) || members.find((p) => p.id === id);
  if (!who) return null;
  const history = [];
  for (const h of records) {
    const p = h.players.find((p) => p.id === id);
    if (p)
      history.push({
        n: h.number,
        banker: p.id === h.players[h.starter].id,
        kind: p.kind,
        netText: signed(p.net),
      });
  }
  return { ...who, totalText: who.totalText || "0", history: history.reverse() };
}

function turnClock(r) {
  const hand = r.hand;
  const reveal = !r.rematch && hand?.sangong.phase === "reveal";
  const deadline = r.rematch?.deadline || hand?.deadline || (reveal ? hand.sangong.revealAt + 6000 : 0);
  // 老房间可能仍在 5 秒的窗口内。按原始截止时间算进度，重连也不重新起表。
  const seconds = !reveal ? 30 : deadline - hand.sangong.revealAt === 5000 ? 5 : 6;
  return { deadline, seconds };
}

function timerFields(r, now) {
  const { deadline, seconds } = turnClock(r);
  const left = deadline ? Math.min(seconds, Math.max(0, Math.ceil((deadline - now) / 1000))) : 0;
  return { left, progress: (left / seconds) * 100 };
}

function turnFields(r, now, animating) {
  const { hand, me, match } = r;
  const { phase, revealAt } = hand.sangong;
  const mine = hand.players[me];
  const leaving = match?.players[r.matchId]?.leaving;
  const dealing = phase === "reveal" && (animating || now < revealAt);
  const done = phase === "done";
  const canNext = !match || (!match.done && match.completed < 10);
  const waitingBet = phase === "bet";
  const needsBet = waitingBet && hand.starter !== me && !mine.paid && !leaving;
  const canReveal = phase === "reveal" && !dealing && !mine.seen && !leaving;
  const turnText = done
    ? canNext
      ? "下局庄家"
      : "本局结束"
    : leaving
      ? "托管中"
      : needsBet
        ? "请押注"
        : waitingBet
          ? "等待押注"
          : dealing
            ? "发牌中"
            : canReveal
              ? "请看牌"
              : "已亮牌";
  return { waitingBet, needsBet, canReveal, turnText, dealing, done, canNext };
}

function pointsHint(r) {
  if (!r.match || r.hand || r.final || r.members.length < 3) return "";
  const max = maxRate(rateDraft(r.sangong));
  // 开赛前房主首庄。道具会消耗可用积分，最终可押上限由服务端核定。
  const need = max * (r.members.length - 1);
  if (r.match.players[r.members[0].id]?.balance < need) return "庄家需至少 " + need + " 分，可调低倍率";
  if (r.members.slice(1).some((p) => r.match.players[p.id]?.balance < max))
    return "每位闲家需至少 " + max + " 分，可调低倍率";
  return "";
}

function roomView(r, now, animating = false) {
  const { me, limit, code, title, cap, sangong, match, rematch, hand: h } = r;
  const members = r.members.map((p, i) => ({ ...p, i, ...seatAvatar(p) }));
  const count = members.length,
    self = members[me],
    host = me === 0;
  const bank = bankFor(sangong.bank);
  const fields = historyView(r.records, members, self.id, r.departedNames);
  const readyCount = members.filter((p) => p.ready).length;
  const mode = r.final ? "final" : h ? "table" : "lobby";
  const data = {
    ...fields,
    ...timerFields(r, now),
    mode,
    me,
    host,
    members,
    self,
    count,
    limit,
    cap,
    code,
    title,
    formattedCode: formatRoomCode(code),
    canRename: !h && !r.final,
    readyCount,
    canStart: count >= 3 && readyCount === count,
    canInvite: !h && !r.final && host && count < limit && !!r.invite,
    empty: Array.from({ length: limit - count }, (_, i) => i),
    bankName: bank.name,
    betRuleLabel: bank.name,
    bankLine: multiplierTitle(sangong.xMode),
    matchShortfall: pointsHint(r),
    showdown: false,
    legacyHand: false,
    timed: !!sangong.timed,
    poll: null,
    hand: null,
    done: false,
    canReveal: false,
    needsBet: false,
    dealing: false,
    final: null,
  };
  data.memberList = !match || !h ? battleRoster(r, data) : null;
  if (r.final) {
    data.final = { ...resultData(r), excluded: r.final.excluded || 0 };
    return data;
  }
  if (!h) return data;
  const players = playersOf(h, self.id, fields.totals, match);
  const others = seats[count].map(([x, y], i) => ({ ...players[(me + 1 + i) % count], x, y }));
  const mine = players[me],
    phase = h.sangong.phase;
  const placed = players.filter((p) => !p.banker && p.paid).length;
  const shown = players.filter((p) => p.seen).length;
  const turn = turnFields(r, now, animating);
  const { done, canNext, dealing } = turn;
  const maxBet = h.players[me].maxBet || cap;
  const replies = players.map((p) =>
    match?.players[p.id]?.exit ? "已离开" : rematch?.yes.includes(p.i) ? "已同意" : "待回应",
  );
  const poll = rematch
    ? { id: rematch.id, deadline: rematch.deadline, left: data.left, answered: rematch.yes.includes(me) }
    : null;
  const detail = done ? detailFor(h, self.id, canNext) : null;
  const centerText = turn.needsBet ? "请押注" : "等待押注";
  const centerSub = turn.needsBet
    ? maxBet === 1 ? "1 分" : "1 ～ " + maxBet + " 分"
    : placed + " / " + (count - 1) + " 闲家已押注";
  return {
    ...data,
    ...turn,
    players,
    banker: players[h.starter],
    others,
    mine,
    placed,
    showdown: phase === "reveal" && !dealing,
    shown,
    maxBet,
    betOptions: quickStakes(maxBet),
    centerText,
    centerSub,
    poll,
    replies,
    nextDealer: detail?.next || null,
    legacyHand: !h.sangong.xs?.length,
    pollYes: rematch?.yes.length || 0,
    round: h.number,
    detail,
    hand: {
      number: h.number,
      ended: done,
      turn: h.turn,
      dealer: h.starter,
      deadline: h.deadline,
      mine: { ...mine, acting: turn.needsBet || turn.canReveal },
      poll,
    },
  };
}
module.exports = {
  banks,
  caps,
  rules,
  kinds,
  bankFor,
  quickStakes,
  betFields,
  faceCards,
  roomView,
  historyView,
  profileFor,
  detailFor,
  turnFields,
  turnClock,
  timerFields,
};
