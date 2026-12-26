const { seatAvatar } = require("../table/avatars");
const { battleRoster } = require("../../../utils/room-members");
const { formatRoomCode } = require("../../../utils/score-qr");

const suits = ["万", "筒", "条"];
const positions = ["我", "下家", "对家", "上家"];
const tileName = (n) => (n ? "一二三四五六七八九"[(n % 10) - 1] + suits[Math.floor(n / 10)] : "");
const sign = (n) => (n > 0 ? "+" + n : String(n || 0));
const names = {
  pung: "碰",
  kong: "明杠",
  dark: "暗杠",
  add: "补杠",
  self: "自摸",
  hu: "胡",
  pig: "查花猪",
  ready: "查大叫",
  refund: "退税",
  moon: "海底捞月",
  bloom: "杠上开花",
  two: "一炮双响",
  three: "一炮三响",
};
function actionName(kind, won) {
  return kind === "bloom" && won?.pat?.point ? "点杠花" : names[kind] || kind;
}
const initialRules = {
  base: 1,
  cap: 3,
  exchange: true,
  drawFan: false,
  pointFlower: false,
  terminals: false,
  closedMid: false,
  hook: false,
  sky: false,
};
const flags = [
  { key: "exchange", name: "换三张", note: "同花色三张，换完再定缺" },
  { key: "terminals", name: "幺九将对", note: "带幺九、将对按特殊牌型计番" },
  { key: "closedMid", name: "门清中张", note: "门清、中张可额外加番" },
  { key: "hook", name: "金钩钓", note: "只剩一张单钓时加番" },
  { key: "sky", name: "天地胡", note: "开局符合天胡、地胡时加番" },
];
function ruleText(r) {
  return [
    r.drawFan ? "自摸加番" : "自摸加底",
    r.pointFlower ? "点杠花算点炮" : "点杠花算自摸",
    ...flags.filter((f) => r[f.key]).map((f) => f.name),
  ].join(" · ");
}
function member(p, i) {
  return { ...p, i, ...seatAvatar(p), initial: Array.from(p.name || "牌")[0] };
}
function results(r) {
  const map = {};
  for (const record of r.records || [])
    for (const p of record.players) {
      const row = map[p.id] || (map[p.id] = { ...member(p, 0), net: 0, count: 0, wins: 0 });
      row.net += p.net;
      row.count++;
      if (p.won) row.wins++;
    }
  let rows = r.final?.rows || Object.values(map);
  const wallet = r.match?.players;
  rows = rows
    .map((p) => {
      const w = wallet?.[p.id];
      const totalPoints = w ? w.balance : p.net;
      return {
        ...member(p, 0),
        totalPoints,
        scoreText: w ? String(totalPoints) : sign(totalPoints),
        netText: sign(p.net),
        mine: p.id === (r.matchId || r.members?.[r.me]?.id),
      };
    })
    .sort((a, b) => b.totalPoints - a.totalPoints);
  rows.forEach((p, i) => {
    p.rank = i && p.totalPoints === rows[i - 1].totalPoints ? rows[i - 1].rank : i + 1;
  });
  return rows;
}
function statement(title, rows, count, anonymous = false) {
  return [
    (anonymous ? "好友对战" : title) + " · 四川麻将 · " + count + " 局",
    ...rows.map(
      (p, i) =>
        (p.rank === 1 ? "雀神" : p.rank + " 名") +
        "　" +
        (anonymous ? "牌友" + (i + 1) : p.name) +
        "　" +
        p.netText,
    ),
  ].join("\n");
}

// Settlement is already committed. Restore the public reveal locally while
// keeping the server room closed and the wallet untouched.
function lastDeal(r, previous) {
  const last = r.records?.[r.records.length - 1];
  if (!previous || previous.done || !last?.result?.done || previous.number !== last.number) return null;
  const members = last.players;
  const me = r.matchId ? members.findIndex((p) => p.id === r.matchId) : r.me;
  if (me < 0 || members.length !== 4) return null;
  const t = last.result;
  const table = { ...t, hand: t.players[me].hand || [], actions: [], kongs: [] };
  return {
    ...r,
    me,
    members,
    table,
    hand: last,
    final: null,
    match: r.match ? { ...r.match, done: false } : null,
  };
}

// Leave the centre clear for the clock. The near and far rivers grow outwards,
// and side rivers run along the table before starting a new column.
function discardGrid(cards, pos, latest) {
  const side = pos === 1 || pos === 3;
  const lanes = cards.length <= 12 ? 2 : cards.length <= 24 ? 3 : cards.length <= 40 ? 4 : 5;
  const length = Math.max(2 * lanes + 2, Math.ceil(cards.length / lanes));
  const cols = side ? lanes : length;
  const rows = side ? length : lanes;
  const river = cards.map((n, k) => {
    const lane = Math.floor(k / length),
      offset = k % length;
    const x = side ? lane : offset,
      y = side ? offset : lane;
    return {
      n,
      pose: ["down", "east", "up", "west"][pos],
      latest: latest && k === cards.length - 1,
      col: pos >= 2 ? cols - x : x + 1,
      row: pos === 1 || pos === 2 ? rows - y : y + 1,
    };
  });
  return { river, cols, rows, lastDiscard: tileName(cards[cards.length - 1]) };
}

function roomView(r) {
  const totals = results(r),
    members = (r.members || []).map(member);
  const rules = r.rules || initialRules,
    count = members.length;
  const mode = r.final || r.match?.done || (r.me < 0 && r.matchId) ? "final" : r.table ? "table" : "lobby";
  const out = {
    mode,
    code: r.code,
    formattedCode: formatRoomCode(r.code),
    title: r.title,
    count,
    me: r.me,
    members,
    host: r.me === 0,
    limit: 4,
    rules,
    ruleSummary: ruleText(rules),
    cap: rules.cap,
    betRuleLabel: "底分 " + rules.base + " 分",
    match: r.match || null,
    matchMine: r.match?.players?.[r.matchId] || null,
    rounds: r.records || [],
    totals,
    empty: Array.from({ length: 4 - count }, (_, i) => count + i),
    canRename: !r.hand,
    self: members[r.me] || totals.find((p) => p.mine) || null,
    canInvite: !!r.invite && count < 4,
    readyCount: members.filter((p) => p.ready).length,
    canStart: count === 4 && members.every((p) => p.ready),
    table: r.table || null,
    hand: r.hand ? { ...r.hand, ended: !!r.table?.done } : null,
    auto: !!r.auto,
    left: Math.max(0, Math.ceil(((r.rematch || r.table)?.deadline - r.now) / 1000) || 0),
    vote: null,
    final: null,
  };
  if (mode === "lobby" && !r.match) {
    out.memberList = battleRoster(r, out);
    if (out.memberList) out.memberList.minPlayers = 4;
  } else out.memberList = null;
  if (mode === "final") {
    const text = statement(r.title, totals, out.rounds.length);
    out.final = {
      rows: totals,
      statement: text,
      reason: r.final?.reason || "",
      mine: totals.find((p) => p.mine) || null,
      posterRoom: {
        name: r.title,
        settledAt: r.final?.settledAt || r.now,
        gameType: "sichuan",
        title: r.title,
        roomName: r.title,
        code: r.code,
        pointsMatch: !!r.match,
        handCount: out.rounds.length,
      },
    };
    return out;
  }
  if (!r.table) return out;
  const t = r.table,
    paid = r.match?.players;
  const seats = members.map((p, i) => {
    const hand = t.players[i],
      pos = (i - r.me + 4) % 4;
    const total = paid ? paid[p.id].balance : totals.find((m) => m.id === p.id)?.net || 0;
    const score = total + (t.done ? 0 : t.net[i]);
    const won = hand.won,
      group = ["meldB", "meldR", "meldT", "meldL"][pos];
    const result = won
      ? actionName(won.special || (won.self ? "self" : "hu"), won) +
        " " +
        tileName(won.n) +
        " · " +
        won.pat.fan +
        "番"
      : "未胡";
    const melds = (hand.melds || []).map((m) => ({
      label: names[m.kind],
      n: m.n,
      tiles: Array.from({ length: m.kind === "pung" ? 3 : 4 }, (_, k) => ({
        n: m.kind === "dark" && (k === 0 || k === 3) ? 0 : m.n,
        pose: group,
      })),
    }));
    const side = pos === 1 || pos === 3;
    const backs = Array.from({ length: hand.count }, (_, k) => ({
      n: hand.hand?.[k] || 0,
      pose: hand.hand ? group : pos === 2 ? "cap" : "right",
    }));
    return {
      ...p,
      pos,
      positionName: positions[pos],
      badgeTone: won ? "won" : hand.lack >= 0 ? ["wan", "dot", "bamboo"][hand.lack] : "ready",
      side,
      backs,
      melds,
      ...discardGrid(hand.river || [], pos, i === t.last?.i),
      result,
      sideBack: melds.length ? "rightm" + melds.length : "right",
      turn: !t.done && t.turn === i,
      dealer: t.dealer === i,
      badge: won ? "已胡" : hand.lack >= 0 ? "缺" + suits[hand.lack] : hand.ready ? "就绪" : "",
      net: t.net[i],
      netText: sign(t.net[i]),
      score: paid ? String(score) : sign(score),
      yes: !!r.rematch?.yes.includes(i),
    };
  });
  out.seats = seats;
  out.mine = seats[r.me];
  out.last = t.last ? {
    ...t.last,
    name: members[t.last.i].name,
    label: tileName(t.last.n),
    // 下家的碰杠牌会占用右侧空位，把放大的弃牌移到头像下方。
    nearSeat: seats[(r.me + 1) % 4].melds.length > 0,
  } : null;
  out.log = (t.log || []).map((x) => ({
    label: actionName(x.kind, t.players[x.to].won) + " " + tileName(x.n),
    from: x.from,
    to: x.to,
    players: members[x.from].name + " → " + members[x.to].name,
    score: x.amount,
  }));
  if (r.rematch) out.vote = { id: r.rematch.id, count: r.rematch.yes.length, ask: !out.mine.yes };
  return out;
}

function suggestedIndices(hand, values) {
  const copy = hand.slice(),
    picked = [];
  for (const n of values || []) {
    const k = copy.indexOf(n);
    if (k >= 0) {
      picked.push(k);
      copy[k] = -1;
    }
  }
  return picked;
}
function decision(r, selection) {
  const t = r.table,
    can = t.actions || [],
    me = t.players[r.me];
  const canPlay = can.includes("discard"),
    offer = can.includes("exchange");
  const missing = me.lack >= 0 && t.hand.some((n) => Math.floor(n / 10) === me.lack);
  const requiredSuit = offer && selection.length
    ? Math.floor(t.hand[selection[0]] / 10)
    : canPlay && missing ? me.lack : -1;
  const gained = t.phase === "lack" ? suggestedIndices(t.hand, t.gained) : [];
  const rack = t.hand.map((n, i) => ({
    n,
    i,
    label: tileName(n),
    held: selection.includes(i),
    gained: gained.includes(i),
    unavailable: requiredSuit >= 0 && Math.floor(n / 10) !== requiredSuit,
    drawn: t.drawn > 0 && i === t.hand.length - 1,
  }));
  const pickedTile = canPlay && selection.length === 1 ? rack[selection[0]] : null;
  const lackCounts = can.includes("lack")
    ? suits.map((_, i) => t.hand.filter((n) => Math.floor(n / 10) === i).length)
    : [];
  // 只统计四家当前公开的牌河，已被碰杠移走的牌不再计入。
  const seen = pickedTile
    ? t.players.reduce((sum, p) => sum + (p.river || []).filter((n) => n === pickedTile.n).length, 0)
    : 0;
  const reacting = t.phase === "claim" && can.length > 0;
  const turnPos = t.done || t.phase === "swap" || t.phase === "lack" ? -1
    : reacting ? 0 : t.turn >= 0 ? (t.turn - r.me + 4) % 4 : -1;
  const dialLabel = t.done ? "本局结束" : r.auto ? "托管中" : offer ? "换三张"
    : can.includes("lack") ? "定缺" : can.includes("win") ? "可胡牌"
    : reacting ? "待响应" : turnPos === 0 ? "我的回合"
    : turnPos > 0 ? positions[turnPos] + "回合" : "等待中";
  let head = me.won ? "你已胡牌" : t.turn >= 0 ? r.members[t.turn].name + " 的回合" : "等待牌友";
  let hint = me.won ? "观战中 · 血战到底" : "请等待其他牌友";
  if (t.done) {
    head = "本局 " + sign(t.net[r.me]) + " 分";
    hint = "第 " + t.number + " 局 · " + t.reason;
  } else if (r.auto) {
    head = "自动托管中";
    hint = r.match?.players?.[r.matchId]?.leaving ? "本局结束后自动退赛" : "随时可恢复操作";
  } else if (offer) {
    head = "换三张";
    hint = "选择同花色的牌 · 已选 " + selection.length + "/3";
  } else if (can.includes("lack")) {
    head = "选择缺门";
    hint = gained.length ? "金边是新换入的牌" : "缺门的牌须优先打完";
  } else if (can.includes("win")) {
    head = (t.win.point ? "点杠花 " : t.phase === "hu" ? "自摸 " : "可胡 ") + tileName(t.drawn || t.last?.n);
    hint = t.win.fan + " 番 · " + t.win.text;
  } else if (t.phase === "claim" && can.length) {
    head = tileName(t.last.n) + " · " + positions[(t.last.i - r.me + 4) % 4] + "打出";
    hint = can.includes("kong") ? "明杠由点杠方付分" : "可选择碰牌或过";
  } else if (canPlay) {
    head = pickedTile ? "已选" + pickedTile.label : "轮到你出牌";
    hint = missing
      ? "先打完缺" + suits[me.lack] + "的牌"
      : t.kongs?.length
        ? (t.kongs[0].kind === "add" ? "补杠刮风" : "暗杠下雨") + " · 杠后补牌"
        : pickedTile ? "牌河已见 " + seen + " 张 · 再点或上滑打出" : "点选手牌，再点或上滑打出";
  } else if (t.phase === "swap" || t.phase === "lack") {
    head = t.phase === "swap" ? "已选好三张" : "已定缺";
  }
  const event = t.event;
  let announcement = "";
  if (event && ["pung", "kong", "dark", "add", "hu", "self", "bloom", "moon", "two"].includes(event.kind)) {
    const multiple = event.winners?.length > 1;
    const actor = multiple ? "" : Array.from(r.members[event.i]?.name || "").slice(0, 3).join("") + " ";
    const action = event.winners?.length === 3 ? names.three : actionName(event.kind, t.players[event.i]?.won);
    const gain = event.gain ? (multiple ? " 共" : " ") + sign(event.gain) : "";
    announcement = actor + action + " " + tileName(event.n) + gain;
  }
  return {
    rack,
    pickedTile,
    lackCounts,
    dialLabel,
    turnPos,
    head,
    hint,
    announcement,
    canPlay,
    offer,
    choosing: can.includes("lack"),
    canPass: can.includes("pass"),
    canWin: can.includes("win"),
    canPung: can.includes("pung"),
    waiting: !can.length && !t.done,
    selected: selection.length,
    kongs: (t.kongs || []).map((k) => ({
      ...k,
      prefix: { kong: "明", dark: "暗", add: "补" }[k.kind],
      tile: tileName(k.n),
    })),
  };
}

module.exports = {
  roomView,
  lastDeal,
  statement,
  decision,
  sign,
  suits,
  tileName,
  flags,
  ruleText,
  initialRules,
  suggestedIndices,
};
